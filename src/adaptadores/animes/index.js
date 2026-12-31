/**
 * Adaptador de mangás e animes: listas públicas e favoritos do AniList (sem chave), recomendações dos usuários
 * do AniList, franquias pelas relações, dublagem (AniList e Dublapédia) e continuações (Novidades).
 *
 * Regras (recomendador antigo, commit aa57dd2 do repositório Projetos):
 * - gosto: a nota de cada obra é a média das suas notas na franquia inteira; comparada com a sua média
 *   (fixa em 6,5 com menos de 30 notas): boa = média + 1 ou mais, ruim = média − 1 ou menos, neutra no meio.
 *   Boa pesa 2 + 0,75 × (nota − média − 1), neutra 1, ruim −(1 + 0,5 × (média − 1 − nota)); favorito soma o bônus
 *   à nota; o peso é dividido entre as obras da mesma franquia (cada franquia conta uma vez).
 * - porUsuarios (refeito em 25/12/2026, medido em docs/animes.md): soma das recomendações do AniList de cada obra da
 *   base. Os votos valem em relação ao total da obra de origem, senão as obras famosas abafam as outras; a favor, o
 *   peso para em 1,5; contra, vale metade. Depois entram a nota pública, os criadores favoritos e a popularidade.
 * - candidatos: uma obra por franquia (a primeira que você não viu, no formato escolhido); franquias que você já
 *   começou ficam de fora (vão para Novidades).
 * - Na página ficam só os filtros: a ordem vem pronta daqui.
 *
 * Mudanças de 15/12/2026 (decisões do André):
 * - em andamento depende só da nota (a da franquia, se houver); sem nota, peso neutro;
 * - abandonado pesa contra: sem nota, vale média − 1,5 (faixa ruim, peso −1,25); com nota, a menor entre a nota e
 *   média − 1 (sempre na faixa ruim). Usa a própria nota, não a da franquia;
 * - ajuste de popularidade (motor/popularidade.js) sobre a soma dos usuários, multiplicativo;
 * - visão por conteúdo só dos animes (conteudo.js).
 */
import { ajustarPopularidade, POPULARIDADE_PADRAO } from '../../motor/popularidade.js';
import { Ajustes } from '../../util/ajustes.js';
import { recomendarConteudo } from './conteudo.js';
import { listaVariada, raridades } from './motor.js';
import { gql, emLotes, aoPausar, wiki, USER_Q, FAV_Q, LIST_Q, RECS_Q, OBRAS_Q, FRANQ_Q, REL_Q, DUB_Q, DUB_PERS_Q, STAFF_OBRAS_Q } from './anilist.js';
import { lerCacheVarios, gravarCache, gravarObra, emTransacao } from '../../banco.js';
import { uniao } from '../../motor/franquias.js';

export const MIDIA = 'animes';
const DIAS = (n) => n * 86400;
const RECS_PER = 15;
const NOS_TTL = 14 * 864e5;
const FRANQ_REL = new Set(['PREQUEL', 'SEQUEL', 'PARENT', 'SIDE_STORY']);
const MIN_NOTAS = 30, MEDIA_FIXA = 6.5;
const TOPO_FRANQ = 400;
export const ABANDONO_SEM_NOTA = 1.5, ABANDONO_COM_NOTA = 1;   // abaixo da sua média
const FORMATO_RANK = { TV: 0, ONA: 1, TV_SHORT: 2, MOVIE: 3, OVA: 5, SPECIAL: 5, MUSIC: 9, MANGA: 0, NOVEL: 3, ONE_SHOT: 5 };
const VISTO = new Set(['COMPLETED', 'CURRENT', 'REPEATING', 'PAUSED', 'DROPPED']);
const STATUS_MODELO = { COMPLETED: 'completo', REPEATING: 'completo', CURRENT: 'em_andamento', PAUSED: 'em_andamento', PLANNING: 'em_andamento', DROPPED: 'abandonado' };
export const DUB_RE = { PORTUGUESE: /^portugu/i, ENGLISH: /^english/i, SPANISH: /^spanish/i, ITALIAN: /^italian/i, FRENCH: /^french/i, GERMAN: /^german/i };

export const dnum = (d) => d && d.year ? d.year * 10000 + (d.month || 0) * 100 + (d.day || 0) : 0;
export const pesoClasse = (classe, nota, media) => classe === 'boa' ? 2 + (nota - media - 1) * 0.75 : classe === 'ruim' ? -(1 + (media - 1 - nota) * 0.5) : 1;

