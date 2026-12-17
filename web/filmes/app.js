/* Recomendador de filmes: a página. Os dados e o motor ficam no servidor (/api/filmes/…); aqui só a interface. */
"use strict";
/* ---------- utilidades ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = RC.esc;
const nk = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
const fmt1 = n => Number(n).toFixed(1).replace(".", ",");
const fmtN = n => Number(n || 0).toLocaleString("pt-BR");
const stars = r => r ? "★".repeat(Math.floor(r)) + (r % 1 ? "½" : "") : "";
const listPt = a => a.length > 1 ? a.slice(0, -1).join(", ") + " e " + a[a.length - 1] : (a[0] || "");
const today = () => new Date().toISOString().slice(0, 10);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const yearOf = d => +(String(d || "").slice(0, 4)) || null;
const DAY = 864e5;

const ico = RC.ico;
function fatal(m){ const e = new Error(m); e.fatal = true; return e; }
async function fetchT(url, ms = 15000, opt = {}){
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try{ return await fetch(url, {...opt, signal:c.signal}); } finally{ clearTimeout(t); }
}
async function pool(items, n, fn, onProg){
  let i = 0, done = 0, fe = null;
  const run = async () => {
    while(i < items.length && !fe){
      const k = i++;
      try{ await fn(items[k], k); }catch(e){ if(e.fatal) fe = e; else console.warn(e); }
      done++; if(onProg) onProg(done / items.length, done, items.length);
    }
  };
  await Promise.all(Array.from({length:Math.min(n, items.length)}, run));
  if(fe) throw fe;
}
const ls = {
  get(k, d){ try{ const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); }catch(e){ return d; } },
  set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} }
};
const ss = {
  get(k, d){ try{ const v = sessionStorage.getItem(k); return v == null ? d : JSON.parse(v); }catch(e){ return d; } },
  set(k, v){ try{ sessionStorage.setItem(k, JSON.stringify(v)); }catch(e){} },
  del(k){ try{ sessionStorage.removeItem(k); }catch(e){} }
};

/* Cache de dados públicos dos filmes (IndexedDB). Só acelera; se falhar, tudo funciona sem ele. */
/* ---------- constantes e estado ---------- */
const GEN = [[28,"Ação"],[12,"Aventura"],[16,"Animação"],[35,"Comédia"],[80,"Crime"],[99,"Documentário"],[18,"Drama"],[10751,"Família"],[14,"Fantasia"],[36,"História"],[27,"Terror"],[10402,"Música"],[9648,"Mistério"],[10749,"Romance"],[878,"Ficção científica"],[10770,"Filme para TV"],[53,"Suspense"],[10752,"Guerra"],[37,"Faroeste"]];
const GN = Object.fromEntries(GEN);
const DECADES = [[0,1959,"Até 1959"],[1960,1969,"Anos 60"],[1970,1979,"Anos 70"],[1980,1989,"Anos 80"],[1990,1999,"Anos 90"],[2000,2009,"Anos 2000"],[2010,2019,"Anos 2010"],[2020,2039,"Anos 2020"]];
const IMG = "https://image.tmdb.org/t/p/";
const RT_SCORE = "Q108403393", RT_AVG = "Q108403540";
const NUMF = new Set(["yFrom","yTo","minAvg"]);

function defF(){
  return {crit:{autor:true, elenco:true, kw:true, genero:true},
    sort:"match", q:"", minAvg:0, genres:{}, yFrom:"", yTo:"", lang:"",
    showWl:true, showSeen:false, showHidden:false, unreleased:true};
}
const newR = () => ({cands:null, cmap:new Map(), list:[], shown:30, spot:null});
const S = {
  data:null, prof:null, feat:new Map(), featTried:new Set(), map:new Map(), ext:new Map(), extBusy:new Set(), extN:0,
  rc:new Map(), hidden:new Set(), seenMap:new Map(), wlSet:new Set(), byId:new Map(),
  F:defF(), mode:"user", R:{user:newR(), content:newR(), geral:newR()}, etok:0, motor:null, ajustes:null, feedback:null, hist:null
};

/* ---------- status ---------- */
function busy(msg, p){
  const st = $("#estado"); st.hidden = false;
  $("#estado-erro").hidden = true; $("#estado-prog").hidden = false;
  $("#status").textContent = msg;
  const pr = $("#prog");
  if(p == null) pr.removeAttribute("value"); else pr.value = Math.round(p * 100);
}
function unbusy(){ if($("#estado-erro").hidden) $("#estado").hidden = true; }
function fail(e){
  console.error(e);
  $("#estado").hidden = false; $("#estado-prog").hidden = true; $("#estado-erro").hidden = false;
  $("#erro-texto").textContent = e.message || String(e);
}
$("#closeBusy").onclick = () => { $("#estado").hidden = true; $("#estado-erro").hidden = true; };


/* ---------- servidor: o navegador fala só com o backend (TMDB, Wikidata e IMDb são chamados de lá) ---------- */
async function api(caminho, opcoes = {}){
  let r;
  try{ r = await fetch("../api/filmes/" + caminho, opcoes); }catch(e){ throw new Error("O servidor não respondeu. Confira se o container está de pé."); }
  const j = await r.json().catch(() => ({}));
  if(!r.ok) throw new Error(j.erro || "O servidor respondeu com erro " + r.status + ".");
  return j;
}
const postar = (caminho, corpo) => api(caminho, {method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify(corpo)});
/* Tarefa longa no servidor (importar, recomendar, avaliar): acompanha o progresso até terminar. */
async function esperarTarefa(id, aoProgredir){
  for(;;){
    await sleep(500);
    const r = await fetch("../api/tarefa?id=" + encodeURIComponent(id)).then(x => x.json());
    if(r.estado === "pronta") return r.resultado;
    if(r.estado === "erro" || r.erro) throw new Error(r.erro || "A tarefa falhou.");
    if(aoProgredir) aoProgredir(r.mensagem, r.progresso);
  }
}
let CONFIG = {temChave:true, ajustesPadrao:{}, grupos:{}};
let AJUSTES_PADRAO = {};
const USUARIO_CHAVE = "rc-filmes-usuario";
/* "Sair do perfil" grava esta marca para a página não abrir sozinha o último perfil do servidor. */
const SAIU_CHAVE = "rc-filmes-saiu";
function lerAjustes(){ try{ return {...AJUSTES_PADRAO, ...JSON.parse(localStorage.getItem("rc-filmes-ajustes") || "{}")}; }catch(e){ return {...AJUSTES_PADRAO}; } }
function gravarAjustes(a){ try{ localStorage.setItem("rc-filmes-ajustes", JSON.stringify(a)); }catch(e){} }

/* ---------- importação: o .zip vai inteiro para o servidor ---------- */
async function importFiles(files){
  if(!CONFIG.temChave) throw new Error("Falta a chave do TMDB no .env do servidor (TMDB_API_KEY).");
  const f = files.find(x => /\.zip$/i.test(x.name)) || files[0];
  busy("Enviando a exportação…");
  const {tarefa} = await api("importar?nome=" + encodeURIComponent(f.name), {method:"POST", body:f});
  const {usuario} = await esperarTarefa(tarefa, busy);
  localStorage.setItem(USUARIO_CHAVE, usuario);
  await carregarPerfil(usuario);
  go("perfil");
}
/* Perfil guardado no servidor: histórico, feedback, detalhes dos filmes e as obras já sem duplicatas. */
async function carregarPerfil(usuario){
  busy("Carregando o perfil…");
  const P = await api("perfil?usuario=" + encodeURIComponent(usuario));
  localStorage.setItem(USUARIO_CHAVE, usuario); localStorage.removeItem(SAIU_CHAVE);
  for(const [id, ft] of Object.entries(P.feat)) S.feat.set(+id, ft);
  const D = P.D;
  S.data = D;
  S.seenMap = new Map(D.films.filter(f => f.id).map(f => [f.id, f]));
  S.wlSet = new Set(D.wl.filter(f => f.id).map(f => f.id));
  S.R = {user:newR(), content:newR(), geral:newR()};
  S.ajustes = lerAjustes();
  S.feedback = P.feedback;
  S.hidden = new Set(S.feedback.nao);
  S.motor = null; S.cont = null;
  S.hist = {obras:P.obras.filter(f => S.feat.has(f.id)).map(f => ({...f, ft:S.feat.get(f.id)})), media10:P.media10};
  buildProfile();
  unbusy();
}
async function recarregarPerfil(){ const ab = S.R; await carregarPerfil(S.data.user); S.R = ab; }

