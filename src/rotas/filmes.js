/** API dos filmes. A página fala só com estas rotas; o TMDB, o IMDb e o OMDb são chamados daqui. */
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Filmes, OPCOES_PADRAO, adaptadorFilmes, continuacoes } from '../adaptadores/filmes/index.js';
import { explicar, GENEROS, MODOS } from '../adaptadores/filmes/motor.js';
import { NotasImdb, notasRotten } from '../adaptadores/filmes/notas.js';
import { registrarAdaptador } from '../adaptadores/index.js';
import { temChave } from '../adaptadores/filmes/tmdb.js';
import { chavesConfiguradas } from '../config.js';
import { iniciarTarefa } from '../util/tarefas.js';

const TREINO = fileURLToPath(new URL('../adaptadores/filmes/movielens.js', import.meta.url));
const pedido = (corpo) => JSON.parse(corpo.toString() || '{}');
const erro400 = (m) => Object.assign(new Error(m), { status: 400 });

export function rotasFilmes(db, pasta) {
  const filmes = new Filmes(db, pasta), imdb = new NotasImdb(pasta);
  registrarAdaptador('filmes', adaptadorFilmes(filmes));
  const usuarioDe = (url) => { const u = url.searchParams.get('usuario'); if (!u) throw erro400('Falta o usuário.'); return u; };
  const relacoes = () => { filmes.relacoes.recarregar(); return { existe: filmes.relacoes.existe, criado: filmes.relacoes.criado, filmes: filmes.relacoes.vizinhos.size }; };
  /** Nota do IMDb de um filme: { im, iv } (nota e votos). */
  const notaImdb = (id) => { const n = imdb.de(filmes.ftDe(id)?.imdb); return n ? { im: n.nota, iv: n.votos } : { im: null, iv: null }; };
  let treino = null;

  /** Candidato no formato da página. compat: 0 a 100, em relação à melhor sugestão. */
  function enxuto(P, c, maior) {
    const f = c.ft;
    return {
      id: c.id, t: f.t, o: f.o, d: f.d, y: f.y, g: f.g, p: f.p, va: f.va, vc: f.vc, l: f.l, rt: f.rt, ctry: f.ctry, ...notaImdb(c.id),
      compat: Math.max(1, Math.min(100, Math.round(100 * c.nota / maior))), descoberta: c.descoberta, wl: c.watchlist,
      exp: explicar(P, c).map((x) => ({ ...x, v: Math.round(x.v * 100) / 100 })),
    };
  }

  return {
    'GET /api/filmes/config': () => ({ temChave: temChave(), temOmdb: chavesConfiguradas().omdb, opcoesPadrao: OPCOES_PADRAO, modos: MODOS, generos: GENEROS, movielens: relacoes() }),
    'GET /api/filmes/usuarios': () => filmes.usuarios(),
    'DELETE /api/filmes/perfil': (req, url) => { filmes.apagar(usuarioDe(url)); return { ok: true }; },
    'GET /api/filmes/perfil': async (req, url) => {
      const D = await filmes.dados(usuarioDe(url));
      if (!D) return { _status: 404, erro: 'Perfil não encontrado.' };
      const hist = filmes.historico(D), feat = {};
      for (const f of D.films) { const ft = f.id && filmes.ftDe(f.id); if (ft) feat[f.id] = ft; }
      const obras = hist.filmes.map((f) => ({ id: f.id, n: f.n, y: f.y, r: f.r ?? null, l: !!f.l, fav: !!f.fav, d: f.d, juntos: f.juntos || [] }));
      return { D, obras, feat, ajustes: filmes.ajustes.ler(D.user) };
    },

    /** Corpo: o .zip (ou um .csv) da exportação, cru. Nome do arquivo em ?nome=. */
    'POST /api/filmes/importar': async (req, url, corpo) => {
      const nome = url.searchParams.get('nome') || 'exportacao.zip';
      if (!corpo?.length) throw erro400('Arquivo vazio.');
      return { tarefa: iniciarTarefa(async (progresso) => ({ usuario: await filmes.importar(nome, corpo, progresso) })) };
    },

    /** Corpo JSON: { usuario, opcoes: { modo, popularidade, curtas, watchlist, duracao: { de, ate } } }. */
    'POST /api/filmes/recomendar': (req, url, corpo) => {
      const { usuario, opcoes = {} } = pedido(corpo);
      if (!usuario) throw erro400('Falta o usuário.');
      return {
        tarefa: iniciarTarefa(async (progresso) => {
          const inicio = Date.now();
          const [R] = await Promise.all([filmes.recomendar(usuario, opcoes, progresso), imdb.preparar()]);
          // a compatibilidade é sempre em relação à melhor sugestão sem o filtro de duração, para não mudar com ele
          const maior = Math.max(...R.lista.map((c) => c.nota), opcoes.duracao ? R.maior : 0, 0.1), feat = {};
          for (const c of R.lista) feat[c.id] = c.ft;
          return {
            lista: R.lista.map((c) => enxuto(R.P, c, maior)), feat, ajustes: R.ajustes,
            resumo: { vistos: R.hist.filmes.length, candidatos: R.cs.length, movielens: relacoes().existe },
            segundos: Math.round((Date.now() - inicio) / 100) / 10,
          };
        }),
      };
    },

    /** Continuações: filmes das coleções do TMDB que você começou. */
    'POST /api/filmes/continuacoes': (req, url, corpo) => {
      const { usuario } = pedido(corpo);
      if (!usuario) throw erro400('Falta o usuário.');
      return { tarefa: iniciarTarefa(async (progresso) => {
        const [r] = await Promise.all([continuacoes(filmes, usuario, progresso), imdb.preparar()]);
        const todos = [...r.lancados, ...r.anunciados];
        await filmes.catalogo.carregar(todos.map((c) => c.id));
        for (const c of todos) Object.assign(c, notaImdb(c.id));
        return r;
      }) };
    },

    /** Rotten Tomatoes (OMDb) dos filmes na tela. ?ids=1,2,3 → { id: porcentagem ou null } */
    'GET /api/filmes/rotten': async (req, url) => {
      const ids = String(url.searchParams.get('ids') || '').split(',').map(Number).filter(Boolean).slice(0, 60);
      await filmes.catalogo.carregar(ids);
      return notasRotten(db, ids.map((id) => ({ id, imdb: filmes.ftDe(id)?.imdb })).filter((f) => f.imdb));
    },

    /** Ajustes do botão. POST { usuario, acao, motivos: [{ alvo, nome }], filme: { id, t } }; DELETE com ?alvo= desfaz um, sem ele apaga todos. */
    'GET /api/filmes/ajustes': (req, url) => filmes.ajustes.ler(usuarioDe(url)),
    'POST /api/filmes/ajustes': (req, url, corpo) => {
      const { usuario, acao, motivos, filme } = pedido(corpo);
      if (!usuario) throw erro400('Falta o usuário.');
      return filmes.ajustes.marcar(usuario, acao, motivos, filme);
    },
    'DELETE /api/filmes/ajustes': (req, url) => {
      const alvo = url.searchParams.get('alvo');
      return alvo ? filmes.ajustes.desfazer(usuarioDe(url), alvo) : filmes.ajustes.limpar(usuarioDe(url));
    },

    /** Treina as relações do MovieLens num processo à parte, para o servidor continuar respondendo. Um por vez. */
    'POST /api/filmes/movielens': () => {
      treino ||= iniciarTarefa((progresso) => new Promise((ok, falha) => {
        let erro = 'O treino parou no meio. Veja os logs do container.';
        const p = fork(TREINO, [], { execArgv: [] });
        p.on('message', (m) => { if (m.erro) erro = m.erro; else progresso(m.mensagem, m.progresso); });
        p.on('error', falha);
        p.on('exit', (c) => { treino = null; if (c) falha(new Error(erro)); else ok(relacoes()); });
      }));
      return { tarefa: treino };
    },
  };
}
