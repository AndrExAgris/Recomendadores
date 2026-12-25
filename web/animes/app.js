/* Recomendador de animes e de mangás (a mesma página serve /animes/ e /mangas/). Os dados e o motor ficam no servidor. */
(function () {
"use strict";
/* Com menos notas que isto o servidor usa uma média fixa (MIN_NOTAS em src/adaptadores/animes/index.js). */
const MIN_NOTAS = 30;

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = RC.esc;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const store = {
  get(k, d){ try{ const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; }catch(e){ return d; } },
  set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} },
  del(k){ try{ localStorage.removeItem(k); }catch(e){} }
};
const fmtN = n => Number(n || 0).toLocaleString("pt-BR");
const fmtScore = x => (x % 1 ? x.toFixed(1) : String(x)).replace(".", ",");
const ico = RC.ico;
const etq = (txt, cor) => `<span class="etiqueta"${cor ? ` data-cor="${cor}"` : ""}>${txt}</span>`;

let TIT = store.get("pdl-titulos", "ingles");
const ttl = m => { const t = m?.title || {}; return (TIT === "ingles" ? t.english : TIT === "nativo" ? t.native : null) || t.romaji || t.english || t.native || ""; };

/* ---------- servidor: o navegador fala só com o backend (AniList e Dublapédia são chamados de lá) ---------- */
async function api(caminho, opcoes = {}){
  let r;
  try{ r = await fetch("../api/animes/" + caminho, opcoes); }catch(e){ throw new Error("O servidor não respondeu. Confira se o container está de pé."); }
  const j = await r.json().catch(() => ({}));
  if(!r.ok) throw new Error(j.erro || "O servidor respondeu com erro " + r.status + ".");
  return j;
}
const postar = (caminho, corpo) => api(caminho, {method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify(corpo)});
async function esperarTarefa(id, aoProgredir){
  for(let espera = 120;; espera = Math.min(500, espera * 2)){   // a maioria das listas fica pronta em 0,2 s
    await sleep(espera);
    const r = await fetch("../api/tarefa?id=" + encodeURIComponent(id)).then(x => x.json());
    if(r.estado === "pronta") return r.resultado;
    if(r.estado === "erro" || r.erro) throw new Error(r.erro || "A tarefa falhou.");
    if(aoProgredir) aoProgredir(r.mensagem, r.progresso);
  }
}
const tarefa = async (caminho, corpo, aoProgredir) => esperarTarefa((await postar(caminho, corpo)).tarefa, aoProgredir);
/* Perfil vindo do servidor: listas e favoritos viram Maps, como no recomendador antigo. */
/* a capa da lista vem em 100 px; a de 230 px fica no mesmo endereço, em outra pasta */
const capaGrande = u => (u || "").replace("/cover/small/", "/cover/medium/");
function usarPerfil(P){
  const lists = {ANIME:new Map(P.lists.ANIME.map(e => [e.mediaId, e])), MANGA:new Map(P.lists.MANGA.map(e => [e.mediaId, e]))};
  const favs = Object.fromEntries(Object.entries(P.favs).map(([k, v]) => [k, new Map(v.map(m => [m.id, m]))]));
  Object.assign(S, {user:P.user, franquias:P.franquias, lists, favs, recCache:{ANIME:new Map(), MANGA:new Map()}, cands:{ANIME:null, MANGA:null},
    news:null, newsErr:false, spotId:null});
  store.set("pdl-user", P.user.name); store.del("pdl-saiu");
  $$("input[name=u]").forEach(i => i.value = P.user.name);
  $$("[data-com-perfil]").forEach(el => el.hidden = el.hasAttribute("data-so-anime") && TIPO !== "ANIME");
  carregarFavoritosTipo(P.user.name);
}
/* Staff e estúdios favoritos que valem para este tipo: só quem trabalhou em obras da lista deste tipo
   (um mangaká favoritado pelos mangás não dá bônus aos animes adaptados). Estúdios só nos animes. */
async function carregarFavoritosTipo(nome){
  S.favTipo = {staff:new Set(), estudios:new Set()};
  try{
    const r = await api(`favoritos-tipo?nome=${encodeURIComponent(nome)}&tipo=${TIPO}`);
    S.favTipo = {staff:new Set(r.staff), estudios:new Set(r.estudios)};
    if(location.hash === "#perfil" || !location.hash) renderProfile();
    else if(S.cands[K(TIPO)]) renderRecs();
  }catch(e){ console.warn(e); }
}

/* Peso dos favoritos: soma à nota (0 a 10) antes de virar ponto de partida. Ajustável nas configurações. */
/* Ajustes salvos por página: o peso dos favoritos dos animes não muda o dos mangás, e vice-versa. */
const TIPO_PAGINA = /\/mangas\//.test(location.pathname) ? "MANGA" : "ANIME";
let FAV_BONUS = store.get("pdl-fav-bonus:" + TIPO_PAGINA, 1.5);
/* ---------- rótulos ---------- */
const GENRES = [["Action", "Ação"], ["Adventure", "Aventura"], ["Comedy", "Comédia"], ["Drama", "Drama"], ["Ecchi", "Ecchi"], ["Fantasy", "Fantasia"], ["Horror", "Terror"], ["Mahou Shoujo", "Mahou shoujo"], ["Mecha", "Mecha"], ["Music", "Música"], ["Mystery", "Mistério"], ["Psychological", "Psicológico"], ["Romance", "Romance"], ["Sci-Fi", "Ficção científica"], ["Slice of Life", "Slice of life"], ["Sports", "Esportes"], ["Supernatural", "Sobrenatural"], ["Thriller", "Suspense"]];
/* Gêneros e temas do AniList numa lista só, em ordem alfabética. Temas têm a chave "tag:Nome". */
const GENEROS_TEMAS = [["Action", "Ação"], ["tag:Martial Arts", "Artes marciais"], ["Adventure", "Aventura"], ["Comedy", "Comédia"], ["Drama", "Drama"], ["Ecchi", "Ecchi"], ["tag:School", "Escola"], ["Sports", "Esportes"], ["Fantasy", "Fantasia"], ["Sci-Fi", "Ficção científica"], ["tag:Harem", "Harém"], ["tag:Reverse Harem", "Harém reverso"], ["tag:Isekai", "Isekai"], ["Mahou Shoujo", "Mahou shoujo"], ["Mecha", "Mecha"], ["Mystery", "Mistério"], ["Music", "Música"], ["Psychological", "Psicológico"], ["tag:Reincarnation", "Reencarnação"], ["Romance", "Romance"], ["Slice of Life", "Slice of life"], ["Supernatural", "Sobrenatural"], ["Thriller", "Suspense"], ["Horror", "Terror"], ["tag:Time Manipulation", "Viagem no tempo"], ["tag:Villainess", "Vilã"], ["tag:Revenge", "Vingança"]];
const GL = Object.fromEntries(GENRES);
const FORMATS = {
  ANIME:[["TV","Série"],["TV_SHORT","Curtas"],["MOVIE","Filme"],["OVA","OVA"],["ONA","ONA"],["SPECIAL","Especial"]],
  MANGA:[["MANGA","Mangá"],["ONE_SHOT","One-shot"],["NOVEL","Light novel"]]
};
const FL = Object.fromEntries([...FORMATS.ANIME, ...FORMATS.MANGA]);
const STL = {FINISHED:["Completo","acento-2"], RELEASING:["Em lançamento","acento"], HIATUS:["Em hiato","aviso"], NOT_YET_RELEASED:["Não lançado","info"], CANCELLED:["Cancelado","erro"]};
const CTRY = {JP:"Japão", KR:"Coreia", CN:"China", TW:"Taiwan"};
const LEN = {ANIME:{short:[1,13],medium:[14,26],long:[27,1e9]}, MANGA:{short:[1,50],medium:[51,150],long:[151,1e9]}};
const POP = {ANIME:{gem:40000,pop:150000}, MANGA:{gem:8000,pop:40000}};
const STATUS_ORDER = [["CURRENT","Em andamento"],["COMPLETED","Completos"],["PAUSED","Pausados"],["DROPPED","Abandonados"],["PLANNING","Planejados"]];
const statusEtq = s => STL[s] ? etq(STL[s][0], STL[s][1]) : "";

function defF(t){
  return {unscored:false, status:"any", length:"any", dub:"",
    formats:new Set(FORMATS[t].map(f => f[0]).filter(f => f !== "NOVEL")), country:"", genres:{},
    yearFrom:"", yearTo:"", minAvg:0, pop:"any", showPlan:true, showDone:false, showDropped:false,
    adult:true, sort:"match"};
}

/* A mesma página serve /animes/ e /mangas/ (decisão de 15/12/2026: páginas separadas). Animes têm duas visões,
   por usuários e por conteúdo; mangás só a dos usuários. */
const TIPO = /\/mangas\//.test(location.pathname) ? "MANGA" : "ANIME";
const NOME_TIPO = TIPO === "ANIME" ? "animes" : "mangás";
const NIVEIS_POP = [["conhecidos","Mais conhecidos"],["equilibrado","Equilibrado"],["menos","Menos conhecidos"]];
let POP_AJUSTE = store.get("pdl-pop-ajuste:" + TIPO, "equilibrado");
const K = t => t + ":" + S.visao;
const S = {
  user:null, lists:{ANIME:new Map(), MANGA:new Map()}, recCache:{ANIME:new Map(), MANGA:new Map()},
  cands:{ANIME:null, MANGA:null}, tagPool:{ANIME:new Set(), MANGA:new Set()}, base:{}, obras:new Map(),
  F:{ANIME:defF("ANIME"), MANGA:defF("MANGA")}, mode:TIPO, visao:"usuarios", list:[], shown:30, spotId:null,
  busyT:{}, again:{}, dubA:{}, dubBusy:false, dubAgain:false, news:null, newsLoading:false, newsErr:false, newsType:TIPO, newsFiltros:new Set(),
  _semOcultar:true
};

