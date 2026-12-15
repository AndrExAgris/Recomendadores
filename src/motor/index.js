/**
 * Motor comum (plano, "Motor comum"). Saiu do motor.js do recomendador de filmes antigo, com o que é próprio
 * de cada mídia vindo do adaptador (cfg):
 *
 *   cfg.grupos        { grupo: { k, peso, idf?, nome, rot, icone, sim? } }   pesos padrão da mídia
 *   cfg.atributos(ft) { grupo: [[chave, nome], ...] }                       gêneros, tags e criadores da obra
 *   cfg.qualidade(ft) nota pública de 0 a 10 (já com o encolhimento bayesiano)
 *   cfg.qualidadeMedia nota pública típica (sem dados, a linha de base parte dela)
 *   cfg.travas(ft)    { criador, franquia }                                 para a diversidade
 *
 * Etapas (as 7 do plano):
 *   1. montarHistorico + montarModelo: perfil (pesos por resíduo, encolhimento por grupo; favoritos e curtidos pesam mais)
 *   2. contribuicao: pontuação por conteúdo, com limites por grupo e no total
 *   3. diversificar (MMR + travas por criador e franquia) e faixas de descoberta
 *   4. excluir: o que o usuário já tem sai antes (o adaptador passa os ids canônicos)
 *   5. linha de base: a qualidade pública entra pela regressão da sua nota, com peso ajustável
 *   6. filtros: na página, sobre a lista pronta (ano, gênero, nota mínima...) e os extras do adaptador
 *   7. explicar: os atributos que mais pesaram
 */

export const LIM_GRUPO = 1.5, LIM_TOTAL = 2.5, LAMBDA_PEN = 0.5;
export const PESO_MAX_SEMENTE = 3, Z_MAX = 2.5, N_MMR = 150;

export const limitar = (x, a) => Math.max(-a, Math.min(a, x));
export const media = (a) => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;
export function percentil(arr, p) {
  const a = arr.filter((x) => x != null).sort((x, y) => x - y);
  if (!a.length) return 0;
  return a[Math.min(a.length - 1, Math.max(0, Math.floor(p / 100 * (a.length - 1))))];
}

/* =====================================================================
   1. Histórico: nota de 0 a 10 (registro.nota × 10), bônus de curtido e favorito
   ===================================================================== */
/**
 * obras: [{ id, nota (0 a 1 ou null), curtido, favorito, ft, ... }] já sem duplicatas.
 * Acrescenta r10, rb (nota com bônus), rc (centrada na sua média), q e usado.
 */
export function montarHistorico(obras, A, cfg) {
  const comNota = obras.filter((f) => f.nota != null);
  const media10 = comNota.length ? media(comNota.map((f) => f.nota * 10)) : cfg.qualidadeMedia;
  const bCurt = 1.0 * A.bonus, bFav = 1.5 * A.bonus;
  for (const f of obras) {
    f.q = cfg.qualidade(f.ft);
    f.r10 = f.nota != null ? f.nota * 10 : null;
    let rb = f.r10 ?? (f.curtido || f.favorito ? media10 : null);
    if (rb == null) { f.usado = false; continue; }
    if (f.curtido) rb += bCurt;
    if (f.favorito) rb += bFav;
    f.rb = rb; f.usado = true;
    let rc = rb - media10;
    if (f.curtido) rc = Math.max(rc, 0.5);
    if (f.favorito) rc = Math.max(rc, 1.0);
    f.rc = rc;
  }
  return { obras, media10, n: obras.length };
}

/* =====================================================================
   1 e 5. Modelo: linha de base pela qualidade pública e pesos dos atributos
   ===================================================================== */
