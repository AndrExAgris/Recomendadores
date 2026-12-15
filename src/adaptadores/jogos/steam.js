/**
 * Jogos: Steam e SteamSpy chamados pelo servidor (porte do servidor.py do recomendador-steam antigo, repositório
 * Projetos). O gosto e a pontuação continuam na página (web/jogos/app.js), como no antigo; aqui ficam as chamadas,
 * o cache (no SQLite, com as mesmas validades) e as continuações pelo Wikidata (novas, 15/12/2026).
 *
 * Da Steam vêm biblioteca, conquistas, tags e avaliações; do SteamSpy, o tempo médio de jogo e os jogos por tag.
 * A chave da Steam fica só no .env do servidor (STEAM_API_KEY).
 */
import { chave } from '../../config.js';
import { lerCache, gravarCache } from '../../banco.js';
import { sleep, buscarComPrazo, emParalelo } from '../../util/comum.js';

const STEAM = 'https://api.steampowered.com';
const SPY = 'https://steamspy.com/api.php';
const LOJA_BUSCA = 'https://store.steampowered.com/api/storesearch/';
const WIKIDATA = 'https://query.wikidata.org/sparql';
const AGENTE = 'Recomendadores/0.1 (uso pessoal)';
const HORA = 3600, DIA = 24 * HORA;
const RE_ID64 = /^7656119\d{10}$/;
const PAGINAS_SPY = 6;

export const erro = (status, msg) => Object.assign(new Error(msg), { status });

/* ---------------------------------------------------------------- http */

