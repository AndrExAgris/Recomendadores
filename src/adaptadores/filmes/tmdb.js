/**
 * TMDB, Wikidata e IMDb (via agregarr) para os filmes. Tudo chamado pelo servidor: a chave do TMDB vem do
 * .env e nunca vai para a página. Respostas guardadas no cache do banco (mesmas validades do recomendador antigo).
 */
import { chave } from '../../config.js';
import { lerCache, gravarCache, lerCacheVarios } from '../../banco.js';
import { sleep, nk, emParalelo, erroFatal, buscarComPrazo } from '../../util/comum.js';

const DIAS = (n) => n * 86400;
export const anoDe = (d) => +(String(d || '').slice(0, 4)) || null;

export const GENEROS = [[28, 'Ação'], [12, 'Aventura'], [16, 'Animação'], [35, 'Comédia'], [80, 'Crime'], [99, 'Documentário'], [18, 'Drama'], [10751, 'Família'], [14, 'Fantasia'], [36, 'História'], [27, 'Terror'], [10402, 'Música'], [9648, 'Mistério'], [10749, 'Romance'], [878, 'Ficção científica'], [10770, 'Filme para TV'], [53, 'Suspense'], [10752, 'Guerra'], [37, 'Faroeste']];
export const GN = Object.fromEntries(GENEROS);

export function temChave() { return chave('tmdb').trim().length > 0; }

export async function tmdb(caminho, params = {}) {
  const k = chave('tmdb').trim();
  if (!k) throw erroFatal('Falta a chave do TMDB no .env do servidor (TMDB_API_KEY).');
  const u = new URL('https://api.themoviedb.org/3' + caminho);
  u.searchParams.set('language', 'pt-BR');
  for (const [c, v] of Object.entries(params)) if (v !== '' && v != null) u.searchParams.set(c, v);
  const h = { accept: 'application/json' };
  if (k.startsWith('eyJ')) h.Authorization = 'Bearer ' + k; else u.searchParams.set('api_key', k);
  for (let a = 0; a < 5; a++) {
    let r;
    try { r = await buscarComPrazo(u, 20000, { headers: h }); } catch { if (a < 4) { await sleep(800); continue; } throw new Error('Sem resposta do TMDB. Confira a internet do servidor.'); }
    if (r.status === 429) { await sleep(1200 * (a + 1)); continue; }
    if (r.status === 401) throw erroFatal('O TMDB recusou a chave configurada no .env do servidor.');
    if (r.status === 404) return {};
    if (!r.ok) throw new Error('O TMDB respondeu com erro ' + r.status + '.');
    return r.json();
  }
  throw new Error('O TMDB está limitando as consultas. Tente de novo em instantes.');
}

export const compactarRec = (r) => ({
  id: r.id, t: r.title || r.original_title || '', o: r.original_title || '', d: r.release_date || '', y: anoDe(r.release_date),
  g: r.genre_ids || [], p: r.poster_path || '', va: r.vote_average || 0, vc: r.vote_count || 0, l: r.original_language || '',
});

export function compactarDetalhe(d) {
  const crew = d.credits?.crew || [], cast = d.credits?.cast || [];
  const unicos = (arr) => { const s = new Set(); return arr.filter((p) => !s.has(p.id) && s.add(p.id)).map((p) => [p.id, p.name]); };
  return {
    id: d.id, t: d.title || d.original_title || '', o: d.original_title || '', d: d.release_date || '', y: anoDe(d.release_date), p: d.poster_path || '',
    l: d.original_language || '', g: (d.genres || []).map((g) => g.id), va: d.vote_average || 0, vc: d.vote_count || 0, rt: d.runtime || 0,
    imdb: d.external_ids?.imdb_id || d.imdb_id || '', ov: d.overview || '',
    dir: unicos(crew.filter((c) => c.job === 'Director')).slice(0, 3),
    wri: unicos(crew.filter((c) => c.department === 'Writing')).slice(0, 4),
    cast: unicos(cast.filter((c) => !/\b(self|himself|herself)\b/i.test(c.character || ''))).slice(0, 8),
    comp: unicos(crew.filter((c) => c.job === 'Original Music Composer')).slice(0, 2),
    dop: unicos(crew.filter((c) => c.job === 'Director of Photography')).slice(0, 2),
    prod: unicos(crew.filter((c) => c.job === 'Producer')).slice(0, 4),
    kw: (d.keywords?.keywords || []).slice(0, 25).map((k) => [k.id, k.name]),
    coll: d.belongs_to_collection ? [d.belongs_to_collection.id, d.belongs_to_collection.name] : null,
    ctry: (d.production_countries || []).map((c) => c.iso_3166_1).slice(0, 3),
  };
}