/* ---------- motor: roda no servidor ---------- */
async function garantirMotor(keep){
  if(!S.motor){
    const tok = S.motorTok = (S.motorTok || 0) + 1;
    try{
      busy("Começando…");
      const {tarefa} = await postar("recomendar", {usuario:S.data.user, ajustes:S.ajustes, grupos:S.F.crit});
      const r = await esperarTarefa(tarefa, busy);
      if(tok !== S.motorTok) return;
      for(const [id, ft] of Object.entries(r.feat)) S.feat.set(+id, ft);
      for(const [id, e] of Object.entries(r.ext)) S.ext.set(+id, e);
      const exp = c => { c.exp = (c.exp || []).map(x => ({...x, txt:`${x.rot}: <b>${esc(x.nome)}</b>`})); c.seen = null; return c; };
      S.motor = {listas:Object.fromEntries(Object.entries(r.listas).map(([k, l]) => [k, l.map(exp)])), resumo:r.resumo, segundos:r.segundos};
    }catch(e){ fail(e); return; }
    for(const k of Object.keys(S.motor.listas)){
      const R = S.R[k];
      R.cands = S.motor.listas[k];
      R.cands.forEach((c, i) => c.ord = i);
      R.cmap = new Map(R.cands.map(c => [c.id, c]));
    }
    unbusy();
  }
  renderLangs(); applyFilters(keep);
}
function refazerMotor(){ S.motor = null; skeleton(); garantirMotor(); }
/* Notas de outros sites (TMDB, IMDb, Rotten Tomatoes, Metacritic): as do topo vêm com as recomendações; o resto, sob demanda. */
async function loadExt(ids){
  ids = [...new Set(ids)].filter(id => !S.ext.has(id) && !S.extBusy.has(id));
  if(!ids.length) return;
  ids.forEach(id => S.extBusy.add(id)); S.extN++; renderRsub();
  try{
    const r = await api("notas?ids=" + ids.join(","));
    for(const [id, e] of Object.entries(r)) S.ext.set(+id, e);
  }catch(e){ console.warn(e); }
  ids.forEach(id => S.extBusy.delete(id)); S.extN--;
}
async function enrichVisible(){
  const R = R0(), tok = ++S.etok;
  const ids = R.list.slice(0, R.shown).map(c => c.id);
  if(R.spot && !ids.includes(R.spot)) ids.unshift(R.spot);
  const miss = ids.filter(id => !S.ext.has(id));
  if(miss.length){ await loadExt(miss); if(tok === S.etok){ ids.forEach(refreshCard); renderRsub(); } }
}
async function feedback(tipo, id, ligado, valor = null){
  const r = await postar("feedback", {usuario:S.data.user, tipo, id, ligado, valor});
  S.feedback = r.feedback;
  return r;
}

/* ---------- perfil de gosto (usado pelo perfil e pelos dois recomendadores) ---------- */
function buildProfile(){
  /* Estatísticas do perfil, sem duplicatas (Henry Sugar e a coletânea contam como uma obra). */
  const obras = S.hist.obras;
  const rated = obras.concat(S.data.films.filter(f => !f.id || !S.feat.has(f.id))).filter(f => f.r);   // média com todas as notas
  const mean = rated.length ? rated.reduce((a, f) => a + f.r, 0) / rated.length : 3.5;
  const P = {mean, g:new Map(), dec:new Map(), dir:new Map(), cast:new Map()};
  const add = (t, key, name, f) => {
    let e = P[t].get(key);
    if(!e){ e = {key, name, w:0, n:0, rs:0, l:0, fav:0}; P[t].set(key, e); }
    e.w++; if(f.l) e.l++; if(f.fav) e.fav++;
    if(f.r){ e.n++; e.rs += f.r; }
  };
  for(const f of obras){
    const ft = f.ft;
    (ft.dir || []).slice(0, 2).forEach(([id, name]) => add("dir", id, name, f));
    (ft.cast || []).slice(0, 8).forEach(([id, name]) => add("cast", id, name, f));
    ft.g.forEach(g => { if(GN[g]) add("g", g, GN[g], f); });
    if(ft.y) add("dec", Math.floor(ft.y / 10) * 10, "", f);
  }
  /* média bayesiana para "mais bem avaliados": (soma + 3 × sua média) / (n + 3) */
  for(const t of ["g", "dec", "dir", "cast"]) for(const e of P[t].values()){ e.avg = e.n ? e.rs / e.n : 0; e.bay = (e.rs + 3 * mean) / (e.n + 3); }
  S.prof = P;
}
let DN = {};
try{ DN = {lang:new Intl.DisplayNames(["pt-BR"], {type:"language"})}; }catch(e){}
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
/* O TMDB usa alguns códigos fora do padrão (cn = cantonês, xx = sem idioma). */
const LINGUA_TMDB = {cn:"Cantonês", xx:"Sem idioma", sh:"Servo-croata"};
const langName = l => { if(LINGUA_TMDB[l]) return LINGUA_TMDB[l]; try{ return cap(DN.lang?.of(l)) || l; }catch(e){ return l; } };

