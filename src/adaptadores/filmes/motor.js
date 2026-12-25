/**
 * Motor dos filmes: do histórico à lista. Só contas, sem rede nem banco (quem busca os dados é o index.js).
 *
 *   1. montarPerfil   quanto a pessoa gosta de cada característica e o que ela costuma ver
 *   2. pontuar        os sinais de cada candidato, na mesma escala, somados com pesos medidos (docs/filmes.md)
 *   3. aplicarAjustes os pedidos do botão de cada filme
 *   4. montarLista    apostas e descobertas, com variedade (MMR e limites por pessoa e franquia)
 *   5. explicar       os motivos que mais pesaram
 */

/* =====================================================================
   Características de um filme: { grupo: [[chave, nome, peso], ...] }. As chaves são as mesmas dos ajustes.
   ===================================================================== */
export const GENEROS = [[28, 'Ação'], [12, 'Aventura'], [16, 'Animação'], [35, 'Comédia'], [80, 'Crime'], [99, 'Documentário'], [18, 'Drama'], [10751, 'Família'], [14, 'Fantasia'], [36, 'História'], [27, 'Terror'], [10402, 'Música'], [9648, 'Mistério'], [10749, 'Romance'], [878, 'Ficção científica'], [10770, 'Filme para TV'], [53, 'Suspense'], [10752, 'Guerra'], [37, 'Faroeste']];
export const GN = Object.fromEntries(GENEROS);
const GRUPOS = ['diretor', 'roteirista', 'ator', 'genero', 'tema', 'pais', 'idioma', 'epoca', 'produtora', 'franquia'];
const GRUPOS_HABITO = ['genero', 'epoca', 'pais', 'idioma'];

const guardadas = new WeakMap();
export function caracteristicas(ft) {
  let c = guardadas.get(ft);
  if (c) return c;
  const l = (g, lista, peso = () => 1) => (lista || []).map(([id, nome], i) => [g + ':' + id, nome, peso(i)]);
  const decada = Math.floor((ft.y || 0) / 10) * 10;
  c = {
    diretor: l('diretor', ft.dir),
    roteirista: l('roteirista', ft.wri),
    ator: l('ator', ft.cast, (i) => 1 / Math.sqrt(1 + i)),
    genero: l('genero', (ft.g || []).filter((g) => GN[g]).map((g) => [g, GN[g]])),
    tema: l('tema', ft.kw),
    pais: l('pais', (ft.ctry || []).map((x) => [x, x])),
    idioma: ft.l ? [['idioma:' + ft.l, ft.l, 1]] : [],
    epoca: ft.y ? [['epoca:' + decada, 'Anos ' + decada, 1]] : [],
    produtora: l('produtora', ft.emp),
    franquia: ft.coll ? [['franquia:' + ft.coll[0], ft.coll[1], 1]] : [],
  };
  guardadas.set(ft, c);
  return c;
}
export function chaves(ft) { return new Set(['filme:' + ft.id, ...Object.values(caracteristicas(ft)).flatMap((l) => l.map((x) => x[0]))]); }

/* =====================================================================
   1. Perfil
   ===================================================================== */
const K = 3;   // correção para poucas amostras: (3 × média + soma das notas) / (n + 3)

/** Quanto a pessoa gostou de cada filme (f.e), em desvios da própria média. Visto sem nota é neutro. */
export function montarHistorico(filmes) {
  const notas = filmes.filter((f) => f.r).map((f) => f.r);
  const media = notas.length ? notas.reduce((a, b) => a + b, 0) / notas.length : 3.5;
  const desvio = Math.max(0.5, Math.sqrt(notas.reduce((s, r) => s + (r - media) ** 2, 0) / Math.max(1, notas.length)));
  for (const f of filmes) {
    let e = f.r ? (f.r - media) / desvio : 0;
    if (f.l) e = Math.max(e, 0.5) + 0.5;
    if (f.fav) e = Math.max(e, 1) + 1;
    f.e = Math.min(3, e);
  }
  return { filmes, media };
}

