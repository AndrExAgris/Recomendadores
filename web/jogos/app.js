/* Jogos (Recomendadores): a página. Conversa só com o servidor (src/rotas/jogos.js), que lê a Steam e faz as contas. */
const { esc, ico, NF, NF1, NFC } = RC;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const pct = (x) => `${NF.format(Math.round(x * 100))}%`;
const listPt = (l) => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} e ${l[l.length - 1]}`;

/* Jogo da Família Steam sem tempo informado pela Steam: "sem registro" em vez de 0 min. */
const tempoJogo = (j) => j.familia && !j.min ? "sem registro" : horas(j.min);
function horas(min) {
  if (!min) return "0 min";
  if (min < 60) return `${min} min`;
  const h = min / 60;
  return h < 10 ? `${NF1.format(h)} h` : `${NF.format(Math.round(h))} h`;
}

const loja = (id) => `https://store.steampowered.com/app/${id}/`;
const CDN = "https://shared.cloudflare.steamstatic.com/store_item_assets/";
const urlIcone = (j) => j.icone ? `https://media.steampowered.com/steamcommunity/public/images/apps/${j.id}/${j.icone}.jpg` : `https://cdn.cloudflare.steamstatic.com/steam/apps/${j.id}/capsule_sm_120.jpg`;   // fora da conta não vem ícone: usa a capa da loja
const imgCapa = (id, faixa) => `<img alt="" loading="lazy" src="${CDN}steam/apps/${id}/library_600x900.jpg" data-alt="${CDN}${esc(faixa || `steam/apps/${id}/header.jpg`)}" onerror="capaFalhou(this)">`;
/* Na grade das recomendações: a imagem larga da loja (460 × 215). Nos jogos novos o endereço vem da loja. */
const imgFaixa = (c) => `<img alt="" loading="lazy" src="${CDN}${esc(c.img || `steam/apps/${c.id}/header.jpg`)}" onerror="capaFalhou(this)">`;
window.capaFalhou = (img) => {
  if (img.dataset.alt) { img.src = img.dataset.alt; img.dataset.alt = ""; }
  else img.remove();
};

const { api, postar, tarefa: pedir } = RC.servidor("jogos");
/** Pede um trabalho longo ao servidor e mostra o andamento em el até terminar. */
async function tarefa(caminho, corpo, el) {
  try { return await pedir(caminho, corpo, (m, p) => el && mostrarProgresso(el, m || "Trabalhando", p)); }
  finally { if (el) el.hidden = true; }
}

// ------------------------------------------------------------ configuração salva
const CFG_CHAVE = "recomendadores-jogos:config";
const cfg = Object.assign(
  { qtd: 48, pop: "equilibrado", modo: "normal", positivas: 0.8, minimo: 200, anos: 0, preco: "", com: "", pt: false, ultimo: "", nome: "" },
  (() => { try { return JSON.parse(localStorage.getItem(CFG_CHAVE) || "{}"); } catch { return {}; } })()
);
const salvarCfg = () => { try { localStorage.setItem(CFG_CHAVE, JSON.stringify(cfg)); } catch { /* sem armazenamento */ } };

// ------------------------------------------------------------ estado
let CONFIG = { temChave: true, dimensoes: {}, bibliotecas: {}, tags: {} };
const vazioE = () => ({ p: null, jogos: [], ajustes: [], R: null, cont: null, qual: "historico", paginas: 1 });
const E = { ...vazioE(), steamid: null, carregando: false, varrendo: false, geracao: 0, pedido: 0 };
/** Nome da tag em português (a chave é em inglês, como na Steam). */
const nomeTag = (t) => CONFIG.tags[t] || t;
const ehJogo = (j) => !/soundtrack|\bost\b|\bdemo\b|playtest|dedicated server|\bsdk\b|artbook/i.test(j.nome || "");

// ------------------------------------------------------------ peças de interface
/* parte: de 0 a 1, ou null quando não dá para medir */
function mostrarProgresso(el, texto, parte = null) {
  el.hidden = false;
  el.innerHTML = `<div class="painel rc-tarefa" aria-live="polite">
    <div class="progresso-legenda"><span>${ico("loader-2", "girando")} ${esc(texto)}</span><span>${parte != null ? pct(parte) : ""}</span></div>
    ${parte != null ? `<progress class="progresso" value="${parte}" max="1"></progress>` : `<progress class="progresso"></progress>`}
  </div>`;
}
function mostrarErro(el, titulo, msg) {
  el.hidden = false;
  el.innerHTML = RC.aviso("erro", titulo, esc(msg));
}
const vazio = (icone, titulo, texto) => RC.vazio(icone, titulo, esc(texto));

function ocupar(botao, ocupado, textoOcupado) {
  if (!botao) return;
  if (!botao.dataset.original) botao.dataset.original = botao.innerHTML;
  botao.disabled = ocupado;
  botao.innerHTML = ocupado ? `${ico("loader-2", "girando")} ${esc(textoOcupado)}` : botao.dataset.original;
}

const celulaJogo = (j) => `<div class="rc-celula-obra">${j.id ? `<img alt="" loading="lazy" src="${urlIcone(j)}" onerror="this.replaceWith(Object.assign(document.createElement('span'), {className: 'rc-sem-icone'}))">` : '<span class="rc-sem-icone"></span>'}<a href="${loja(j.id)}" target="_blank" rel="noopener">${esc(j.nome)}</a></div>`;

function celulaConq(j) {
  if (!j.conq?.tem) return `<span class="texto-2">n/d</span>`;
  const f = j.feitas, t = j.conq.total;
  return `<div class="progresso-grupo rs-conq"><div class="progresso-legenda"><span>${NF.format(f)} / ${NF.format(t)}</span><span>${pct(f / t)}</span></div><progress class="progresso" value="${f}" max="${t}"></progress></div>`;
}

function tabela(cabecalhos, linhas) {
  return `<div class="tabela-envolucro"><table class="tabela">
    <thead><tr>${cabecalhos.map(([t, num]) => `<th${num ? ' class="numero"' : ""}>${t}</th>`).join("")}</tr></thead>
    <tbody>${linhas.join("")}</tbody></table></div>`;
}

function cartaoJogo(id, nome, notaHtml, etiquetaHtml, meta, porqueLista) {
  return `<a class="cartao-midia" href="${loja(id)}" target="_blank" rel="noopener" title="${esc(nome)}">
    <div class="cartao-midia-capa">${imgCapa(id)}${etiquetaHtml || ""}${notaHtml || ""}</div>
    <span class="cartao-midia-titulo">${esc(nome)}</span>
    <span class="cartao-midia-meta">${meta}${porqueLista?.length ? `<span class="rc-porque">${esc(porqueLista.join(", "))}</span>` : ""}</span>
  </a>`;
}