/* ---------- avisos ---------- */
function busy(msg, p){
  $("#avisos").hidden = false; $("#carregando").hidden = false; $("#erro").hidden = true;
  $("#status").textContent = msg;
  setProg(p);
}
function setProg(p){
  const el = $("#prog");
  if(p == null){ el.removeAttribute("value"); $("#prog-valor").textContent = ""; }
  else { el.value = Math.round(p*100); $("#prog-valor").textContent = Math.round(p*100) + "%"; }
}
function idle(){ $("#avisos").hidden = true; setProg(0); }
function fail(e){
  const m = e.message || String(e);
  let txt = m;
  if(e.status === 404 || /not found/i.test(m)) txt = "Usuário não encontrado no AniList. Confira o nome.";
  else if(/private/i.test(m)) txt = "Esse perfil ou essa lista está privada. Deixe pública nas configurações do AniList e tente de novo.";
  $("#avisos").hidden = false; $("#carregando").hidden = true; $("#erro").hidden = false;
  $("#erro-texto").textContent = txt; setProg(0);
}

/* ---------- carregar usuário ---------- */
function parseUser(raw){
  const t = String(raw || "").trim();
  const m = t.match(/anilist\.co\/user\/([^\/?#\s]+)/i);
  return m ? decodeURIComponent(m[1]) : t.replace(/^@/, "");
}

async function loadUser(raw){
  const name = parseUser(raw);
  if(!name) return;
  try{
    busy(`Carregando o perfil de ${name}…`, .1);
    const P = await tarefa("carregar", {nome:name}, (m, p) => busy(m, p ?? undefined));
    usarPerfil(P);
    idle();
    if(location.hash === "#perfil") route(); else location.hash = "#perfil";
  }catch(e){ fail(e); }
}

/* ---------- rotas ---------- */
function showView(id, tab){
  $$(".ral-vista").forEach(s => s.hidden = s.id !== "v-" + id);
  $$(".topo-site .aba").forEach(a => a.dataset.v === tab ? a.setAttribute("aria-current","page") : a.removeAttribute("aria-current"));
  window.scrollTo(0, 0);
}
function route(){
  let v = location.hash.slice(1) || "perfil";
  /* endereços antigos (página única de mangás e animes) */
  if(v === "mangas" && TIPO === "ANIME"){ location.replace("../mangas/#usuarios"); return; }
  if(v === "mangas" || v === "animes"){ history.replaceState(null, "", "#usuarios"); v = "usuarios"; }
  delete document.body.dataset.filtrosAbertos;
  if(v === "configuracoes"){ showView("configuracoes", v); renderConfig(); return; }
  if(!S.user){ showView("inicio"); return; }
  if(v === "usuarios" || (v === "conteudo" && TIPO === "ANIME")){ S.visao = v; showView("rec", v); openRec(); }
  else if(v === "novidades"){ showView("novidades", v); openNews(); }
  else { showView("perfil", "perfil"); renderProfile(); }
}

/* ---------- perfil ---------- */
/* Só a lista do tipo desta página (animes ou mangás): nada da outra entra nos números nem nos gráficos. */
function renderProfile(){
  const u = S.user, st = u.statistics || {}, t = TIPO, A = t === "ANIME";
  const arr = [...S.lists[t].values()];
  const cnt = {CURRENT:0, COMPLETED:0, PAUSED:0, DROPPED:0, PLANNING:0};
  arr.forEach(e => { const k = e.status === "REPEATING" ? "CURRENT" : e.status; if(k in cnt) cnt[k]++; });
  const vistos = arr.filter(e => e.status !== "PLANNING");
  const scored = vistos.filter(e => e.score > 0);
  const mean = scored.length ? scored.reduce((a, e) => a + e.score, 0) / scored.length : 0;
  const meanTxt = mean ? RC.fmt1(mean) + "<small>de 10</small>" : "sem notas";
  const s = (A ? st.anime : st.manga) || {};
  const nums = A
    ? [["circle-check", "Completos", fmtN(cnt.COMPLETED)], ["player-play", "Episódios vistos", fmtN(s.episodesWatched)], ["clock", "Dias assistindo", RC.fmt1((s.minutesWatched || 0) / 1440)], ["star", "Nota média", meanTxt], ["list", "Na lista", fmtN(arr.length), `${fmtN(cnt.PLANNING)} planejados`]]
    : [["circle-check", "Completos", fmtN(cnt.COMPLETED)], ["book", "Capítulos lidos", fmtN(s.chaptersRead)], ["books", "Volumes lidos", fmtN(s.volumesRead)], ["star", "Nota média", meanTxt], ["list", "Na lista", fmtN(arr.length), `${fmtN(cnt.PLANNING)} planejados`]];
  /* histograma das notas (arredondadas) */
  const H = []; for(let v = 1; v <= 10; v++){ const n = scored.filter(e => Math.round(e.score) === v).length; H.push({rotulo:String(v), valor:n, dica:`Nota ${v}: ${n} ${NOME_TIPO}`}); }
  /* gêneros: quantos e a sua média */
  const G = new Map();
  for(const e of vistos) for(const g of e.media?.genres || []){ const x = G.get(g) || {n:0, s:0, k:0}; x.n++; if(e.score > 0){ x.s += e.score; x.k++; } G.set(g, x); }
  const gen = [...G].sort((a, b) => b[1].n - a[1].n).slice(0, 16).map(([g, x]) => {
    const m = x.k ? x.s / x.k : null, acima = m != null && x.k >= 2 && m - mean >= 0.3;
    return {rotulo:GL[g] || g, valor:x.n, extra:m != null ? "★ " + RC.fmt1(m) : "", extraTipo:acima ? "acima" : "", dica:`${GL[g] || g}: ${x.n} ${NOME_TIPO}${m != null ? `, sua média ${RC.fmt1(m)} em ${x.k}` : ""}`};
  });
  /* formatos, origem, décadas */
  const formatos = RC.contar(vistos, e => FL[e.media?.format] || e.media?.format).map(([r, v]) => ({rotulo:r, valor:v}));
  const origem = RC.contar(vistos, e => CTRY[e.media?.countryOfOrigin] || e.media?.countryOfOrigin).map(([r, v]) => ({rotulo:r, valor:v}));
  const dec = new Map(); for(const e of vistos){ const y = e.media?.startDate?.year; if(y){ const d = Math.floor(y / 10) * 10; dec.set(d, (dec.get(d) || 0) + 1); } }
  const decs = [...dec].sort((a, b) => a[0] - b[0]).map(([d, n]) => ({rotulo:String(d), valor:n, dica:`Anos ${d}: ${n} ${NOME_TIPO}`}));
  /* você e o AniList: sua nota menos a média do site, por gênero */
  const D = new Map(); let dS = 0, dN = 0;
  for(const e of scored){ const av = e.media?.averageScore; if(!av) continue; const d = e.score - av / 10; dS += d; dN++; for(const g of e.media.genres || []){ const x = D.get(g) || {s:0, n:0}; x.s += d; x.n++; D.set(g, x); } }
  const sinal = v => (v > 0 ? "+" : v < 0 ? "−" : "") + RC.fmt1(Math.abs(v));
  const difs = [...D].filter(([, x]) => x.n >= 3).map(([g, x]) => ({g, v:x.s / x.n, n:x.n})).sort((a, b) => b.v - a.v);
  const semDados = !vistos.some(e => e.media?.startDate);
  /* até 8 gêneros: os 4 em que você é mais generoso que o site e os 4 mais exigentes */
  const difVis = difs.length > 8 ? [...difs.slice(0, 4), ...difs.slice(-4)] : difs;
  /* uma por franquia: a temporada de maior nota, com quantas mais você viu */
  const porFranquia = new Map();
  for(const e of scored.slice().sort((a, b) => b.score - a.score)){ const k = S.franquias?.[e.mediaId] ?? e.mediaId, x = porFranquia.get(k); x ? x.mais++ : porFranquia.set(k, {...e, mais:0}); }
  const tops = [...porFranquia.values()].slice(0, 12);
  /* favoritos do AniList deste tipo (a lista de favoritos é por tipo: animes e mangás separados) */
  const favObras = [...(S.favs?.[t]?.values() || [])];
  const pn = RC.painel;
  const favS = [...(S.favs?.STAFF?.values() || [])].filter(x => S.favTipo?.staff.has(x.id));
  const favE = [...(S.favs?.STUDIO?.values() || [])].filter(x => S.favTipo?.estudios.has(x.id));
  const since = u.createdAt ? new Date(u.createdAt * 1000).getFullYear() : null;
  $("#perfil").innerHTML = `
    <section class="painel rc-heroi${u.bannerImage ? " rc-heroi-capa" : ""}">
      ${u.bannerImage ? `<img class="rc-banner" src="${esc(u.bannerImage)}" alt="">` : ""}
      <img class="rc-heroi-foto" src="${esc(u.avatar?.large || "")}" alt="">
      <div><h1>${esc(u.name)}</h1><p>${A ? "Animes" : "Mangás"} do AniList${since ? `, no site desde ${since}` : ""}. <a href="${esc(u.siteUrl)}" target="_blank" rel="noopener">Abrir no AniList</a></p></div>
      <div class="linha"><a class="botao botao-primario" href="#usuarios">${ico("wand")} Ver recomendações</a></div>
    </section>
    <div class="grade-auto rc-metricas">${nums.map(([i, l, v, x]) => RC.metrica(i, l, v, x)).join("")}</div>
    <section class="rc-secao">
      <div class="rc-secao-cabeca"><h2>O que você ${A ? "assiste" : "lê"}</h2></div>
      ${semDados ? RC.aviso("info", "Atualizando o perfil", "Ano, origem e média do AniList chegam quando o perfil terminar de carregar de novo do AniList.") : ""}
      <div class="rc-linhas">
      ${(() => {
        /* Formatos só viram painel com 3 ou mais (nos mangás quase sempre há um só); com 2, vão numa barra dentro de "Suas notas". */
        const pGen = pn({titulo:"Gêneros", icone:"masks-theater", ajuda:"Quantas obras e, ao lado, a sua média. Na cor secundária, os que você avalia acima da sua média.", corpo:RC.barras(gen),
          anexos:[(s.genres || []).some(g => (G.get(g.genre)?.n || 0) !== g.count) ? {titulo:"Gêneros no AniList", icone:"chart-bar", ajuda:"Contagem do próprio AniList, que pode incluir planejados e obras fora desta lista.", corpo:`<div class="rc-etiquetas">${s.genres.map(g => etq(`${esc(GL[g.genre] || g.genre)} <b>${fmtN(g.count)}</b>`)).join("")}</div>`} : null]});
        const pNotas = pn({titulo:"Suas notas", icone:"star", ajuda:"Quantas obras com cada nota, de 1 a 10 (notas com decimal arredondadas).", corpo:RC.colunas(H, {titulo:"Distribuição das suas notas", escala:"nota", altura:10, vazio:"Você ainda não deu notas."}),
          anexos:[{titulo:"Situação na lista", icone:"list", corpo:RC.proporcao(STATUS_ORDER.map(([k, l]) => ({rotulo:l, valor:cnt[k]})), {manterOrdem:true})},
                  formatos.length === 2 ? {titulo:"Formatos", icone:"category", corpo:RC.proporcao(formatos)} : null]});
        const pVoce = pn({titulo:"Você e o AniList", icone:"scale", ajuda:`A sua nota menos a média do AniList, por gênero (pelo menos 3 obras com nota).${dN ? ` No geral: <b>${sinal(dS / dN)}</b>.` : ""}`, corpo:RC.divergentes(difVis.map(x => ({rotulo:GL[x.g] || x.g, valor:x.v, texto:`<b>${sinal(x.v)}</b>`, dica:`${GL[x.g] || x.g}: ${sinal(x.v)} em relação à média do site, em ${x.n} obras`})), {vazio:"Ainda sem notas suficientes."}), nota:"À direita, onde você é mais generoso que o site; à esquerda, mais exigente."});
        const pDec = pn({titulo:"Décadas de lançamento", icone:"calendar", corpo:RC.colunas(decs, {titulo:"Obras por década", altura:decs.length <= 3 ? 7 : 12}),
          anexos:[{titulo:"Origem", icone:"world", corpo:RC.proporcao(origem)}]});
        if(formatos.length >= 3) return RC.linha(pGen, [pNotas, pn({titulo:"Formatos", icone:"category", corpo:RC.barras(formatos)})]) + RC.linha(pVoce, pDec);
        return RC.linha(pGen, [pNotas, pDec]) + RC.linha(pVoce);
      })()}
      </div>
    </section>
    ${favObras.length ? `<section class="rc-secao"><div class="rc-secao-cabeca"><h2>Seus favoritos no AniList</h2><p>Na ordem do seu perfil.</p></div><div class="grade-auto grade-midia rc-capas">${favObras.map(m => { const e = S.lists[t].get(m.id); return `<a class="cartao-midia" href="${esc(m.siteUrl)}" target="_blank" rel="noopener" title="${esc(ttl(m))}"><div class="cartao-midia-capa"><img src="${esc(capaGrande(m.coverImage?.medium))}" alt="" loading="lazy">${e?.score ? `<span class="cartao-midia-nota">${ico("star")} ${fmtScore(e.score)}</span>` : ""}</div><span class="cartao-midia-titulo">${esc(ttl(m))}</span><span class="cartao-midia-meta">${[FL[m.format], e?.media?.startDate?.year].filter(Boolean).join(" · ")}</span></a>`; }).join("")}</div></section>` : ""}
    ${tops.length ? `<section class="rc-secao"><div class="rc-secao-cabeca"><h2>Suas maiores notas</h2></div><div class="grade-auto grade-midia rc-capas">${tops.map(e => `<a class="cartao-midia" href="${esc(e.media.siteUrl)}" target="_blank" rel="noopener" title="${esc(ttl(e.media))}"><div class="cartao-midia-capa"><img src="${esc(capaGrande(e.media.coverImage?.medium))}" alt="" loading="lazy"><span class="cartao-midia-nota">${ico("star")} ${fmtScore(e.score)}</span></div><span class="cartao-midia-titulo">${esc(ttl(e.media))}</span><span class="cartao-midia-meta">${[FL[e.media.format], e.media.startDate?.year, e.mais ? `mais ${e.mais} da franquia` : ""].filter(Boolean).join(" · ")}</span></a>`).join("")}</div></section>` : ""}
    ${favS.length || favE.length ? `<section class="painel rc-explica">${ico("heart")}<div><h2>Staff e estúdios favoritos</h2>
      <p>Só os favoritos do AniList que trabalharam em ${NOME_TIPO} da sua lista. Obras com eles ganham até 30% a mais nas recomendações.</p>
      <div class="rc-etiquetas" style="margin-top: var(--e-3)">${favE.map(x => etq(ico("building") + " " + esc(x.name), "secundaria")).join("")}${favS.map(x => etq(ico("user") + " " + esc(x.name?.full || ""), "secundaria")).join("")}</div></div></section>` : ""}
`;
}

/* ---------- recomendador: roda no servidor ----------
   Base pelas franquias (nota média da franquia, faixas boa/neutra/ruim em torno da sua média, favoritos com bônus),
   recomendações dos usuários do AniList e uma obra por franquia, sem as que você já começou. A ordem vem pronta;
   aqui ficam só os filtros, em filtered(). */
async function ensureCands(t){
  const k = K(t), visao = S.visao;
  if(S.busyT[k]){ S.again[k] = true; return; }
  S.busyT[k] = true;
  const aqui = () => S.mode === t && S.visao === visao;
  try{
    do{
      S.again[k] = false;
      const F = S.F[t];
      const r = await tarefa("recomendar", {nome:S.user.name, tipo:t, visao, unscored:F.unscored, formats:[...F.formats],
        verVistos:F.showDone || F.showDropped, favBonus:FAV_BONUS, popularidade:POP_AJUSTE}, (m, p) => { if(aqui()) busy(m, p ?? undefined); });
      idle();
      S.base[t] = r.base;
      if(aqui()) renderBase(t);
      if(aqui()) $("#rec-sub").textContent = r.pos
        ? `Baseado em ${r.pos} ${t === "ANIME" ? "animes que você viu ou está vendo" : "mangás que você leu ou está lendo"}${visao === "conteudo" ? ": estúdios, staff, tags e gêneros de que você mais gosta" : ""}.` : "";
      if(!r.pos){
        S.cands[k] = new Map();
        if(aqui()) renderRecs("Nenhum título serviu de base. Dê nota a alguns títulos no AniList ou ative “Usar completos sem nota”.");
        continue;
      }
      const cands = new Map(), pool = new Set();
      for(const [ord, c] of r.cands.entries()){ c.ord = ord; cands.set(c.m.id, c); (c.m.tags || []).forEach(x => { if(!x.isMediaSpoiler) pool.add(x.name); }); }
      S.cands[k] = cands; S.tagPool[t] = pool;
      if(aqui()) renderRecs();
    }while(S.again[k]);
  }catch(e){ fail(e); }
  finally{ S.busyT[k] = false; }
}

function filtered(t, ignoreDub){
  const F = S.F[t], out = [];
  const gInc = Object.keys(F.genres).filter(g => F.genres[g] === 1);
  const gEx = Object.keys(F.genres).filter(g => F.genres[g] === -1);
  const yf = parseInt(F.yearFrom, 10), yt = parseInt(F.yearTo, 10);
  for(const c of S.cands[K(t)].values()){
    const m = c.m, e = S.lists[t].get(m.id);
    if(!e && S.favs?.[t]?.has(m.id)) continue;
    if(e){
      const st = e.status;
      const ok = (st === "PLANNING" && F.showPlan) || (st === "DROPPED" && F.showDropped) || (st === "COMPLETED" && F.showDone);
      if(!ok) continue;
    }
    if(!F.formats.has(m.format)) continue;
    if(!F.adult && m.isAdult) continue;
    if(F.country && m.countryOfOrigin !== F.country) continue;
    if(t === "ANIME" && F.dub && !ignoreDub && dubState(F.dub, m) !== 1) continue;
    if(F.status === "done" && m.status !== "FINISHED") continue;
    if(F.status === "ongoing" && m.status !== "RELEASING" && m.status !== "HIATUS") continue;
    const g = m.genres || [], tags = m.tags || [];
    const tem = (k, rank) => k.startsWith("tag:") ? tags.some(x => x.name === k.slice(4) && x.rank >= rank) : g.includes(k);
    if(gInc.some(x => !tem(x, 50)) || gEx.some(x => tem(x, 60))) continue;
    const y = m.startDate?.year;
    if(yf && (!y || y < yf)) continue;
    if(yt && (!y || y > yt)) continue;
    if(F.length !== "any"){
      const len = t === "ANIME" ? m.episodes : m.chapters, [a, b] = LEN[t][F.length];
      if(!len || len < a || len > b) continue;
    }
    if(F.minAvg && (m.averageScore || 0) < F.minAvg) continue;
    if(F.pop === "gem" && !((m.popularity || 0) < POP[t].gem && (m.averageScore || 0) >= 70)) continue;
    if(F.pop === "popular" && (m.popularity || 0) < POP[t].pop) continue;
    /* staff e estúdios favoritos em comum: o servidor já contou na nota; aqui é só para mostrar */
    const favPessoas = (m.staff?.nodes || []).filter(x => S.favTipo?.staff.has(x.id)).map(x => x.name?.full);
    const favEstudios = (m.studios?.nodes || []).filter(x => S.favTipo?.estudios.has(x.id)).map(x => x.name);
    const favNomes = [...favEstudios, ...favPessoas].filter(Boolean);
    out.push({...c, mine:e || null, favNomes});
  }
  const by = {match:(a, b) => a.ord - b.ord, score:(a, b) => (b.m.averageScore || 0) - (a.m.averageScore || 0),
    pop:(a, b) => (b.m.popularity || 0) - (a.m.popularity || 0), new:(a, b) => dnum(b.m.startDate) - dnum(a.m.startDate)};
  return out.sort(by[F.sort] || by.match);
}

function mineEtq(e, t){
  if(!e) return "";
  const nota = e.score > 0 ? `, nota ${fmtScore(e.score)}` : "";
  if(e.status === "PLANNING") return etq("Nos seus planejados", "info");
  if(e.status === "DROPPED") return etq("Você abandonou" + nota, "erro");
  if(e.status === "COMPLETED") return etq((t === "MANGA" ? "Você já leu" : "Você já viu") + nota, "sucesso");
  return "";
}

function joinNames(list){
  const seen = new Set(), names = [];
  for(const m of list){ if(!seen.has(m.id)){ seen.add(m.id); names.push(esc(ttl(m))); } }
  const shown = names.slice(0, 3), rest = names.length - shown.length;
  const txt = shown.length > 1 ? shown.slice(0, -1).join(", ") + " e " + shown[shown.length - 1] : (shown[0] || "");
  return txt + (rest > 0 ? ` <b>(+${rest})</b>` : "");
}

function obraCard({m, cover, pos, nota, compat, linhas, etqs, rodape, oculta}){
  return `<article class="painel rc-obra ral-obra"${oculta ? " data-oculto" : ""}>
    <a class="rc-capa" href="${esc(m.siteUrl)}" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true">${cover ? `<img src="${esc(cover)}" alt="" loading="lazy">` : `<span>${esc(ttl(m))}</span>`}${pos ? `<span class="rc-posicao">${pos}</span>` : ""}</a>
    <div class="rc-obra-corpo"><div class="rc-obra-topo"><h3><a href="${esc(m.siteUrl)}" target="_blank" rel="noopener">${esc(ttl(m))}</a></h3>${nota || compat ? `<div class="rc-pontos">${compat ? `<span title="Quanto combina com você, em relação à melhor sugestão da lista (100)"><b data-acima>${compat}</b>combina</span>` : ""}${nota ? `<span title="Média no AniList, de 0 a 10"><strong>${nota}</strong>no AniList</span>` : ""}</div>` : ""}</div>${linhas}
    ${etqs ? `<div class="rc-etiquetas">${etqs}</div>` : ""}${rodape || ""}</div></article>`;
}
function esqueletos(n){
  return Array.from({length:n}, () => `<div class="painel rc-esqueleto" aria-hidden="true"><span class="esqueleto esqueleto-capa"></span><div class="pilha"><span class="esqueleto esqueleto-texto" style="width:80%"></span><span class="esqueleto esqueleto-texto" style="width:55%"></span><span class="esqueleto esqueleto-texto" style="width:65%"></span></div></div>`).join("");
}
function recCard(c, i, t){
  const m = c.m;
  const len = t === "ANIME" ? (m.episodes ? `${m.episodes} ep.` : "") : (m.chapters ? `${m.chapters} cap.` : "");
  const meta = [FL[m.format] || m.format, CTRY[m.countryOfOrigin], m.startDate?.year, len].filter(Boolean).join(", ");
  const deFav = c.from.filter(f => f.fav).length;
  const why = joinNames(c.from.slice().sort((a, b) => (b.boa - a.boa) || (b.v - a.v)).map(f => f.m)) + (deFav ? ` <span class="ral-de-fav">${ico("heart")} ${deFav === 1 ? "um dos seus favoritos" : deFav + " dos seus favoritos"}</span>` : "");
  return obraCard({m, cover:m.coverImage?.large, pos:i + 1, compat:c.compat, nota:m.averageScore ? fmtScore(m.averageScore/10) : "",
    linhas:`<p class="ral-obra-meta">${esc(meta)}</p>
      ${why ? `<p class="ral-motivo"><b>Por causa de</b> ${why}</p>` : ""}
      ${c.exp?.length ? `<ul class="rc-motivos" aria-label="Por que recomendei">${c.exp.map(x => `<li data-sinal="mais">${ico(x.icone)}<span>${esc(x.rot)}: <b>${esc(x.rot === "Gênero" ? (GL[x.nome] || x.nome) : x.nome)}</b> <em>${x.n} vistas, como ${esc(x.por)}</em></span></li>`).join("")}</ul>` : ""}
      ${c.descoberta ? `<p class="ral-motivo pequeno">${ico("compass")} Descoberta: menos conhecido, mas com motivo para combinar com você</p>` : ""}
      ${c.favNomes?.length ? `<p class="ral-motivo"><span class="ral-de-fav">${ico("heart")} ${c.favNomes.length === 1 ? "Favorito seu" : "Favoritos seus"}: ${esc(c.favNomes.join(", "))}</span></p>` : ""}`,
    etqs: mineEtq(c.mine, t) + (t === "ANIME" && S.F.ANIME.dub && dubState(S.F.ANIME.dub, m) === 1 ? etq("Dublado em " + DUB_LANGS[S.F.ANIME.dub], "sucesso") : "") + statusEtq(m.status) + (m.genres || []).slice(0, 3).map(g => etq(esc(GL[g] || g))).join(""),
    rodape:`<div class="rc-acoes"><button type="button" class="botao botao-terciario" data-esconder="${m.id}" aria-label="Não mostrar mais ${esc(ttl(m))}">${ico("eye-off")} Não mostrar</button></div>`});
}

/* filtros ligados, para as fichas acima da lista */
function ativos(t){
  const F = S.F[t], out = [], add = (rotulo, muda) => out.push({rotulo, tirar:refaz => { muda(); if(refaz){ renderSide(t); renderBase(); rerender(); } }});
  if(F.status !== "any") add(F.status === "done" ? "Completa" : "Em lançamento", () => F.status = "any");
  if(F.length !== "any"){ const [a, b] = LEN[t][F.length], u = t === "ANIME" ? "ep." : "cap."; add(b > 1e8 ? `${a} ${u} ou mais` : `${a} a ${b} ${u}`, () => F.length = "any"); }
  const padrao = defF(t).formats;
  if(F.formats.size !== padrao.size || [...F.formats].some(x => !padrao.has(x))) add(F.formats.size ? "Só " + FORMATS[t].filter(([k]) => F.formats.has(k)).map(([, l]) => l).join(", ") : "Nenhum formato", () => F.formats = defF(t).formats);
  if(F.country) add(CTRY[F.country], () => F.country = "");
  if(F.dub) add("Dublado em " + DUB_LANGS[F.dub], () => F.dub = "");
  for(const [g, v] of Object.entries(F.genres)) add((v === -1 ? "Sem " : "") + (GENEROS_TEMAS.find(([k]) => k === g)?.[1] || g), () => delete F.genres[g]);
  if(F.yearFrom || F.yearTo) add(textoAnos(F), () => { F.yearFrom = F.yearTo = ""; });
  if(F.minAvg) add(`Média ${F.minAvg}% ou mais`, () => F.minAvg = 0);
  if(F.pop !== "any") add(F.pop === "gem" ? "Joias escondidas" : "Populares", () => F.pop = "any");
  return out;
}

/* ---------- esconder: tira a obra (e a franquia) das listas, guardado no servidor ---------- */
const urlEscondidas = (id) => `escondidas?nome=${encodeURIComponent(S.user.name)}&tipo=${TIPO}${id ? "&id=" + id : ""}`;
async function esconder(id){
  const c = S.cands[K(TIPO)]?.get(id); if(!c) return;
  const chaves = Object.keys(S.cands).filter(k => S.cands[k]?.has?.(id)), antes = chaves.map(k => [k, S.cands[k]]);
  try{
    await postar("escondidas", {nome:S.user.name, tipo:TIPO, id, titulo:ttl(c.m)});
    for(const [k, m] of antes) S.cands[k] = new Map([...m].filter(([x]) => x !== id));
    renderRecs();
    OpenDesign.toast({texto:`${ttl(c.m)} não aparece mais.`, acao:{rotulo:"Desfazer", ao:async () => {
      try{ await api(urlEscondidas(id), {method:"DELETE"}); for(const [k, m] of antes) S.cands[k] = m; renderRecs(); }catch(e){ fail(e); }
    }}});
  }catch(e){ fail(e); }
}
async function renderEscondidas(){
  const box = $("#escondidas"); if(!box) return;
  const linha = (t) => `<p class="linha-config texto-2">${t}</p>`;
  if(!S.user){ box.innerHTML = linha("Abra um perfil para ver o que você escondeu."); return; }
  try{
    const L = (await api(urlEscondidas())).reverse();
    box.innerHTML = L.length ? L.map(a => `<div class="linha-config">${ico("eye-off")}<span class="linha-texto"><span class="linha-titulo">${esc(a.nome)}</span></span><button type="button" class="botao" data-mostrar="${esc(a.alvo.slice(5))}">Mostrar de novo</button></div>`).join("")
      : linha(`Nada escondido. Use o botão Não mostrar em qualquer ${TIPO === "ANIME" ? "anime" : "mangá"} recomendado.`);
  }catch(e){ box.innerHTML = linha(esc(e.message)); }
}
document.addEventListener("click", async ev => {
  const b = ev.target.closest("[data-esconder], [data-mostrar]"); if(!b) return;
  if(b.dataset.esconder){ esconder(+b.dataset.esconder); return; }
  try{ await api(urlEscondidas(b.dataset.mostrar), {method:"DELETE"}); S.cands = {}; renderEscondidas(); }catch(e){ fail(e); }
});

function renderRecs(msg, fromDub){
  const t = S.mode, box = $("#resultados"), F = S.F[t];
  const vazio = (icon, txt, passo = "", acao = "") => `<div class="vazio">${ico(icon)}<strong>${txt}</strong>${passo ? `<span class="pequeno">${passo}</span>` : ""}${acao}</div>`;
  if(msg){ box.innerHTML = vazio("search-off", "Nada para recomendar ainda", msg); $("#contagem").textContent = ""; $("#mais").hidden = true; S.list = []; return; }
  if(!S.cands[K(t)]) return;
  box.removeAttribute("aria-busy");
  const list = filtered(t); S.list = list;
  RC.filtrosAtivos($("#v-rec .rc-barra-acoes"), ativos(t));
  const dubOn = t === "ANIME" && F.dub;
  const pend = dubOn && filtered(t, true).some(c => dubState(F.dub, c.m) === undefined);
  $("#contagem").textContent = `${list.length} sugest${list.length === 1 ? "ão" : "ões"}${pend ? " até agora" : ""}`;
  if(!list.length){
    box.innerHTML = pend ? (S.dubBusy || !fromDub ? vazio("hourglass", `Conferindo quais animes têm dublagem em ${DUB_LANGS[F.dub]}`, "Os resultados aparecem aqui assim que forem confirmados.")
        : vazio("hourglass", "Ainda faltam animes para conferir", "A busca para depois de um tempo para não pesar no AniList.", `<button type="button" class="botao botao-primario" data-act="dubmore">${ico("search")} Continuar procurando</button>`))
      : dubOn ? vazio("search-off", `Nenhum anime dublado em ${DUB_LANGS[F.dub]} passou pelos filtros`,
          F.dub === "PORTUGUESE" && !S.dubDB ? "Atualize o banco de dublagem para incluir os dados da Dublapédia." : "Afrouxe os outros filtros ou escolha outro idioma.",
          F.dub === "PORTUGUESE" && !S.dubDB ? `<a class="botao botao-primario" href="#configuracoes">${ico("refresh")} Ir para o banco de dublagem</a>` : "")
        : vazio("search-off", "Nada passou pelos filtros", "Tente afrouxar a situação, o tamanho ou os gêneros.", `<button type="button" class="botao botao-primario" data-act="limpar-filtros">${ico("restore")} Limpar filtros</button>`);
    $("#mais").hidden = true;
  }else{
    const n = Math.min(S.shown, list.length);
    box.innerHTML = list.slice(0, n).map((c, i) => recCard(c, i, t)).join("");
    $("#mais").hidden = n >= list.length && !pend;
  }
  if(dubOn) dubInfo();
  if(dubOn && !fromDub) ensureDubs();
}

const DUB_LANGS = {PORTUGUESE:"português", ENGLISH:"inglês", SPANISH:"espanhol", ITALIAN:"italiano", FRENCH:"francês", GERMAN:"alemão"};
const DUB_RE = {PORTUGUESE:/^portugu/i, ENGLISH:/^english/i, SPANISH:/^spanish/i, ITALIAN:/^italian/i, FRENCH:/^french/i, GERMAN:/^german/i};
/* Cache durável: se um anime tem dublagem não muda de um dia para o outro. */
/* O resultado de cada consulta fica no cache do servidor (30 dias); aqui, só nesta aba. */
const saveDubs = () => {};

/* 1 = dublado, 0 = não achou, undefined = ainda não conferido */
function dubState(L, m){
  if(L === "PORTUGUESE" && S.dubDB?.ids.has(m.id)) return 1;
  const a = S.dubA[L]?.[m.id];
  return a === undefined ? undefined : (a ? 1 : 0);
}

function dubInfo(){
  const el = $("#dub-info"), F = S.F.ANIME; if(!el || !F.dub) return;
  const pre = filtered("ANIME", true);
  let ok = 0, no = 0, db = 0;
  for(const c of pre){
    const v = dubState(F.dub, c.m);
    if(v === 1){ ok++; if(F.dub === "PORTUGUESE" && S.dubDB?.ids.has(c.m.id)) db++; } else if(v === 0) no++;
  }
  el.textContent = F.dub === "PORTUGUESE" && S.dubDB
    ? `Conferidos ${ok + no} de ${pre.length}: ${ok} dublados (${db} pela Dublapédia, ${ok - db} pelo AniList).`
    : `Conferidos ${ok + no} de ${pre.length}: ${ok} com dublagem registrada no AniList.`;
}

/* Confere a dublagem só dos animes que já passaram pelos outros filtros, na ordem do ranking,
   até ter o bastante para a página atual. */
async function ensureDubs(){
  const L = S.F.ANIME.dub;
  if(!L || S.mode !== "ANIME" || !S.cands[K("ANIME")]) return;
  if(S.dubBusy){ S.dubAgain = true; return; }
  S.dubBusy = true;
  const A = (S.dubA[L] ||= {});
  try{
    for(let round = 0; round < 12; round++){
      const F = S.F.ANIME;
      if(F.dub !== L || S.mode !== "ANIME") break;
      const pre = filtered("ANIME", true);
      const have = pre.filter(c => dubState(L, c.m) === 1).length;
      if(have >= S.shown) break;
      const unknownA = pre.filter(c => dubState(L, c.m) === undefined);
      if(unknownA.length){
        const chunk = unknownA.slice(0, 50).map(c => c.m.id);
        busy(`Conferindo no AniList a dublagem em ${DUB_LANGS[L]} de ${chunk.length} animes…`, 0);
        Object.assign(A, await postar("dublagem", {idioma:L, ids:chunk}));
        setProg(1);
        saveDubs(); idle(); renderRecs(null, true);
        continue;
      }
      break;
    }
    saveDubs(); idle();
  }catch(e){ saveDubs(); fail(e); }
  finally{
    S.dubBusy = false;
    if(S.dubAgain){ S.dubAgain = false; ensureDubs(); }
    else if(S.mode === "ANIME") renderRecs(null, true);
  }
}

function rerender(){ S.shown = 30; renderRecs(); }

/* ---------- filtros ---------- */
function ficha(label, attrs, on, cls = ""){ return `<button type="button" class="rc-ficha" ${attrs} aria-pressed="${on}"${cls ? ` data-estado="excluir"` : ""}>${label}</button>`; }
function seg(group, opts, cur, label){
  return `<div class="segmentado" role="radiogroup" aria-label="${label}">${opts.map(([v, l]) =>
    `<label><input type="radio" name="f-${group}" value="${v}" data-radio="${group}" ${cur === v ? "checked" : ""}><span>${l}</span></label>`).join("")}</div>`;
}
function chave(k, on, label, hint){
  return `<label class="ral-chave"><span><span>${label}</span>${hint ? `<small class="ajuda">${hint}</small>` : ""}</span><input type="checkbox" class="interruptor" role="switch" data-k="${k}" ${on ? "checked" : ""}></label>`;
}

/* Ano de lançamento: barra com dois pontos; nas pontas, sem limite. */
const ANO_MIN = 1960, ANO_MAX = new Date().getFullYear() + 1;
const textoAnos = F => F.yearFrom && F.yearTo ? `${F.yearFrom} a ${F.yearTo}` : F.yearFrom ? `${F.yearFrom} em diante` : F.yearTo ? `até ${F.yearTo}` : "qualquer ano";
let anoTimer = null;
/* Resumo da base no painel de filtros: a média usada e quantas franquias caíram em cada classe. */
function renderBase(t){
  const el = $("#base-info"), b = S.base[t];
  if(!el || !b) return;
  const m = fmtScore(Math.round(b.media*10)/10);
  el.innerHTML = (b.propria ? `Sua média: <b>${m}</b> (${b.n} notas).` : `Média fixa de <b>${m}</b>: você tem ${b.n} nota${b.n === 1 ? "" : "s"}, e a média própria vale a partir de ${MIN_NOTAS}.`)
    + `<br>Franquias boas (nota ${fmtScore(Math.round((b.media + 1)*10)/10)} ou mais): ${b.boas}<br>Neutras: ${b.neutras}<br>Ruins (${fmtScore(Math.round((b.media - 1)*10)/10)} ou menos): ${b.ruins}, e o que elas recomendam perde pontos.`;
}
function renderSide(t){
  const F = S.F[t], A = t === "ANIME";
  const lenL = A ? [["any","Qualquer"],["short","Até 13 ep."],["medium","14 a 26"],["long","27 ou mais"]]
                 : [["any","Qualquer"],["short","Até 50 cap."],["medium","51 a 150"],["long","151 ou mais"]];
  const origins = A ? [["","Todas"],["JP","Japão"],["CN","China (donghua)"],["KR","Coreia"]]
                    : [["","Todas"],["JP","Mangá (Japão)"],["KR","Manhwa (Coreia)"],["CN","Manhua (China)"]];
  $("#filtros").innerHTML = `
  <div class="rc-filtros-topo"><h2>${ico("adjustments-horizontal")} Filtros</h2><button type="button" class="botao botao-terciario" data-act="reset">${ico("restore")} Limpar</button></div>
  <div class="ral-grupo"><h3>Base do seu gosto</h3>
    <p class="pequeno" id="base-info"></p>
    ${chave("unscored", F.unscored, "Usar completos sem nota", "Entram com peso neutro.")}
  </div>
  <div class="ral-grupo"><h3>Situação da obra</h3>
    ${seg("status", [["any","Qualquer"],["done","Completa"],["ongoing","Em lançamento"]], F.status, "Situação da obra")}
    <small class="ajuda">${A ? "Completa vale para aquela temporada. A aba Novidades mostra se saiu continuação." : "Completa quer dizer que a publicação já terminou."}</small>
  </div>
  <div class="ral-grupo"><h3>Tamanho</h3>
    ${seg("length", lenL, F.length, "Tamanho")}
    ${A ? "" : `<small class="ajuda">Só considera obras com total de capítulos conhecido.</small>`}
  </div>
  <div class="ral-grupo"><h3>Formato</h3><div class="rc-fichas">${FORMATS[t].map(([k, l]) => ficha(l, `data-fmt="${k}"`, F.formats.has(k))).join("")}</div></div>
  <div class="ral-grupo"><h3>Origem</h3><select class="selecao" data-k="country" aria-label="Origem">${origins.map(([v, l]) => `<option value="${v}" ${F.country === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
  ${A ? `<div class="ral-grupo"><h3>Dublagem</h3><select class="selecao" data-k="dub" aria-label="Idioma da dublagem">${[["","Qualquer"],...Object.entries(DUB_LANGS).map(([k, l]) => [k, l[0].toUpperCase() + l.slice(1)])].map(([v, l]) => `<option value="${v}" ${F.dub === v ? "selected" : ""}>${l}</option>`).join("")}</select>
    <small class="ajuda">${S.dubDB ? `Português usa o banco da Dublapédia (${S.dubDB.ids.size} animes) e completa com o AniList.` : `Para português, <a href="#configuracoes">atualize o banco de dublagem</a> em Configurações. Sem ele, só o AniList é consultado.`}</small>
    <small class="ajuda" id="dub-info"></small></div>` : ""}
  <div class="ral-grupo"><h3>Gêneros e temas</h3>
    <div class="rc-fichas">${GENEROS_TEMAS.map(([k, l]) => { const v = F.genres[k] || 0; return ficha(l, `data-genre="${k}" title="${v === -1 ? "Excluído" : v === 1 ? "Exigido" : ""}"`, v === 1, v === -1 ? "ral-excluida" : ""); }).join("")}</div>
    <small class="ajuda">Toque uma vez para exigir e outra para excluir.</small>
  </div>
  <div class="ral-grupo"><h3>Ano de lançamento</h3>
    <div class="ral-faixa"><div class="ral-faixa-topo"><span>De um ano a outro</span><output id="ano-out">${textoAnos(F)}</output></div>
      <div class="deslizante-duplo">
        <input type="range" min="${ANO_MIN}" max="${ANO_MAX}" step="1" value="${F.yearFrom || ANO_MIN}" data-k="yearFrom" aria-label="Ano inicial">
        <input type="range" min="${ANO_MIN}" max="${ANO_MAX}" step="1" value="${F.yearTo || ANO_MAX}" data-k="yearTo" aria-label="Ano final">
      </div></div>
  </div>
  <div class="ral-grupo"><h3>Avaliação e popularidade</h3>
    <div class="ral-faixa"><div class="ral-faixa-topo"><span>Média mínima no AniList</span><output id="avg-out">${F.minAvg ? F.minAvg + "%" : "qualquer"}</output></div>
      <input type="range" min="0" max="90" step="5" value="${F.minAvg}" data-k="minAvg" aria-label="Média mínima no AniList"></div>
    ${seg("pop", [["any","Qualquer"],["gem","Joias escondidas"],["popular","Populares"]], F.pop, "Popularidade")}
    <small class="ajuda">Joias escondidas são pouco conhecidas e têm média de 70% ou mais.</small>
  </div>
  <div class="ral-grupo"><h3>Peso da popularidade</h3>
    <div class="segmentado" role="radiogroup" aria-label="Peso da popularidade">${NIVEIS_POP.map(([v, l]) => `<label><input type="radio" name="pop-ajuste" value="${v}" data-pop-ajuste ${POP_AJUSTE === v ? "checked" : ""}><span>${l}</span></label>`).join("")}</div>
    <small class="ajuda">Obras famosas tendem a subir só por serem famosas. Equilibrado tira metade dessa vantagem; Menos conhecidos tira toda.</small>
  </div>
  <div class="ral-grupo"><h3>Mostrar também</h3>
    ${chave("showPlan", F.showPlan, "O que está nos seus planejados")}
    ${chave("showDone", F.showDone, A ? "O que você já viu" : "O que você já leu", A ? "Para achar algo que valha rever." : "Para achar algo que valha reler.")}
    ${chave("showDropped", F.showDropped, "O que você abandonou", "Para decidir se vale voltar.")}
    ${chave("adult", F.adult, "Títulos +18", "Desligue para esconder.")}
  </div>
  <button type="button" class="botao botao-primario rc-fechar-filtros" data-fechar-filtros>Ver resultados</button>`;
  tornarRecolhiveis();
  OpenDesign.atualizarDeslizantes($("#filtros"));
  renderBase(t);
}

/* Cada grupo vira <details>: clicar no título recolhe ou abre, e o estado fica salvo. */
const fechados = new Set(store.get("pdl-grupos-fechados", []));
function tornarRecolhiveis(){
  $$("#filtros div.ral-grupo").forEach(g => {
    const h = g.querySelector(":scope > h3"); if(!h) return;
    const nome = h.textContent.trim();
    const d = document.createElement("details");
    d.className = "rc-grupo"; d.dataset.g = nome; d.open = !fechados.has(nome);
    const sm = document.createElement("summary");
    sm.innerHTML = `${esc(nome)}${ico("chevron-down")}`;
    const corpo = document.createElement("div"); corpo.className = "rc-grupo-corpo";
    h.remove();
    while(g.firstChild) corpo.appendChild(g.firstChild);
    d.append(sm, corpo); g.replaceWith(d);
  });
}
$("#filtros").addEventListener("toggle", ev => {
  const d = ev.target; if(!d.matches || !d.matches("details.rc-grupo")) return;
  d.open ? fechados.delete(d.dataset.g) : fechados.add(d.dataset.g);
  store.set("pdl-grupos-fechados", [...fechados]);
}, true);

function openRec(){
  const t = S.mode;
  $("#rec-titulo").textContent = t === "MANGA" ? "Mangás para você" : S.visao === "conteudo" ? "Animes por conteúdo" : "Animes por usuários";
  $("#rec-sobre").innerHTML = S.visao === "conteudo" ? `${ico("tag")} Por conteúdo` : `${ico("users")} Por usuários do AniList`;
  $("#rec-sub").textContent = "";
  $("#ordenar").value = S.F[t].sort;
  $("#sorteio").innerHTML = ""; S.spotId = null; S.shown = 30;
  renderSide(t);
  if(S.cands[K(t)]) renderRecs(); else { $("#resultados").innerHTML = esqueletos(6); $("#resultados").setAttribute("aria-busy", "true"); $("#contagem").textContent = ""; $("#mais").hidden = true; }
  ensureCands(t);
}

const side = $("#filtros");
side.addEventListener("input", ev => {
  const el = ev.target, k = el.dataset.k, F = S.F[S.mode];
  if(k === "minAvg"){ F.minAvg = +el.value; $("#avg-out").textContent = F.minAvg ? F.minAvg + "%" : "qualquer"; rerender(); }
  else if(k === "yearFrom" || k === "yearTo"){
    const v = +el.value;
    F[k] = (k === "yearFrom" && v <= ANO_MIN) || (k === "yearTo" && v >= ANO_MAX) ? "" : String(v);
    $("#ano-out").textContent = textoAnos(F);
    clearTimeout(anoTimer); anoTimer = setTimeout(rerender, 120);
  }
});
side.addEventListener("change", ev => {
  const el = ev.target, k = el.dataset.k, F = S.F[S.mode];
  if(el.hasAttribute("data-pop-ajuste")){
    POP_AJUSTE = el.value; store.set("pdl-pop-ajuste:" + TIPO, POP_AJUSTE);
    for(const key of Object.keys(S.cands)) if(key.startsWith(S.mode)) S.cands[key] = null;
    $("#resultados").innerHTML = esqueletos(6); ensureCands(S.mode); return;
  }
  if(el.dataset.radio){ F[el.dataset.radio] = el.value; rerender(); return; }
  if(el.type === "checkbox" && k){ F[k] = el.checked; if(k === "unscored" || k === "showDone" || k === "showDropped"){ for(const key of Object.keys(S.cands)) if(key.startsWith(S.mode) && key !== K(S.mode)) S.cands[key] = null; ensureCands(S.mode); } else rerender(); }
  else if(k === "country" || k === "dub"){ F[k] = el.value; rerender(); }
});
side.addEventListener("click", ev => {
  const b = ev.target.closest("button"); if(!b) return;
  const F = S.F[S.mode];
  if(b.dataset.fmt){
    const k = b.dataset.fmt; F.formats.has(k) ? F.formats.delete(k) : F.formats.add(k);
    b.setAttribute("aria-pressed", F.formats.has(k)); rerender();
  }else if(b.dataset.genre){
    const k = b.dataset.genre, cur = F.genres[k] || 0, v = cur === 0 ? 1 : cur === 1 ? -1 : 0;
    if(v) F.genres[k] = v; else delete F.genres[k];
    b.setAttribute("aria-pressed", v === 1); v === -1 ? b.dataset.estado = "excluir" : delete b.dataset.estado;
    b.title = v === -1 ? "Excluído" : v === 1 ? "Exigido" : "";
    rerender();
  }else if(b.dataset.act === "reset"){
    const sort = F.sort; S.F[S.mode] = defF(S.mode); S.F[S.mode].sort = sort;
    renderSide(S.mode); ensureCands(S.mode);
  }
});

$("#ordenar").addEventListener("change", ev => { S.F[S.mode].sort = ev.target.value; rerender(); });
$("#mais").addEventListener("click", () => { S.shown += 30; renderRecs(); });

function surprise(){
  const pool = (S.list || []).slice(0, 25);
  if(!pool.length) return;
  let c, tries = 0;
  do{ c = pool[Math.floor(Math.random()*pool.length)]; }while(pool.length > 1 && c.m.id === S.spotId && ++tries < 10);
  S.spotId = c.m.id;
  $("#sorteio").innerHTML = `<div class="rc-sorteio"><div class="rc-sorteio-topo"><h2>${ico("arrows-shuffle")} Sorteado entre as ${pool.length} melhores sugestões</h2><div class="linha"><button type="button" class="botao" data-act="again">${ico("arrows-shuffle")} Sortear outro</button><button type="button" class="botao botao-terciario" data-act="closespot">${ico("x")} Fechar</button></div></div>${recCard(c, pool.indexOf(c), S.mode).replace('class="painel rc-obra', 'data-destaque class="painel rc-obra')}</div>`;
}
$("#sortear").addEventListener("click", surprise);
$("#v-rec").addEventListener("click", ev => {
  const b = ev.target.closest("button"); if(!b) return;
  if(b.dataset.act === "limpar-filtros"){
    const sort = S.F[S.mode].sort; S.F[S.mode] = defF(S.mode); S.F[S.mode].sort = sort;
    renderSide(S.mode); ensureCands(S.mode);
  }else if(b.dataset.act === "dubmore") ensureDubs();
  else if(b.dataset.act === "again") surprise();
  else if(b.dataset.act === "closespot"){ $("#sorteio").innerHTML = ""; S.spotId = null; }
});

/* ---------- novidades ---------- */
function dnum(d){ return d && d.year ? d.year*10000 + (d.month || 0)*100 + (d.day || 0) : 0; }
function fmtDate(d){
  if(!d || !d.year) return "data a definir";
  if(d.month && d.day) return new Date(d.year, d.month - 1, d.day).toLocaleDateString("pt-BR", {day:"numeric", month:"short", year:"numeric"});
  if(d.month) return new Date(d.year, d.month - 1, 1).toLocaleDateString("pt-BR", {month:"long", year:"numeric"});
  return String(d.year);
}
const fmtAir = ts => new Date(ts*1000).toLocaleDateString("pt-BR", {weekday:"long", day:"numeric", month:"short"});

/* "serie" (TV/TV_SHORT/ONA e qualquer mangá/novel/one-shot), "filme" (MOVIE) ou "extra" (OVA/SPECIAL) */
const newsCat = fmt => fmt === "MOVIE" ? "filme" : (fmt === "OVA" || fmt === "SPECIAL") ? "extra" : "serie";

const FILTROS_NOVIDADES = [
  {k:"prequel",   l:"Prequels",                        tipos:["ANIME","MANGA"]},
  {k:"paralelas", l:"Histórias paralelas e spin-offs",  tipos:["ANIME","MANGA"]},
  {k:"ovas",      l:"OVAs e especiais",                 tipos:["ANIME"]},
  {k:"filmes",    l:"Filmes na sequência",               tipos:["ANIME"]}
];
const filtrosVisiveis = ty => FILTROS_NOVIDADES.filter(f => ty === "ALL" ? f.tipos.length === 2 : f.tipos.includes(ty));

async function fetchNews(){
  S.newsLoading = true; S.newsErr = false; renderNews();
  try{
    S.news = await tarefa("novidades", {nome:S.user.name, tipo:TIPO}, (m, p) => busy(m, p ?? undefined));
    idle();
  }catch(e){ S.newsErr = true; fail(e); }
  finally{ S.newsLoading = false; if(location.hash === "#novidades") renderNews(); }
}

/* Decide se f aparece com os filtros atuais e, se sim, com qual motivo (rótulo + obras de origem).
   Sequência direta (mesma categoria de formato que a origem) sempre aparece; OVA/especial ou
   troca entre série e filme só aparecem com o filtro correspondente ligado. */
function newsRazao(f, ty, filtros){
  if(ty !== "ALL" && f.n.type !== ty) return null;
  const porRel = {};
  for(const e of f.edges) (porRel[e.rel] ||= []).push(e.src);
  if(porRel.SEQUEL){
    const cat = newsCat(f.n.format);
    const diretos = porRel.SEQUEL.filter(s => newsCat(s.format) === cat);
    if(diretos.length) return {label:"Continuação de", srcs:diretos};
    const indiretos = porRel.SEQUEL.filter(s => cat === "extra" ? filtros.has("ovas") : (newsCat(s.format) !== cat && filtros.has("filmes")));
    if(indiretos.length) return {label:"Continuação de", srcs:indiretos};
  }
  if(porRel.SIDE_STORY && filtros.has("paralelas")) return {label:"História paralela de", srcs:porRel.SIDE_STORY};
  if(porRel.SPIN_OFF && filtros.has("paralelas")) return {label:"Spin-off de", srcs:porRel.SPIN_OFF};
  if(porRel.PREQUEL && filtros.has("prequel")) return {label:"Vem antes de", srcs:porRel.PREQUEL};
  return null;
}

function newsCard(f, razao){
  const n = f.n, A = n.type === "ANIME";
  const len = A ? (n.episodes ? `${n.episodes} ep.` : "") : (n.chapters ? `${n.chapters} cap.` : "");
  const meta = [A ? "Anime" : "Mangá", FL[n.format], len].filter(Boolean).join(", ");
  let when = n.status === "NOT_YET_RELEASED" ? `Previsto: ${fmtDate(n.startDate)}.` : `Lançado em ${fmtDate(n.startDate)}.`;
  if(n.nextAiringEpisode) when += ` Episódio ${n.nextAiringEpisode.episode} sai ${fmtAir(n.nextAiringEpisode.airingAt)}.`;
  return obraCard({m:n, cover:n.coverImage?.large,
    linhas:`<p class="ral-obra-meta">${esc(meta)}</p><p class="ral-motivo"><b>${razao.label}</b> ${joinNames(razao.srcs)}</p><p class="ral-obra-meta" style="margin-top:var(--e-1)">${when}</p>`,
    etqs:(f.mine ? etq("Nos seus planejados", "info") : "") + statusEtq(n.status)});
}

function renderNews(){
  const ty = S.newsType;
  const filtros = S.newsFiltros;
  const achados = (S.news || []).map(f => ({f, r:newsRazao(f, ty, filtros)})).filter(x => x.r);
  const released = achados.filter(({f}) => f.n.status !== "NOT_YET_RELEASED").sort((a, b) => dnum(b.f.n.startDate) - dnum(a.f.n.startDate));
  const soon = achados.filter(({f}) => f.n.status === "NOT_YET_RELEASED").sort((a, b) => (dnum(a.f.n.startDate) || 9e9) - (dnum(b.f.n.startDate) || 9e9));
  const vazio = (icon, txt, passo = "", acao = "") => `<div class="vazio">${ico(icon)}<strong>${txt}</strong>${passo ? `<span class="pequeno">${passo}</span>` : ""}${acao}</div>`;
  const pending = S.newsLoading ? `<div class="rc-lista ral-obras" aria-busy="true">${esqueletos(3)}</div>`
    : S.newsErr ? vazio("circle-x", "A busca de continuações não terminou", "Confira a internet e tente de novo.", `<button type="button" class="botao botao-primario" data-act="retrynews">${ico("restore")} Tentar de novo</button>`) : "";
  const block = arr => pending || (arr.length ? `<div class="rc-lista ral-obras">${arr.map(({f, r}) => newsCard(f, r)).join("")}</div>` : vazio("circle-check", "Nenhuma continuação aqui", "Quando sair algo das obras que você completou, aparece nesta lista."));
  const head = (title, n, show = true) => `<div class="rc-secao-cabeca"><h2>${title}${show ? ` <span class="aba-contagem">${n}</span>` : ""}</h2></div>`;
  $("#novidades").innerHTML = `
    <div class="secao">
      <div class="rc-cabecalho"><div><p class="rc-sobretitulo">${ico("news")} Continuações</p><h1>Novidades na sua lista</h1><p>Continuações dos ${NOME_TIPO} que você completou e que ainda não estão na sua lista. Só ${NOME_TIPO}: o que saiu na outra mídia fica na outra página.</p></div></div>
      <div class="ral-controles-novidades">
        
        ${filtrosVisiveis(ty).map(ft => `<label class="ral-chave"><span>${ft.l}</span><input type="checkbox" class="interruptor" role="switch" data-nf="${ft.k}" ${filtros.has(ft.k) ? "checked" : ""}></label>`).join("")}
      </div>
    </div>
    <div class="rc-secao">${head("Continuações já lançadas", released.length, !!S.news)}${block(released)}</div>
    <div class="rc-secao">${head("Anunciadas", soon.length, !!S.news)}${block(soon)}</div>`;
}
function openNews(){ renderNews(); if(!S.news && !S.newsLoading && !S.newsErr) fetchNews(); }

$("#novidades").addEventListener("click", ev => {
  const b = ev.target.closest("button"); if(b && b.dataset.act === "retrynews") fetchNews();
});
$("#novidades").addEventListener("change", ev => {
  const el = ev.target;
  if(el.hasAttribute("data-nt")){ S.newsType = el.value; renderNews(); }
  else if(el.hasAttribute("data-nf")){
    el.checked ? S.newsFiltros.add(el.dataset.nf) : S.newsFiltros.delete(el.dataset.nf);
    renderNews();
  }
});

/* ---------- banco de dublagem (Dublapédia) ----------
   Roda no navegador, quando a pessoa clica em “Atualizar banco de dublagem”:
   1. lê as categorias de animes e de filmes de anime da Dublapédia (API do MediaWiki);
   2. lê o começo de cada página e tira o título original (japonês), o romaji e outros nomes;
   3. procura cada um no AniList e guarda o id que casar.
   O resultado fica salvo no navegador e pode ser exportado ou importado como JSON. */
const WIKI_PAGE = t => "https://dublagem.fandom.com/wiki/" + encodeURIComponent(t.replace(/ /g, "_"));
const WIKI_CATS = [["Categoria:Anime", "serie"], ["Categoria:Filmes de anime", "filme"]];
const DB_KEY = "pdl-dublapedia-1";
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/;

function loadDubDB(raw){
  if(!raw || raw.versao !== 1 || !Array.isArray(raw.entradas)) return null;
  return {...raw, ids:new Set(raw.entradas.filter(e => e.a).map(e => e.a))};
}
S.dubDB = null;

async function atualizarDublapedia(){
  if(S.dubUpdating) return;
  S.dubUpdating = true; renderConfig();
  try{
    const db = await esperarTarefa((await postar("dublapedia/atualizar", {})).tarefa, (m, p) => busy(m, p ?? undefined));
    S.dubDB = loadDubDB(db);
    idle();
  }catch(e){ fail(e); }
  finally{ S.dubUpdating = false; renderConfig(); }
}
async function carregarDublapedia(){
  try{ const r = await api("dublapedia"); S.dubDB = loadDubDB(r.banco); if(r.atualizando && !S.dubUpdating){ S.dubUpdating = true; renderConfig(); esperarTarefa(r.atualizando, (m, p) => busy(m, p ?? undefined)).then(db => { S.dubDB = loadDubDB(db); idle(); }).catch(fail).finally(() => { S.dubUpdating = false; renderConfig(); }); } }
  catch(e){ console.warn(e); }
}

function exportarDublapedia(){
  if(!S.dubDB) return;
  const {ids, ...db} = S.dubDB;
  const url = URL.createObjectURL(new Blob([JSON.stringify(db, null, 1)], {type:"application/json"}));
  const a = document.createElement("a");
  a.href = url; a.download = `dublagens-dublapedia-${new Date(db.atualizado).toISOString().slice(0, 10)}.json`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
async function importarDublapedia(file){
  try{
    const raw = JSON.parse(await file.text());
    const db = loadDubDB(raw);
    if(!db) throw new Error("Esse arquivo não parece ser um banco de dublagem exportado por aqui.");
    await api("dublapedia/importar", {method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify(raw)});
    S.dubDB = db; renderConfig();
  }catch(e){ fail(e); }
}

/* ---------- configurações ---------- */
function renderConfig(){
  renderEscondidas();
  $$("input[data-titulos]").forEach(i => i.checked = i.value === TIT);
  const db = S.dubDB, desc = $("#dub-db-desc"), btn = $("#atualizar-dub");
  btn.disabled = !!S.dubUpdating;
  if(S.dubUpdating) desc.textContent = "Atualizando… acompanhe o progresso no topo da página.";
  else if(db){
    const total = db.entradas.length, achados = db.ids.size;
    desc.textContent = `Atualizado em ${new Date(db.atualizado).toLocaleString("pt-BR", {dateStyle:"short", timeStyle:"short"})}. ${total} páginas na Dublapédia, ${achados} encontradas no AniList.`;
  }else desc.textContent = "Ainda não baixado. Lê os animes dublados da Dublapédia e casa com o AniList. Leva alguns minutos.";
  $("#exportar-dub").disabled = !db;
  const faltam = db ? db.entradas.filter(e => !e.a) : [];
  $("#dub-faltam").hidden = !faltam.length;
  if(faltam.length){
    $("#dub-faltam-n").textContent = faltam.length;
    $("#dub-faltam-lista").innerHTML = faltam.map(e => `<li><a href="${esc(WIKI_PAGE(e.t))}" target="_blank" rel="noopener">${esc(e.t)}</a>${e.n ? ` <span class="texto-2">${esc(e.n)}</span>` : ""}</li>`).join("");
  }
}
$$("input[data-titulos]").forEach(i => i.checked = i.value === TIT);
$$("input[data-favbonus]").forEach(i => i.checked = +i.value === FAV_BONUS);
document.addEventListener("change", ev => {
  if(!ev.target.hasAttribute || !ev.target.hasAttribute("data-favbonus")) return;
  FAV_BONUS = +ev.target.value; store.set("pdl-fav-bonus:" + TIPO, FAV_BONUS);
  if(S.user){ S.cands = {}; if(/usuarios|conteudo/.test(location.hash)) openRec(); }
});
$("#atualizar-dub").addEventListener("click", atualizarDublapedia);
$("#exportar-dub").addEventListener("click", exportarDublapedia);
$("#importar-dub").addEventListener("change", ev => { const f = ev.target.files?.[0]; if(f) importarDublapedia(f); ev.target.value = ""; });
document.addEventListener("change", ev => {
  if(!ev.target.hasAttribute || !ev.target.hasAttribute("data-titulos")) return;
  TIT = ev.target.value; store.set("pdl-titulos", TIT);
});
$("#esquecer").addEventListener("click", () => { store.del("pdl-user"); store.del("pdl-nos-1"); store.del("pdl-dubs-1"); store.del("pdl-dublapedia-1"); $$("[data-form-perfil] input[name=u]").forEach(i => { if(!S.user) i.value = ""; }); $("#esquecer .linha-descricao").textContent = "Pronto, o usuário não será mais preenchido."; });


/* ---------- tipo da página (animes ou mangás) ---------- */
document.title = (TIPO === "ANIME" ? "Animes" : "Mangás") + " · Recomendadores";
$("[data-titulo-tipo]").textContent = "Recomendador de " + NOME_TIPO;
$$("[data-tipo-texto]").forEach(el => el.textContent = NOME_TIPO);
document.querySelector("[data-marca-tipo] .icone").outerHTML = ico(TIPO === "ANIME" ? "device-tv" : "book");
$$("[data-rotulo-usuarios]").forEach(el => el.textContent = TIPO === "ANIME" ? "Por usuários" : "Recomendações");
$$("[data-nome-tipo]").forEach(el => el.textContent = TIPO === "ANIME" ? "Animes" : "Mangás");

/* ---------- configurações: sair do perfil e atualizar do AniList ---------- */
function sairDoPerfil(){
  store.del("pdl-user"); store.set("pdl-saiu", true);
  Object.assign(S, {user:null, lists:{ANIME:new Map(), MANGA:new Map()}, favs:{}, recCache:{ANIME:new Map(), MANGA:new Map()}, cands:{ANIME:null, MANGA:null}, news:null, favTipo:null});
  $$("input[name=u]").forEach(i => i.value = "");
  $$("[data-com-perfil]").forEach(el => el.hidden = true);
  $("#config").hidden = true; $('[data-od-alternar="config"]')?.setAttribute("aria-expanded", "false");
  if(location.hash === "#perfil") route(); else location.hash = "#perfil";
}
$("#cfg-sair").addEventListener("click", sairDoPerfil);
$("#cfg-atualizar").addEventListener("click", () => { if(!S.user) return; $("#config").hidden = true; loadUser(S.user.name); });

/* ---------- início ---------- */
document.addEventListener("submit", ev => {
  const f = ev.target.closest("[data-form-perfil]"); if(!f) return;
  ev.preventDefault(); loadUser(f.querySelector("input[name=u]").value);
});
let saved = store.get("pdl-user", "");
if(saved) $$("input[name=u]").forEach(i => i.value = saved);
window.addEventListener("hashchange", route);
(async () => {
  carregarDublapedia();
  /* "Sair do perfil" grava pdl-saiu: aí a página não abre sozinha o último perfil do servidor */
  if(!saved && !store.get("pdl-saiu", false)) saved = (await fetch("../api/perfis").then(r => r.json()).catch(() => ({}))).animes?.usuario || "";
  if(saved){
    try{ const P = await api("perfil?nome=" + encodeURIComponent(saved)); usarPerfil(P); }catch(e){ /* ainda não carregado neste servidor */ }
  }
  route();
  /* Perfil salvo antes de 17/12/2026 não tem ano, origem e média do AniList (os gráficos ficavam vazios):
     carrega de novo do AniList, sem mudar de tela. */
  if(S.user && perfilDesatualizado()){
    try{
      busy("Atualizando o perfil com os dados novos do AniList…", .1);
      const P = await tarefa("carregar", {nome:S.user.name}, (m, p) => busy(m, p ?? undefined));
      usarPerfil(P); idle(); route();
    }catch(e){ fail(e); }
  }
})();
function perfilDesatualizado(){
  const todas = [...S.lists.ANIME.values(), ...S.lists.MANGA.values()];
  return todas.length > 0 && !todas.some(e => e.media && "averageScore" in e.media && "startDate" in e.media);
}
})();
