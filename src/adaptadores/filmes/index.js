/**
 * Adaptador de filmes: Letterboxd (importação) + TMDB (catálogo) + MovieLens (relações entre filmes).
 * Contrato: importar, resolver, metadados, candidatos, gosto, pesosPadrao, continuacoes.
 * As contas ficam no motor.js, próprio dos filmes; aqui ficam os dados e a busca de candidatos.
 */
import { lerZip } from '../../util/zip.js';
import { nk, emParalelo, lerCsv, erroFatal } from '../../util/comum.js';
import { lerCache, gravarCache, gravarObra, emTransacao } from '../../banco.js';
import { tmdb, compactarRec, procurarFilme, Catalogo, temChave } from './tmdb.js';
import { GN, PESOS, montarHistorico, montarPerfil, pontuar, aplicarAjustes, mesmaEquipe, montarLista } from './motor.js';
import { ajustarPopularidade } from '../../motor/popularidade.js';
import { Relacoes } from './movielens.js';
import { Ajustes } from '../../util/ajustes.js';

export const MIDIA = 'filmes';
const DIAS = (n) => n * 86400;

/**
 * Filtro de duração, em minutos: { de, ate }, cada um opcional. null quando não há filtro. Filme sem duração no TMDB
 * fica de fora (não dá para saber se serve). Pedir menos de 40 minutos traz os curtas, que por padrão não entram.
 */
export function lerDuracao(d) {
  const minutos = (x) => { const n = Math.round(+x); return x !== '' && x != null && n > 0 ? n : null; };
  let de = minutos(d?.de), ate = minutos(d?.ate);
  if (de == null && ate == null) return null;
  if (de != null && ate != null && de > ate) [de, ate] = [ate, de];
  return { de, ate, querCurtas: Math.min(de ?? Infinity, ate ?? Infinity) < 40, serve: (rt) => rt > 0 && (de == null || rt >= de) && (ate == null || rt <= ate) };
}

export const OPCOES_PADRAO = { modo: 'normal', popularidade: 'equilibrado', curtas: false, watchlist: 'selo' };

/** Obra do modelo comum a partir dos detalhes do TMDB (contrato: metadados). */
export function paraObra(ft) {
  const p = (lista, papel) => (lista || []).map(([id, nome]) => ({ nome, papel, idExterno: String(id) }));
  return {
    midia: MIDIA, idsExternos: { tmdb: String(ft.id), ...(ft.imdb ? { imdb: ft.imdb } : {}) },
    tituloOriginal: ft.o, tituloPt: ft.t, ano: ft.y,
    criadores: [...p(ft.dir, 'direcao'), ...p(ft.wri, 'roteiro'), ...p(ft.cast, 'elenco')],
    generos: (ft.g || []).map((g) => GN[g]).filter(Boolean), tags: (ft.kw || []).map((k) => k[1]),
    popularidade: ft.vc, franquia: ft.coll ? { id: String(ft.coll[0]), nome: ft.coll[1], posicao: null } : null,
  };
}

/* =====================================================================
   importar: lê o .zip (ou os .csv) do Letterboxd
   ===================================================================== */
