/**
 * Jogar com os amigos da Steam: quem dá para escolher, que jogos servem para o grupo e quem ainda não tem.
 *
 *   amigos      GetFriendList + GetPlayerSummaries (100 por pedido) + a biblioteca de cada um (GetOwnedGames)
 *   jogos       os multijogador que alguém do grupo tem na conta e, para descobrir, os gratuitos que ninguém tem
 *   limite      quantas pessoas cabem (limite.js)
 *   ordem       primeiro os que faltam para menos gente; dentro disso, o gosto do grupo pelo mesmo motor das recomendações
 *
 * Tudo com cache no SQLite: amigos 1 hora, bibliotecas 6 horas, preços 6 horas, limites 60 dias.
 */
import { readFileSync } from 'node:fs';
import { CONTEXTO, RUIDO, baixarJson, erro, nomeBase, steam } from './steam.js';
import { ehIdle, pontuar } from './motor.js';
import { interesseHistorico } from './interesse.js';
import { limiteDoTexto, trechoDoArtigo } from './limite.js';
import { emParalelo, sleep } from '../../util/comum.js';

const HORA = 3600, DIA = 24 * HORA;
const CONFERIDOS = new Map(JSON.parse(readFileSync(new URL('./limites.json', import.meta.url), 'utf8')).jogos.map((j) => [j.id, j.max]));
/** Categorias da loja, por jeito de jogar. A 1 é "Multijogador" sem dizer qual. */
const MODOS = { coop: [9, 38, 39, 48], contra: [36, 37, 47, 49], internet: [36, 38, 20], local: [24, 37, 39], lan: [47, 48], mmo: [20] };
const MULTI = new Set([1, 27, ...Object.values(MODOS).flat()]);
const REMOTE_PLAY = 44;
const MAX_NOVOS = 300;            // gratuitos que ninguém tem, os que mais combinam com o grupo
const JOGOS_DE_GOSTO = 150;       // por pessoa: os mais jogados bastam para o gosto
const WIKIPEDIA = 'https://en.wikipedia.org/w/api.php';

/* ---------------------------------------------------------------- regras, sem rede (testadas) */

export const ehMultijogador = (cat) => (cat || []).some((c) => MULTI.has(c));

/**
 * Dá para escolher o amigo? resumo: item do GetPlayerSummaries. biblioteca: a resposta do GetOwnedGames, em que os
 * jogos ocultos vêm como objeto vazio (quem não tem jogo nenhum traz game_count 0).
 */
export function situacaoDoAmigo(resumo, biblioteca) {
  if (resumo?.communityvisibilitystate !== 3) return { pode: false, motivo: 'Perfil privado' };
  if (!biblioteca) return { pode: false, motivo: 'A Steam não respondeu' };
  if (!biblioteca.games) return { pode: false, motivo: biblioteca.game_count === 0 ? 'Sem jogos na conta' : 'Jogos ocultos' };
  if (!biblioteca.games.length) return { pode: false, motivo: 'Sem jogos na conta' };
  return { pode: true, motivo: '' };
}

/** 'cabe', 'nao' ou 'desconhecido'. limite: { max }, { min } (cabem pelo menos tantos), { mmo } ou null. */
export function cabeNoGrupo(limite, pessoas) {
  if (limite?.mmo) return 'cabe';
  if (limite?.max) return pessoas <= limite.max ? 'cabe' : 'nao';
  return limite?.min >= pessoas ? 'cabe' : 'desconhecido';
}

/** Quem tem na conta e quem não tem. donos: o conjunto de quem tem. Vale igual para pago e gratuito. */
export const separarDonos = (membros, donos) => ({ tem: membros.filter((m) => donos?.has(m)), faltam: membros.filter((m) => !donos?.has(m)) });

/** Primeiro os que faltam para menos gente; dentro disso, o que mais combina com o grupo. */
export const ordenarGrupo = (l) => l.sort((a, b) => a.faltam.length - b.faltam.length || b.gosto - a.gosto);

