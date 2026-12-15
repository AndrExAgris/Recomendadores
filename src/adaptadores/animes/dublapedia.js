/**
 * Banco de dublagem em português a partir da Dublapédia (dublagem.fandom.com), montado no servidor:
 * 1. lê as categorias de animes e de filmes de anime (API do MediaWiki);
 * 2. lê o começo de cada página e tira o título original (japonês), o romaji e outros nomes;
 * 3. procura cada um no AniList e guarda o id que casar.
 * Fica no banco (chave "dublapedia") e pode ser exportado ou importado como JSON.
 */
import { gql, wiki, aoPausar } from './anilist.js';
import { lerCache, gravarCache } from '../../banco.js';

const WIKI_CATS = [['Categoria:Anime', 'serie'], ['Categoria:Filmes de anime', 'filme']];
const CJK = /[぀-ヿ㐀-鿿豈-﫿가-힯]/;
const CHAVE = 'dublapedia';

export function lerBanco(db) { return lerCache(db, CHAVE) || null; }
export function validarBanco(raw) { return !!raw && raw.versao === 1 && Array.isArray(raw.entradas); }
export function gravarBanco(db, banco) { gravarCache(db, CHAVE, banco, 3650 * 86400); }

async function membros(cat) {
  const out = []; let cont = {};
  do {
    const j = await wiki({ action: 'query', list: 'categorymembers', cmtitle: cat, cmnamespace: '0', cmtype: 'page', cmlimit: '500', ...cont });
    out.push(...(j.query?.categorymembers || []));
    cont = j.continue || null;
  } while (cont);
  return out;
}
async function introducoes(ids, aoPasso) {
  const out = new Map();
  for (let i = 0; i < ids.length; i += 50) {
    const lote = ids.slice(i, i + 50);
    const base = { action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', pageids: lote.join('|') };
    let j;
    try { j = await wiki({ ...base, rvsection: '0' }); } catch (e) { if (/section/i.test(e.message)) j = await wiki(base); else throw e; }
    for (const p of j.query?.pages || []) { const rev = p.revisions?.[0]; out.set(p.pageid, (rev?.slots?.main?.content || rev?.content || '').slice(0, 8000)); }
    aoPasso(Math.min(i + 50, ids.length));
  }
  return out;
}
const limpar = (v) => String(v || '').replace(/<ref[^>]*\/>|<ref[\s\S]*?<\/ref>/gi, '').replace(/\{\{[^{}]*\}\}/g, '').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/<[^>]+>/g, '').replace(/'{2,}/g, '').replace(/\s+/g, ' ').trim();
function parteCjk(v) {
  const c = [...String(v || '')]; let a = -1, b = -1;
  c.forEach((x, i) => { if (CJK.test(x)) { if (a < 0) a = i; b = i; } });
  return a < 0 ? null : c.slice(a, b + 1).join('').trim();
}
export function lerIntroducao(titulo, wt) {
  const nomes = new Set([titulo.replace(/\s*\((anime|série|serie|filme|tv|\d{4})\)\s*$/i, '').trim()]);
  let n = null, r = null;
  for (const m of wt.matchAll(/\{\{\s*nihongo\s*\|([^|}]*)\|([^|}]*)(?:\|([^|}]*))?/gi)) {
    if (m[1].trim()) nomes.add(limpar(m[1]));
    n ||= parteCjk(m[2]);
    if (m[3] && m[3].trim()) r ||= limpar(m[3]);
  }
  for (const m of wt.matchAll(/^\s*\|\s*([^=\n|]{2,40}?)\s*=\s*(.+)$/gm)) {
    const k = m[1].toLowerCase(), v = limpar(m[2]);
    if (!v || v.length > 120) continue;
    if (/original|japon|nativo|romaji|ingl|english|t[ií]tulo|nome/.test(k)) {
      if (CJK.test(v)) n ||= parteCjk(v);
      else if (/romaji/.test(k)) r ||= v;
      else nomes.add(v);
    }
  }
  for (const m of wt.matchAll(/\(([^()]{1,160})\)/g)) {
    const dentro = limpar(m[1]);
    if (!CJK.test(dentro)) continue;
    n ||= parteCjk(dentro);
    const lat = dentro.replace(/[^\x00-ɏ]+/g, ' ').split(/[,;]|\blit\.|\bliteralmente\b/i)[0].replace(/\s+/g, ' ').trim();
    if (lat.length > 2 && !/^(em )?japon/i.test(lat)) r ||= lat;
  }
  for (const m of wt.slice(0, 3000).matchAll(/'''([^']{2,120})'''/g)) nomes.add(limpar(m[1]));
  nomes.delete('');
  return { n, r, k: [...nomes].slice(0, 5) };
}
const norm = (s) => String(s || '').normalize('NFKC').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
export function dice(x, y) {
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const A = new Map();
  for (let i = 0; i < x.length - 1; i++) { const g = x.slice(i, i + 2); A.set(g, (A.get(g) || 0) + 1); }
  let inter = 0;
  for (let i = 0; i < y.length - 1; i++) { const g = y.slice(i, i + 2), c = A.get(g); if (c) { inter++; A.set(g, c - 1); } }
  return 2 * inter / (x.length + y.length - 2);
}
export function melhorCasamento(e, resultados) {
  const chaves = [e.n, e.r, ...(e.k || [])].filter(Boolean).map(norm).filter((k) => k.length >= 2);
  let melhor = null, ms = 0;
  resultados.forEach((m, idx) => {
    const mk = [m.title?.romaji, m.title?.english, m.title?.native, ...(m.synonyms || [])].filter(Boolean).map(norm);
    let sc = 0;
    for (const a of chaves) for (const b of mk) sc = Math.max(sc, dice(a, b));
    if (e.f === 'filme' && m.format === 'MOVIE') sc += 0.03;
    if (e.f === 'serie' && ['TV', 'TV_SHORT', 'ONA', 'OVA'].includes(m.format)) sc += 0.03;
    sc -= idx * 0.005;
    if (sc > ms) { ms = sc; melhor = m; }
  });
  return ms >= 0.85 ? melhor : null;
}
function consultaBusca(n) {
  const vars = Array.from({ length: n }, (_, i) => `$q${i}:String`).join(',');
  const corpo = Array.from({ length: n }, (_, i) => `a${i}:Page(perPage:4){media(search:$q${i},type:ANIME,sort:SEARCH_MATCH){...M}}`).join(' ');
  return `query(${vars}){${corpo}} fragment M on Media{id format title{romaji english native} synonyms}`;
}
const termos = (e) => [...new Set([e.n, e.r, ...(e.k || [])].filter((x) => x && x.length >= 2))];