// ------------------------------------------------------------ navegação
const VISTAS = ["perfil", "recomendacoes", "continuacoes", "amigos", "ajustes"];
function rotear() {
  const h = location.hash.slice(1);
  if (h && !VISTAS.includes(h)) return;            // âncoras internas, como #conteudo
  const v = h || "perfil";
  delete document.body.dataset.filtrosAbertos;
  $$("[data-vista-painel]").forEach((s) => { s.hidden = s.dataset.vistaPainel !== v; });
  if (v === "recomendacoes") recomendar();
  if (v === "continuacoes") renderCont();
  if (v === "ajustes") renderAjustes();
  if (v === "amigos") abrirAmigos();
  $$(".topo-site .aba").forEach((a) => {
    if (a.dataset.vista === v) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
}

// ------------------------------------------------------------ carregar perfil
function usarPerfil(p) {
  Object.assign(E, { p, steamid: p.steamid, jogos: p.jogos, ajustes: p.ajustes, R: null, cont: null });
  for (const j of E.jogos) j.feitas = j.conq?.tem ? j.conq.lista.filter((x) => x.f).length : 0;
}

async function carregarPerfil(fresco = false) {
  if (E.carregando) return;
  const entrada = $("#campo-perfil").value.trim(), prog = $("#progresso-perfil"), erro = $("#erro-perfil");
  erro.hidden = true;
  if (!entrada) {
    mostrarErro(erro, "Falta o perfil", "Cole o link do seu perfil da Steam, por exemplo steamcommunity.com/id/seunome.");
    return;
  }
  E.carregando = true;
  const geracao = ++E.geracao;
  ocupar($("#botao-carregar"), true, "Carregando...");
  ocupar($("#botao-atualizar"), true, "Atualizando...");
  try {
    const p = await tarefa("perfil", { entrada, fresco }, prog);
    if (E.geracao !== geracao) return;
    usarPerfil(p);
    cfg.ultimo = entrada; salvarCfg();
    renderPerfil();
    rotear();
    // primeira vez deste perfil: procura os jogos da Família Steam sozinho
    if (!p.varredura) varrerFamilia();
  } catch (e) {
    if (E.geracao === geracao) mostrarErro(erro, "Não deu para carregar o perfil", e.message);
  } finally {
    E.carregando = false;
    ocupar($("#botao-carregar"), false);
    ocupar($("#botao-atualizar"), false);
  }
}

/** Relê o perfil que já está aberto, sem mexer na tela de entrada (depois de mudar os jogos da família). */
async function relerPerfil(el) {
  const geracao = E.geracao, p = await tarefa("perfil", { entrada: E.steamid }, el);
  if (E.geracao !== geracao) return;
  usarPerfil(p); renderPerfil(); rotear();
}

async function varrerFamilia() {
  if (!E.steamid || E.varrendo) return;
  E.varrendo = true;
  const geracao = E.geracao, naTela = () => location.hash === "#ajustes" ? $("#progresso-ajustes") : $("#progresso-perfil");
  const antes = E.jogos.filter((j) => j.familia).length;
  try {
    const { tarefa: id } = await postar("familia/varrer", { steamid: E.steamid });
    for (;;) {
      const r = await fetch("../api/tarefa?id=" + encodeURIComponent(id)).then((x) => x.json());
      if (E.geracao !== geracao) return;
      if (r.estado === "erro" || r.erro) throw new Error(r.erro || "A busca falhou.");
      if (r.estado === "pronta") break;
      $("#progresso-ajustes").hidden = $("#progresso-perfil").hidden = true;
      mostrarProgresso(naTela(), r.mensagem || "Procurando jogos da família", r.progresso);
      await new Promise((ok) => setTimeout(ok, 700));
    }
    await relerPerfil(naTela());
    const n = E.jogos.filter((j) => j.familia).length - antes;
    OpenDesign.toast({ texto: n > 0 ? `${n} ${n === 1 ? "jogo achado" : "jogos achados"} fora da sua conta. Confira em Ajustes.` : "Nenhum jogo novo fora da sua conta." });
  } catch (e) { if (E.geracao === geracao) mostrarErro(location.hash === "#ajustes" ? $("#erro-ajustes") : $("#erro-perfil"), "A busca de jogos da família parou", e.message); }
  finally { E.varrendo = false; $("#progresso-ajustes").hidden = true; $("#progresso-perfil").hidden = true; }
}

function sairDoPerfil() {
  E.geracao++;
  Object.assign(E, vazioE(), { steamid: null, carregando: false });
  $("#conteudo-perfil").hidden = true;
  $("#sem-perfil").hidden = false;
  $("#progresso-perfil").hidden = true; $("#erro-perfil").hidden = true;
  esquecerAmigos();
  location.hash = "#perfil";
  renderRecs();
  OpenDesign.toast({ texto: "Perfil descarregado. Cole outro perfil da Steam para carregar." });
}

// ------------------------------------------------------------ desenhar perfil
function renderPerfil() {
  const r = E.p.resumo;
  $("#perfil-avatar").src = r.avatar;
  $("#perfil-nome").textContent = r.nome;
  if (cfg.nome !== r.nome) { cfg.nome = r.nome; salvarCfg(); }   // a página inicial mostra o nome, não o número
  $("#perfil-link").href = r.link;
  $("#sem-perfil").hidden = true;
  $("#conteudo-perfil").hidden = false;
  renderMetricas();
  renderDimensoes();
  renderGraficos();
  renderInteresse();
  renderQuase();
  renderNunca();
}

function renderMetricas() {
  const js = E.jogos, jogados = js.filter((j) => j.min > 0), nFam = js.filter((j) => j.familia).length;
  const comConq = js.filter((j) => j.conq?.tem), iniciados = comConq.filter((j) => j.feitas > 0), perfeitos = comConq.filter((j) => j.feitas === j.conq.total);
  const media = iniciados.length ? iniciados.reduce((s, j) => s + j.feitas / j.conq.total, 0) / iniciados.length : null;
  const nunca = js.filter((j) => !j.min && !j.familia).length, dedicados = js.filter((j) => j.interesse.valor > 0).length, d = E.p.desejos;
  $("#perfil-metricas").innerHTML = RC.metrica("device-gamepad", "Jogos", NF.format(js.length), `${NF.format(nunca)} nunca jogados${nFam ? `, ${NF.format(nFam)} fora da sua conta` : ""}`)
    + RC.metrica("clock", "Tempo de jogo", horas(js.reduce((s, j) => s + j.min, 0)).replace(" h", "<small>h</small>"), `em ${NF.format(jogados.length)} jogos`)
    + RC.metrica("heart", "Contam no seu perfil", NF.format(dedicados), "jogos com dedicação de verdade")
    + RC.metrica("trophy", "Conquistas", NF.format(comConq.reduce((s, j) => s + j.feitas, 0)), `${NF.format(perfeitos.length)} jogos com 100%`)
    + RC.metrica("percentage", "Conclusão média", media == null ? "n/d" : pct(media), "nos jogos com alguma conquista")
    + (d.total || d.aviso ? RC.metrica("bookmark", "Lista de desejos", d.total ? NF.format(d.total) : "n/d", d.total ? "jogos" : esc(d.aviso)) : "");
}

/* O perfil por dimensão: as características que mais se destacam nos jogos a que a pessoa se dedicou. */
const AJUDA_DIM = {
  gameplay: "O que você faz no jogo.", estrutura: "Como o jogo é montado: aberto, linear, por partidas.", progressao: "Como você e o personagem evoluem.",
  experiencia: "Clima, história e ritmo.", social: "Sozinho, junto ou contra outras pessoas.", tema: "Mundo e assunto.", visual: "Ponto de vista e estilo da imagem.",
};
function renderDimensoes() {
  const agora = E.qual === "atual", D = agora ? E.p.atual : E.p.dimensoes, jogando = [...E.jogos].filter((j) => j.interesse.atual >= 0.1).sort((a, b) => b.interesse.atual - a.interesse.atual);
  $$('input[name="qual"]').forEach((r) => { r.checked = r.value === E.qual; });
  $("#perfil-qual-ajuda").innerHTML = agora ? (jogando.length ? `Pelo que você jogou nos últimos meses: ${esc(listPt(jogando.slice(0, 5).map((j) => j.nome)))}.` : "Nenhum jogo recente. A Steam só mostra a data da última partida para o dono da chave.") : "Pelos jogos a que você mais se dedicou em algum momento.";
  if (!D.length) { $("#perfil-dimensoes").innerHTML = vazio("device-gamepad-2", "Nada para mostrar aqui", "Falta jogo com dedicação suficiente para montar esta visão."); return; }
  const paineis = D.filter((d) => d.itens.length).map((d) => RC.painel({
    titulo: d.nome, icone: d.icone, ajuda: AJUDA_DIM[d.id] || "",
    corpo: RC.barras(d.itens.map((x) => ({ rotulo: nomeTag(x.nome), valor: x.gosto, texto: `<b>${pct(x.parte)}</b>`, dica: `${nomeTag(x.nome)}: em ${x.n} jogos, ${pct(x.parte)} da sua dedicação. ${x.jogos.join(", ")}` })), { max: 100, cor: RC.DESTAQUE }),
  }));
  let html = "";
  for (let i = 0; i < paineis.length; i += 2) html += RC.linha(...paineis.slice(i, i + 2));
  $("#perfil-dimensoes").innerHTML = html + `<p class="pequeno texto-2">A barra mostra o quanto a característica se destaca em você, contando que algumas aparecem em quase todo jogo. A porcentagem é a parte da sua dedicação que passa por ela.</p>`;
}

function renderGraficos() {
  const js = E.jogos.filter(ehJogo), pn = RC.painel;
  const maisHoras = js.filter((j) => j.min > 0).sort((a, b) => b.min - a.min).slice(0, 10)
    .map((j) => ({ rotulo: j.nome, valor: j.min / 60, texto: `<b>${horas(j.min)}</b>`, link: loja(j.id), dica: `${j.nome}: ${horas(j.min)}, mais que ${pct(j.interesse.tempo)} dos jogadores` }));
  const FAIXAS = [[0, 0.1, "Nada"], [0.1, 0.25, "Pouca"], [0.25, 0.5, "Alguma"], [0.5, 0.75, "Boa"], [0.75, 1.01, "Muita"]];
  const abertos = js.filter((j) => j.min || j.familia), faixas = FAIXAS.map(([a, b, r]) => { const n = abertos.filter((j) => j.interesse.valor >= a && j.interesse.valor < b).length; return { rotulo: r, valor: n, dica: `${r}: ${n} jogos` }; });
  const comConq = js.filter((j) => j.conq?.tem && j.conq.total), conc = [
    { rotulo: "100%", valor: comConq.filter((j) => j.feitas === j.conq.total).length },
    { rotulo: "50 a 99%", valor: comConq.filter((j) => j.feitas < j.conq.total && j.feitas / j.conq.total >= 0.5).length },
    { rotulo: "1 a 49%", valor: comConq.filter((j) => j.feitas > 0 && j.feitas / j.conq.total < 0.5).length },
    { rotulo: "Nenhuma", valor: comConq.filter((j) => !j.feitas).length },
  ];
  const anos = new Map(), anosL = [];
  for (const j of js) if (j.ultimo) { const y = new Date(j.ultimo * 1000).getFullYear(); anos.set(y, (anos.get(y) || 0) + 1); }
  const ys = [...anos.keys()].sort((a, b) => a - b);
  if (ys.length) for (let y = ys[0]; y <= ys[ys.length - 1]; y++) anosL.push({ rotulo: String(y).slice(2), valor: anos.get(y) || 0, dica: `${y}: ${anos.get(y) || 0} jogos abertos pela última vez` });
  const pMais = pn({ titulo: "Jogos com mais horas", icone: "device-gamepad-2", corpo: RC.barras(maisHoras, { vazio: "Nenhum tempo de jogo registrado." }),
    anexos: [{ titulo: "Conquistas por jogo", icone: "percentage", ajuda: `Quanto das conquistas você fez, nos ${NF.format(comConq.length)} jogos que têm conquistas.`, corpo: RC.proporcao(conc, { manterOrdem: true, vazio: "Nenhum jogo com conquistas." }) }] });
  const pFaixas = pn({ titulo: "Dedicação", icone: "heart", ajuda: "Quantos dos jogos que você abriu ficam em cada nível de interesse.", corpo: RC.colunas(faixas, { titulo: "Jogos por nível de dedicação", altura: 9 }) });
  const pAnos = pn({ titulo: "Última vez que jogou", icone: "calendar", ajuda: "Jogos pelo ano em que foram abertos pela última vez (os dois últimos dígitos).", corpo: RC.colunas(anosL, { titulo: "Jogos pelo ano em que foram jogados pela última vez", altura: 8, vazio: "A Steam só informa as datas para o dono da chave." }) });
  $("#perfil-graficos").innerHTML = RC.linha(pMais, [pFaixas, pAnos]);
}

/* Tabela com o interesse em cada jogo: tempo, percentil, conquistas e o resultado. */
function renderInteresse() {
  const L = E.jogos.filter((j) => (j.min || j.familia) && ehJogo(j)).sort((a, b) => b.interesse.valor - a.interesse.valor), n = E.verTodos ? L.length : 30;
  $("#painel-jogados").innerHTML = !L.length ? vazio("device-gamepad-2", "Nenhum jogo jogado", "A biblioteca não tem tempo de jogo registrado.")
    : tabela([["Jogo"], ["Tempo", 1], ["Mais que", 1], ["Conquistas"], ["Interesse", 1], ["Agora", 1]], L.slice(0, n).map((j) => `<tr>
      <td>${celulaJogo(j)}${j.idle ? ' <span class="etiqueta" title="O tempo de jogos idle vale 30%">idle</span>' : ""}${j.familia ? ' <span class="etiqueta">fora da conta</span>' : ""}</td>
      <td class="numero">${tempoJogo(j)}</td><td class="numero">${j.min ? `${pct(j.interesse.tempo)}` : "–"}</td><td>${celulaConq(j)}</td>
      <td class="numero"><b>${j.interesse.valor > 0 ? NF.format(Math.round(j.interesse.valor * 100)) : "neutro"}</b></td><td class="numero">${j.interesse.atual >= 0.1 ? NF.format(Math.round(j.interesse.atual * 100)) : "–"}</td></tr>`))
    + `<div class="linha">${L.length > 30 ? `<button type="button" class="botao" id="ver-todos">${ico(E.verTodos ? "chevron-up" : "chevron-down")} ${E.verTodos ? "Mostrar só os 30 primeiros" : `Mostrar os ${NF.format(L.length)} jogos`}</button>` : ""}<span class="pequeno texto-2">"Mais que" é a parte dos jogadores que jogaram menos que você.</span></div>`;
  $("#ver-todos")?.addEventListener("click", () => { E.verTodos = !E.verTodos; renderInteresse(); });
}

function renderQuase() {
  const lista = E.jogos
    .filter((j) => j.conq?.tem && j.feitas / j.conq.total >= 0.5 && j.feitas < j.conq.total)
    .sort((a, b) => b.feitas / b.conq.total - a.feitas / a.conq.total);
  $("#contagem-quase").textContent = lista.length || "";
  $("#painel-quase").innerHTML = lista.length
    ? tabela([["Jogo"], ["Conquistas"], ["Faltam", 1], ["Mais fácil que falta", 1]], lista.map((j) => {
        const faltam = j.conq.lista.filter((x) => !x.f);
        const ps = faltam.map((x) => x.p).filter((p) => p != null);
        const facil = ps.length ? `${NF1.format(Math.max(...ps))}% dos jogadores` : "n/d";
        return `<tr><td>${celulaJogo(j)}</td><td>${celulaConq(j)}</td><td class="numero">${NF.format(faltam.length)}</td><td class="numero">${facil}</td></tr>`;
      }))
    : vazio("trophy", "Nada pela metade", "Nenhum jogo está entre 50% e 99% das conquistas.");
}

function renderNunca() {
  const L = E.jogos.filter((j) => !j.min && !j.familia && ehJogo(j)).sort((a, b) => (b.combina || 0) - (a.combina || 0));
  $("#contagem-nunca").textContent = L.length || "";
  $("#painel-nunca").innerHTML = !L.length ? vazio("circle-check", "Você já abriu todos", "Todo jogo da biblioteca tem algum tempo de jogo.")
    : `<p class="pequeno texto-2">Jogos que você tem e nunca abriu, do que mais combina com o seu perfil para o que menos combina. Eles não contam no perfil.</p><div class="grade-auto grade-midia rc-capas">${L.map((j) => cartaoJogo(j.id, j.nome, "", "", Object.keys(j.tags || {}).length ? `Combina ${NF.format(j.combina || 0)}%` : "Sem ficha na loja")).join("")}</div>`;
}

// ------------------------------------------------------------ recomendações
/** Pede a lista ao servidor. suave: troca a lista sem esvaziar a tela (depois de um ajuste ou de mudar o modo). */
async function recomendar(suave = false) {
  if (!E.p || (E.R && !suave)) { renderRecs(); return; }
  const meu = ++E.pedido, erro = $("#erro-recs");
  erro.hidden = true;
  if (!suave) renderRecs();
  try {
    const R = await tarefa("recomendar", { steamid: E.steamid, opcoes: { modo: cfg.modo, popularidade: cfg.pop } }, suave ? null : $("#progresso-recs"));
    if (E.pedido !== meu) return;
    E.R = R; E.ajustes = R.ajustes;
    E.mapa = new Map([...R.desejos, ...R.agora, ...R.lista].map((c) => [c.id, c]));
  } catch (e) { if (E.pedido === meu) mostrarErro(erro, "Não deu para gerar as recomendações", e.message); }
  if (E.pedido === meu) renderRecs();
}
function refazer() { if (location.hash === "#recomendacoes") recomendar(true); else E.R = null; }

/* Por que recomendei: cada motivo que o motor devolveu vira uma frase. */
const ACAO = { mais: ["thumb-up", "mais"], menos: ["thumb-down", "menos"], nenhuma: ["ban", "nenhuma"] };
const EMPRESA = new Set(["desenvolvedor", "distribuidora", "franquia"]);
const nomeMotivo = (grupo, nome) => grupo === "jogo" || EMPRESA.has(grupo) ? nome : nomeTag(nome);
function motivo(x) {
  const alvo = String(x.alvo || "").split(":")[0];
  const txt = {
    ajuste: () => `Você pediu <b>${ACAO[x.acao][1]}</b> ${alvo === "jogo" ? "jogos como" : "de"} <b>${esc(nomeMotivo(alvo, x.nome))}</b>`,
    vizinhos: () => `Quem jogou bastante ${listPt(x.jogos.map((n) => `<b>${esc(n)}</b>`))} costuma jogar este`,
    caracteristica: () => `${esc(x.rot)}: <b>${esc(listPt(x.nomes.map((n) => nomeMotivo(x.grupo, n))))}</b>${EMPRESA.has(x.grupo) ? ` <em>${x.jogados} jogos seus</em>` : ""}`,
    qualidade: () => "Bem avaliado na Steam",
    desejo: () => "Está na sua lista de desejos",
  }[x.tipo]();
  return `<li data-sinal="${x.v > 0 ? "mais" : "menos"}">${ico(x.icone)}<span>${txt}</span></li>`;
}

function cartaoRec(c, i) {
  const n = c.pos + c.neg, ano = c.d ? new Date(c.d * 1000).getFullYear() : "";
  const etq = (ic, txt, dica = "") => `<span class="etiqueta" data-cor="secundaria"${dica ? ` title="${dica}"` : ""}>${ico(ic)} ${txt}</span>`;
  const ajustado = E.ajustes.some((a) => a.alvo === "jogo:" + c.id || a.filme?.id === c.id);
  return RC.obra({
    largo: true, id: c.id, link: loja(c.id), titulo: c.n, capa: imgFaixa(c), pos: i + 1,
    fatos: [ano, `${esc(c.preco)}${c.desconto ? ` <b class="rj-desconto">−${c.desconto}%</b>` : ""}`, c.pt ? "Em português" : "Sem português"],
    combina: c.compat,
    notas: n ? [{ icone: "thumb-up", valor: pct(c.pos / n), fonte: `de ${NFC.format(n)} avaliações`, dica: `${pct(c.pos / n)} das ${NF.format(n)} avaliações na Steam são positivas` }] : [],
    etiquetas: [c.descoberta && etq("compass", "Descoberta", "Pouco conhecido ou fora do seu costume, mas com motivo para combinar com você"), c.desejo && etq("bookmark", "Na sua lista de desejos")].filter(Boolean).join(""),
    motivos: c.exp.map(motivo),
    sobre: c.desc && { titulo: "Sobre o jogo", corpo: `<p>${esc(c.desc)}</p>${c.dev?.length ? `<p class="pequeno">De ${esc(listPt(c.dev))}.</p>` : ""}` },
    acoes: `<a class="botao" href="${loja(c.id)}" target="_blank" rel="noopener">${ico("external-link")} Loja</a>
      <button type="button" class="botao botao-terciario" data-ajustar="${c.id}" aria-haspopup="dialog" aria-pressed="${ajustado}">${ico("adjustments-horizontal")} Ajustar</button>`,
  });
}

function passaNosFiltros(c) {
  const n = c.pos + c.neg, valor = c.preco === "Gratuito" ? 0 : parseFloat(c.preco.replace(/[^\d,]/g, "").replace(",", "."));
  return n >= cfg.minimo && c.pos / n >= cfg.positivas && (!cfg.pt || c.pt) && (!cfg.com || c.com.includes(cfg.com)) && (!cfg.anos || c.d * 1000 > Date.now() - cfg.anos * 365.25 * 864e5)
    && (!cfg.preco || (cfg.preco === "gratis" ? valor === 0 : cfg.preco === "oferta" ? c.desconto > 0 : valor <= +cfg.preco));
}

/* filtros fora do padrão, para as fichas acima da lista */
function ativos() {
  const out = [], sel = (k, id, padrao) => {
    if (cfg[k] === padrao) return;
    const el = $("#filtro-" + id), txt = el.selectedOptions[0]?.textContent || "";
    const rotulo = { positivas: cfg[k] ? `${txt} positivas` : "Qualquer avaliação", minimo: cfg[k] ? `Avaliações: ${txt}` : "Qualquer número de avaliações" }[k] || txt;
    out.push({ rotulo, tirar: (refaz) => { cfg[k] = padrao; el.value = String(padrao); salvarCfg(); if (refaz) renderRecs(); } });
  };
  sel("positivas", "positivas", 0.8); sel("minimo", "minimo", 200); sel("anos", "anos", 0); sel("preco", "preco", ""); sel("com", "com", "");
  if (cfg.pt) out.push({ rotulo: "Em português", tirar: (refaz) => { cfg.pt = false; $("#filtro-pt").checked = false; salvarCfg(); if (refaz) renderRecs(); } });
  return out;
}

/* Só a aba aberta vai para a página; as outras esperam o clique (ligarAbas). */
function porNaAba(id, html) { const p = $(id); p.innerHTML = p.hidden ? "" : html; p.pendente = p.hidden ? html : null; }
function renderRecs() {
  $("#recs-sem-perfil").hidden = !!E.p;
  $("#recs-com-perfil").hidden = !E.p;
  if (!E.p) return;
  const R = E.R, grade = (L) => `<div class="rj-grade">${L.map(cartaoRec).join("")}</div>`;
  if (!R) {
    for (const k of ["recs", "agora", "desejos"]) { $("#contagem-" + k).textContent = ""; porNaAba("#painel-" + k, ""); }
    return;
  }
  const filtrou = vazio("filter-off", "Nenhum jogo passou nos filtros", "Afrouxe com quem jogar, as avaliações, o lançamento, o preço ou o idioma.");
  const passam = R.lista.filter(passaNosFiltros), recs = passam.slice(0, cfg.qtd * E.paginas), agora = R.agora.filter(passaNosFiltros);
  RC.filtrosAtivos($("#recs-com-perfil .rc-barra-acoes"), ativos(), passam.length);
  $("#contagem-recs").textContent = passam.length || "";
  $("#contagem-agora").textContent = agora.length || "";
  $("#contagem-desejos").textContent = R.desejos.length || "";
  porNaAba("#painel-recs", (R.resumo.bibliotecas ? "" : RC.aviso("info", "As recomendações melhoram bastante com as bibliotecas de outros jogadores", 'Gere as relações entre jogos em <a href="#ajustes">Ajustes</a>. Leva uns 10 minutos, uma vez só.'))
    + `<p class="pequeno texto-2">${NF.format(R.resumo.candidatos)} jogos comparados com os ${NF.format(R.resumo.jogados)} a que você se dedicou.</p>` + (recs.length ? grade(recs) : filtrou)
    + (passam.length > recs.length ? `<div class="linha rj-mais"><button type="button" class="botao" data-mais-jogos>${ico("chevron-down")} Mostrar mais</button></div>` : ""));
  porNaAba("#painel-agora", R.jogandoAgora.length ? `<p class="pequeno texto-2">Pelo que você jogou nos últimos meses: ${esc(listPt(R.jogandoAgora))}. O que é mais recente pesa mais.</p>${agora.length ? grade(agora) : filtrou}`
    : vazio("clock", "Nenhum jogo recente", "Esta lista usa as últimas 2 semanas e a data da última partida. A Steam só mostra essa data para o dono da chave."));
  porNaAba("#painel-desejos", R.desejos.length ? `<p class="pequeno texto-2">Sua lista de desejos, do que mais combina com você para o que menos combina. Os filtros não se aplicam aqui.</p>${grade(R.desejos)}`
    : vazio("bookmark", "Lista de desejos vazia ou privada", "Para usar, deixe a lista de desejos pública nas configurações de privacidade da Steam."));
}

/* ---------- botão Ajustar: 1. o que eu quero; 2. o motivo, com os dados do jogo ---------- */
const PEDIDO = {
  mais: ["Mais recomendações", "Aumenta o peso do que você escolher. A lista continua variada."],
  menos: ["Menos recomendações", "Diminui o peso, sem bloquear."],
  nenhuma: ["Nenhuma recomendação", "Bloqueia de vez o que você escolher."],
};
const AJ = { jogo: null, acao: null, escolhidos: new Map(), confirmar: false };
const nomeGrupo = (g) => CONFIG.dimensoes[g]?.nome || { jogo: "Jogo", desenvolvedor: "Desenvolvedor", distribuidora: "Distribuidora", franquia: "Franquia" }[g] || g;
const ehAmplo = (alvo) => !!CONFIG.dimensoes[alvo.split(":")[0]];
function abrirAjuste(id) {
  AJ.jogo = E.mapa.get(id); if (!AJ.jogo) return;
  AJ.acao = null; AJ.escolhidos = new Map(); AJ.confirmar = false;
  renderAjuste(); OpenDesign.abrirDialogo("dlg-ajuste");
}
function renderAjuste() {
  const c = AJ.jogo, box = $("#dlg-ajuste-corpo"), ok = $("#dlg-ajuste-ok"), amplos = [...AJ.escolhidos.values()].filter((m) => ehAmplo(m.alvo));
  $("#dlg-ajuste-titulo").textContent = AJ.acao ? PEDIDO[AJ.acao][0] : "Ajustar recomendações";
  $("#dlg-ajuste-voltar").hidden = !AJ.acao; ok.hidden = !AJ.acao;
  if (!AJ.acao) {
    box.innerHTML = `<p>O que você quer a partir de <b>${esc(c.n)}</b>?</p><div class="lista-config">${Object.entries(PEDIDO).map(([k, [t, d]]) =>
      `<button type="button" class="linha-config" data-acao="${k}">${ico(ACAO[k][0])}<span class="linha-texto"><span class="linha-titulo">${t}</span><span class="linha-descricao">${d}</span></span>${ico("chevron-right")}</button>`).join("")}
      <button type="button" class="linha-config" data-ja-vi>${ico("check")}<span class="linha-texto"><span class="linha-titulo">Já joguei em outro lugar</span><span class="linha-descricao">Só tira ele da lista. O resto não muda.</span></span></button></div>`;
    return;
  }
  if (AJ.confirmar) {
    box.innerHTML = `<p>Isso tira da lista <b>todos</b> os jogos com ${listPt(amplos.map((m) => `<b>${esc(nomeTag(m.nome))}</b>`))}. Dá para desfazer em Ajustes.</p>`;
    ok.textContent = "Bloquear tudo isso"; ok.disabled = false; return;
  }
  const atual = new Map(E.ajustes.map((a) => [a.alvo, a.acao]));
  const grupos = [["Este jogo", [["jogo:" + c.id, c.n]]], ...Object.entries(c.grupos).map(([g, l]) => [nomeGrupo(g), l])];
  box.innerHTML = `<p>Por causa de quê? Dá para marcar mais de um.</p><div class="rc-ajuste-motivos">${grupos.map(([rot, L]) => `<fieldset><legend>${esc(rot)}</legend><div class="rc-fichas">${L.map(([alvo, nome]) => {
    const on = AJ.escolhidos.has(alvo), ja = atual.get(alvo);
    return `<button type="button" class="rc-ficha" data-alvo="${esc(alvo)}" data-nome="${esc(nome)}" aria-pressed="${on}">${on ? ico("check") : ""}${esc(nomeMotivo(alvo.split(":")[0], nome))}${ja ? ` <small>(já em ${ACAO[ja][1]})</small>` : ""}</button>`; }).join("")}</div></fieldset>`).join("")}</div>`;
  ok.textContent = "Aplicar"; ok.disabled = !AJ.escolhidos.size;
}
const apagarAjuste = (alvo) => api(`ajustes?steamid=${E.steamid}${alvo ? "&alvo=" + encodeURIComponent(alvo) : ""}`, { method: "DELETE" });
function depoisDeAjustar() { E.cont = null; refazer(); if (location.hash === "#ajustes") renderAjustes(); }
async function aplicarAjuste() {
  const motivos = [...AJ.escolhidos.values()];
  if (AJ.acao === "nenhuma" && motivos.some((m) => ehAmplo(m.alvo)) && !AJ.confirmar) { AJ.confirmar = true; renderAjuste(); return; }
  OpenDesign.fecharDialogo("dlg-ajuste");
  const antes = new Map(E.ajustes.map((a) => [a.alvo, a])), falhou = (e) => mostrarErro($("#erro-recs"), "Não deu para guardar o ajuste", e.message);
  try {
    E.ajustes = await postar("ajustes", { steamid: E.steamid, acao: AJ.acao, motivos, jogo: { id: AJ.jogo.id, t: AJ.jogo.n } });
    depoisDeAjustar();
    OpenDesign.toast({ texto: motivos.length === 1 && AJ.acao === "nenhuma" && /^jogo:/.test(motivos[0].alvo) ? `${AJ.jogo.n} saiu da lista.` : "Ajuste guardado. A lista já conta com ele.", acao: { rotulo: "Desfazer", ao: async () => {
      try {
        for (const m of motivos) { const a = antes.get(m.alvo); E.ajustes = a ? await postar("ajustes", { steamid: E.steamid, acao: a.acao, motivos: [{ alvo: a.alvo, nome: a.nome }], jogo: a.filme }) : await apagarAjuste(m.alvo); }
        depoisDeAjustar();
      } catch (e) { falhou(e); }
    } } });
  } catch (e) { falhou(e); }
}

// ------------------------------------------------------------ página de ajustes
function renderAjustes() {
  const L = [...E.ajustes].reverse();
  $("#aj-lista").innerHTML = !E.p ? `<p class="linha-config texto-2">Carregue um perfil para usar os ajustes.</p>`
    : !L.length ? `<p class="linha-config texto-2">Nenhum ajuste ainda. Use o botão Ajustar em qualquer jogo recomendado.</p>`
    : L.map((a) => { const g = a.alvo.split(":")[0]; return `<div class="linha-config">${ico(ACAO[a.acao][0])}<span class="linha-texto"><span class="linha-titulo">${PEDIDO[a.acao][0]}: ${esc(nomeMotivo(g, a.nome))}</span><span class="linha-descricao">${esc(nomeGrupo(g))}${a.filme && g !== "jogo" ? `, a partir de ${esc(a.filme.t)}` : ""}</span></span><button type="button" class="botao" data-desfazer="${esc(a.alvo)}">Desfazer</button></div>`; }).join("");
  $("#aj-resetar").hidden = !L.length;
  const v = E.p?.varredura, F = E.jogos.filter((j) => j.familia).sort((a, b) => a.nome.localeCompare(b.nome));
  $("#aj-varredura").textContent = !E.p ? "Carregue um perfil primeiro" : v ? `Última busca em ${new Date(v.quando).toLocaleDateString("pt-BR")}: ${NF.format(v.achados)} jogos com conquistas suas, em ${NF.format(v.testados)} testados` : "Ainda não foi feita para este perfil. Leva cerca de 1 minuto.";
  $("#aj-varrer").disabled = $("#botao-familia").disabled = !E.p;
  $("#aj-familia").innerHTML = F.map((j) => `<div class="linha-config"><span class="linha-texto"><span class="linha-titulo">${esc(j.nome)}</span><span class="linha-descricao">${j.familia === "manual" ? "Incluído à mão" : j.familia === "recente" ? "Jogado nas últimas 2 semanas" : "Achado pelas conquistas"}${j.feitas ? `, ${NF.format(j.feitas)} de ${NF.format(j.conq.total)} conquistas` : ""}</span></span><button type="button" class="botao" data-nao-joguei="${j.id}">Não joguei</button></div>`).join("");
  const b = CONFIG.bibliotecas;
  $("#aj-bib-estado").textContent = b.existe ? `${NF.format(b.jogos)} jogos, gerado em ${new Date(b.criado).toLocaleDateString("pt-BR")}. Gerar de novo baixa 680 MB e leva uns 10 minutos.` : "Ainda não foi gerado neste servidor. Baixa 680 MB de dados públicos, treina em uns 10 minutos e não guarda os dados brutos.";
}

// ------------------------------------------------------------ continuações (Wikidata)
/* A série a que você mais se dedicou primeiro. Dentro dela, o que vem depois do seu jogo e só então os anteriores.
   Uma série longa mostra 4 de cada vez; o resto dela fica depois das outras. */
function porInteresse(lista) {
  const series = new Map();
  for (const c of lista) (series.get(c.chave) || series.set(c.chave, []).get(c.chave)).push(c);
  const volta = new Map();
  for (const l of series.values()) {
    l.sort((a, b) => !!b.depoisDe - !!a.depoisDe || (a.depoisDe ? a.data.localeCompare(b.data) : b.data.localeCompare(a.data)));
    l.forEach((c, i) => volta.set(c, Math.floor(i / 4)));
  }
  const ordem = [...series.values()].flat();
  return ordem.sort((a, b) => volta.get(a) - volta.get(b) || b.gosto - a.gosto);
}
async function renderCont() {
  const painel = $("#painel-cont"), prog = $("#progresso-cont"), erro = $("#erro-cont");
  if (!E.steamid) { painel.innerHTML = vazio("device-gamepad-2", "Nenhum perfil carregado", "Carregue um perfil da Steam na aba Perfil."); return; }
  if (!E.cont || E.cont.steamid !== E.steamid) {
    if (E.contCarregando) return;
    E.contCarregando = true; erro.hidden = true; painel.innerHTML = "";
    mostrarProgresso(prog, "Procurando as séries dos seus jogos no Wikidata");
    try {
      E.cont = { steamid: E.steamid, ...(await tarefa("continuacoes", { steamid: E.steamid }, prog)) };
    } catch (e) { mostrarErro(erro, "Não deu para buscar as continuações", e.message); return; }
    finally { E.contCarregando = false; prog.hidden = true; }
  }
  const C = E.cont;
  const cartao = (c) => {
    const n = c.pos + c.neg;
    return RC.continuacao({ link: loja(c.id), titulo: c.nome, img: imgCapa(c.id, c.img), nota: n && `${ico("thumb-up")} ${pct(c.pos / n)}`, linhas: [
      c.lancado ? (c.data || "").slice(0, 4) : c.data ? new Date(c.data + "T12:00:00").toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric" }) : "Sem data",
      c.depoisDe ? `Depois de ${c.depoisDe}` : c.antesDe ? `Antes de ${c.antesDe}` : c.serie, n && `${NFC.format(n)} avaliações`] });
  };
  const bloco = (titulo, L, txt) => `<section class="rc-secao"><div class="rc-secao-cabeca"><h2>${titulo} <span class="aba-contagem">${L.length}</span></h2></div>${L.length
    ? `<div class="grade-auto grade-midia rc-capas">${L.map(cartao).join("")}</div>`
    : `<p class="texto-2">${txt}</p>`}</section>`;
  const porData = E.contOrdem === "data";
  const lancados = porData ? C.lancados : porInteresse(C.lancados);
  const opcao = (v, t) => `<label><input type="radio" name="cont-ordem" value="${v}" ${porData === (v === "data") ? "checked" : ""}><span>${t}</span></label>`;
  painel.innerHTML = `<div class="linha rc-ordem"><div class="segmentado" role="radiogroup" aria-label="Ordem das continuações">${opcao("gosto", "Que mais interessam")}${opcao("data", "Mais recentes")}</div><p class="pequeno texto-2">${NF.format(C.series)} ${C.series === 1 ? "série" : "séries"} entre os seus jogos. Só entram jogos que estão na Steam.</p></div>`
    + bloco("Já lançados", lancados, "Nada pendente nas séries dos seus jogos.")
    + bloco("Anunciados", C.anunciados, "Nenhum jogo anunciado nessas séries.");
}

// ------------------------------------------------------------ abas internas do perfil e das recomendações
function ligarAbas(lista) {
  const abas = $$('[role="tab"]', lista);
  for (const a of abas) a.addEventListener("click", () => {
    for (const b of abas) {
      const sel = b === a;
      b.setAttribute("aria-selected", sel ? "true" : "false");
      b.tabIndex = sel ? 0 : -1;
      const p = document.getElementById(b.getAttribute("aria-controls"));
      p.hidden = !sel;
      if (sel && p.pendente) { p.innerHTML = p.pendente; p.pendente = null; }
    }
  });
}

// ------------------------------------------------------------ jogar com amigos
/* A lista de amigos e a escolha; depois os jogos do grupo. O servidor manda tudo na ordem; aqui só se filtra. */
const AM_PADRAO = () => ({ compras: "", modo: "", preco: "", desconhecido: false, gratis: false, remoto: false });
const AM_CHAVE = "rc-jogos-grupo", AM_CAMPOS = { compras: "am-compras", modo: "am-modo", preco: "am-preco", desconhecido: "am-desconhecido", gratis: "am-gratis", remoto: "am-remoto" };
const vazioAM = () => ({ de: null, amigos: null, escolhidos: new Set(), busca: "", aberta: true, R: null, vistos: {}, ocupado: false });
let AM = vazioAM();
const FA = RC.filtrosSalvos.ler(AM_CHAVE, AM_PADRAO());
const PAGINA_GRUPO = 24;
function esquecerAmigos() { AM = vazioAM(); renderAmigos(); }

async function abrirAmigos(fresco = false) {
  renderAmigos();
  if (!E.p || AM.ocupado || (AM.amigos && AM.de === E.steamid && !fresco)) return;
  if (AM.de !== E.steamid) AM = { ...vazioAM(), de: E.steamid, escolhidos: new Set(cfg.amigos?.[E.steamid] || []) };
  const meu = AM;
  meu.ocupado = true; $("#am-erro").hidden = true;
  try {
    const r = await tarefa("amigos", { steamid: E.steamid, fresco }, $("#am-progresso"));
    if (AM !== meu) return;
    meu.amigos = r.amigos;
    const podem = new Set(r.amigos.filter((a) => a.pode).map((a) => a.id));
    for (const i of meu.escolhidos) if (!podem.has(i)) meu.escolhidos.delete(i);
  } catch (e) { if (AM === meu) mostrarErro($("#am-erro"), "Não deu para ler os seus amigos", e.message); }
  finally { meu.ocupado = false; if (AM === meu) renderAmigos(); }
}

async function buscarGrupo() {
  if (AM.ocupado || !AM.escolhidos.size) return;
  const meu = AM;
  meu.ocupado = true; meu.aberta = false; meu.R = null; meu.vistos = {}; $("#am-erro").hidden = true;
  cfg.amigos = { ...cfg.amigos, [E.steamid]: [...meu.escolhidos] }; salvarCfg();
  renderAmigos();
  try {
    const R = await tarefa("grupo", { steamid: E.steamid, amigos: [...meu.escolhidos] }, $("#am-progresso"));
    if (AM === meu) meu.R = R;
  } catch (e) { if (AM === meu) { meu.aberta = true; mostrarErro($("#am-erro"), "Não deu para montar os jogos do grupo", e.message); } }
  finally { meu.ocupado = false; if (AM === meu) renderAmigos(); }
}

const fotoDe = (p) => p.foto ? `<img class="rj-foto" alt="" loading="lazy" src="${esc(p.foto)}">` : `<span class="rj-foto"></span>`;
const semAcento = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function renderEscolha() {
  const el = $("#am-escolha");
  el.hidden = !AM.amigos;
  if (!AM.amigos) return;
  const escolhidos = AM.amigos.filter((a) => AM.escolhidos.has(a.id)), n = escolhidos.length + 1;
  if (!AM.aberta) {
    el.innerHTML = `<div class="rj-grupo"><h2 id="am-titulo">Grupo de ${n}</h2><div class="rj-membros">${[{ nome: "Você", foto: E.p.resumo.avatar }, ...escolhidos].map((p) => `<span class="rj-membro">${fotoDe(p)} ${esc(p.nome)}</span>`).join("")}</div>
      <button type="button" class="botao" data-am="mudar"${AM.ocupado ? " disabled" : ""}>${ico("pencil")} Mudar grupo</button></div>`;
    return;
  }
  const podem = AM.amigos.filter((a) => a.pode).length;
  el.innerHTML = `<div class="rj-escolha-topo"><div><h2 id="am-titulo">Seus amigos</h2><p class="pequeno texto-2">${AM.amigos.length ? `Dá para escolher ${NF.format(podem)} de ${NF.format(AM.amigos.length)}.${podem < AM.amigos.length ? " Os outros não mostram os jogos." : ""}` : "A sua lista de amigos da Steam está vazia."}</p></div>
      <button type="button" class="botao botao-terciario botao-compacto" data-am="atualizar"${AM.ocupado ? " disabled" : ""}>${ico("refresh")} Atualizar</button></div>
    ${AM.amigos.length > 12 ? `<div class="campo"><label class="rotulo" for="am-busca">Procurar amigo</label><input class="entrada" id="am-busca" type="search" autocomplete="off" value="${esc(AM.busca)}"></div>` : ""}
    <div class="rj-amigos" role="group" aria-labelledby="am-titulo">${AM.amigos.map((a) => `<label class="rj-amigo" data-nome="${esc(semAcento(a.nome))}"${a.pode ? "" : " data-fora"}>
      <input type="checkbox" value="${a.id}"${AM.escolhidos.has(a.id) ? " checked" : ""}${a.pode ? "" : " disabled"}>${fotoDe(a)}
      <span class="rj-amigo-texto"><b>${esc(a.nome)}</b><small>${a.pode ? `${NF.format(a.jogos)} ${a.jogos === 1 ? "jogo" : "jogos"}` : `${ico(a.motivo === "Jogos ocultos" ? "eye-off" : a.motivo === "Perfil privado" ? "lock" : "info-circle")} ${esc(a.motivo)}`}</small></span>${ico("check")}</label>`).join("")}</div>
    <div class="rj-escolha-fim"><button type="button" class="botao botao-primario" data-am="buscar"></button><button type="button" class="botao botao-terciario" data-am="nenhum">Desmarcar todos</button></div>`;
  contarEscolhidos(); filtrarAmigos();
}
function contarEscolhidos() {
  const n = AM.escolhidos.size, b = $('[data-am="buscar"]'), limpar = $('[data-am="nenhum"]');
  if (!b) return;
  b.disabled = !n || AM.ocupado; limpar.hidden = !n;
  b.innerHTML = n ? `${ico("device-gamepad-2")} Ver jogos para ${n + 1} pessoas` : `${ico("users")} Escolha pelo menos um amigo`;
}
function filtrarAmigos() { const q = semAcento(AM.busca.trim()); $$(".rj-amigo").forEach((l) => { l.hidden = !!q && !l.dataset.nome.includes(q); }); }

const textoCompras = (n) => n === 0 ? "Todos já têm" : n === 1 ? "Falta 1 pessoa comprar" : `Faltam ${n} pessoas`;
/** O limite em palavras: [texto, dica com a fonte]. */
function limiteEmTexto(l) {
  const dica = l ? `Fonte: ${l.fonte}${l.trecho ? `, “${l.trecho}”` : ""}` : "";
  if (l?.mmo) return ["Muitos jogadores (MMO)", dica];
  if (l?.max) return [`Até ${NF.format(l.max)} jogadores`, dica];
  return [l?.min ? `${NF.format(l.min)} jogadores ou mais` : "", dica];
}

function cartaoGrupo(c, i) {
  const quem = new Map(AM.R.membros.map((m) => [m.id, m])), n = c.pos + c.neg, ano = c.d ? new Date(c.d * 1000).getFullYear() : "";
  const pessoa = (id) => `<b>${quem.get(id).eu ? "Você" : esc(quem.get(id).nome)}</b>`, comTempo = (id) => pessoa(id) + (c.minutos[id] ? ` <em>${horas(c.minutos[id])}</em>` : "");
  const [limite, dica] = limiteEmTexto(c.limite), falta = c.compram.length;
  const jaJogaram = c.gratis ? c.tem.filter((id) => c.minutos[id]) : c.tem;
  const total = falta > 1 && c.centavos ? ` (${(c.centavos * falta / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} no total)` : "";
  const linhas = [
    c.gratis && ["check", `Gratuito: ninguém precisa comprar${jaJogaram.length ? `. Já jogaram: ${listPt(jaJogaram.map(comTempo))}` : ""}`],
    !c.gratis && c.tem.length && ["check", `${c.tem.length === 1 ? "Já tem" : "Já têm"}: ${listPt(c.tem.map(comTempo))}`],
    falta && ["shopping-cart", `${falta === 1 ? "Precisa comprar" : "Precisam comprar"}: ${listPt(c.compram.map(pessoa))}, por ${esc(c.preco)}${falta > 1 ? " cada" : ""}${total}`],
    c.familia && ["users", "Você já jogou este sem ter na conta (Família Steam)"],
    c.remoto && ["cast", falta ? "Remote Play Together: pode bastar uma cópia" : "Tem Remote Play Together"],
  ].filter(Boolean);
  return RC.obra({
    largo: true, id: c.id, link: loja(c.id), titulo: c.n, capa: imgFaixa(c), pos: i + 1,
    fatos: [ano, `${esc(c.preco || "Fora de venda")}${c.desconto ? ` <b class="rj-desconto">−${c.desconto}%</b>` : ""}`, limite && `<span title="${esc(dica)}">${limite}</span>`],
    combina: c.compat, combinaDica: "Quanto combina com o gosto do grupo, em relação ao melhor jogo da lista (100)",
    notas: n ? [{ icone: "thumb-up", valor: pct(c.pos / n), fonte: `de ${NFC.format(n)} avaliações` }] : [],
    etiquetas: c.cabe === "desconhecido" ? `<span class="etiqueta" data-cor="aviso" title="Nem a loja nem a Wikipédia dizem quantas pessoas cabem">${ico("alert-triangle")} Limite de jogadores desconhecido</span>` : "",
    notaMotivos: `<div class="rc-porques"><h4>${textoCompras(falta)}</h4><ul class="rc-motivos">${linhas.map(([ic, t]) => `<li data-sinal="mais">${ico(ic)}<span>${t}</span></li>`).join("")}</ul></div>`,
    sobre: c.desc && { titulo: "Sobre o jogo", corpo: `<p>${esc(c.desc)}</p>` },
    acoes: `<a class="botao" href="${loja(c.id)}" target="_blank" rel="noopener">${ico("external-link")} Loja</a>`,
  });
}

const passaNoGrupo = (c) => (FA.compras === "" || c.compram.length <= +FA.compras) && (!FA.modo || c.modos.includes(FA.modo)) && !(FA.desconhecido && c.cabe === "desconhecido") && !(FA.gratis && c.gratis) && (!FA.remoto || c.remoto)
  && (!FA.preco || !c.compram.length || (FA.preco === "oferta" ? c.desconto > 0 : c.centavos <= +FA.preco * 100));

function filtrosDoGrupo() {
  const texto = (id) => $("#" + id).selectedOptions[0]?.textContent || "", padrao = AM_PADRAO();
  const rotulo = { compras: () => texto("am-compras"), modo: () => texto("am-modo"), preco: () => texto("am-preco"), desconhecido: () => "Só limite conhecido", gratis: () => "Sem gratuitos", remoto: () => "Remote Play Together" };
  return Object.keys(padrao).filter((k) => FA[k] !== padrao[k]).map((k) => ({ rotulo: rotulo[k](), tirar: (refaz) => { FA[k] = padrao[k]; if (refaz) renderGrupo(); } }));
}

function renderGrupo() {
  const R = AM.R;
  $("#am-resultado").hidden = !R;
  if (!R) return;
  const pessoas = R.membros.length;
  // com menos gente no grupo, um "até 4 compras" guardado deixa de existir: vira "qualquer"
  if (FA.compras !== "" && +FA.compras >= pessoas) FA.compras = "";
  $("#am-compras").innerHTML = `<option value="">Qualquer número</option><option value="0">Nenhuma: todos já têm</option>${Array.from({ length: pessoas - 1 }, (_, i) => `<option value="${i + 1}">Até ${i + 1} ${i ? "compras" : "compra"}</option>`).join("")}`;
  for (const [k, id] of Object.entries(AM_CAMPOS)) { const el = $("#" + id); if (el.type === "checkbox") el.checked = FA[k]; else el.value = FA[k]; }
  RC.filtrosSalvos.gravar(AM_CHAVE, FA);
  const L = R.jogos.filter(passaNoGrupo), partes = new Map();
  for (const c of L) { const k = c.compram.length; if (!partes.has(k)) partes.set(k, []); partes.get(k).push(c); }
  RC.filtrosAtivos($("#am-resultado .rc-barra-acoes"), filtrosDoGrupo());
  $("#am-filtros .rc-fechar-filtros").innerHTML = L.length ? `${ico("check")} Ver ${NF.format(L.length)} ${L.length === 1 ? "jogo" : "jogos"}` : `${ico("filter-off")} Nenhum jogo: afrouxe os filtros`;
  $("#am-contagem").innerHTML = `<b>${NF.format(L.length)}</b> ${L.length === 1 ? "jogo" : "jogos"} para ${pessoas} pessoas${R.naoCabem ? ` <span class="texto-2">(${NF.format(R.naoCabem)} fora por não aceitarem tanta gente)</span>` : ""}`;
  $("#am-lista").innerHTML = L.length ? [...partes].map(([k, l]) => {
    const ate = AM.vistos[k] || PAGINA_GRUPO;
    return `<section class="rj-faixa"><h2>${textoCompras(k)} <span class="aba-contagem">${NF.format(l.length)}</span></h2><div class="rj-grade">${l.slice(0, ate).map(cartaoGrupo).join("")}</div>
      ${l.length > ate ? `<div class="linha rj-mais"><button type="button" class="botao" data-mais-grupo="${k}">${ico("chevron-down")} Mostrar mais</button></div>` : ""}</section>`;
  }).join("") : vazio("filter-off", "Nenhum jogo passou nos filtros", "Afrouxe as compras, o jeito de jogar ou o preço, ou mude o grupo.");
}

function renderAmigos() {
  $("#am-sem-perfil").hidden = !!E.p; $("#am-com-perfil").hidden = !E.p;
  if (!E.p) return;
  renderEscolha(); renderGrupo();
}

function ligarAmigos() {
  const el = $("#am-escolha");
  el.addEventListener("change", (ev) => { if (ev.target.type !== "checkbox") return; if (ev.target.checked) AM.escolhidos.add(ev.target.value); else AM.escolhidos.delete(ev.target.value); contarEscolhidos(); });
  el.addEventListener("input", (ev) => { if (ev.target.id === "am-busca") { AM.busca = ev.target.value; filtrarAmigos(); } });
  el.addEventListener("click", (ev) => {
    const a = ev.target.closest("[data-am]")?.dataset.am;
    if (a === "buscar") buscarGrupo();
    else if (a === "atualizar") abrirAmigos(true);
    else if (a === "nenhum") { AM.escolhidos.clear(); renderEscolha(); }
    else if (a === "mudar") { AM.aberta = true; renderEscolha(); $("#am-escolha input:not(:disabled)")?.focus(); }
  });
  for (const [k, id] of Object.entries(AM_CAMPOS)) $("#" + id).addEventListener("change", (ev) => { FA[k] = ev.target.type === "checkbox" ? ev.target.checked : ev.target.value; AM.vistos = {}; renderGrupo(); });
  $("#am-limpar").addEventListener("click", () => { Object.assign(FA, AM_PADRAO()); renderGrupo(); });
  $("#am-lista").addEventListener("click", (ev) => { const b = ev.target.closest("[data-mais-grupo]"); if (b) { const k = b.dataset.maisGrupo; AM.vistos[k] = (AM.vistos[k] || PAGINA_GRUPO) + PAGINA_GRUPO; renderGrupo(); } });
}

// ------------------------------------------------------------ ligações
async function ligar() {
  $$('[role="tablist"]').forEach(ligarAbas);
  ligarAmigos();
  $("#painel-cont").addEventListener("change", (e) => {
    if (e.target.name !== "cont-ordem") return;
    E.contOrdem = e.target.value; renderCont();
    $(`#painel-cont input[value="${E.contOrdem}"]`)?.focus();
  });
  window.addEventListener("hashchange", rotear);
  $("#botao-carregar").addEventListener("click", () => carregarPerfil());
  $("#campo-perfil").addEventListener("keydown", (e) => { if (e.key === "Enter") carregarPerfil(); });
  $("#botao-atualizar").addEventListener("click", () => { $("#campo-perfil").value = cfg.ultimo || $("#campo-perfil").value; carregarPerfil(true); });
  $("#botao-trocar").addEventListener("click", () => { $("#sem-perfil").hidden = false; $("#campo-perfil").focus(); $("#campo-perfil").select(); });
  $$('input[name="qual"]').forEach((r) => r.addEventListener("change", () => { E.qual = r.value; renderDimensoes(); }));

  // modo, popularidade (refazem a lista no servidor) e filtros (só a página)
  for (const [nome, k] of [["modo", "modo"], ["pop", "pop"]]) $$(`input[name="${nome}"]`).forEach((r) => { r.checked = r.value === cfg[k]; r.addEventListener("change", () => { cfg[k] = r.value; salvarCfg(); recomendar(true); }); });
  $$('input[name="qtd"]').forEach((r) => { r.checked = Number(r.value) === cfg.qtd; r.addEventListener("change", () => { cfg.qtd = Number(r.value); salvarCfg(); renderRecs(); }); });
  for (const [id, k, ler] of [["positivas", "positivas", Number], ["minimo", "minimo", Number], ["anos", "anos", Number], ["preco", "preco", String], ["com", "com", String]]) { const el = $("#filtro-" + id); el.value = String(cfg[k]); el.addEventListener("change", () => { cfg[k] = ler(el.value); E.paginas = 1; salvarCfg(); renderRecs(); }); }
  $("#filtro-pt").checked = cfg.pt; $("#filtro-pt").addEventListener("change", (e) => { cfg.pt = e.target.checked; salvarCfg(); renderRecs(); });
  $("#recs-com-perfil").addEventListener("click", (ev) => { const b = ev.target.closest("[data-ajustar]"); if (b) abrirAjuste(+b.dataset.ajustar); else if (ev.target.closest("[data-mais-jogos]")) { E.paginas++; renderRecs(); } });
  $("#limpar-filtros").addEventListener("click", () => { ativos().forEach((f) => f.tirar(false)); renderRecs(); });

  // diálogo Ajustar
  $("#dlg-ajuste").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    if (b.dataset.acao) { AJ.acao = b.dataset.acao; renderAjuste(); }
    else if ("jaVi" in b.dataset) { const alvo = "jogo:" + AJ.jogo.id; AJ.acao = "nenhuma"; AJ.escolhidos = new Map([[alvo, { alvo, nome: AJ.jogo.n }]]); aplicarAjuste(); }
    else if (b.dataset.alvo) {
      const { alvo, nome } = b.dataset, rolagem = $(".rc-ajuste-motivos").scrollTop;
      if (!AJ.escolhidos.delete(alvo)) AJ.escolhidos.set(alvo, { alvo, nome });
      renderAjuste(); $(".rc-ajuste-motivos").scrollTop = rolagem; $(`#dlg-ajuste [data-alvo="${CSS.escape(alvo)}"]`)?.focus();
    }
  });
  $("#dlg-ajuste-voltar").addEventListener("click", () => { if (AJ.confirmar) AJ.confirmar = false; else { AJ.acao = null; AJ.escolhidos = new Map(); } renderAjuste(); });
  $("#dlg-ajuste-ok").addEventListener("click", aplicarAjuste);

  // página de ajustes
  const erroAj = (titulo) => (e) => mostrarErro($("#erro-ajustes"), titulo, e.message);
  $("#aj-lista").addEventListener("click", (ev) => { const b = ev.target.closest("[data-desfazer]"); if (b) apagarAjuste(b.dataset.desfazer).then((l) => { E.ajustes = l; depoisDeAjustar(); }).catch(erroAj("Não deu para desfazer")); });
  $("#aj-resetar").addEventListener("click", () => OpenDesign.abrirDialogo("dlg-resetar"));
  $("#dlg-resetar-ok").addEventListener("click", () => { OpenDesign.fecharDialogo("dlg-resetar"); apagarAjuste().then((l) => { E.ajustes = l; depoisDeAjustar(); }).catch(erroAj("Não deu para apagar")); });
  $("#aj-varrer").addEventListener("click", varrerFamilia);
  $("#aj-familia").addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-nao-joguei]"); if (!b) return;
    b.disabled = true;
    try { await postar("familia/remover", { steamid: E.steamid, id: +b.dataset.naoJoguei }); await relerPerfil($("#progresso-ajustes")); } catch (e) { b.disabled = false; erroAj("Não deu para remover")(e); }
  });
  $("#aj-bibliotecas").addEventListener("click", async () => {
    const b = $("#aj-bibliotecas"); b.disabled = true;
    try { CONFIG.bibliotecas = await tarefa("bibliotecas", {}, $("#progresso-ajustes")); E.R = null; renderAjustes(); OpenDesign.toast({ texto: "Relações entre jogos prontas." }); }
    catch (e) { erroAj("Não deu para gerar as relações")(e); } finally { b.disabled = false; }
  });
  $("#botao-familia").addEventListener("click", async () => {
    try { const d = await api(`familia?steamid=${E.steamid}`); $("#campo-familia").value = d.ids.map((i) => loja(i)).join("\n"); } catch { /* segue vazio */ }
    OpenDesign.abrirDialogo("dlg-familia");
  });
  $("#salvar-familia").addEventListener("click", async () => {
    const b = $("#salvar-familia"); ocupar(b, true, "Salvando...");
    try {
      const d = await postar("familia", { steamid: E.steamid, texto: $("#campo-familia").value });
      OpenDesign.fecharDialogo("dlg-familia");
      OpenDesign.toast({ texto: `${d.ids.length} ${d.ids.length === 1 ? "jogo incluído" : "jogos incluídos"} à mão.` });
      await relerPerfil($("#progresso-ajustes"));
    } catch (e) { $("#ajuda-familia").textContent = e.message; $("#ajuda-familia").dataset.tipo = "erro"; }
    finally { ocupar(b, false); }
  });

  // configurações
  const fecharConfig = () => { $("#config").hidden = true; $('[data-od-alternar="config"]').setAttribute("aria-expanded", "false"); };
  $("#botao-sair").addEventListener("click", () => { cfg.ultimo = ""; cfg.nome = ""; salvarCfg(); $("#campo-perfil").value = ""; fecharConfig(); sairDoPerfil(); });
  $$("[data-abrir-gosto]").forEach((b) => b.addEventListener("click", () => { fecharConfig(); OpenDesign.abrirDialogo("dlg-gosto"); }));
  $$("[data-fechar-gosto]").forEach((b) => b.addEventListener("click", () => OpenDesign.fecharDialogo("dlg-gosto")));

  $("#campo-perfil").value = cfg.ultimo || "";
  renderRecs(); rotear();
  try {
    CONFIG = await api("config");
    $("#alerta-chave").hidden = CONFIG.temChave;
    if (CONFIG.temChave && cfg.ultimo) carregarPerfil(); else if (location.hash === "#ajustes") renderAjustes();
  } catch (e) { mostrarErro($("#erro-perfil"), "O servidor não respondeu", e.message); }
}

ligar();
