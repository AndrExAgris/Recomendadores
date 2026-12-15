/**
 * Ajuste de popularidade (motor comum), igual em todas as mídias e visões.
 *
 * Mede, entre os candidatos de uma lista, quanto a pontuação cresce com a popularidade (regressão da pontuação
 * sobre log10 da popularidade) e tira uma parte dessa vantagem:
 *   conhecidos   κ = 1    nada é tirado: a lista como o método a monta
 *   equilibrado  κ = 0,5  tira metade da vantagem que a popularidade dá (padrão)
 *   menos        κ = 0    tira toda a vantagem: popular e pouco conhecido competem só pelo resto da pontuação
 * Se a pontuação não cresce com a popularidade (inclinação ≤ 0), nada muda.
 * escala 'log': para pontuações que são somas positivas (ex.: recomendações dos usuários do AniList), o ajuste é
 * multiplicativo (feito sobre o log da pontuação).
 */
export const NIVEIS_POPULARIDADE = { conhecidos: 1, equilibrado: 0.5, menos: 0 };
export const POPULARIDADE_PADRAO = 'equilibrado';

export function ajustarPopularidade(lista, nivel, popDe, { campo = 'score', escala = 'linear' } = {}) {
  const k = NIVEIS_POPULARIDADE[nivel] ?? NIVEIS_POPULARIDADE[POPULARIDADE_PADRAO];
  const pts = lista.map((c) => {
    const y = c[campo];
    return { c, x: Math.log10(1 + Math.max(0, popDe(c) || 0)), y: escala === 'log' ? (y > 0 ? Math.log(y) : null) : y };
  }).filter((p) => p.y != null && Number.isFinite(p.y));
  if (pts.length < 10 || k >= 1) return { inclinacao: 0, k };
  const mx = pts.reduce((s, p) => s + p.x, 0) / pts.length, my = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  let sxy = 0, sxx = 0;
  for (const p of pts) { sxy += (p.x - mx) * (p.y - my); sxx += (p.x - mx) ** 2; }
  const b = sxx > 1e-9 ? sxy / sxx : 0;
  if (b <= 0) return { inclinacao: b, k };
  for (const p of pts) {
    const tirar = (1 - k) * b * (p.x - mx);
    p.c[campo + 'Antes'] = p.c[campo];
    p.c[campo] = escala === 'log' ? Math.exp(p.y - tirar) : p.y - tirar;
  }
  return { inclinacao: b, k };
}
