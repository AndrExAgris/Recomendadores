/**
 * Motor dos jogos: do histórico à lista. Só contas, sem rede nem banco (quem busca os dados é o index.js).
 * A estrutura é a do motor dos filmes (src/adaptadores/filmes/motor.js), com características e sinais de jogo.
 *
 *   1. montarPerfil     o que se repete nos jogos a que a pessoa se dedicou, por dimensão (dimensoes.json)
 *   2. pontuar          os sinais de cada candidato, na mesma escala, somados com pesos medidos (docs/jogos.md)
 *   3. aplicarAjustes   os pedidos do botão de cada jogo
 *   4. montarLista      apostas e descobertas, com variedade
 *   5. explicar         os motivos que mais pesaram
 */
import { readFileSync } from 'node:fs';

const TABELA = JSON.parse(readFileSync(new URL('./dimensoes.json', import.meta.url)));
/** { chave: { nome, icone, peso } }, na ordem da tabela. */
export const DIMENSOES = Object.fromEntries(Object.entries(TABELA.dimensoes).map(([k, { nome, icone, peso }]) => [k, { nome, icone, peso }]));
const DIMENSAO_DE = new Map();
for (const [k, d] of Object.entries(TABELA.dimensoes)) for (const t of d.tags) if (!DIMENSAO_DE.has(t)) DIMENSAO_DE.set(t, k);
export const GENERICAS = new Set(TABELA.genericas);
const IDLE = new Set(TABELA.idle);
export const ehIdle = (tags) => Object.keys(tags || {}).some((t) => IDLE.has(t));

/** Categorias de jogadores da loja (ids da Steam) → tag da dimensão social. Completam as tags, que às vezes faltam. */
const CATEGORIAS = { 1: 'Multiplayer', 2: 'Singleplayer', 9: 'Co-op', 20: 'Massively Multiplayer', 24: 'Split Screen', 36: 'PvP', 38: 'Online Co-Op', 39: 'Local Co-Op', 49: 'PvP' };
const PESO_GENERICA = 0.3, N_TAGS = 20;
const EMPRESAS = { desenvolvedor: ['building', 'Desenvolvedor'], distribuidora: ['briefcase', 'Distribuidora'], franquia: ['books', 'Franquia'] };

/* =====================================================================
   Características de um jogo: { grupo: [[chave, nome, peso], ...] }. As chaves são as mesmas dos ajustes.
   jogo: { id, n, tags: { nome: votos }, cat: [ids], dev, pub, fr: [nomes], pos, neg, d }
   ===================================================================== */
const guardadas = new WeakMap();
export function caracteristicas(jg) {
  let c = guardadas.get(jg);
  if (c) return c;
  c = Object.fromEntries([...Object.keys(DIMENSOES), ...Object.keys(EMPRESAS)].map((g) => [g, []]));
  const tags = Object.entries(jg.tags || {}).sort((a, b) => b[1] - a[1]).slice(0, N_TAGS), max = tags[0]?.[1] || 1, tem = new Set();
  const por = (t, p) => { const g = DIMENSAO_DE.get(t); if (!g || tem.has(t)) return; tem.add(t); c[g].push([g + ':' + t, t, p * (GENERICAS.has(t) ? PESO_GENERICA : 1)]); };
  for (const [t, v] of tags) por(t, Math.sqrt(v / max));
  for (const x of jg.cat || []) if (CATEGORIAS[x]) por(CATEGORIAS[x], 0.5);
  for (const [g, campo] of [['desenvolvedor', 'dev'], ['distribuidora', 'pub'], ['franquia', 'fr']]) for (const n of new Set(jg[campo] || [])) c[g].push([g + ':' + n, n, 1]);
  guardadas.set(jg, c);
  return c;
}
export const chaves = (jg) => new Set(['jogo:' + jg.id, ...Object.values(caracteristicas(jg)).flatMap((l) => l.map((x) => x[0]))]);

/* =====================================================================
   1. Perfil. historico: [{ id, jg, e }], com e = interesse de 0 a 1 (0 é neutro e não entra na conta)
   ===================================================================== */
const K = 3;   // correção para poucas amostras

/** Quantos jogos do catálogo têm cada característica: diz o que é raro e o que é comum. */
export function contarCatalogo(catalogo) {
  const quantos = new Map();
  for (const jg of catalogo) for (const l of Object.values(caracteristicas(jg))) for (const [ch] of l) quantos.set(ch, (quantos.get(ch) || 0) + 1);
  return { quantos, N: catalogo.length };
}

