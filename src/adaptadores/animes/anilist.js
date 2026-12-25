/**
 * AniList (GraphQL público, sem chave) e Dublapédia (MediaWiki do Fandom), chamados pelo servidor.
 * O AniList limita as consultas por minuto: uma fila única no servidor espaça as chamadas (GAP) e respeita o 429.
 */
import { sleep, buscarComPrazo } from '../../util/comum.js';

const API = 'https://graphql.anilist.co';
export const GAP = 2200;
const AGENTE = 'Recomendadores/0.1 (uso pessoal)';

let proxima = 0, fila = Promise.resolve();
let avisar = null;
/** Quem estiver esperando recebe o aviso de pausa (ex.: o progresso da tarefa). */
export function aoPausar(fn) { avisar = fn; }

/* O limite do AniList conta cada apelido (a0:Page, a1:Page…) como uma requisição: a próxima consulta espera
   GAP × custo da anterior, e o restante informado pelo próprio AniList (X-RateLimit-Remaining) manda parar antes do 429. */
export const custo = (query) => (query.match(/\ba\d+:Page\(/g) || []).length || 1;

async function gqlCru(query, variables) {
  const c = custo(query);
  for (let a = 0; a < 4; a++) {
    const espera = proxima - Date.now();
    if (espera > 0) await sleep(espera);
    let res;
    try {
      res = await buscarComPrazo(API, 30000, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'user-agent': AGENTE }, body: JSON.stringify({ query, variables }) });
    } catch { throw new Error('Não foi possível falar com o AniList. Confira a internet do servidor e tente de novo.'); }
    proxima = Date.now() + GAP * c;
    const resta = parseInt(res.headers.get('X-RateLimit-Remaining') || '', 10);
    const zera = parseInt(res.headers.get('X-RateLimit-Reset') || '', 10);
    if (Number.isFinite(resta) && resta < 3) proxima = Math.max(proxima, Number.isFinite(zera) ? zera * 1000 + 500 : Date.now() + 60000);
    if (res.status === 429) {
      const s = parseInt(res.headers.get('Retry-After') || '60', 10);
      console.warn(`AniList: 429, pausa de ${s} s`);
      avisar?.(`O AniList pediu uma pausa. Continuando em ${s} s…`);
      proxima = Date.now() + s * 1000 + 500; continue;
    }
    const json = await res.json().catch(() => ({}));
    if (json.errors?.length) {
      const e = new Error(json.errors.map((x) => x.message).join('; '));
      e.status = json.errors[0].status || res.status;
      if (e.status === 404) e.naoAchou = true;
      throw e;
    }
    if (!res.ok) throw new Error(`O AniList respondeu com erro ${res.status}.`);
    return json.data;
  }
  throw new Error('O AniList continuou limitando as consultas. Tente de novo em alguns minutos.');
}
export function gql(q, v) { const p = fila.then(() => gqlCru(q, v)); fila = p.catch(() => {}); return p; }

/** Consulta em lotes de ids, diminuindo o lote quando o AniList reclama da complexidade. */
export async function emLotes(ids, tamanho, minimo, fn, aoProgredir) {
  let i = 0, b = tamanho;
  while (i < ids.length) {
    aoProgredir?.(i, ids.length);
    const lote = ids.slice(i, i + b);
    try { await fn(lote); i += lote.length; } catch (e) {
      if (b > minimo && /complex|too/i.test(e.message)) { b = Math.max(minimo, b >> 1); continue; }
      throw e;
    }
  }
}

export const T = 'title{romaji english native}';
export const USER_Q = `query($n:String){User(name:$n){id name siteUrl createdAt avatar{large} bannerImage
  statistics{anime{count minutesWatched episodesWatched genres(limit:6,sort:COUNT_DESC){genre count}}
  manga{count chaptersRead volumesRead genres(limit:6,sort:COUNT_DESC){genre count}}}}}`;
export const FAV_Q = `query($n:String,$p:Int){User(name:$n){favourites{
  anime(page:$p,perPage:50){pageInfo{hasNextPage} nodes{id type format siteUrl ${T} coverImage{medium}}}
  manga(page:$p,perPage:50){pageInfo{hasNextPage} nodes{id type format siteUrl ${T} coverImage{medium}}}
  staff(page:$p,perPage:50){pageInfo{hasNextPage} nodes{id name{full}}}
  studios(page:$p,perPage:50){pageInfo{hasNextPage} nodes{id name}}}}}`;