/** Detalhes (ft) dos filmes, com cache de 30 dias no banco e em memória. */
export class Catalogo {
  constructor(db) { this.db = db; this.feat = new Map(); this.falhou = new Set(); }

  async detalhe(id) {
    if (this.feat.has(id)) return this.feat.get(id);
    if (this.falhou.has(id)) return null;
    let f = lerCache(this.db, 'tmdb:f:' + id);
    if (!f) {
      try {
        const d = await tmdb(`/movie/${id}`, { append_to_response: 'credits,keywords,external_ids' });
        if (!d.id) { this.falhou.add(id); return null; }
        f = compactarDetalhe(d);
        gravarCache(this.db, 'tmdb:f:' + id, f, DIAS(30));
      } catch (e) { if (e.fatal) throw e; this.falhou.add(id); return null; }
    }
    this.feat.set(id, f);
    return f;
  }

  async carregar(ids, aoProgredir) {
    const faltam = [...new Set(ids)].filter((id) => !this.feat.has(id) && !this.falhou.has(id));
    if (!faltam.length) return;
    const doCache = lerCacheVarios(this.db, faltam.map((id) => 'tmdb:f:' + id));
    const buscar = [];
    for (const id of faltam) { const f = doCache.get('tmdb:f:' + id); if (f) this.feat.set(id, f); else buscar.push(id); }
    if (buscar.length) await emParalelo(buscar, 20, (id) => this.detalhe(id), aoProgredir);
  }

  /** Lista guardada no cache (recomendações, filmografias, temas), 7 dias. */
  async lista(chaveCache, buscar) {
    let d = lerCache(this.db, 'tmdb:' + chaveCache);
    if (d) return d;
    d = await buscar();
    gravarCache(this.db, 'tmdb:' + chaveCache, d, DIAS(7));
    return d;
  }
}

/**
 * Casamento exato do título do Letterboxd com um filme do TMDB (função resolver do adaptador).
 * Só aceita se o título bater (em inglês ou o original) e o ano estiver a no máximo 1 de distância;
 * títulos com subtítulo só para filmes sólidos (não documentário, 50 votos ou mais).
 */
export async function procurarFilme(n, y) {
  const t = nk(n);
  const ano = (r) => anoDe(r.release_date);
  const nomes = (r) => [r.title, r.original_title].map(nk).filter(Boolean);
  const exato = (r) => nomes(r).includes(t);
  const perto = (r) => nomes(r).some((x) => (x.includes(t) || t.includes(x)) && Math.min(x.length, t.length) / Math.max(x.length, t.length) >= 0.85);
  const cabeca = (x) => nk(String(x || '').split(/\s*:\s+|\s+[-–]\s+/)[0]);
  const nCab = cabeca(n);
  const comSubtitulo = (r) => [r.title, r.original_title].some((x) => cabeca(x) === t && nk(x) !== t) || (nCab !== t && nomes(r).includes(nCab));
  const solido = (r) => !(r.genre_ids || []).includes(99) && (r.vote_count || 0) >= 50;
  const escolher = (res) => {
    const anoPerto = (r) => !y || (ano(r) && Math.abs(ano(r) - y) <= 1);
    return res.find((r) => exato(r) && anoPerto(r)) || res.find((r) => y && ano(r) === y && perto(r))
      || res.find((r) => anoPerto(r) && comSubtitulo(r) && solido(r)) || null;
  };
  let d = await tmdb('/search/movie', { query: n, year: y || '', include_adult: 'false', language: 'en-US' });
  let r = escolher(d.results || []);
  if (!r && y) { d = await tmdb('/search/movie', { query: n, include_adult: 'false', language: 'en-US' }); r = escolher(d.results || []); }
  return r ? r.id : null;
}

/* ---------- notas de outros sites: Wikidata (Rotten Tomatoes, Metacritic, id do IMDb) e IMDb ---------- */
const RT_SCORE = 'Q108403393', RT_AVG = 'Q108403540';
const AGENTE = 'Recomendadores/0.1 (uso pessoal)';

