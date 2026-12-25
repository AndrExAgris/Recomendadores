/**
 * Motor dos animes por conteúdo: do histórico à lista. Só contas, sem rede nem banco (quem busca é o conteudo.js).
 * A estrutura é a dos filmes e dos jogos: cada sinal vira desvios da média dos candidatos e entra com um peso medido
 * (docs/animes.md). Cada franquia vista conta uma vez; a nota dela é a média das suas notas na franquia.
 */
import { tagEmPortugues, tagServeDeMotivo } from './tags.js';

export const GRUPOS = {
  estudio: { peso: 2, rot: 'Estúdio', icone: 'building' },
  staff: { peso: 1, rot: 'Staff', icone: 'user' },
  tag: { peso: 0.25, rot: 'Tag', icone: 'tag' },
  genero: { peso: 1, rot: 'Gênero', icone: 'category' },
};
const GRUPOS_HABITO = ['genero', 'tag', 'epoca', 'formato', 'origem'];
const K = 3, Q_POP = 2000, Q_MEDIA = 6.8;

/** { grupo: [[chave, nome, peso], ...] }. Só tags com rank de 60 ou mais e sem spoiler. */
const guardadas = new WeakMap();
export function caracteristicas(m) {
  let c = guardadas.get(m);
  if (c) return c;
  const decada = m.startDate?.year ? Math.floor(m.startDate.year / 10) * 10 : null;
  c = {
    estudio: (m.studios?.nodes || []).map((s) => ['estudio:' + s.id, s.name, 1]),
    staff: (m.staff?.nodes || []).map((s) => ['staff:' + s.id, s.name?.full || '', 1]),
    tag: (m.tags || []).filter((x) => x.rank >= 60 && !x.isMediaSpoiler).map((x) => ['tag:' + x.name, x.name, x.rank / 100]),
    genero: (m.genres || []).map((g) => ['genero:' + g, g, 1]),
    epoca: decada ? [['epoca:' + decada, 'Anos ' + decada, 1]] : [],
    formato: m.format ? [['formato:' + m.format, m.format, 1]] : [],
    origem: m.countryOfOrigin ? [['origem:' + m.countryOfOrigin, m.countryOfOrigin, 1]] : [],
  };
  guardadas.set(m, c);
  return c;
}
/** Nota média do AniList (0 a 10), puxada para 6,8 quando pouca gente viu. */
export const qualidade = (m) => { const n = m.popularity || 0; return (n * (m.averageScore ? m.averageScore / 10 : Q_MEDIA) + Q_POP * Q_MEDIA) / (n + Q_POP); };

const estatistica = (v) => { const m = v.reduce((a, b) => a + b, 0) / Math.max(1, v.length); return { m, d: Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, v.length)) || 1 }; };

/**
 * franquias: [{ e, obras: [m] }], com e = quanto gostou da franquia, em desvios da própria média (0 é neutro).
 * catalogo: as obras à mão, para saber o que é raro e o que é comum.
 */
export function montarPerfil(franquias, catalogo) {
  const N = Math.max(1, catalogo.length), H = Math.max(1, franquias.length), quantos = new Map(), est = new Map();
  for (const m of catalogo) for (const l of Object.values(caracteristicas(m))) for (const [ch] of l) quantos.set(ch, (quantos.get(ch) || 0) + 1);
  for (const f of franquias) {
    const vistas = new Map();   // cada característica conta uma vez por franquia
    for (const m of f.obras) for (const [g, l] of Object.entries(caracteristicas(m))) for (const [ch, nome, p] of l) if (!(vistas.get(ch)?.p >= p)) vistas.set(ch, { g, nome, p, m });
    for (const [ch, { g, nome, p, m }] of vistas) {
      const x = est.get(ch) || est.set(ch, { ch, g, nome, n: 0, peso: 0, soma: 0, melhor: null }).get(ch);
      x.n++; x.peso += p; x.soma += p * f.e;
      if (!x.melhor || f.e > x.melhor.e) x.melhor = { e: f.e, m };
    }
  }
  for (const x of est.values()) x.gosto = x.soma / (x.peso + K);
  return {
    franquias, est,
    raridade: (ch) => Math.log((N + 1) / ((quantos.get(ch) || 0) + 1)),
    habito: (ch) => Math.log(0.9 * (est.get(ch)?.n || 0) / H + 0.1) - Math.log(0.9 * (quantos.get(ch) || 0) / N + 0.1),
  };
}

export function conteudo(P, m) {
  let total = 0;
  const partes = [], c = caracteristicas(m);
  for (const g of Object.keys(GRUPOS)) {
    let norma = 0;
    for (const [ch, , p] of c[g]) norma += (P.raridade(ch) * p) ** 2;
    if (!norma) continue;
    norma = Math.sqrt(norma);
    for (const [ch, , p] of c[g]) {
      const x = P.est.get(ch);
      if (!x) continue;
      const v = GRUPOS[g].peso * P.raridade(ch) * p * x.gosto / norma;
      total += v; partes.push({ g, x, v });
    }
  }
  return { total, partes };
}
export function habito(P, m) {
  const c = caracteristicas(m);
  let s = 0;
  for (const g of GRUPOS_HABITO) if (c[g].length) s += c[g].reduce((t, [ch]) => t + P.habito(ch), 0) / c[g].length;
  return s;
}

export const PESOS = { conteudo: 0.2, habito: 1.6, qualidade: 0.5, popular: 0.8 };

