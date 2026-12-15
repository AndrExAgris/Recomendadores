/**
 * Adaptador de filmes: Letterboxd (importação) + TMDB (catálogo) + Wikidata e IMDb (notas de outros sites).
 * Contrato: importar, resolver, metadados, candidatos, gosto, pesosPadrao, continuacoes.
 * Só recomendação por conteúdo (decisão de 15/12/2026): não há banco de usuários de filmes. Os candidatos vêm dos
 * filmes parecidos do TMDB (/similar, por gêneros e palavras-chave), das filmografias e dos temas de maior peso.
 */
import { lerZip } from '../../util/zip.js';
import { nk, emParalelo, lerCsv, erroFatal } from '../../util/comum.js';
import { lerCache, gravarCache, gravarObra, obraPorExterno, emTransacao } from '../../banco.js';
import { tmdb, compactarRec, procurarFilme, Catalogo, GN, temChave, notasExternas } from './tmdb.js';
import { montarHistorico, G, PESO_MAX_SEMENTE, media, limitar } from '../../motor/index.js';
import { POPULARIDADE_PADRAO } from '../../motor/popularidade.js';
import { rodarMotor } from '../../motor/rodar.js';

export const MIDIA = 'filmes';
const DIAS = (n) => n * 86400;
const Q_C = 6.5, Q_M = 300;
const N_POS = 40, N_PESSOAS = 15, N_TEMAS = 10;
const VOTOS_ESTIMATIVA = 50;   // assistido sem nota: estima pela nota pública se o filme tiver ao menos isto de votos

export const AJUSTES_PADRAO = {
  qualidade: 1.0, bonus: 1.0, popularidade: POPULARIDADE_PADRAO, lambda: 0.7, exploracao: 0.3, obscuridade: 10, curtas: false, watchlist: 'selo',
};

/* ---------- pesos padrão e atributos (contrato: pesosPadrao) ---------- */
export const GRUPOS = {
  autor: { k: 3, peso: 1.0, sim: 0.5, nome: 'Autoria', rot: 'Assinatura', icone: 'movie' },
  elenco: { k: 4, peso: 0.6, sim: 0.2, nome: 'Elenco', rot: 'Elenco', icone: 'masks-theater' },
  kw: { k: 5, peso: 0.8, sim: 0.2, idf: true, nome: 'Temas', rot: 'Tema', icone: 'tag' },
  genero: { k: 15, peso: 0.3, sim: 0.1, nome: 'Gêneros', rot: 'Gênero', icone: 'category' },
  colecao: { k: 2, peso: 0, nome: 'Franquias', rot: 'Franquia', icone: 'books' },
};
export const qualidade = (va, vc) => ((vc || 0) * (va || 0) + Q_M * Q_C) / ((vc || 0) + Q_M);

export function atributos(ft) {
  const pessoas = (lista, n) => (lista || []).slice(0, n).map(([id, nome]) => ['p' + id, nome]);
  const autor = new Map();
  for (const [id, nome] of [...pessoas(ft.dir, 3), ...pessoas(ft.wri, 4), ...pessoas(ft.prod, 4), ...pessoas(ft.comp, 2), ...pessoas(ft.dop, 2)]) if (!autor.has(id)) autor.set(id, nome);
  return {
    autor: [...autor],
    elenco: pessoas(ft.cast, 5),
    kw: (ft.kw || []).map(([id, nome]) => ['k' + id, nome]),
    genero: (ft.g || []).filter((g) => GN[g]).map((g) => ['g' + g, GN[g]]),
    colecao: ft.coll ? [['c' + ft.coll[0], ft.coll[1]]] : [],
  };
}

export const cfg = {
  grupos: GRUPOS,
  atributos,
  qualidade: (ft) => qualidade(ft.va, ft.vc),
  qualidadeMedia: Q_C,
  travas: (ft) => ({ criador: ft.dir?.[0]?.[0] ?? null, franquia: ft.coll?.[0] ?? null }),
  gruposBolha: ['genero', 'kw'],
};

