/** API dos filmes. A página fala só com estas rotas; o TMDB, o Wikidata e o IMDb são chamados daqui. */
import { Filmes, AJUSTES_PADRAO, GRUPOS, adaptadorFilmes, continuacoes } from '../adaptadores/filmes/index.js';
import { registrarAdaptador } from '../adaptadores/index.js';
import { notasExternas, GENEROS, temChave } from '../adaptadores/filmes/tmdb.js';
import { iniciarTarefa } from '../util/tarefas.js';
import { media } from '../motor/index.js';

const N_NOTAS = 120;

/** Candidato no formato que a página usa. O motor trabalha na escala de gosto (−1 a 1); a página mostra notas
    de 0 a 10, então pred, b, pen, attr e o peso das explicações voltam para essa escala aqui. */
const dez = (g) => g == null ? null : 5 + 5 * g;
function enxuto(c) {
  return {
    id: c.id, t: c.t, o: c.o, d: c.d, y: c.y, g: c.g, p: c.p, va: c.va, vc: c.vc, l: c.l, rt: c.rt,
    apoio: c.apoio, b: dez(c.b), pen: 5 * c.pen, pred: dez(c.pred), q: c.q, attr: 5 * c.attr,
    score: c.score, faixa: c.faixa, primeiroDe: c.primeiroDe || null,
    deQuem: (c.deQuem || []).slice(0, 3).map((f) => ({ n: f.n, fav: !!f.fav, l: !!f.l, r: f.r ?? null })),
    exp: (c.exp || []).map((x) => ({ ...x, v: 5 * x.v })),
  };
}

function resumoHist(hist) {
  return hist.obras.map((f) => ({ id: f.id, n: f.n, y: f.y, r: f.r ?? null, l: !!f.l, fav: !!f.fav, d: f.d, juntos: f.juntos || [], doFeedback: !!f.doFeedback, usado: !!f.usado,
    // assistido sem nota: a nota estimada pela pública, em estrelas (0,5 a 5), ou null se faltam votos
    est: f.estimada ? Math.round((5 + 5 * f.gosto) / 2 * 10) / 10 : null }));
}

export function rotasFilmes(db) {
  const filmes = new Filmes(db);
  registrarAdaptador('filmes', adaptadorFilmes(filmes));
  const usuarioDe = (url) => { const u = url.searchParams.get('usuario'); if (!u) throw Object.assign(new Error('Falta o usuário.'), { status: 400 }); return u; };

  async function perfil(usuario) {
    const D = await filmes.dados(usuario);
    if (!D) return null;
    const fb = filmes.feedback(usuario);
    const hist = filmes.historico(D, fb, AJUSTES_PADRAO);
    const ids = new Set([...D.films.filter((f) => f.id).map((f) => f.id), ...Object.keys(fb.visto).map(Number), ...fb.nao, ...fb.mais]);
    const feat = {};
    for (const id of ids) { const ft = filmes.ftDe(id); if (ft) feat[id] = ft; }
    return { D, feedback: fb, obras: resumoHist(hist), media10: hist.media10, feat };
  }

  return {
    'GET /api/filmes/config': () => ({ temChave: temChave(), ajustesPadrao: AJUSTES_PADRAO, grupos: GRUPOS, generos: GENEROS }),
    'GET /api/filmes/usuarios': () => filmes.usuarios(),
    'GET /api/filmes/perfil': async (req, url) => (await perfil(usuarioDe(url))) || Object.assign({ erro: 'Perfil não encontrado.' }, { _status: 404 }),
    'DELETE /api/filmes/perfil': (req, url) => { filmes.apagar(usuarioDe(url)); return { ok: true }; },

    /** Corpo: o .zip (ou um .csv) da exportação, cru. Nome do arquivo em ?nome=. */
    'POST /api/filmes/importar': async (req, url, corpo) => {
      const nome = url.searchParams.get('nome') || 'exportacao.zip';
      if (!corpo?.length) throw Object.assign(new Error('Arquivo vazio.'), { status: 400 });
      return { tarefa: iniciarTarefa(async (progresso) => ({ usuario: await filmes.importar(nome, corpo, progresso) })) };
    },

    /** Corpo JSON: { usuario, ajustes, grupos }. */
    'POST /api/filmes/recomendar': async (req, url, corpo) => {
      const { usuario, ajustes = {}, grupos = {} } = JSON.parse(corpo.toString() || '{}');
      return {
        tarefa: iniciarTarefa(async (progresso) => {
          const inicio = Date.now();
          const { R, wl } = await filmes.recomendar(usuario, ajustes, grupos, progresso);
          const topo = new Set();
          for (const k of Object.keys(R.listas)) R.listas[k].slice(0, N_NOTAS).forEach((c) => topo.add(c.id));
          progresso('Buscando notas do IMDb, Rotten Tomatoes e Metacritic…', null);
          const ext = await notasExternas(db, filmes.catalogo, [...topo]);
          const feat = {};
          const ids = new Set(Object.values(R.listas).flatMap((l) => l.map((c) => c.id)));
          for (const id of ids) { const ft = filmes.ftDe(id); if (ft) feat[id] = ft; }
          const marcar = (c) => ({ ...enxuto(c), wl: wl.has(c.id) });
          return {
            listas: Object.fromEntries(Object.entries(R.listas).map(([k, l]) => [k, l.map(marcar)])),
            resumo: { pos: R.G.sementes.pos.length, pessoas: R.G.pessoas.length, temas: R.G.temas.length, beta: R.M.beta, usados: R.M.usados.length, corte: R.corte, total: R.total },
            feat, ext, segundos: Math.round((Date.now() - inicio) / 100) / 10,
          };
        }),
      };
    },

    /** Continuações: filmes das coleções do TMDB que você começou. */
    'POST /api/filmes/continuacoes': (req, url, corpo) => {
      const { usuario } = JSON.parse(corpo.toString() || '{}');
      if (!usuario) throw Object.assign(new Error('Falta o usuário.'), { status: 400 });
      return { tarefa: iniciarTarefa(async (progresso) => {
        const r = await continuacoes(filmes, usuario, progresso);
        const ids = [...r.lancados, ...r.anunciados].map((c) => c.id);
        progresso('Buscando notas do IMDb, Rotten Tomatoes e Metacritic…', null);
        return { ...r, ext: await notasExternas(db, filmes.catalogo, ids.slice(0, N_NOTAS)) };
      }) };
    },

    /** Notas de outros sites para mais filmes (rolagem além dos primeiros). ?ids=1,2,3 */
    'GET /api/filmes/notas': async (req, url) => {
      const ids = String(url.searchParams.get('ids') || '').split(',').map(Number).filter(Boolean).slice(0, 200);
      return notasExternas(db, filmes.catalogo, ids);
    },

    /** Corpo JSON: { usuario, tipo: visto|mais|nao, id, ligado, valor }. */
    'POST /api/filmes/feedback': async (req, url, corpo) => {
      const { usuario, tipo, id, ligado = true, valor = null } = JSON.parse(corpo.toString() || '{}');
      if (!usuario || !id) throw Object.assign(new Error('Faltam o usuário e o filme.'), { status: 400 });
      filmes.marcar(usuario, tipo, +id, ligado, valor);
      if (tipo === 'visto' && ligado) await filmes.catalogo.carregar([+id]);
      return { ok: true, feedback: filmes.feedback(usuario) };
    },
    'DELETE /api/filmes/feedback': (req, url) => { filmes.limparFeedback(usuarioDe(url)); return { ok: true }; },

    /** Avaliação offline: watchlist no top 50, variedade de diretores e hold-out de 15% dos filmes bons. */
    'POST /api/filmes/avaliar': async (req, url, corpo) => {
      const { usuario, ajustes = {} } = JSON.parse(corpo.toString() || '{}');
      return { tarefa: iniciarTarefa((progresso) => avaliar(filmes, usuario, ajustes, progresso)) };
    },
  };
}