export const LIST_Q = `query($n:String,$t:MediaType){MediaListCollection(userName:$n,type:$t){lists{isCustomList entries{
  status progress score(format:POINT_10_DECIMAL) mediaId media{id type format status episodes chapters genres siteUrl startDate{year} averageScore countryOfOrigin
  ${T} coverImage{medium} nextAiringEpisode{episode airingAt}}}}}}`;
/** Obras de cada pessoa da staff, de um tipo (para saber se um favorito de staff vale para animes ou mangás). */
export const STAFF_OBRAS_Q = `query($ids:[Int],$p:Int,$t:MediaType){Page(page:1,perPage:$p){staff(id_in:$ids){id
  staffMedia(type:$t,sort:POPULARITY_DESC,perPage:50){nodes{id}}}}}`;
export const CAMPOS_OBRA = `id idMal type format status episodes chapters
  countryOfOrigin isAdult averageScore popularity genres siteUrl startDate{year month day} ${T}
  coverImage{large} tags{name rank isMediaSpoiler} studios(isMain:true){nodes{id name}} staff(perPage:4,sort:RELEVANCE){nodes{id name{full}}}`;
export const RECS_Q = `query($ids:[Int],$p:Int,$r:Int){Page(page:1,perPage:$p){media(id_in:$ids){id
  recommendations(sort:RATING_DESC,perPage:$r){nodes{rating mediaRecommendation{${CAMPOS_OBRA}}}}}}}`;
export const OBRAS_Q = `query($ids:[Int],$p:Int){Page(page:1,perPage:$p){media(id_in:$ids){${CAMPOS_OBRA}}}}`;
export const FRANQ_Q = `query($ids:[Int],$p:Int){Page(page:1,perPage:$p){media(id_in:$ids){id type format startDate{year month day}
  relations{edges{relationType(version:2) node{id type format startDate{year month day}}}}}}}`;
/** Uma página do catálogo dos animes mais vistos, com as franquias (visão por conteúdo). */
export const CATALOGO_Q = `query($p:Int){Page(page:$p,perPage:50){media(type:ANIME,sort:POPULARITY_DESC,isAdult:false,format_not:MUSIC){${CAMPOS_OBRA}
  relations{edges{relationType(version:2) node{id type format startDate{year month day}}}}}}}`;
export const REL_Q = `query($ids:[Int],$p:Int){Page(page:1,perPage:$p){media(id_in:$ids){id relations{edges{relationType(version:2)
  node{id type format status siteUrl episodes chapters ${T} coverImage{large} startDate{year month day}
  nextAiringEpisode{episode airingAt}}}}}}}`;
/* Dublagem em dois passos. Desde dez/2026 o AniList devolve os dubladores nulos quando a consulta parte da obra
   (Media.characters.edges.voiceActors), mas não quando parte do personagem: primeiro os personagens principais
   de cada obra, depois as obras de cada personagem com os dubladores no idioma. */
export const DUB_PERS_Q = `query($ids:[Int],$p:Int){Page(page:1,perPage:$p){media(id_in:$ids){id
  characters(sort:[ROLE,RELEVANCE,ID],perPage:6){nodes{id}}}}}`;
export const DUB_Q = `query($c:[Int],$l:StaffLanguage){Page(page:1,perPage:50){characters(id_in:$c){id
  media(perPage:50){edges{node{id} a:voiceActors(language:$l){id} b:voiceActorRoles{voiceActor{languageV2}}}}}}}`;

/* ---------- Dublapédia ---------- */
const WIKI = 'https://dublagem.fandom.com/api.php';
let ultimaWiki = 0;
export async function wiki(params) {
  const espera = ultimaWiki + 350 - Date.now();
  if (espera > 0) await sleep(espera);
  ultimaWiki = Date.now();
  const url = WIKI + '?' + new URLSearchParams({ ...params, format: 'json', formatversion: '2' });
  let res;
  try { res = await buscarComPrazo(url, 30000, { headers: { 'user-agent': AGENTE } }); } catch { throw new Error('Não foi possível falar com a Dublapédia. Confira a internet do servidor e tente de novo.'); }
  if (!res.ok) throw new Error(`A Dublapédia respondeu com erro ${res.status}.`);
  const j = await res.json();
  if (j.error) throw new Error('Dublapédia: ' + (j.error.info || j.error.code));
  return j;
}