/* ---------- perfil ---------- */
function renderUpload(){
  $("#v-perfil").innerHTML = `
    <div class="rc-cabecalho"><div>
      <p class="rc-sobretitulo">${ico("movie")} Letterboxd + TMDB</p>
      <h1>Recomendador de filmes</h1>
      <p>Lê a exportação do Letterboxd e prevê a nota que você daria a filmes que ainda não viu, pelo que você costuma gostar em direção, elenco, temas e gêneros, a partir da qualidade pública de cada filme.</p></div></div>
    ${CONFIG.temChave ? "" : RC.aviso("aviso", "Falta a chave do TMDB", "Coloque a chave em TMDB_API_KEY, no .env do servidor, e rode make restart.", "key")}
    <div class="vazio rc-envio" id="drop">
      ${ico("file-upload")}
      <strong>Nenhum perfil importado</strong>
      <span class="pequeno">No Letterboxd, abra <a href="https://letterboxd.com/settings/data/" target="_blank" rel="noopener">Settings, Data</a>, clique em Export your data e envie aqui o .zip que ele baixa. Também dá para arrastar o arquivo para cá.</span>
      <button type="button" class="botao botao-primario" id="pick">${ico("upload")} Escolher o .zip da exportação</button>
    </div>
    <div id="salvos"></div>
    <p class="pequeno texto-2">O histórico fica guardado no servidor de casa, para não precisar enviar de novo. Para apagar: engrenagem, Apagar este perfil do servidor.</p>`;
  /* perfis já importados neste servidor: abrem sem enviar o .zip de novo */
  api("usuarios").then(L => {
    if(!L.length || !$("#salvos")) return;
    $("#salvos").innerHTML = `<section class="painel rc-salvos"><h2>Perfis já importados</h2><div class="rc-salvos-lista">${L.map(x => `<button type="button" class="botao" data-abrir-perfil="${esc(x.usuario)}">${ico("user")} ${esc(x.nome || x.usuario)}<small>${new Date(x.importado).toLocaleDateString("pt-BR")}</small></button>`).join("")}</div></section>`;
    $$("[data-abrir-perfil]").forEach(b => b.onclick = () => carregarPerfil(b.dataset.abrirPerfil).then(() => go("perfil")).catch(fail));
  }).catch(() => {});
  const d = $("#drop");
  $("#pick").onclick = ev => { ev.stopPropagation(); $("#in-file").click(); };
  d.onclick = ev => { if(!ev.target.closest("a")) $("#in-file").click(); };
  ["dragenter","dragover"].forEach(t => d.addEventListener(t, ev => { ev.preventDefault(); d.dataset.solto = ""; }));
  ["dragleave","drop"].forEach(t => d.addEventListener(t, ev => { ev.preventDefault(); delete d.dataset.solto; }));
  d.addEventListener("drop", ev => takeFiles(ev.dataTransfer.files));
}
/* Barras de "mais vistos": quantos filmes e, ao lado, a sua nota média (na cor secundária quando acima da sua média). */
function barrasVistos(list, vazio){
  return RC.barras(list.map(e => {
    const dif = e.avg - S.prof.mean, acima = e.n >= 2 && dif >= 0.15;
    return {rotulo:e.name, valor:e.w, texto:`<b>${e.w}</b>`, extra:e.n ? "★ " + fmt1(e.avg) : "", extraTipo:acima ? "acima" : "",
      dica:`${e.name}: ${e.w} ${e.w === 1 ? "filme visto" : "filmes vistos"}${e.n ? `, sua nota média ${fmt1(e.avg)} em ${e.n}` : ""}`};
  }), {vazio});
}
/* Barras de "mais bem avaliados": média bayesiana; a barra parte de 15% para mostrar a diferença entre eles. */
function barrasMelhores(list, vazio){
  const lo = Math.min(...list.map(e => e.bay)), hi = Math.max(...list.map(e => e.bay));
  return RC.barras(list.map(e => ({
    rotulo:e.name, valor:hi > lo ? 15 + 85 * (e.bay - lo) / (hi - lo) : 100,
    nota:(e.bay - 0.5) / 4.5, texto:`<b>★ ${fmt1(e.bay)}</b>`, extra:`${e.n} ${e.n === 1 ? "filme" : "filmes"}${e.fav ? " ♥" : ""}`, extraTipo:e.bay > S.prof.mean + 0.05 ? "acima" : "",
    dica:`${e.name}: média ajustada ${fmt1(e.bay)}, média simples ${fmt1(e.avg)}, ${e.n} com nota${e.fav ? `, ${e.fav} entre os favoritos` : ""}${e.l ? `, ${e.l} curtidos` : ""}`
  })), {max:100, vazio, escala:"nota"});
}
const PAISES = (() => { try{ return new Intl.DisplayNames(["pt-BR"], {type:"region"}); }catch(e){ return null; } })();
const paisNome = c => { try{ return PAISES?.of(c) || c; }catch(e){ return c; } };
function renderProfile(){
  /* contagens e histograma com todos os filmes (inclusive os não achados no TMDB), sem duplicatas */
  const D = S.data, P = S.prof, films = S.hist.obras.concat(D.films.filter(f => !f.id || !S.feat.has(f.id))), rated = films.filter(f => f.r), n = films.length, nFav = S.hist.obras.filter(f => f.fav).length;
  const hl = v => (Math.floor(v) || "") + (v % 1 ? "½" : "");
  const H = []; for(let v = 0.5; v <= 5; v += 0.5) H.push({rotulo:hl(v), valor:rated.filter(f => f.r === v).length, dica:`${stars(v)} (${fmt1(v)}): ${rated.filter(f => f.r === v).length} filmes`});
  const gl = [...P.g.values()].sort((a, b) => b.w - a.w).slice(0, 16);
  const decs = [...P.dec.values()].sort((a, b) => a.key - b.key);
  const favs = t => [...P[t].values()].filter(e => e.w >= 2).sort((a, b) => b.w - a.w || b.avg - a.avg).slice(0, 10);
  const best = t => [...P[t].values()].filter(e => e.n >= 1).sort((a, b) => b.bay - a.bay || b.n - a.n).slice(0, 10);
  const tops = rated.filter(f => S.feat.get(f.id)?.p).sort((a, b) => b.r - a.r || (b.fav - a.fav) || (b.l - a.l) || (b.d || "").localeCompare(a.d || "")).slice(0, 16);
  const semNota = S.hist.obras.filter(f => !f.r && !f.doFeedback).sort((a, b) => (b.est ?? -1) - (a.est ?? -1));
  const unres = films.filter(f => !f.id);
  const obras = S.hist.obras;
  /* Filmes registrados por ano (data do diário ou do registro no Letterboxd) */
  const porAno = new Map(); for(const f of films){ const y = yearOf(f.d); if(y) porAno.set(y, (porAno.get(y) || 0) + 1); }
  const anos = [...porAno.keys()].sort((a, b) => a - b), anosL = [];
  if(anos.length) for(let y = anos[0]; y <= anos[anos.length - 1]; y++) anosL.push({rotulo:String(y).slice(2), valor:porAno.get(y) || 0, dica:`${y}: ${porAno.get(y) || 0} filmes`});
  /* Duração */
  const FAIXAS_DUR = [[0, 89, "Até 1h30"], [90, 119, "1h30 a 2h"], [120, 149, "2h a 2h30"], [150, 179, "2h30 a 3h"], [180, 9999, "3h ou mais"]];
  const durs = obras.map(f => f.ft.rt).filter(x => x >= 40);
  const durL = FAIXAS_DUR.map(([a, b, r]) => ({rotulo:r, valor:durs.filter(x => x >= a && x <= b).length}));
  const horas = Math.round(obras.reduce((s, f) => s + (f.ft.rt || 0), 0) / 60);
  /* Idiomas e países */
  const idiomas = RC.contar(obras, f => f.ft.l).map(([l, c]) => ({rotulo:langName(l), valor:c}));
  const paises = RC.contar(obras, f => f.ft.ctry || []).slice(0, 6).map(([c, k]) => ({rotulo:paisNome(c), valor:k}));
  /* Você e o público: diferença entre a sua nota (×2) e a média do TMDB, por gênero */
  const dif = new Map();
  for(const f of obras) if(f.r && f.ft.vc >= 50 && f.ft.va) for(const g of f.ft.g){ if(!GN[g]) continue; const e = dif.get(g) || {s:0, n:0}; e.s += f.r * 2 - f.ft.va; e.n++; dif.set(g, e); }
  const difL = [...dif].filter(([, e]) => e.n >= 3).map(([g, e]) => ({g, v:e.s / e.n, n:e.n})).sort((a, b) => b.v - a.v);
  const difGeral = (() => { let s = 0, k = 0; for(const f of obras) if(f.r && f.ft.vc >= 50 && f.ft.va){ s += f.r * 2 - f.ft.va; k++; } return k ? s / k : null; })();
  const sinal = v => (v > 0 ? "+" : v < 0 ? "−" : "") + fmt1(Math.abs(v));
  /* até 6 gêneros: os 3 em que você é mais generoso e os 3 mais exigentes */
  const difVis = difL.length > 6 ? [...difL.slice(0, 3), ...difL.slice(-3)] : difL;
  const pn = RC.painel;
  $("#v-perfil").innerHTML = `
    <section class="painel rc-heroi">
      <span class="quadro-icone" data-categoria="wine" style="--cor-categoria: var(--category-action)">${ico("movie")}</span>
      <div><h1>${esc(D.display)}</h1><p>${fmtN(n)} filmes importados do Letterboxd.${D.user ? ` <a href="https://letterboxd.com/${esc(D.user)}/" target="_blank" rel="noopener">Abrir o perfil</a>` : ""}</p></div>
      <div class="linha"><button type="button" class="botao" id="swap">${ico("arrows-exchange")} Trocar perfil</button><a class="botao botao-primario" href="#conteudo">${ico("wand")} Ver recomendações</a></div>
    </section>
    <div class="grade-auto rc-metricas">
      ${RC.metrica("movie", "Filmes vistos", fmtN(n))}
      ${RC.metrica("star", "Com nota", fmtN(rated.length))}
      ${RC.metrica("chart-bar", "Nota média", rated.length ? fmt1(P.mean) + "<small>de 5</small>" : "n/d")}
      ${RC.metrica("clock", "Horas de filme", fmtN(horas), "pela duração no TMDB")}
      ${RC.metrica("heart", "Curtidos", fmtN(films.filter(f => f.l).length))}
      ${RC.metrica("star", "Favoritos do perfil", fmtN(nFav))}
    </div>

    <section class="rc-secao">
      <div class="rc-secao-cabeca"><h2>O que você vê</h2><p>Notas, gêneros e épocas de todos os filmes importados. Passe o mouse nas barras para ver os números.</p></div>
      <div class="rc-linhas">
      ${RC.linha(
        pn({titulo:"Gêneros", icone:"masks-theater", ajuda:"Filmes vistos e, ao lado, a sua nota média. Na cor secundária, o que você avalia acima da sua média.", corpo:barrasVistos(gl, "Ainda não há gêneros suficientes.")}),
        [pn({titulo:"Países de produção", icone:"world", ajuda:"Um filme pode ter mais de um país.", corpo:RC.barras(paises, {vazio:"Sem países."})}),
         pn({titulo:"Você e o público", icone:"scale", ajuda:`A sua nota (em 10) menos a média do TMDB, por gênero, nos filmes com pelo menos 50 votos.${difGeral != null ? ` No geral: <b>${sinal(difGeral)}</b>.` : ""}`, corpo:RC.divergentes(difVis.map(x => ({rotulo:GN[x.g], valor:x.v, texto:`<b>${sinal(x.v)}</b>`, dica:`${GN[x.g]}: você dá ${sinal(x.v)} em relação ao público, em ${x.n} filmes`})), {vazio:"Precisa de pelo menos 3 filmes com nota por gênero."}), nota:"À direita, onde você é mais generoso que o público; à esquerda, mais exigente."})])}
      ${RC.linha(
        [pn({titulo:"Suas notas", icone:"star", ajuda:"Quantos filmes com cada nota, de meia a cinco estrelas.", corpo:RC.colunas(H, {titulo:"Distribuição das suas notas", escala:"nota", altura:11})}),
         pn({titulo:"Décadas de lançamento", icone:"calendar", corpo:RC.colunas(decs.map(d => ({rotulo:`${String(d.key).slice(2)}`, valor:d.w, dica:`Anos ${d.key}: ${d.w} filmes${d.n ? `, sua média ${fmt1(d.avg)}` : ""}`})), {titulo:"Filmes por década de lançamento", altura:10}), nota:"90 é 1990, 20 é 2020."})],
        [pn({titulo:"Filmes registrados por ano", icone:"clock", ajuda:"Pela data do diário ou do registro no Letterboxd.", corpo:RC.colunas(anosL, {titulo:"Filmes registrados por ano", altura:8, vazio:"A exportação não trouxe datas."})}),
         pn({titulo:"Duração", icone:"clock", corpo:RC.barras(durL),
           anexos:[{titulo:"Idioma original", icone:"world", corpo:RC.proporcao(idiomas, {vazio:"Sem idiomas."})}]})])}
      </div>
    </section>

    <section class="rc-secao">
      <div class="rc-secao-cabeca"><h2>Pessoas</h2><p>Mais bem avaliados: média ajustada, para dois filmes nota 5 não passarem na frente de oito nota 4. ♥: tem filme entre os favoritos do perfil.</p></div>
      ${RC.linha(
        [pn({titulo:"Diretores mais vistos", icone:"camera", corpo:barrasVistos(favs("dir"), "Ainda não há diretores com dois filmes vistos.")}),
         pn({titulo:"Diretores mais bem avaliados", icone:"camera", corpo:barrasMelhores(best("dir"), "Ainda não há diretores com nota.")})],
        [pn({titulo:"Atores e atrizes mais vistos", icone:"users", corpo:barrasVistos(favs("cast"), "Ainda não há atores com dois filmes vistos.")}),
         pn({titulo:"Atores e atrizes mais bem avaliados", icone:"users", corpo:barrasMelhores(best("cast"), "Ainda não há atores com nota.")})])}
    </section>

    ${tops.length ? `<section class="rc-secao"><div class="rc-secao-cabeca"><h2>Suas maiores notas</h2></div><div class="grade-auto grade-midia rc-capas">
      ${tops.map(f => { const ft = S.feat.get(f.id); return `<a class="cartao-midia" href="https://letterboxd.com/tmdb/${f.id}/" target="_blank" rel="noopener" title="${esc(ft.t || f.n)}"><div class="cartao-midia-capa"><img src="${IMG}w342${ft.p}" alt="" loading="lazy"><span class="cartao-midia-nota">${ico("star")} ${fmt1(f.r)}</span></div><span class="cartao-midia-titulo">${esc(ft.t || f.n)}</span><span class="cartao-midia-meta">${ft.y || ""}${f.fav ? " · favorito" : f.l ? " · curtido" : ""}${f.juntos?.length ? " · com " + esc(f.juntos.join(", ")) : ""}</span></a>`; }).join("")}
    </div></section>` : ""}
    <section class="rc-secao">
      <div class="rc-secao-cabeca"><h2>Conferência da importação</h2></div>
      <div class="rc-conferencia">
      <details class="painel rc-detalhe"><summary>${unres.length ? `${fmtN(unres.length)} ${unres.length > 1 ? "filmes não foram encontrados no TMDB e ficaram de fora" : "filme não foi encontrado no TMDB e ficou de fora"}` : "Todos os filmes foram encontrados no TMDB"}</summary>${unres.length ? `<p class="pequeno texto-2">Sem o TMDB não há gênero, elenco nem direção: eles não entram no perfil nem nas recomendações. Costuma ser curta, série ou título que o Letterboxd escreve diferente.</p><ul>${unres.slice(0, 300).map(f => `<li>${esc(f.n)}${f.y ? ` (${f.y})` : ""}</li>`).join("")}</ul>` : ""}</details>
      <details class="painel rc-detalhe"><summary>${semNota.length ? `${fmtN(semNota.length)} ${semNota.length > 1 ? "filmes cadastrados sem nota usam uma nota estimada" : "filme cadastrado sem nota usa uma nota estimada"}` : "Nenhum filme cadastrado sem nota"}</summary><p class="pequeno texto-2">${semNota.length ? "A nota pública do TMDB, corrigida pela diferença média entre as suas notas e as do público. Sem votos suficientes (menos de 50), o filme não pesa no seu gosto." : "Todos os filmes vistos têm nota. Os que você marcar como vistos no Letterboxd sem dar nota aparecem aqui, com a nota estimada que o recomendador usa."}</p>${semNota.length ? `<ul>${semNota.slice(0, 400).map(f => `<li>${esc(S.feat.get(f.id)?.t || f.n)}${f.y ? ` (${f.y})` : ""}: ${f.est != null ? `★ ${fmt1(f.est)} estimada` : "sem estimativa"}</li>`).join("")}</ul>` : ""}</details>
      </div>
    </section>`;
  $("#swap").onclick = () => $("#in-file").click();
}

