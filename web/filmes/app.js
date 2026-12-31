/* Recomendador de filmes: a página. Os dados e o motor ficam no servidor (/api/filmes/…); aqui só a interface. */
"use strict";
/* ---------- utilidades ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = RC.esc, ico = RC.ico;
const nk = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
const fmt1 = n => Number(n).toFixed(1).replace(".", ",");
const fmtN = n => Number(n || 0).toLocaleString("pt-BR");
const stars = r => r ? "★".repeat(Math.floor(r)) + (r % 1 ? "½" : "") : "";
const listPt = a => a.length > 1 ? a.slice(0, -1).join(", ") + " e " + a[a.length - 1] : (a[0] || "");
const yearOf = d => +(String(d || "").slice(0, 4)) || null;

/* ---------- constantes e estado ---------- */
let GEN = [], GN = {};
const DECADES = [[0,1959,"Até 1959"],[1960,1969,"Anos 60"],[1970,1979,"Anos 70"],[1980,1989,"Anos 80"],[1990,1999,"Anos 90"],[2000,2009,"Anos 2000"],[2010,2019,"Anos 2010"],[2020,2039,"Anos 2020"]];
const IMG = "https://image.tmdb.org/t/p/";
const NUMF = new Set(["yFrom","yTo","minAvg","durDe","durAte"]);
/* Duração, em minutos: a escolha rápida ou o intervalo livre. O servidor filtra, para cada modo montar a lista inteira. */
const DURACOES = [["", 90, "Até 1h30"], ["", 120, "Até 2h"], ["", 150, "Até 2h30"], [180, "", "Acima de 3h"]];
const defF = () => ({sort:"match", q:"", minAvg:0, genres:{}, yFrom:"", yTo:"", durDe:"", durAte:"", lang:"", ctry:"", showWl:true});
const newR = () => ({cands:null, cmap:new Map(), list:[], shown:30, spot:null});
const S = {data:null, prof:null, hist:null, cont:null, feat:new Map(), rt:new Map(), F:defF(), R:newR(), ajustes:[], opcoes:null, resumo:null, pedido:0};

