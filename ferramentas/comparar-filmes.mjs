/**
 * Compara o motor novo com o motor.js do recomendador de filmes antigo (repositório Projetos), com a mesma entrada.
 * Uso (Node 24, no container): node ferramentas/comparar-filmes.mjs <usuario> <caminho do motor.js antigo>
 * O motor antigo roda sem mudanças num contexto que imita a página (S, tmdb, cache), usando o mesmo cache do banco.
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { banco, lerCache, gravarCache } from '../src/banco.js';
import { config } from '../src/config.js';
import { Filmes, AJUSTES_PADRAO } from '../src/adaptadores/filmes/index.js';
import { tmdb, compactarRec, GN } from '../src/adaptadores/filmes/tmdb.js';
import { nk, emParalelo } from '../src/util/comum.js';

const [usuario, caminhoAntigo] = process.argv.slice(2);
const db = banco(config.dados);
const filmes = new Filmes(db);
const D = await filmes.dados(usuario);

// ----- motor antigo -----
const S = { data: D, feat: filmes.catalogo.feat, wlSet: new Set(D.wl.filter((f) => f.id).map((f) => f.id)), ajustes: { ...AJUSTES_PADRAO }, feedback: { visto: {}, mais: [], nao: [] }, F: { crit: { autor: true, elenco: true, kw: true, genero: true } } };
const ctx = {
  S, tmdb, compactRec: compactarRec, GN, nk, console, Math, Map, Set, JSON, Object, Array, Number, String, Promise, Date, Infinity, isNaN, parseFloat,
  cget: async (k) => lerCache(db, 'tmdb:' + k), cset: (k, d) => gravarCache(db, 'tmdb:' + k, d, 7 * 86400),
  pool: (itens, n, fn, p) => emParalelo(itens, n, fn, p),
  loadFeats: (ids, p) => filmes.catalogo.carregar(ids, p),
  fmt1: (n) => Number(n).toFixed(1), esc: (s) => String(s), localStorage: { getItem: () => null, setItem: () => {} }, window: {},
};
vm.createContext(ctx);
vm.runInContext(readFileSync(caminhoAntigo, 'utf8') + '\n;this.prepararHistorico = prepararHistorico; this.rodarMotor = rodarMotor;', ctx);
ctx.prepararHistorico();
let t = Date.now();
const antigo = await ctx.rodarMotor({});
const tAntigo = (Date.now() - t) / 1000;

// ----- motor novo -----
t = Date.now();
const { R: novo } = await filmes.recomendar(usuario, {}, {});
const tNovo = (Date.now() - t) / 1000;

const titulo = (id) => filmes.ftDe(id)?.t || id;
console.log(`tempo (cache quente): antigo ${tAntigo}s, novo ${tNovo}s`);
let tudoIgual = true;
for (const aba of ['content', 'user', 'geral']) {
  const a = antigo.listas[aba].slice(0, 30).map((c) => c.id), n = novo.listas[aba].slice(0, 30).map((c) => c.id);
  const iguais = a.filter((id, i) => n[i] === id).length, comuns = a.filter((id) => n.includes(id)).length, alvo = Math.max(a.length, n.length);
  const pa = new Map(antigo.listas[aba].map((c) => [c.id, c.pred])), dif = Math.max(...novo.listas[aba].map((c) => Math.abs((pa.get(c.id) ?? c.pred) - c.pred)));
  console.log(`${aba}: ${antigo.listas[aba].length} x ${novo.listas[aba].length} itens; top ${alvo} na mesma posição: ${iguais}/${alvo}, em comum: ${comuns}/${alvo}; maior diferença de nota prevista: ${dif.toExponential(1)}`);
  if (iguais < alvo) { tudoIgual = false; console.log('  antigo:', a.slice(0, 10).map(titulo).join(' | ')); console.log('  novo:  ', n.slice(0, 10).map(titulo).join(' | ')); }
}
const fa = antigo.franquia.map((c) => c.id).join(), fn = novo.franquia.map((c) => c.id).join();
console.log('franquias iguais:', fa === fn, `(${antigo.franquia.length})`);
process.exit(tudoIgual && fa === fn ? 0 : 1);
