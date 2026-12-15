/**
 * Compara o motor novo dos animes com as funções do recomendador antigo (repositório Projetos), extraídas do
 * index.html dele sem mudanças: buildSeeds, aggregate e agruparFranquias, com a mesma lista e o mesmo cache.
 * Uso (Node 24, no container): node ferramentas/comparar-animes.mjs <usuario> <index.html antigo> [ANIME|MANGA]
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { banco } from '../src/banco.js';
import { config } from '../src/config.js';
import { Animes } from '../src/adaptadores/animes/index.js';
import { gql, OBRAS_Q, FRANQ_Q } from '../src/adaptadores/animes/anilist.js';

const [nome, caminho, tipo = 'ANIME'] = process.argv.slice(2);
const db = banco(config.dados);
const animes = new Animes(db);
const P = animes.perfil(nome);
const FORMATOS = tipo === 'ANIME' ? ['TV', 'TV_SHORT', 'MOVIE', 'OVA', 'ONA', 'SPECIAL'] : ['MANGA', 'ONE_SHOT'];
const opcoes = { unscored: false, formats: FORMATOS, favBonus: 1.5 };

// ----- novo -----
const novo = await animes.recomendar(nome, tipo, opcoes, () => {});

// ----- antigo: trechos do index.html, sem mudanças -----
const html = readFileSync(caminho, 'utf8');
const trecho = (de, ate) => html.slice(html.indexOf(de), html.indexOf(ate));
const codigo = [
  trecho('/* ---------- franquias', 'function filtered('),
  trecho('function dnum(', 'function fmtDate('),
].join('\n');
// nós e recomendações já no cache do servidor: o antigo os recebe prontos (como no localStorage dele)
animes.carregarNos([...animes.nos.keys()]);
const nos = Object.fromEntries([...animes.nos].map(([k, v]) => [k, { ...v, at: Date.now() }]));
const lista = new Map(P.lists[tipo].map((e) => [e.mediaId, e]));
const S = {
  lists: { [tipo]: lista }, favs: { [tipo]: new Map(P.favs[tipo].map((m) => [m.id, m])), STAFF: new Map(), STUDIO: new Map() },
  F: { [tipo]: { unscored: false, formats: new Set(FORMATOS), showDone: false, showDropped: false } },
  recCache: { [tipo]: new Map() }, cands: {}, tagPool: {}, base: {}, obras: new Map(animes.obras), busyT: {}, again: {}, mode: null,
};
const ctx = {
  S, FAV_BONUS: 1.5, store: { get: (k, d) => (k === 'pdl-nos-1' ? nos : d), set() {} }, busy() {}, idle() {}, setTimeout, clearTimeout,
  gql, OBRAS_Q, FRANQ_Q, GAP: 2200, console, Map, Set, Math, Object, Array, Date, JSON, Number, String, Promise,
};
vm.createContext(ctx);
vm.runInContext(codigo + '\n;this.buildSeeds = buildSeeds; this.aggregate = aggregate; this.agruparFranquias = agruparFranquias;', ctx);
const seeds = ctx.buildSeeds(tipo);
const recs = await animes.recomendacoesDe(tipo, seeds.map((s) => s.id));
for (const [id, v] of recs) S.recCache[tipo].set(id, v);
ctx.aggregate(tipo, seeds);
await ctx.agruparFranquias(tipo);
const antigo = [...S.cands[tipo].values()];

const ordem = (l) => l.slice().sort((a, b) => b.raw - a.raw || a.m.id - b.m.id);
const a = ordem(antigo), n = ordem(novo.cands);
const titulo = (c) => c.m.title?.romaji;
console.log(`base antiga ${JSON.stringify(S.base[tipo])}\nbase nova   ${JSON.stringify(novo.base)}`);
console.log(`candidatos: antigo ${a.length}, novo ${n.length}`);
const k = Math.min(a.length, n.length, 50);
const iguais = a.slice(0, k).filter((c, i) => n[i].m.id === c.m.id && Math.abs(n[i].raw - c.raw) < 1e-9).length;
console.log(`top ${k} com a mesma obra e a mesma pontuação: ${iguais}/${k}`);
const ia = new Set(a.map((c) => c.m.id)), inn = new Set(n.map((c) => c.m.id));
console.log('só no antigo:', a.filter((c) => !inn.has(c.m.id)).map(titulo).slice(0, 8), '\nsó no novo:', n.filter((c) => !ia.has(c.m.id)).map(titulo).slice(0, 8));
process.exit(iguais === k && a.length === n.length ? 0 : 1);