/** O gosto do grupo: a média, puxada para quem menos gostaria. notas: de 0 a 1, uma por pessoa com gosto conhecido. */
export const gostoDoGrupo = (notas) => notas.length ? 0.7 * notas.reduce((s, x) => s + x, 0) / notas.length + 0.3 * Math.min(...notas) : 0;

/* ---------------------------------------------------------------- dados */

export class Grupo {
  constructor(jogos) { this.jogos = jogos; this.S = jogos.steam; }

  /**
   * A biblioteca de alguém como a Steam responde, enxuta: { game_count, games: [{ id, min }] }; games falta quando está oculta.
   * Vem com os gratuitos já jogados. Sem skip_unvetted_apps=0 a Steam deixa de fora jogos ainda "em análise", alguns com muitas horas.
   */
  async biblioteca(sid, fresco) {
    const c = fresco ? undefined : this.S.cache('contas-grupo', sid);
    if (c !== undefined) return c;
    const { status, dados } = await steam('/IPlayerService/GetOwnedGames/v1/', { steamid: sid, include_played_free_games: 1, skip_unvetted_apps: 0 });
    if (status !== 200 || !dados?.response) return null;
    const r = dados.response, res = { game_count: r.game_count, ...(r.games ? { games: r.games.map((g) => ({ id: g.appid, min: g.playtime_forever || 0 })) } : {}) };
    // oculta: tenta de novo logo, porque a pessoa pode ter acabado de abrir o perfil
    this.S.guardar('contas-grupo', sid, res, res.games ? 6 * HORA : HORA / 2);
    return res;
  }

  async resumos(ids) {
    const lotes = [], res = new Map();
    for (let i = 0; i < ids.length; i += 100) lotes.push(ids.slice(i, i + 100));
    await emParalelo(lotes, 2, async (l) => { for (const p of (await steam('/ISteamUser/GetPlayerSummaries/v2/', { steamids: l.join(',') })).dados?.response?.players || []) res.set(p.steamid, p); });
    return res;
  }

  /** { amigos: [{ id, nome, foto, pode, motivo, jogos }] }, os que dá para escolher primeiro. */
  async amigos(sid, progresso, fresco) {
    const c = fresco ? undefined : this.S.cache('amigos', sid);
    if (c !== undefined) return c;
    progresso?.('Lendo a sua lista de amigos', null);
    const { status, dados } = await steam('/ISteamUser/GetFriendList/v1/', { steamid: sid, relationship: 'friend' });
    if (!dados?.friendslist) throw erro(status >= 500 ? 502 : 403, status >= 500 ? 'A Steam não respondeu. Tente de novo em alguns minutos.' : 'A sua lista de amigos está privada. Na Steam, deixe "Lista de amigos" como Público em Editar perfil > Configurações de privacidade.');
    const ids = dados.friendslist.friends.map((f) => f.steamid), resumos = await this.resumos(ids), bibliotecas = new Map();
    if (ids.length && !resumos.size) throw erro(502, 'A Steam não mandou os perfis dos seus amigos. Tente de novo em alguns minutos.');
    // perfil privado nem precisa da segunda pergunta
    const publicos = ids.filter((i) => resumos.get(i)?.communityvisibilitystate === 3);
    await emParalelo(publicos, 4, async (i) => { bibliotecas.set(i, await this.biblioteca(i, fresco).catch(() => null)); }, (p, n, t) => progresso?.(`Vendo quem mostra os jogos: ${n} de ${t}`, p));
    const amigos = ids.filter((i) => resumos.has(i)).map((i) => {
      const r = resumos.get(i), b = bibliotecas.get(i);
      return { id: i, nome: r.personaname || i, foto: r.avatarmedium || '', ...situacaoDoAmigo(r, b), jogos: b?.games?.length || 0 };
    }).sort((a, b) => b.pode - a.pode || a.nome.localeCompare(b.nome, 'pt-BR'));
    const res = { amigos, quando: Date.now() };
    if (amigos.every((a) => a.motivo !== 'A Steam não respondeu')) this.S.guardar('amigos', sid, res, HORA);
    return res;
  }

