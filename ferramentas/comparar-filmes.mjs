/**
 * Compara o motor novo com o motor.js do recomendador de filmes antigo (repositório Projetos), com a mesma entrada.
 * Uso (Node 24, no container): node ferramentas/comparar-filmes.mjs <usuario> <caminho do motor.js antigo>
 * O motor antigo roda sem mudanças num contexto que imita a página (S, tmdb, cache), usando o mesmo cache do banco.
 * Até 14/12/2026 a lista por conteúdo era idêntica (30/30). Desde 15/12/2026 o novo difere de propósito (só por
 * conteúdo, candidatos do /similar, estimativa pela nota pública para os assistidos sem nota, exclusão por título):
 * a ferramenta mostra as duas listas lado a lado e quanto têm em comum, para julgar se o novo ficou igual ou melhor.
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
{
  const aba = 'content';
  const a = antigo.listas[aba].slice(0, 30).map((c) => c.id), n = novo.listas[aba].slice(0, 30).map((c) => c.id);
  const comuns = a.filter((id) => n.includes(id)).length;
  console.log(`por conteúdo: ${antigo.listas[aba].length} x ${novo.listas[aba].length} itens; em comum no top 30: ${comuns}/30`);
  for (let i = 0; i < 30; i++) console.log(String(i + 1).padStart(2), (titulo(a[i]) + '').slice(0, 38).padEnd(40), (titulo(n[i]) + '').slice(0, 38));
}
