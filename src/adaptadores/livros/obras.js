/**
 * Base de obras dos livros: Open Library (catálogo) + Wikidata (títulos em vários idiomas, gêneros e séries).
 * Nenhuma das duas pede chave. Porte do obras.py do recomendador de livros antigo (repositório Projetos).
 *
 * Cada livro do Skoob vira uma OBRA da Open Library (/works/OL...W). Edições e traduções da mesma obra têm a
 * mesma chave, então comparar por ela evita recomendar o que você já leu com outro título ou em outro idioma.
 *
 * Mudanças de 15/12/2026 (decisões depois da análise): "quero ler" pesa 0,3; "lendo" sem nota é neutro; os
 * pesos de cada componente são fixos (a página não os ajusta mais) e a popularidade usa o controle comum.
 */
import { lerCache, gravarCache } from '../../banco.js';
import { sleep, buscarComPrazo } from '../../util/comum.js';
import { chave } from '../../config.js';

const OL = 'https://openlibrary.org';
const WD_API = 'https://www.wikidata.org/w/api.php';
const WD_SPARQL = 'https://query.wikidata.org/sparql';
const CAMPOS_OL = 'key,title,subtitle,author_name,author_key,first_publish_year,number_of_pages_median,subject,subject_place,subject_time,'
  + 'ratings_average,ratings_count,readinglog_count,edition_count,cover_i,editions,editions.title,editions.language';
const SEMPRE = 3650;  // dias

export class ErroFonte extends Error {}

/* ------------------------------------------------------------------ texto */

export const semAcento = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '');
export const norm = (s) => semAcento(s).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