  /** Itens da loja em lotes de 50. ler(item) devolve o que guardar; o que a loja não conhece fica null. */
  async daLoja(cat, ids, validade, contexto, pedidos, ler, progresso) {
    const res = new Map(), faltam = [], lotes = [];
    for (const i of new Set(ids)) { const c = this.S.cache(cat, i); if (c === undefined) faltam.push(i); else res.set(i, c); }
    for (let k = 0; k < faltam.length; k += 50) lotes.push(faltam.slice(k, k + 50));
    await emParalelo(lotes, 4, async (lote) => {
      const { status, dados } = await steam('/IStoreBrowseService/GetItems/v1/', { input_json: JSON.stringify({ ids: lote.map((appid) => ({ appid })), context: contexto, data_request: pedidos }) });
      if (status !== 200 || !dados?.response) return;                    // falhou: sem cache, tenta na próxima
      const vieram = new Map((dados.response.store_items || []).filter((it) => it.appid).map((it) => [it.appid, ler(it)]));
      for (const i of lote) { const v = vieram.get(i) ?? null; this.S.guardar(cat, i, v, validade); res.set(i, v); }
    }, progresso);
    return res;
  }

  /** O que muda na loja: preço, se está à venda, se é gratuito, e as categorias. */
  vitrine(ids, progresso) {
    return this.daLoja('vitrine', ids, 6 * HORA, CONTEXTO, { include_basic_info: true, include_release: true }, (it) => {
      const o = it.best_purchase_option, gratis = !!it.is_free;
      return {
        tipo: it.type ?? 0, cat: it.categories?.supported_player_categoryids || [], remoto: (it.categories?.feature_categoryids || []).includes(REMOTE_PLAY), gratis,
        preco: gratis ? 'Gratuito' : o?.formatted_final_price || '', centavos: gratis ? 0 : +o?.final_price_in_cents || 0, desconto: o?.discount_pct || 0, emBreve: !!it.release?.is_coming_soon,
      };
    }, progresso);
  }

  /** O limite de jogadores de cada jogo: Map(id → { max | min | mmo, fonte, trecho } ou null). catDe(id): categorias. */
  async limites(ids, catDe, progresso) {
    const res = new Map(), procurar = [];
    for (const i of ids) {
      if (CONFERIDOS.has(i)) res.set(i, { max: CONFERIDOS.get(i), fonte: 'Conferido à mão' });
      else if (catDe(i).some((c) => MODOS.mmo.includes(c))) res.set(i, { mmo: true, fonte: 'Loja da Steam' });
      else procurar.push(i);
    }
    const loja = await this.daLoja('limite-loja', procurar, 60 * DIA, { ...CONTEXTO, language: 'english' }, { include_basic_info: true, include_full_description: true },
      (it) => limiteDoTexto(`${it.basic_info?.short_description || ''}\n${it.full_description_bbcode || ''}`), (p) => progresso?.('Vendo quantas pessoas cabem em cada jogo', p));
    const semTeto = procurar.filter((i) => !loja.get(i)?.max), wiki = await this.daWikipedia(semTeto, progresso);
    for (const i of procurar) {
      const l = loja.get(i), w = wiki.get(i);
      // um teto de fora menor do que a loja prova ("5v5") está errado ou fala de um modo só
      if (l?.max) res.set(i, { ...l, fonte: 'Loja da Steam' });
      else if (w?.max && w.max >= (l?.min || 0)) res.set(i, w);
      else if (l) res.set(i, { ...l, fonte: 'Loja da Steam' });
      else res.set(i, w || null);
    }
    return res;
  }