async function wikidataLote(ids) {
  const q = `SELECT ?tmdb ?imdb ?val ?srcLabel ?method ?date WHERE {
  VALUES ?tmdb { ${ids.map((i) => `"${i}"`).join(' ')} }
  ?item wdt:P4947 ?tmdb .
  OPTIONAL { ?item wdt:P345 ?imdb }
  OPTIONAL { ?item p:P444 ?st . ?st ps:P444 ?val ; pq:P447 ?src .
    OPTIONAL { ?st pq:P459 ?method } OPTIONAL { ?st pq:P585 ?date } }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } }`;
  const r = await buscarComPrazo('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q), 45000, { headers: { accept: 'application/sparql-results+json', 'user-agent': AGENTE } });
  if (!r.ok) throw new Error('Wikidata ' + r.status);
  const j = await r.json(), acc = {};
  for (const b of j.results?.bindings || []) {
    const id = +b.tmdb.value;
    const e = acc[id] || (acc[id] = { imdb: '', rt: null, rtd: '', rta: null, rtad: '', mc: null, mcd: '' });
    if (b.imdb && !e.imdb) e.imdb = b.imdb.value;
    if (!b.val) continue;
    const v = b.val.value.trim(), src = b.srcLabel?.value || '', m = (b.method?.value || '').split('/').pop(), dt = b.date?.value || '';
    if (/rotten/i.test(src)) {
      if (m === RT_AVG || /\/\s*10$/.test(v)) { const x = parseFloat(v); if (!isNaN(x) && dt >= e.rtad) { e.rta = x; e.rtad = dt; } }
      else if (/^\d+\s*%$/.test(v) && (!m || m === RT_SCORE) && dt >= e.rtd) { e.rt = parseInt(v); e.rtd = dt; }
    } else if (/metacritic/i.test(src)) {
      const mm = v.match(/^(\d+)\s*\/\s*100$/); if (mm && dt >= e.mcd) { e.mc = +mm[1]; e.mcd = dt; }
    }
  }
  return acc;
}

/** Notas externas de vários filmes: { id: {imdb, rt, rta, mc, im, iv} }, com cache de 7 dias. */
export async function notasExternas(db, catalogo, ids) {
  const out = {};
  const faltam = [];
  const doCache = lerCacheVarios(db, ids.map((id) => 'ext:' + id));
  for (const id of ids) { const v = doCache.get('ext:' + id); if (v) out[id] = v; else faltam.push(id); }
  if (!faltam.length) return out;
  const novos = [];
  try {
    const lotes = []; for (let i = 0; i < faltam.length; i += 120) lotes.push(faltam.slice(i, i + 120));
    await emParalelo(lotes, 2, async (lote) => {
      const achados = await wikidataLote(lote);
      for (const id of lote) {
        const e = achados[id] || {};
        out[id] = { imdb: e.imdb || catalogo.feat.get(id)?.imdb || '', rt: e.rt ?? null, rta: e.rta ?? null, mc: e.mc ?? null, im: null, iv: null };
        novos.push(id);
      }
    });
  } catch (e) { console.warn('Wikidata:', e.message); }
  for (const id of faltam) if (!out[id] && catalogo.feat.get(id)?.imdb) { out[id] = { imdb: catalogo.feat.get(id).imdb, rt: null, rta: null, mc: null, im: null, iv: null }; novos.push(id); }
  try {
    const porImdb = new Map();
    for (const id of novos) { const e = out[id]; if (/^tt\d+$/.test(e.imdb)) { if (!porImdb.has(e.imdb)) porImdb.set(e.imdb, []); porImdb.get(e.imdb).push(id); } }
    const chaves = [...porImdb.keys()], lotes = [];
    for (let i = 0; i < chaves.length; i += 100) lotes.push(chaves.slice(i, i + 100));
    await emParalelo(lotes, 3, async (lote) => {
      const r = await buscarComPrazo('https://api.agregarr.org/api/ratings?' + lote.map((x) => 'id=' + x).join('&'), 20000, { headers: { 'user-agent': AGENTE } });
      if (!r.ok) throw new Error('IMDb ' + r.status);
      for (const x of await r.json()) for (const id of porImdb.get(x.imdbId) || []) { out[id].im = x.rating ?? null; out[id].iv = x.votes ?? null; }
    });
  } catch (e) { console.warn('IMDb:', e.message); }
  for (const id of novos) gravarCache(db, 'ext:' + id, out[id], DIAS(7));
  return out;
}
