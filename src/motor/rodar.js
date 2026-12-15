/**
 * Execução completa do motor comum para uma mídia: modelo → candidatos (do adaptador) → corte de popularidade →
 * detalhes dos melhores → pontuação → franquias já começadas → três listas (por usuários, por conteúdo, geral)
 * com diversidade e faixas de descoberta.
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
 *   popularidade(ft)            número usado no corte de obscuridade (ex.: votos)
 */
import { montarModelo, contribuicao, diversificar, faixas, explicar, ordenar, zSinal, percentil, limitar, media, LAMBDA_PEN, LIM_GRUPO } from './index.js';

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
  cands.forEach((c) => { c.pre = fonte.resumoQualidade(c) + 0.4 * Math.log1p(c.origens.size) + 0.3 * Math.max(0, c.cf); });
  cands.sort((x, y) => y.pre - x.pre);
  const apoiados = cands.filter((c) => c.apoio >= 2), outros = cands.filter((c) => c.apoio < 2);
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
    c.pen = LAMBDA_PEN * Math.max(0, 6.0 - c.q) ** 2;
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
  zSinal(lista);
  const montar = (filtro, f) => {
    const base = lista.filter(filtro).map((c) => ({ ...c }));
    const ord = diversificar(ordenar(base, f), A, cfg, fonte.ftDe);
    return faixas(ord, base, M, A, cfg, fonte.ftDe);
  };
  const listas = {
    content: montar(() => true, (c) => c.pred),
    user: montar((c) => c.apoio >= 2, (c) => c.b - c.pen + A.alfa * c.cfz),
    geral: montar(() => true, (c) => c.pred + 0.4 * c.cfz),
  };
  franquia.sort((x, y) => y.predFranquia - x.predFranquia);
  return { M, G, listas, franquia, corte, total: cands.length };
}
