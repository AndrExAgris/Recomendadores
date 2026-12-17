/*
 * Gosto dos jogos por tags (modelo de 17/12/2026, pedido do André). Usado pela página (web/jogos/app.js) e
 * conferido pelos testes (testes/jogos.test.js). Sem dependências e sem acesso à rede.
 *
 * A ideia: ter um jogo na biblioteca já mostra interesse (e a Steam devolve o dinheiro em até 2 horas), então
 * jogar pouco nunca conta contra. O tempo de jogo só entra como bônus.
 *
 * 1. Peso base de cada tag = frequência na biblioteca: quantos jogos seus têm a tag. A tag mais frequente vale 1;
 *    uma tag de um jogo só fica fraca (perto de PESO_MINIMO), mas sempre positiva. A escala é a raiz da proporção
 *    (10 jogos de 40 valem metade), para 30 jogos de Puzzle não esmagarem 10 de RPG.
 * 2. Bônus de tempo: um jogo em que você jogou bem mais que o normal (mais que o dobro da sua mediana de tempo)
 *    reforça as tags dele. Os destaques somam por tag, e a tag mais reforçada ganha +BONUS_MAX; as outras, a
 *    proporção. Skyrim com 300 horas reforça RPG e Mundo aberto.
 * 3. Tags da Steam que não aparecem em nenhum jogo seu valem PESO_AUSENTE (negativo).
 * 4. Tags genéricas (Indie, Singleplayer...) aparecem em quase tudo: valem PESO_GENERICA da conta.
 */

export const GENERICAS = new Set([
  "Singleplayer", "Indie", "Casual", "Action", "Adventure", "2D", "3D", "Atmospheric",
  "Great Soundtrack", "Colorful", "Cute", "Funny", "Family Friendly", "Multiplayer",
  "Early Access", "Free to Play", "Controller", "Stylized", "Beautiful", "Cartoony",
]);
export const PESO_GENERICA = 0.3;
export const PESO_MINIMO = 0.15;
export const PESO_AUSENTE = -0.4;
export const BONUS_MAX = 0.5;
/** Jogos idle ficam abertos sozinhos: o tempo deles diz pouco. */
export const IDLE = new Set(["Idler", "Clicker", "Incremental"]);
/** Itens da biblioteca que não são jogos. */
export const RUIDO = /soundtrack|\bost\b|\bdemo\b|playtest|dedicated server|\bsdk\b|artbook/i;
/** Mediana usada quando há menos de 5 jogos com tempo registrado (2 horas). */
export const MEDIANA_PADRAO = 120;

const mediana = (xs) => {
  const o = xs.slice().sort((a, b) => a - b), m = o.length >> 1;
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
};

/**
 * Quanto um jogo se destaca pelo tempo, de 0 a 1: 0 até o dobro da mediana; 1 com 16 vezes a mediana ou mais.
 * Jogo idle conta 30%.
 */
export function destaqueDoTempo(min, med, idle = false) {
  if (!min || !med) return 0;
  const d = Math.max(0, Math.min(1, Math.log2(min / (2 * med)) / 3));
  return idle ? d * 0.3 : d;
}

/**
 * jogos: [{ id, nome, min, tags: { nome: votos } }] (a biblioteca inteira, jogados ou não).
 * todasTags: nomes de todas as tags da Steam (para as ausentes).
 * Devolve { pesos: { tag: peso de -0,4 a 1 }, tags: [detalhe por tag presente], ausentes: [nomes], mediana, considerados }.
 */
export function montarGosto(jogos, todasTags = []) {
  const validos = jogos.filter((j) => !RUIDO.test(j.nome || "") && j.tags && Object.keys(j.tags).length);
  const jogados = validos.map((j) => j.min).filter((m) => m > 0);
  const med = jogados.length >= 5 ? mediana(jogados) : MEDIANA_PADRAO;
  const T = new Map();
  for (const j of validos) {
    const nomes = Object.keys(j.tags);
    const idle = nomes.some((t) => IDLE.has(t));
    const d = destaqueDoTempo(j.min, med, idle);
    j.destaque = d;
    for (const t of nomes) {
      let e = T.get(t);
      if (!e) { e = { nome: t, jogos: 0, destaque: 0, minutos: 0, generica: GENERICAS.has(t), reforcos: [] }; T.set(t, e); }
      e.jogos++;
      e.minutos += j.min || 0;
      if (d > 0) { e.destaque += d; e.reforcos.push({ nome: j.nome, d }); }
    }
  }
  const nMax = Math.max(1, ...[...T.values()].map((e) => e.jogos));
  const dMax = Math.max(1e-9, ...[...T.values()].map((e) => e.destaque));
  for (const e of T.values()) {
    e.base = PESO_MINIMO + (1 - PESO_MINIMO) * Math.sqrt(e.jogos / nMax);
    e.bonus = BONUS_MAX * e.destaque / dMax;
    e.bruto = (e.base + e.bonus) * (e.generica ? PESO_GENERICA : 1);
    e.reforcos.sort((a, b) => b.d - a.d);
  }
  const max = Math.max(1e-9, ...[...T.values()].map((e) => e.bruto));
  const pesos = {};
  for (const e of T.values()) {
    const f = 1 / max;
    e.peso = e.bruto * f; e.pesoBase = e.base * (e.generica ? PESO_GENERICA : 1) * f; e.pesoBonus = e.peso - e.pesoBase;
    pesos[e.nome] = e.peso;
  }
  const ausentes = todasTags.filter((t) => !T.has(t));
  for (const t of ausentes) pesos[t] = PESO_AUSENTE;
  const tags = [...T.values()].sort((a, b) => b.peso - a.peso);
  return { pesos, tags, ausentes, mediana: med, considerados: validos.length };
}

/** Vetor de tags de um jogo: as 20 mais votadas, com raiz do peso relativo; genéricas pesam menos. */
export function vetorTags(tags) {
  const ent = Object.entries(tags || {}).sort((a, b) => b[1] - a[1]).slice(0, 20);
  if (!ent.length) return null;
  const max = ent[0][1] || 1;
  const v = {};
  for (const [t, n] of ent) v[t] = Math.sqrt(n / max) * (GENERICAS.has(t) ? PESO_GENERICA : 1);
  return v;
}

/** Quanto um jogo combina com o gosto: média dos pesos das tags dele (tag que você não tem conta contra). */
export function afinidade(pesos, vet) {
  if (!vet) return 0;
  let s = 0, n = 0;
  for (const [t, w] of Object.entries(vet)) { s += (pesos[t] ?? PESO_AUSENTE) * w; n += w; }
  return n ? s / n : 0;
}

/** As tags que mais puxam um jogo para cima (sem as genéricas). */
export function porque(pesos, vet, k = 3) {
  return Object.entries(vet || {})
    .map(([t, w]) => [t, (pesos[t] ?? PESO_AUSENTE) * w])
    .filter(([t, v]) => v > 0 && !GENERICAS.has(t))
    .sort((a, b) => b[1] - a[1]).slice(0, k).map((x) => x[0]);
}

/** Limite inferior de Wilson: nota que desconfia de poucas avaliações. */
export function wilson(pos, neg, z = 1.64) {
  const n = pos + neg;
  if (!n) return 0;
  const p = pos / n, z2 = z * z;
  return (p + z2 / (2 * n) - z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / (1 + z2 / n);
}