/** catalogo: detalhes de todos os filmes à mão (histórico e candidatos), para saber o que é raro e o que é comum. */
export function montarPerfil(hist, catalogo) {
  const N = catalogo.length, H = Math.max(1, hist.filmes.length), quantos = new Map(), est = new Map();
  for (const ft of catalogo) for (const l of Object.values(caracteristicas(ft))) for (const [ch] of l) quantos.set(ch, (quantos.get(ch) || 0) + 1);
  for (const f of hist.filmes) for (const [g, l] of Object.entries(caracteristicas(f.ft))) for (const [ch, nome, p] of l) {
    let x = est.get(ch);
    if (!x) est.set(ch, x = { ch, g, nome, n: 0, peso: 0, soma: 0, filmes: [] });
    x.n++; x.peso += p; x.soma += p * f.e; x.filmes.push(f);
  }
  // a média corrigida, já descontada a média da pessoa: 0 é indiferente, positivo é acima do normal dela
  for (const x of est.values()) x.gosto = x.soma / (x.peso + K);
  return {
    hist, est,
    raridade: (ch) => Math.log((N + 1) / ((quantos.get(ch) || 0) + 1)),
    // o que ela vê mais (ou menos) do que o normal do catálogo; amortecido, para ser um empurrão e não um bloqueio
    habito: (ch) => Math.log(0.9 * (est.get(ch)?.n || 0) / H + 0.1) - Math.log(0.9 * (quantos.get(ch) || 0) / N + 0.1),
  };
}

/* =====================================================================
   2. Sinais e pontuação
   ===================================================================== */
/** Pesos medidos em usuários do MovieLens fora do treino. semVizinhos: para filmes que o arquivo não conhece. */
export const PESOS = {
  comVizinhos: { vizinhos: 0.9, conteudo: 0.3, habito: 0.2, qualidade: 0.2 },
  semVizinhos: { apoio: 0.12, conteudo: 0.42, habito: 0.5, qualidade: 0.72 },
};
const Q_VOTOS = 500, Q_MEDIA = 6.3;
/** Nota do público corrigida pelo número de votos. */
export const qualidade = (ft) => ((ft.vc || 0) * (ft.va || 0) + Q_VOTOS * Q_MEDIA) / ((ft.vc || 0) + Q_VOTOS);

/** Soma das características, dividida pelo tamanho da lista: uma coincidência só, entre muitas etiquetas, quase some. */
export function conteudo(P, ft) {
  let total = 0;
  const partes = [];
  for (const [g, l] of Object.entries(caracteristicas(ft))) {
    let norma = 0;
    for (const [ch, , p] of l) norma += (P.raridade(ch) * p) ** 2;
    if (!norma) continue;
    norma = Math.sqrt(norma);
    for (const [ch, , p] of l) {
      const x = P.est.get(ch);
      if (!x) continue;
      const v = P.raridade(ch) * p * x.gosto / norma;
      total += v; partes.push({ g, x, v });
    }
  }
  return { total, partes };
}

export function habito(P, ft) {
  const c = caracteristicas(ft);
  let s = 0;
  for (const g of GRUPOS_HABITO) if (c[g].length) s += c[g].reduce((t, [ch]) => t + P.habito(ch), 0) / c[g].length;
  return s;
}

/** Soma, para cada filme, o que os filmes vistos dizem dele. ligacoes(id) → [[id, peso], ...]. */
function espalhar(hist, ligacoes) {
  const soma = new Map(), deQuem = new Map();
  for (const f of hist.filmes) {
    const w = Math.max(0, 1 + f.e);
    if (!w) continue;
    for (const [id, p] of ligacoes(f.id) || []) {
      soma.set(id, (soma.get(id) || 0) + w * p);
      (deQuem.get(id) || deQuem.set(id, []).get(id)).push([f, w * p]);
    }
  }
  return { soma, deQuem };
}

const estatistica = (v) => { const m = v.reduce((a, b) => a + b, 0) / Math.max(1, v.length); return { m, d: Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, v.length)) || 1 }; };
const somar = (z, pesos) => Object.entries(pesos).reduce((s, [k, w]) => s + w * z[k], 0);

/**
 * vizinhos: Relacoes do MovieLens. recomendados: Map(id do filme visto → [[id, peso]]) com os recomendados do TMDB.
 * Devolve [{ id, ft, z: sinais na mesma escala, base, partes, deQuem }].
 */