export async function avaliar(filmes, usuario, ajustes, progresso) {
  const res = { quando: new Date().toISOString(), ajustes: { ...AJUSTES_PADRAO, ...ajustes } };
  const inicio = Date.now();
  const r1 = await filmes.recomendar(usuario, ajustes, {}, progresso, { manterWatchlist: true, semPrimeiro: true });
  res.segundos = Math.round((Date.now() - inicio) / 100) / 10;
  for (const aba of ['content']) {
    const top50 = r1.R.listas[aba].slice(0, 50), top20 = r1.R.listas[aba].slice(0, 20);
    res[aba] = { watchlist: top50.filter((c) => r1.wl.has(c.id)).length, diretores: new Set(top20.map((c) => filmes.ftDe(c.id)?.dir?.[0]?.[0]).filter(Boolean)).size };
  }
  res.watchlistTotal = r1.wl.size;
  let semente = 42; const sorteio = () => (semente = (semente * 16807) % 2147483647) / 2147483647;
  const bons = r1.hist.obras.filter((f) => f.usado && (f.r >= 4 || f.l)).slice().sort((x, y) => x.id - y.id);
  const fora = new Set(bons.filter(() => sorteio() < 0.15).map((f) => f.id));
  const D = { ...r1.D, films: r1.D.films.filter((f) => !fora.has(f.id)) };
  const fb = filmes.feedback(usuario);
  const hist = filmes.historico(D, fb, res.ajustes);
  const vistos = new Set(D.films.filter((f) => f.id).map((f) => f.id));
  const r2 = await filmes.recomendar(usuario, ajustes, {}, progresso, { D, hist, vistos, manterWatchlist: true, semPrimeiro: true });
  for (const aba of ['content']) {
    const pos = r2.R.listas[aba].map((c, i) => fora.has(c.id) ? i + 1 : 0).filter(Boolean);
    res[aba].holdoutAchados = pos.length;
    res[aba].holdoutTop50 = pos.filter((p) => p <= 50).length;
    res[aba].holdoutPosicaoMedia = pos.length ? Math.round(media(pos)) : null;
  }
  res.holdoutTotal = fora.size;
  return res;
}