export function montarPerfil(historico, { quantos, N }) {
  const jogos = historico.filter((h) => h.e > 0), est = new Map();
  let total = 0;
  for (const h of jogos) {
    total += h.e;
    for (const [g, l] of Object.entries(caracteristicas(h.jg))) for (const [ch, nome, p] of l) {
      let x = est.get(ch);
      if (!x) est.set(ch, x = { ch, g, nome, n: 0, soma: 0, peso: 0, jogos: [] });
      x.n++; x.soma += h.e * p; x.peso += h.e; x.jogos.push(h);
    }
  }
  for (const x of est.values()) x.gosto = x.soma / (total + K);        // que parte do interesse passa por ela
  const comum = (ch) => (quantos.get(ch) || 0) / N;
  return {
    jogos, est, total,
    raridade: (ch) => Math.log((N + 1) / ((quantos.get(ch) || 0) + 1)),
    // o quanto ela aparece mais (ou menos) nos jogos da pessoa do que no catálogo; amortecido
    habito: (ch) => Math.log(((est.get(ch)?.peso || 0) + K * comum(ch)) / (total + K) + 0.05) - Math.log(comum(ch) + 0.05),
  };
}

/** O perfil para a página: por dimensão, as características que mais se destacam, com 0 a 100 dentro da dimensão. */
export function perfilPorDimensao(P, limite = 8) {
  return Object.entries(DIMENSOES).map(([id, d]) => {
    const l = [...P.est.values()].filter((x) => x.g === id && (x.n >= 2 || P.jogos.length < 5)).map((x) => ({ nome: x.nome, n: x.n, parte: x.peso / P.total, gosto: x.gosto * Math.sqrt(Math.max(0.1, P.raridade(x.ch))), jogos: [...x.jogos].sort((a, b) => b.e - a.e).slice(0, 3).map((h) => h.jg.n) }))
      .sort((a, b) => b.gosto - a.gosto).slice(0, limite), maior = l[0]?.gosto || 1;
    return { id, nome: d.nome, icone: d.icone, itens: l.map((x) => ({ ...x, gosto: Math.round(100 * x.gosto / maior) })) };
  });
}

/* =====================================================================
   2. Sinais e pontuação
   ===================================================================== */
/** Pesos medidos em bibliotecas fora do treino (docs/jogos.md). semVizinhos: jogos que o arquivo não conhece. */
export const PESOS = {
  comVizinhos: { vizinhos: 0.9, conteudo: 0.2, qualidade: 0.2 },
  semVizinhos: { conteudo: 0.6, qualidade: 0.3, popular: 0.3 },
};
/**
 * Empurrão, em desvios, para os jogos que o arquivo de relações não conhece. O arquivo para em 2022 e só o melhor
 * vizinho chega ao topo por ele: sem isto, os lançamentos mais novos quase não aparecem no começo (docs/jogos.md).
 */
const FORA_DO_ARQUIVO = 0.5;
const SINAIS = ['vizinhos', 'conteudo', 'habito', 'qualidade', 'popular'];
const PESO_EMPRESA = 0.5, Q_VOTOS = 200, Q_MEDIA = 0.75;
export const avaliacoes = (jg) => (jg.pos || 0) + (jg.neg || 0);
/** Parte de avaliações positivas, corrigida quando são poucas. */
export const qualidade = (jg) => ((jg.pos || 0) + Q_VOTOS * Q_MEDIA) / (avaliacoes(jg) + Q_VOTOS);

/** Soma por dimensão, dividida pelo tamanho da ficha: uma coincidência só, entre muitas tags, quase some. */
export function conteudo(P, jg) {
  let total = 0;
  const partes = [];
  for (const [g, l] of Object.entries(caracteristicas(jg))) {
    let norma = 0;
    for (const [ch, , p] of l) norma += (P.raridade(ch) * p) ** 2;
    if (!norma) continue;
    norma = Math.sqrt(norma);
    const w = DIMENSOES[g]?.peso ?? PESO_EMPRESA;
    for (const [ch, , p] of l) {
      const x = P.est.get(ch);
      if (!x) continue;
      const v = w * P.raridade(ch) ** 2 * p * x.gosto / norma;
      total += v; partes.push({ g, x, v });
    }
  }
  return { total, partes };
}

/** O quanto o jogo é do tipo que ela mais joga. Não entra na nota (não melhorou a medida): só ajuda a marcar descobertas. */
export function habito(P, jg) {
  let s = 0;
  const c = caracteristicas(jg);
  for (const g in DIMENSOES) {
    let soma = 0, peso = 0;
    for (const [ch, , p] of c[g]) { soma += p * P.habito(ch); peso += p; }
    if (peso) s += DIMENSOES[g].peso * soma / peso;
  }
  return s;
}