/** Nome do usuário a partir do que a pessoa digitou (nome, @nome ou endereço do perfil). */
export function nomeDe(raw) {
  const t = String(raw || '').trim();
  const m = t.match(/anilist\.co\/user\/([^/?#\s]+)/i);
  return m ? decodeURIComponent(m[1]) : t.replace(/^@/, '');
}

const PUBLICO_MINIMO = { ANIME: 2000, MANGA: 500 };   // abaixo disto é obscuro demais até para descoberta
const PARTE_CONTRA = 0.5;
// medidos em separado (docs/animes.md): nos animes, várias obras suas apontando para a mesma valem mais que uma só
const TETO_A_FAVOR = { ANIME: 1, MANGA: 1.5 }, PESO_FONTES = { ANIME: 1, MANGA: 0 };
const PESO_NOTA = 0.2;            // da nota pública, em desvios, sobre o log da soma dos usuários
const BONUS_CRIADOR = 0.15;       // cada staff ou estúdio favorito em comum, até 2

const RELACOES_NOVIDADES = new Set(['SEQUEL', 'PREQUEL', 'SIDE_STORY', 'SPIN_OFF']);
/**
 * Quantos dias valem as relações de uma obra: 1 quando algo pode mudar logo (obra dos últimos 3 anos, ou relação
 * anunciada ou em lançamento) e de 5 a 9 nas demais, espalhadas para não vencerem todas no mesmo dia.
 */
export function validadeRelacoes(media, relacoes, id = 0, ano = new Date().getFullYear()) {
  const nova = !media?.startDate?.year || media.startDate.year >= ano - 2;
  const mexendo = relacoes.some((e) => RELACOES_NOVIDADES.has(e.relationType) && (!media?.type || e.node?.type === media.type) && ['RELEASING', 'NOT_YET_RELEASED', 'HIATUS'].includes(e.node?.status));
  return nova || mexendo ? 1 : 5 + id % 5;
}

export class Animes {
  constructor(db, pasta = null) {
    // obras que a pessoa mandou esconder, em dados/ajustes/, por perfil e tipo
    this.escondidas = pasta && { ANIME: new Ajustes(pasta, 'animes'), MANGA: new Ajustes(pasta, 'mangas') };
    this.db = db; this.nos = new Map(); this.obras = new Map(); this.versoes = new Map(); this.avisosCatalogo = new Set();
  }

  /* ---------- nós de franquia: id → {t, f, d, r:[ids], at}, guardados no banco ---------- */
  carregarNos(ids) {
    const faltam = ids.filter((id) => !this.nos.has(id));
    if (!faltam.length) return;
    const doCache = lerCacheVarios(this.db, faltam.map((id) => 'al:no:' + id));
    for (const id of faltam) { const v = doCache.get('al:no:' + id); if (v) this.nos.set(id, v); }
  }
  guardarNo(n, r, mudados) {
    const v = this.nos.get(n.id) || {};
    v.t = n.type; v.f = n.format; v.d = dnum(n.startDate);
    if (r) { v.r = r; v.at = Date.now(); }
    this.nos.set(n.id, v); mudados.add(n.id);
  }
  gravarNos(ids) { for (const id of ids) gravarCache(this.db, 'al:no:' + id, this.nos.get(id), DIAS(365)); }
  /** Os ids da mesma franquia ligados a uma obra (m.relations), guardando os nós que faltam. */
  relacoesDe(m, mudados) {
    const r = [];
    for (const ed of m.relations?.edges || []) {
      const n = ed.node;
      if (!n || !FRANQ_REL.has(ed.relationType) || n.type !== m.type) continue;
      this.carregarNos([n.id]);
      if (!this.nos.get(n.id)) this.guardarNo(n, null, mudados);
      r.push(n.id);
    }
    return r;
  }
  async carregarRelacoes(ids, msg, progresso) {
    ids = [...new Set(ids)];
    this.carregarNos(ids);
    const falta = ids.filter((id) => { const v = this.nos.get(id); return !v?.r || Date.now() - (v.at || 0) > NOS_TTL; });
    if (!falta.length) return;
    const mudados = new Set();
    await emLotes(falta, 50, 5, async (lote) => {
      const d = await gql(FRANQ_Q, { ids: lote, p: lote.length });
      const achados = new Set();
      for (const m of d.Page.media) {
        this.guardarNo(m, this.relacoesDe(m, mudados), mudados); achados.add(m.id);
      }
      lote.forEach((id) => { if (!achados.has(id)) { const v = this.nos.get(id) || {}; v.r = []; v.at = Date.now(); this.nos.set(id, v); mudados.add(id); } });
    }, (i, t) => progresso?.(`${msg} (${i} de ${t})…`, i / t));
    emTransacao(this.db, () => this.gravarNos(mudados));
  }

  /* ---------- importar: perfil, listas e favoritos (sempre frescos, como no antigo) ---------- */
  async importar(raw, progresso) {
    const nome = nomeDe(raw);
    if (!nome) throw Object.assign(new Error('Digite o nome de usuário do AniList.'), { status: 400 });
    aoPausar((m) => progresso(m));
    progresso(`Carregando o perfil de ${nome}…`, 0.1);
    let u;
    try { u = (await gql(USER_Q, { n: nome })).User; } catch (e) { if (e.naoAchou) throw new Error(`Não achei o usuário "${nome}" no AniList.`); throw e; }
    const lists = {};
    for (const [i, t] of ['ANIME', 'MANGA'].entries()) {
      progresso(`Lendo a lista de ${t === 'ANIME' ? 'animes' : 'mangás'}…`, 0.4 + i * 0.3);
      const d = await gql(LIST_Q, { n: u.name, t });
      const mapa = new Map();
      for (const l of d.MediaListCollection?.lists || []) {
        if (l.isCustomList) continue;
        for (const e of l.entries) if (e.media) mapa.set(e.mediaId, e);
      }
      lists[t] = [...mapa.values()];
    }
    progresso('Lendo os seus favoritos…', 0.9);
    const favs = { ANIME: [], MANGA: [], STAFF: [], STUDIO: [] };
    try {
      const fav = { ANIME: new Map(), MANGA: new Map(), STAFF: new Map(), STUDIO: new Map() };
      for (let p = 1, mais = { anime: true, manga: true, staff: true, studios: true }; p <= 20 && Object.values(mais).some(Boolean); p++) {
        const f = (await gql(FAV_Q, { n: u.name, p })).User?.favourites || {};
        for (const [k, t] of [['anime', 'ANIME'], ['manga', 'MANGA'], ['staff', 'STAFF'], ['studios', 'STUDIO']]) {
          if (!mais[k]) continue;
          (f[k]?.nodes || []).forEach((m) => fav[t].set(m.id, m));
          mais[k] = !!f[k]?.pageInfo?.hasNextPage;
        }
      }
      for (const t of Object.keys(fav)) favs[t] = [...fav[t].values()];
    } catch (e) { console.warn('favoritos', e.message); }
    this.gravar(u, lists, favs);
    return { user: u, lists, favs };
  }

  /** Guarda o perfil (para recomendar sem buscar de novo) e os registros no modelo comum. */
  gravar(u, lists, favs) {
    emTransacao(this.db, () => {
      this.db.prepare('DELETE FROM registros WHERE midia = ? AND usuario = ?').run(MIDIA, u.name);
      const ins = this.db.prepare('INSERT OR REPLACE INTO registros (midia, usuario, obra, nota, favorito, curtido, status, data, extras) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
      for (const t of ['ANIME', 'MANGA']) {
        const favIds = new Set(favs[t].map((m) => m.id));
        for (const e of lists[t]) {
          const m = e.media;
          const obra = gravarObra(this.db, MIDIA, 'anilist', m.id, m.title?.romaji || m.title?.english || '', null, {
            midia: MIDIA, idsExternos: { anilist: String(m.id) }, tituloOriginal: m.title?.native || m.title?.romaji || '', tituloPt: m.title?.english || m.title?.romaji || '',
            generos: m.genres || [], tipo: m.type, formato: m.format,
          });
          ins.run(MIDIA, u.name, obra, e.score > 0 ? e.score / 10 : null, favIds.has(m.id) ? 1 : 0, 0, STATUS_MODELO[e.status] || 'em_andamento', null, JSON.stringify({ status: e.status, tipo: t }));
        }
      }
      this.db.prepare('INSERT OR REPLACE INTO perfis (midia, usuario, dados, importado) VALUES (?, ?, ?, ?)').run(MIDIA, u.name, JSON.stringify({ user: u, lists, favs }), Date.now());
    });
  }

  perfil(nome) {
    const p = this.db.prepare('SELECT dados, importado FROM perfis WHERE midia = ? AND lower(usuario) = lower(?)').get(MIDIA, nomeDe(nome));
    return p ? { ...JSON.parse(p.dados), importado: p.importado } : null;
  }

  /* =====================================================================
     gosto: base de partida (seeds) pelas franquias, com faixas em torno da sua média
     ===================================================================== */
  base(t, P, opcoes) {
    const lista = new Map(P.lists[t].map((e) => [e.mediaId, e]));
    const favs = new Map(P.favs[t].map((m) => [m.id, m]));
    const favBonus = opcoes.favBonus ?? 1.5;
    const notas = [...lista.values()].filter((e) => e.score > 0).map((e) => e.score);
    const propria = notas.length >= MIN_NOTAS;
    const media = propria ? notas.reduce((a, b) => a + b, 0) / notas.length : MEDIA_FIXA;
    const raiz = uniao([...lista.keys(), ...favs.keys()], (id) => this.nos.get(id)?.r);
    const soma = new Map();
    for (const e of lista.values()) if (e.score > 0) {
      const k = raiz(e.mediaId), x = soma.get(k) || { s: 0, n: 0 };
      x.s += e.score; x.n++; soma.set(k, x);
    }
    const notaFranq = (id) => { const x = soma.get(raiz(id)); return x ? x.s / x.n : 0; };
    const out = [];
    const incluir = (id, m, nota, fav, semNota = false) => {
      const classe = nota >= media + 1 ? 'boa' : nota <= media - 1 ? 'ruim' : 'neutra';
      out.push({ id, m, fav, nota, classe, k: raiz(id), w: pesoClasse(classe, nota, media), semNota });
    };
    for (const e of lista.values()) {
      if (e.status === 'DROPPED') {
        // abandonado pesa contra, pela própria nota (não a da franquia)
        incluir(e.mediaId, e.media, e.score > 0 ? Math.min(e.score, media - ABANDONO_COM_NOTA) : media - ABANDONO_SEM_NOTA, false);
        continue;
      }
      const fav = favs.has(e.mediaId) && favBonus > 0;
      const ativo = e.status === 'CURRENT' || e.status === 'REPEATING';
      if (!(e.score > 0 || fav || ativo || (e.status === 'COMPLETED' && opcoes.unscored))) continue;
      const nf = notaFranq(e.mediaId);
      incluir(e.mediaId, e.media, (nf || media) + (fav ? favBonus : 0), fav, !nf);
    }
    if (favBonus > 0) for (const [id, m] of favs) if (!lista.has(id)) incluir(id, m, (notaFranq(id) || media) + favBonus, true, !notaFranq(id));
    const porFranq = new Map();
    out.forEach((s) => porFranq.set(s.k, (porFranq.get(s.k) || 0) + 1));
    out.forEach((s) => { s.w /= porFranq.get(s.k); });
    const conta = (c) => new Set(out.filter((s) => s.classe === c).map((s) => s.k)).size;
    return { seeds: out, resumo: { media, n: notas.length, propria, boas: conta('boa'), neutras: conta('neutra'), ruins: conta('ruim') } };
  }

  /* ---------- porUsuarios: recomendações dos usuários do AniList para cada obra da base ---------- */
  async recomendacoesDe(t, ids, progresso) {
    const out = new Map();
    const doCache = lerCacheVarios(this.db, ids.map((id) => 'al:recs:' + id));
    const faltam = [];
    for (const id of ids) { const v = doCache.get('al:recs:' + id); if (v) out.set(id, v); else faltam.push(id); }
    if (faltam.length) {
      const segs = Math.max(3, Math.round(Math.ceil(faltam.length / 20) * 2.2));
      await emLotes(faltam, 20, 4, async (lote) => {
        const d = await gql(RECS_Q, { ids: lote, p: lote.length, r: RECS_PER });
        const achados = new Set();
        emTransacao(this.db, () => {
          for (const m of d.Page.media) {
            const nodes = (m.recommendations?.nodes || []).filter((n) => n.mediaRecommendation);
            out.set(m.id, nodes); achados.add(m.id); gravarCache(this.db, 'al:recs:' + m.id, nodes, DIAS(3));
          }
          lote.forEach((id) => { if (!achados.has(id)) { out.set(id, []); gravarCache(this.db, 'al:recs:' + id, [], DIAS(3)); } });
        });
      }, (i, n) => progresso?.(`Buscando recomendações a partir de ${ids.length} ${t === 'ANIME' ? 'animes' : 'mangás'} da sua lista (cerca de ${segs} s)…`, i / n));
    }
    return out;
  }

  agregar(t, seeds, recs) {
    const cands = new Map();
    for (const s of seeds) {
      const L = (recs.get(s.id) || []).filter((n) => n.mediaRecommendation.type === t && n.rating >= 0);
      const total = L.reduce((x, n) => x + n.rating, 0), w = s.w > 0 ? Math.min(TETO_A_FAVOR[t], s.w) : s.w * PARTE_CONTRA;
      for (const n of L) {
        const m = n.mediaRecommendation, v = w * Math.log2(2 + n.rating) / Math.log2(4 + total);
        let c = cands.get(m.id);
        if (!c) { c = { m, raw: 0, from: [] }; cands.set(m.id, c); }
        c.raw += v;
        if (v > 0) c.from.push({ m: s.m, v, fav: !!s.fav, boa: s.classe === 'boa' });
      }
    }
    if (PESO_FONTES[t]) for (const c of cands.values()) if (c.raw > 0) c.raw *= (1 + Math.log2(1 + c.from.length)) ** PESO_FONTES[t];
    return cands;
  }

  /* ---------- candidatos: uma obra por franquia, sem as franquias que você já começou ---------- */
  async agruparFranquias(t, P, cands, opcoes, progresso) {
    const lista = new Map(P.lists[t].map((e) => [e.mediaId, e]));
    const formatos = new Set(opcoes.formats || []);
    const topo = [...cands.values()].filter((c) => c.raw > 0).sort((a, b) => b.raw - a.raw).slice(0, TOPO_FRANQ);
    const ids = await this.juntarFranquias(t, topo.map((c) => c.m.id), 'Juntando temporadas da mesma franquia', progresso, [...lista.keys()]);
    const raiz = uniao(ids, (id) => this.nos.get(id)?.r);
    const grupos = new Map();
    for (const id of ids) { const k = raiz(id); (grupos.get(k) || grupos.set(k, []).get(k)).push(id); }
    const porId = new Map(topo.map((c) => [c.m.id, c]));
    const verVistos = !!opcoes.verVistos;
    const escolhas = [], faltam = [];
    for (const membros of grupos.values()) {
      const cs = membros.map((id) => porId.get(id)).filter(Boolean);
      if (!cs.length) continue;
      const visto = membros.some((id) => VISTO.has(lista.get(id)?.status));
      if (visto && !verVistos) continue;
      const naoVistos = membros.filter((id) => !VISTO.has(lista.get(id)?.status) && (this.nos.get(id)?.t || t) === t);
      const mes = (id) => { const d = this.nos.get(id)?.d || (porId.get(id) && dnum(porId.get(id).m.startDate)) || 0; return d ? Math.floor(d / 10000) * 12 + Math.floor(d / 100) % 100 : 1e9; };
      const fmt = (id) => this.nos.get(id)?.f || porId.get(id)?.m.format;
      const rank = (id) => FORMATO_RANK[fmt(id)] ?? 9;
      const primeira = (pool) => {
        const o = pool.slice().sort((a, b) => (mes(a) - mes(b)) || (rank(a) - rank(b)));
        if (!o.length || rank(o[0]) <= 2) return o[0];
        return o.find((id) => rank(id) <= 2 && mes(id) - mes(o[0]) <= 18) || o[0];
      };
      const noFormato = naoVistos.filter((id) => formatos.has(fmt(id)));
      const rep = (visto ? cs.slice().sort((a, b) => b.raw - a.raw)[0].m.id : null) || primeira(noFormato) || primeira(naoVistos) || cs[0].m.id;
      const from = new Map();
      for (const c of cs) for (const f of c.from) { const x = from.get(f.m.id); if (!x || x.v < f.v) from.set(f.m.id, f); }
      const raw = Math.max(...cs.map((c) => c.raw));
      escolhas.push({ rep, raw, from: [...from.values()], juntas: cs.length });
      if (!porId.has(rep)) faltam.push(rep);
    }
    await this.carregarObras(faltam, progresso);
    const out = new Map();
    for (const e of escolhas) {
      const m = porId.get(e.rep)?.m || this.obras.get(e.rep);
      if (!m || out.has(m.id)) continue;
      out.set(m.id, { m, raw: e.raw, from: e.from, juntas: e.juntas });
    }
    return out;
  }

  /** Carrega as relações (subindo até 4 passos pelos antecessores) e devolve o conjunto de ids das franquias. */
  async juntarFranquias(t, base, msg, progresso, extras = []) {
    await this.carregarRelacoes(base, msg, progresso);
    let fronteira = [...base];
    for (let passo = 0; passo < 4 && fronteira.length; passo++) {
      const sobe = new Set();
      for (const id of fronteira) {
        const d = this.nos.get(id)?.d || 0;
        for (const n of this.nos.get(id)?.r || []) { this.carregarNos([n]); const v = this.nos.get(n); if (v && !v.r && (!d || !v.d || v.d < d)) sobe.add(n); }
      }
      fronteira = [...sobe].slice(0, 200);
      await this.carregarRelacoes(fronteira, msg, progresso);
    }
    const ids = new Set([...extras, ...base]);
    for (const id of [...ids]) (this.nos.get(id)?.r || []).forEach((n) => ids.add(n));
    this.carregarNos([...ids]);
    for (let volta = 0, antes = -1; volta < 6 && antes !== ids.size; volta++) {
      antes = ids.size;
      for (const [id, v] of this.nos) if (v.r && v.t === t && ids.has(id)) v.r.forEach((n) => ids.add(n));
    }
    return ids;
  }

  /** De várias obras da mesma franquia, a primeira por data, preferindo série de TV a um filme ou OVA de até 18 meses antes. */
  primeiraDe(obras) {
    const mes = (m) => m.startDate?.year ? m.startDate.year * 12 + (m.startDate.month || 0) : 1e9, rank = (m) => FORMATO_RANK[m.format] ?? 9;
    const o = [...obras].sort((a, b) => (mes(a) - mes(b)) || (rank(a) - rank(b)));
    return rank(o[0]) <= 2 ? o[0] : o.find((m) => rank(m) <= 2 && mes(m) - mes(o[0]) <= 18) || o[0];
  }

  titulo(m) { return m?.title?.english || m?.title?.romaji || m?.title?.native || ''; }

  async carregarObras(ids, progresso) {
    ids = [...new Set(ids)].filter((id) => !this.obras.has(id));
    if (!ids.length) return;
    const doCache = lerCacheVarios(this.db, ids.map((id) => 'al:obra:' + id));
    const faltam = [];
    for (const id of ids) { const v = doCache.get('al:obra:' + id); if (v) this.obras.set(id, v); else faltam.push(id); }
    for (let i = 0; i < faltam.length; i += 50) {
      progresso?.('Buscando a primeira obra de cada franquia…', i / faltam.length);
      const d = await gql(OBRAS_Q, { ids: faltam.slice(i, i + 50), p: Math.min(50, faltam.length - i) });
      emTransacao(this.db, () => { for (const m of d.Page.media) { this.obras.set(m.id, m); gravarCache(this.db, 'al:obra:' + m.id, m, DIAS(7)); } });
    }
  }

  /** Motor dos animes: base → recomendações dos usuários → uma obra por franquia. */
  async recomendar(nome, t, opcoes, progresso) {
    const P = this.perfil(nome);
    if (!P) throw new Error('Perfil não encontrado. Carregue o usuário do AniList de novo.');
    aoPausar((m) => progresso(m));
    const inicio = Date.now();
    await this.carregarRelacoes([...P.lists[t].filter((e) => e.status !== 'PLANNING').map((e) => e.mediaId), ...P.favs[t].map((m) => m.id)],
      `Agrupando as franquias da sua lista de ${t === 'ANIME' ? 'animes' : 'mangás'}`, progresso);
    const { seeds, resumo } = this.base(t, P, opcoes);
    const pos = seeds.filter((s) => s.w > 0).length;
    if (!pos) return { cands: [], base: resumo, pos, segundos: 0 };
    const segundos = () => Math.round((Date.now() - inicio) / 100) / 10;
    if (opcoes.visao === 'conteudo') {
      if (t !== 'ANIME') throw Object.assign(new Error('A visão por conteúdo é só dos animes.'), { status: 400 });
      const cands = await recomendarConteudo(this, P, t, seeds, opcoes, resumo.media, progresso);
      return { cands: this.semEscondidas(nome, t, cands), base: resumo, pos, segundos: segundos(), visao: 'conteudo' };
    }
    const recs = await this.recomendacoesDe(t, seeds.map((s) => s.id), progresso);
    const agregados = this.agregar(t, seeds, recs);
    const cands = [...(await this.agruparFranquias(t, P, agregados, opcoes, progresso)).values()];
    return { cands: await this.ordenarUsuarios(nome, t, this.semEscondidas(nome, t, cands).filter((c) => c.raw > 0 && (c.m.popularity || 0) >= PUBLICO_MINIMO[t]), opcoes), base: resumo, pos, segundos: segundos(), visao: 'usuarios' };
  }

  /** { id: id da franquia } pelas relações já guardadas, sem consultar o AniList. */
  franquiasDe(ids) {
    this.carregarNos(ids);
    const raiz = uniao([...this.nos.keys()], (id) => this.nos.get(id)?.r);
    return Object.fromEntries(ids.map((id) => [id, raiz(id)]));
  }

  /** Tira as obras escondidas (e o resto da franquia delas) da lista pronta. */
  semEscondidas(nome, t, cands) {
    const ids = (this.escondidas?.[t].ler(nome) || []).map((a) => +a.alvo.slice(5));
    if (!ids.length) return cands;
    this.carregarNos(ids);
    const raiz = uniao([...this.nos.keys()], (id) => this.nos.get(id)?.r), fora = new Set(ids.map(raiz));
    return cands.filter((c) => !fora.has(raiz(c.m.id)));
  }

  /** Nota final da visão por usuários e a ordem da lista, com variedade. Acrescenta nota e compat (0 a 100). */
  async ordenarUsuarios(nome, t, cands, opcoes) {
    if (!cands.length) return cands;
    const F = await this.staffFavoritos(nome, t).catch((e) => { console.warn('criadores favoritos', e.message); return { staff: [], estudios: [] }; });
    const staff = new Set(F.staff), estudios = new Set(F.estudios), notas = cands.map((c) => c.m.averageScore || 65);
    const media = notas.reduce((a, b) => a + b, 0) / notas.length, desvio = Math.sqrt(notas.reduce((a, b) => a + (b - media) ** 2, 0) / notas.length) || 1;
    cands.forEach((c, i) => {
      const emComum = (c.m.staff?.nodes || []).filter((x) => staff.has(x.id)).length + (c.m.studios?.nodes || []).filter((x) => estudios.has(x.id)).length;
      c.nota = Math.log(c.raw) + PESO_NOTA * (notas[i] - media) / desvio + Math.log(1 + BONUS_CRIADOR * Math.min(2, emComum));
    });
    ajustarPopularidade(cands, opcoes.popularidade || POPULARIDADE_PADRAO, (c) => c.m.popularity, { campo: 'nota' });
    cands.sort((a, b) => b.nota - a.nota);
    const maior = cands[0].nota;
    for (const c of cands) c.compat = Math.max(1, Math.round(100 * Math.exp(0.4 * (c.nota - maior))));
    return listaVariada(raridades(cands.map((c) => c.m)), cands);
  }

  /**
   * Staff favorita que vale para um tipo (separação de 17/12/2026). Os favoritos de staff do AniList são uma lista só,
   * para animes e mangás: um mangaká favoritado pelos mangás daria bônus aos animes adaptados dele. Aqui uma pessoa
   * só conta para o tipo t se ela trabalhou em alguma obra desse tipo que está na sua lista (fora os planejados).
   * Estúdios só existem nos animes. Devolve { staff: [ids], estudios: [ids] }.
   */
  async staffFavoritos(nome, t) {
    if (!['ANIME', 'MANGA'].includes(t)) throw Object.assign(new Error('Tipo deve ser ANIME ou MANGA.'), { status: 400 });
    const P = this.perfil(nome);
    if (!P) throw Object.assign(new Error('Perfil não carregado.'), { status: 404 });
    const minhas = new Set(P.lists[t].filter((e) => e.status !== 'PLANNING').map((e) => e.mediaId));
    const ids = (P.favs.STAFF || []).map((x) => x.id);
    const obras = new Map();
    const doCache = lerCacheVarios(this.db, ids.map((id) => `al:staffm:${t}:${id}`));
    const faltam = [];
    for (const id of ids) { const v = doCache.get(`al:staffm:${t}:${id}`); if (v) obras.set(id, v); else faltam.push(id); }
    await emLotes(faltam, 10, 2, async (lote) => {
      const d = await gql(STAFF_OBRAS_Q, { ids: lote, p: lote.length, t });
      emTransacao(this.db, () => {
        for (const st of d.Page.staff || []) {
          const v = (st.staffMedia?.nodes || []).map((m) => m.id);
          obras.set(st.id, v); gravarCache(this.db, `al:staffm:${t}:${st.id}`, v, DIAS(14));
        }
      });
    });
    return {
      staff: ids.filter((id) => (obras.get(id) || []).some((m) => minhas.has(m))),
      estudios: t === 'ANIME' ? (P.favs.STUDIO || []).map((x) => x.id) : [],
    };
  }

  /* ---------- dublagem: confere no AniList (cache de 30 dias por idioma e obra) ---------- */
  async dublagem(L, ids) {
    if (!DUB_RE[L]) throw Object.assign(new Error('Idioma de dublagem desconhecido.'), { status: 400 });
    ids = [...new Set(ids.map(Number).filter(Boolean))].slice(0, 100);
    const out = {};
    const doCache = lerCacheVarios(this.db, ids.map((id) => `al:dub:${L}:${id}`));
    const faltam = [];
    for (const id of ids) { const v = doCache.get(`al:dub:${L}:${id}`); if (v !== undefined) out[id] = v; else faltam.push(id); }
    for (let i = 0; i < faltam.length; i += 25) {
      const lote = faltam.slice(i, i + 25);
      const pers = new Map();                       // personagem → obras do lote em que aparece
      const d = await gql(DUB_PERS_Q, { ids: lote, p: lote.length });
      for (const m of d.Page.media) for (const c of m.characters?.nodes || []) (pers.get(c.id) || pers.set(c.id, new Set()).get(c.id)).add(m.id);
      lote.forEach((id) => { out[id] = false; });
      const ids = [...pers.keys()];
      for (let k = 0; k < ids.length; k += 50) {
        const r = await gql(DUB_Q, { c: ids.slice(k, k + 50), l: L });
        for (const c of r.Page.characters) for (const e of c.media?.edges || []) {
          if (!pers.get(c.id)?.has(e.node?.id)) continue;
          if ((e.a || []).length > 0 || (e.b || []).some((x) => DUB_RE[L].test(x.voiceActor?.languageV2 || ''))) out[e.node.id] = true;
        }
      }
      emTransacao(this.db, () => { for (const id of lote) gravarCache(this.db, `al:dub:${L}:${id}`, out[id], DIAS(30)); });
    }
    return out;
  }

  /* ---------- continuacoes: o que saiu das obras que você completou (aba Novidades) ---------- */
  /* Separação (pedido de 17/12/2026): as Novidades de animes saem só dos animes que você completou e só mostram
     animes; as de mangás, só de mangás. Ler um mangá não traz nem esconde nada na página de animes, e vice-versa. */
  async novidades(nome, t, progresso) {
    if (!['ANIME', 'MANGA'].includes(t)) throw Object.assign(new Error('Tipo deve ser ANIME ou MANGA.'), { status: 400 });
    const P = this.perfil(nome);
    if (!P) throw new Error('Perfil não encontrado.');
    aoPausar((m) => progresso(m));
    const lista = new Map(P.lists[t].map((e) => [e.mediaId, e]));
    const seeds = P.lists[t].filter((e) => e.status === 'COMPLETED' || e.status === 'REPEATING');
    const porId = new Map(seeds.map((e) => [e.mediaId, e]));
    const ids = [...porId.keys()], achados = new Map();
    const rels = new Map();
    const doCache = lerCacheVarios(this.db, ids.map((id) => 'al:rel:' + id));
    const faltam = [];
    for (const id of ids) { const v = doCache.get('al:rel:' + id); if (v) rels.set(id, v); else faltam.push(id); }
    await emLotes(faltam, 25, 5, async (lote) => {
      const d = await gql(REL_Q, { ids: lote, p: lote.length });
      const vistos = new Set();
      emTransacao(this.db, () => {
        for (const m of d.Page.media) { const e = m.relations?.edges || []; rels.set(m.id, e); vistos.add(m.id); gravarCache(this.db, 'al:rel:' + m.id, e, DIAS(validadeRelacoes(porId.get(m.id)?.media, e, m.id))); }
        lote.forEach((id) => { if (!vistos.has(id)) { rels.set(id, []); gravarCache(this.db, 'al:rel:' + id, [], DIAS(7)); } });
      });
    }, (i, n) => progresso(`Procurando continuações de ${ids.length} ${t === 'ANIME' ? 'animes' : 'mangás'} que você completou…`, i / n));
    for (const id of ids) {
      const src = porId.get(id);
      for (const ed of rels.get(id) || []) {
        const rel = ed.relationType, n = ed.node;
        if (!RELACOES_NOVIDADES.has(rel) || !n) continue;
        if (n.format === 'MUSIC' || n.status === 'CANCELLED' || n.type !== t) continue;
        const mine = lista.get(n.id);
        if (mine && mine.status !== 'PLANNING') continue;
        let f = achados.get(n.id);
        if (!f) { f = { n, edges: [], mine: mine || null }; achados.set(n.id, f); }
        f.edges.push({ rel, src: src.media });
      }
    }
    return [...achados.values()];
  }
}