/* ---------- status ---------- */
function busy(msg, p){
  $("#estado").hidden = false;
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

/* ---------- servidor: o navegador fala só com o backend (o TMDB e as outras fontes são chamados de lá) ---------- */
async function api(caminho, opcoes = {}){
  let r;
  try{ r = await fetch("../api/filmes/" + caminho, opcoes); }catch(e){ throw new Error("O servidor não respondeu. Confira se o container está de pé."); }
  const j = await r.json().catch(() => ({}));
  if(!r.ok) throw new Error(j.erro || "O servidor respondeu com erro " + r.status + ".");
  return j;
}
const postar = (caminho, corpo) => api(caminho, {method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify(corpo)});
const doUsuario = caminho => caminho + "?usuario=" + encodeURIComponent(S.data.user);
/* Tarefa longa no servidor (importar, recomendar): acompanha o progresso até terminar. A primeira consulta é logo. */
async function esperarTarefa(id, aoProgredir){
  for(let espera = 150;; espera = 500){
    await sleep(espera);
    const r = await fetch("../api/tarefa?id=" + encodeURIComponent(id)).then(x => x.json());
    if(r.estado === "pronta") return r.resultado;
    if(r.estado === "erro" || r.erro) throw new Error(r.erro || "A tarefa falhou.");
    if(aoProgredir) aoProgredir(r.mensagem, r.progresso);
  }
}
let CONFIG = {temChave:true, opcoesPadrao:{}, movielens:{}};
const USUARIO_CHAVE = "rc-filmes-usuario", OPCOES_CHAVE = "rc-filmes-opcoes";
/* "Sair do perfil" grava esta marca para a página não abrir sozinha o último perfil do servidor. */
const SAIU_CHAVE = "rc-filmes-saiu";
function lerOpcoes(){ try{ return {...CONFIG.opcoesPadrao, ...JSON.parse(localStorage.getItem(OPCOES_CHAVE) || "{}")}; }catch(e){ return {...CONFIG.opcoesPadrao}; } }
function gravarOpcoes(){ try{ localStorage.setItem(OPCOES_CHAVE, JSON.stringify(S.opcoes)); }catch(e){} }

/* ---------- importação: o .zip vai inteiro para o servidor ---------- */
async function importFiles(files){
  if(!CONFIG.temChave) throw new Error("Falta a chave do TMDB no .env do servidor (TMDB_API_KEY).");
  let f = files.find(x => /\.zip$/i.test(x.name)) || files[0];
  /* o Safari descompacta o .zip ao baixar: aceita também os .csv soltos */
  const csv = files.filter(x => /\.csv$/i.test(x.name));
  if(csv.length > 1) f = new File([JSON.stringify(Object.fromEntries(await Promise.all(csv.map(async x => [x.name, await x.text()]))))], "arquivos.json");
  busy("Enviando a exportação…");
  const {tarefa} = await api("importar?nome=" + encodeURIComponent(f.name), {method:"POST", body:f});
  const {usuario, novos} = await esperarTarefa(tarefa, busy);
  await carregarPerfil(usuario);
  go("perfil");
  const fora = S.data.films.filter(x => !x.id).length;
  const mudou = novos === null ? "" : novos === 1 ? ", 1 novo desde a última vez" : novos ? `, ${fmtN(novos)} novos desde a última vez` : ", nenhum novo desde a última vez";
  OpenDesign.toast({texto:`${fmtN(S.data.films.length - fora)} filmes importados${mudou}.${fora ? ` ${fmtN(fora)} ficaram de fora: veja o porquê no fim do perfil.` : ""}`});
}
/* Perfil guardado no servidor: histórico, ajustes, detalhes dos filmes e as obras já sem duplicatas. */
async function carregarPerfil(usuario){
  busy("Carregando o perfil…");
  const P = await api("perfil?usuario=" + encodeURIComponent(usuario));
  localStorage.setItem(USUARIO_CHAVE, usuario); localStorage.removeItem(SAIU_CHAVE);
  for(const [id, ft] of Object.entries(P.feat)) S.feat.set(+id, ft);
  S.data = P.D; S.ajustes = P.ajustes; S.R = newR(); S.cont = null;
  S.hist = {obras:P.obras.filter(f => S.feat.has(f.id)).map(f => ({...f, ft:S.feat.get(f.id)}))};
  buildProfile();
  unbusy();
}

/* ---------- recomendações: calculadas no servidor ---------- */
/* suave: troca a lista sem esqueleto e sem voltar ao topo (depois de um ajuste ou de mudar o modo) */
async function recomendar(suave = false){
  const pedido = ++S.pedido;
  if(!suave){ skeleton(); $("#more").hidden = true; }
  $("#r-list").setAttribute("aria-busy", "true");
  try{
    const {tarefa} = await postar("recomendar", {usuario:S.data.user, opcoes:{...S.opcoes, duracao:{de:S.F.durDe, ate:S.F.durAte}}});
    const r = await esperarTarefa(tarefa, (m, p) => { if(pedido === S.pedido) busy(m, p); });
    if(pedido !== S.pedido) return;
    for(const [id, ft] of Object.entries(r.feat)) S.feat.set(+id, ft);
    r.lista.forEach((c, i) => c.ord = i);
    S.ajustes = r.ajustes;
    S.resumo = {...r.resumo, segundos:r.segundos};
    const antes = S.R;
    S.R = {...newR(), cands:r.lista, cmap:new Map(r.lista.map(c => [c.id, c])), shown:suave ? antes.shown : 30};
    unbusy();
    renderListas(); applyFilters(true);
  }catch(e){ if(pedido === S.pedido){ $("#r-list").removeAttribute("aria-busy"); fail(e); } }
}
/* A lista guardada na página não vale mais: refaz agora se ela está na tela, ou na próxima visita. */
function refazer(){ if(!S.data) return; if($("#v-recs").hidden) S.R = newR(); else recomendar(true); }

/* ---------- perfil de gosto ---------- */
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
      <p>Lê a exportação do Letterboxd e procura filmes que você ainda não viu: o que agradou quem gostou dos mesmos filmes que você, e o que você costuma gostar em direção, elenco, temas e gêneros.</p></div></div>
    ${CONFIG.temChave ? "" : RC.aviso("aviso", "Falta a chave do TMDB", "Coloque a chave em TMDB_API_KEY, no .env do servidor, e rode make restart.", "key")}
    <div class="vazio rc-envio" id="drop">
      ${ico("file-upload")}
      <strong>Nenhum perfil importado</strong>
      <span class="pequeno">No Letterboxd, abra <a href="https://letterboxd.com/settings/data/" target="_blank" rel="noopener">Settings, Data</a>, clique em Export your data e envie aqui o .zip que ele baixa. Também dá para arrastar o arquivo para cá. No Safari o .zip vem aberto: escolha todos os .csv da pasta.</span>
      <button type="button" class="botao botao-primario" id="pick">${ico("upload")} Escolher a exportação</button>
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
  const semNota = S.hist.obras.filter(f => !f.r).sort((a, b) => (b.d || "").localeCompare(a.d || ""));
  const unres = films.filter(f => !f.id);
  const obras = S.hist.obras;
  /* Filmes registrados por ano (data do diário ou do registro no Letterboxd) */
  const porAno = new Map(); for(const f of films){ const y = yearOf(f.d); if(y) porAno.set(y, (porAno.get(y) || 0) + 1); }
  const anos = [...porAno.keys()].sort((a, b) => a - b), anosL = [];
  if(anos.length) for(let y = anos[0]; y <= anos[anos.length - 1]; y++) anosL.push({rotulo:anos[anos.length - 1] - anos[0] < 6 ? String(y) : String(y).slice(2), valor:porAno.get(y) || 0, dica:`${y}: ${porAno.get(y) || 0} filmes`});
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
      <div><h1>${esc(D.display)}</h1><p>${fmtN(n - unres.length)} filmes do Letterboxd, importados ${RC.quando(D.at)}.${D.user ? ` <a href="https://letterboxd.com/${esc(D.user)}/" target="_blank" rel="noopener">Abrir o perfil</a>` : ""}</p></div>
      <div class="linha"><button type="button" class="botao" id="swap">${ico("upload")} Importar de novo</button><a class="botao botao-primario" href="#conteudo">${ico("wand")} Ver recomendações</a></div>
    </section>
    <div class="grade-auto rc-metricas">
      ${RC.metrica("movie", "Filmes vistos", fmtN(n - unres.length), unres.length ? `mais ${fmtN(unres.length)} séries, episódios e afins` : "")}
      ${RC.metrica("star", "Com nota", fmtN(rated.length), unres.length ? "contando as séries" : "")}
      ${RC.metrica("chart-bar", "Nota média", rated.length ? fmt1(P.mean) + "<small>de 5</small>" : "n/d")}
      ${RC.metrica("clock", "Horas de filme", fmtN(horas), "pela duração no TMDB")}
      ${RC.metrica("heart", "Curtidos", fmtN(films.filter(f => f.l).length))}
      ${RC.metrica("star", "Favoritos do perfil", fmtN(nFav))}
    </div>

    <section class="rc-secao">
      <div class="rc-secao-cabeca"><h2>O que você vê</h2><p>Notas, gêneros e épocas de todos os filmes importados. Passe o mouse ou toque nas barras para ver os números.</p></div>
      <div class="rc-linhas">
      ${RC.linha(
        pn({titulo:"Gêneros", icone:"masks-theater", ajuda:"Filmes vistos e, ao lado, a sua nota média. Na cor secundária, o que você avalia acima da sua média.", corpo:barrasVistos(gl, "Ainda não há gêneros suficientes.")}),
        [pn({titulo:"Países de produção", icone:"world", ajuda:"Um filme pode ter mais de um país.", corpo:RC.barras(paises, {vazio:"Sem países."})}),
         pn({titulo:"Você e o público", icone:"scale", ajuda:`A sua nota (em 10) menos a média do TMDB, por gênero, nos filmes com pelo menos 50 votos.${difGeral != null ? ` No geral: <b>${sinal(difGeral)}</b>.` : ""}`, corpo:RC.divergentes(difVis.map(x => ({rotulo:GN[x.g], valor:x.v, texto:`<b>${sinal(x.v)}</b>`, dica:`${GN[x.g]}: você dá ${sinal(x.v)} em relação ao público, em ${x.n} filmes`})), {vazio:"Precisa de pelo menos 3 filmes com nota por gênero."}), nota:"À direita, onde você é mais generoso que o público; à esquerda, mais exigente."})])}
      ${RC.linha(
        [pn({titulo:"Suas notas", icone:"star", ajuda:"Quantos filmes com cada nota, de meia a cinco estrelas.", corpo:RC.colunas(H, {titulo:"Distribuição das suas notas", escala:"nota", altura:11})}),
         pn({titulo:"Décadas de lançamento", icone:"calendar", corpo:RC.colunas(decs.map(d => ({rotulo:String(d.key), valor:d.w, dica:`Anos ${d.key}: ${d.w} filmes${d.n ? `, sua média ${fmt1(d.avg)}` : ""}`})), {titulo:"Filmes por década de lançamento", altura:10})})],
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
      <details class="painel rc-detalhe"><summary>${unres.length ? `${fmtN(unres.length)} ${unres.length > 1 ? "títulos ficaram de fora: séries, episódios e o que o TMDB não tem" : "título ficou de fora: o TMDB não tem um filme com esse nome e ano"}` : "Todos os filmes foram encontrados no TMDB"}</summary>${unres.length ? `<p class="pequeno texto-2">O Letterboxd também aceita séries, minisséries e episódios, que não são filmes no TMDB. Eles contam na sua nota média, mas não nos gráficos nem nas recomendações.</p><ul>${unres.slice(0, 300).map(f => `<li>${esc(f.n)}${f.y ? ` (${f.y})` : ""}</li>`).join("")}</ul>` : ""}</details>
      <details class="painel rc-detalhe"><summary>${semNota.length ? `${fmtN(semNota.length)} ${semNota.length > 1 ? "filmes cadastrados sem nota contam como neutros" : "filme cadastrado sem nota conta como neutro"}` : "Nenhum filme cadastrado sem nota"}</summary><p class="pequeno texto-2">${semNota.length ? "Valem o mesmo que a sua média: contam como vistos e mostram o que você costuma ver, sem puxar o gosto para cima nem para baixo." : "Todos os filmes vistos têm nota. Os que você marcar como vistos no Letterboxd sem dar nota aparecem aqui e contam como neutros."}</p>${semNota.length ? `<ul>${semNota.slice(0, 400).map(f => `<li>${esc(S.feat.get(f.id)?.t || f.n)}${f.y ? ` (${f.y})` : ""}</li>`).join("")}</ul>` : ""}</details>
      </div>
    </section>`;
  $("#swap").onclick = () => $("#in-file").click();
}

/* Média do TMDB e do IMDb (as duas de 0 a 10), quando têm votos suficientes. */
function avgOf(c){
  const v = [];
  if(c.va && c.vc >= 30) v.push(c.va);
  if(c.im && c.iv >= 50) v.push(c.im);
  return v.length ? {v:v.reduce((a, b) => a + b, 0) / v.length, n:v.length} : null;
}

/* ---------- lista e filtros ---------- */
function applyFilters(keep){
  const R = S.R; if(!R.cands) return;
  const F = S.F, q = nk(F.q);
  const L = R.cands.filter(c => {
    if(c.wl && !F.showWl) return false;
    for(const [g, v] of Object.entries(F.genres)){ const has = c.g.includes(+g); if(v === 1 && !has) return false; if(v === -1 && has) return false; }
    if(F.yFrom && (!c.y || c.y < F.yFrom)) return false;
    if(F.yTo && (!c.y || c.y > F.yTo)) return false;
    if(F.lang && c.l !== F.lang) return false;
    if(F.ctry && !(c.ctry || []).includes(F.ctry)) return false;
    if(q && !nk(c.t).includes(q) && !nk(c.o).includes(q)) return false;
    c.avg = avgOf(c);
    return !F.minAvg || (c.avg && c.avg.v >= F.minAvg);
  });
  const by = {match:(a, b) => a.ord - b.ord, avg:(a, b) => (b.avg?.v ?? -1) - (a.avg?.v ?? -1) || a.ord - b.ord,
    new:(a, b) => (b.d || "").localeCompare(a.d || ""), old:(a, b) => (a.d || "9").localeCompare(b.d || "9")};
  L.sort(by[F.sort] || by.match);
  R.list = L;
  if(!keep) R.shown = 30;
  renderResults();
  RC.filtrosAtivos($("#v-recs .rc-barra-acoes"), ativos(), L.length);
}
/* filtros ligados, para as fichas acima da lista */
function ativos(){
  const F = S.F, out = [], add = (rotulo, muda) => out.push({rotulo, tirar:refaz => { muda(); if(refaz){ syncFilters(); applyFilters(); } }});
  if(F.q) add(`“${F.q}”`, () => F.q = "");
  if(F.minAvg) add(`Nota ${String(F.minAvg).replace(".", ",")} ou mais`, () => F.minAvg = 0);
  for(const [g, v] of Object.entries(F.genres)) add((v === -1 ? "Sem " : "") + GN[g], () => delete F.genres[g]);
  if(F.yFrom || F.yTo) add(F.yFrom && F.yTo ? `${F.yFrom} a ${F.yTo}` : F.yFrom ? `Desde ${F.yFrom}` : `Até ${F.yTo}`, () => { F.yFrom = F.yTo = ""; });
  if(F.durDe || F.durAte){
    const rapida = DURACOES.find(([a, b]) => a === F.durDe && b === F.durAte);
    out.push({rotulo:rapida ? rapida[2] : textoDuracao(F), tirar:() => { F.durDe = F.durAte = ""; mudarDuracao(0); }});
  }
  if(F.lang) add(langName(F.lang), () => F.lang = "");
  if(F.ctry) add(paisNome(F.ctry), () => F.ctry = "");
  return out;
}
function notasDe(c){
  const out = [], rt = S.rt.get(c.id);
  if(c.im) out.push({fonte:"IMDb", valor:fmt1(c.im), icone:"star", dica:`Média no IMDb, ${fmtN(c.iv)} votos`});
  if(c.vc) out.push({fonte:"TMDB", valor:fmt1(c.va), icone:c.im ? "" : "star", dica:`Média no TMDB, ${fmtN(c.vc)} votos`});
  if(rt != null) out.push({fonte:"Rotten Tomatoes", valor:rt + "%", dica:"Críticas positivas no Rotten Tomatoes, pelo OMDb"});
  return out;
}
/* Rotten Tomatoes: só dos filmes na tela, depois que a lista já apareceu. */
async function carregarRotten(){
  if(!CONFIG.temOmdb) return;
  const ids = S.R.list.slice(0, S.R.shown).map(c => c.id).filter(id => !S.rt.has(id)).slice(0, 60);
  if(!ids.length) return;
  ids.forEach(id => S.rt.set(id, null));
  try{
    const r = await api("rotten?ids=" + ids.join(","));
    for(const [id, v] of Object.entries(r)) if(v != null){ S.rt.set(+id, v); $$(`.rc-obra[data-id="${id}"] .rc-notas`).forEach(el => el.innerHTML = RC.notasDe(notasDe(S.R.cmap.get(+id)))); }
  }catch(e){ console.warn(e); }
}
/* Por que recomendei: cada motivo que o motor devolveu vira uma frase. */
const ACAO = {mais:["thumb-up", "mais"], menos:["thumb-down", "menos"], nenhuma:["ban", "nenhuma"]};
function nomeMotivo(tipo, nome){ return tipo === "genero" ? GN[nome] || nome : tipo === "pais" ? paisNome(nome) : tipo === "idioma" ? langName(nome) : nome; }
function motivo(x){
  const filmes = () => listPt(x.filmes.map(f => `<b>${esc(f.n)}</b>${f.fav ? " (favorito)" : f.l ? " (curtido)" : f.r ? ` (${stars(f.r)})` : ""}`));
  const alvo = String(x.alvo || "").split(":")[0];
  const txt = {
    ajuste:() => `Você pediu <b>${ACAO[x.acao][1]}</b> ${alvo === "filme" ? "filmes como" : "de"} <b>${esc(nomeMotivo(alvo, x.nome))}</b>`,
    vizinhos:() => `Quem gostou de ${filmes()} costuma gostar deste`,
    apoio:() => `Recomendado no TMDB para quem gostou de ${filmes()}`,
    caracteristica:() => `${x.rot}: <b>${esc(nomeMotivo(x.grupo, x.nome))}</b> <em>${x.vistos} filmes vistos, ${x.v > 0 ? "acima" : "abaixo"} da sua média</em>`,
    habito:() => x.v > 0 ? "Do tipo que você mais vê: gênero, época, país e idioma" : "Foge do que você costuma ver em gênero, época, país ou idioma",
    qualidade:() => "Bem avaliado pelo público",
    watchlist:() => "Está na sua watchlist",
  }[x.tipo]();
  return `<li data-sinal="${x.v > 0 ? "mais" : "menos"}">${ico(x.icone)}<span>${txt}</span></li>`;
}
const duracaoTxt = min => min ? (min < 60 ? `${min} min` : `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, "0") : ""}`) : "";
function card(c, i){
  const ft = S.feat.get(c.id), tag = (ic, txt, dica = "") => `<span class="etiqueta" data-cor="secundaria"${dica ? ` title="${dica}"` : ""}>${ico(ic)} ${txt}</span>`;
  const ajustado = S.ajustes.some(a => a.alvo === "filme:" + c.id || a.filme?.id === c.id), link = `https://letterboxd.com/tmdb/${c.id}/`;
  return RC.obra({
    id:c.id, link, titulo:c.t, original:c.o && nk(c.o) !== nk(c.t) ? c.o : "", pos:i >= 0 ? i + 1 : "",
    capa:c.p ? `<img src="${IMG}w342${c.p}" alt="" loading="lazy">` : "",
    fatos:[c.y, c.rt && `${ico("clock")}${duracaoTxt(c.rt)}`, esc(c.g.map(g => GN[g]).filter(Boolean).slice(0, 3).join(", "))],
    detalhe:ft?.dir?.length ? `De <b>${esc(listPt(ft.dir.map(d => d[1])))}</b>` : "",
    combina:c.compat, notas:notasDe(c),
    etiquetas:[c.descoberta && tag("compass", "Descoberta", "Fora do que você costuma ver ou pouco conhecido, mas com motivo para combinar com você"), c.wl && tag("bookmark", "Na sua watchlist")].filter(Boolean).join(""),
    motivos:c.exp.map(motivo),
    sobre:ft?.ov && {titulo:ft.cast.length ? "Sinopse e elenco" : "Sinopse", corpo:`<p>${esc(ft.ov)}</p>${ft.cast.length ? `<p class="pequeno">Com ${esc(listPt(ft.cast.slice(0, 4).map(p => p[1])))}.</p>` : ""}`},
    acoes:`<a class="botao" href="${link}" target="_blank" rel="noopener">${ico("external-link")} Letterboxd</a>
      <button type="button" class="botao botao-terciario" data-ajustar="${c.id}" aria-haspopup="dialog" aria-pressed="${ajustado}">${ico("adjustments-horizontal")} Ajustar</button>`,
  });
}
function renderSpot(){
  const R = S.R, c = R.spot ? R.cmap.get(R.spot) : null;
  $("#spot").innerHTML = c ? `<div class="rc-sorteio"><div class="rc-sorteio-topo"><h2>${ico("dice-5")} Sorteado entre as melhores sugestões</h2><div class="linha"><button type="button" class="botao" data-act="again">${ico("dice-5")} Sortear outro</button><button type="button" class="botao botao-terciario" data-act="closespot">Fechar sorteio</button></div></div>${card(c, -1)}</div>` : "";
}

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
      unbusy();
    }catch(e){ fail(e); box.innerHTML = ""; return; }
    finally{ S.contBusy = false; }
    if(location.hash !== "#continuacoes") return;
  }
  const C = S.cont;
  const cartao = c => { const avg = avgOf(c), serie = (c.colecao || "").replace(/(:|,)? ?Coleção$/i, "");
    return RC.continuacao({link:`https://letterboxd.com/tmdb/${c.id}/`, titulo:c.t, img:c.p ? `<img src="${IMG}w342${c.p}" alt="" loading="lazy">` : "", nota:avg && `${ico("star")} ${fmt1(avg.v)}`,
      linhas:[c.lancado ? String(c.y || "") : c.d ? fmtDia(c.d) : "Sem data", c.depoisDe ? `Depois de ${c.depoisDe}` : c.antesDe ? `Antes de ${c.antesDe}` : serie, c.sua ? `Sua média na franquia: ${fmt1(c.sua)}` : ""]}); };
  const bloco = (titulo, L, vazio) => `<section class="rc-secao"><div class="rc-secao-cabeca"><h2>${titulo} <span class="aba-contagem">${L.length}</span></h2></div>${L.length ? `<div class="grade-auto grade-midia rc-capas">${L.map(cartao).join("")}</div>` : `<p class="texto-2">${vazio}</p>`}</section>`;
  /* pela franquia: a de que você mais gostou primeiro e, dentro dela, na ordem em que os filmes saíram */
  const porData = S.contOrdem === "data", lancados = porData ? C.lancados : [...C.lancados].sort((a, b) => b.gosto - a.gosto || a.col - b.col || a.d.localeCompare(b.d));
  const opcao = (v, t) => `<label><input type="radio" name="cont-ordem" value="${v}" ${porData === (v === "data") ? "checked" : ""}><span>${t}</span></label>`;
  box.innerHTML = `<div class="linha rc-ordem"><div class="segmentado" role="radiogroup" aria-label="Ordem das continuações">${opcao("gosto", "Que você mais gostou")}${opcao("data", "Mais recentes")}</div><p class="pequeno texto-2">${C.colecoes} ${C.colecoes === 1 ? "franquia" : "franquias"} entre os filmes que você viu.</p></div>`
    + bloco("Já lançados", lancados, "Nada pendente nas coleções que você começou.")
    + bloco("Anunciados", C.anunciados, "Nenhum filme anunciado nessas coleções.");
}
$("#cont-corpo").addEventListener("change", e => { if(e.target.name !== "cont-ordem") return; S.contOrdem = e.target.value; renderContinuacoes(); $(`#cont-corpo input[value="${S.contOrdem}"]`)?.focus(); });
const fmtDia = d => new Date(d + "T12:00:00").toLocaleDateString("pt-BR", {day:"numeric", month:"short", year:"numeric"});
function renderResults(){
  const R = S.R, L = R.list, box = $("#r-list"), r = S.resumo;
  box.removeAttribute("aria-busy");
  $("#r-contagem").textContent = `${fmtN(L.length)} ${L.length === 1 ? "filme" : "filmes"}`;
  $("#rsub").innerHTML = r ? `<span>${fmtN(r.candidatos)} candidatos comparados com os seus ${fmtN(r.vistos)} filmes, em ${fmt1(r.segundos)} s.</span>${r.movielens ? "" : `<span>Sem o arquivo do MovieLens: as recomendações melhoram bastante com ele. Gere nas configurações, em Ajustes do recomendador.</span>`}` : "";
  if(RC.diasDesde(S.data.at) >= 30) $("#rsub").innerHTML += `<span>A sua exportação do Letterboxd é de ${RC.quando(S.data.at)}. <a href="#perfil">Importe de novo</a> para tirar o que você já viu desde então.</span>`;
  renderSpot();
  const vazio = (ic, a, b) => `<div class="vazio">${ico(ic)}<strong>${a}</strong><span class="pequeno">${b}</span></div>`;
  if(!R.cands.length && !S.F.durDe && !S.F.durAte) box.innerHTML = vazio("star", "Nenhuma recomendação ainda", "As recomendações saem das suas notas, curtidas e favoritos. Confira se a exportação tem o ratings.csv, ou se algum ajuste está bloqueando tudo.");
  else if(!L.length) box.innerHTML = `<div class="vazio">${ico("filter-off")}<strong>Nada passou pelos filtros</strong><span class="pequeno">Afrouxe a duração, os gêneros, a época, o país ou a nota média mínima.</span><button type="button" class="botao botao-primario" data-act="reset">${ico("filter-off")} Limpar filtros</button></div>`;
  else box.innerHTML = L.slice(0, R.shown).map(card).join("");
  $("#more").hidden = L.length <= R.shown;
  carregarRotten();
}
function skeleton(){
  $("#r-list").innerHTML = RC.esqueletos(3); $("#spot").innerHTML = ""; $("#rsub").textContent = ""; $("#r-contagem").textContent = "";
}