/** Soma, para cada jogo, o que os jogos da pessoa dizem dele. ligacoes(id) → [[id, peso], ...]. */
function espalhar(P, ligacoes) {
  const soma = new Map(), deQuem = new Map();
  for (const h of P.jogos) for (const [id, p] of ligacoes(h.id) || []) {
    soma.set(id, (soma.get(id) || 0) + h.e * p);
    (deQuem.get(id) || deQuem.set(id, []).get(id)).push([h, h.e * p]);
  }
  return { soma, deQuem };
}

const estatistica = (v) => { const m = v.reduce((a, b) => a + b, 0) / Math.max(1, v.length); return { m, d: Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, v.length)) || 1 }; };
const somar = (z, pesos) => Object.entries(pesos).reduce((s, [k, w]) => s + w * z[k], 0);
const LIMITE = 8;

/** vizinhos: Relacoes das bibliotecas. */
export function pontuar(P, candidatos, vizinhos) {
  const V = espalhar(P, (id) => { const v = vizinhos?.de(id); return v && v.ids.map((x, i) => [x, v.pesos[i]]); });
  const cs = candidatos.map((jg) => {
    const k = conteudo(P, jg);
    return {
      id: jg.id, jg, partes: k.partes, conhecido: Boolean(vizinhos?.conhece(jg.id)),
      bruto: { vizinhos: V.soma.get(jg.id) || 0, conteudo: k.total, habito: habito(P, jg), qualidade: qualidade(jg), popular: Math.log10(1 + avaliacoes(jg)) },
      deQuem: (V.deQuem.get(jg.id) || []).sort((a, b) => b[1] - a[1]).slice(0, 5).map((x) => x[0]),
    };
  });
  // mesma escala: desvios da média entre os candidatos (os vizinhos, só entre os jogos que o arquivo conhece)
  const conhecidos = cs.filter((c) => c.conhecido), base = {};
  for (const s of SINAIS) base[s] = estatistica((s === 'vizinhos' ? conhecidos : cs).map((c) => c.bruto[s]));
  for (const c of cs) {
    c.z = {};
    for (const s in base) c.z[s] = Math.max(-LIMITE, Math.min(LIMITE, (c.bruto[s] - base[s].m) / base[s].d));
    if (!c.conhecido) c.z.vizinhos = 0;
    c.sem = somar(c.z, PESOS.semVizinhos);
    c.base = c.conhecido ? somar(c.z, PESOS.comVizinhos) : null;
  }
  // jogo fora do arquivo: a conta sem vizinhos, levada para a mesma média e o mesmo espalhamento da outra
  if (conhecidos.length >= 30) {
    const a = estatistica(conhecidos.map((c) => c.sem)), b = estatistica(conhecidos.map((c) => c.base));
    for (const c of cs) if (!c.conhecido) c.base = b.m + ((c.sem - a.m) / a.d + FORA_DO_ARQUIVO) * b.d;
  } else for (const c of cs) c.base = c.sem;
  return cs;
}

/* =====================================================================
   3. Ajustes: { alvo: chave da característica ou "jogo:<id>", acao: mais | menos | nenhuma, nome }
   ===================================================================== */
const FORCA = 1.5;       // em desvios da pontuação: mais do que o gosto calculado costuma pesar
const FORCA_MAX = 2.5;   // a soma dos "mais" de um jogo para aqui

/** De 0 a 1: características em comum (as raras contam mais) ou a relação entre os dois nas bibliotecas, a maior. */
function parecido(P, a, b, vizinhos) {
  const ca = chaves(a), cb = chaves(b);
  let comum = 0, todas = 0;
  for (const ch of new Set([...ca, ...cb])) { if (ch.startsWith('jogo:')) continue; const r = P.raridade(ch) ** 2; todas += r; if (ca.has(ch) && cb.has(ch)) comum += r; }
  const v = vizinhos?.de(a.id), i = v ? v.ids.indexOf(b.id) : -1;
  return Math.min(1, Math.max(todas ? 2 * comum / todas : 0, i >= 0 ? v.pesos[i] / v.pesos[0] : 0));
}

