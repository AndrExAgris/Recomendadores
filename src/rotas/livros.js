/**
 * API dos livros (porte do servidor.py do recomendador de livros antigo). O Skoob, a Open Library e o Wikidata
 * são chamados daqui. A estante processada fica no banco (dados/, fora do Git); o login do Skoob nunca:
 * só o token fica na memória (src/sessoes.js) enquanto o container estiver de pé, para "Importar de novo".
 */
import * as O from '../adaptadores/livros/obras.js';
import * as skoob from '../adaptadores/livros/skoob.js';
import { registrarAdaptador } from '../adaptadores/index.js';
import { iniciarTarefa } from '../util/tarefas.js';
import { abrirSessao, lerSessao, encerrarSessao } from '../sessoes.js';
import { lerCache, gravarCache } from '../banco.js';
import { config } from '../config.js';

const SEMPRE = 3650 * 86400;
const erro = (status, msg) => Object.assign(new Error(msg), { status });
const json = (corpo) => { try { return JSON.parse(corpo?.toString() || '{}'); } catch { throw erro(400, 'Pedido mal formado.'); } };

export function rotasLivros(db) {
  const fontes = new O.Fontes(db);
  const ler = (k, padrao) => lerCache(db, 'livros:' + k) ?? padrao;
  const gravar = (k, v) => gravarCache(db, 'livros:' + k, v, SEMPRE);
  const apagar = (k) => db.prepare('DELETE FROM cache WHERE chave = ?').run('livros:' + k);
  let sessao = null;   // id da sessão do Skoob na memória (uma pessoa por servidor)

  const idCorrecao = (l) => l.edicao_id || 't:' + O.norm(l.titulo) + '|' + O.norm(l.autores?.[0] || '');
  const chaveGrupo = (l) => { const a = O.norm(l.autores?.[0] || '').split(' '); return O.limparTitulo(l.titulo) + '|' + (a[a.length - 1] || ''); };

  async function detalhesSkoob(l) {
    /* Veio no arquivo exportado pelo navegador: lê dali, sem pedir nada ao Skoob. */
    if (l.pagina_skoob) {
      const d = skoob.analisarPagina(l.pagina_skoob, l.autores?.[0] || '');
      if (l.edicao_id) fontes.gravar('skoobed:' + l.edicao_id, d);
      return d;
    }
    if (!l.edicao_id) return {};
    const k = 'skoobed:' + l.edicao_id, g = fontes.ler(k);
    if (g !== undefined) return g;
    await fontes.esperar('skoob');
    const d = await skoob.detalhesEdicao(l.edicao_id, l.autores?.[0] || '');
    if (d) fontes.gravar(k, d);
    return d || {};
  }

  async function processar(avisar, brutos, usuario) {
    const inicio = Date.now();
    const { livros, mapa } = skoob.normalizar(brutos);
    const correcoes = ler('correcoes', {}), avisos = [];
    // 1. Tudo o que o Skoob sabe, várias páginas ao mesmo tempo.
    const detalhes = await fontes.emParalelo(detalhesSkoob, livros, avisar, 'Lendo ISBN e título original no Skoob', 4);
    livros.forEach((l, i) => {
      const d = detalhes[i] || {};
      Object.assign(l, { isbn13: d.isbn13 || '', isbn10: d.isbn10 || '', titulo_original: d.titulo_original || '', serie_skoob: d.serie || '', volume_skoob: d.volume ?? null });
      l.id_correcao = idCorrecao(l); l.chave = ''; l.qid = ''; l.metodo = ''; delete l.pagina_skoob;
    });
    // 2. Agrupa edições da mesma história.
    const grupos = new Map();
    for (const l of livros) {
      const id = chaveGrupo(l);
      const g = grupos.get(id) || grupos.set(id, { id, livros: [], titulos: [], autores: [], isbns: [], titulo_original: '' }).get(id);
      g.livros.push(l);
      for (const t of [l.titulo_original, l.titulo]) if (t && !g.titulos.includes(t)) g.titulos.push(t);
      g.titulo_original ||= l.titulo_original;
      if (!g.autores.length) g.autores = l.autores;
      g.isbns.push(...[l.isbn13, l.isbn10, l.isbn].filter(Boolean));
    }
    for (const g of grupos.values()) g.titulos.sort((a, b) => (a !== g.titulo_original) - (b !== g.titulo_original));
    const resolvidos = new Map(), docs = {};
    // 3. Correções manuais.
    for (const g of grupos.values()) {
      const fixo = g.livros.map((l) => correcoes[l.id_correcao]).find(Boolean);
      if (fixo) { const r = await O.aplicarCorrecao(fontes, fixo); if (r) resolvidos.set(g.id, [r[0], r[1], 'manual']); }
    }
    // 4. ISBN, 50 por pedido.
    avisar('Achando os livros pelo ISBN');
    let pendentes = [...grupos.values()].filter((g) => !resolvidos.has(g.id));
    const porIsbn = await fontes.olIsbns(pendentes.flatMap((g) => g.isbns));
    for (const g of pendentes) { const k = g.isbns.map((i) => porIsbn[i]).find(Boolean); if (k) resolvidos.set(g.id, [k, '', 'ISBN']); }
    // 5. Título (original e em português), três buscas ao mesmo tempo.
    pendentes = [...grupos.values()].filter((g) => !resolvidos.has(g.id));
    const achados = await fontes.emParalelo((g) => O.casarTitulo(fontes, g), pendentes, avisar, 'Achando os livros pelo título', 3);
    pendentes.forEach((g, i) => { const [d, metodo] = achados[i]; if (d) { resolvidos.set(g.id, [d.key, '', metodo]); docs[d.key] = d; } });
    // 6. Wikidata, só para o que sobrou.
    pendentes = [...grupos.values()].filter((g) => !resolvidos.has(g.id));
    if (pendentes.length) {
      try {
        for (const [gid, [k, q]] of Object.entries(await O.casarWikidata(fontes, pendentes, avisar))) resolvidos.set(gid, [k, q, k ? 'Wikidata' : 'Wikidata (sem Open Library)']);
      } catch (e) { if (!(e instanceof O.ErroFonte)) throw e; avisos.push(`Busca no Wikidata pulada: ${e.message} Os livros que dependiam dela ficaram como não encontrados.`); }
    }
    for (const g of grupos.values()) for (const l of g.livros) [l.chave, l.qid, l.metodo] = resolvidos.get(g.id) || ['', '', ''];
    // 7. Dados das obras, 40 por pedido.
    avisar('Lendo assuntos das obras');
    Object.assign(docs, await fontes.olDocs([...new Set(livros.map((l) => l.chave).filter((k) => k && !docs[k]))].sort()));
    // 8. Gêneros, séries e títulos em português, 25 obras por consulta.
    avisar('Lendo gêneros e séries no Wikidata');
    let wd = {};
    try {
      wd = await fontes.wdObras({ olIds: [...new Set(livros.filter((l) => l.chave).map((l) => l.chave.split('/').pop()))].sort(),
        qids: [...new Set(livros.filter((l) => l.qid && !l.chave).map((l) => l.qid))].sort() });
    } catch (e) { if (!(e instanceof O.ErroFonte)) throw e; avisos.push(`Gêneros e séries ficaram de fora: ${e.message} Use Reprocessar estante mais tarde.`); }
    for (const l of livros) {
      const w = (l.chave ? wd[l.chave.split('/').pop()] : wd[l.qid]) || {};
      let d;
      if (l.chave) d = docs[l.chave] || { key: l.chave, titulo: w.en || l.titulo, autores: l.autores };
      else if (l.qid) d = { key: '', titulo: w.en || w.pt || l.titulo, autores: w.autores?.length ? w.autores : l.autores };
      else { l.obra = null; continue; }
      l.obra = { ...d, qid: w.qid || l.qid, pt: w.pt || '', en: w.en || '', generos: w.generos || {}, generos_en: w.generos_en || {},
        series: w.series || {}, seguintes: w.seguintes || {}, titulo_exibir: w.pt || l.titulo, link: O.link(l.chave, w.qid || l.qid) };
      l.paginas ||= d.paginas ?? null;
    }
    avisar('Procurando continuações de séries');
    let series = [];
    try { series = await O.proximosDaSerie(fontes, livros); } catch (e) { if (!(e instanceof O.ErroFonte)) throw e; avisos.push(`Séries ficaram de fora: ${e.message}`); }
    gravar('estante', { importado_em: new Date().toISOString(), duracao: Math.round((Date.now() - inicio) / 1000), usuario, mapa, livros, avisos, perfil: O.montarPerfil(livros), series });
    return { ok: true };
  }

  async function importar(avisar, pedido) {
    let token, usuario;
    if (pedido.token) {
      token = skoob.limparToken(pedido.token); usuario = skoob.idDoToken(token);
      if (!usuario) throw new skoob.ErroSkoob('Esse token não parece válido. Ele começa com eyJ e tem dois pontos no meio.');
    } else if (pedido.email) {
      avisar('Entrando no Skoob');
      ({ token, usuario } = await skoob.entrar(pedido.email, pedido.senha || ''));
    } else {
      const s = sessao && lerSessao(sessao);
      if (!s) throw new skoob.ErroSkoob('Entre no Skoob de novo: o login só dura enquanto o servidor estiver de pé.');
      ({ token, usuario } = s);
    }
    avisar('Lendo a estante');
    let brutos;
    try {
      brutos = await skoob.lerEstante(token, usuario, (p, t, n) => avisar(`Lendo a estante (${n} livros até agora)`, p, t));
    } catch (e) { if (!pedido.token && !pedido.email && sessao) { encerrarSessao(sessao); sessao = null; } throw e; }
    if (!brutos.length) throw new skoob.ErroSkoob('A estante veio vazia. Confira se a conta tem livros cadastrados.');
    if (sessao) encerrarSessao(sessao);
    sessao = abrirSessao('livros', { token, usuario });   // só na memória
    gravar('estante-bruta', { usuario, itens: brutos });
    return processar(avisar, brutos, usuario);
  }

  /** Estante exportada pelo navegador (comando colado no Console do Skoob): { skoob: 1, usuario, itens }. */
  async function importarArquivo(avisar, dados) {
    const itens = Array.isArray(dados?.itens) ? dados.itens.filter((x) => x && typeof x === 'object') : null;
    if (!itens) throw new skoob.ErroSkoob('Esse arquivo não é a estante exportada do Skoob. Use o arquivo estante-skoob.json que o comando baixa.');
    if (!itens.length) throw new skoob.ErroSkoob('O arquivo veio sem livros. Confira se a conta tem livros cadastrados e rode o comando de novo.');
    const usuario = String(dados.usuario || '');
    gravar('estante-bruta', { usuario, itens });
    return processar(avisar, itens, usuario);
  }

  async function reprocessar(avisar) {
    const bruto = ler('estante-bruta');
    if (!bruto) throw new skoob.ErroSkoob('Nenhuma estante importada ainda. Importe pela tela Perfil.');
    return processar(avisar, bruto.itens, bruto.usuario);
  }

  /** Tarefa: a página recebe {tarefa} e consulta /api/tarefa (progresso no formato do antigo). */
  const tarefa = (fn) => ({ tarefa: iniciarTarefa((progresso) => fn((etapa, atual = 0, total = 0) => progresso(etapa, total ? { atual, total } : null))) });

  registrarAdaptador('livros', {
    id: 'skoob', midias: ['livros'],
    importar: (pedido) => importar(() => {}, pedido),
    resolver: async (livros) => livros,
    metadados: async (k) => (await fontes.olDocs([k]))[k] || null,
    candidatos: (livros) => O.candidatos(fontes, livros),
    gosto: (l) => O.peso(l),
    pesosPadrao: () => ({ genero: 2, assuntos: 1, autor: 0.5, ambientacao: 0.5, epoca: 0.5, tamanho: 0, popularidade: 1 }),
    continuacoes: (livros) => O.proximosDaSerie(fontes, livros),
  });

  return {
    /** O email do Skoob do .env (SKOOB_EMAIL), para já vir preenchido. A senha nunca é guardada. */
    'GET /api/livros/config': () => ({ email: config.skoobEmail }),
    'GET /api/livros/estante': () => {
      const e = ler('estante');
      const temSessao = !!(sessao && lerSessao(sessao));
      if (!e) return { vazio: true, sessao: temSessao };
      return { importado_em: e.importado_em, duracao: e.duracao, livros: e.livros, perfil: e.perfil, series: e.series, avisos: e.avisos, sessao: temSessao };
    },
    'GET /api/livros/diagnostico': () => {
      const bruto = ler('estante-bruta'), e = ler('estante');
      if (!bruto) return { vazio: true };
      const ls = e?.livros || [], metodos = {};
      for (const l of ls) metodos[l.metodo || 'não encontrado'] = (metodos[l.metodo || 'não encontrado'] || 0) + 1;
      return { mapa: e?.mapa || skoob.detectarCampos(bruto.itens), exemplo: bruto.itens.slice(0, 2), total: bruto.itens.length,
        com_isbn: ls.filter((l) => l.isbn13 || l.isbn10 || l.isbn).length, com_original: ls.filter((l) => l.titulo_original).length, metodos };
    },
    'POST /api/livros/importar': (req, url, corpo) => {
      const p = json(corpo);
      if (p.email && !p.senha) throw erro(400, 'Preencha email e senha, ou cole um token.');
      return tarefa((avisar) => importar(avisar, p));
    },
    'POST /api/livros/importar-arquivo': (req, url, corpo) => tarefa((avisar) => importarArquivo(avisar, json(corpo))),
    'POST /api/livros/sair': () => { if (sessao) encerrarSessao(sessao); sessao = null; return { ok: true }; },
    'POST /api/livros/reprocessar': () => tarefa(reprocessar),
    'POST /api/livros/recomendacoes': () => tarefa(async (avisar) => {
      const e = ler('estante');
      if (!e) throw new skoob.ErroSkoob('Nenhuma estante importada ainda. Importe pela tela Perfil.');
      return O.candidatos(fontes, e.livros, avisar);
    }),
    'POST /api/livros/corrigir': (req, url, corpo) => {
      const p = json(corpo);
      if (!p.id) throw erro(400, 'Falta dizer qual livro corrigir.');
      if (p.link && !O.lerCorrecao(p.link)) throw erro(400, 'Não reconheci o link. Cole o endereço da obra na Open Library (openlibrary.org/works/OL...W) ou do item no Wikidata (Q...).');
      const correcoes = ler('correcoes', {});
      if (p.link) correcoes[p.id] = p.link; else delete correcoes[p.id];
      gravar('correcoes', correcoes);
      return tarefa(reprocessar);
    },
    'POST /api/livros/opcoes': async (req, url, corpo) => {
      const p = json(corpo);
      const livro = (ler('estante')?.livros || []).find((l) => l.id_correcao === p.id);
      if (!livro) throw erro(404, 'Não achei esse livro na estante.');
      try { return { opcoes: await O.opcoesBusca(fontes, livro) }; } catch (e) { throw erro(502, `A Open Library não respondeu: ${e.message}`); }
    },
    'POST /api/livros/apagar-estante': () => { apagar('estante'); apagar('estante-bruta'); return { ok: true }; },
    'POST /api/livros/limpar-cache': () => { fontes.limpar(); return { ok: true }; },
  };
}