/** Devolve { status, dados }. Repete em 429 e 5xx, como no antigo. */
async function baixarJson(url, { tentativas = 3, prazo = 20000, rotulo = '' } = {}) {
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

async function steam(caminho, params, precisaChave = true) {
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

/* ---------------------------------------------------------------- Steam Family: nome base e catálogo de versões */
const RE_EDICAO = /\b(special|definitive|enhanced|anniversary|legendary|complete|ultimate|deluxe|royal|gold|premium|director'?s cut|game of the year|goty|remastered|remaster|remake|redux|hd|vr|legacy|classic|edition|collection|bundle|\d+(st|nd|rd|th) anniversary)\b/g;

/** 'The Elder Scrolls V: Skyrim Special Edition' → 'the elder scrolls v skyrim'. */
export function nomeBase(nome) {
  let n = String(nome || '').toLowerCase().replace(/[™®©]/g, '');
  n = n.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(RE_EDICAO, ' ');
  return n.replace(/\s+/g, ' ').trim();
}

const q = (b) => b?.value?.split('/').pop() || null;

export class Jogos {
  constructor(db) {
    this.db = db;
    this.indice = null; this.indiceQuando = 0;
    this.nomesTags = null;
  }
  cache(cat, k, seg) { return lerCache(this.db, `steam:${cat}:${k}`); }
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

  estado() { return { chave: chave('steam').trim().length > 0 }; }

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

  async jogos(sid, fresco) {
    if (!fresco) { const c = this.cache('jogos', sid); if (c) return c; }
    const { dados } = await steam('/IPlayerService/GetOwnedGames/v1/', { steamid: sid, include_appinfo: 1, include_played_free_games: 1 });
    const r = dados?.response || {};
    if (!r.games) throw erro(403, 'A Steam não mostrou os jogos. Deixe "Detalhes de jogos" como Público em Perfil > Editar perfil > Configurações de privacidade.');
    const jogos = r.games.map((g) => ({ id: g.appid, nome: g.name || `App ${g.appid}`, min: g.playtime_forever || 0, icone: g.img_icon_url || '', ultimo: g.rtime_last_played || 0 }));
    jogos.push(...await this.jogosFamilia(sid, new Set(jogos.map((j) => j.id))));
    const res = { jogos };
    this.guardar('jogos', sid, res, 30 * 60);
    return res;
  }

  /* A biblioteca compartilhada da família só sai por uma API que exige a sessão logada. Com a chave dá para pegar
     os jogos das últimas duas semanas (incluem os emprestados) e as conquistas de qualquer jogo. Os mais antigos
     entram por uma lista que a pessoa preenche. */
  lerFamilia(sid) { return this.cache('familia', String(sid).replace(/\D/g, '')) || []; }
  salvarFamilia(sid, texto) {
    sid = String(sid || '');
    if (!/^\d{17}$/.test(sid)) throw erro(400, 'Carregue o perfil antes de salvar os jogos do Steam Family.');
    const ids = [];
    for (const m of String(texto || '').matchAll(/(?:app\/)?(\d{2,8})/g)) { const n = +m[1]; if (!ids.includes(n)) ids.push(n); }
    this.guardar('familia', sid, ids.slice(0, 300), 3650 * DIA);
    this.apagar('jogos', sid);
    return { ids: ids.slice(0, 300) };
  }

  async jogosFamilia(sid, possuidos) {
    const extras = new Map();
    const { dados } = await steam('/IPlayerService/GetRecentlyPlayedGames/v1/', { steamid: sid, count: 0 });
    for (const g of dados?.response?.games || []) {
      if (possuidos.has(g.appid)) continue;
      extras.set(g.appid, { id: g.appid, nome: g.name || `App ${g.appid}`, min: g.playtime_forever || 0, icone: g.img_icon_url || '', ultimo: 0, familia: true });
    }
    const manuais = this.lerFamilia(sid).filter((i) => !possuidos.has(i) && !extras.has(i));
    if (manuais.length) {
      const itens = await this.itens(manuais);
      for (const i of manuais) extras.set(i, { id: i, nome: itens[i]?.nome || `App ${i}`, min: 0, icone: '', ultimo: 0, familia: true, manual: true });
    }
    return [...extras.values()];
  }

  async buscarLoja(termo) {
    const c = this.cache('loja-busca', termo);
    if (c !== undefined) return c;
    const { status, dados } = await baixarJson(`${LOJA_BUSCA}?${new URLSearchParams({ term: termo, l: 'english', cc: 'BR' })}`, { tentativas: 2, prazo: 15000, rotulo: 'loja busca' });
    const itens = status === 200 ? (dados?.items || []).filter((i) => i.type === 'app').map((i) => ({ id: i.id, nome: i.name || '' })) : [];
    if (status === 200) this.guardar('loja-busca', termo, itens, 30 * DIA);
    return itens;
  }

  async catalogoWikidata() {
    const c = this.cache('catalogo', 'wikidata');
    if (c !== undefined) return c;
    const consulta = 'SELECT ?id ?nome WHERE { ?i wdt:P1733 ?id . ?i rdfs:label ?nome . FILTER(LANG(?nome) = "en") }';
    const { status, dados } = await baixarJson(`${WIKIDATA}?${new URLSearchParams({ query: consulta, format: 'json' })}`, { tentativas: 2, prazo: 90000, rotulo: 'wikidata catálogo' });
    const itens = [];
    for (const b of dados?.results?.bindings || []) { const i = b.id?.value || ''; if (/^\d+$/.test(i)) itens.push([+i, b.nome?.value || '']); }
    if (status === 200 && itens.length) this.guardar('catalogo', 'wikidata', itens, 30 * DIA);
    return itens;
  }

  /** Em segundo plano: as páginas do SteamSpy que faltam, uma por minuto (limite deles). */
  async baixarPaginasSpy() {
    for (let p = 0; p < PAGINAS_SPY; p++) {
      if (this.cache('catalogo', 'spy-' + p) !== undefined) continue;
      try {
        const { status, dados } = await baixarJson(`${SPY}?${new URLSearchParams({ request: 'all', page: p })}`, { tentativas: 2, prazo: 60000, rotulo: 'steamspy all ' + p });
        if (status === 200 && dados && typeof dados === 'object') {
          this.guardar('catalogo', 'spy-' + p, Object.entries(dados).filter(([k]) => /^\d+$/.test(k)).map(([k, v]) => [+k, v.name || '']), 30 * DIA);
          this.indice = null;
        }
      } catch (e) { console.warn('SteamSpy, página do catálogo:', e.message); }
      await sleep(61000);
    }
  }

  /** Índice nome base → [[appid, nome]], das listas que já estiverem guardadas. */
  async catalogo() {
    if (this.indice && Date.now() - this.indiceQuando < HORA * 1000) return this.indice;
    let itens = [];
    for (let p = 0; p < PAGINAS_SPY; p++) itens = itens.concat(this.cache('catalogo', 'spy-' + p) || []);
    try { itens = itens.concat(await this.catalogoWikidata()); } catch { /* segue sem */ }
    const indice = new Map();
    for (const [appid, nome] of itens) {
      const b = nomeBase(nome);
      if (b.length < 4) continue;
      const l = indice.get(b) || indice.set(b, []).get(b);
      if (!l.some(([a]) => a === appid)) l.push([appid, nome]);
    }
    this.indice = indice; this.indiceQuando = Date.now();
    return indice;
  }

  async temConquista(sid, appid) {
    const k = `${sid}-${appid}`, c = this.cache('sondagem', k);
    if (c !== undefined) return c;
    const { status, dados } = await steam('/ISteamUserStats/GetPlayerAchievements/v1/', { steamid: sid, appid });
    const lista = dados?.playerstats?.achievements || [];
    const feitas = status === 200 ? lista.filter((a) => a.achieved).length : 0;
    this.guardar('sondagem', k, feitas, DIA);
    return feitas;
  }

  /** Jogos fora da biblioteca com conquistas (jogados pelo Steam Family): outras versões dos jogos que você tem. */
  async inferidos(sid, fresco) {
    if (!RE_ID64.test(sid)) throw erro(400, 'SteamID inválido.');
    const c = this.cache('inferidos', sid);
    if (c !== undefined && !fresco) return c;
    const { dados } = await steam('/IPlayerService/GetOwnedGames/v1/', { steamid: sid, include_appinfo: 1, include_played_free_games: 1 });
    const jogos = dados?.response?.games || [];
    const possuidos = new Set(jogos.map((g) => g.appid));
    const bases = new Map();
    for (const g of jogos.slice().sort((a, b) => (b.playtime_forever || 0) - (a.playtime_forever || 0))) {
      const b = nomeBase(g.name);
      if (b.length >= 4 && !bases.has(b)) bases.set(b, g.appid);
    }
    const nomesBase = [...bases.keys()].slice(0, 300);
    const candidatos = new Map();
    const indice = await this.catalogo();
    for (const b of nomesBase) for (const [appid, nome] of indice.get(b) || []) if (!possuidos.has(appid)) candidatos.set(appid, nome);
    const topo = nomesBase.slice(0, 100);
    const achadosLoja = [];
    await emParalelo(topo, 6, async (b, i) => { achadosLoja[i] = await this.buscarLoja(b).catch(() => []); });
    topo.forEach((b, i) => { for (const it of achadosLoja[i] || []) if (!possuidos.has(it.id) && nomeBase(it.nome) === b && !candidatos.has(it.id)) candidatos.set(it.id, it.nome); });
    const lista = [...candidatos].slice(0, 120);
    const feitas = [];
    await emParalelo(lista, 6, async ([appid], i) => { feitas[i] = await this.temConquista(sid, appid).catch(() => 0); });
    const achados = lista.map(([id, nome], i) => ({ id, nome, min: 0, icone: '', ultimo: 0, familia: true, inferido: true, feitas: feitas[i] })).filter((j) => j.feitas);
    const res = { jogos: achados, testados: lista.length, bases: nomesBase.length };
    this.guardar('inferidos', sid, res, 6 * HORA);
    return res;
  }

  async globais(appid) {
    const c = this.cache('globais', appid);
    if (c !== undefined) return c;
    const { dados } = await steam('/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/', { gameid: appid }, false);
    const res = {};
    for (const a of dados?.achievementpercentages?.achievements || []) { const p = parseFloat(a.percent); if (a.name && Number.isFinite(p)) res[a.name] = p; }
    this.guardar('globais', appid, res, 7 * DIA);
    return res;
  }

  async conquistas(sid, appid, fresco) {
    const k = `${sid}-${appid}`;
    if (!fresco) { const c = this.cache('conquistas', k); if (c) return c; }
    const { status, dados } = await steam('/ISteamUserStats/GetPlayerAchievements/v1/', { steamid: sid, appid });
    const ps = dados?.playerstats || {}, lista = ps.achievements;
    let res;
    if (status !== 200 || !lista?.length) {
      if (/not public/i.test(ps.error || '')) throw erro(403, 'As conquistas estão privadas. Deixe "Detalhes de jogos" como Público.');
      res = { tem: false };
    } else {
      const glob = await this.globais(appid);
      res = { tem: true, total: lista.length, lista: lista.map((a) => ({ f: a.achieved || 0, p: glob[a.apiname] ?? null })) };
    }
    this.guardar('conquistas', k, res, 6 * HORA);
    return res;
  }

  async spy(appid) {
    const c = this.cache('spy', appid);
    if (c) return c;
    const d = await spy({ request: 'appdetails', appid });
    const tags = d.tags && !Array.isArray(d.tags) ? d.tags : {};
    const res = { nome: d.name || '', pos: d.positive || 0, neg: d.negative || 0, donos: d.owners || '', media: d.average_forever || 0, mediana: d.median_forever || 0, tags };
    this.guardar('spy', appid, res, 7 * DIA);
    return res;
  }

  /** Nomes das tags da loja (id → nome em inglês, igual ao SteamSpy). */
  async lerNomesTags() {
    if (this.nomesTags) return this.nomesTags;
    let c = this.cache('geral', 'taglist-english');
    if (!c) {
      try {
        const { dados } = await steam('/IStoreService/GetTagList/v1/', { language: 'english' });
        c = Object.fromEntries((dados?.response?.tags || []).filter((t) => t.tagid && t.name).map((t) => [String(t.tagid), t.name]));
        if (Object.keys(c).length) this.guardar('geral', 'taglist-english', c, 30 * DIA);
      } catch { c = {}; }
    }
    if (Object.keys(c).length) this.nomesTags = c;
    return c || {};
  }

  /** Tags e avaliações da loja, 50 jogos por pedido à Steam. */
  async itens(idsEntrada) {
    const ids = [...new Set(idsEntrada.map(Number).filter((x) => Number.isInteger(x) && x > 0))].slice(0, 500);
    const res = {}, faltam = [];
    for (const i of ids) { const c = this.cache('item', i); if (c !== undefined) res[i] = c; else faltam.push(i); }
    if (!faltam.length) return res;
    const nomes = await this.lerNomesTags();
    for (let k = 0; k < faltam.length; k += 50) {
      const lote = faltam.slice(k, k + 50);
      const entrada = { ids: lote.map((appid) => ({ appid })), context: { language: 'english', country_code: 'BR', steam_realm: 1 }, data_request: { include_tag_count: 20, include_reviews: true } };
      const { status, dados } = await steam('/IStoreBrowseService/GetItems/v1/', { input_json: JSON.stringify(entrada) });
      if (status !== 200) continue;
      for (const it of dados?.response?.store_items || []) {
        const appid = it.appid || it.id;
        if (!appid) continue;
        const tags = {};
        for (const t of it.tags || []) { const nome = nomes[String(t.tagid)]; if (nome) tags[nome] = t.weight || 1; }
        if (!Object.keys(tags).length && it.tagids) it.tagids.forEach((tid, pos) => { const nome = nomes[String(tid)]; if (nome) tags[nome] = it.tagids.length - pos; });
        const rev = it.reviews?.summary_filtered || {};
        const cont = parseInt(rev.review_count || 0, 10), positivas = Math.round(cont * parseFloat(rev.percent_positive || 0) / 100);
        const item = { nome: it.name || '', tags, pos: positivas, neg: cont - positivas };
        res[appid] = item;
        if (Object.keys(tags).length || item.nome) this.guardar('item', appid, item, 7 * DIA);
      }
    }
    return res;
  }

  async tag(tag) {
    const c = this.cache('tag', tag);
    if (c) return c;
    const d = await spy({ request: 'tag', tag });
    const jogos = [];
    for (const v of Object.values(d)) {
      const pos = parseInt(v.positive || 0, 10), neg = parseInt(v.negative || 0, 10);
      if (Number.isFinite(pos) && Number.isFinite(neg) && pos + neg >= 30) jogos.push([+v.appid, v.name || '', pos, neg]);
    }
    const res = { jogos };
    this.guardar('tag', tag, res, 7 * DIA);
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
      out.push({
        id: appid, nome: o.nome, data: o.data || null, serie: [...o.series.values()].find(Boolean) || null,
        depoisDe: segue || antes?.nome || null, antesDe: (segue || antes) ? null : depois?.nome || null,
        lancado: !!o.data && o.data <= hoje,
      });
    }
    // nomes e avaliações da loja (o rótulo do Wikidata pode faltar ou estar em outra língua)
    const itens = await this.itens(out.map((c) => c.id));
    for (const c of out) { const it = itens[c.id]; if (it?.nome) c.nome = it.nome; c.pos = it?.pos || 0; c.neg = it?.neg || 0; }
    const lancados = out.filter((c) => c.lancado).sort((a, b) => b.data.localeCompare(a.data));
    const anunciados = out.filter((c) => !c.lancado).sort((a, b) => (a.data || '9999').localeCompare(b.data || '9999'));
    return { lancados, anunciados, series: series.length };
  }
}