/** candidatos: [m]. Devolve [{ m, z, base, partes }], sem ordem. */
export function pontuar(P, candidatos, pesos = PESOS) {
  const cs = candidatos.map((m) => {
    const k = conteudo(P, m);
    return { m, partes: k.partes, bruto: { conteudo: k.total, habito: habito(P, m), qualidade: qualidade(m), popular: Math.log10(1 + (m.popularity || 0)) } };
  });
  for (const s of Object.keys(PESOS)) {
    const e = estatistica(cs.map((c) => c.bruto[s]));
    for (const c of cs) (c.z ||= {})[s] = Math.max(-6, Math.min(6, (c.bruto[s] - e.m) / e.d));
  }
  for (const c of cs) c.base = Object.entries(pesos).reduce((t, [s, w]) => t + w * c.z[s], 0);
  return cs;
}

/* =====================================================================
   Lista: variedade (MMR), até 2 por estúdio a cada 20 e algumas descobertas
   ===================================================================== */
const LAMBDA = 0.75, N_MMR = 200, MAX_ESTUDIO = 2, JANELA = 20;
/** Descobertas em cada 10 animes. */
export const VAGAS = 1;

/** Descoberta: menos visto que metade dos animes da pessoa, bem avaliado, e com motivo nas características. */
function marcarDescobertas(P, cs) {
  const pop = P.franquias.map((f) => Math.max(0, ...f.obras.map((m) => m.popularity || 0))).sort((a, b) => a - b), normal = pop[Math.floor(pop.length * 0.5)] || 0;
  for (const c of cs) c.descoberta = (c.m.popularity || 0) < normal && c.z.conteudo >= 0.3 && (c.m.averageScore || 0) >= 74;
}
const conjunto = (m) => new Set(Object.entries(caracteristicas(m)).filter(([g]) => GRUPOS[g]).flatMap(([, l]) => l.map((x) => x[0])));
function semelhanca(raridade, a, b) {
  let s = 0;
  for (const ch of a.conj) if (b.conj.has(ch)) s += raridade(ch) ** 2;
  return s / Math.sqrt(a.norma * b.norma || 1);
}

export function montarLista(P, cs) { marcarDescobertas(P, cs); return listaVariada(P.raridade, cs, VAGAS); }

/** O quanto cada característica é rara num conjunto de obras: função (chave) → log. */
export function raridades(obras) {
  const quantos = new Map();
  for (const m of obras) for (const l of Object.values(caracteristicas(m))) for (const [ch] of l) quantos.set(ch, (quantos.get(ch) || 0) + 1);
  return (ch) => Math.log((obras.length + 1) / ((quantos.get(ch) || 0) + 1));
}

/** cs com nota, já ordenados. Devolve a lista pronta: o trecho variado e depois o resto em ordem de nota. */
export function listaVariada(raridade, cs, vagas = 0) {
  for (const c of cs) c.descoberta ||= false;
  const topo = cs.slice(0, N_MMR), restantes = new Set(topo);   // descoberta também tem de estar entre as melhores
  if (!topo.length) return cs;
  for (const c of restantes) { c.conj = conjunto(c.m); c.norma = [...c.conj].reduce((s, ch) => s + raridade(ch) ** 2, 0); c.repete = 0; }
  const notas = [...restantes].map((c) => c.nota), min = Math.min(...notas), escala = Math.max(...notas) - min || 1, lista = [];
  // estúdio nos animes, autor nos mangás (a primeira pessoa da staff)
  const estudio = (c) => c.m.studios?.nodes?.[0]?.id ?? c.m.staff?.nodes?.[0]?.id;
  while (restantes.size) {
    const quantos = new Map();
    for (const c of lista.slice(-(JANELA - 1))) quantos.set(estudio(c), (quantos.get(estudio(c)) || 0) + 1);
    const bloco = lista.slice(Math.floor(lista.length / 10) * 10), quer = vagas > 0 && bloco.filter((c) => c.descoberta).length < Math.floor((bloco.length + 1) / (10 / vagas) + 1e-9);
    const escolher = (serve) => {
      let melhor = null, mv = -Infinity;
      for (const c of restantes) { if (!serve(c)) continue; const v = LAMBDA * (c.nota - min) / escala - (1 - LAMBDA) * c.repete; if (v > mv) { mv = v; melhor = c; } }
      return melhor;
    };
    const livre = (c) => !estudio(c) || (quantos.get(estudio(c)) || 0) < MAX_ESTUDIO;
    const c = escolher((x) => livre(x) && x.descoberta === quer) || escolher(livre);
    if (!c) break;
    restantes.delete(c); lista.push(c);
    for (const o of restantes) o.repete = Math.max(o.repete, semelhanca(raridade, c, o));
  }
  const dentro = new Set(lista);
  for (const c of dentro) { delete c.conj; delete c.norma; delete c.repete; }
  return [...lista, ...cs.filter((c) => !dentro.has(c))];
}

/** Até 3 motivos { icone, v, rot, nome, n, por? }, do que mais pesou para o que menos pesou. Só o que apareceu em 2 franquias ou mais. */
export function explicar(c, titulo) {
  return c.partes.filter((p) => p.v > 0 && p.x.n >= 2 && (p.g !== 'tag' || tagServeDeMotivo(p.x.nome))).sort((a, b) => b.v - a.v).slice(0, 3)
    .map(({ g, x, v }) => ({ icone: GRUPOS[g].icone, v, rot: GRUPOS[g].rot, nome: g === 'tag' ? tagEmPortugues(x.nome) : x.nome, n: x.n, por: titulo(x.melhor.m) }));
}