  /** Wikidata (P1873) e o artigo da Wikipédia em inglês. Sem resposta, o limite só fica desconhecido desta vez. */
  async daWikipedia(ids, progresso) {
    const res = new Map(), faltam = [];
    for (const i of ids) { const c = this.S.cache('limite-wiki', i); if (c === undefined) faltam.push(i); else res.set(i, c); }
    if (!faltam.length) return res;
    try {
      const achados = new Map(faltam.map((i) => [i, { max: 0, titulo: null }]));
      for (let k = 0; k < faltam.length; k += 300) {
        const consulta = `SELECT ?a ?m ?t WHERE { VALUES ?a { ${faltam.slice(k, k + 300).map((i) => `"${i}"`).join(' ')} } ?j wdt:P1733 ?a. OPTIONAL { ?j wdt:P1873 ?m } OPTIONAL { ?s schema:about ?j; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?t } }`;
        const { status, dados } = await baixarJson(`https://query.wikidata.org/sparql?${new URLSearchParams({ query: consulta, format: 'json' })}`, { tentativas: 2, prazo: 40000, rotulo: 'wikidata' });
        if (status !== 200) return res;
        for (const b of dados?.results?.bindings || []) { const x = achados.get(+b.a.value); if (!x) continue; if (b.m) x.max = Math.max(x.max, +b.m.value || 0); if (b.t) x.titulo = b.t.value; }
      }
      const guardar = (i, v) => { this.S.guardar('limite-wiki', i, v, 60 * DIA); res.set(i, v); }, comArtigo = [];
      for (const [i, x] of achados) {
        if (x.max > 1) guardar(i, { max: x.max, fonte: 'Wikidata' });
        else if (x.titulo) comArtigo.push([i, x.titulo]);
        else guardar(i, null);
      }
      for (let k = 0; k < comArtigo.length; k += 50) {
        progresso?.('Procurando na Wikipédia os limites que a loja não diz', k / comArtigo.length);
        if (k) await sleep(1500);                                         // a Wikipédia recusa pedidos grandes em sequência
        const lote = comArtigo.slice(k, k + 50), textos = await this.artigos(lote.map((x) => x[1]));
        if (!textos) break;
        for (const [i, t] of lote) { const l = limiteDoTexto(trechoDoArtigo(textos.get(t))); guardar(i, l && { ...l, fonte: 'Wikipédia' }); }
      }
    } catch (e) { console.warn('limites pela Wikipédia:', e.message); }
    return res;
  }

  /** O wikitexto de até 50 artigos: Map(título → texto), ou null se a Wikipédia recusou. */
  async artigos(titulos) {
    const textos = new Map(), de = new Map();
    let mais = {};
    for (let volta = 0; volta < 5; volta++) {
      const { status, dados } = await baixarJson(`${WIKIPEDIA}?${new URLSearchParams({ action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', redirects: 1, format: 'json', formatversion: 2, titles: titulos.join('|'), ...mais })}`, { prazo: 40000, rotulo: 'wikipedia' });
      if (status !== 200 || !dados?.query) return null;
      for (const r of [...(dados.query.normalized || []), ...(dados.query.redirects || [])]) de.set(r.from, r.to);
      for (const p of dados.query.pages || []) if (p.revisions) textos.set(p.title, p.revisions[0].slots?.main?.content || '');
      if (!dados.continue) break;
      mais = dados.continue;
    }
    return new Map(titulos.map((t) => { const n = de.get(t) || t; return [t, textos.get(de.get(n) || n) || '']; }));
  }