export function pontuar(P, candidatos, { vizinhos, recomendados }) {
  const V = espalhar(P.hist, (id) => { const v = vizinhos?.de(id); return v && v.ids.map((x, i) => [x, v.pesos[i]]); });
  const T = espalhar(P.hist, (id) => recomendados.get(id));
  const grau = new Map();
  for (const l of recomendados.values()) for (const [id] of l) grau.set(id, (grau.get(id) || 0) + 1);
  const cs = candidatos.map((ft) => {
    const k = conteudo(P, ft);
    return {
      id: ft.id, ft, partes: k.partes, conhecido: Boolean(vizinhos?.conhece(ft.id)),
      bruto: { vizinhos: V.soma.get(ft.id) || 0, apoio: (T.soma.get(ft.id) || 0) / Math.sqrt(5 + (grau.get(ft.id) || 0)), conteudo: k.total, habito: habito(P, ft), qualidade: qualidade(ft) },
      deQuem: (V.deQuem.get(ft.id) || T.deQuem.get(ft.id) || []).sort((a, b) => b[1] - a[1]).slice(0, 5).map((x) => x[0]),
    };
  });
  // mesma escala: desvios da média entre os candidatos (os vizinhos, só entre os filmes que o arquivo conhece)
  const conhecidos = cs.filter((c) => c.conhecido), base = {};
  for (const s of ['vizinhos', 'apoio', 'conteudo', 'habito', 'qualidade']) base[s] = estatistica((s === 'vizinhos' ? conhecidos : cs).map((c) => c.bruto[s]));
  for (const c of cs) {
    c.z = {};
    for (const s in base) c.z[s] = Math.max(-6, Math.min(6, (c.bruto[s] - base[s].m) / base[s].d));
    if (!c.conhecido) c.z.vizinhos = 0;
    c.sem = somar(c.z, PESOS.semVizinhos);
    c.base = c.conhecido ? somar(c.z, PESOS.comVizinhos) : null;
  }
  // filme fora do MovieLens: a conta sem vizinhos, levada para a mesma média e o mesmo espalhamento da outra
  if (conhecidos.length >= 30) {
    const a = estatistica(conhecidos.map((c) => c.sem)), b = estatistica(conhecidos.map((c) => c.base));
    for (const c of cs) if (!c.conhecido) c.base = b.m + (c.sem - a.m) / a.d * b.d;
  } else for (const c of cs) c.base = c.sem;
  return cs;
}

/* =====================================================================
   3. Ajustes: { alvo: chave da característica ou "filme:<id>", acao: mais | menos | nenhuma, nome }
   ===================================================================== */
const FORCA = 1.5;       // em desvios da pontuação: mais do que o gosto calculado costuma pesar
const FORCA_MAX = 2.5;   // a soma dos "mais" de um filme para aqui

/** De 0 a 1: características em comum (as raras contam mais) ou a relação entre os dois no MovieLens, a maior. */
function parecido(P, a, b, vizinhos) {
  const ca = chaves(a), cb = chaves(b);
  let comum = 0, todas = 0;
  for (const ch of new Set([...ca, ...cb])) { if (ch.startsWith('filme:')) continue; const r = P.raridade(ch) ** 2; todas += r; if (ca.has(ch) && cb.has(ch)) comum += r; }
  const v = vizinhos?.de(a.id), i = v ? v.ids.indexOf(b.id) : -1;
  return Math.min(1, Math.max(todas ? 3 * comum / todas : 0, i >= 0 ? v.pesos[i] / v.pesos[0] : 0));
}

/** c.nota = base + ajustes; os bloqueados saem. ftDe dá os detalhes dos filmes citados nos ajustes. */
export function aplicarAjustes(P, cs, ajustes, { vizinhos, ftDe, watchlist = new Set() }) {
  const d = estatistica(cs.map((c) => c.base)).d, out = [];
  const bloqueios = ajustes.filter((a) => a.acao === 'nenhuma').map((a) => a.alvo), pesos = ajustes.filter((a) => a.acao !== 'nenhuma');
  for (const c of cs) {
    const ch = chaves(c.ft);
    if (bloqueios.some((b) => ch.has(b))) continue;
    let mais = 0, menos = 0;
    const pedidos = [];
    for (const a of pesos) {
      const doFilme = a.alvo.startsWith('filme:'), ref = doFilme && ftDe(+a.alvo.slice(6));
      const quanto = ch.has(a.alvo) ? 1 : ref ? parecido(P, ref, c.ft, vizinhos) : 0;
      if (quanto < 0.15) continue;
      const v = FORCA * d * quanto;
      if (a.acao === 'mais') mais += v; else menos += v;
      pedidos.push({ ...a, v: a.acao === 'mais' ? v : -v });
    }
    const interesse = watchlist.has(c.id) ? 0.25 * d : 0;
    out.push({ ...c, watchlist: interesse > 0, pedidos, pedido: Math.min(mais, FORCA_MAX * d) - menos, nota: c.base + Math.min(mais, FORCA_MAX * d) - menos + interesse });
  }
  return out.sort((a, b) => b.nota - a.nota);
}

/* =====================================================================
   4. Lista: apostas seguras e descobertas, com variedade
   ===================================================================== */
