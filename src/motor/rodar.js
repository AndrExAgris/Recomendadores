/**
 * Execução completa do motor comum para uma mídia: modelo → candidatos (do adaptador) → corte de obscuridade →
 * detalhes dos melhores → pontuação → franquias já começadas saem → uma lista por visão (cada visão é um método
 * separado; não há lista que misture métodos) → ajuste de popularidade → diversidade e faixa fora da bolha.
 *
 * O adaptador (fonte) fornece:
 *   cfg                         ver motor/index.js
 *   candidatos(M, excluir, fb, progresso) → { pool: Map(id → c), sementes, pessoas, temas }
 *                               c = { id, pop, va?, cf, apoio, apoioNeg, deQuem, origens:Set, pronto }
 *   resumoQualidade(c)          qualidade pública barata, antes dos detalhes
 *   carregarDetalhes(ids, progresso)
 *   ftDe(id)                    detalhes de uma obra (null se não achou)
 *   aceitar(c, ft, A)           filtros da mídia antes da pontuação (ex.: curtas)
 *   completar(c, ft)            copia para o candidato os campos que a página mostra
 *   popularidade(ft)            número usado no corte de obscuridade e no ajuste de popularidade (ex.: votos)
 *   visoes                      { nome: (c) => pontuação } (padrão: só por conteúdo, { content: c => c.pred })
 *   usaApoio                    se candidatos com apoio de 2 ou mais sementes entram sempre nos detalhes
 */
import { ajustarPopularidade } from './popularidade.js';
import { montarModelo, contribuicao, diversificar, faixas, explicar, ordenar, zSinal, percentil, limitar, media, penalidade, LIM_GRUPO } from './index.js';

export const N_DETALHES = 400;

export async function rodarMotor({ fonte, hist, A, fb, vistos, excluirExtra = [], grupos = {}, progresso }) {
  const cfg = fonte.cfg;
  const obras = hist.obras;
  const naoFt = fb.nao.map((id) => fonte.ftDe(id)).filter(Boolean);
  const M = montarModelo(obras, A, naoFt, cfg);
  const excluir = new Set([...vistos, ...fb.nao, ...excluirExtra]);
  const G = await fonte.candidatos(M, excluir, fb, progresso);
  // 5. corte de popularidade calibrado pelo histórico (percentil da obscuridade)
  const corte = percentil(obras.map((f) => fonte.popularidade(f.ft)), A.obscuridade);
  let cands = [...G.pool.values()].filter((c) => c.pronto && (c.pop || 0) >= corte);
  // pré-pontuação barata, para buscar detalhes só dos melhores
  cands.forEach((c) => { c.pre = fonte.resumoQualidade(c) + 0.4 * Math.log1p(c.origens.size) + 0.3 * Math.log1p(c.apoio || 0) + 1.5 * Math.max(0, c.cf || 0); });  // cf na escala de gosto (×5 = a escala de 0 a 10 da qualidade)
  cands.sort((x, y) => y.pre - x.pre);
  const apoiados = fonte.usaApoio ? cands.filter((c) => c.apoio >= 2) : [], outros = fonte.usaApoio ? cands.filter((c) => c.apoio < 2) : cands;
  cands = [...apoiados.slice(0, N_DETALHES), ...outros.slice(0, Math.max(0, N_DETALHES - apoiados.length))];
  await fonte.carregarDetalhes(cands.map((c) => c.id), progresso ? (p, d, t) => progresso(`Lendo os detalhes dos candidatos: ${d} de ${t}`, p) : null);
  cands = cands.filter((c) => fonte.ftDe(c.id));
  const franquiasVistas = new Map();
  for (const f of M.usados) { const fr = cfg.travas(f.ft).franquia; if (fr) (franquiasVistas.get(fr) || franquiasVistas.set(fr, []).get(fr)).push(f); }
  const lista = [], franquia = [];
  for (const c of cands) {
    const ft = fonte.ftDe(c.id);
    fonte.completar(c, ft);
    if (!fonte.aceitar(c, ft, A)) continue;
    if ((c.pop || 0) < corte) continue;
    c.q = cfg.qualidade(ft);
    c.b = M.base(c.q);
    const { total, partes, semelhanca } = contribuicao(ft, M, cfg, grupos);
    c.attr = total; c.partes = partes; c.sem = semelhanca;
    c.pen = penalidade(c.q);
    c.pred = c.b + total - c.pen;
    c.exp = explicar(c, cfg);
    c.faixa = null;
    const fr = cfg.travas(ft).franquia;
    if (fr && franquiasVistas.has(fr)) {
      const fs = franquiasVistas.get(fr);
      c.predFranquia = c.b + limitar(media(fs.map((f) => f.e)), LIM_GRUPO) - c.pen;
      c.daFranquia = fs.map((f) => f.n);
      franquia.push(c); continue;
    }
    lista.push(c);
  }
  if (lista.some((c) => c.cf)) zSinal(lista);
  const popDe = (c) => fonte.popularidade(fonte.ftDe(c.id));
  const listas = {};
  for (const [nome, f] of Object.entries(fonte.visoes || { content: (c) => c.pred })) {
    const base = ordenar(lista.map((c) => ({ ...c })), f);
    ajustarPopularidade(base, A.popularidade, popDe);
    base.sort((x, y) => y.score - x.score);
    const ord = diversificar(base, A, cfg, fonte.ftDe);
    listas[nome] = faixas(ord, base, M, A, cfg, fonte.ftDe);
  }
  franquia.sort((x, y) => y.predFranquia - x.predFranquia);
  return { M, G, listas, franquia, corte, total: cands.length };
}