export async function atualizarBanco(db, progresso) {
  aoPausar((m) => progresso(m));
  progresso('Baixando a lista de animes dublados da Dublapédia…', 0);
  const paginas = new Map();
  for (const [cat, f] of WIKI_CATS) for (const m of await membros(cat)) if (!paginas.has(m.pageid)) paginas.set(m.pageid, { p: m.pageid, t: m.title, f });
  const lista = [...paginas.values()];
  if (!lista.length) throw new Error('A Dublapédia não devolveu nenhuma página nas categorias de anime.');
  const intros = await introducoes(lista.map((e) => e.p), (n) => progresso(`Lendo as páginas da Dublapédia (${n} de ${lista.length})…`, 0.35 * n / lista.length));
  for (const e of lista) Object.assign(e, lerIntroducao(e.t, intros.get(e.p) || ''));
  let tentados = 0;
  const total = lista.length;
  for (let passada = 0; passada < 3; passada++) {
    const fazer = lista.filter((e) => !e.a && termos(e)[passada]);
    let i = 0, b = 15;
    while (i < fazer.length) {
      const lote = fazer.slice(i, i + b);
      const vars = Object.fromEntries(lote.map((e, k) => ['q' + k, termos(e)[passada]]));
      let d;
      try { d = await gql(consultaBusca(lote.length), vars); } catch (err) { if (b > 3 && /complex|too/i.test(err.message)) { b = Math.max(3, b >> 1); continue; } throw err; }
      lote.forEach((e, k) => { const m = melhorCasamento(e, d['a' + k]?.media || []); if (m) e.a = m.id; });
      i += lote.length; tentados += lote.length;
      const achados = lista.filter((e) => e.a).length;
      progresso(`Procurando no AniList: ${achados} de ${total} encontrados (passada ${passada + 1} de 3)…`, 0.35 + 0.65 * Math.min(1, tentados / (total * 1.4)));
    }
  }
  const banco = { versao: 1, fonte: 'dublagem.fandom.com', atualizado: Date.now(), entradas: lista.map((e) => ({ p: e.p, t: e.t, f: e.f, n: e.n || null, r: e.r || null, a: e.a || null })) };
  gravarBanco(db, banco);
  return banco;
}
