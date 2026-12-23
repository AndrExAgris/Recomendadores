/*
 * Mede o recomendador de filmes com as notas de um perfil já importado.
 * Uso: make avaliar-filmes USUARIO=nome
 *
 * Em 5 rodadas, esconde 20% dos filmes vistos, refaz o perfil e os candidatos sem eles e confere onde os bons
 * escondidos (curtidos, favoritos ou acima da sua média) aparecem. Os ajustes do botão e a watchlist ficam de fora.
 * Compara com uma lista dos mais populares e com o motor sem cada sinal.
 */
import { abrirBanco } from '../src/banco.js';
import { config } from '../src/config.js';
import { Filmes } from '../src/adaptadores/filmes/index.js';
import { aplicarAjustes, montarLista, MODOS, PESOS } from '../src/adaptadores/filmes/motor.js';

const usuario = process.argv[2];
if (!usuario) { console.error('Diga o usuário: make avaliar-filmes USUARIO=nome'); process.exit(1); }
const F = new Filmes(abrirBanco(config.dados), config.dados), D = await F.dados(usuario);
if (!D) { console.error('Perfil não encontrado. Importe a exportação do Letterboxd antes.'); process.exit(1); }

/* sorteio fixo, para duas execuções darem o mesmo resultado */
const ids = D.films.filter((f) => f.id).map((f) => f.id).sort((a, b) => a - b);
let semente = 11;
for (let i = ids.length - 1; i > 0; i--) { semente = (semente * 48271) % 2147483647; const j = semente % (i + 1); [ids[i], ids[j]] = [ids[j], ids[i]]; }

function medir(lista, bons) {
  const pos = lista.map((id, i) => bons.has(id) ? i : -1).filter((i) => i >= 0), ate = (n) => pos.filter((i) => i < n).length;
  const ideal = Array.from({ length: Math.min(bons.size, 100) }, (_, i) => 1 / Math.log2(i + 2)).reduce((a, b) => a + b, 0);
  return { 'P@20': ate(20) / 20, 'R@50': ate(50) / bons.size, 'R@100': ate(100) / bons.size, 'NDCG@100': pos.filter((i) => i < 100).reduce((s, i) => s + 1 / Math.log2(i + 2), 0) / ideal };
}
/* bons acima dos ruins: a chance de um bom escondido ficar na frente de um ruim escondido */
function acima(cs, valor, bons, ruins) {
  const b = cs.filter((c) => bons.has(c.id)).map(valor), r = cs.filter((c) => ruins.has(c.id)).map(valor);
  let s = 0; for (const x of b) for (const y of r) s += x > y ? 1 : x === y ? 0.5 : 0;
  return b.length && r.length ? s / (b.length * r.length) : null;
}
const semSinal = (sinal) => (c) => Object.entries(PESOS[c.conhecido ? 'comVizinhos' : 'semVizinhos']).reduce((s, [k, p]) => k === sinal ? s : s + p * (c.z[k] || 0), 0);

const soma = new Map();
const anotar = (nome, m) => { const L = soma.get(nome) || []; L.push(m); soma.set(nome, L); };
for (let rodada = 0; rodada < 5; rodada++) {
  const fora = new Set(ids.filter((_, i) => i % 5 === rodada));
  const c = await F.contexto(usuario, null, { D: { ...D, films: D.films.filter((f) => !fora.has(f.id)) }, semWatchlist: true, semFranquias: true, ajustes: [] });
  const media = c.hist.media, escondidos = D.films.filter((f) => fora.has(f.id));
  const bom = (f) => f.l || f.fav || (f.r && f.r > media);
  const bons = new Set(escondidos.filter(bom).map((f) => f.id)), ruins = new Set(escondidos.filter((f) => !bom(f) && f.r && f.r < media).map((f) => f.id));
  const variante = (nome, valor) => anotar(nome, { ...medir([...c.cs].sort((a, b) => valor(b) - valor(a)).map((x) => x.id), bons), 'bons > ruins': acima(c.cs, valor, bons, ruins) });
  variante('mais populares', (x) => x.ft.vc);
  variante('motor', semSinal(''));
  for (const s of ['vizinhos', 'apoio', 'conteudo', 'habito', 'qualidade']) variante('  sem ' + s, semSinal(s));
  const ordem = aplicarAjustes(c.P, c.cs, [], { vizinhos: F.relacoes, ftDe: F.ftDe });
  for (const modo of Object.keys(MODOS)) anotar('lista ' + modo, medir(montarLista(c.P, ordem, modo).map((x) => x.id), bons));
}
const tabela = {};
for (const [nome, L] of soma) tabela[nome] = Object.fromEntries(Object.keys(L[0]).map((k) => { const v = L.map((m) => m[k]).filter((x) => x != null); return [k, +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(3)]; }));
console.table(tabela);
console.log('Média de 5 rodadas. Diferenças de 0,02 ou menos podem ser acaso.');
