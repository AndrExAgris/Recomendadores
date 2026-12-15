/**
 * Animes por conteúdo (decisão de 15/12/2026): visão separada da dos usuários do AniList, no motor comum
 * (src/motor/rodar.js). O gosto vem dos atributos das obras que você avaliou: estúdio, staff, tags e gêneros.
 * Candidatos só de fontes de conteúdo: obras com as suas tags e gêneros de maior peso, as dos seus estúdios e
 * as da sua staff. Uma obra por franquia, sem as franquias que você já começou, e sempre a primeira da franquia.
 * Só animes: os mangás ficam só com a visão dos usuários.
 */
import { G, montarHistorico } from '../../motor/index.js';
import { rodarMotor } from '../../motor/rodar.js';
import { POPULARIDADE_PADRAO } from '../../motor/popularidade.js';
import { uniao } from '../../motor/franquias.js';
import { gql, CAMPOS_OBRA } from './anilist.js';
import { lerCache, gravarCache, emTransacao } from '../../banco.js';

const DIAS = (n) => n * 86400;
const Q_C = 6.8, Q_M = 2000;                 // nota típica do AniList (0 a 10) e popularidade que dá peso igual
const N_TAGS = 8, N_GENEROS = 3, N_STAFF = 5, N_ESTUDIOS = 4;

export const GRUPOS_ANIME = {
  estudio: { k: 3, peso: 1.0, sim: 0.3, nome: 'Estúdios', rot: 'Estúdio', icone: 'building' },
  staff: { k: 3, peso: 0.8, sim: 0.3, nome: 'Staff', rot: 'Staff', icone: 'user' },
  tag: { k: 5, peso: 0.8, sim: 0.3, idf: true, nome: 'Tags', rot: 'Tag', icone: 'tag' },
  genero: { k: 10, peso: 0.4, sim: 0.1, nome: 'Gêneros', rot: 'Gênero', icone: 'category' },
};
export const AJUSTES_CONTEUDO = { qualidade: 1.0, bonus: 1.0, lambda: 0.7, exploracao: 0.3, obscuridade: 10, popularidade: POPULARIDADE_PADRAO };

export const qualidadeAnime = (ft) => {
  const n = ft?.popularity || 0, v = ft?.averageScore ? ft.averageScore / 10 : Q_C;
  return (n * v + Q_M * Q_C) / (n + Q_M);
};

export function atributosAnime(ft) {
  return {
    estudio: (ft.studios?.nodes || []).map((s) => ['s' + s.id, s.name]),
    staff: (ft.staff?.nodes || []).map((s) => ['p' + s.id, s.name?.full || '']),
    tag: (ft.tags || []).filter((x) => x.rank >= 60 && !x.isMediaSpoiler).map((x) => [x.name, x.name]),
    genero: (ft.genres || []).map((g) => [g, g]),
  };
}

const PAGINA_Q = (filtro) => `query($v:[String],$t:MediaType){Page(page:1,perPage:50){media(${filtro}:$v,type:$t,sort:SCORE_DESC,popularity_greater:3000,isAdult:false){${CAMPOS_OBRA}}}}`;
const STAFF_Q = `query($id:Int,$t:MediaType){Staff(id:$id){staffMedia(type:$t,sort:POPULARITY_DESC,perPage:25){nodes{${CAMPOS_OBRA}}}}}`;
const ESTUDIO_Q = `query($id:Int){Studio(id:$id){media(isMain:true,sort:POPULARITY_DESC,perPage:25){nodes{${CAMPOS_OBRA}}}}}`;

/** Lista de obras de uma fonte, com cache de 7 dias. As obras entram também no cache de detalhes. */
async function fonteCacheada(animes, chave, buscar) {
  let ids = lerCache(animes.db, 'al:cont:' + chave);
  if (ids) { await animes.carregarObras(ids); return ids; }
  const obras = await buscar();
  emTransacao(animes.db, () => { for (const m of obras) { animes.obras.set(m.id, m); gravarCache(animes.db, 'al:obra:' + m.id, m, DIAS(7)); } });
  ids = obras.map((m) => m.id);
  gravarCache(animes.db, 'al:cont:' + chave, ids, DIAS(7));
  return ids;
}

/**
 * Roda a visão por conteúdo. seeds: a base do adaptador (nota consolidada por franquia, faixas, favoritos).
 * Devolve candidatos no formato da página: { m, raw, conteudo: true, exp, from: [] }.
 */