/** Descobertas em cada 10 filmes. */
export const MODOS = { garantida: 1, normal: 3, arriscada: 5 };
/** Nota do público (já corrigida pelos votos) para ser descoberta: um pouco acima da média 6,3 de um filme sem votos. */
const MIN_DESCOBERTA = 6.45;
const LAMBDA = 0.75, N_MMR = 250, MAX_PESSOA = 2, JANELA = 20, MAX_PEDIDOS = 3, N_LISTA = 600;

/** Mesma direção e quase o mesmo elenco: remontagem, versão estendida ou outro filme do mesmo grupo. */
export function mesmaEquipe(a, b) {
  if (!(a.dir || []).some(([x]) => (b.dir || []).some(([y]) => x === y))) return false;
  const elenco = new Set((b.cast || []).map((x) => x[0]));
  return (a.cast || []).filter((x) => elenco.has(x[0])).length >= 6;
}

/**
 * Descoberta: menos conhecido que a maioria dos filmes que a pessoa vê e fora do costume dela (gêneros, épocas, países
 * e idiomas), ou bem pouco conhecido. Precisa de motivo forte: o que ela gostou, ou as características, apontam para ele.
 * Continuação de franquia que ela já segue não é descoberta, nem um filme recente só por ainda ter poucos votos,
 * nem outra versão de um filme mais conhecido.
 */
function marcarDescobertas(P, cs) {
  const votos = P.hist.filmes.map((f) => f.ft.vc || 0).sort((a, b) => a - b), faixa = (p) => votos[Math.floor(votos.length * p)] || 0;
  const habitos = cs.map((c) => c.z.habito).sort((a, b) => a - b), meio = habitos[Math.floor(habitos.length / 2)] ?? 0;
  const normal = faixa(0.5), pouco = faixa(0.2), recente = new Date().getFullYear() - 2;
  const conhecidos = [...P.hist.filmes, ...cs].map((x) => x.ft).filter((f) => (f.cast || []).length >= 6);
  for (const c of cs) {
    const v = c.ft.vc || 0, motivo = Math.max(c.conhecido ? c.z.vizinhos : c.z.apoio, c.z.conteudo) >= 1 && c.nota > 0;
    c.descoberta = motivo && qualidade(c.ft) >= MIN_DESCOBERTA && !(c.ft.coll && P.est.has('franquia:' + c.ft.coll[0]))
      && ((v < pouco && c.ft.y < recente) || (v < normal && c.z.habito <= meio))
      && !conhecidos.some((f) => f.id !== c.id && f.vc > v && mesmaEquipe(c.ft, f));
  }
}

/** Filmes parecidos entre si: características em comum, as raras contando mais. */
function semelhanca(P, a, b) {
  let s = 0;
  for (const ch of a.conj) if (b.conj.has(ch)) s += P.raridade(ch) ** 2;
  return s / Math.sqrt(a.norma * b.norma);
}

