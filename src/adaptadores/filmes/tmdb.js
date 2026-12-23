/**
 * TMDB: catálogo dos filmes. Tudo chamado pelo servidor: a chave vem do .env e nunca vai para a página.
 * As respostas ficam no cache do banco por no máximo 60 dias (os termos do TMDB permitem até 6 meses).
 */
import { chave } from '../../config.js';
import { lerCache, gravarCache, lerCacheVarios } from '../../banco.js';
import { sleep, nk, emParalelo, erroFatal, buscarComPrazo } from '../../util/comum.js';

const DIAS = (n) => n * 86400;
export const anoDe = (d) => +(String(d || '').slice(0, 4)) || null;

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
    emp: (d.production_companies || []).slice(0, 4).map((e) => [e.id, e.name]),
    kw: (d.keywords?.keywords || []).slice(0, 25).map((k) => [k.id, k.name]),
    coll: d.belongs_to_collection ? [d.belongs_to_collection.id, d.belongs_to_collection.name] : null,
    ctry: (d.production_countries || []).map((c) => c.iso_3166_1).slice(0, 3),
  };
}

/** Detalhes (ft) dos filmes, com cache de 60 dias no banco e em memória. */
export class Catalogo {
  constructor(db) { this.db = db; this.feat = new Map(); this.falhou = new Set(); }

  async detalhe(id) {
    if (this.feat.has(id)) return this.feat.get(id);
    if (this.falhou.has(id)) return null;
    let f = lerCache(this.db, 'tmdb:f2:' + id);
    if (!f) {
      try {
        const d = await tmdb(`/movie/${id}`, { append_to_response: 'credits,keywords,external_ids' });
        if (!d.id) { this.falhou.add(id); return null; }
        f = compactarDetalhe(d);
        gravarCache(this.db, 'tmdb:f2:' + id, f, DIAS(60));
      } catch (e) { if (e.fatal) throw e; this.falhou.add(id); return null; }
    }
    this.feat.set(id, f);
    return f;
  }

  async carregar(ids, aoProgredir) {
    const faltam = [...new Set(ids)].filter((id) => !this.feat.has(id) && !this.falhou.has(id));
    if (!faltam.length) return;
    const doCache = lerCacheVarios(this.db, faltam.map((id) => 'tmdb:f2:' + id));
    const buscar = [];
    for (const id of faltam) { const f = doCache.get('tmdb:f2:' + id); if (f) this.feat.set(id, f); else buscar.push(id); }
    if (buscar.length) await emParalelo(buscar, 20, (id) => this.detalhe(id), aoProgredir);
  }

  /** Lista guardada no cache (recomendados, filmografias, temas, coleções), 14 dias. */
  async lista(chaveCache, buscar) {
    let d = lerCache(this.db, 'tmdb:' + chaveCache);
    if (d) return d;
    d = await buscar();
    gravarCache(this.db, 'tmdb:' + chaveCache, d, DIAS(14));
    return d;
  }
}

/**
 * Identificação exata de um título do Letterboxd: o título (em inglês ou o original) tem de ser igual, sem contar
 * acentos e pontuação, e o ano pode variar em 1 (estreia em festival). Sem correspondência aproximada.
 * Se nada bater, vale um título alternativo registrado no TMDB, também igual ("Glass Onion"), só em filmes do mesmo
 * ano com 500 votos ou mais que não sejam documentários: séries costumam ter um "making of" com o nome delas.
 */
export async function procurarFilme(n, y) {
  const t = nk(n);
  const serve = (r) => [r.title, r.original_title].some((x) => nk(x) === t) && (!y || Math.abs((anoDe(r.release_date) || 0) - y) <= 1);
  let achados = [];
  for (const year of y ? [y, ''] : ['']) {
    const d = await tmdb('/search/movie', { query: n, year, include_adult: 'false', language: 'en-US' });
    const r = (d.results || []).find(serve);
    if (r) return r.id;
    achados = achados.concat(d.results || []);
  }
  for (const r of achados.filter((x) => y && anoDe(x.release_date) === y && x.vote_count >= 500 && !(x.genre_ids || []).includes(99)).slice(0, 5)) {
    const a = await tmdb(`/movie/${r.id}/alternative_titles`);
    if ((a.titles || []).some((x) => nk(x.title) === t)) return r.id;
  }
  return null;
}
