/**
 * Quanto a pessoa se dedicou a cada jogo. Horas não são nota: o tempo é comparado com o dos outros jogadores do
 * mesmo jogo (média e mediana do SteamSpy) e vira um percentil de engajamento.
 *
 *   histórico   o quanto se dedicou em algum momento: percentil de engajamento e conquistas
 *   atual       o que está jogando agora: últimas 2 semanas e última vez jogado
 *
 * Os dois vão de 0 (neutro) a 1. Não existe interesse negativo: jogo nunca aberto ou largado cedo é neutro.
 */
export const NEUTRO = 0.25;           // até este percentil (largou cedo) o jogo não conta nem a favor nem contra
export const PESO_IDLE = 0.3;         // jogos idle ficam abertos sozinhos: o tempo deles vale 30%
export const PESO_CONQUISTAS = 0.35;  // quanto as conquistas somam quando há horas; sem horas são o sinal principal
export const DECLARADO = 0.35;        // jogo que a pessoa incluiu à mão, sem horas nem conquistas
export const MEIA_VIDA = 45;          // dias: o interesse atual cai pela metade
const MEDIANA_PADRAO = 180;           // minutos, quando o SteamSpy não tem o jogo
const DIA = 86400;

const limitar = (x) => Math.max(0, Math.min(1, x));
const acimaDoNeutro = (x) => limitar((x - NEUTRO) / (1 - NEUTRO));

/** Área da normal até z (aproximação de Abramowitz e Stegun, erro menor que 0,00001). */
function normal(z) {
  const t = 1 / (1 + 0.33267 * Math.abs(z)), c = Math.exp(-z * z / 2) / 2.506628 * t * (0.4361836 - 0.1201676 * t + 0.937298 * t * t);
  return z > 0 ? 1 - c : c;
}

/**
 * De 0 a 1: que parte dos jogadores a pessoa superou em tempo. O tempo de jogo segue bem uma distribuição lognormal:
 * a mediana dá o meio dela, e a distância entre a média e a mediana dá o espalhamento.
 */
export function percentilDeTempo(minutos, media, mediana) {
  if (!minutos) return 0;
  const m = mediana > 0 ? mediana : MEDIANA_PADRAO;
  const s = mediana > 0 && media > mediana ? Math.max(0.9, Math.min(2.2, Math.sqrt(2 * Math.log(media / mediana)))) : 1.4;
  return normal(Math.log(minutos / m) / s);
}

/**
 * De 0 a 1, pela raridade e pela quantidade. raras: média das 3 mais raras já feitas (a que só 5% têm vale 0,95),
 * com desconto quando há poucas. lista: [{ f: feita, p: % dos jogadores que têm }].
 */
export function percentilDeConquistas(lista) {
  const feitas = (lista || []).filter((a) => a.f);
  if (!feitas.length) return 0;
  const p = feitas.map((a) => 1 - (a.p ?? 50) / 100).sort((a, b) => b - a).slice(0, 3);
  const raras = p.reduce((s, x) => s + x, 0) / p.length * feitas.length / (feitas.length + 2);
  return 1 - (1 - raras) * (1 - feitas.length / lista.length);
}

/** j: { min, conq: { tem, lista }, manual }; est: { media, mediana } do SteamSpy. Devolve { tempo, conquistas, valor }. */
export function interesseHistorico(j, est = {}, idle = false) {
  const tempo = percentilDeTempo(j.min, est.media, est.mediana), conquistas = percentilDeConquistas(j.conq?.lista);
  const t = acimaDoNeutro(tempo) * (idle ? PESO_IDLE : 1), c = acimaDoNeutro(conquistas) * (j.min ? PESO_CONQUISTAS : 1);
  const valor = !j.min && !conquistas && j.manual ? DECLARADO : 1 - (1 - t) * (1 - c);
  return { tempo, conquistas, valor };
}

/**
 * agora e datas em segundos. Sem a data da última partida (a Steam só mostra a do dono da chave), vale a conquista
 * mais recente ou o tempo das últimas 2 semanas.
 */
export function interesseAtual(j, historico, agora = Date.now() / 1000) {
  const conquista = Math.max(0, ...(j.conq?.lista || []).map((a) => (a.f && a.t) || 0));
  let ultimo = Math.max(j.ultimo || 0, conquista);
  if (j.min2) ultimo = Math.max(ultimo, agora - 7 * DIA);
  if (!ultimo || (j.min || 0) + (j.familia ? 60 : 0) < 30) return 0;      // meia hora: menos que isso foi só uma olhada
  const queda = 2 ** (-Math.max(0, agora - ultimo) / DIA / MEIA_VIDA);
  if (queda < 0.05) return 0;
  const recente = (j.min2 || 0) / ((j.min2 || 0) + 120);
  return limitar(queda * Math.max(0.3 + 0.7 * historico, recente));
}