export async function recomendarConteudo(animes, P, t, seeds, opcoes, progresso) {
  const A = { ...AJUSTES_CONTEUDO, popularidade: opcoes.popularidade || POPULARIDADE_PADRAO };
  const lista = new Map(P.lists[t].map((e) => [e.mediaId, e]));
  const favBonus = opcoes.favBonus ?? 1.5;
  await animes.carregarObras(seeds.map((s) => s.id), progresso);
  // histórico do motor comum: a nota da base (sem o bônus de favorito, que o motor soma do seu jeito)
  const porFranq = new Map();
  seeds.forEach((s) => porFranq.set(s.k, (porFranq.get(s.k) || 0) + 1));
  const obras = [];
  for (const s of seeds) {
    const ft = animes.obras.get(s.id);
    if (!ft) continue;
    const e = lista.get(s.id);
    const propria = e?.score > 0;
    const nota = s.nota - (s.fav ? favBonus : 0);
    obras.push({
      id: s.id, n: animes.titulo(ft), ft, favorito: !!s.fav, curtido: false,
      gosto: s.semNota ? null : G(nota), estimada: !propria,
      peso: 1 / porFranq.get(s.k),
    });
  }
  const vistos = new Set([...lista.values()].filter((e) => e.status !== 'PLANNING').map((e) => e.mediaId));
  let raiz = (id) => id;
  const fonte = {
    cfg: {
      grupos: GRUPOS_ANIME, atributos: atributosAnime, qualidade: qualidadeAnime, qualidadeMedia: Q_C,
      travas: (ft) => ({ criador: ft.studios?.nodes?.[0]?.id ?? null, franquia: raiz(ft.id) }),
      gruposBolha: ['genero', 'tag'],
    },
    candidatos: async (M, excluir, fb, prog) => {
      // n conta franquias (cada obra pesa 1/obras da franquia)
      const top = (g, n) => [...M.est[g].values()].filter((x) => x.w > 0 && x.n >= 1.5).sort((x, y) => y.w - x.w).slice(0, n);
      const tarefas = [
        ...top('tag', N_TAGS).map((x) => ['tag:' + x.chave, () => gql(PAGINA_Q('tag_in'), { v: [x.chave], t }).then((d) => d.Page.media)]),
        ...top('genero', N_GENEROS).map((x) => ['gen:' + x.chave, () => gql(PAGINA_Q('genre_in'), { v: [x.chave], t }).then((d) => d.Page.media)]),
        ...top('staff', N_STAFF).map((x) => ['staff:' + x.chave, () => gql(STAFF_Q, { id: +x.chave.slice(1), t }).then((d) => d.Staff?.staffMedia?.nodes || [])]),
        ...top('estudio', N_ESTUDIOS).map((x) => ['est:' + x.chave, () => gql(ESTUDIO_Q, { id: +x.chave.slice(1) }).then((d) => d.Studio?.media?.nodes || [])]),
      ];
      const pool = new Map();
      for (const [i, [chave, buscar]] of tarefas.entries()) {
        prog?.(`Procurando obras com o que você mais gosta (${i + 1} de ${tarefas.length})…`, i / tarefas.length);
        const ids = await fonteCacheada(animes, t + ':' + chave, buscar);
        for (const id of ids) {
          const m = animes.obras.get(id);
          if (!m || m.type !== t || excluir.has(id)) continue;
          let c = pool.get(id);
          if (!c) { c = { id, pop: m.popularity || 0, va: (m.averageScore || 0) / 10, cf: 0, apoio: 0, deQuem: [], origens: new Set(), pronto: true }; pool.set(id, c); }
          c.origens.add(chave.split(':')[0]);
        }
      }
      return { pool, sementes: { pos: [], neg: [] }, pessoas: [], temas: [] };
    },
    resumoQualidade: (c) => qualidadeAnime(animes.obras.get(c.id)),
    carregarDetalhes: async (ids) => {
      // franquias dos candidatos e das suas obras, para tirar as começadas e deixar uma por franquia
      const todos = [...ids, ...obras.map((f) => f.id)];
      await animes.juntarFranquias(t, todos, 'Juntando temporadas da mesma franquia', progresso);
      const conhecidos = [...new Set([...todos, ...[...animes.nos.keys()]])];
      const achar = uniao(conhecidos, (id) => animes.nos.get(id)?.r);
      raiz = (id) => achar(id);
    },
    ftDe: (id) => animes.obras.get(id) || null,
    popularidade: (ft) => ft?.popularity || 0,
    completar: () => {},
    aceitar: () => true,
  };
  const fb = { nao: [], mais: [], visto: {} };
  const hist = montarHistorico(obras, A, fonte.cfg);
  const R = await rodarMotor({ fonte, hist, A, fb, vistos, progresso });
  // uma por franquia, e a primeira obra dela (não uma continuação)
  const out = [], franqs = new Set(), trocar = [];
  for (const c of R.listas.content) {
    const k = raiz(c.id);
    if (franqs.has(k)) continue;
    franqs.add(k);
    const rep = animes.primeiraDaFranquia(t, k, raiz, c.id, lista);
    if (rep !== c.id) trocar.push(rep);
    out.push({ c, rep });
  }
  await animes.carregarObras(trocar, progresso);
  return out.map(({ c, rep }) => ({
    m: animes.obras.get(rep) || animes.obras.get(c.id), raw: 5 + 5 * c.score, conteudo: true,
    pred: 5 + 5 * c.pred, faixa: c.faixa, from: [],
    exp: (c.exp || []).map((x) => ({ ...x, v: 5 * x.v })),
    porCausaDe: rep !== c.id ? animes.titulo(animes.obras.get(c.id)) : null,
  })).filter((x) => x.m);
}
