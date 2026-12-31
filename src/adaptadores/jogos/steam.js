/**
 * Jogos: as chamadas à Steam, à loja, ao SteamSpy e ao Wikidata, com o cache (no SQLite).
 *
 *   API da Steam   biblioteca, tempo total e das últimas 2 semanas, última partida, conquistas (com data e raridade)
 *   Loja           tags, empresas, franquia, categorias, lançamento, preço, idiomas e avaliações
 *   SteamSpy       tempo médio e mediano de cada jogo, um pedido por segundo
 *   Wikidata       séries e continuações
 *
 * A API não dá a data de aquisição nem o número de sessões. A chave fica só no .env do servidor (STEAM_API_KEY).
 */
import { chave } from '../../config.js';
import { lerCache, gravarCache } from '../../banco.js';
import { sleep, buscarComPrazo, emParalelo } from '../../util/comum.js';

const STEAM = 'https://api.steampowered.com';
const SPY = 'https://steamspy.com/api.php';
const WIKIDATA = 'https://query.wikidata.org/sparql';
const AGENTE = 'Recomendadores/0.1 (uso pessoal)';
const HORA = 3600, DIA = 24 * HORA;
const RE_ID64 = /^7656119\d{10}$/;
const PAGINAS_CATALOGO = 12;      // de 1.000 jogos: os mais populares da loja
const ORDEM_POPULARES = 30;       // a ordem da loja que melhor cobre os jogos muito jogados, inclusive os gratuitos (testadas 7)
const LOTE_CONQUISTAS = 100;      // jogos por pedido na varredura das conquistas
const PORTUGUES = 22;             // português do Brasil, nos idiomas da loja
/** Itens da biblioteca que não são jogos. */
export const RUIDO = /soundtrack|\bost\b|\bdemo\b|playtest|dedicated server|\bsdk\b|artbook|wallpaper engine|public testing|\bprologue\b|\bbenchmark\b/i;

export const erro = (status, msg) => Object.assign(new Error(msg), { status });

/* ---------------------------------------------------------------- http */

/** Devolve { status, dados }. Repete em 429 e 5xx, como no antigo. */
export async function baixarJson(url, { tentativas = 3, prazo = 20000, rotulo = '' } = {}) {
  for (let i = 0; i < tentativas; i++) {
    let r;
    try {
      r = await buscarComPrazo(url, prazo, { headers: { 'user-agent': AGENTE, accept: 'application/json' } });
    } catch {
      console.warn(`${rotulo}: sem resposta`);
      if (i < tentativas - 1) { await sleep(2000); continue; }
      throw erro(502, `${rotulo.split(' ')[0] || 'A fonte'} não respondeu a tempo. Tente de novo em alguns minutos.`);
    }
    if ([429, 500, 502, 503, 504].includes(r.status) && i < tentativas - 1) { await sleep(2000 + i * 3000); continue; }
    const texto = await r.text();
    let dados = null;
    try { dados = JSON.parse(texto); } catch { /* HTML ou vazio */ }
    return { status: r.status, dados };
  }
  throw erro(502, 'A Steam não respondeu. Tente de novo em alguns minutos.');
}

export async function steam(caminho, params, precisaChave = true) {
  const p = new URLSearchParams(params);
  if (precisaChave) {
    const k = chave('steam').trim();
    if (!k) throw erro(401, 'Falta a chave da API da Steam no .env do servidor (STEAM_API_KEY).');
    p.set('key', k);
  }
  const { status, dados } = await baixarJson(`${STEAM}${caminho}?${p}`, { rotulo: 'steam ' + caminho.split('/')[2] });
  // Chave ruim: 403 com página HTML. Perfil privado: 403 com JSON.
  if ((status === 401 || status === 403) && precisaChave && dados === null) throw erro(403, 'A Steam recusou a chave do .env. Confira se ela foi copiada inteira ou gere outra.');
  return { status, dados };
}