/** Obra do modelo comum a partir dos detalhes do TMDB (contrato: metadados). */
export function paraObra(ft) {
  const p = (lista, papel) => (lista || []).map(([id, nome]) => ({ nome, papel, idExterno: String(id) }));
  return {
    midia: MIDIA, idsExternos: { tmdb: String(ft.id), ...(ft.imdb ? { imdb: ft.imdb } : {}) },
    tituloOriginal: ft.o, tituloPt: ft.t, ano: ft.y,
    criadores: [...p(ft.dir, 'direcao'), ...p(ft.wri, 'roteiro'), ...p(ft.prod, 'producao'), ...p(ft.comp, 'musica'), ...p(ft.dop, 'fotografia'), ...p(ft.cast, 'elenco')],
    generos: (ft.g || []).map((g) => GN[g]).filter(Boolean), tags: (ft.kw || []).map((k) => k[1]),
    popularidade: ft.vc, franquia: ft.coll ? { id: String(ft.coll[0]), nome: ft.coll[1], posicao: null } : null,
  };
}

/* =====================================================================
   importar: lê o .zip (ou os .csv) do Letterboxd
   ===================================================================== */
function tipoCsv(caminho) {
  const p = caminho.toLowerCase(), base = p.split('/').pop();
  if (/(^|\/)(deleted|orphaned|lists)\//.test(p)) return null;
  if (p.includes('likes/')) return base === 'films.csv' ? 'likes' : null;
  return { 'watched.csv': 'watched', 'ratings.csv': 'ratings', 'watchlist.csv': 'watchlist', 'diary.csv': 'diary', 'profile.csv': 'profile', 'films.csv': 'likes' }[base] || null;
}

/** Junta os arquivos da exportação num histórico: { user, display, films: [{k,n,y,r,l,fav,d,us}], wl }. */
export function lerExportacao(arquivos) {
  const T = {};
  for (const [nome, dados] of arquivos) {
    if (!/\.csv$/i.test(nome)) continue;
    const ty = tipoCsv(nome); if (ty) T[ty] = dados.toString('utf8');
  }
  if (!T.watched && !T.ratings && !T.diary) throw new Error('Não achei os arquivos da exportação (watched.csv, ratings.csv). Envie o .zip que o Letterboxd gera em Settings, Data.');
  const ent = new Map(), wl = new Map();
  const pegar = (row) => {
    const n = row.Name, y = +row.Year || null, k = nk(n) + '|' + (y || '');
    let e = ent.get(k); if (!e) { e = { k, n, y, r: null, l: false, fav: false, d: '', us: [] }; ent.set(k, e); }
    const u = row['Letterboxd URI']; if (u && !e.us.includes(u)) e.us.push(u);
    return e;
  };
  const depois = (a, b) => (b && b > (a || '')) ? b : a;
  if (T.watched) lerCsv(T.watched).forEach((r) => { if (r.Name) { const e = pegar(r); e.d = depois(e.d, r.Date); } });
  if (T.diary) lerCsv(T.diary).forEach((r) => { if (r.Name) { const e = pegar(r); e.d = depois(e.d, r['Watched Date'] || r.Date); if (e.r == null && +r.Rating) e.r = +r.Rating; } });
  if (T.ratings) lerCsv(T.ratings).forEach((r) => { if (r.Name) { const e = pegar(r); if (+r.Rating) e.r = +r.Rating; } });
  const porUri = () => { const m = new Map(); for (const e of ent.values()) for (const u of e.us) m.set(u, e); return m; };
  if (T.likes) { const pu = porUri(); lerCsv(T.likes).forEach((r) => { if (!r.Name) return; const e = pu.get(r['Letterboxd URI']) || ent.get(nk(r.Name) + '|' + (+r.Year || '')); if (e) e.l = true; }); }
  if (T.watchlist) lerCsv(T.watchlist).forEach((r) => { if (r.Name) { const y = +r.Year || null, k = nk(r.Name) + '|' + (y || ''); if (!ent.has(k)) wl.set(k, { k, n: r.Name, y, id: null }); } });
  const prof = T.profile ? lerCsv(T.profile)[0] : null;
  const user = prof?.Username || '';
  const favUris = String(prof?.['Favorite Films'] || '').split(',').map((x) => x.trim()).filter(Boolean);
  { const pu = porUri(); favUris.forEach((u) => { const e = pu.get(u); if (e) e.fav = true; }); }
  return { user, display: prof?.['Given Name'] || user || 'Seu perfil', films: [...ent.values()], wl: [...wl.values()] };
}

export function arquivosDoEnvio(nome, buf) {
  if (/\.zip$/i.test(nome) || buf.readUInt32LE(0) === 0x04034b50) return lerZip(buf);
  return new Map([[nome, buf]]);
}

/** resolver: liga cada título a um filme do TMDB (casamento exato, cache de 30 dias). */
export async function resolver(db, entradas, progresso) {
  const faltam = [];
  for (const e of entradas) {
    const c = lerCache(db, 'tmdb:m3:' + e.k);
    if (c !== undefined) e.id = c || null; else faltam.push(e);
  }
  if (faltam.length) await emParalelo(faltam, 10, async (e) => {
    const id = await procurarFilme(e.n, e.y);
    gravarCache(db, 'tmdb:m3:' + e.k, id || 0, DIAS(30));
    e.id = id;
  }, (p, d, t) => progresso?.(`Encontrando os filmes no TMDB: ${d} de ${t}`, p));
}

/* =====================================================================
   Estado de um usuário: histórico importado, watchlist e feedback
   ===================================================================== */
export class Filmes {
  constructor(db) { this.db = db; this.catalogo = new Catalogo(db); }

  ftDe = (id) => this.catalogo.feat.get(id) || null;

  /** Importa a exportação e grava no banco. Devolve o nome do usuário. */
  async importar(nome, buf, progresso) {
    if (!temChave()) throw erroFatal('Falta a chave do TMDB no .env do servidor (TMDB_API_KEY).');
    progresso('Lendo a exportação…');
    const D = lerExportacao(arquivosDoEnvio(nome, buf));
    const usuario = D.user || 'letterboxd';
    await resolver(this.db, [...D.films, ...D.wl], progresso);
    const ids = D.films.filter((f) => f.id).map((f) => f.id);
    await this.catalogo.carregar(ids, (p, d, t) => progresso(`Lendo direção, elenco e temas dos seus filmes: ${d} de ${t}`, p));
    emTransacao(this.db, () => {
      this.db.prepare('DELETE FROM registros WHERE midia = ? AND usuario = ?').run(MIDIA, usuario);
      const ins = this.db.prepare('INSERT OR REPLACE INTO registros (midia, usuario, obra, nota, favorito, curtido, status, data, extras) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
      const semId = [];
      for (const f of D.films) {
        const ft = f.id ? this.ftDe(f.id) : null;
        if (!ft) { semId.push({ k: f.k, n: f.n, y: f.y, r: f.r, l: f.l, fav: f.fav, d: f.d }); continue; }
        const obra = this.gravarObra(ft);
        ins.run(MIDIA, usuario, obra, f.r ? f.r / 5 : null, f.fav ? 1 : 0, f.l ? 1 : 0, 'completo', f.d || null, JSON.stringify({ tmdb: f.id, k: f.k, n: f.n, y: f.y, r: f.r, us: f.us }));
      }
      this.db.prepare('INSERT OR REPLACE INTO perfis (midia, usuario, dados, importado) VALUES (?, ?, ?, ?)').run(MIDIA, usuario,
        JSON.stringify({ display: D.display, wl: D.wl.map(({ k, n, y, id }) => ({ k, n, y, id })), semId }), Date.now());
    });
    return usuario;
  }

  gravarObra(ft) {
    return gravarObra(this.db, MIDIA, 'tmdb', ft.id, ft.t, ft.y, paraObra(ft));
  }

  usuarios() {
    return this.db.prepare('SELECT usuario, dados, importado FROM perfis WHERE midia = ? ORDER BY importado DESC').all(MIDIA)
      .map((p) => ({ usuario: p.usuario, nome: JSON.parse(p.dados).display, importado: p.importado }));
  }

  apagar(usuario) {
    emTransacao(this.db, () => {
      for (const t of ['registros', 'perfis', 'feedback']) this.db.prepare(`DELETE FROM ${t} WHERE midia = ? AND usuario = ?`).run(MIDIA, usuario);
    });
  }

  /** O que a página precisa para o perfil: o histórico no formato do recomendador antigo e os detalhes dos filmes. */
  async dados(usuario) {
    const p = this.db.prepare('SELECT dados, importado FROM perfis WHERE midia = ? AND usuario = ?').get(MIDIA, usuario);
    if (!p) return null;
    const extra = JSON.parse(p.dados);
    const regs = this.db.prepare('SELECT nota, favorito, curtido, data, extras FROM registros WHERE midia = ? AND usuario = ?').all(MIDIA, usuario);
    const films = regs.map((r) => { const x = JSON.parse(r.extras); return { k: x.k, n: x.n, y: x.y, r: x.r ?? null, l: !!r.curtido, fav: !!r.favorito, d: r.data || '', id: x.tmdb, us: x.us || [] }; });
    for (const s of extra.semId || []) films.push({ ...s, id: null, us: [] });
    const fb = this.feedback(usuario);
    await this.catalogo.carregar([...films.filter((f) => f.id).map((f) => f.id), ...Object.keys(fb.visto).map(Number), ...fb.nao, ...fb.mais]);
    return { user: usuario, display: extra.display, films, wl: extra.wl || [], at: p.importado };
  }

  /* ---------- feedback (Já vi, Mais assim, Não me interessa), guardado por usuário ---------- */
  feedback(usuario) {
    const fb = { visto: {}, mais: [], nao: [] };
    for (const r of this.db.prepare('SELECT obra, tipo, valor FROM feedback WHERE midia = ? AND usuario = ?').all(MIDIA, usuario)) {
      if (r.tipo === 'visto') fb.visto[r.obra] = r.valor; else if (r.tipo === 'mais') fb.mais.push(r.obra); else if (r.tipo === 'nao') fb.nao.push(r.obra);
    }
    return fb;
  }

  /** tipo: visto (valor = nota de 0,5 a 5 ou null), mais, nao; ligado = false tira. obra = id do TMDB. */
  marcar(usuario, tipo, id, ligado, valor = null) {
    if (!['visto', 'mais', 'nao'].includes(tipo)) throw new Error('Tipo de feedback desconhecido.');
    if (ligado) this.db.prepare('INSERT OR REPLACE INTO feedback (midia, usuario, obra, tipo, valor) VALUES (?, ?, ?, ?, ?)').run(MIDIA, usuario, id, tipo, valor);
    else this.db.prepare('DELETE FROM feedback WHERE midia = ? AND usuario = ? AND obra = ? AND tipo = ?').run(MIDIA, usuario, id, tipo);
  }

  limparFeedback(usuario) { this.db.prepare('DELETE FROM feedback WHERE midia = ? AND usuario = ?').run(MIDIA, usuario); }

  /* =====================================================================
     gosto: histórico → obras do motor (duplicatas e coletâneas juntadas)
     ===================================================================== */
  historico(D, fb, A) {
    const filmes = D.films.filter((f) => f.id && this.ftDe(f.id)).map((f) => ({ ...f, ft: this.ftDe(f.id) }));
    for (const [id, r] of Object.entries(fb.visto)) {
      const n = +id;
      if (filmes.some((f) => f.id === n) || !this.ftDe(n)) continue;
      const ft = this.ftDe(n);
      filmes.push({ k: 'fb' + n, n: ft.t, y: ft.y, id: n, r: r || null, l: false, fav: false, d: '', ft, doFeedback: true });
    }
    // duplicatas e coletâneas: mesmo diretor e um título começa com o outro; nunca sequências
    const porDiretor = new Map();
    for (const f of filmes) { const d = f.ft.dir?.[0]?.[0]; if (d) (porDiretor.get(d) || porDiretor.set(d, []).get(d)).push(f); }
    for (const grupo of porDiretor.values()) {
      if (grupo.length < 2) continue;
      grupo.sort((a, b) => nk(a.n).length - nk(b.n).length);
      for (let i = 0; i < grupo.length; i++) {
        const base = grupo[i]; if (base.dup) continue;
        const tb = nk(base.n); if (tb.length < 6) continue;
        for (let j = i + 1; j < grupo.length; j++) {
          const outro = grupo[j];
          if (outro.dup || !nk(outro.n).startsWith(tb)) continue;
          if (base.y && outro.y && Math.abs(base.y - outro.y) > 1) continue;
          if (base.ft.coll && outro.ft.coll && base.ft.coll[0] === outro.ft.coll[0]) continue;
          const sufixo = String(outro.n).slice(String(base.n).length).trim();
          if (/^[:\-–(]?\s*(\d|[ivx]+\b|part|chapter|vol)/i.test(sufixo) || /[²³]/.test(sufixo)) continue;
          outro.dup = base.id;
          if (outro.r && base.r) base.r = (base.r + outro.r) / 2; else base.r = base.r || outro.r;
          base.l = base.l || outro.l; base.fav = base.fav || outro.fav;
          (base.juntos = base.juntos || []).push(outro.n);
        }
      }
    }
    const obras = filmes.filter((f) => !f.dup);
    // Assistido sem nota (decisão de 15/12/2026): a nota pública do filme estima a sua, corrigida pela diferença
    // média entre as suas notas e as públicas (quem costuma dar mais que o público continua dando mais).
    const comparaveis = obras.filter((f) => f.r && f.ft.vc >= VOTOS_ESTIMATIVA);
    const desvioPublico = comparaveis.length >= 5 ? media(comparaveis.map((f) => G(f.r * 2) - G(f.ft.va))) : 0;
    for (const f of obras) {
      f.curtido = f.l; f.favorito = f.fav; f.estimada = false;
      if (f.r) f.gosto = G(f.r * 2);
      else if (f.ft.vc >= VOTOS_ESTIMATIVA && f.ft.va) { f.gosto = limitar(G(f.ft.va) + desvioPublico, 1); f.estimada = true; }
      else f.gosto = null;
    }
    return { filmes, desvioPublico, ...montarHistorico(obras, A, cfg) };
  }

  /* =====================================================================
     candidatos e porUsuarios: recomendações do TMDB das sementes (sinal de usuários parecidos),
     filmografias das pessoas e temas de maior peso
     ===================================================================== */
  async candidatos(M, excluir, fb, progresso) {
    const usados = M.usados, cat = this.catalogo;
    // sementes: favoritos e os de maior gosto (nota de verdade, curtido ou favorito; estimativa não vira semente)
    const favs = usados.filter((f) => f.fav);
    const resto = usados.filter((f) => !f.fav && f.rc > 0 && (!f.estimada || f.l)).sort((x, y) => y.rc - x.rc);
    const pos = [...favs, ...resto].slice(0, Math.max(N_POS, favs.length)).map((f) => ({ id: f.id, peso: Math.min(Math.max(f.rc, 0.02), PESO_MAX_SEMENTE), f }));
    for (const id of fb.mais) if (!pos.some((s) => s.id === id)) pos.push({ id, peso: M.desvio, f: { n: this.ftDe(id)?.t || '', id, mais: true } });
    const sementes = pos;
    const pool = new Map();
    const somar = (m, origem) => {
      if (!m || m.adult || excluir.has(m.id)) return null;
      let c = pool.get(m.id);
      if (!c) { c = { ...(m.t !== undefined ? m : compactarRec(m)), origens: new Set(), cf: 0, apoio: 0, deQuem: [] }; c.pop = c.vc; c.pronto = !!c.d; pool.set(m.id, c); }
      c.origens.add(origem); return c;
    };
    let feitas = 0;
    const total = sementes.length + N_PESSOAS + N_TEMAS;
    const passo = (msg) => progresso && progresso(msg, ++feitas / total);
    // filmes parecidos (TMDB /similar: gêneros e palavras-chave), não "quem viu também viu"
    await emParalelo(sementes, 20, async (s) => {
      const lista = await cat.lista('s:' + s.id, async () => {
        const d = await tmdb(`/movie/${s.id}/similar`, { page: 1 });
        return (d.results || []).filter((r) => !r.adult).map(compactarRec);
      });
      lista.forEach((m) => {
        const c = somar(m, 's'); if (!c) return;
        c.apoio++; c.deQuem.push(s.f);
      });
      passo('Procurando filmes parecidos com os de que você gostou');
    });
    const pessoas = [...M.est.autor.values(), ...M.est.elenco.values()].filter((x) => x.w > 0 && x.n >= 2).sort((x, y) => y.w - x.w).slice(0, N_PESSOAS);
    const ehElenco = new Set([...M.est.elenco.keys()]);
    await emParalelo(pessoas, 20, async (x) => {
      const id = x.chave.slice(1);
      const d = await cat.lista('p2:' + id, async () => {
        const r = await tmdb(`/person/${id}/movie_credits`);
        const slim = (m) => ({ ...compactarRec(m), or: m.order, j: m.job || '', dp: m.department || '', ch: m.character || '' });
        return { cast: (r.cast || []).map(slim), crew: (r.crew || []).map(slim) };
      });
      const lista = ehElenco.has(x.chave) && !M.est.autor.has(x.chave)
        ? d.cast.filter((m) => (m.or ?? 99) <= 8 && !/\b(self|himself|herself)\b/i.test(m.ch))
        : d.crew.filter((m) => ['Director', 'Screenplay', 'Writer', 'Producer', 'Original Music Composer', 'Director of Photography'].includes(m.j));
      lista.forEach((m) => somar(m, 'p'));
      passo('Juntando filmografias de quem você costuma gostar');
    });
    const temas = [...M.est.kw.values()].filter((x) => x.w > 0 && x.n >= 2).sort((x, y) => y.w - x.w).slice(0, N_TEMAS);
    await emParalelo(temas, 20, async (x) => {
      const lista = await cat.lista('k2:' + x.chave.slice(1), async () => {
        const d = await tmdb('/discover/movie', { with_keywords: x.chave.slice(1), sort_by: 'vote_count.desc', include_adult: 'false', page: 1 });
        return (d.results || []).map(compactarRec);
      });
      lista.forEach((m) => somar(m, 'k'));
      passo('Procurando filmes dos temas de que você gosta');
    });
    return { pool, sementes: { pos, neg: [] }, pessoas, temas };
  }

  /** Fonte para o motor comum. */
  fonte(titulosVistos = new Set()) {
    const porTitulo = (c) => [c.t, c.o].some((t) => t && [c.y, c.y - 1, c.y + 1].some((y) => titulosVistos.has(nk(t) + '|' + (y || ''))));
    return {
      cfg,
      candidatos: (M, excluir, fb, progresso) => this.candidatos(M, excluir, fb, progresso),
      resumoQualidade: (c) => qualidade(c.va, c.vc),
      carregarDetalhes: (ids, p) => this.catalogo.carregar(ids, p),
      ftDe: this.ftDe,
      popularidade: (ft) => ft.vc,
      completar: (c, ft) => { c.va = ft.va || c.va; c.vc = ft.vc || c.vc; c.pop = c.vc; c.g = ft.g.length ? ft.g : c.g; c.p = c.p || ft.p; c.rt = ft.rt; },
      // fora os curtas e os que batem pelo título e ano com um filme visto que não casou no TMDB
      aceitar: (c, ft, A) => (A.curtas || !ft.rt || ft.rt >= 40) && !porTitulo(c),
    };
  }

  /** Roda o motor para um usuário. Devolve as listas prontas para a página. */
  async recomendar(usuario, ajustes = {}, grupos = {}, progresso, opcoes = {}) {
    const A = { ...AJUSTES_PADRAO, ...ajustes };
    const D = opcoes.D || await this.dados(usuario);
    if (!D) throw new Error('Perfil não encontrado. Importe a exportação do Letterboxd de novo.');
    const fb = this.feedback(usuario);
    const hist = opcoes.hist || this.historico(D, fb, A);
    const wl = new Set(D.wl.filter((f) => f.id).map((f) => f.id));
    const vistos = opcoes.vistos || new Set([...D.films.filter((f) => f.id).map((f) => f.id), ...Object.keys(fb.visto).map(Number)]);
    const titulosVistos = new Set(D.films.filter((f) => !f.id).map((f) => f.k));
    const R = await rodarMotor({
      fonte: this.fonte(titulosVistos), hist, A, fb, vistos, grupos, progresso,
      excluirExtra: A.watchlist === 'excluir' && !opcoes.manterWatchlist ? [...wl] : [],
    });
    if (!opcoes.semPrimeiro) for (const k of Object.keys(R.listas)) R.listas[k] = await this.primeiroDaColecao(R.listas[k], vistos, fb);
    return { R, hist, D, wl, A };
  }

  /**
   * Franquia que você não começou entra pelo primeiro filme (decisão de 15/12/2026: nada de continuação na lista).
   * Um candidato que é continuação numa coleção do TMDB troca de lugar com o primeiro filme lançado dela; a nota
   * prevista continua a do candidato. Uma vez por coleção.
   */
  async primeiroDaColecao(lista, vistos, fb, topo = 80) {
    const out = [], colecoes = new Set();
    for (const [i, c] of lista.entries()) {
      const col = i < topo ? this.ftDe(c.id)?.coll?.[0] : null;
      if (!col) { out.push(c); continue; }
      if (colecoes.has(col)) continue;
      colecoes.add(col);
      const partes = await this.catalogo.lista('col:' + col, async () => {
        const d = await tmdb(`/collection/${col}`);
        return (d.parts || []).map(compactarRec);
      }).catch(() => []);
      const hoje = new Date().toISOString().slice(0, 10);
      const primeiro = partes.filter((p) => p.d && p.d <= hoje && !vistos.has(p.id) && !fb.nao.includes(p.id)).sort((a, b) => a.d.localeCompare(b.d))[0];
      if (!primeiro || primeiro.id === c.id) { out.push(c); continue; }
      out.push({ ...c, id: primeiro.id, t: primeiro.t, o: primeiro.o, d: primeiro.d, y: primeiro.y, p: primeiro.p || c.p, va: primeiro.va, vc: primeiro.vc, g: primeiro.g.length ? primeiro.g : c.g, primeiroDe: c.t });
    }
    return out;
  }
}

/**
 * continuacoes: os filmes das coleções do TMDB (franquias) das quais você viu algum e que ainda não viu.
 * Cada um diz depois (ou antes) de qual filme seu ele vem. Já lançados primeiro (mais novos no topo),
 * depois os anunciados (mais próximos primeiro).
 */
export async function continuacoes(filmes, usuario, progresso) {
  const D = await filmes.dados(usuario);
  if (!D) throw new Error('Perfil não encontrado.');
  const fb = filmes.feedback(usuario);
  const vistos = new Set([...D.films.filter((f) => f.id).map((f) => f.id), ...Object.keys(fb.visto).map(Number)]);
  const titulos = new Set(D.films.filter((f) => !f.id).map((f) => f.k));
  const colecoes = new Map();
  for (const id of vistos) { const ft = filmes.ftDe(id); if (ft?.coll) colecoes.set(ft.coll[0], ft.coll[1]); }
  const hoje = new Date().toISOString().slice(0, 10);
  const out = [];
  await emParalelo([...colecoes.keys()], 10, async (col) => {
    const partes = await filmes.catalogo.lista('col:' + col, async () => {
      const d = await tmdb(`/collection/${col}`);
      return (d.parts || []).map(compactarRec);
    });
    const ord = partes.slice().sort((a, b) => (a.d || '9999').localeCompare(b.d || '9999'));
    const meus = ord.filter((p) => vistos.has(p.id));
    for (const p of ord) {
      if (vistos.has(p.id) || fb.nao.includes(p.id)) continue;
      if ([p.t, p.o].some((t) => t && titulos.has(nk(t) + '|' + (p.y || '')))) continue;
      const antes = meus.filter((m) => (m.d || '') <= (p.d || '9999')).pop();
      const depois = meus.find((m) => (m.d || '') > (p.d || '9999'));
      out.push({ ...p, colecao: colecoes.get(col), depoisDe: antes?.t || null, antesDe: antes ? null : depois?.t || null, lancado: !!p.d && p.d <= hoje });
    }
  }, (pr, d, t) => progresso?.(`Lendo as coleções dos seus filmes: ${d} de ${t}`, pr));
  const lancados = out.filter((c) => c.lancado).sort((a, b) => b.d.localeCompare(a.d));
  const anunciados = out.filter((c) => !c.lancado).sort((a, b) => (a.d || '9999').localeCompare(b.d || '9999'));
  return { lancados, anunciados, colecoes: colecoes.size };
}

/** O adaptador de filmes no formato do contrato (src/adaptadores/contrato.js). */
export function adaptadorFilmes(filmes) {
  return {
    id: 'letterboxd-tmdb',
    midias: [MIDIA],
    importar: (nome, buf, progresso) => filmes.importar(nome, buf, progresso),
    resolver: (entradas, progresso) => resolver(filmes.db, entradas, progresso),
    metadados: async (id) => { const ft = await filmes.catalogo.detalhe(id); return ft ? paraObra(ft) : null; },
    candidatos: (M, excluir, fb, progresso) => filmes.candidatos(M, excluir, fb, progresso),
    gosto: (r) => r.r ? r.r / 5 : null,
    pesosPadrao: () => ({ grupos: GRUPOS, ajustes: AJUSTES_PADRAO }),
    continuacoes: (usuario, progresso) => continuacoes(filmes, usuario, progresso),
    filtrosExtras: [],
  };
}