export function montarModelo(obras, A, naoMeInteressa, cfg) {
  const usados = obras.filter((f) => f.usado);
  const reg = usados.filter((f) => f.r10 != null);
  let beta = 0.5, a = 0;
  if (reg.length >= 3) {
    const mq = media(reg.map((f) => f.q)), mr = media(reg.map((f) => f.r10));
    let sxy = 0, sxx = 0;
    for (const f of reg) { sxy += (f.q - mq) * (f.r10 - mr); sxx += (f.q - mq) ** 2; }
    const ols = sxx > 1e-6 ? sxy / sxx : 0.5;
    beta = reg.length < 30 ? (reg.length * ols + 20 * 0.5) / (reg.length + 20) : ols;
    beta *= A.qualidade;
    a = mr - beta * mq;
  } else a = (reg.length ? media(reg.map((f) => f.r10)) : cfg.qualidadeMedia) - beta * cfg.qualidadeMedia;
  const base = (q) => a + beta * q;
  for (const f of usados) {
    let e = f.rb - base(f.q);
    if (f.curtido) e = Math.max(e, 0.25);
    if (f.favorito) e = Math.max(e, 0.5);
    f.e = e;
  }
  const est = {};
  for (const g of Object.keys(cfg.grupos)) est[g] = new Map();
  const somar = (g, chave, nome, e, f) => {
    let x = est[g].get(chave);
    if (!x) { x = { chave, nome, n: 0, soma: 0, melhor: null, pior: null }; est[g].set(chave, x); }
    x.n++; x.soma += e;
    if (f && (!x.melhor || e > x.melhor.e)) x.melhor = f;
    if (f && (!x.pior || e < x.pior.e)) x.pior = f;
  };
  for (const f of usados) { const at = cfg.atributos(f.ft); for (const g in at) for (const [c, nome] of at[g]) somar(g, c, nome, f.e, f); }
  for (const ft of naoMeInteressa) { const at = cfg.atributos(ft); for (const g in at) for (const [c, nome] of at[g]) somar(g, c, nome, -0.5, null); }
  const N = Math.max(2, usados.length), logN = Math.log(N);
  for (const g of Object.keys(cfg.grupos)) for (const x of est[g].values()) {
    x.w = x.soma / (x.n + cfg.grupos[g].k);
    if (cfg.grupos[g].idf) x.w *= Math.max(0, Math.log(N / x.n)) / logN;
  }
  const desvio = Math.sqrt(media(usados.map((f) => (f.rc || 0) ** 2))) || 1;
  return { a, beta, base, est, usados, desvio };
}

/* =====================================================================
   2. Contribuição dos atributos: maior |w| do grupo + 0,25 × o resto; limites por grupo e no total
   ===================================================================== */
export function contribuicao(ft, M, cfg, grupos = {}) {
  const at = cfg.atributos(ft), partes = [];
  let total = 0, semelhanca = 0;
  for (const g of Object.keys(cfg.grupos)) {
    if (!cfg.grupos[g].peso || grupos[g] === false) continue;
    const ws = (at[g] || []).map(([c]) => M.est[g].get(c)).filter(Boolean).sort((x, y) => Math.abs(y.w) - Math.abs(x.w));
    if (!ws.length) continue;
    const resto = ws.slice(1).reduce((s, x) => s + x.w, 0);
    const c = limitar(ws[0].w + 0.25 * resto, LIM_GRUPO) * cfg.grupos[g].peso;
    total += c; semelhanca += Math.abs(c);
    partes.push({ g, x: ws[0], v: c });
  }
  return { total: limitar(total, LIM_TOTAL), partes, semelhanca };
}

/* =====================================================================
   3. Diversidade: MMR e travas (2 por criador, 1 por franquia) no topo; faixas de descoberta
   ===================================================================== */
function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let i = 0; for (const x of a) if (b.has(x)) i++;
  return i / (a.size + b.size - i);
}
function conjuntos(ft, cfg) {
  const at = cfg.atributos(ft), out = {};
  for (const g of Object.keys(cfg.grupos)) if (cfg.grupos[g].sim) out[g] = new Set((at[g] || []).map((x) => x[0]));
  return out;
}
function similaridade(x, y, cfg) {
  let s = 0;
  for (const g of Object.keys(x)) s += cfg.grupos[g].sim * jaccard(x[g], y[g]);
  return s;
}

export function diversificar(lista, A, cfg, ftDe) {
  const topo = lista.slice(0, N_MMR), resto = lista.slice(N_MMR);
  if (!topo.length) return lista;
  const max = Math.max(...topo.map((c) => c.score)), min = Math.min(...topo.map((c) => c.score));
  const norm = (c) => max > min ? (c.score - min) / (max - min) : 1;
  topo.forEach((c) => { c._conj = c._conj || conjuntos(ftDe(c.id), cfg); });
  const escolhidos = [], porCriador = new Map(), porFranquia = new Map(), adiados = [];
  const restantes = new Set(topo);
  while (restantes.size) {
    let melhor = null, mv = -Infinity;
    for (const c of restantes) {
      let sim = 0;
      for (const e of escolhidos) { const s = similaridade(c._conj, e._conj, cfg); if (s > sim) sim = s; }
      const v = A.lambda * norm(c) - (1 - A.lambda) * sim;
      if (v > mv) { mv = v; melhor = c; }
    }
    restantes.delete(melhor);
    const { criador, franquia } = cfg.travas(ftDe(melhor.id));
    if (escolhidos.length < 20 && ((criador && (porCriador.get(criador) || 0) >= 2) || (franquia && (porFranquia.get(franquia) || 0) >= 1))) { adiados.push(melhor); continue; }
    if (criador) porCriador.set(criador, (porCriador.get(criador) || 0) + 1);
    if (franquia) porFranquia.set(franquia, (porFranquia.get(franquia) || 0) + 1);
    escolhidos.push(melhor);
  }
  return [...escolhidos, ...adiados.sort((x, y) => y.score - x.score), ...resto];
}