function avgOf(c){
  const e = S.ext.get(c.id) || {}, v = [];
  if(c.vc >= 30) v.push(c.va);
  if(e.im && e.iv >= 50) v.push(e.im);
  if(e.mc) v.push(e.mc / 10);
  if(e.rta) v.push(e.rta);
  return v.length ? {v:v.reduce((a, b) => a + b, 0) / v.length, n:v.length} : null;
}

/* ---------- lista e filtros ---------- */
const R0 = () => S.R[S.mode];
function applyFilters(keep){
  const R = R0(); if(!R.cands) return;
  const F = S.F, q = nk(F.q), td = today();
  let L = R.cands.filter(c => {
    if(S.hidden.has(c.id) && !F.showHidden) return false;
    if(S.feedback.visto[c.id] !== undefined && !F.showSeen) return false;
    if(c.wl && !F.showWl) return false;
    if((S.mode === "user" || !F.unreleased) && (!c.d || c.d > td)) return false;
    for(const [g, v] of Object.entries(F.genres)){ const has = c.g.includes(+g); if(v === 1 && !has) return false; if(v === -1 && has) return false; }
    if(F.yFrom && (!c.y || c.y < F.yFrom)) return false;
    if(F.yTo && (!c.y || c.y > F.yTo)) return false;
    if(F.lang && c.l !== F.lang) return false;
    if(q && !nk(c.t).includes(q) && !nk(c.o).includes(q)) return false;
    return true;
  });
  L.forEach(c => c.avg = avgOf(c));
  if(F.minAvg) L = L.filter(c => c.avg && c.avg.v >= F.minAvg);
  const by = {match:(a, b) => a.ord - b.ord, avg:(a, b) => (b.avg?.v ?? -1) - (a.avg?.v ?? -1) || a.ord - b.ord,
    new:(a, b) => (b.d || "").localeCompare(a.d || ""), old:(a, b) => (a.d || "9").localeCompare(b.d || "9")};
  L.sort(by[F.sort] || by.match);
  R.list = L;
  if(!keep) R.shown = 30;
  renderResults();
}
function renderRsub(){
  const R = R0(), parts = [];
  if(R.cands && S.motor){
    const n = R.list.length, G = S.motor.resumo;
    const base = S.mode === "user" ? `a partir de ${fmtN(G.pos)} filmes de que você gostou e ${fmtN(G.neg)} de que não gostou; cada um precisa vir de pelo menos dois deles`
      : `a partir de ${fmtN(G.pos)} filmes de que você gostou, ${fmtN(G.pessoas)} pessoas e ${fmtN(G.temas)} temas de maior peso`;
    parts.push(`<span>${base[0].toUpperCase() + base.slice(1)}.</span>`);
    parts.push(`<span>Sua nota prevista parte da qualidade pública (${fmt1(G.beta)} × nota do público, calibrado pelas suas ${fmtN(G.usados)} notas) e sobe ou desce pelo que você costuma gostar. Corte de popularidade: ${fmtN(G.corte)} votos. Calculado no servidor em ${fmt1(S.motor.segundos)} s.</span>`);
  }
  if(S.extN > 0) parts.push(`<span>Buscando notas do IMDb, Rotten Tomatoes e Metacritic…</span>`);
  $("#rsub").innerHTML = parts.join("");
  $("#r-contagem").textContent = R.cands ? `${fmtN(R.list.length)} ${R.list.length === 1 ? "filme" : "filmes"}` : "";
}
function rate(src, val, t){ return `<span class="rc-nota" title="${esc(t || src)}"><small>${src}</small> ${val}</span>`; }
function ratesHTML(c){
  const e = S.ext.get(c.id), out = [];
  if(c.vc) out.push(rate("TMDB", fmt1(c.va), `Média no TMDB, ${fmtN(c.vc)} votos`));
  if(e?.im) out.push(rate("IMDb", fmt1(e.im), `Média no IMDb, ${fmtN(e.iv)} votos`));
  if(e?.rt != null) out.push(rate("Rotten Tomatoes", e.rt + "%", "Críticas positivas no Rotten Tomatoes" + (e.rta ? `, nota média ${fmt1(e.rta)}` : "")));
  else if(e?.rta) out.push(rate("Rotten Tomatoes", fmt1(e.rta), "Nota média da crítica no Rotten Tomatoes"));
  if(e?.mc) out.push(rate("Metacritic", e.mc, "Metascore, de 0 a 100"));
  if(!e && S.extBusy.has(c.id)) out.push(`<span class="rc-nota" data-esperando>carregando notas</span>`);
  return out.join("");
}
function card(c){
  const ft = S.feat.get(c.id), hid = S.hidden.has(c.id), td = today();
  const avg = c.avg || avgOf(c);
  const gen = c.g.map(g => GN[g]).filter(Boolean).slice(0, 3);
  const dur = ft?.rt ? `${Math.floor(ft.rt / 60)}h${String(ft.rt % 60).padStart(2, "0")}` : "";
  const meta = [gen.join(", "), dur, ft?.dir?.length ? "de " + listPt(ft.dir.map(d => d[1])) : ""].filter(Boolean).join("; ");
  const flags = [];
  const tag = (ic, txt) => `<span class="etiqueta" data-cor="secundaria">${ico(ic)} ${esc(txt)}</span>`;
  if(c.wl) flags.push(tag("bookmark", "Na sua watchlist"));
  if(c.seen) flags.push(tag("eye", "Você já viu" + (c.seen.r ? " (" + stars(c.seen.r) + ")" : "")));
  if(hid) flags.push(tag("eye-off", "Ocultado"));
  if(c.d > td) flags.push(tag("clock", "Ainda não lançado"));
  else if(!c.d) flags.push(tag("help-circle", "Sem data de lançamento"));
  const linhas = [];
  if(c.primeiroDe) linhas.push(`<li>${ico("books")}<span>Primeiro filme da franquia de <b>${esc(c.primeiroDe)}</b>, que o recomendador escolheu</span></li>`);
  if(c.apoio){
    const nomes = (c.deQuem || []).slice(0, 3).map(f => `<b>${esc(f.n)}</b>${f.fav ? " (favorito)" : f.l ? " (curtido)" : f.r ? ` (${stars(f.r)})` : ""}`);
    linhas.push(`<li>${ico("movie")}<span>Parecido com ${c.apoio === 1 ? "um" : c.apoio} dos seus filmes${nomes.length ? `: ${listPt(nomes)}${c.apoio > 3 ? " e outros" : ""}` : ""}</span></li>`);
  }
  for(const x of c.exp || []) linhas.push(`<li data-sinal="${x.v > 0 ? "mais" : "menos"}">${ico(x.icone)}<span>${x.txt} <strong>(${x.v > 0 ? "+" : "−"}${fmt1(Math.abs(x.v))})</strong>${x.por ? ` <em>${esc(x.por)}</em>` : ""}</span></li>`);
  linhas.push(`<li>${ico("star")}<span>Qualidade pública <b>${fmt1(c.q)}</b>${c.pen > 0.05 ? ` <strong>(−${fmt1(c.pen)})</strong>` : ""} <em>(${fmtN(c.vc)} votos no TMDB)</em></span></li>`);
  const why = `<ul class="rc-motivos">${linhas.join("")}</ul>`;
  if(c.faixa === "descoberta") flags.unshift(tag("compass", "Descoberta"));
  if(c.faixa === "bolha") flags.unshift(tag("world-search", "Fora da sua bolha"));
  return `<article class="painel rc-obra"${hid ? " data-oculto" : ""} data-id="${c.id}">
    <a class="rc-capa" href="https://letterboxd.com/tmdb/${c.id}/" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true">${c.p ? `<img src="${IMG}w185${c.p}" alt="" loading="lazy">` : `<span>${esc(c.t)}</span>`}</a>
    <div class="rc-obra-corpo">
      <div class="rc-obra-topo">
        <div><h3>${esc(c.t)}${c.y ? `<span class="rc-ano">${c.y}</span>` : ""}</h3>
          ${c.o && nk(c.o) !== nk(c.t) ? `<p class="rc-original">${esc(c.o)}</p>` : ""}</div>
        <div class="rc-pontos"><span title="Nota que o recomendador prevê para você, de 0 a 5">${(() => { const p = clamp((S.mode === "user" ? c.b - c.pen + S.ajustes.alfa * c.cfz * 0.5 : c.pred) / 2, 0.5, 5); return `<b${p > S.prof.mean ? " data-acima" : ""}>★ ${fmt1(p)}</b>`; })()}prevista</span>${avg ? `<span title="Média de ${avg.n} ${avg.n === 1 ? "fonte" : "fontes"}, de 0 a 10"><strong>${fmt1(avg.v)}</strong>nota média</span>` : ""}</div>
      </div>
      ${meta ? `<p class="rc-obra-meta">${esc(meta)}</p>` : ""}
      <div class="rc-notas">${ratesHTML(c)}</div>
      ${flags.length ? `<div class="rc-etiquetas">${flags.join("")}</div>` : ""}
      ${why}
      ${ft?.ov ? `<details class="rc-sinopse"><summary>Sinopse${ft.cast.length ? " e elenco" : ""}</summary><p>${esc(ft.ov)}</p>${ft.cast.length ? `<p class="pequeno">Com ${esc(listPt(ft.cast.slice(0, 4).map(p => p[1])))}.</p>` : ""}</details>` : ""}
      <div class="rc-acoes">
        <a class="botao" href="https://letterboxd.com/tmdb/${c.id}/" target="_blank" rel="noopener">${ico("external-link")} Abrir no Letterboxd</a>
        <button type="button" class="botao botao-terciario" data-fb="visto" data-id="${c.id}">${ico("eye")} Já vi</button>
        <button type="button" class="botao botao-terciario" data-fb="mais" data-id="${c.id}" aria-pressed="${S.feedback.mais.includes(c.id)}">${ico("thumb-up")} Mais assim</button>
        <button type="button" class="botao botao-terciario" data-fb="nao" data-id="${c.id}">${ico(hid ? "eye" : "thumb-down")} ${hid ? "Mostrar de novo" : "Não me interessa"}</button>
      </div>
    </div></article>`;
}
function refreshCard(id){
  const c = R0().cmap.get(id); if(!c) return;
  c.avg = avgOf(c);
  $$(`.rc-obra[data-id="${id}"]`).forEach(el => {
    const open = el.querySelector("details")?.open;
    el.outerHTML = card(c);
    if(open) $$(`.rc-obra[data-id="${id}"] details`).forEach(x => x.open = true);
  });
}
function renderSpot(){
  const R = R0(), c = R.spot ? R.cmap.get(R.spot) : null;
  $("#spot").innerHTML = c ? `<div class="rc-sorteio"><div class="rc-sorteio-topo"><h2>${ico("dice-5")} Sorteado entre as melhores sugestões</h2><div class="linha"><button type="button" class="botao" data-act="again">${ico("dice-5")} Sortear outro</button><button type="button" class="botao botao-terciario" data-act="closespot">Fechar sorteio</button></div></div>${card(c)}</div>` : "";
}
function renderFranquia(){ $("#franquia").innerHTML = ""; }   // virou a aba Continuações
/* ---------- continuações (coleções do TMDB) ---------- */
async function renderContinuacoes(){
  const box = $("#cont-corpo");
  if(!S.cont){
    if(S.contBusy) return;
    S.contBusy = true;
    box.innerHTML = `<div class="grade-auto grade-midia rc-capas" aria-busy="true"></div>`;
    try{
      const {tarefa} = await postar("continuacoes", {usuario:S.data.user});
      S.cont = await esperarTarefa(tarefa, busy);
      for(const [id, e] of Object.entries(S.cont.ext || {})) S.ext.set(+id, e);
      unbusy();
    }catch(e){ fail(e); box.innerHTML = ""; return; }
    finally{ S.contBusy = false; }
    if(location.hash !== "#continuacoes") return;
  }
  const C = S.cont;
  const cartao = c => { const avg = avgOf(c); return `<a class="cartao-midia" href="https://letterboxd.com/tmdb/${c.id}/" target="_blank" rel="noopener" title="${esc(c.t)}"><div class="cartao-midia-capa">${c.p ? `<img src="${IMG}w342${c.p}" alt="" loading="lazy">` : ""}${avg ? `<span class="cartao-midia-nota">${ico("star")} ${fmt1(avg.v)}</span>` : ""}</div><span class="cartao-midia-titulo">${esc(c.t)}</span><span class="cartao-midia-meta">${c.lancado ? (c.y || "") : esc(c.d ? fmtDia(c.d) : "Sem data")}${c.depoisDe ? ` · depois de ${esc(c.depoisDe)}` : c.antesDe ? ` · vem antes de ${esc(c.antesDe)}` : ""}</span><span class="cartao-midia-meta">${esc(c.colecao || "")}</span></a>`; };
  const bloco = (titulo, L, vazio) => `<section class="rc-secao"><div class="rc-secao-cabeca"><h2>${titulo} <span class="aba-contagem">${L.length}</span></h2></div>${L.length ? `<div class="grade-auto grade-midia rc-capas">${L.map(cartao).join("")}</div>` : `<p class="texto-2">${vazio}</p>`}</section>`;
  box.innerHTML = `<p class="pequeno texto-2">${C.colecoes} ${C.colecoes === 1 ? "coleção" : "coleções"} entre os filmes que você viu.</p>`
    + bloco("Já lançados", C.lancados, "Nada pendente nas coleções que você começou.")
    + bloco("Anunciados", C.anunciados, "Nenhum filme anunciado nessas coleções.");
}
const fmtDia = d => new Date(d + "T12:00:00").toLocaleDateString("pt-BR", {day:"numeric", month:"short", year:"numeric"});
function renderResults(){
  const R = R0(), L = R.list, box = $("#r-list");
  box.removeAttribute("aria-busy");
  renderRsub(); renderSpot(); renderFranquia();
  const vazio = (ic, a, b) => `<div class="vazio">${ico(ic)}<strong>${a}</strong><span class="pequeno">${b}</span></div>`;
  if(!R.cands.length) box.innerHTML = vazio("star", "Nenhuma recomendação ainda", "As recomendações saem das suas notas, curtidas e favoritos. Confira se a exportação tem o ratings.csv e envie de novo.");
  else if(!L.length) box.innerHTML = `<div class="vazio">${ico("filter-off")}<strong>Nada passou pelos filtros</strong><span class="pequeno">Afrouxe os gêneros, a época ou a nota média mínima.</span><button type="button" class="botao botao-primario" data-act="reset">${ico("filter-off")} Limpar filtros</button></div>`;
  else box.innerHTML = L.slice(0, R.shown).map(c => card(c)).join("");
  $("#more").hidden = L.length <= R.shown;
  enrichVisible();
}
function skeleton(){
  const one = `<div class="painel rc-esqueleto" aria-hidden="true"><span class="esqueleto esqueleto-capa"></span><div class="pilha"><span class="esqueleto esqueleto-texto" style="width:55%"></span><span class="esqueleto esqueleto-texto" style="width:35%"></span><span class="esqueleto esqueleto-texto" style="width:80%"></span><span class="esqueleto esqueleto-texto" style="width:65%"></span></div></div>`;
  const box = $("#r-list"); box.setAttribute("aria-busy", "true"); box.innerHTML = one.repeat(3);
}
/* ---------- barra lateral ---------- */
function renderGenres(){
  $("#f-genres").innerHTML = GEN.filter(([id]) => id !== 10770).map(([id, n]) => {
    const v = S.F.genres[id] || 0, est = v === 1 ? "incluir" : v === -1 ? "excluir" : "";
    const ic = v === 1 ? `${ico("check")}` : v === -1 ? `${ico("ban")}` : "";
    return `<button type="button" class="rc-ficha" data-g="${id}" data-estado="${est}" aria-label="${n}${v === 1 ? ", exigido" : v === -1 ? ", excluído" : ""}">${ic}${n}</button>`;
  }).join("");
}
function renderDecades(){
  $("#f-decades").innerHTML = DECADES.map(([a, b, l]) => {
    const on = (a ? +S.F.yFrom === a : !S.F.yFrom) && +S.F.yTo === b;
    return `<button type="button" class="rc-ficha" data-dec="${a}-${b}" data-estado="${on ? "incluir" : ""}" aria-pressed="${on}">${on ? `${ico("check")}` : ""}${l}</button>`;
  }).join("");
}
function renderLangs(){
  const cnt = {};
  (R0().cands || []).forEach(c => { if(c.l) cnt[c.l] = (cnt[c.l] || 0) + 1; });
  const langs = Object.entries(cnt).sort((a, b) => b[1] - a[1]);
  if(S.F.lang && !cnt[S.F.lang]) langs.push([S.F.lang, 0]);
  $("#f-lang").innerHTML = `<option value="">Qualquer</option>` + langs.map(([l, n]) => `<option value="${esc(l)}">${esc(langName(l))} (${n})</option>`).join("");
  $("#f-lang").value = S.F.lang;
}
function syncFilters(){
  $$("#side [data-f]").forEach(el => { const v = S.F[el.dataset.f]; if(el.type === "checkbox") el.checked = !!v; else el.value = v ?? ""; });
  $$("#side [data-crit]").forEach(el => el.checked = S.F.crit[el.dataset.crit] !== false);
  $("#sec-content").hidden = S.mode === "user";
  $("#opt-unrel").hidden = S.mode === "user";
  renderGenres(); renderDecades();
}
let bt = null, ft = null;
$("#side").addEventListener("input", ev => {
  const el = ev.target;
  if(el.dataset.crit){
    S.F.crit[el.dataset.crit] = el.checked;
    clearTimeout(bt); bt = setTimeout(refazerMotor, 300);
    return;
  }
  if(!el.dataset.f) return;
  const k = el.dataset.f;
  let v = el.type === "checkbox" ? el.checked : el.value;
  if(NUMF.has(k)) v = v === "" ? "" : +v;
  S.F[k] = v;
  if(k === "yFrom" || k === "yTo") renderDecades();
  clearTimeout(ft); ft = setTimeout(() => applyFilters(), ["q","yFrom","yTo"].includes(k) ? 250 : 0);
});
$("#side").addEventListener("click", ev => {
  const b = ev.target.closest("button"); if(!b) return;
  const F = S.F;
  if(b.dataset.g){
    const id = b.dataset.g, cur = F.genres[id] || 0, v = cur === 0 ? 1 : cur === 1 ? -1 : 0;
    if(v) F.genres[id] = v; else delete F.genres[id];
    renderGenres(); applyFilters();
  }else if(b.dataset.dec){
    const [a, z] = b.dataset.dec.split("-").map(Number);
    const on = b.dataset.estado === "incluir";
    F.yFrom = on || !a ? "" : a; F.yTo = on ? "" : z;
    $('[data-f="yFrom"]').value = F.yFrom; $('[data-f="yTo"]').value = F.yTo;
    renderDecades(); applyFilters();
  }
});
$("#resetF").onclick = () => {
  const d = defF(), keepK = ["crit"];
  keepK.forEach(k => d[k] = S.F[k]);
  S.F = d; syncFilters(); applyFilters();
};
$("#more").onclick = () => { R0().shown += 30; renderResults(); };