/* ---------- botão Ajustar: 1. o que eu quero; 2. o motivo, com os dados do filme ---------- */
const PEDIDO = {
  mais:["Mais recomendações", "Aumenta o peso do que você escolher. A lista continua variada."],
  menos:["Menos recomendações", "Diminui o peso, sem bloquear."],
  nenhuma:["Nenhuma recomendação", "Bloqueia de vez o que você escolher."],
};
const AMPLOS = new Set(["genero", "epoca", "pais"]);
const AJ = {filme:null, acao:null, escolhidos:new Map(), confirmar:false};
function motivosDoFilme(c){
  const ft = S.feat.get(c.id), decada = Math.floor((ft.y || 0) / 10) * 10, l = (g, L) => (L || []).map(([id, nome]) => ({alvo:g + ":" + id, nome}));
  return [
    ["Este filme", [{alvo:"filme:" + c.id, nome:c.t}]],
    ["Direção", l("diretor", ft.dir)], ["Roteiro", l("roteirista", ft.wri)], ["Elenco", l("ator", ft.cast)],
    ["Gênero", l("genero", ft.g.filter(g => GN[g]).map(g => [g, GN[g]]))], ["Tema", l("tema", ft.kw)],
    ["Franquia", ft.coll ? l("franquia", [ft.coll]) : []], ["Época", ft.y ? [{alvo:"epoca:" + decada, nome:"Anos " + decada}] : []],
    ["País", l("pais", (ft.ctry || []).map(x => [x, x]))],
  ].filter(([, L]) => L.length);
}
function abrirAjuste(id){
  AJ.filme = S.R.cmap.get(id); if(!AJ.filme) return;
  AJ.acao = null; AJ.escolhidos = new Map(); AJ.confirmar = false;
  renderAjuste(); OpenDesign.abrirDialogo("dlg-ajuste");
}
function renderAjuste(){
  const c = AJ.filme, box = $("#dlg-ajuste-corpo"), amplos = [...AJ.escolhidos.values()].filter(m => AMPLOS.has(m.alvo.split(":")[0]));
  $("#dlg-ajuste-titulo").textContent = AJ.acao ? PEDIDO[AJ.acao][0] : "Ajustar recomendações";
  $("#dlg-ajuste-voltar").hidden = !AJ.acao; $("#dlg-ajuste-ok").hidden = !AJ.acao;
  if(!AJ.acao){
    box.innerHTML = `<p>O que você quer a partir de <b>${esc(c.t)}</b>?</p><div class="lista-config">${Object.entries(PEDIDO).map(([k, [t, d]]) =>
      `<button type="button" class="linha-config" data-acao="${k}">${ico(ACAO[k][0])}<span class="linha-texto"><span class="linha-titulo">${t}</span><span class="linha-descricao">${d}</span></span>${ico("chevron-right")}</button>`).join("")}</div>
      <p class="ajuda">Já viu este filme? Marque como visto no Letterboxd e importe a exportação de novo.</p>`;
    return;
  }
  if(AJ.confirmar){
    box.innerHTML = `<p>Isso tira da lista <b>todos</b> os filmes de ${listPt(amplos.map(m => `<b>${esc(nomeMotivo(m.alvo.split(":")[0], m.nome))}</b>`))}. Dá para desfazer nos ajustes do recomendador.</p>`;
    $("#dlg-ajuste-ok").textContent = "Bloquear tudo isso"; $("#dlg-ajuste-ok").disabled = false; return;
  }
  const atual = new Map(S.ajustes.map(a => [a.alvo, a.acao]));
  box.innerHTML = `<p>Por causa de quê? Dá para marcar mais de um.</p><div class="rc-ajuste-motivos">${motivosDoFilme(c).map(([rot, L]) => `<fieldset><legend>${rot}</legend><div class="rc-fichas">${L.map(m => {
    const g = m.alvo.split(":")[0], on = AJ.escolhidos.has(m.alvo), ja = atual.get(m.alvo);
    return `<button type="button" class="rc-ficha" data-alvo="${esc(m.alvo)}" data-nome="${esc(m.nome)}" aria-pressed="${on}">${on ? ico("check") : ""}${esc(nomeMotivo(g, m.nome))}${ja ? ` <small>(já em ${ACAO[ja][1]})</small>` : ""}</button>`; }).join("")}</div></fieldset>`).join("")}</div>`;
  $("#dlg-ajuste-ok").textContent = "Aplicar"; $("#dlg-ajuste-ok").disabled = !AJ.escolhidos.size;
}
$("#dlg-ajuste").addEventListener("click", ev => {
  const b = ev.target.closest("button"); if(!b) return;
  if(b.dataset.acao){ AJ.acao = b.dataset.acao; renderAjuste(); }
  else if(b.dataset.alvo){
    const {alvo, nome} = b.dataset, rolagem = $(".rc-ajuste-motivos").scrollTop;
    AJ.escolhidos.has(alvo) ? AJ.escolhidos.delete(alvo) : AJ.escolhidos.set(alvo, {alvo, nome});
    renderAjuste(); $(".rc-ajuste-motivos").scrollTop = rolagem; $(`#dlg-ajuste [data-alvo="${CSS.escape(alvo)}"]`)?.focus();
  }
});
$("#dlg-ajuste-voltar").onclick = () => { if(AJ.confirmar) AJ.confirmar = false; else { AJ.acao = null; AJ.escolhidos = new Map(); } renderAjuste(); };
$("#dlg-ajuste-ok").onclick = async () => {
  const motivos = [...AJ.escolhidos.values()], amplo = motivos.some(m => AMPLOS.has(m.alvo.split(":")[0]));
  if(AJ.acao === "nenhuma" && amplo && !AJ.confirmar){ AJ.confirmar = true; renderAjuste(); return; }
  OpenDesign.fecharDialogo("dlg-ajuste");
  const antes = new Map(S.ajustes.map(a => [a.alvo, a]));
  try{
    S.ajustes = await postar("ajustes", {usuario:S.data.user, acao:AJ.acao, motivos, filme:{id:AJ.filme.id, t:AJ.filme.t}});
    S.cont = null; refazer();
    OpenDesign.toast({texto:motivos.length === 1 && AJ.acao === "nenhuma" && /^filme:/.test(motivos[0].alvo) ? `${AJ.filme.t} saiu da lista.` : "Ajuste guardado. A lista já conta com ele.", acao:{rotulo:"Desfazer", ao:async () => {
      try{
        for(const m of motivos){ const a = antes.get(m.alvo); S.ajustes = a ? await postar("ajustes", {usuario:S.data.user, acao:a.acao, motivos:[{alvo:a.alvo, nome:a.nome}], filme:a.filme}) : await api(doUsuario("ajustes") + "&alvo=" + encodeURIComponent(m.alvo), {method:"DELETE"}); }
        S.cont = null; refazer();
      }catch(e){ fail(e); }
    }}});
  }catch(e){ fail(e); }
};