/** De cada 20, a maioria de alta compatibilidade, algumas de descoberta (usuários parecidos) e de fora da bolha. */
export function faixas(lista, todos, M, A, cfg, ftDe) {
  const nDesc = Math.round(20 * A.exploracao * 2 / 3), nExp = Math.round(20 * A.exploracao / 3);
  if (!nDesc && !nExp) return lista;
  const usados = new Set(lista.slice(0, 20 - nDesc - nExp).map((c) => c.id));
  const desc = todos.filter((c) => !usados.has(c.id) && c.cfz > 0.5 && c.attr < 0.4 && c.q >= 7.0)
    .sort((x, y) => y.cfz - x.cfz).slice(0, nDesc);
  desc.forEach((c) => { usados.add(c.id); c.faixa = 'descoberta'; });
  const [gGenero, gTema] = cfg.gruposBolha;
  const pouco = (g, ch) => { const x = M.est[g].get(ch); return !x || (x.n <= 2 && x.w >= 0); };
  const exp = todos.filter((c) => {
    if (usados.has(c.id) || c.q < 7.5) return false;
    const at = cfg.atributos(ftDe(c.id));
    const gen = at[gGenero] || [], tem = at[gTema] || [];
    const neg = [...gen, ...tem].some(([ch]) => (M.est[gGenero].get(ch) || M.est[gTema].get(ch))?.w < -0.05);
    const poucos = tem.filter(([ch]) => pouco(gTema, ch)).length;
    return !neg && (gen.some(([ch]) => pouco(gGenero, ch)) || (tem.length >= 3 && poucos / tem.length >= 0.5));
  }).sort((x, y) => y.q - x.q).slice(0, nExp);
  exp.forEach((c) => { usados.add(c.id); c.faixa = 'bolha'; });
  const principal = lista.filter((c) => !desc.includes(c) && !exp.includes(c));
  const topo = principal.slice(0, 20 - desc.length - exp.length);
  const extras = [...desc, ...exp];
  const out = [];
  let ie = 0;
  for (let i = 0; i < topo.length; i++) { out.push(topo[i]); if ((i + 1) % 3 === 0 && ie < extras.length) out.push(extras[ie++]); }
  while (ie < extras.length) out.push(extras[ie++]);
  return [...out, ...principal.slice(topo.length)];
}

/* =====================================================================
   7. Explicação: até 3 atributos que mais pesaram, com a obra que puxou cada um
   ===================================================================== */
export function explicar(c, cfg) {
  const out = [];
  for (const p of c.partes) {
    if (Math.abs(p.v) < 0.12) continue;
    const g = cfg.grupos[p.g], x = p.x, ref = p.v > 0 ? x.melhor : x.pior;
    let por = '';
    if (p.v > 0 && ref?.favorito) por = `porque ${ref.n} é um dos seus favoritos`;
    else if (p.v > 0 && ref?.curtido) por = `porque você curtiu ${ref.n}`;
    out.push({ icone: g.icone, v: p.v, rot: g.rot, nome: x.nome, por, n: x.n });
  }
  out.sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
  return out.slice(0, 3);
}

/** Ordena por uma função e grava o score. */
export function ordenar(arr, f) {
  return arr.map((c) => ({ c, s: f(c) })).sort((x, y) => y.s - x.s).map(({ c, s }) => { c.score = s; return c; });
}

/** z-score do sinal de usuários parecidos (cf) entre os candidatos, limitado em ±2,5. */
export function zSinal(lista) {
  const cfs = lista.map((c) => c.cf), m = media(cfs), d = Math.sqrt(media(cfs.map((x) => (x - m) ** 2))) || 1;
  lista.forEach((c) => { c.cfz = limitar((c.cf - m) / d, Z_MAX); });
}

/** Ponto de entrada simples (usado nos testes): perfil, pontuação e exclusão, sem buscar candidatos. */
export function recomendar({ registros = [], candidatos = [] }) {
  const conhecidas = new Set(registros.map((r) => r.obra));
  return { recomendacoes: candidatos.filter((c) => !conhecidas.has(c.id)) };
}