/** c.nota = base + ajustes; os bloqueados saem. jogoDe dá a ficha dos jogos citados nos ajustes. */
export function aplicarAjustes(P, cs, ajustes, { vizinhos, jogoDe, desejos = new Set() }) {
  const d = estatistica(cs.map((c) => c.base)).d, out = [];
  const bloqueios = ajustes.filter((a) => a.acao === 'nenhuma').map((a) => a.alvo), pesos = ajustes.filter((a) => a.acao !== 'nenhuma');
  for (const c of cs) {
    const ch = chaves(c.jg);
    if (bloqueios.some((b) => ch.has(b))) continue;
    let mais = 0, menos = 0;
    const pedidos = [];
    for (const a of pesos) {
      const ref = a.alvo.startsWith('jogo:') && jogoDe(+a.alvo.slice(5));
      const quanto = ch.has(a.alvo) ? 1 : ref ? parecido(P, ref, c.jg, vizinhos) : 0;
      if (quanto < 0.2) continue;
      const v = FORCA * d * quanto;
      if (a.acao === 'mais') mais += v; else menos += v;
      pedidos.push({ ...a, v: a.acao === 'mais' ? v : -v });
    }
    const desejo = desejos.has(c.id) ? 0.25 * d : 0, pedido = Math.min(mais, FORCA_MAX * d) - menos;
    out.push({ ...c, desejo: desejo > 0, pedidos, pedido, nota: c.base + pedido + desejo });
  }
  return out.sort((a, b) => b.nota - a.nota);
}

/* =====================================================================
   4. Lista: apostas seguras e descobertas, com variedade
   ===================================================================== */
/** Descobertas em cada 10 jogos. */
export const MODOS = { garantida: 1, normal: 3, arriscada: 5 };
const LAMBDA = 0.75, N_MMR = 250, MAX_ESTUDIO = 2, JANELA = 20, MAX_PEDIDOS = 3, N_LISTA = 600;

/**
 * Descoberta: menos conhecido que a maioria dos jogos da pessoa e fora do costume dela, ou bem pouco conhecido, mas
 * com motivo forte (os jogos dela, ou as características, apontam para ele) e bem avaliado.
 */
function marcarDescobertas(P, cs) {
  const conhecidos = P.jogos.map((h) => avaliacoes(h.jg)).sort((a, b) => a - b), faixa = (p) => conhecidos[Math.floor(conhecidos.length * p)] || 0;
  const habitos = cs.map((c) => c.z.habito).sort((a, b) => a - b), meio = habitos[Math.floor(habitos.length * 0.75)] ?? 0;
  const normal = Math.min(faixa(0.5), 50000), pouco = Math.min(faixa(0.25), 5000);
  for (const c of cs) {
    const n = avaliacoes(c.jg), motivo = Math.max(c.z.vizinhos, c.z.conteudo) >= 1 && c.nota > 0;
    c.descoberta = motivo && n >= 50 && qualidade(c.jg) >= 0.78 && !(c.jg.fr || []).some((f) => P.est.has('franquia:' + f))
      && (n < pouco || (n < normal && c.z.habito <= meio));
  }
}

/** Jogos parecidos entre si: características em comum, as raras contando mais. */
function semelhanca(P, a, b) {
  let s = 0;
  for (const ch of a.conj) if (b.conj.has(ch)) s += P.raridade(ch) ** 2;
  return s / Math.sqrt(a.norma * b.norma || 1);
}