/** cs já ordenados por nota. Devolve a lista pronta. */
export function montarLista(P, cs, modo = 'normal') {
  marcarDescobertas(P, cs);
  const topo = cs.slice(0, N_MMR);
  // descobertas que ficaram abaixo do corte entram também: a nota delas já desconta o que a pessoa vê pouco
  const mais = cs.slice(N_MMR).filter((c) => c.descoberta).slice(0, 60), restantes = new Set([...topo, ...mais]);
  for (const c of restantes) { c.conj = chaves(c.ft); c.norma = [...c.conj].reduce((s, ch) => s + P.raridade(ch) ** 2, 0); c.repete = 0; }
  // a descoberta é ordenada sem a penalidade de fugir do costume, que é justamente o que ela faz
  const valor = (c) => c.descoberta ? c.nota - Math.min(0, PESOS[c.conhecido ? 'comVizinhos' : 'semVizinhos'].habito * c.z.habito) : c.nota;
  const notas = [...restantes].map(valor), max = Math.max(...notas), min = Math.min(...notas), escala = max - min || 1;
  const seguros = new Set([...cs].sort((a, b) => (b.nota - b.pedido) - (a.nota - a.pedido)).slice(0, 30).map((c) => c.id));
  const lista = [], franquias = new Set(), vagas = MODOS[modo] ?? MODOS.normal;
  while (restantes.size) {
    const recentes = lista.slice(-(JANELA - 1)), pessoas = new Map();
    for (const c of recentes) for (const id of new Set([...(c.ft.dir || []), ...(c.ft.wri || [])].map((x) => x[0]))) pessoas.set(id, (pessoas.get(id) || 0) + 1);
    const bloco = lista.slice(Math.floor(lista.length / 10) * 10), pedidos = bloco.filter((c) => c.pedido > 0 && !seguros.has(c.id)).length;
    // descobertas espalhadas pelo bloco de 10: 1 → 6ª posição; 3 → 3ª, 6ª e 9ª; 5 → alternadas
    const passo = 10 / vagas, quer = bloco.filter((c) => c.descoberta).length < Math.floor((bloco.length + 1 + (vagas === 1 ? 4 : 0)) / passo + 1e-9);
    const escolher = (serve) => {
      let melhor = null, mv = -Infinity;
      for (const c of restantes) {
        if (!serve(c)) continue;
        const v = LAMBDA * (valor(c) - min) / escala - (1 - LAMBDA) * c.repete;
        if (v > mv) { mv = v; melhor = c; }
      }
      return melhor;
    };
    const livre = (c) => !(c.ft.coll && franquias.has(c.ft.coll[0]))
      && [...(c.ft.dir || []), ...(c.ft.wri || [])].every(([id]) => (pessoas.get(id) || 0) < MAX_PESSOA)
      && !(c.pedido > 0 && !seguros.has(c.id) && pedidos >= MAX_PEDIDOS);
    const c = escolher((x) => livre(x) && x.descoberta === quer) || escolher(livre);
    if (!c) break;   // o que sobrou só repetiria franquias e pessoas
    restantes.delete(c); lista.push(c);
    if (c.ft.coll) franquias.add(c.ft.coll[0]);
    for (const o of restantes) o.repete = Math.max(o.repete, semelhanca(P, c, o));
  }
  // depois do trecho variado, o resto em ordem de nota: é o que os filtros da página usam
  const dentro = new Set(lista.map((c) => c.id));
  for (const c of cs) {
    if (lista.length >= N_LISTA) break;
    if (dentro.has(c.id) || (c.ft.coll && franquias.has(c.ft.coll[0]))) continue;
    if (c.ft.coll) franquias.add(c.ft.coll[0]);
    lista.push(c);
  }
  return lista;
}

/* =====================================================================
   5. Por que recomendei: só o que mais pesou
   ===================================================================== */
const ROTULO = { diretor: ['movie', 'Direção'], roteirista: ['script', 'Roteiro'], ator: ['masks-theater', 'Elenco'], genero: ['category', 'Gênero'], tema: ['tag', 'Tema'], pais: ['world', 'País'], idioma: ['language', 'Idioma'], epoca: ['calendar', 'Época'], produtora: ['building', 'Produtora'], franquia: ['books', 'Franquia'] };

/** Até 4 motivos { tipo, icone, v, ... }, do que mais pesou para o que menos pesou. A página escreve a frase. */
export function explicar(P, c) {
  const w = PESOS[c.conhecido ? 'comVizinhos' : 'semVizinhos'], out = [];
  for (const p of c.pedidos) out.push({ tipo: 'ajuste', icone: 'adjustments-horizontal', v: p.v, acao: p.acao, alvo: p.alvo, nome: p.nome });
  const viz = c.conhecido ? w.vizinhos * c.z.vizinhos : w.apoio * c.z.apoio;
  if (viz > 0 && c.deQuem.length) out.push({ tipo: c.conhecido ? 'vizinhos' : 'apoio', icone: 'users', v: viz, filmes: c.deQuem.slice(0, 3).map((f) => ({ id: f.id, n: f.ft.t, r: f.r ?? null, fav: !!f.fav, l: !!f.l })) });
  // conteúdo: cada característica leva a sua parte; a que apareceu num filme só não é motivo
  const total = c.partes.reduce((s, p) => s + Math.abs(p.v), 0) || 1;
  for (const p of c.partes) {
    const v = w.conteudo * Math.abs(c.z.conteudo) * p.v / total;
    if (p.x.n < 2 || Math.abs(v) < 0.04) continue;
    out.push({ tipo: 'caracteristica', icone: ROTULO[p.g][0], v, grupo: p.g, rot: ROTULO[p.g][1], nome: p.x.nome, vistos: p.x.n });
  }
  const h = w.habito * c.z.habito;
  if (Math.abs(h) > 0.25) out.push({ tipo: 'habito', icone: 'calendar', v: h });
  if (w.qualidade && c.z.qualidade > 0) out.push({ tipo: 'qualidade', icone: 'star', v: w.qualidade * c.z.qualidade });
  if (c.watchlist) out.push({ tipo: 'watchlist', icone: 'bookmark', v: 0.2 });
  out.sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
  const maior = Math.abs(out[0]?.v || 0);
  return out.filter((x) => x.tipo === 'ajuste' || Math.abs(x.v) >= 0.12 * maior).slice(0, 4);
}
