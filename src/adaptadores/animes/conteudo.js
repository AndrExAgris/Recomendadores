/**
 * Animes por conteúdo: visão separada da dos usuários do AniList (decisão de 15/12/2026). Só animes.
 *
 * Candidatos: o catálogo dos animes mais vistos do AniList, um só para todos os perfis e guardado por 30 dias. Uma
 * obra por franquia (a primeira), sem as franquias que a pessoa já começou. A conta fica no motor.js.
 */
import { ajustarPopularidade } from '../../motor/popularidade.js';
import { uniao } from '../../motor/franquias.js';
import { lerCache, gravarCache, emTransacao } from '../../banco.js';
import { gql, CATALOGO_Q } from './anilist.js';
import { montarPerfil, pontuar, montarLista, explicar } from './motor.js';

const PAGINAS = 30;               // de 50: os 1.500 mais vistos, de uns 40 mil usuários para cima
const VALIDADE = 30 * 86400;

/** O catálogo em memória: [obra]. As relações vêm junto e entram nos nós de franquia. */
export async function catalogo(animes, progresso) {
  if (animes.catalogoPronto && Date.now() - animes.catalogoEm < 864e5) return animes.catalogoPronto;
  if (progresso) animes.avisosCatalogo.add(progresso);
  // um download só, mesmo com o aquecimento do servidor e uma pessoa pedindo ao mesmo tempo
  animes.catalogoBaixando ||= montarCatalogo(animes, (...a) => animes.avisosCatalogo.forEach((f) => f(...a))).finally(() => { animes.catalogoBaixando = null; animes.avisosCatalogo.clear(); });
  return animes.catalogoBaixando;
}
async function montarCatalogo(animes, progresso) {
  const obras = new Map(), mudados = new Set();
  for (let p = 1; p <= PAGINAS; p++) {
    let l = lerCache(animes.db, 'al:catalogo:' + p);
    if (!l) {
      progresso(`Lendo os animes mais vistos do AniList, só na primeira vez: ${p} de ${PAGINAS}`, p / PAGINAS);
      l = (await gql(CATALOGO_Q, { p })).Page.media;
      if (l.length) gravarCache(animes.db, 'al:catalogo:' + p, l, VALIDADE);
    }
    for (const { relations, ...m } of l) {
      obras.set(m.id, m);
      // filme-resumo, OVA ou versão alternativa de uma série: a mesma franquia. Entre duas séries (Fullmetal 2003 e Brotherhood), não.
      const versoes = (relations?.edges || []).filter((e) => /^(ALTERNATIVE|SUMMARY)$/.test(e.relationType) && e.node?.type === 'ANIME' && (e.node.format !== 'TV' || m.format !== 'TV')).map((e) => e.node.id);
      if (versoes.length) animes.versoes.set(m.id, versoes);
      animes.carregarNos([m.id]);
      if (!animes.nos.get(m.id)?.r) animes.guardarNo(m, animes.relacoesDe({ ...m, relations }, mudados), mudados);
    }
  }
  if (mudados.size) emTransacao(animes.db, () => animes.gravarNos(mudados));
  animes.catalogoPronto = [...obras.values()]; animes.catalogoEm = Date.now();
  return animes.catalogoPronto;
}

/** As franquias vistas com o quanto a pessoa gostou de cada uma, em desvios da própria média. */
export function franquiasVistas(animes, seeds, media) {
  const grupos = new Map();
  for (const s of seeds) (grupos.get(s.k) || grupos.set(s.k, []).get(s.k)).push(s);
  const notas = [...grupos.values()].map((l) => l.filter((s) => !s.semNota)).filter((l) => l.length).map((l) => l.reduce((t, s) => t + s.nota - media, 0) / l.length);
  const desvio = Math.max(0.7, Math.sqrt(notas.reduce((t, x) => t + x * x, 0) / Math.max(1, notas.length)));
  return [...grupos.values()].map((l) => ({
    e: Math.max(-3, Math.min(3, l.reduce((t, s) => t + (s.nota - media), 0) / l.length / desvio)),
    obras: l.map((s) => animes.obras.get(s.id)).filter(Boolean),
  })).filter((f) => f.obras.length);
}

/** Candidatos pontuados, sem a ordem final: a parte que a medida também usa. */
export async function contextoConteudo(animes, P, t, seeds, media, progresso) {
  const obras = await catalogo(animes, progresso), lista = new Map(P.lists[t].map((e) => [e.mediaId, e]));
  for (const m of obras) if (!animes.obras.has(m.id)) animes.obras.set(m.id, m);
  await animes.carregarObras(seeds.map((s) => s.id), progresso);
  const raiz = uniao(new Set([...animes.nos.keys(), ...animes.versoes.keys()]), (id) => [...(animes.nos.get(id)?.r || []), ...(animes.versoes.get(id) || [])]);
  const comecadas = new Set([...lista.values()].filter((e) => e.status !== 'PLANNING').map((e) => raiz(e.mediaId)));
  const grupos = new Map();
  for (const m of obras) { const k = raiz(m.id); if (!comecadas.has(k)) (grupos.get(k) || grupos.set(k, []).get(k)).push(m); }
  const M = montarPerfil(franquiasVistas(animes, seeds, media), obras);
  return { M, cs: pontuar(M, [...grupos.values()].map((l) => animes.primeiraDe(l))) };
}

/** Devolve candidatos no formato da página, já na ordem: { m, raw, conteudo: true, compat, descoberta, exp, from: [] }. */
export async function recomendarConteudo(animes, P, t, seeds, opcoes, media, progresso) {
  const { M, cs } = await contextoConteudo(animes, P, t, seeds, media, progresso);
  for (const c of cs) c.nota = c.base;
  ajustarPopularidade(cs, opcoes.popularidade, (c) => c.m.popularity, { campo: 'nota' });
  cs.sort((a, b) => b.nota - a.nota);
  const maior = Math.max(0.1, cs[0]?.nota || 0);
  return montarLista(M, cs).map((c) => ({
    m: c.m, raw: c.nota, conteudo: true, from: [], descoberta: c.descoberta,
    compat: Math.max(1, Math.min(100, Math.round(100 * c.nota / maior))), exp: explicar(c, (m) => animes.titulo(m)),
  }));
}