const ARTIGOS = /^(o|a|os|as|um|uma|the|an|el|la|los|las|le|les|il|lo)\s+/;
const RUIDO = /\s*[-([]\s*(volume unico|vol unico|edicao (especial|definitiva|de bolso|comemorativa|de luxo|ilustrada|economica)|edicao|capa dura|box|pocket|bolso|ebook|e book|livro unico)\b.*$/;

export function limparTitulo(s) {
  const t = semAcento(s).toLowerCase().replace(/\s+-\s+/g, ' (').replace(/[.,]/g, '');
  return norm(t.replace(RUIDO, '')).replace(ARTIGOS, '').trim();
}

const EDICAO_ESPECIAL = /\b(\d+(st|nd|rd|th)?\s+anniversary|anniversary|illustrated|deluxe|collector s|collectors|special edition|definitive edition|box(ed)? set|boxset|box|omnibus|complete (series|collection|saga|trilogy)|collection|trilogy|series set|edicao (especial|definitiva|comemorativa|de luxo|ilustrada|de colecionador)|ilustrad[ao]|colecao|trilogia completa|saga completa)\b/g;

export function semEdicao(s) {
  return norm(s).replace(EDICAO_ESPECIAL, ' ').replace(/\s+/g, ' ').trim().replace(ARTIGOS, '');
}
export const ehEdicaoOuColetanea = (s) => new RegExp(EDICAO_ESPECIAL.source).test(norm(s));

/** Título sem subtítulo, sem artigo inicial, sem acento. */
export function tituloBase(s) {
  return norm(String(s || '').split(/\s*[:([]\s*|\s+-\s+/)[0]).replace(ARTIGOS, '');
}
const temSubtitulo = (s) => /:|\s-\s|\(/.test(semAcento(s).toLowerCase().replace(RUIDO, ''));

/** Razão de semelhança de Ratcliff/Obershelp (a do difflib.SequenceMatcher do Python, sem o autojunk). */
export function razao(a, b) {
  if (!a.length && !b.length) return 1;
  const casados = (a0, a1, b0, b1) => {
    let melhor = 0, ia = a0, ib = b0;
    let ant = new Map();
    for (let i = a0; i < a1; i++) {
      const atual = new Map();
      for (let j = b0; j < b1; j++) {
        if (a[i] !== b[j]) continue;
        const k = (ant.get(j - 1) || 0) + 1;
        atual.set(j, k);
        if (k > melhor) { melhor = k; ia = i - k + 1; ib = j - k + 1; }
      }
      ant = atual;
    }
    if (!melhor) return 0;
    return melhor + casados(a0, ia, b0, ib) + casados(ia + melhor, a1, ib + melhor, b1);
  };
  return (2 * casados(0, a.length, 0, b.length)) / (a.length + b.length);
}

/** Compara títulos inteiros; o título sem subtítulo só vale se um dos lados não tiver subtítulo. */
export function parecido(a, b) {
  const fa = limparTitulo(a), fb = limparTitulo(b);
  if (!fa || !fb) return 0;
  if (fa === fb) return 1;
  let nota = razao(fa, fb);
  if (!(temSubtitulo(a) && temSubtitulo(b))) { const ba = tituloBase(a), bb = tituloBase(b); if (ba && ba === bb) nota = Math.max(nota, 0.95); }
  return nota;
}

/** Algum sobrenome parecido (aceita Dostoiévski e Dostoyevsky). */
export function autoresBatem(a, b) {
  const partes = (l) => new Set((l || []).flatMap((n) => norm(n).split(' ')).filter((p) => p.length > 3));
  const pa = partes(a), pb = partes(b);
  if (!pa.size || !pb.size) return false;
  for (const x of pa) if (pb.has(x)) return true;
  for (const x of pa) for (const y of pb) if (razao(x, y) >= 0.75) return true;
  return false;
}

const GENERICOS = new Set(['fiction', 'general', 'fiction general', 'literature', 'literary', 'novel', 'novels', 'ficcao', 'literatura', 'romance', 'romances',
  'accessible book', 'protected daisy', 'in library', 'lending library', 'large type books', 'open library staff picks', 'juvenile fiction',
  'young adult fiction', 'fiction in english', 'english fiction', 'american fiction', 'books and reading', 'long now manual for civilization',
  'ficcao brasileira', 'literatura brasileira', 'brazilian fiction', 'translations into portuguese', 'nonfiction', 'ficcao juvenil',
  'english literature', 'american literature', 'classic literature', 'spanish language materials', 'translations into spanish',
  'translations into english', 'readers', 'reading materials', 'textbooks', 'study and teaching', 'criticism and interpretation',
  'history and criticism', 'new york times bestseller', 'new york times reviewed', 'award winning', 'large print', 'audiobook',
  'audio books', 'ebook', 'electronic books']);

export function limparAssuntos(lista, limite = 25) {
  const vistos = new Set(), saida = [];
  for (const bruto of lista || []) {
    if (typeof bruto !== 'string' || bruto.slice(0, 14).includes(':')) continue;
    const b = bruto.toLowerCase();
    if (b.includes('award') || b.includes('reading level') || b.includes('bestseller')) continue;
    for (const parte of bruto.split(/\s*--\s*|\s*\/\s*|\s*,\s*/)) {
      const n = norm(parte).replace(/^fiction /, '');
      if (!n || n.length > 40 || n.length < 3 || GENERICOS.has(n) || /^\d+$/.test(n) || vistos.has(n)) continue;
      vistos.add(n); saida.push(n);
    }
  }
  return saida.slice(0, limite);
}

export function docOl(d) {
  const eds = d.editions?.docs || [];
  return {
    key: d.key || '', titulo: d.title || '', subtitulo: d.subtitle || '',
    autores: d.author_name || [], autor_chaves: d.author_key || [],
    ano: d.first_publish_year ?? null, paginas: d.number_of_pages_median ?? null,
    assuntos: limparAssuntos(d.subject || []),
    ambientacao: limparAssuntos([...(d.subject_place || []), ...(d.subject_time || [])], 12),
    nota: d.ratings_average ?? null, avaliacoes: d.ratings_count || 0, leitores: d.readinglog_count || 0,
    edicoes: d.edition_count || 0, capa_id: d.cover_i ?? null,
    titulos_edicoes: eds.map((e) => e.title).filter(Boolean),
  };
}

export const capa = (d) => (d?.capa_id ? `https://covers.openlibrary.org/b/id/${d.capa_id}-M.jpg` : '');
export const link = (k, qid = '') => (k ? `${OL}${k}` : qid ? `https://www.wikidata.org/wiki/${qid}` : '');

/* ------------------------------------------------------------------ fontes: HTTP com ritmo por site e cache */

export class Fontes {
  constructor(db) {
    this.db = db;
    const contato = chave('openLibraryContato').trim();
    this.ua = `Recomendadores/0.1 (${contato || 'uso pessoal'})`;
    // Open Library: 1 pedido/s sem contato, até 3/s com contato no User-Agent.
    this.intervalo = { ol: contato ? 350 : 1000, wd: 250, wdq: 1000, skoob: 250 };
    this.proximo = {};
  }
  ler(k, dias) { return lerCache(this.db, 'livros:' + k); }
  gravar(k, v, dias = SEMPRE) { gravarCache(this.db, 'livros:' + k, v, dias * 86400); }
  limpar() { this.db.prepare("DELETE FROM cache WHERE chave LIKE 'livros:%' AND chave NOT LIKE 'livros:estante%' AND chave NOT LIKE 'livros:correcoes%'").run(); }

  async esperar(site) {
    const agora = Date.now(), vez = Math.max(agora, this.proximo[site] || 0);
    this.proximo[site] = vez + this.intervalo[site];
    if (vez > agora) await sleep(vez - agora);
  }
  adiar(site, ms) { this.proximo[site] = Math.max(this.proximo[site] || 0, Date.now() + ms); }

  async json(site, url, dados) {
    let motivo = '';
    for (let tentativa = 0; tentativa < 4; tentativa++) {
      await this.esperar(site);
      const cab = { 'User-Agent': this.ua, Accept: site === 'wdq' ? 'application/sparql-results+json' : 'application/json' };
      let corpo;
      if (dados) { corpo = new URLSearchParams(dados).toString(); cab['Content-Type'] = 'application/x-www-form-urlencoded'; }
      let r;
      try { r = await buscarComPrazo(url, 45000, { method: corpo ? 'POST' : 'GET', headers: cab, body: corpo }); } catch (e) {
        motivo = `não respondeu (${e.name === 'AbortError' ? 'demorou demais' : e.message})`; this.adiar(site, 3000); continue;
      }
      if (r.status === 404) return null;
      if (!r.ok) {
        motivo = `respondeu ${r.status}`;
        if ([429, 500, 502, 503, 504].includes(r.status)) {
          const espera = Math.min(30, parseInt(r.headers.get('retry-after') || '0', 10) || 0);
          this.adiar(site, (espera || 3 * (tentativa + 1)) * 1000);
          continue;
        }
        return null;
      }
      try { return JSON.parse(await r.text()); } catch { motivo = 'devolveu algo que não é JSON (consulta pesada demais?)'; this.adiar(site, 3000); }
    }
    const nome = { ol: 'A Open Library', wd: 'O Wikidata', wdq: 'O Wikidata' }[site] || site;
    throw new ErroFonte(`${nome} ${motivo} em quatro tentativas.`);
  }

  /** fn(item) com n ao mesmo tempo, resultados na ordem. */
  async emParalelo(fn, itens, avisar, etapa = '', n = 4) {
    const saida = new Array(itens.length);
    let i = 0, feitos = 0;
    const trabalhador = async () => {
      while (i < itens.length) {
        const k = i++;
        saida[k] = await fn(itens[k]);
        feitos++;
        avisar?.(etapa, feitos, itens.length);
      }
    };
    await Promise.all(Array.from({ length: Math.min(n, itens.length) }, trabalhador));
    return saida;
  }

  /* ---------------- Open Library ---------------- */
  async olBusca(params, validade = 30) {
    const p = { ...params, fields: CAMPOS_OL };
    const k = 'olb:' + JSON.stringify(Object.keys(p).sort().map((x) => [x, p[x]]));
    const g = this.ler(k);
    if (g !== undefined) return g;
    const dados = (await this.json('ol', `${OL}/search.json?${new URLSearchParams(p)}`)) || {};
    const docs = (dados.docs || []).map(docOl);
    this.gravar(k, docs, validade || SEMPRE);
    return docs;
  }

  /** ISBN → obra, 50 ISBNs por pedido (Books API, bibkeys). */
  async olIsbns(isbns) {
    const saida = {}, faltam = [];
    for (const i of new Set(isbns)) {
      const g = this.ler('olisbn:' + i);
      if (g === undefined) faltam.push(i); else if (g) saida[i] = g;
    }
    for (let n = 0; n < faltam.length; n += 50) {
      const lote = faltam.slice(n, n + 50);
      const p = new URLSearchParams({ bibkeys: lote.map((i) => 'ISBN:' + i).join(','), jscmd: 'details', format: 'json' });
      const dados = (await this.json('ol', `${OL}/api/books?${p}`)) || {};
      for (const i of lote) {
        const obra = dados['ISBN:' + i]?.details?.works?.[0]?.key || '';
        this.gravar('olisbn:' + i, obra);
        if (obra) saida[i] = obra;
      }
    }
    return saida;
  }

  /** Documento de busca de cada obra, em lotes de 40 chaves. */
  async olDocs(chaves) {
    const saida = {}, faltam = [];
    for (const k of chaves) { const g = this.ler('oldoc:' + k); if (g) saida[k] = g; else faltam.push(k); }
    for (let i = 0; i < faltam.length; i += 40) {
      const lote = faltam.slice(i, i + 40);
      for (const d of await this.olBusca({ q: `key:(${lote.join(' OR ')})`, limit: lote.length }, null)) {
        saida[d.key] = d; this.gravar('oldoc:' + d.key, d, 60);
      }
    }
    for (const k of faltam) if (!saida[k]) { const d = await this.olObra(k); if (d) { saida[k] = d; this.gravar('oldoc:' + k, d, 60); } }
    return saida;
  }

  async olObra(k) {
    const w = await this.json('ol', `${OL}${k}.json`);
    if (!w) return null;
    const autores = [];
    for (const a of w.authors || []) {
      const ak = a.author?.key || '';
      if (!ak) continue;
      let nome = this.ler('olautor:' + ak);
      if (nome === undefined) { nome = (await this.json('ol', `${OL}${ak}.json`))?.name || ''; this.gravar('olautor:' + ak, nome); }
      autores.push([ak.split('/').pop(), nome]);
    }
    const ano = String(w.first_publish_date || '').match(/\d{4}/);
    return docOl({ key: k, title: w.title, subtitle: w.subtitle, author_key: autores.map((a) => a[0]), author_name: autores.map((a) => a[1]),
      first_publish_year: ano ? +ano[0] : null, subject: w.subjects, subject_place: w.subject_places, subject_time: w.subject_times, cover_i: (w.covers || [null])[0] });
  }

  /* ---------------- Wikidata ---------------- */
  async wdBuscaTitulo(titulo, idioma = 'pt') {
    const k = `wds:${idioma}:${titulo}`, g = this.ler(k);
    if (g !== undefined) return g;
    const p = new URLSearchParams({ action: 'wbsearchentities', search: titulo, language: idioma, uselang: idioma, type: 'item', limit: 10, format: 'json' });
    const ids = ((await this.json('wd', `${WD_API}?${p}`))?.search || []).map((r) => r.id);
    this.gravar(k, ids, 60);
    return ids;
  }

  async wdSparql(consulta) {
    return (await this.json('wdq', WD_SPARQL, { query: consulta, format: 'json' }))?.results?.bindings || [];
  }

  /** Rótulos pt/en, gêneros, séries e sequência, por id da Open Library ou QID. */
  async wdObras({ olIds = [], qids = [] }) {
    const saida = {}, faltam = [];
    for (const [tipo, x] of [...olIds.map((x) => ['ol', x]), ...qids.map((x) => ['q', x])]) {
      const g = this.ler(`wd:${tipo}:${x}`);
      if (g !== undefined) { if (g && Object.keys(g).length) saida[x] = g; } else faltam.push([tipo, x]);
    }
    for (let i = 0; i < faltam.length; i += 25) {
      const lote = faltam.slice(i, i + 25), achados = await this.wdLote(lote);
      for (const [tipo, x] of lote) { this.gravar(`wd:${tipo}:${x}`, achados[x] || {}, 60); if (achados[x]) saida[x] = achados[x]; }
    }
    return saida;
  }

  async wdLote(lote) {
    const ols = lote.filter(([t]) => t === 'ol').map(([, x]) => `"${x}"`).join(' ');
    const qs = lote.filter(([t]) => t === 'q').map(([, x]) => `wd:${x}`).join(' ');
    const blocos = [];
    if (ols) blocos.push(`{ VALUES ?ol { ${ols} } ?item wdt:P648 ?ol . BIND(?ol AS ?pedido) }`);
    if (qs) blocos.push(`{ VALUES ?item { ${qs} } BIND(STRAFTER(STR(?item), 'entity/') AS ?pedido) OPTIONAL { ?item wdt:P648 ?ol } }`);
    const consulta = `
SELECT ?pedido ?item ?ol ?obra ?obraOl ?pt ?en ?genero ?generoPt ?generoEn ?serie ?seriePt ?serieEn ?ordem
       ?seguinte ?seguinteOl ?seguintePt ?seguinteEn ?autorNome WHERE {
  ${blocos.join(' UNION ')}
  OPTIONAL { ?item wdt:P629 ?obra . OPTIONAL { ?obra wdt:P648 ?obraOl } }
  OPTIONAL { ?item rdfs:label ?pt FILTER(LANG(?pt) IN ("pt-br", "pt")) }
  OPTIONAL { ?item rdfs:label ?en FILTER(LANG(?en) = "en") }
  OPTIONAL { ?item wdt:P50 ?autor . ?autor rdfs:label ?autorNome FILTER(LANG(?autorNome) IN ("en", "pt")) }
  OPTIONAL { ?item wdt:P136 ?genero .
             OPTIONAL { ?genero rdfs:label ?generoPt FILTER(LANG(?generoPt) = "pt") }
             OPTIONAL { ?genero rdfs:label ?generoEn FILTER(LANG(?generoEn) = "en") } }
  OPTIONAL { ?item p:P179 ?st . ?st ps:P179 ?serie . OPTIONAL { ?st pq:P1545 ?ordem }
             OPTIONAL { ?serie rdfs:label ?seriePt FILTER(LANG(?seriePt) = "pt") }
             OPTIONAL { ?serie rdfs:label ?serieEn FILTER(LANG(?serieEn) = "en") } }
  OPTIONAL { ?item wdt:P156 ?seguinte . OPTIONAL { ?seguinte wdt:P648 ?seguinteOl }
             OPTIONAL { ?seguinte rdfs:label ?seguintePt FILTER(LANG(?seguintePt) = "pt") }
             OPTIONAL { ?seguinte rdfs:label ?seguinteEn FILTER(LANG(?seguinteEn) = "en") } }
} LIMIT 5000`;
    const achados = {};
    const ult = (s) => String(s || '').split('/').pop();
    for (const b of await this.wdSparql(consulta)) {
      const v = Object.fromEntries(Object.entries(b).map(([k, x]) => [k, x.value]));
      if (!v.pedido) continue;
      const a = achados[v.pedido] ||= { qid: '', ol: '', obra_ol: '', pt: '', en: '', generos: {}, generos_en: {}, series: {}, seguintes: {}, autores: [] };
      a.qid ||= ult(v.item); a.ol ||= v.ol || ''; a.obra_ol ||= v.obraOl || ''; a.pt ||= v.pt || ''; a.en ||= v.en || '';
      if (v.autorNome && !a.autores.includes(v.autorNome)) a.autores.push(v.autorNome);
      if (v.genero) { const g = ult(v.genero); a.generos[g] = v.generoPt || v.generoEn || a.generos[g] || g; if (v.generoEn) a.generos_en[g] = v.generoEn; }
      if (v.serie) { const s = ult(v.serie); a.series[s] = { nome: v.seriePt || v.serieEn || s, ordem: v.ordem || a.series[s]?.ordem || null }; }
      if (v.seguinte) { const s = ult(v.seguinte); a.seguintes[s] = { qid: s, ol: v.seguinteOl || '', titulo: v.seguintePt || v.seguinteEn || '' }; }
    }
    for (const a of Object.values(achados)) a.autores.sort();
    return achados;
  }
}

/* ------------------------------------------------------------------ casamento: livro do Skoob → obra */

function melhorDoc(docs, titulos, autores, minimo = 0.88) {
  let melhor = null, notaMelhor = 0;
  for (const d of docs) {
    if (autores?.length && d.autores.length && !autoresBatem(autores, d.autores)) continue;
    const opcoes = [d.titulo, ...(d.titulos_edicoes || [])].filter(Boolean);
    let nota = 0;
    for (const t of titulos) if (t) for (const o of opcoes) nota = Math.max(nota, parecido(t, o));
    nota += Math.min(d.edicoes || 0, 500) / 100000;  // entre empatados, a obra com mais edições
    if (nota > notaMelhor) { melhor = d; notaMelhor = nota; }
  }
  return notaMelhor >= minimo ? melhor : null;
}

/** Primeiro o título sem ruído de edição; depois só a parte antes do subtítulo. */
export function titulosBusca(t) {
  const semRuido = String(t || '').split(/\s+-\s+(?=volume|vol\.|edi|capa|box)|\s*\((?=volume|vol\.|edi|capa|box)/i)[0].trim();
  const base = String(t || '').split(/\s*[:([]\s*|\s+-\s+/)[0].trim();
  return [...new Set([semRuido, base].filter(Boolean))];
}

export async function casarTitulo(fontes, g) {
  const { autores, titulos } = g, autor = autores[0] || '';
  for (const t of titulos) {
    const nome = t === g.titulo_original ? 'título original' : 'título';
    for (const busca of titulosBusca(t)) {
      if (autor) { const d = melhorDoc(await fontes.olBusca({ title: busca, author: autor, limit: 10 }), titulos, autores); if (d) return [d, nome]; }
      const d = melhorDoc(await fontes.olBusca({ title: busca, limit: 20 }), titulos, autores);
      if (d) return [d, nome];
    }
  }
  return [null, ''];
}

/** Último recurso, para vários grupos de uma vez: busca os títulos no Wikidata. Devolve {id: [chave, qid]}. */
export async function casarWikidata(fontes, grupos, avisar) {
  const buscas = [];
  for (const g of grupos) {
    const ts = [...new Set(g.titulos.flatMap(titulosBusca))].slice(0, 2);
    for (const t of ts) for (const lingua of ['pt', 'en']) buscas.push([g.id, t, lingua]);
  }
  const achados = await fontes.emParalelo((b) => fontes.wdBuscaTitulo(b[1], b[2]), buscas, avisar, 'Procurando no Wikidata os que faltam', 3);
  const porGrupo = {};
  buscas.forEach(([gid], i) => { const l = porGrupo[gid] ||= []; for (const q of achados[i] || []) if (!l.includes(q)) l.push(q); });
  const todos = [...new Set(Object.values(porGrupo).flat())].sort();
  const info = todos.length ? await fontes.wdObras({ qids: todos }) : {};
  const saida = {};
  for (const g of grupos) {
    for (const q of porGrupo[g.id] || []) {
      const i = info[q];
      if (!i || (g.autores.length && i.autores.length && !autoresBatem(g.autores, i.autores))) continue;
      let m = 0;
      for (const x of g.titulos) for (const y of [i.pt, i.en]) if (y) m = Math.max(m, parecido(x, y));
      if (m < 0.85) continue;
      let ol = i.obra_ol || i.ol;
      if (ol.endsWith('M')) ol = ((await fontes.json('ol', `${OL}/books/${ol}.json`))?.works?.[0]?.key || '').split('/').pop();
      let k = ol.endsWith('W') ? `/works/${ol}` : '';
      if (!k && i.en) {
        const autor = g.autores[0] || '';
        const d = melhorDoc(await fontes.olBusca({ title: i.en, limit: 10, ...(autor ? { author: autor } : {}) }), [i.en, ...g.titulos], g.autores);
        k = d ? d.key : '';
      }
      saida[g.id] = [k, q];
      break;
    }
  }
  return saida;
}

/** Resultados da Open Library para a pessoa escolher a obra certa de um livro não achado. */
export async function opcoesBusca(fontes, livro, limite = 8) {
  const titulos = [livro.titulo_original, livro.titulo].filter(Boolean);
  const autor = livro.autores?.[0] || '';
  const vistos = new Set(), saida = [];
  for (const t of titulos) for (const busca of titulosBusca(t)) {
    for (const params of [...(autor ? [{ title: busca, author: autor, limit: 10 }] : []), { q: busca, limit: 10 }]) {
      for (const d of await fontes.olBusca(params)) {
        if (vistos.has(d.key)) continue;
        vistos.add(d.key);
        let nota = Math.max(0, ...titulos.map((x) => parecido(x, d.titulo)));
        if (autor && d.autores.length && autoresBatem(livro.autores || [], d.autores)) nota += 0.3;
        saida.push([nota, d]);
      }
    }
  }
  saida.sort((a, b) => b[0] - a[0] || (b[1].edicoes || 0) - (a[1].edicoes || 0));
  return saida.slice(0, limite).map(([, d]) => ({ chave: d.key, titulo: d.titulo, autores: d.autores.slice(0, 3), ano: d.ano, edicoes: d.edicoes || 0, capa: capa(d), link: link(d.key) }));
}

/** Aceita link ou id da Open Library (obra ou edição) ou do Wikidata. */
export function lerCorrecao(texto) {
  texto = String(texto || '').trim();
  let m = texto.match(/(OL\d+[WM])/);
  if (m) return ['ol', m[1]];
  m = texto.match(/\b(Q\d+)\b/);
  return m ? ['q', m[1]] : null;
}

export async function aplicarCorrecao(fontes, texto) {
  const c = lerCorrecao(texto);
  if (!c) return null;
  const [tipo, x] = c;
  if (tipo === 'ol' && x.endsWith('W')) return [`/works/${x}`, ''];
  if (tipo === 'ol') { const k = (await fontes.json('ol', `${OL}/books/${x}.json`))?.works?.[0]?.key; return k ? [k, ''] : null; }
  const i = (await fontes.wdObras({ qids: [x] }))[x] || {};
  const ol = i.obra_ol || i.ol || '';
  return [ol.endsWith('W') ? `/works/${ol}` : '', x];
}

/* ------------------------------------------------------------------ perfil */

export const LIDOS = ['lido', 'relendo'];

/** Quanto cada livro da estante pesa no gosto (−1 a 1). */
export function peso(l) {
  const s = l.status, nota = l.nota;
  const pelaNota = nota ? Math.min(1, (nota - 2.8) / 2.2 + (s === 'relendo' ? 0.2 : 0)) : null;
  if (s === 'abandonado') return pelaNota === null ? -0.6 : Math.min(-0.6, pelaNota);   // abandonado pesa contra
  if (s === 'quero_ler') return 0.3;                                                    // decisão de 15/12/2026 (era 0,1)
  if (s === 'lendo') return pelaNota ?? 0;                                              // em andamento: só a nota
  if (pelaNota !== null) return pelaNota;
  return { lido: 0.3, relendo: 0.8 }[s] ?? 0.2;
}

const faixaPaginas = (p) => (!p ? null : p < 200 ? 'curtos' : p < 400 ? 'medios' : p < 650 ? 'longos' : 'muito_longos');
const NOME_FAIXA = { curtos: 'livros curtos', medios: 'livros de tamanho médio', longos: 'livros longos', muito_longos: 'livros muito longos' };

export function tracos(o) {
  return {
    autor: new Set(o.autor_chaves || []),
    genero: new Set(Object.keys(o.generos || {})),
    assuntos: new Set(o.assuntos || []),
    ambientacao: new Set(o.ambientacao || []),
    epoca: new Set(o.ano ? [String(Math.floor(o.ano / 10) * 10)] : []),
    tamanho: new Set([faixaPaginas(o.paginas)].filter(Boolean)),
  };
}

/** Para cada componente: {traço: afinidade}, com encolhimento para poucos livros. */
export function afinidades(livros) {
  const soma = {}, n = {};
  for (const l of livros) {
    if (!l.obra) continue;
    const w = peso(l);
    for (const [comp, valores] of Object.entries(tracos(l.obra))) {
      soma[comp] ||= {}; n[comp] ||= {};
      for (const v of valores) { soma[comp][v] = (soma[comp][v] || 0) + w; n[comp][v] = (n[comp][v] || 0) + 1; }
    }
  }
  const k = { autor: 2, genero: 2, assuntos: 2, ambientacao: 2, epoca: 3, tamanho: 3 };
  const af = {};
  for (const c of Object.keys(soma)) { af[c] = {}; for (const v of Object.keys(soma[c])) af[c][v] = soma[c][v] / (n[c][v] + k[c]); }
  return { af, n: new Proxy(n, { get: (t, c) => t[c] || {} }) };
}

export function montarPerfil(livros) {
  const lidos = livros.filter((l) => LIDOS.includes(l.status));
  const notas = livros.map((l) => l.nota).filter(Boolean);
  const { af, n } = afinidades(livros);
  const porAutor = new Map();
  for (const l of lidos) for (const a of l.autores || []) {
    const k = norm(a), e = porAutor.get(k) || porAutor.set(k, { ls: [], grafias: new Map() }).get(k);
    e.ls.push(l); e.grafias.set(a, (e.grafias.get(a) || 0) + 1);
  }
  const autores = [...porAutor].sort((a, b) => b[1].ls.length - a[1].ls.length || a[0].localeCompare(b[0])).slice(0, 12).map(([, e]) => {
    const ns = e.ls.map((x) => x.nota).filter(Boolean);
    return { nome: [...e.grafias].sort((a, b) => b[1] - a[1])[0][0], livros: e.ls.length, nota_media: ns.length ? Math.round((ns.reduce((s, x) => s + x, 0) / ns.length) * 10) / 10 : null };
  });
  const nomesGenero = {};
  for (const l of livros) Object.assign(nomesGenero, l.obra?.generos || {});
  const ranking = (comp, nomes = {}, minimo = 2, qtd = 10) => {
    const a = Object.entries(af[comp] || {}).filter(([k]) => (n[comp][k] || 0) >= minimo);
    const f = (lst) => lst.map(([k, v]) => ({ nome: nomes[k] || k, afinidade: Math.round(v * 1000) / 1000, livros: n[comp][k] }));
    return [f(a.filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]).slice(0, qtd)), f(a.filter(([, v]) => v < 0).sort((x, y) => x[1] - y[1]).slice(0, 6))];
  };
  const [generosFav, generosRuins] = ranking('genero', nomesGenero);
  const [assuntosFav, assuntosRuins] = ranking('assuntos');
  return {
    metricas: {
      lidos: lidos.length, paginas: lidos.reduce((s, l) => s + (l.paginas || 0), 0),
      nota_media: notas.length ? Math.round((notas.reduce((s, x) => s + x, 0) / notas.length) * 100) / 100 : null, avaliados: notas.length,
      lendo: livros.filter((l) => l.status === 'lendo').length, quero_ler: livros.filter((l) => l.status === 'quero_ler').length,
      abandonados: livros.filter((l) => l.status === 'abandonado').length, total: livros.length, casados: livros.filter((l) => l.obra).length,
    },
    autores, generos_favoritos: generosFav, assuntos_favoritos: assuntosFav, evitados: [...generosRuins, ...assuntosRuins].slice(0, 8),
  };
}

/* ------------------------------------------------------------------ continuações (Wikidata: série P179 e "seguido por" P156) */

export async function proximosDaSerie(fontes, livros) {
  const naEstanteOl = new Set(livros.filter((l) => l.obra).map((l) => l.obra.key));
  const naEstanteQ = new Set(livros.filter((l) => l.obra?.qid).map((l) => l.obra.qid));
  const pendentes = new Map();
  for (const l of livros) {
    const o = l.obra;
    if (!o || ![...LIDOS, 'lendo'].includes(l.status)) continue;
    for (const s of Object.values(o.seguintes || {})) {
      const chaveOl = s.ol?.endsWith('W') ? `/works/${s.ol}` : '';
      if (naEstanteQ.has(s.qid) || naEstanteOl.has(chaveOl)) continue;
      const serie = Object.values(o.series || {})[0]?.nome || '';
      if (!pendentes.has(s.qid)) pendentes.set(s.qid, { ...s, chave: chaveOl, serie, depois_de: o.titulo_exibir });
    }
  }
  const docs = await fontes.olDocs([...pendentes.values()].map((p) => p.chave).filter(Boolean));
  return [...pendentes.values()].map((p) => {
    const d = docs[p.chave] || {};
    return { titulo: p.titulo || d.titulo || p.qid, autores: d.autores || [], ano: d.ano ?? null, capa: capa(d), link: link(p.chave, p.qid), serie: p.serie, depois_de: p.depois_de };
  }).sort((a, b) => (a.serie || a.titulo).toLowerCase().localeCompare((b.serie || b.titulo).toLowerCase()));
}

/* ------------------------------------------------------------------ recomendação por conteúdo */

export const COMPONENTES = ['autor', 'genero', 'assuntos', 'ambientacao', 'epoca', 'tamanho'];

export async function candidatos(fontes, livros, progresso) {
  const { af, n } = afinidades(livros);
  const algumPositivo = (c) => Object.values(af[c] || {}).some((v) => v > 0);
  if (!algumPositivo('assuntos') && !algumPositivo('genero')) return { livros: [], aviso: 'Avalie alguns livros no Skoob: sem notas não dá para saber do que você gosta.' };

  const ordenar = (c, min, minN) => Object.entries(af[c] || {}).filter(([k, v]) => v > min && (minN ? (n[c][k] || 0) >= minN : true)).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const assuntos = ordenar('assuntos', 0.05, 2).slice(0, 16);
  const nomesGenero = {};
  for (const l of livros) Object.assign(nomesGenero, l.obra?.generos_en || {});
  const generos = ordenar('genero', 0.05, 2).slice(0, 8);
  const autores = ordenar('autor', 0.1, 0).slice(0, 6);
  const buscas = [
    ...assuntos.map((s) => ({ subject: s, sort: 'readinglog', limit: 100 })),
    ...generos.filter((g) => nomesGenero[g]).map((g) => ({ subject: nomesGenero[g], sort: 'readinglog', limit: 100 })),
    ...autores.map((a) => ({ author_key: a, sort: 'readinglog', limit: 30 })),
  ];

  const lidosOl = new Set(livros.filter((l) => l.obra?.key).map((l) => l.obra.key));
  const lidosQ = new Set(livros.filter((l) => l.obra?.qid).map((l) => l.obra.qid));
  const titulosLidos = [];
  for (const l of livros) {
    const o = l.obra || {};
    for (const t of [l.titulo, l.titulo_original, o.titulo, o.pt, o.en]) if (t) titulosLidos.push([tituloBase(t), l.autores?.length ? l.autores : o.autores || []]);
  }
  const basesLidas = new Set([...titulosLidos.map(([t]) => semEdicao(t)), ...titulosLidos.map(([t]) => t)]);
  basesLidas.delete('');
  const pool = new Map();
  for (let i = 0; i < buscas.length; i++) {
    progresso?.('Buscando livros parecidos', i + 1, buscas.length);
    for (const d of await fontes.olBusca(buscas[i])) {
      if (lidosOl.has(d.key) || pool.has(d.key) || !d.autores.length) continue;
      const base = tituloBase(d.titulo);
      if (titulosLidos.some(([t, a]) => base === t && autoresBatem(a, d.autores))) continue;
      // Edição especial, box ou coletânea de um autor já lido: é quase sempre algo que você já leu.
      if (ehEdicaoOuColetanea(d.titulo) && titulosLidos.some(([, a]) => autoresBatem(a, d.autores))) continue;
      const limpo = semEdicao(d.titulo);
      if (limpo && [...basesLidas].some((t) => t.length >= 6 && (limpo === t || limpo.startsWith(t + ' ')))) continue;
      pool.set(d.key, d);
    }
  }

  // Pré-seleção barata antes de perguntar ao Wikidata.
  const previa = (d) => {
    const t = tracos(d);
    return ['autor', 'assuntos', 'ambientacao'].reduce((s, c) => s + Math.max(0, ...[...t[c]].map((x) => af[c]?.[x] || 0)), 0) + 0.15 * Math.log10(d.leitores + 10);
  };
  let escolhidos = [...pool.values()].sort((a, b) => previa(b) - previa(a)).slice(0, 500);
  progresso?.('Buscando títulos em português e gêneros', 0, 0);
  let wd = {};
  try { wd = await fontes.wdObras({ olIds: escolhidos.map((d) => d.key.split('/').pop()) }); } catch { /* sem Wikidata: segue sem gênero */ }
  for (const d of escolhidos) { const i = wd[d.key.split('/').pop()] || {}; d.qid = i.qid || ''; d.pt = i.pt || ''; d.generos = i.generos || {}; }
  escolhidos = escolhidos.filter((d) => !(d.qid && lidosQ.has(d.qid)));
  escolhidos = escolhidos.filter((d) => !(d.pt && titulosLidos.some(([t, a]) => tituloBase(d.pt) === t && autoresBatem(a, d.autores))));

  const brutos = [];
  for (const d of escolhidos) {
    const t = tracos(d), comp = {}, motivo = {};
    const nomesAutor = Object.fromEntries(d.autor_chaves.map((k, i) => [k, d.autores[i]]));
    for (const c of COMPONENTES) {
      const vals = [...t[c]].map((x) => [af[c]?.[x] || 0, x]).sort((a, b) => b[0] - a[0] || (b[1] > a[1] ? 1 : -1));
      const positivos = vals.filter(([v]) => v > 0).slice(0, 3).map(([v]) => v);
      const negativos = vals.filter(([v]) => v < 0).map(([v]) => v);
      comp[c] = (['assuntos', 'ambientacao', 'genero'].includes(c) ? positivos.reduce((s, x) => s + x, 0) / 3 : positivos[0] || 0) + (negativos.length ? Math.min(...negativos) : 0) * 0.5;
      if (positivos.length) {
        const melhor = vals[0][1];
        motivo[c] = { genero: (m) => d.generos[m] || m, autor: (m) => nomesAutor[m] || d.autores[0], epoca: (m) => `anos ${m}`, tamanho: (m) => NOME_FAIXA[m] || m }[c]?.(melhor) ?? melhor;
        if (c === 'assuntos' || c === 'ambientacao') motivo[c] = vals.slice(0, 2).filter(([v]) => v > 0).map(([, x]) => x).join(', ');
      }
    }
    let pop = Math.log10(d.leitores + d.edicoes * 5 + 1);
    if (d.nota && d.avaliacoes >= 5) pop += d.nota - 3.5;
    comp.popularidade = pop;
    brutos.push([d, comp, motivo]);
  }

  // Normaliza cada componente para 0..1 (negativos com sinal preservado até −1).
  const maiores = Object.fromEntries(COMPONENTES.map((c) => [c, Math.max(1e-9, ...brutos.map((b) => b[1][c]))]));
  const pops = brutos.map((b) => b[1].popularidade);
  const menorPop = pops.length ? Math.min(...pops) : 0, faixaPop = (pops.length ? Math.max(...pops) - menorPop : 0) || 1;
  for (const b of brutos) b[1].popularidade = (b[1].popularidade - menorPop) / faixaPop;
  maiores.popularidade = 1;
  const lidosAutor = new Map();
  for (const l of livros) if ([...LIDOS, 'lendo'].includes(l.status) && l.obra) for (const a of l.obra.autor_chaves || []) lidosAutor.set(a, (lidosAutor.get(a) || 0) + 1);
  return {
    livros: brutos.map(([d, comp, motivo]) => ({
      chave: d.key, titulo: d.pt || d.titulo, titulo_original: d.pt && d.pt !== d.titulo ? d.titulo : '',
      autores: d.autores.slice(0, 3), autor_chave: d.autor_chaves[0] || '', ano: d.ano, paginas: d.paginas, capa: capa(d), link: link(d.key, d.qid),
      nota: d.avaliacoes >= 5 ? d.nota : null, popularidade: d.leitores + d.edicoes * 5,
      autor_conhecido: d.autor_chaves.some((a) => lidosAutor.get(a)),
      comp: Object.fromEntries(Object.entries(comp).map(([c, v]) => [c, Math.round(Math.max(-1, v / maiores[c]) * 1e4) / 1e4])),
      motivo,
    })),
    aviso: null,
  };
}