/* O SteamSpy pede no máximo 1 pedido por segundo: cada pedido reserva o seu horário de saída. */
let proximoSpy = 0;
async function spy(params) {
  const agora = Date.now(), saida = Math.max(agora, proximoSpy);
  proximoSpy = saida + 1100;
  if (saida > agora) await sleep(saida - agora);
  const { status, dados } = await baixarJson(`${SPY}?${new URLSearchParams(params)}`, { tentativas: 2, prazo: 15000, rotulo: 'steamspy ' + params.request });
  if (status !== 200 || !dados || typeof dados !== 'object' || Array.isArray(dados)) throw erro(502, 'O SteamSpy não respondeu. Tente de novo em alguns minutos.');
  return dados;
}

/* ---------------------------------------------------------------- nome base, para juntar edições do mesmo jogo */
const RE_EDICAO = /\b(special|definitive|enhanced|anniversary|legendary|complete|ultimate|deluxe|royal|gold|premium|director'?s cut|game of the year|goty|remastered|remaster|remake|redux|hd|vr|legacy|classic|edition|collection|bundle|\d+(st|nd|rd|th) anniversary)\b/g;

/** 'The Elder Scrolls V: Skyrim Special Edition' → 'the elder scrolls v skyrim'. */
export function nomeBase(nome) {
  let n = String(nome || '').toLowerCase().replace(/[™®©]/g, '');
  n = n.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(RE_EDICAO, ' ');
  return n.replace(/\s+/g, ' ').trim();
}

/** O que pedir da ficha de cada jogo. Nomes em inglês (a chave das tags), descrição na língua do contexto. */
export const CONTEXTO = { language: 'brazilian', country_code: 'BR', steam_realm: 1 };
const FICHA = { include_tag_count: 20, include_reviews: true, include_basic_info: true, include_release: true, include_platforms: true, include_supported_languages: true, include_assets: true };

const q = (b) => b?.value?.split('/').pop() || null;

export class Steam {
  constructor(db) {
    this.db = db;
    this.tags = {}; this.fichas = new Map(); this.populares = null; this.popularesEm = 0;
  }
  cache(cat, k) { return lerCache(this.db, `steam:${cat}:${k}`); }
  guardar(cat, k, v, seg) { gravarCache(this.db, `steam:${cat}:${k}`, v, seg); }
  apagar(cat, k) { this.db.prepare('DELETE FROM cache WHERE chave = ?').run(`steam:${cat}:${k}`); }

  /** Consulta SPARQL ao Wikidata, com cache de 7 dias pela chave dada. */
  async sparql(chaveCache, consulta, linha) {
    const c = this.cache('wd', chaveCache);
    if (c !== undefined) return c;
    const { status, dados } = await baixarJson(`${WIKIDATA}?${new URLSearchParams({ query: consulta, format: 'json' })}`, { tentativas: 2, prazo: 60000, rotulo: 'wikidata' });
    if (status !== 200) throw erro(502, 'O Wikidata não respondeu. Tente de novo em alguns minutos.');
    const linhas = (dados?.results?.bindings || []).map(linha);
    this.guardar('wd', chaveCache, linhas, 7 * DIA);
    return linhas;
  }

  async resolver(entrada) {
    entrada = String(entrada || '').trim().replace(/\/+$/, '');
    if (!entrada) throw erro(400, 'Digite o link do perfil, o nome personalizado ou o SteamID64.');
    let m = entrada.match(/\/profiles\/(\d{17})/);
    if (m) return { steamid: m[1] };
    if (RE_ID64.test(entrada)) return { steamid: entrada };
    m = entrada.match(/\/id\/([^/?#]+)/);
    const nome = m ? m[1] : entrada;
    const c = this.cache('vanity', nome.toLowerCase());
    if (c) return c;
    const { dados } = await steam('/ISteamUser/ResolveVanityURL/v1/', { vanityurl: nome });
    const r = dados?.response || {};
    if (r.success !== 1) throw erro(404, `Não achei o perfil "${nome}". Use o link completo do perfil, por exemplo steamcommunity.com/id/seunome.`);
    const res = { steamid: r.steamid };
    this.guardar('vanity', nome.toLowerCase(), res, 30 * DIA);
    return res;
  }

  async resumo(sid) {
    const { dados } = await steam('/ISteamUser/GetPlayerSummaries/v2/', { steamids: sid });
    const p = dados?.response?.players?.[0];
    if (!p) throw erro(404, 'Esse perfil não existe.');
    return { nome: p.personaname || '', avatar: p.avatarfull || '', link: p.profileurl || '', publico: p.communityvisibilitystate === 3 };
  }

  /** A biblioteca: [{ id, nome, min, min2 (últimas 2 semanas), ultimo (0 = a Steam não informou), icone, familia }]. */
  async jogos(sid, fresco) {
    if (!fresco) { const c = this.cache('biblioteca', sid); if (c) return c; }
    const { dados } = await steam('/IPlayerService/GetOwnedGames/v1/', { steamid: sid, include_appinfo: 1, include_played_free_games: 1 });
    const r = dados?.response || {};
    if (!r.games) throw erro(403, 'A Steam não mostrou os jogos. Deixe "Detalhes de jogos" como Público em Perfil > Editar perfil > Configurações de privacidade.');
    const jogo = (g) => ({ id: g.appid, nome: g.name || `App ${g.appid}`, min: g.playtime_forever || 0, min2: g.playtime_2weeks || 0, icone: g.img_icon_url || '', ultimo: g.rtime_last_played > 365 * DIA ? g.rtime_last_played : 0 });
    const jogos = r.games.map(jogo);
    jogos.push(...await this.jogosFamilia(sid, new Set(jogos.map((j) => j.id)), jogo));
    const res = { jogos };
    this.guardar('biblioteca', sid, res, 30 * 60);
    return res;
  }

  /* A lista da família só sai por uma API que exige a sessão logada. Com a chave dá para pegar os jogos emprestados
     de três jeitos: os das últimas duas semanas, os que têm conquista feita (a varredura) e os que a pessoa inclui. */
  lerFamilia(sid) { return this.cache('familia', sid) || []; }
  salvarFamilia(sid, texto) {
    const ids = [];
    for (const m of String(texto || '').matchAll(/(?:app\/)?(\d{2,8})/g)) { const n = +m[1]; if (!ids.includes(n)) ids.push(n); }
    this.guardar('familia', sid, ids.slice(0, 300), 3650 * DIA);
    this.guardar('familia-fora', sid, (this.cache('familia-fora', sid) || []).filter((i) => !ids.includes(i)), 3650 * DIA);
    this.apagar('biblioteca', sid);
    return { ids: ids.slice(0, 300) };
  }
  /** "Não joguei este": sai da lista e a varredura não o traz de volta. */
  tirarDaFamilia(sid, id) {
    this.guardar('familia', sid, this.lerFamilia(sid).filter((i) => i !== id), 3650 * DIA);
    this.guardar('familia-fora', sid, [...new Set([...(this.cache('familia-fora', sid) || []), id])], 3650 * DIA);
    this.apagar('biblioteca', sid);
  }
  /** Quando foi a última varredura e quantos jogos ela achou, ou null. */
  varredura(sid) { const v = this.cache('varredura', sid); return v ? { quando: v.quando, achados: v.ids.length, testados: v.testados } : null; }

  async jogosFamilia(sid, possuidos, jogo) {
    const extras = new Map(), fora = new Set(this.cache('familia-fora', sid) || []);
    const { dados } = await steam('/IPlayerService/GetRecentlyPlayedGames/v1/', { steamid: sid, count: 0 });
    for (const g of dados?.response?.games || []) if (!possuidos.has(g.appid) && !fora.has(g.appid)) extras.set(g.appid, { ...jogo(g), familia: 'recente' });
    const incluir = (ids, como) => { for (const i of ids) if (!possuidos.has(i) && !extras.has(i) && !fora.has(i)) extras.set(i, { id: i, nome: '', min: 0, min2: 0, icone: '', ultimo: 0, familia: como }); };
    incluir(this.lerFamilia(sid), 'manual');
    incluir(this.cache('varredura', sid)?.ids || [], 'conquistas');
    const semNome = [...extras.values()].filter((j) => !j.nome);
    if (semNome.length) { const d = await this.detalhes(semNome.map((j) => j.id)); for (const j of semNome) j.nome = d.get(j.id)?.n || `App ${j.id}`; }
    return [...extras.values()];
  }

  /**
   * Procura conquistas feitas em jogos fora da biblioteca, 100 por pedido: os jogados pela Família Steam. Também
   * aparecem os devolvidos e os de fim de semana grátis; jogo sem nenhuma conquista feita não tem como aparecer.
   */
  async varrerConquistas(sid, ids, progresso) {
    const { dados } = await steam('/IPlayerService/GetOwnedGames/v1/', { steamid: sid, include_played_free_games: 1 });
    const possuidos = new Set((dados?.response?.games || []).map((g) => g.appid));
    const alvo = ids.filter((i) => !possuidos.has(i)), lotes = [], achados = new Set();
    for (let i = 0; i < alvo.length; i += LOTE_CONQUISTAS) lotes.push(alvo.slice(i, i + LOTE_CONQUISTAS));
    let falhas = 0;
    await emParalelo(lotes, 8, async (lote) => {
      const params = { steamid: sid, language: 'english', max_achievements: 1 };
      lote.forEach((x, i) => { params[`appids[${i}]`] = x; });
      const r = await steam('/IPlayerService/GetTopAchievementsForGames/v1/', params).catch(() => null);
      if (r?.status !== 200) { falhas++; return; }
      for (const g of r.dados?.response?.games || []) if (g.achievements?.length) achados.add(g.appid);
    }, (p, d) => progresso?.(`Procurando conquistas em jogos fora da biblioteca: ${Math.min(d * LOTE_CONQUISTAS, alvo.length)} de ${alvo.length}`, p));
    if (falhas > lotes.length / 4) throw erro(502, 'A Steam recusou parte das consultas. Tente de novo em alguns minutos.');
    if (falhas) for (const i of this.cache('varredura', sid)?.ids || []) achados.add(i);   // incompleta: o que já se sabia fica
    this.guardar('varredura', sid, { ids: [...achados], testados: alvo.length, quando: Date.now() }, 3650 * DIA);
    this.apagar('biblioteca', sid);
    return { achados: achados.size, testados: alvo.length };
  }

  async globais(appid) {
    const c = this.cache('globais', appid);
    if (c !== undefined) return c;
    const { dados } = await steam('/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/', { gameid: appid }, false);
    const res = {};
    for (const a of dados?.achievementpercentages?.achievements || []) { const p = parseFloat(a.percent); if (a.name && Number.isFinite(p)) res[a.name] = p; }
    this.guardar('globais', appid, res, 30 * DIA);
    return res;
  }

  /** { tem, total, lista: [{ f: feita, p: % dos jogadores que têm, t: quando }] }. familia: o jogo não está na conta. */
  async conquistas(sid, appid, fresco, familia) {
    const k = `${sid}-${appid}`;
    if (!fresco) { const c = this.cache('conquistas2', k); if (c) return c; }
    const { status, dados } = await steam('/ISteamUserStats/GetPlayerAchievements/v1/', { steamid: sid, appid });
    const ps = dados?.playerstats || {}, lista = ps.achievements;
    let res = { tem: false };
    if (status === 200 && lista?.length) {
      const glob = await this.globais(appid);
      res = { tem: true, total: lista.length, lista: lista.map((a) => ({ f: a.achieved || 0, p: glob[a.apiname] ?? null, t: a.achieved ? a.unlocktime || 0 : 0 })) };
    } else if (familia) {
      // muitos jogos fora da conta respondem "perfil privado" aqui, mas a consulta da varredura traz as feitas (sem data)
      const r = await steam('/IPlayerService/GetTopAchievementsForGames/v1/', { steamid: sid, language: 'english', max_achievements: 1000, 'appids[0]': appid });
      const g = r.dados?.response?.games?.[0], feitas = g?.achievements || [];
      if (feitas.length) res = { tem: true, total: g.total_achievements, lista: Array.from({ length: Math.max(g.total_achievements, feitas.length) }, (_, i) => feitas[i] ? { f: 1, p: parseFloat(feitas[i].player_percent_unlocked) || null, t: 0 } : { f: 0, p: null, t: 0 }) };
    } else if (/not public/i.test(ps.error || '')) throw erro(403, 'As conquistas estão privadas. Deixe "Detalhes de jogos" como Público.');
    this.guardar('conquistas2', k, res, 6 * HORA);
    return res;
  }

  /** Tempo de jogo dos outros jogadores: { media, mediana }, em minutos. */
  async tempos(appid) {
    const c = this.cache('tempos', appid);
    if (c) return c;
    const antigo = this.cache('spy', appid);      // guardado antes de 23/12/2026
    const d = antigo || await spy({ request: 'appdetails', appid });
    const res = { media: d.media ?? d.average_forever ?? 0, mediana: d.mediana ?? d.median_forever ?? 0 };
    this.guardar('tempos', appid, res, 30 * DIA);
    return res;
  }

  /** Nomes das tags da loja (id → nome). O inglês é a chave em todo o projeto; o português é só para mostrar. */
  async nomesTags(lingua = 'english') {
    if (this.tags[lingua]) return this.tags[lingua];
    let c = this.cache('geral', 'taglist-' + lingua);
    if (!c) {
      const { dados } = await steam('/IStoreService/GetTagList/v1/', { language: lingua });
      c = Object.fromEntries((dados?.response?.tags || []).filter((t) => t.tagid && t.name).map((t) => [String(t.tagid), t.name]));
      if (!Object.keys(c).length) throw erro(502, 'A Steam não mandou a lista de tags. Tente de novo em alguns minutos.');
      this.guardar('geral', 'taglist-' + lingua, c, 30 * DIA);
    }
    return this.tags[lingua] = c;
  }
  /** Tag em inglês → em português. */
  async tagsEmPortugues() {
    const [en, pt] = await Promise.all([this.nomesTags(), this.nomesTags('brazilian')]);
    return Object.fromEntries(Object.entries(en).map(([id, n]) => [n, pt[id] || n]));
  }

  /** Item da loja no formato do motor (motor.js), só com o que é usado. null se não é um jogo com ficha. */
  async lerItem(it) {
    const nomes = await this.nomesTags(), b = it.basic_info || {}, r = it.reviews?.summary_filtered || {}, preco = it.best_purchase_option;
    if (!it.appid || !it.name) return null;
    const n = r.review_count || 0, pos = Math.round(n * (r.percent_positive || 0) / 100), lista = (l) => (l || []).map((x) => x.name).filter(Boolean);
    return {
      id: it.appid, n: it.name, tags: Object.fromEntries((it.tags || []).filter((t) => nomes[t.tagid]).map((t) => [nomes[t.tagid], t.weight || 1])),
      cat: it.categories?.supported_player_categoryids || [], dev: lista(b.developers), pub: lista(b.publishers), fr: lista(b.franchises),
      pos, neg: n - pos, d: it.release?.original_release_date || it.release?.steam_release_date || 0, desc: b.short_description || '',
      plat: ['windows', 'mac', 'steamos_linux'].filter((x) => it.platforms?.[x]), pt: (it.supported_languages || []).some((l) => l.elanguage === PORTUGUES && l.supported),
      preco: it.is_free ? 'Gratuito' : preco?.formatted_final_price || '', desconto: preco?.discount_pct || 0,
      adulto: (it.content_descriptorids || []).some((x) => x === 3 || x === 4),
      ...(it.assets?.header ? { img: it.assets.asset_url_format.replace('${FILENAME}', it.assets.header) } : {}),
    };
  }

  /** Os jogos mais populares da loja, com a ficha completa. Renovado a cada 7 dias (uns 10 segundos). */
  async catalogo(progresso) {
    if (this.populares && Date.now() - this.popularesEm < 6 * HORA * 1000) return this.populares;
    await this.nomesTags();
    const paginas = [];
    await emParalelo(Array.from({ length: PAGINAS_CATALOGO }, (_, i) => i), 4, async (p) => {
      let c = this.cache('catalogo', p);
      if (!c) {
        const entrada = { query: { start: p * 1000, count: 1000, sort: ORDEM_POPULARES, filters: { released_only: true, type_filters: { include_games: true } } }, context: CONTEXTO, data_request: FICHA };
        const { status, dados } = await steam('/IStoreQueryService/Query/v1/', { input_json: JSON.stringify(entrada) });
        c = status === 200 ? (await Promise.all((dados?.response?.store_items || []).map((it) => this.lerItem(it)))).filter(Boolean) : [];
        if (c.length) this.guardar('catalogo', p, c, 7 * DIA);
      }
      paginas[p] = c;
    }, (p) => progresso?.('Lendo os jogos mais populares da loja', p));
    const lista = paginas.flat().filter(Boolean);
    if (!lista.length) throw erro(502, 'A loja da Steam não respondeu. Tente de novo em alguns minutos.');
    this.populares = new Map(lista.map((j) => [j.id, j])); this.popularesEm = Date.now();
    return this.populares;
  }

  /** A ficha de cada jogo: Map(id → jogo). Os que não estão no catálogo são pedidos à loja, 50 por vez. */
  async detalhes(ids, progresso) {
    const res = new Map(), faltam = [], cat = this.populares;
    for (const i of new Set(ids)) {
      const j = cat?.get(i) || this.fichas.get(i) || this.cache('ficha', i);
      if (j) { res.set(i, j); this.fichas.set(i, j); } else if (j === undefined) faltam.push(i);
    }
    const lotes = [];
    for (let k = 0; k < faltam.length; k += 50) lotes.push(faltam.slice(k, k + 50));
    if (lotes.length) await this.nomesTags();
    await emParalelo(lotes, 4, async (lote) => {
      const entrada = { ids: lote.map((appid) => ({ appid })), context: CONTEXTO, data_request: FICHA };
      const { status, dados } = await steam('/IStoreBrowseService/GetItems/v1/', { input_json: JSON.stringify(entrada) });
      if (status !== 200) return;
      const vieram = new Map();
      for (const it of dados?.response?.store_items || []) { const j = await this.lerItem(it); if (j) vieram.set(j.id, j); }
      for (const i of lote) { const j = vieram.get(i) || null; this.guardar('ficha', i, j, (j ? 30 : 7) * DIA); if (j) { this.fichas.set(i, j); res.set(i, j); } }
    }, (p) => progresso?.('Lendo as fichas dos jogos na loja', p));
    return res;
  }

  /** Os que a loja marca como DLC (tipo 4). Falha da loja não esconde nada: só não separa. */
  async dlcs(ids) {
    const res = new Set(), faltam = [];
    for (const i of new Set(ids)) { const v = this.cache('dlc', i); if (v === undefined) faltam.push(i); else if (v) res.add(i); }
    for (let k = 0; k < faltam.length; k += 100) {
      const lote = faltam.slice(k, k + 100);
      try {
        const { status, dados } = await steam('/IStoreBrowseService/GetItems/v1/', { input_json: JSON.stringify({ ids: lote.map((appid) => ({ appid })), context: CONTEXTO, data_request: { include_basic_info: true } }) });
        if (status !== 200) continue;
        for (const it of dados?.response?.store_items || []) if (it.appid) { this.guardar('dlc', it.appid, it.type === 4 ? 1 : 0, 90 * DIA); if (it.type === 4) res.add(it.appid); }
      } catch { /* sem a loja, segue sem separar */ }
    }
    return res;
  }

  async wishlist(sid, fresco) {
    if (!fresco) { const c = this.cache('wishlist', sid); if (c) return c; }
    let r;
    try { r = await steam('/IWishlistService/GetWishlist/v1/', { steamid: sid }); } catch { return { ids: [], aviso: 'Não consegui ler a lista de desejos.' }; }
    if (r.status !== 200) return { ids: [], aviso: 'A lista de desejos está privada ou vazia.' };
    const res = { ids: (r.dados?.response?.items || []).filter((i) => i.appid).map((i) => i.appid) };
    this.guardar('wishlist', sid, res, HORA);
    return res;
  }

  /**
   * Continuações (decisão de 15/12/2026: só pelo Wikidata). Para os jogos que você jogou, acha o item do Wikidata
   * pelo id da Steam (P1733) e pega a série (P179) e o jogo seguinte (P156). Mostra os jogos da série que estão na
   * Steam e que você não tem, cada um dizendo depois (ou antes) de qual jogo seu ele vem.
   * jogados: [{ id, nome }] (os jogados, com o tempo maior primeiro); possuidos: todos os ids da biblioteca.
   */
  async continuacoes(jogados, possuidos, nomesPossuidos = []) {
    const meus = new Map(jogados.map((j) => [String(j.id), j.nome]));
    const interesse = new Map(jogados.map((j) => [j.nome, j.interesse?.valor || 0]));
    const ids = [...meus.keys()].slice(0, 600);
    // 1. item do Wikidata de cada jogo seu (P1733), a série (P179) e o jogo seguinte (P156)
    const meusItens = [];
    for (let i = 0; i < ids.length; i += 150) {
      const lote = ids.slice(i, i + 150);
      const linhas = await this.sparql('wd1:' + lote.slice().sort().join(','), `SELECT ?app ?item ?serie ?seg WHERE {
  VALUES ?app { ${lote.map((x) => `"${x}"`).join(' ')} }
  ?item wdt:P1733 ?app .
  OPTIONAL { ?item wdt:P179 ?serie . }
  OPTIONAL { ?item wdt:P156 ?seg . }
}`, (b) => ({ app: b.app?.value, item: q(b.item), serie: q(b.serie), seg: q(b.seg) }));
      meusItens.push(...linhas);
    }
    const series = [...new Set(meusItens.map((l) => l.serie).filter(Boolean))];
    const seguintes = [...new Set(meusItens.map((l) => l.seg).filter(Boolean))];
    // 2. membros de cada série (e os jogos seguintes) que estão na Steam, com a data de lançamento
    const membros = [];
    const alvos = [...series.map((x) => ['s', x]), ...seguintes.map((x) => ['g', x])];
    for (let i = 0; i < alvos.length; i += 40) {
      const lote = alvos.slice(i, i + 40);
      const ss = lote.filter(([t]) => t === 's').map(([, x]) => 'wd:' + x).join(' ');
      const gs = lote.filter(([t]) => t === 'g').map(([, x]) => 'wd:' + x).join(' ');
      const linhas = await this.sparql('wd2:' + lote.map(([t, x]) => t + x).sort().join(','), `SELECT ?serie ?serieLabel ?outro ?outroLabel ?outroApp ?data WHERE {
  { VALUES ?serie { ${ss || 'wd:Q0'} } ?outro wdt:P179 ?serie . }
  UNION { VALUES ?outro { ${gs || 'wd:Q0'} } }
  ?outro wdt:P1733 ?outroApp .
  OPTIONAL { ?outro wdt:P577 ?data . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "pt-br,pt,en". }
}`, (b) => ({ serie: q(b.serie), serieNome: b.serieLabel?.value || '', outro: q(b.outro), outroNome: b.outroLabel?.value || '', outroApp: b.outroApp?.value, data: (b.data?.value || '').slice(0, 10) }));
      membros.push(...linhas);
    }
    // por obra (item do Wikidata): a data mais antiga, os apps da Steam e as séries
    const obras = new Map();
    for (const l of membros) {
      let o = obras.get(l.outro);
      if (!o) { o = { item: l.outro, nome: l.outroNome, apps: new Set(), data: '', series: new Map() }; obras.set(l.outro, o); }
      o.apps.add(+l.outroApp);
      if (l.data && (!o.data || l.data < o.data)) o.data = l.data;
      if (l.serie) o.series.set(l.serie, /^Q\d+$/.test(l.serieNome) ? '' : l.serieNome);
    }
    const segueDe = new Map();      // item seguinte → nome do seu jogo de que ele é continuação
    for (const l of meusItens) if (l.seg) segueDe.set(l.seg, meus.get(l.app));
    // os seus jogos com data e séries, para dizer depois de qual cada um vem
    const minhas = [];
    const meuItem = new Map(meusItens.map((l) => [l.item, l.app]));
    for (const o of obras.values()) if (meuItem.has(o.item) || [...o.apps].some((a) => meus.has(String(a)))) minhas.push({ nome: meus.get([...o.apps].map(String).find((a) => meus.has(a))) || o.nome, data: o.data, series: o.series });
    const basesPossuidas = new Set(nomesPossuidos.map(nomeBase).filter((b) => b.length >= 4));
    const hoje = new Date().toISOString().slice(0, 10);
    const out = [];
    for (const o of obras.values()) {
      if ([...o.apps].some((a) => possuidos.has(a)) || meuItem.has(o.item)) continue;
      if (basesPossuidas.has(nomeBase(o.nome))) continue;           // outra edição de um jogo seu
      const appid = Math.min(...o.apps);
      const daSerie = minhas.filter((m) => m.data && [...o.series.keys()].some((x) => m.series.has(x)));
      const antes = daSerie.filter((m) => m.data <= (o.data || '9999')).sort((a, b) => a.data.localeCompare(b.data)).pop();
      const depois = daSerie.filter((m) => m.data > (o.data || '9999')).sort((a, b) => a.data.localeCompare(b.data))[0];
      const segue = segueDe.get(o.item);
      // o quanto você se dedicou à série: o seu jogo dela com mais interesse (a página ordena por isto)
      const favorito = [...daSerie.map((m) => m.nome), segue].filter(Boolean).map((n) => [n, interesse.get(n) || 0]).sort((a, b) => b[1] - a[1])[0];
      out.push({
        id: appid, nome: o.nome, data: o.data || null, serie: [...o.series.values()].find(Boolean) || null,
        depoisDe: segue || antes?.nome || null, antesDe: (segue || antes) ? null : depois?.nome || null,
        gosto: favorito?.[1] || 0, favorito: favorito?.[0] || null, chave: [...o.series.keys()].sort()[0] || o.item,
        lancado: !!o.data && o.data <= hoje,
      });
    }
    // nomes e avaliações da loja (o rótulo do Wikidata pode faltar ou estar em outra língua)
    const [fichas, dlc] = await Promise.all([this.detalhes(out.map((c) => c.id)), this.dlcs(out.map((c) => c.id))]);
    for (const c of out) { const f = fichas.get(c.id); if (f) { c.nome = f.n; if (f.img) c.img = f.img; } c.pos = f?.pos || 0; c.neg = f?.neg || 0; c.saiuDaLoja = !!f && !f.preco; }
    const lancados = out.filter((c) => c.lancado && !c.saiuDaLoja && !dlc.has(c.id)).sort((a, b) => b.data.localeCompare(a.data));
    const anunciados = out.filter((c) => !c.lancado && !dlc.has(c.id)).sort((a, b) => (a.data || '9999').localeCompare(b.data || '9999'));
    return { lancados, anunciados, series: series.length };
  }
}