function tipoCsv(caminho) {
  const p = caminho.toLowerCase(), base = p.split('/').pop();
  if (/(^|\/)(deleted|orphaned|lists)\//.test(p)) return null;
  if (p.includes('likes/')) return base === 'films.csv' ? 'likes' : null;
  return { 'watched.csv': 'watched', 'ratings.csv': 'ratings', 'watchlist.csv': 'watchlist', 'diary.csv': 'diary', 'profile.csv': 'profile', 'films.csv': 'likes' }[base] || null;
}

/** Junta os arquivos da exportação num histórico: { user, display, films: [{k,n,y,r,l,fav,d,us}], wl }. */
export function lerExportacao(arquivos) {
  const T = {};
  if (![...arquivos.keys()].some((n) => /\.csv$/i.test(n))) throw new Error('Este arquivo não é a exportação do Letterboxd. Envie o .zip de Settings, Data, Export your data, ou os .csv que vêm dentro dele.');
  for (const [nome, dados] of arquivos) {
    if (!/\.csv$/i.test(nome)) continue;
    const ty = tipoCsv(nome); if (ty) T[ty] = dados.toString('utf8');
  }
  if (!T.watched && !T.ratings && !T.diary) {
    const imdb = [...arquivos.values()].some((d) => /^\uFEFF?"?Const"?,/.test(d.toString('utf8', 0, 40)));
    throw new Error(imdb ? 'Esta é uma lista do IMDb. Importe-a primeiro no Letterboxd (letterboxd.com/import) e envie aqui a exportação de lá.'
      : 'Faltam os filmes vistos: o .zip do Letterboxd traz watched.csv e ratings.csv. Envie o arquivo inteiro, como ele foi baixado.');
  }
  const ent = new Map(), wl = new Map();
  const pegar = (row) => {
    const n = row.Name, y = +row.Year || null, k = nk(n) + '|' + (y || '');
    let e = ent.get(k); if (!e) { e = { k, n, y, r: null, l: false, fav: false, d: '', us: [] }; ent.set(k, e); }
    const u = row['Letterboxd URI']; if (u && !e.us.includes(u)) e.us.push(u);
    return e;
  };
  const depois = (a, b) => (b && b > (a || '')) ? b : a;
  if (T.watched) lerCsv(T.watched).forEach((r) => { if (r.Name) { const e = pegar(r); e.d = depois(e.d, r.Date); } });
  // do diário só a data: a nota atual é a do ratings.csv
  if (T.diary) lerCsv(T.diary).forEach((r) => { if (r.Name) { const e = pegar(r); e.d = depois(e.d, r['Watched Date'] || r.Date); } });
  if (T.ratings) lerCsv(T.ratings).forEach((r) => { if (r.Name) { const e = pegar(r); if (+r.Rating) e.r = +r.Rating; } });
  const porUri = () => { const m = new Map(); for (const e of ent.values()) for (const u of e.us) m.set(u, e); return m; };
  if (T.likes) { const pu = porUri(); lerCsv(T.likes).forEach((r) => { if (!r.Name) return; const e = pu.get(r['Letterboxd URI']) || ent.get(nk(r.Name) + '|' + (+r.Year || '')); if (e) e.l = true; }); }
  if (T.watchlist) lerCsv(T.watchlist).forEach((r) => { if (r.Name) { const y = +r.Year || null, k = nk(r.Name) + '|' + (y || ''); if (!ent.has(k)) wl.set(k, { k, n: r.Name, y, id: null }); } });
  const prof = T.profile ? lerCsv(T.profile)[0] : null;
  const user = prof?.Username || '';
  const favUris = String(prof?.['Favorite Films'] || '').split(',').map((x) => x.trim()).filter(Boolean);
  { const pu = porUri(); favUris.forEach((u) => { const e = pu.get(u); if (e) e.fav = true; }); }
  if (!ent.size) throw new Error('A exportação está certa, mas não tem nenhum filme visto. Marque alguns filmes no Letterboxd e exporte de novo.');
  return { user, display: prof?.['Given Name'] || user || 'Seu perfil', films: [...ent.values()], wl: [...wl.values()] };
}

/** O .zip, um .csv, ou os .csv soltos num JSON { nome: texto } (o Safari descompacta o .zip sozinho ao baixar). */
export function arquivosDoEnvio(nome, buf) {
  if (nome === 'arquivos.json') return new Map(Object.entries(JSON.parse(buf.toString('utf8'))).map(([n, t]) => [n, Buffer.from(String(t))]));
  if (/\.zip$/i.test(nome) || (buf.length > 3 && buf.readUInt32LE(0) === 0x04034b50)) return lerZip(buf);
  return new Map([[nome, buf]]);
}

/** resolver: liga cada título a um filme do TMDB (casamento exato, cache de 30 dias). */
export async function resolver(db, entradas, progresso) {
  const faltam = [];
  for (const e of entradas) {
    const c = lerCache(db, 'tmdb:m4:' + e.k);
    if (c !== undefined) e.id = c || null; else faltam.push(e);
  }
  if (faltam.length) await emParalelo(faltam, 10, async (e) => {
    const id = await procurarFilme(e.n, e.y);
    gravarCache(db, 'tmdb:m4:' + e.k, id || 0, DIAS(30));
    e.id = id;
  }, (p, d, t) => progresso?.(`Encontrando os filmes no TMDB: ${d} de ${t}`, p));
}

/* =====================================================================
   Estado de um usuário: histórico importado, watchlist e ajustes
   ===================================================================== */
const N_VIZINHOS = 700, N_SEMENTES = 80, N_PESSOAS = 15, N_TEMAS = 10, HORAS_CONTEXTO = 12;
const hoje = () => new Date().toISOString().slice(0, 10);

export class Filmes {
  constructor(db, pasta) {
    this.db = db; this.catalogo = new Catalogo(db);
    this.relacoes = new Relacoes(pasta); this.ajustes = new Ajustes(pasta);
    this.contextos = new Map();
  }

  ftDe = (id) => this.catalogo.feat.get(id) || null;

  /** Importa a exportação e grava no banco. Devolve o nome do usuário. */
  async importar(nome, buf, progresso) {
    if (!temChave()) throw erroFatal('Falta a chave do TMDB no .env do servidor (TMDB_API_KEY).');
    progresso('Lendo a exportação…');
    this.db.prepare("DELETE FROM cache WHERE (chave LIKE 'tmdb:%' OR chave LIKE 'ext:%') AND expira < ?").run(Date.now());
    const D = lerExportacao(arquivosDoEnvio(nome, buf));
    const usuario = D.user || 'letterboxd';
    await resolver(this.db, [...D.films, ...D.wl], progresso);
    const ids = D.films.filter((f) => f.id).map((f) => f.id);
    // quantos são novos desde a última importação (null na primeira)
    const antes = new Set(this.db.prepare("SELECT json_extract(extras, '$.tmdb') AS id FROM registros WHERE midia = ? AND usuario = ?").all(MIDIA, usuario).map((r) => r.id));
    const novos = antes.size ? new Set(ids.filter((id) => !antes.has(id))).size : null;
    await this.catalogo.carregar(ids, (p, d, t) => progresso(`Lendo direção, elenco e temas dos seus filmes: ${d} de ${t}`, p));
    emTransacao(this.db, () => {
      this.db.prepare('DELETE FROM registros WHERE midia = ? AND usuario = ?').run(MIDIA, usuario);
      const ins = this.db.prepare('INSERT OR REPLACE INTO registros (midia, usuario, obra, nota, favorito, curtido, status, data, extras) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
      const semId = [];
      for (const f of D.films) {
        const ft = f.id ? this.ftDe(f.id) : null;
        if (!ft) { semId.push({ k: f.k, n: f.n, y: f.y, r: f.r, l: f.l, fav: f.fav, d: f.d }); continue; }
        const obra = gravarObra(this.db, MIDIA, 'tmdb', ft.id, ft.t, ft.y, paraObra(ft));
        ins.run(MIDIA, usuario, obra, f.r ? f.r / 5 : null, f.fav ? 1 : 0, f.l ? 1 : 0, 'completo', f.d || null, JSON.stringify({ tmdb: f.id, k: f.k, n: f.n, y: f.y, r: f.r, us: f.us }));
      }
      this.db.prepare('INSERT OR REPLACE INTO perfis (midia, usuario, dados, importado) VALUES (?, ?, ?, ?)').run(MIDIA, usuario,
        JSON.stringify({ display: D.display, wl: D.wl.map(({ k, n, y, id }) => ({ k, n, y, id })), semId }), Date.now());
    });
    // já deixa os candidatos prontos: é a parte demorada, e só na primeira vez
    await this.contexto(usuario, progresso);
    return { usuario, novos };
  }

  usuarios() {
    return this.db.prepare('SELECT usuario, dados, importado FROM perfis WHERE midia = ? ORDER BY importado DESC').all(MIDIA)
      .map((p) => ({ usuario: p.usuario, nome: JSON.parse(p.dados).display, importado: p.importado }));
  }

  apagar(usuario) {
    emTransacao(this.db, () => { for (const t of ['registros', 'perfis']) this.db.prepare(`DELETE FROM ${t} WHERE midia = ? AND usuario = ?`).run(MIDIA, usuario); });
    this.contextos.delete(usuario); this.ajustes.limpar(usuario);
  }

  /** O histórico guardado: { user, display, films, wl, at }. Os detalhes dos filmes ficam no catálogo. */
  async dados(usuario) {
    const p = this.db.prepare('SELECT dados, importado FROM perfis WHERE midia = ? AND usuario = ?').get(MIDIA, usuario);
    if (!p) return null;
    const extra = JSON.parse(p.dados);
    const regs = this.db.prepare('SELECT favorito, curtido, data, extras FROM registros WHERE midia = ? AND usuario = ?').all(MIDIA, usuario);
    const films = regs.map((r) => { const x = JSON.parse(r.extras); return { k: x.k, n: x.n, y: x.y, r: x.r ?? null, l: !!r.curtido, fav: !!r.favorito, d: r.data || '', id: x.tmdb, us: x.us || [] }; });
    for (const s of extra.semId || []) films.push({ ...s, id: null, us: [] });
    await this.catalogo.carregar(films.filter((f) => f.id).map((f) => f.id));
    return { user: usuario, display: extra.display, films, wl: extra.wl || [], at: p.importado };
  }

  /* =====================================================================
     gosto: histórico do motor (duplicatas e coletâneas juntadas)
     ===================================================================== */
  historico(D) {
    const filmes = D.films.filter((f) => f.id && this.ftDe(f.id)).map((f) => ({ ...f, ft: this.ftDe(f.id) }));
    // duplicatas e coletâneas: mesmo diretor e um título começa com o outro; nunca sequências
    const porDiretor = new Map();
    for (const f of filmes) { const d = f.ft.dir?.[0]?.[0]; if (d) (porDiretor.get(d) || porDiretor.set(d, []).get(d)).push(f); }
    for (const grupo of porDiretor.values()) {
      if (grupo.length < 2) continue;
      grupo.sort((a, b) => nk(a.n).length - nk(b.n).length);
      for (let i = 0; i < grupo.length; i++) {
        const base = grupo[i]; if (base.dup) continue;
        const tb = nk(base.n); if (tb.length < 6) continue;
        for (let j = i + 1; j < grupo.length; j++) {
          const outro = grupo[j];
          if (outro.dup || !nk(outro.n).startsWith(tb)) continue;
          if (base.y && outro.y && Math.abs(base.y - outro.y) > 1) continue;
          if (base.ft.coll && outro.ft.coll && base.ft.coll[0] === outro.ft.coll[0]) continue;
          const sufixo = String(outro.n).slice(String(base.n).length).trim();
          if (/^[:\-–(]?\s*(\d|[ivx]+\b|part|chapter|vol)/i.test(sufixo) || /[²³]/.test(sufixo)) continue;
          outro.dup = base.id;
          if (outro.r && base.r) base.r = (base.r + outro.r) / 2; else base.r = base.r || outro.r;
          base.l = base.l || outro.l; base.fav = base.fav || outro.fav;
          (base.juntos = base.juntos || []).push(outro.n);
        }
      }
    }
    return montarHistorico(filmes.filter((f) => !f.dup));
  }

  /* =====================================================================
     candidatos: um conjunto amplo, de várias fontes. A nota completa vem depois.
     ===================================================================== */
  /** Os recomendados do TMDB para um filme (até 20), com o peso pela posição. */
  recomendadosDe = (id) => this.catalogo.lista('rec:' + id, async () => {
    const d = await tmdb(`/movie/${id}/recommendations`);
    return (d.results || []).filter((r) => !r.adult).map(compactarRec);
  });

  async candidatos(hist, watchlist, progresso) {
    const cat = this.catalogo, ids = new Set(watchlist);
    const juntar = (lista, minimo = 50) => { for (const m of lista) if (!m.adult && (m.vc || 0) >= minimo) ids.add(m.id); };
    const vistos = [...hist.filmes].sort((a, b) => b.e - a.e), P = montarPerfil(hist, hist.filmes.map((f) => f.ft));
    // 1. MovieLens: quem gostou do que você gostou
    const soma = new Map();
    for (const f of vistos) { const v = this.relacoes.de(f.id); if (v) v.ids.forEach((id, i) => soma.set(id, (soma.get(id) || 0) + Math.max(0, 1 + f.e) * v.pesos[i])); }
    const jaVi = new Set(vistos.map((f) => f.id));
    [...soma].filter(([id]) => !jaVi.has(id)).sort((a, b) => b[1] - a[1]).slice(0, N_VIZINHOS).forEach(([id]) => ids.add(id));
    // 2. recomendados do TMDB: os dos seus filmes preferidos e os dos que o MovieLens não conhece (os mais novos)
    const sementes = [...vistos.filter((f) => f.e > 0).slice(0, N_SEMENTES), ...vistos.filter((f) => f.e > 0 && !this.relacoes.conhece(f.id))];
    const recomendados = new Map();
    // 3. filmografias e temas de maior peso; 4. bem avaliados e novidades conhecidas
    const fortes = (g, n) => [...P.est.values()].filter((x) => x.g === g && x.n >= 2 && x.gosto > 0).sort((a, b) => b.gosto * P.raridade(b.ch) - a.gosto * P.raridade(a.ch)).slice(0, n).map((x) => x.ch.split(':')[1]);
    const descobrir = (nome, params, paginas = 1) => Array.from({ length: paginas }, (_, i) => async () => juntar(await cat.lista(`d:${nome}:${i + 1}`, async () => {
      const d = await tmdb('/discover/movie', { include_adult: 'false', page: i + 1, ...params });
      return (d.results || []).map(compactarRec);
    })));
    const ano = new Date().getFullYear();
    const buscas = [
      ...[...new Set(sementes)].map((f) => async () => { const l = await this.recomendadosDe(f.id); juntar(l); recomendados.set(f.id, l.map((m, i) => [m.id, 1 / (1 + i / 10)])); }),
      ...fortes('diretor', N_PESSOAS).map((id) => async () => juntar(await cat.lista('dir:' + id, async () => {
        const d = await tmdb(`/person/${id}/movie_credits`);
        return (d.crew || []).filter((m) => m.job === 'Director').map(compactarRec);
      }))),
      ...fortes('tema', N_TEMAS).flatMap((id) => descobrir('tema:' + id, { with_keywords: id, sort_by: 'vote_count.desc' })),
      ...descobrir('melhores', { sort_by: 'vote_average.desc', 'vote_count.gte': 3000 }, 10),
      ...[0, 1, 2, 3].flatMap((n) => descobrir('ano:' + (ano - n), { primary_release_year: ano - n, sort_by: 'vote_count.desc' }, 3)),
    ];
    await emParalelo(buscas, 20, (b) => b(), (p) => progresso?.('Procurando candidatos pelo seu gosto', p));
    for (const id of jaVi) ids.delete(id);
    await cat.carregar([...ids], (p, d, t) => progresso?.(`Lendo os detalhes dos candidatos: ${d} de ${t}`, p));
    return { fts: [...ids].map(this.ftDe).filter(Boolean), recomendados };
  }

  /** Coleções dos candidatos trocadas pelo próximo filme que a pessoa não viu, com a nota do próprio filme. */
  async proximosDasFranquias(fts, vistos, bloqueados, progresso) {
    const colecoes = new Set(fts.map((f) => f.coll?.[0]).filter(Boolean)), proximo = new Map();
    await emParalelo([...colecoes], 20, async (col) => {
      const partes = await this.partesDaColecao(col);
      const p = partes.filter((x) => x.d && x.d <= hoje() && !vistos.has(x.id) && !bloqueados.has(x.id)).sort((a, b) => a.d.localeCompare(b.d))[0];
      if (p) proximo.set(col, p.id);
    }, (p) => progresso?.('Conferindo as franquias', p));
    await this.catalogo.carregar([...proximo.values()]);
    const ids = new Set(fts.filter((f) => !f.coll || !proximo.has(f.coll[0])).map((f) => f.id));
    for (const id of proximo.values()) ids.add(id);
    return [...ids].map(this.ftDe).filter(Boolean);
  }

  partesDaColecao = (col) => this.catalogo.lista('col:' + col, async () => {
    const d = await tmdb(`/collection/${col}`);
    return (d.parts || []).map(compactarRec);
  });

  /**
   * Perfil e candidatos já pontuados, sem os ajustes: a parte que não muda quando a pessoa mexe no botão ou no
   * modo. Fica em memória até nova importação, novo treino do MovieLens ou 12 horas.
   */
  async contexto(usuario, progresso, opcoes = {}) {
    this.relacoes.recarregar();
    const D = opcoes.D || await this.dados(usuario);
    if (!D) throw new Error('Perfil não encontrado. Importe a exportação do Letterboxd de novo.');
    const bloqueados = new Set((opcoes.ajustes || this.ajustes.ler(usuario)).filter((a) => a.acao === 'nenhuma' && a.alvo.startsWith('filme:')).map((a) => +a.alvo.slice(6)));
    const chave = [D.at, this.relacoes.lidoEm, [...bloqueados].sort()].join('|');
    const pronto = this.contextos.get(usuario);
    if (!opcoes.D && pronto?.chave === chave && Date.now() - pronto.em < HORAS_CONTEXTO * 3600e3) return pronto;
    const hist = this.historico(D), watchlist = new Set(opcoes.semWatchlist ? [] : D.wl.filter((f) => f.id).map((f) => f.id));
    const vistos = new Set(D.films.filter((f) => f.id).map((f) => f.id));
    const { fts, recomendados } = await this.candidatos(hist, watchlist, progresso);
    // fora também os que batem pelo título e ano com um filme visto que não foi achado no TMDB
    const titulos = new Set(D.films.filter((f) => !f.id).map((f) => f.k));
    const mesmo = (f) => [f.t, f.o].some((t) => t && [f.y, f.y - 1, f.y + 1].some((y) => titulos.has(nk(t) + '|' + (y || ''))));
    // e as remontagens de um filme visto (mesma equipe, até um ano de diferença, fora de coleção)
    const remontagem = (f) => !f.coll && hist.filmes.some((h) => Math.abs((h.ft.y || 0) - (f.y || 0)) <= 1 && mesmaEquipe(f, h.ft));
    const lancados = fts.filter((f) => f.d && f.d <= hoje() && !vistos.has(f.id) && !mesmo(f) && !remontagem(f));
    const prontos = opcoes.semFranquias ? lancados : (await this.proximosDasFranquias(lancados, vistos, bloqueados, progresso)).filter((f) => !mesmo(f));
    progresso?.('Calculando', null);
    const P = montarPerfil(hist, [...hist.filmes.map((f) => f.ft), ...prontos]);
    const ctx = { chave, em: Date.now(), D, hist, watchlist, P, recomendados, cs: pontuar(P, prontos, { vizinhos: this.relacoes, recomendados }) };
    if (!opcoes.D) this.contextos.set(usuario, ctx);
    return ctx;
  }

  /** A lista para um usuário, no modo pedido, com os ajustes dele. */
  async recomendar(usuario, opcoes = {}, progresso, teste = {}) {
    const O = { ...OPCOES_PADRAO, ...opcoes }, ajustes = teste.ajustes || this.ajustes.ler(usuario);
    const ctx = await this.contexto(usuario, progresso, teste);
    await this.catalogo.carregar(ajustes.filter((a) => a.alvo.startsWith('filme:')).map((a) => +a.alvo.slice(6)));
    const duracao = lerDuracao(O.duracao), curtas = O.curtas || duracao?.querCurtas;
    let cs = ctx.cs.filter((c) => (curtas || !c.ft.rt || c.ft.rt >= 40) && !(O.watchlist === 'excluir' && ctx.watchlist.has(c.id)));
    cs = aplicarAjustes(ctx.P, cs, ajustes, { vizinhos: this.relacoes, ftDe: this.ftDe, watchlist: ctx.watchlist });
    ajustarPopularidade(cs, O.popularidade, (c) => c.ft.vc, { campo: 'nota' });
    cs.sort((a, b) => b.nota - a.nota);
    // a duração sai depois da conta: as notas são as mesmas e cada modo monta a lista inteira só com o que serve
    const ordem = duracao ? cs.filter((c) => duracao.serve(c.ft.rt)) : cs;
    return { ...ctx, ordem, maior: cs[0]?.nota || 0, lista: ordem.length ? montarLista(ctx.P, ordem, O.modo) : [], ajustes };
  }
}

/**
 * continuacoes: os filmes das coleções do TMDB (franquias) das quais você viu algum e que ainda não viu.
 * Cada um diz depois (ou antes) de qual filme seu ele vem. Já lançados primeiro (mais novos no topo),
 * depois os anunciados (mais próximos primeiro). gosto é a sua média na franquia, puxada para a sua média
 * geral quando você viu poucos filmes dela; a página ordena por ele.
 */
export async function continuacoes(filmes, usuario, progresso) {
  const D = await filmes.dados(usuario);
  if (!D) throw new Error('Perfil não encontrado.');
  const bloqueios = new Set(filmes.ajustes.ler(usuario).filter((a) => a.acao === 'nenhuma').map((a) => a.alvo));
  const vistos = new Set(D.films.filter((f) => f.id).map((f) => f.id));
  const titulos = new Set(D.films.filter((f) => !f.id).map((f) => f.k));
  const colecoes = new Map();
  for (const id of vistos) { const ft = filmes.ftDe(id); if (ft?.coll && !bloqueios.has('franquia:' + ft.coll[0])) colecoes.set(ft.coll[0], ft.coll[1]); }
  // curtido ou favorito sem nota conta como 4,5; os demais sem nota não contam
  const notas = new Map(D.films.filter((f) => f.id).map((f) => [f.id, f.r || (f.l || f.fav ? 4.5 : null)]));
  const dadas = [...notas.values()].filter(Boolean), media = dadas.length ? dadas.reduce((a, b) => a + b, 0) / dadas.length : 3;
  const out = [];
  await emParalelo([...colecoes.keys()], 10, async (col) => {
    const partes = await filmes.partesDaColecao(col);
    const ord = partes.slice().sort((a, b) => (a.d || '9999').localeCompare(b.d || '9999'));
    const meus = ord.filter((p) => vistos.has(p.id));
    const minhas = meus.map((m) => notas.get(m.id)).filter(Boolean), soma = minhas.reduce((a, b) => a + b, 0);
    const gosto = (soma + media) / (minhas.length + 1), sua = minhas.length ? soma / minhas.length : null;
    for (const p of ord) {
      if (vistos.has(p.id) || bloqueios.has('filme:' + p.id)) continue;
      if ([p.t, p.o].some((t) => t && titulos.has(nk(t) + '|' + (p.y || '')))) continue;
      const antes = meus.filter((m) => (m.d || '') <= (p.d || '9999')).pop();
      const depois = meus.find((m) => (m.d || '') > (p.d || '9999'));
      out.push({ ...p, colecao: colecoes.get(col), col, gosto, sua, depoisDe: antes?.t || null, antesDe: antes ? null : depois?.t || null, lancado: !!p.d && p.d <= hoje() });
    }
  }, (pr, d, t) => progresso?.(`Lendo as coleções dos seus filmes: ${d} de ${t}`, pr));
  const lancados = out.filter((c) => c.lancado).sort((a, b) => b.d.localeCompare(a.d));
  const anunciados = out.filter((c) => !c.lancado).sort((a, b) => (a.d || '9999').localeCompare(b.d || '9999'));
  return { lancados, anunciados, colecoes: colecoes.size };
}

/** O adaptador de filmes no formato do contrato (src/adaptadores/contrato.js). */
export function adaptadorFilmes(filmes) {
  return {
    id: 'letterboxd-tmdb',
    midias: [MIDIA],
    importar: async (nome, buf, progresso) => (await filmes.importar(nome, buf, progresso)).usuario,
    resolver: (entradas, progresso) => resolver(filmes.db, entradas, progresso),
    metadados: async (id) => { const ft = await filmes.catalogo.detalhe(id); return ft ? paraObra(ft) : null; },
    candidatos: (hist, watchlist, progresso) => filmes.candidatos(hist, watchlist, progresso),
    gosto: (r) => r.r ? r.r / 5 : null,
    pesosPadrao: () => PESOS,
    continuacoes: (usuario, progresso) => continuacoes(filmes, usuario, progresso),
    filtrosExtras: [],
  };
}