/* ---------- barra lateral ---------- */
function renderGenres(){
  $("#f-genres").innerHTML = GEN.filter(([id]) => id !== 10770).map(([id, n]) => {
    const v = S.F.genres[id] || 0, est = v === 1 ? "incluir" : v === -1 ? "excluir" : "";
    return `<button type="button" class="rc-ficha" data-g="${id}" data-estado="${est}" aria-label="${n}${v === 1 ? ", exigido" : v === -1 ? ", excluído" : ""}">${v === 1 ? ico("check") : v === -1 ? ico("ban") : ""}${n}</button>`;
  }).join("");
}
function renderDecades(){
  $("#f-decades").innerHTML = DECADES.map(([a, b, l]) => {
    const on = (a ? +S.F.yFrom === a : !S.F.yFrom) && +S.F.yTo === b;
    return `<button type="button" class="rc-ficha" data-dec="${a}-${b}" data-estado="${on ? "incluir" : ""}" aria-pressed="${on}">${on ? ico("check") : ""}${l}</button>`;
  }).join("");
}
const textoDuracao = F => F.durDe && F.durAte ? `${duracaoTxt(Math.min(F.durDe, F.durAte))} a ${duracaoTxt(Math.max(F.durDe, F.durAte))}` : F.durDe ? `${duracaoTxt(F.durDe)} ou mais` : F.durAte ? `Até ${duracaoTxt(F.durAte)}` : "Qualquer duração";
function renderDuracoes(){
  const F = S.F;
  $("#f-duracoes").innerHTML = DURACOES.map(([a, b, l], i) => { const on = F.durDe === a && F.durAte === b; return `<button type="button" class="rc-ficha" data-dur="${i}" aria-pressed="${on}">${on ? ico("check") : ""}${l}</button>`; }).join("");
  $("#dur-texto").textContent = textoDuracao(F);
}
let esperaDuracao = null;
function mudarDuracao(espera){
  renderDuracoes(); for(const k of ["durDe", "durAte"]){ const el = $(`[data-f="${k}"]`); if(el !== document.activeElement) el.value = S.F[k]; }
  clearTimeout(esperaDuracao); esperaDuracao = setTimeout(() => { S.R.shown = 30; recomendar(true); }, espera);
}
/* idioma e país: só os que existem na lista, com a contagem */
function renderListas(){
  for(const [campo, id, valores, nome] of [["lang", "#f-lang", c => c.l ? [c.l] : [], langName], ["ctry", "#f-pais", c => c.ctry || [], paisNome]]){
    const cnt = new Map(RC.contar(S.R.cands || [], valores));
    if(S.F[campo] && !cnt.has(S.F[campo])) cnt.set(S.F[campo], 0);
    $(id).innerHTML = `<option value="">Qualquer</option>` + [...cnt].map(([k, n]) => `<option value="${esc(k)}">${esc(nome(k))} (${n})</option>`).join("");
    $(id).value = S.F[campo];
  }
}
function syncFilters(){
  $$("#side [data-f]").forEach(el => { const v = S.F[el.dataset.f]; if(el.type === "checkbox") el.checked = !!v; else el.value = v ?? ""; });
  $$('[name="modo"]').forEach(el => el.checked = el.value === S.opcoes.modo);
  renderGenres(); renderDecades(); renderDuracoes();
}
let ft = null;
$("#side").addEventListener("input", ev => {
  const el = ev.target, k = el.dataset.f; if(!k) return;
  let v = el.type === "checkbox" ? el.checked : el.value;
  if(NUMF.has(k)) v = v === "" ? "" : +v;
  S.F[k] = v;
  if(k === "durDe" || k === "durAte"){ if(!(S.F[k] > 0)) S.F[k] = ""; mudarDuracao(500); return; }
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
  }else if(b.dataset.dur){
    const [a, z] = DURACOES[b.dataset.dur], on = F.durDe === a && F.durAte === z;
    F.durDe = on ? "" : a; F.durAte = on ? "" : z; mudarDuracao(0);
  }else if(b.dataset.dec){
    const [a, z] = b.dataset.dec.split("-").map(Number), on = b.dataset.estado === "incluir";
    F.yFrom = on || !a ? "" : a; F.yTo = on ? "" : z;
    $('[data-f="yFrom"]').value = F.yFrom; $('[data-f="yTo"]').value = F.yTo;
    renderDecades(); applyFilters();
  }
});
$("#resetF").onclick = () => { const tinha = S.F.durDe || S.F.durAte; S.F = defF(); syncFilters(); tinha ? mudarDuracao(0) : applyFilters(); };
$("#more").onclick = () => { S.R.shown += 30; renderResults(); };
$$('[name="modo"]').forEach(el => el.onchange = () => { S.opcoes.modo = el.value; gravarOpcoes(); recomendar(true); });