  /**
   * O gosto de um amigo, sem as conquistas e sem perguntar nada ao SteamSpy (1 pedido por segundo): o tempo é
   * comparado com o dos outros jogadores só quando o número já está no cache; senão, com uma mediana geral.
   */
  async gostoDe(sid, biblioteca, eu) {
    const J = this.jogos, contagem = J.contagem();
    if (eu) { const p = await J.perfil(sid); return { P: J.montar(p.jogos, 'valor', contagem), valor: new Map(p.jogos.map((j) => [j.id, j.interesse.valor])) }; }
    const jogados = biblioteca.games.filter((g) => g.min >= 30).sort((a, b) => b.min - a.min).slice(0, JOGOS_DE_GOSTO), fichas = await this.S.detalhes(jogados.map((g) => g.id));
    const jogos = jogados.filter((g) => fichas.has(g.id)).map((g) => {
      const jg = fichas.get(g.id), est = this.S.cache('tempos', g.id);
      return { id: g.id, nome: jg.n, jg, interesse: RUIDO.test(jg.n) ? { valor: 0 } : interesseHistorico(g, est || {}, ehIdle(jg.tags)) };
    });
    return { P: J.montar(jogos, 'valor', contagem), valor: new Map(jogos.map((j) => [j.id, j.interesse.valor])) };
  }

  /** De 0 a 1 para cada candidato: a posição dele na ordem do motor para a pessoa; o que ela já joga bastante sobe mais. */
  notasDe({ P, valor }, fichas) {
    if (!P.jogos.length) return null;
    const cs = pontuar(P, fichas, this.jogos.relacoes).sort((a, b) => a.base - b.base), notas = new Map();
    cs.forEach((c, i) => { const v = valor.get(c.id) || 0; notas.set(c.id, Math.max((i + 1) / cs.length, v > 0 ? 0.6 + 0.4 * v : 0)); });
    return notas;
  }