function surprise(){
  const R = R0(), top = R.list.slice(0, 25).filter(c => c.id !== R.spot);
  if(!top.length) return;
  R.spot = top[Math.floor(Math.random() * top.length)].id;
  renderSpot(); enrichVisible();
  $("#spot").scrollIntoView({block:"start", behavior:matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth"});
}
$("#surprise").onclick = surprise;
$("#v-recs").addEventListener("click", ev => {
  const b = ev.target.closest("button"); if(!b) return;
  const R = R0();
  if(b.dataset.fb){
    const id = +b.dataset.id, fb = S.feedback;
    if(b.dataset.fb === "visto"){ S.vistoId = id; $("#dlg-visto-nota").value = ""; OpenDesign.abrirDialogo("dlg-visto"); return; }
    if(b.dataset.fb === "mais"){
      const i = fb.mais.indexOf(id);
      feedback("mais", id, i < 0).catch(fail);
      OpenDesign.toast({texto: i >= 0 ? "Tirado das referências." : "Vai servir de referência nas próximas recomendações.", acao: {rotulo: "Recalcular agora", ao: refazerMotor}});
      b.setAttribute("aria-pressed", String(i < 0));
      return;
    }
    if(b.dataset.fb === "nao"){
      const i = fb.nao.indexOf(id);
      if(i >= 0){ fb.nao.splice(i, 1); S.hidden.delete(id); } else { fb.nao.push(id); S.hidden.add(id); }
      feedback("nao", id, i < 0).catch(fail);
      if(b.closest("#spot")) R.spot = null;
      applyFilters(true);
      if(i < 0) OpenDesign.toast({texto: "Não vai mais aparecer. Os temas e pessoas dele pesam um pouco menos.", acao: {rotulo: "Desfazer", ao: () => { S.hidden.delete(id); feedback("nao", id, false).then(() => applyFilters(true)).catch(fail); }}});
      return;
    }
  }else if(b.dataset.act === "again") surprise();
  else if(b.dataset.act === "closespot"){ R.spot = null; renderSpot(); }
  else if(b.dataset.act === "reset") $("#resetF").click();
});

/* ---------- arquivos, tema, rotas ---------- */
async function takeFiles(files){ if(!files || !files.length) return; try{ await importFiles([...files]); }catch(e){ fail(e); } }
$("#in-file").onchange = ev => { const f = [...ev.target.files]; ev.target.value = ""; takeFiles(f); };

const TXT = {
  content:["Recomendações", "Só por conteúdo. Sua nota prevista: a qualidade pública, calibrada pelas suas notas, mais o que você costuma gostar em autoria, elenco, temas e gêneros. Pessoas com poucos filmes pesam pouco. Filmes que você viu sem dar nota contam com a nota pública como estimativa."]
};
const MODO = {conteudo:"content"};
function go(v){ if(location.hash === "#" + v) route(); else location.hash = "#" + v; }
function route(){
  let v = location.hash.slice(1) || "perfil";
  if(v === "usuarios" || v === "geral") v = "conteudo";   // abas que saíram (só por conteúdo desde 15/12/2026)
  if(!["perfil","conteudo","continuacoes","ajustes"].includes(v)) v = "perfil";
  if(v === "continuacoes" && !S.data) v = "perfil";
  if(MODO[v] && !S.data) v = "perfil";
  delete document.body.dataset.filtrosAbertos;
  $("#v-perfil").hidden = v !== "perfil";
  $("#v-recs").hidden = !MODO[v];
  $("#v-ajustes").hidden = v !== "ajustes";
  $("#v-continuacoes").hidden = v !== "continuacoes";
  $$(".topo-site .aba").forEach(a => {
    a.dataset.v === v ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
    const off = !S.data && (!!MODO[a.dataset.v] || a.dataset.v === "continuacoes");
    off ? a.setAttribute("aria-disabled", "true") : a.removeAttribute("aria-disabled");
  });
  window.scrollTo(0, 0);
  if(v === "perfil"){ S.data ? renderProfile() : renderUpload(); return; }
  if(v === "ajustes"){ renderAjustes(); return; }
  if(v === "continuacoes"){ renderContinuacoes(); return; }
  S.mode = MODO[v];
  const R = R0();
  $("#r-title").textContent = TXT[S.mode][0];
  $("#r-lead").textContent = TXT[S.mode][1];
  syncFilters();
  if(R.cands){ renderLangs(); applyFilters(true); }
  else{ skeleton(); $("#rsub").textContent = ""; $("#spot").innerHTML = ""; $("#franquia").innerHTML = ""; $("#more").hidden = true; garantirMotor(); }
}
const fecharConfig = () => { $("#config").hidden = true; $('[data-od-alternar="config"]').setAttribute("aria-expanded", "false"); };
$("#cfg-import").onclick = () => { fecharConfig(); $("#in-file").click(); };
$("#cfg-limpar").onclick = () => { fecharConfig(); OpenDesign.abrirDialogo("dlg-limpar"); };
$("#cfg-sair").onclick = () => {
  fecharConfig();
  localStorage.removeItem(USUARIO_CHAVE); localStorage.setItem(SAIU_CHAVE, "1");
  S.data = null; S.prof = null; S.motor = null; S.cont = null; S.R = {user:newR(), content:newR(), geral:newR()};
  go("perfil");
};
$("#dlg-confirmar").onclick = () => {
  OpenDesign.fecharDialogo("dlg-limpar");
  const u = S.data?.user;
  (u ? api("perfil?usuario=" + encodeURIComponent(u), {method:"DELETE"}) : Promise.resolve()).catch(fail);
  localStorage.removeItem(USUARIO_CHAVE);
  S.data = null; S.prof = null; S.motor = null; S.cont = null; S.R = {user:newR(), content:newR(), geral:newR()};
  go("perfil");
};
/* ---------- ajustes do recomendador ---------- */
const FMT_AJ = {alfa: v => fmt1(v), qualidade: v => fmt1(v) + "×", bonus: v => fmt1(v) + "×", lambda: v => String(Math.round(v * 100)) + "%", exploracao: v => `${Math.round(20 * v / 3)} de 20`, obscuridade: v => v ? `percentil ${v}` : "desligado"};
function renderAjustes(){
  if(!S.ajustes) S.ajustes = lerAjustes();
  const A = S.ajustes;
  $$("#v-ajustes [data-aj]").forEach(el => {
    const k = el.dataset.aj;
    if(el.type === "checkbox") el.checked = !!A[k];
    else if(el.type === "radio") el.checked = el.value === A[k];
    else { el.value = A[k]; const o = $(`#aj-${k}-v`); if(o) o.textContent = FMT_AJ[k](A[k]); }
  });
  const fb = S.data ? (S.feedback || {visto:{}, mais:[], nao:[]}) : null;
  $("#aj-fb-resumo").textContent = fb ? `${Object.keys(fb.visto).length} marcados como vistos, ${fb.mais.length} "mais assim", ${fb.nao.length} "não me interessa".` : "Importe um perfil para usar.";
  $("#aj-avaliar").disabled = !S.data;
  OpenDesign.atualizarDeslizantes($("#v-ajustes"));
  renderAvaliacoes();
}
function renderAvaliacoes(){
  const H = JSON.parse(localStorage.getItem("rc-filmes-avaliacoes") || "[]");
  if(!H.length){ $("#aj-resultados").innerHTML = ""; return; }
  const abas = [["content", "Recomendações"]];
  const linhas = H.slice(0, 4).map(r => `<tr><td>${new Date(r.quando).toLocaleString("pt-BR", {dateStyle:"short", timeStyle:"short"})}<br><span class="pequeno texto-2">λ ${fmt1(r.ajustes.lambda)}, bônus ${fmt1(r.ajustes.bonus)}, popularidade ${esc(r.ajustes.popularidade || "")}</span></td>${abas.map(([k]) => `<td class="numero">${r[k].watchlist}/${r.watchlistTotal}</td><td class="numero">${r[k].holdoutTop50}/${r.holdoutTotal}<br><span class="pequeno texto-2">posição ${r[k].holdoutPosicaoMedia ?? "n/d"}</span></td><td class="numero">${r[k].diretores}</td>`).join("")}</tr>`).join("");
  $("#aj-resultados").innerHTML = `<div class="tabela-envolucro rc-avaliacao"><table class="tabela"><thead><tr><th rowspan="2">Medição</th>${abas.map(([, n]) => `<th colspan="3">${n}</th>`).join("")}</tr><tr>${abas.map(() => `<th class="numero">Watchlist no top 50</th><th class="numero">Escondidos no top 50</th><th class="numero">Diretores no top 20</th>`).join("")}</tr></thead><tbody>${linhas}</tbody></table></div>
    <p class="ajuda">Watchlist: quantos dos filmes que você quer ver aparecem entre os 50 primeiros. Escondidos: 15% dos filmes com nota 4 ou mais (ou curtidos) saem do perfil de propósito, e conta quantos o recomendador reencontra. As 4 medições mais recentes, para comparar ajustes.</p>`;
}
$("#v-ajustes").addEventListener("input", ev => {
  const el = ev.target, k = el.dataset.aj; if(!k) return;
  const A = S.ajustes;
  A[k] = el.type === "checkbox" ? el.checked : el.type === "radio" ? el.value : +el.value;
  const o = $(`#aj-${k}-v`); if(o) o.textContent = FMT_AJ[k](A[k]);
  gravarAjustes(A);
  if(S.data){ S.motor = null; S.R = {user:newR(), content:newR(), geral:newR()}; }
});
$("#aj-padrao").onclick = () => { S.ajustes = {...AJUSTES_PADRAO}; gravarAjustes(S.ajustes); if(S.data){ S.motor = null; S.R = {user:newR(), content:newR(), geral:newR()}; } renderAjustes(); OpenDesign.toast({texto: "Ajustes de volta ao padrão."}); };
$("#aj-fb-limpar").onclick = async () => {
  if(!S.data) return;
  try{ await api("feedback?usuario=" + encodeURIComponent(S.data.user), {method:"DELETE"}); }catch(e){ fail(e); return; }
  S.feedback = {visto:{}, mais:[], nao:[]}; S.hidden = new Set();
  await recarregarPerfil(); S.motor = null; S.R = {user:newR(), content:newR(), geral:newR()}; renderAjustes();
  OpenDesign.toast({texto: "Feedback apagado."});
};
$("#aj-avaliar").onclick = async () => {
  const b = $("#aj-avaliar"); b.disabled = true; b.setAttribute("aria-busy", "true");
  try{
    const {tarefa} = await postar("avaliar", {usuario:S.data.user, ajustes:S.ajustes});
    const res = await esperarTarefa(tarefa, (m, p) => busy("Avaliação: " + m, p));
    const hist = JSON.parse(localStorage.getItem("rc-filmes-avaliacoes") || "[]");
    hist.unshift(res); localStorage.setItem("rc-filmes-avaliacoes", JSON.stringify(hist.slice(0, 8)));
    unbusy(); renderAvaliacoes();
  }
  catch(e){ fail(e); }
  finally{ b.disabled = false; b.removeAttribute("aria-busy"); }
};
$("#dlg-visto-ok").onclick = async () => {
  const id = S.vistoId, nota = +$("#dlg-visto-nota").value || null;
  OpenDesign.fecharDialogo("dlg-visto");
  S.hidden.add(id); applyFilters(true);
  try{ await feedback("visto", id, true, nota); await recarregarPerfil(); }catch(e){ fail(e); }
  OpenDesign.toast({texto: nota ? "Nota guardada. Ela entra nas próximas recomendações." : "Tirado das recomendações.", acao: {rotulo: "Recalcular agora", ao: refazerMotor}});
};

window.addEventListener("hashchange", route);
(async () => {
  try{
    CONFIG = await api("config");
    AJUSTES_PADRAO = CONFIG.ajustesPadrao;
    /* sem perfil neste navegador: usa o último importado no servidor (o perfil fica lá) */
    const u = localStorage.getItem(USUARIO_CHAVE) || (localStorage.getItem(SAIU_CHAVE) ? "" : (await fetch("../api/perfis").then(r => r.json()).catch(() => ({}))).filmes?.usuario);
    if(u) await carregarPerfil(u).catch(e => { localStorage.removeItem(USUARIO_CHAVE); unbusy(); });
  }catch(e){ fail(e); }
  route();
})();