function surprise(){
  const R = S.R, top = R.list.slice(0, 25).filter(c => c.id !== R.spot);
  if(!top.length) return;
  R.spot = top[Math.floor(Math.random() * top.length)].id;
  renderSpot();
  $("#spot").scrollIntoView({block:"start", behavior:matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth"});
}
$("#surprise").onclick = surprise;
$("#v-recs").addEventListener("click", ev => {
  const b = ev.target.closest("button"); if(!b) return;
  if(b.dataset.ajustar) abrirAjuste(+b.dataset.ajustar);
  else if(b.dataset.act === "again") surprise();
  else if(b.dataset.act === "closespot"){ S.R.spot = null; renderSpot(); }
  else if(b.dataset.act === "reset") $("#resetF").click();
});

/* ---------- arquivos e rotas ---------- */
async function takeFiles(files){ if(!files || !files.length) return; try{ await importFiles([...files]); }catch(e){ fail(e); } }
$("#in-file").onchange = ev => { const f = [...ev.target.files]; ev.target.value = ""; takeFiles(f); };

function go(v){ if(location.hash === "#" + v) route(); else location.hash = "#" + v; }
function route(){
  let v = location.hash.slice(1) || "perfil";
  if(!["perfil","conteudo","continuacoes","ajustes"].includes(v)) v = "perfil";
  if(!S.data && (v === "conteudo" || v === "continuacoes")) v = "perfil";
  delete document.body.dataset.filtrosAbertos;
  $("#v-perfil").hidden = v !== "perfil";
  $("#v-recs").hidden = v !== "conteudo";
  $("#v-ajustes").hidden = v !== "ajustes";
  $("#v-continuacoes").hidden = v !== "continuacoes";
  $$(".topo-site .aba").forEach(a => {
    a.dataset.v === v ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
    !S.data && a.dataset.v !== "perfil" ? a.setAttribute("aria-disabled", "true") : a.removeAttribute("aria-disabled");
  });
  window.scrollTo(0, 0);
  if(v === "perfil"){ S.data ? renderProfile() : renderUpload(); return; }
  if(v === "ajustes"){ renderAjustes(); return; }
  if(v === "continuacoes"){ renderContinuacoes(); return; }
  syncFilters();
  if(S.R.cands){ renderListas(); applyFilters(true); } else recomendar();
}
const fecharConfig = () => { $("#config").hidden = true; $('[data-od-alternar="config"]').setAttribute("aria-expanded", "false"); };
function descarregar(){ localStorage.removeItem(USUARIO_CHAVE); S.data = S.prof = S.hist = S.cont = null; S.ajustes = []; S.R = newR(); S.pedido++; go("perfil"); }
$("#cfg-import").onclick = () => { fecharConfig(); $("#in-file").click(); };
$("#cfg-limpar").onclick = () => { fecharConfig(); OpenDesign.abrirDialogo("dlg-limpar"); };
$("#cfg-sair").onclick = () => { fecharConfig(); localStorage.setItem(SAIU_CHAVE, "1"); descarregar(); };
$("#dlg-confirmar").onclick = async () => {
  OpenDesign.fecharDialogo("dlg-limpar");
  if(S.data) try{ await api(doUsuario("perfil"), {method:"DELETE"}); }catch(e){ fail(e); return; }
  descarregar();
};

/* ---------- página de ajustes ---------- */
const TIPO = {filme:"Filme", diretor:"Direção", roteirista:"Roteiro", ator:"Elenco", genero:"Gênero", tema:"Tema", franquia:"Franquia", epoca:"Época", pais:"País"};
function renderAjustes(){
  $$("#v-ajustes [data-op]").forEach(el => { const v = S.opcoes[el.dataset.op]; el.checked = el.type === "checkbox" ? !!v : el.value === v; });
  const L = [...S.ajustes].reverse();
  $("#aj-lista").innerHTML = !S.data ? `<p class="linha-config texto-2">Importe um perfil para usar os ajustes.</p>`
    : !L.length ? `<p class="linha-config texto-2">Nenhum ajuste ainda. Use o botão Ajustar em qualquer filme recomendado.</p>`
    : L.map(a => { const g = a.alvo.split(":")[0]; return `<div class="linha-config">${ico(ACAO[a.acao][0])}<span class="linha-texto"><span class="linha-titulo">${PEDIDO[a.acao][0]}: ${esc(nomeMotivo(g, a.nome))}</span><span class="linha-descricao">${TIPO[g]}${a.filme && g !== "filme" ? `, a partir de ${esc(a.filme.t)}` : ""}</span></span><button type="button" class="botao" data-desfazer="${esc(a.alvo)}">Desfazer</button></div>`; }).join("");
  $("#aj-resetar").hidden = !L.length;
  const m = CONFIG.movielens;
  $("#aj-ml-estado").textContent = m.existe ? `${fmtN(m.filmes)} filmes, gerado em ${new Date(m.criado).toLocaleDateString("pt-BR")}. Gerar de novo baixa 240 MB e leva alguns minutos.` : "Ainda não foi gerado neste servidor. Baixa 240 MB, treina em alguns minutos e apaga os dados brutos.";
}
$("#v-ajustes").addEventListener("change", ev => {
  const el = ev.target, k = el.dataset.op; if(!k) return;
  S.opcoes[k] = el.type === "checkbox" ? el.checked : el.value;
  gravarOpcoes(); refazer();
});
$("#aj-lista").addEventListener("click", async ev => {
  const b = ev.target.closest("[data-desfazer]"); if(!b) return;
  try{ S.ajustes = await api(doUsuario("ajustes") + "&alvo=" + encodeURIComponent(b.dataset.desfazer), {method:"DELETE"}); S.cont = null; refazer(); renderAjustes(); }catch(e){ fail(e); }
});
$("#aj-resetar").onclick = () => OpenDesign.abrirDialogo("dlg-resetar");
$("#dlg-resetar-ok").onclick = async () => {
  OpenDesign.fecharDialogo("dlg-resetar");
  try{ S.ajustes = await api(doUsuario("ajustes"), {method:"DELETE"}); S.cont = null; refazer(); renderAjustes(); OpenDesign.toast({texto:"Todos os ajustes foram apagados."}); }catch(e){ fail(e); }
};
$("#aj-movielens").onclick = async () => {
  const b = $("#aj-movielens"); b.disabled = true;
  try{
    const {tarefa} = await postar("movielens", {});
    CONFIG.movielens = await esperarTarefa(tarefa, busy);
    unbusy(); refazer(); renderAjustes(); OpenDesign.toast({texto:"Relações do MovieLens prontas."});
  }catch(e){ fail(e); }
  finally{ b.disabled = false; }
};

window.addEventListener("hashchange", route);
(async () => {
  try{
    CONFIG = await api("config");
    GEN = CONFIG.generos; GN = Object.fromEntries(GEN); S.opcoes = lerOpcoes();
    /* sem perfil neste navegador: usa o último importado no servidor (o perfil fica lá) */
    const u = localStorage.getItem(USUARIO_CHAVE) || (localStorage.getItem(SAIU_CHAVE) ? "" : (await fetch("../api/perfis").then(r => r.json()).catch(() => ({}))).filmes?.usuario);
    if(u) await carregarPerfil(u).catch(() => { localStorage.removeItem(USUARIO_CHAVE); unbusy(); });
  }catch(e){ fail(e); }
  route();
})();