  /** Os jogos para mim e os amigos escolhidos, já na ordem. Os que ninguém tem (tem vazio) são só gratuitos, e a página só os mostra se a pessoa pedir. */
  async paraJogar(sid, escolhidos, progresso) {
    const { amigos } = await this.amigos(sid, progresso), por = new Map(amigos.map((a) => [a.id, a]));
    const outros = [...new Set(escolhidos)].filter((i) => i !== sid);
    if (!outros.length) throw erro(400, 'Escolha pelo menos um amigo.');
    if (outros.some((i) => !por.has(i))) throw erro(400, 'Só dá para montar o grupo com amigos da sua lista da Steam.');
    const membros = [sid, ...outros], bibliotecas = new Map(), donos = new Map(), minutos = new Map();
    progresso?.('Lendo a biblioteca de cada um', null);
    await emParalelo(membros, 4, async (m) => { bibliotecas.set(m, await this.biblioteca(m)); });
    for (const m of membros) {
      const b = bibliotecas.get(m);
      if (!b?.games) throw erro(403, m === sid ? 'A Steam não mostrou os seus jogos. Deixe "Detalhes de jogos" como Público nas configurações de privacidade.' : `${por.get(m).nome} não mostra mais os jogos. Atualize a lista de amigos.`);
      for (const g of b.games) { if (!donos.has(g.id)) { donos.set(g.id, new Set()); minutos.set(g.id, {}); } donos.get(g.id).add(m); if (g.min) minutos.get(g.id)[m] = g.min; }
    }

    this.jogos.relacoes.recarregar();
    const populares = await this.S.catalogo(progresso), eu = await this.jogos.perfil(sid, progresso);
    const naoQuero = new Set(this.jogos.ajustes.ler(sid).filter((a) => a.acao === 'nenhuma').map((a) => a.alvo)), daFamilia = new Set(eu.jogos.filter((j) => j.familia).map((j) => j.id));
    const vitrineDosDonos = await this.vitrine([...donos.keys()], (p) => progresso?.('Lendo os jogos do grupo na loja', p));
    const serve = (v) => v && (v.tipo === 0 || v.tipo === 2) && ehMultijogador(v.cat);       // 0 jogo, 2 mod (o tModLoader)
    const deAlguem = [...donos.keys()].filter((i) => serve(vitrineDosDonos.get(i))), fichas = await this.S.detalhes(deAlguem);
    const bases = new Set(deAlguem.map((i) => nomeBase(fichas.get(i)?.n)));
    const novos = [...populares.values()].filter((j) => j.preco === 'Gratuito' && !donos.has(j.id) && ehMultijogador(j.cat) && !j.adulto && !RUIDO.test(j.n) && !bases.has(nomeBase(j.n)) && j.pos + j.neg >= 500 && j.pos >= 0.7 * (j.pos + j.neg));

    progresso?.('Comparando com o gosto de cada um', null);
    const candidatos = [...deAlguem.map((i) => fichas.get(i)).filter((j) => j && !RUIDO.test(j.n)), ...novos], notas = [];
    for (const m of membros) { const n = this.notasDe(await this.gostoDe(m, bibliotecas.get(m), m === sid), candidatos); if (n) notas.push(n); }
    const gosto = new Map(candidatos.map((j) => [j.id, gostoDoGrupo(notas.map((n) => n.get(j.id)))]));
    const escolhidosNovos = novos.sort((a, b) => gosto.get(b.id) - gosto.get(a.id)).slice(0, MAX_NOVOS);

    const vitrine = new Map([...vitrineDosDonos, ...await this.vitrine(escolhidosNovos.map((j) => j.id), (p) => progresso?.('Lendo os preços na loja', p))]);
    const lista = [];
    for (const jg of [...candidatos.slice(0, candidatos.length - novos.length), ...escolhidosNovos]) {
      const v = vitrine.get(jg.id);
      if (!serve(v)) continue;
      const c = separarDonos(membros, donos.get(jg.id)), ninguem = !c.tem.length;
      if (ninguem && !v.gratis) continue;                                // deixou de ser gratuito desde o catálogo
      // quem não tem precisa conseguir o jogo; e o que a pessoa bloqueou não vira sugestão de compra nem de descoberta
      if (c.faltam.length && (!v.preco || v.emBreve || ((ninguem || !v.gratis) && naoQuero.has('jogo:' + jg.id)))) continue;
      lista.push({ jg, v, ...c, gosto: gosto.get(jg.id) });
    }
    const limites = await this.limites(lista.map((x) => x.jg.id), (i) => vitrine.get(i).cat, progresso);
    const cabem = ordenarGrupo(lista.filter((x) => cabeNoGrupo(limites.get(x.jg.id), membros.length) !== 'nao')), deAlguemNaConta = (x) => x.tem.length > 0;
    const maior = Math.max(1e-9, ...cabem.filter(deAlguemNaConta).map((x) => x.gosto));
    return {
      membros: membros.map((m) => m === sid ? { id: m, nome: eu.resumo.nome, foto: eu.resumo.avatar, eu: true } : { id: m, nome: por.get(m).nome, foto: por.get(m).foto }),
      naoCabem: lista.filter(deAlguemNaConta).length - cabem.filter(deAlguemNaConta).length,
      jogos: cabem.map(({ jg, v, tem, faltam, gosto: g }) => ({
        id: jg.id, n: jg.n, img: jg.img, d: jg.d, pt: jg.pt, pos: jg.pos, neg: jg.neg, desc: jg.desc, preco: v.preco, centavos: v.centavos, desconto: v.desconto, gratis: v.gratis, remoto: v.remoto,
        modos: Object.keys(MODOS).filter((k) => MODOS[k].some((c) => v.cat.includes(c))), limite: limites.get(jg.id), cabe: cabeNoGrupo(limites.get(jg.id), membros.length),
        tem, faltam, minutos: minutos.get(jg.id) || {}, familia: !v.gratis && faltam.includes(sid) && daFamilia.has(jg.id), compat: Math.max(1, Math.min(100, Math.round(100 * g / maior))),
      })),
    };
  }
}