/** cs já ordenados por nota. Devolve a lista pronta. maximo: para uma lista curta, sem o resto em ordem de nota. */
export function montarLista(P, cs, modo = 'normal', maximo = N_LISTA) {
  marcarDescobertas(P, cs);
  const topo = cs.slice(0, N_MMR), mais = cs.slice(N_MMR).filter((c) => c.descoberta).slice(0, 60), restantes = new Set([...topo, ...mais]);
  for (const c of restantes) { c.conj = chaves(c.jg); c.norma = [...c.conj].reduce((s, ch) => s + P.raridade(ch) ** 2, 0); c.repete = 0; }
  const notas = [...restantes].map((c) => c.nota), max = Math.max(...notas), min = Math.min(...notas), escala = max - min || 1;
  const seguros = new Set([...cs].sort((a, b) => (b.nota - b.pedido) - (a.nota - a.pedido)).slice(0, 30).map((c) => c.id));
  const lista = [], franquias = new Set(), vagas = MODOS[modo] ?? MODOS.normal, estudios = (c) => new Set([...(c.jg.dev || []), ...(c.jg.pub || [])]);
  const livreDeFranquia = (c) => !(c.jg.fr || []).some((f) => franquias.has(f));
  while (restantes.size && lista.length < maximo) {
    const quantos = new Map();
    for (const c of lista.slice(-(JANELA - 1))) for (const e of estudios(c)) quantos.set(e, (quantos.get(e) || 0) + 1);
    const bloco = lista.slice(Math.floor(lista.length / 10) * 10), pedidos = bloco.filter((c) => c.pedido > 0 && !seguros.has(c.id)).length;
    // descobertas espalhadas pelo bloco de 10: 1 → 6ª posição; 3 → 3ª, 6ª e 9ª; 5 → alternadas
    const passo = 10 / vagas, quer = bloco.filter((c) => c.descoberta).length < Math.floor((bloco.length + 1 + (vagas === 1 ? 4 : 0)) / passo + 1e-9);
    const escolher = (serve) => {
      let melhor = null, mv = -Infinity;
      for (const c of restantes) {
        if (!serve(c)) continue;
        const v = LAMBDA * (c.nota - min) / escala - (1 - LAMBDA) * c.repete;
        if (v > mv) { mv = v; melhor = c; }
      }
      return melhor;
    };
    const livre = (c) => livreDeFranquia(c) && [...estudios(c)].every((e) => (quantos.get(e) || 0) < MAX_ESTUDIO) && !(c.pedido > 0 && !seguros.has(c.id) && pedidos >= MAX_PEDIDOS);
    const c = escolher((x) => livre(x) && x.descoberta === quer) || escolher(livre);
    if (!c) break;
    restantes.delete(c); lista.push(c);
    for (const f of c.jg.fr || []) franquias.add(f);
    for (const o of restantes) o.repete = Math.max(o.repete, semelhanca(P, c, o));
  }
  // depois do trecho variado, o resto em ordem de nota: é o que os filtros da página usam
  const dentro = new Set(lista.map((c) => c.id));
  for (const c of cs) {
    if (lista.length >= maximo) break;
    if (dentro.has(c.id) || !livreDeFranquia(c)) continue;
    for (const f of c.jg.fr || []) franquias.add(f);
    lista.push(c);
  }
  return lista;
}

/* =====================================================================
   5. Por que recomendei: só o que mais pesou
   ===================================================================== */
/** Até 4 motivos { tipo, icone, v, ... }, do que mais pesou para o que menos pesou. A página escreve a frase. */
export function explicar(P, c) {
  const w = PESOS[c.conhecido ? 'comVizinhos' : 'semVizinhos'], out = [];
  for (const p of c.pedidos) out.push({ tipo: 'ajuste', icone: 'adjustments-horizontal', v: p.v, acao: p.acao, alvo: p.alvo, nome: p.nome });
  if (c.conhecido && c.z.vizinhos > 0 && c.deQuem.length) out.push({ tipo: 'vizinhos', icone: 'users', v: w.vizinhos * c.z.vizinhos, jogos: c.deQuem.slice(0, 3).map((h) => h.jg.n) });
  // conteúdo: as características de cada dimensão numa frase só; a que apareceu num jogo só não é motivo
  const total = c.partes.reduce((s, p) => s + p.v, 0) || 1, grupos = new Map();
  for (const p of c.partes) if (p.x.n >= 2) { const g = grupos.get(p.g) || grupos.set(p.g, []).get(p.g); g.push(p); }
  if (c.z.conteudo > 0) for (const [g, l] of grupos) {
    l.sort((a, b) => b.v - a.v);
    const v = w.conteudo * c.z.conteudo * l.reduce((s, p) => s + p.v, 0) / total, [icone, rot] = DIMENSOES[g] ? [DIMENSOES[g].icone, DIMENSOES[g].nome] : EMPRESAS[g];
    out.push({ tipo: 'caracteristica', icone, v, grupo: g, rot, nomes: l.slice(0, 3).map((p) => p.x.nome), jogados: l[0].x.n });
  }
  if (c.z.qualidade > 0.5) out.push({ tipo: 'qualidade', icone: 'thumb-up', v: w.qualidade * c.z.qualidade });
  if (c.desejo) out.push({ tipo: 'desejo', icone: 'bookmark', v: 0.2 });
  out.sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
  // a característica mais forte aparece sempre: diz o que o jogo tem a ver com a pessoa, mesmo quando pesa pouco
  const maior = Math.abs(out[0]?.v || 0), principal = out.find((x) => x.tipo === 'caracteristica' && DIMENSOES[x.grupo]);
  const l = out.filter((x) => x.tipo === 'ajuste' || x === principal || Math.abs(x.v) >= 0.08 * maior);
  return l.filter((x, i) => i < 4 || x === principal).slice(0, 5);
}
