/* Jogos (Recomendadores): a página. Conversa só com o servidor (src/rotas/jogos.js), que chama a Steam, o SteamSpy
   e o Wikidata. O gosto (web/jogos/gosto.js) é calculado aqui, a partir das tags dos jogos da biblioteca. */
import { montarGosto, vetorTags, afinidade, porque, wilson, GENERICAS, RUIDO, PESO_AUSENTE, PESO_MINIMO, BONUS_MAX, PESO_GENERICA } from "./gosto.js";

const { esc, ico, NF, NF1, NFC } = RC;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const pct = (x) => `${NF.format(Math.round(x * 100))}%`;

/* Jogo do Steam Family sem tempo informado pela Steam: "sem registro" em vez de 0 min. */
const tempoJogo = (j) => j.familia && !j.min ? "sem registro" : horas(j.min);
function horas(min) {
  if (!min) return "0 min";
  if (min < 60) return `${min} min`;
  const h = min / 60;
  return h < 10 ? `${NF1.format(h)} h` : `${NF.format(Math.round(h))} h`;
}

const loja = (id) => `https://store.steampowered.com/app/${id}/`;
const CDN = "https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/";
const urlIcone = (j) => j.icone ? `https://media.steampowered.com/steamcommunity/public/images/apps/${j.id}/${j.icone}.jpg` : "";
const imgCapa = (id) => `<img alt="" loading="lazy" src="${CDN}${id}/library_600x900.jpg" data-alt="${CDN}${id}/header.jpg" onerror="capaFalhou(this)">`;
/* Na grade das recomendações: a imagem larga da loja (460 × 215). */
const imgFaixa = (id) => `<img alt="" loading="lazy" src="${CDN}${id}/header.jpg" onerror="capaFalhou(this)">`;
window.capaFalhou = (img) => {
  if (img.dataset.alt) { img.src = img.dataset.alt; img.dataset.alt = ""; }
  else img.remove();
};

// Nenhum pedido espera mais que 2 minutos: se travar, vira erro e a carga segue.
async function api(caminho, opcoes = {}) {
  let r;
  try { r = await fetch("../api/jogos/" + caminho.replace(/^\/api\//, ""), { ...opcoes, signal: AbortSignal.timeout(120000) }); }
  catch (e) {
    if (e.name === "TimeoutError") throw new Error("O pedido demorou mais de 2 minutos e foi pulado.");
    throw new Error("O servidor não respondeu. Confira se o container está de pé.");
  }
  let d = null;
  try { d = await r.json(); } catch { /* corpo vazio */ }
  if (!r.ok) throw new Error(d?.erro || `O servidor respondeu com erro ${r.status}.`);
  return d;
}

// Roda fn em cada item com no máximo n ao mesmo tempo. Erros viram {erroLote}.
async function emLotes(itens, n, fn, aoAvancar, ativo = () => true) {
  let prox = 0, feitos = 0;
  const res = new Array(itens.length);
  async function trabalhador() {
    while (prox < itens.length && ativo()) {
      const k = prox++;
      try { res[k] = await fn(itens[k]); }
      catch (e) { res[k] = { erroLote: e.message }; }
      feitos++;
      aoAvancar?.(feitos, itens.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, trabalhador));
  return res;
}

// ------------------------------------------------------------ configuração salva
const CFG_CHAVE = "recomendadores-jogos:config";
const cfg = Object.assign(
  { qtd: 48, analise: 250, pop: "equilibrado", positivas: 0.8, minimo: 200, ultimo: "" },
  (() => { try { return JSON.parse(localStorage.getItem(CFG_CHAVE) || "{}"); } catch { return {}; } })()
);
const salvarCfg = () => { try { localStorage.setItem(CFG_CHAVE, JSON.stringify(cfg)); } catch { /* sem armazenamento */ } };

// ------------------------------------------------------------ estado
const E = {
  steamid: null, resumo: null, jogos: [], G: null, P: null, todasTags: [],
  wish: new Set(), avisoWish: "", cand: null,
  carregando: false, gerando: false, fase2: null, geracao: 0,
};

/* Recalcula o gosto com a biblioteca inteira (jogados ou não, Steam Family incluído). */
function recalcularGosto() {
  E.G = montarGosto(E.jogos, E.todasTags);
  E.P = E.G.pesos;
  for (const j of E.jogos) j.vet = vetorTags(j.tags);
}

function pontuar(c) {
  const q = wilson(c.pos, c.neg);
  return Math.max(c.af, 0) * (0.35 + 0.65 * q);
}

/* Ajuste de popularidade comum a todas as mídias (mesma conta de src/motor/popularidade.js). */
const NIVEIS_POP = { conhecidos: 1, equilibrado: 0.5, menos: 0 };
function ajustarPopularidade(itens) {
  const k = NIVEIS_POP[cfg.pop] ?? 0.5;
  const pts = itens.filter((x) => x.s > 0).map((x) => ({ x, a: Math.log10(1 + x.c.pos + x.c.neg), b: Math.log(x.s) }));
  if (pts.length < 10 || k >= 1) return itens;
  const ma = pts.reduce((s, p) => s + p.a, 0) / pts.length, mb = pts.reduce((s, p) => s + p.b, 0) / pts.length;
  let sab = 0, saa = 0;
  for (const p of pts) { sab += (p.a - ma) * (p.b - mb); saa += (p.a - ma) ** 2; }
  const inc = saa > 1e-9 ? sab / saa : 0;
  if (inc <= 0) return itens;
  for (const p of pts) p.x.s = Math.exp(p.b - (1 - k) * inc * (p.a - ma));
  return itens;
}

// ------------------------------------------------------------ peças de interface
function mostrarProgresso(el, texto, feito = 0, total = 0) {
  el.hidden = false;
  el.innerHTML = `<div class="painel rc-tarefa" aria-live="polite">
    <div class="progresso-legenda"><span>${ico("loader-2", "girando")} ${esc(texto)}</span><span>${total ? `${NF.format(feito)} / ${NF.format(total)}` : ""}</span></div>
    ${total ? `<progress class="progresso" value="${feito}" max="${total}"></progress>` : `<progress class="progresso"></progress>`}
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

const celulaJogo = (j) => `<div class="rc-celula-obra">${j.icone ? `<img alt="" loading="lazy" src="${urlIcone(j)}" onerror="this.replaceWith(Object.assign(document.createElement('span'), {className: 'rc-sem-icone'}))">` : '<span class="rc-sem-icone"></span>'}<a href="${loja(j.id)}" target="_blank" rel="noopener">${esc(j.nome)}</a></div>`;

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
const VISTAS = ["perfil", "recomendacoes", "continuacoes"];
function rotear() {
  const h = location.hash.slice(1);
  if (h && !VISTAS.includes(h)) return;            // âncoras internas, como #conteudo
  const v = h || "perfil";
  delete document.body.dataset.filtrosAbertos;
  $$("[data-vista-painel]").forEach((s) => { s.hidden = s.dataset.vistaPainel !== v; });
  if (v === "recomendacoes") renderRecs();
  if (v === "continuacoes") renderCont();
  $$(".topo-site .aba").forEach((a) => {
    if (a.dataset.vista === v) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
}

async function verificarChave() {
  try {
    const d = await api("/api/estado");
    $("#alerta-chave").hidden = d.chave;
    return d.chave;
  } catch (e) {
    mostrarErro($("#erro-perfil"), "O servidor não respondeu", e.message);
    return false;
  }
}

// ------------------------------------------------------------ carregar perfil
async function carregarPerfil(fresco = false) {
  if (E.carregando) return;
  const entrada = $("#campo-perfil").value.trim();
  const prog = $("#progresso-perfil"), erro = $("#erro-perfil");
  erro.hidden = true;
  if (!entrada) {
    mostrarErro(erro, "Falta o perfil", "Cole o link do seu perfil da Steam, por exemplo steamcommunity.com/id/seunome.");
    return;
  }
  E.carregando = true;
  const geracao = ++E.geracao;
  const ativo = () => E.geracao === geracao;
  ocupar($("#botao-carregar"), true, "Carregando...");
  ocupar($("#botao-atualizar"), true, "Atualizando...");
  const f = fresco ? "&fresco=1" : "";
  try {
    mostrarProgresso(prog, "Achando o perfil");
    const { steamid } = await api(`/api/resolver?entrada=${encodeURIComponent(entrada)}`);
    const resumo = await api(`/api/resumo?steamid=${steamid}`);
    if (!resumo.publico) throw new Error("Esse perfil é privado. Deixe o perfil e os detalhes de jogos como Público em Editar perfil > Configurações de privacidade.");

    mostrarProgresso(prog, "Lendo a biblioteca");
    const [{ jogos }, tags] = await Promise.all([api(`/api/jogos?steamid=${steamid}${f}`), E.todasTags.length ? null : api("/api/tags").catch(() => ({ tags: [] }))]);
    if (tags) E.todasTags = tags.tags || [];
    if (!jogos.length) throw new Error("A biblioteca veio vazia. Confira se \"Detalhes de jogos\" está como Público.");

    mostrarProgresso(prog, "Lendo tags e avaliações na loja");
    const itens = await buscarItens(jogos.map((j) => j.id), ativo);
    for (const j of jogos) j.tags = itens[j.id]?.tags || {};

    const comConq = jogos.filter((j) => j.min > 0 || j.familia);
    const rc = await emLotes(comConq, 8,
      (j) => api(`/api/conquistas?steamid=${steamid}&appid=${j.id}${f}`),
      (a, t) => mostrarProgresso(prog, "Lendo as conquistas", a, t), ativo);
    if (!ativo()) return;
    const privado = rc.find((r) => r?.erroLote && /privad/i.test(r.erroLote));
    if (privado) throw new Error(privado.erroLote);
    comConq.forEach((j, i) => { j.conq = rc[i]?.erroLote ? null : rc[i]; if (j.conq?.tem) j.feitas = j.conq.lista.filter((x) => x.f).length; });

    Object.assign(E, { steamid, resumo, jogos, cand: null, falhou: false, wish: new Set(), avisoWish: "" });
    recalcularGosto();
    cfg.ultimo = entrada; salvarCfg();
    prog.hidden = true;
    renderPerfil();
    renderRecs();

    api(`/api/wishlist?steamid=${steamid}${f}`).then((d) => {
      if (!ativo()) return;
      E.wish = new Set(d.ids || []);
      E.avisoWish = d.aviso || "";
      renderMetricas();
    }).catch(() => {});

    lerInferidos(steamid, ativo, f);
    lerTagsQueFaltam(ativo);
  } catch (e) {
    prog.hidden = true;
    mostrarErro(erro, "Não deu para carregar o perfil", e.message);
  } finally {
    E.carregando = false;
    ocupar($("#botao-carregar"), false);
    ocupar($("#botao-atualizar"), false);
  }
}

/* Steam Family inferido: jogo fora da biblioteca com pelo menos uma conquista conta como jogo seu. */
async function lerInferidos(steamid, ativo, f) {
  let d;
  try { d = await api(`/api/inferidos?steamid=${steamid}${f}`); } catch { return; }
  if (!ativo() || !d.jogos?.length) return;
  const ja = new Set(E.jogos.map((j) => j.id));
  const novos = d.jogos.filter((j) => !ja.has(j.id));
  if (!novos.length) return;
  const itens = await buscarItens(novos.map((j) => j.id), ativo);
  for (const j of novos) {
    j.tags = itens[j.id]?.tags || {};
    try { j.conq = await api(`/api/conquistas?steamid=${steamid}&appid=${j.id}`); if (j.conq?.tem) j.feitas = j.conq.lista.filter((x) => x.f).length; } catch { j.conq = null; }
  }
  if (!ativo()) return;
  E.jogos.push(...novos);
  recalcularGosto();
  E.cand = null;
  renderPerfil();
  renderRecs();
}

// Tags e avaliações da loja da Steam, em blocos de 200 (o servidor pede 50 por vez).
async function buscarItens(ids, ativo, aoAvancar) {
  const res = {};
  for (let k = 0; k < ids.length && ativo(); k += 200) {
    const bloco = ids.slice(k, k + 200);
    try { Object.assign(res, await api(`/api/itens?ids=${bloco.join(",")}`)); }
    catch { /* bloco sem dados: os jogos ficam sem tags */ }
    aoAvancar?.(Math.min(k + 200, ids.length), ids.length);
  }
  return res;
}

/* Jogos sem tags na loja (tirados da venda, por exemplo): as tags vêm do SteamSpy, 1 pedido por segundo.
   As recomendações esperam isto terminar, para o gosto estar completo. */
async function lerTagsQueFaltam(ativo) {
  const faltam = E.jogos.filter((j) => !Object.keys(j.tags || {}).length && !RUIDO.test(j.nome));
  if (!faltam.length) { E.fase2 = null; return; }
  E.fase2 = [0, faltam.length];
  renderAvisoFase2();
  let ultimoDesenho = 0;
  await emLotes(faltam, 3, async (j) => {
    const s = await api(`/api/spy?appid=${j.id}`);
    if (s?.tags && Object.keys(s.tags).length) j.tags = s.tags;
  }, (a, t) => {
    if (!ativo()) return;
    E.fase2 = [a, t];
    renderAvisoFase2();
    if (Date.now() - ultimoDesenho > 4000) { ultimoDesenho = Date.now(); recalcularGosto(); renderGostoTudo(); }
  }, ativo);
  if (!ativo()) return;
  E.fase2 = null;
  recalcularGosto();
  renderGostoTudo();
}

function renderGostoTudo() {
  renderAvisoFase2();
  renderGraficos();
  renderTabelaTags();
  renderNunca();
  renderRecs();
}

function renderAvisoFase2() {
  const el = $("#aviso-fase2");
  if (!el) return;
  if (!E.fase2) { el.hidden = true; return; }
  const [a, t] = E.fase2;
  mostrarProgresso(el, "Buscando no SteamSpy as tags dos jogos que saíram da loja", a, t);
}

// ------------------------------------------------------------ sair do perfil
function sairDoPerfil() {
  E.geracao++;
  Object.assign(E, { steamid: null, resumo: null, jogos: [], G: null, P: null, wish: new Set(), avisoWish: "", cand: null, cont: null, fase2: null, carregando: false, gerando: false });
  $("#conteudo-perfil").hidden = true;
  $("#sem-perfil").hidden = false;
  $("#progresso-perfil").hidden = true; $("#erro-perfil").hidden = true;
  location.hash = "#perfil";
  renderRecs();
  OpenDesign.toast({ texto: "Perfil descarregado. Cole outro perfil da Steam para carregar." });
}

// ------------------------------------------------------------ desenhar perfil
function renderPerfil() {
  const r = E.resumo;
  $("#perfil-avatar").src = r.avatar;
  $("#perfil-nome").textContent = r.nome;
  $("#perfil-link").href = r.link;
  $("#sem-perfil").hidden = true;
  $("#conteudo-perfil").hidden = false;
  renderAvisoFase2();
  renderMetricas();
  renderGraficos();
  renderTabelaTags();
  renderJogados();
  renderQuase();
  renderNunca();
}

function renderMetricas() {
  const js = E.jogos;
  const jogados = js.filter((j) => j.min > 0);
  const totalMin = js.reduce((s, j) => s + j.min, 0);
  const comConq = js.filter((j) => j.conq?.tem);
  const iniciados = comConq.filter((j) => j.feitas > 0);
  const perfeitos = comConq.filter((j) => j.feitas === j.conq.total);
  const media = iniciados.length ? iniciados.reduce((s, j) => s + j.feitas / j.conq.total, 0) / iniciados.length : null;
  const nunca = js.length - jogados.length;
  const conqTotal = comConq.reduce((s, j) => s + (j.feitas || 0), 0);
  const nFam = js.filter((j) => j.familia).length;
  let html = RC.metrica("device-gamepad", "Jogos", NF.format(js.length), `${NF.format(nunca)} nunca jogados${nFam ? `, ${NF.format(nFam)} pelo Steam Family` : ""}`)
    + RC.metrica("clock", "Tempo de jogo", horas(totalMin).replace(" h", "<small>h</small>"), `em ${NF.format(jogados.length)} jogos`)
    + RC.metrica("trophy", "Conquistas", NF.format(conqTotal), `${NF.format(perfeitos.length)} jogos com 100%`)
    + RC.metrica("percentage", "Conclusão média", media == null ? "n/d" : pct(media), "nos jogos com alguma conquista")
    + RC.metrica("tags", "Tags no seu gosto", NF.format(E.G?.tags.length || 0), E.G?.ausentes.length ? `${NF.format(E.G.ausentes.length)} da Steam ficam negativas` : "");
  if (E.wish.size) html += RC.metrica("bookmark", "Lista de desejos", NF.format(E.wish.size), "jogos");
  else if (E.avisoWish) html += RC.metrica("bookmark", "Lista de desejos", "n/d", esc(E.avisoWish));
  $("#perfil-metricas").innerHTML = html;
}

/* Gráficos do perfil. Tags genéricas (Indie, Singleplayer...) ficam fora dos rankings de tags: aparecem em quase tudo. */
function renderGraficos() {
  const el = $("#perfil-graficos");
  if (!el || !E.G) return;
  const js = E.jogos.filter((j) => !RUIDO.test(j.nome || ""));
  const especificas = E.G.tags.filter((t) => !t.generica);
  const pn = RC.painel;
  // 1. tags mais frequentes
  const freq = [...especificas].sort((a, b) => b.jogos - a.jogos).slice(0, 12)
    .map((t) => ({ rotulo: t.nome, valor: t.jogos, dica: `${t.nome}: ${t.jogos} jogos da biblioteca` }));
  // 2. horas por tag
  const hTag = [...especificas].filter((t) => t.minutos > 0).sort((a, b) => b.minutos - a.minutos).slice(0, 12)
    .map((t) => ({ rotulo: t.nome, valor: t.minutos / 60, texto: `<b>${horas(t.minutos)}</b>`, dica: `${t.nome}: ${horas(t.minutos)} somando os jogos com a tag` }));
  // 3. jogos com mais horas
  const maisHoras = js.filter((j) => j.min > 0).sort((a, b) => b.min - a.min).slice(0, 10)
    .map((j) => ({ rotulo: j.nome, valor: j.min / 60, texto: `<b>${horas(j.min)}</b>`, link: loja(j.id) }));
  // 4. conquistas por tag
  const cTag = new Map();
  for (const j of js) if (j.feitas) for (const t of Object.keys(j.tags || {})) if (!GENERICAS.has(t)) cTag.set(t, (cTag.get(t) || 0) + j.feitas);
  const conqTag = [...cTag].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([t, n]) => ({ rotulo: t, valor: n, dica: `${t}: ${n} conquistas feitas em jogos com a tag` }));
  // 5. faixas de tempo
  const FAIXAS = [[0, 0, "Nunca"], [1, 59, "< 1 h"], [60, 299, "1–5 h"], [300, 1199, "5–20 h"], [1200, 2999, "20–50 h"], [3000, 5999, "50–100 h"], [6000, 1e12, "100 h +"]];
  const faixas = FAIXAS.map(([a, b, r]) => {
    const n = js.filter((j) => !(j.familia && !j.min) && j.min >= a && j.min <= b).length;
    return { rotulo: r, valor: n, dica: `${r}: ${n} jogos` };
  });
  // 6. conclusão das conquistas
  const comConq = js.filter((j) => j.conq?.tem && j.conq.total);
  const conc = [
    { rotulo: "100%", valor: comConq.filter((j) => j.feitas === j.conq.total).length },
    { rotulo: "50 a 99%", valor: comConq.filter((j) => j.feitas < j.conq.total && j.feitas / j.conq.total >= 0.5).length },
    { rotulo: "1 a 49%", valor: comConq.filter((j) => j.feitas > 0 && j.feitas / j.conq.total < 0.5).length },
    { rotulo: "Nenhuma", valor: comConq.filter((j) => !j.feitas).length },
  ];
  // 7. última vez que jogou, por ano
  const anos = new Map();
  for (const j of js) if (j.ultimo) { const y = new Date(j.ultimo * 1000).getFullYear(); if (y > 2003) anos.set(y, (anos.get(y) || 0) + 1); }
  const ys = [...anos.keys()].sort((a, b) => a - b), anosL = [];
  if (ys.length) for (let y = ys[0]; y <= ys[ys.length - 1]; y++) anosL.push({ rotulo: String(y).slice(2), valor: anos.get(y) || 0, dica: `${y}: ${anos.get(y) || 0} jogos abertos pela última vez` });
  // 8. de onde vem o peso das tags de maior peso: base (frequência) e bônus (tempo)
  /* gosto na cor de destaque; o bônus de tempo, a segunda parte da barra, na categórica 2 */
  const cBase = RC.DESTAQUE, cBonus = RC.cat(2);
  const pesoTags = E.G.tags.slice(0, 12).map((t) => ({
    rotulo: t.nome, valor: t.peso, texto: `<b>${NF.format(Math.round(t.peso * 100))}</b>`,
    partes: [{ valor: t.pesoBase, cor: cBase }, { valor: t.pesoBonus, cor: cBonus }],
    dica: `${t.nome}: peso ${NF.format(Math.round(t.peso * 100))} = ${NF.format(Math.round(t.pesoBase * 100))} pela frequência (${t.jogos} jogos) + ${NF.format(Math.round(t.pesoBonus * 100))} pelo tempo${t.generica ? ", genérica (vale 30%)" : ""}`,
  }));
  const pPeso = pn({ titulo: "O peso de cada tag", icone: "scale", ajuda: "As 12 tags que mais pesam no seu gosto, de 0 a 100. A barra mostra de onde vem o peso.",
    corpo: `<div class="rc-legenda"><span><i style="--cor:${cBase}"></i>Frequência na biblioteca</span><span><i style="--cor:${cBonus}"></i>Bônus de tempo de jogo</span></div>${RC.barras(pesoTags, { max: 1 })}` });
  const pFreq = pn({ titulo: "Tags mais frequentes", icone: "tags", ajuda: "Quantos jogos da biblioteca têm cada tag (sem as genéricas, como Indie e Singleplayer).", corpo: RC.barras(freq) });
  const pHTag = pn({ titulo: "Horas por tag", icone: "clock", ajuda: "Tempo somado dos jogos com cada tag. Um jogo conta em todas as tags dele.", corpo: RC.barras(hTag, { vazio: "Nenhum tempo de jogo registrado." }) });
  const pMais = pn({ titulo: "Jogos com mais horas", icone: "device-gamepad-2", corpo: RC.barras(maisHoras, { vazio: "Nenhum tempo de jogo registrado." }),
    anexos: [{ titulo: "Conquistas por jogo", icone: "percentage", ajuda: `Quanto das conquistas você fez, nos ${NF.format(comConq.length)} jogos que têm conquistas.`, corpo: RC.proporcao(conc, { manterOrdem: true, vazio: "Nenhum jogo com conquistas." }) }] });
  const pFaixas = pn({ titulo: "Tempo de jogo", icone: "clock", ajuda: "Quantos jogos em cada faixa de horas jogadas.", corpo: RC.colunas(faixas, { titulo: "Jogos por faixa de tempo", altura: 9 }) });
  const pAnos = pn({ titulo: "Última vez que jogou", icone: "calendar", ajuda: "Jogos pelo ano em que foram abertos pela última vez (os dois últimos dígitos).", corpo: RC.colunas(anosL, { titulo: "Jogos pelo ano em que foram jogados pela última vez", altura: 8, vazio: "A Steam não informou datas." }) });
  const pConq = pn({ titulo: "Tipos de jogo com mais conquistas", icone: "trophy", ajuda: "Conquistas feitas, somadas pelas tags dos jogos.", corpo: RC.barras(conqTag, { vazio: "Nenhuma conquista feita ainda." }) });
  el.innerHTML = RC.linha(pPeso, pFreq) + RC.linha(pHTag, pMais) + RC.linha([pFaixas, pAnos], pConq);
}

/* Tabela com o peso de cada tag: jogos, horas, bônus e peso final. */
function renderTabelaTags() {
  const el = $("#painel-tags");
  if (!el || !E.G) return;
  const L = E.G.tags;
  const linhas = L.slice(0, E.verTodasTags ? L.length : 40).map((t) => `<tr>
    <td>${esc(t.nome)}${t.generica ? ' <span class="etiqueta">genérica</span>' : ""}</td>
    <td class="numero">${NF.format(t.jogos)}</td>
    <td class="numero">${t.minutos ? horas(t.minutos) : "–"}</td>
    <td class="numero">${t.pesoBonus > 0.005 ? "+" + NF.format(Math.round(t.pesoBonus * 100)) : "–"}</td>
    <td class="numero"><b>${NF.format(Math.round(t.peso * 100))}</b></td>
    <td class="rs-reforco">${t.reforcos.slice(0, 2).map((r) => esc(r.nome)).join(", ")}</td></tr>`);
  el.innerHTML = tabela([["Tag"], ["Jogos", 1], ["Horas", 1], ["Bônus de tempo", 1], ["Peso", 1], ["Reforçada por"]], linhas)
    + `<div class="linha">${L.length > 40 ? `<button type="button" class="botao" id="ver-todas-tags">${ico(E.verTodasTags ? "chevron-up" : "chevron-down")} ${E.verTodasTags ? "Mostrar só as 40 primeiras" : `Mostrar as ${NF.format(L.length)} tags`}</button>` : ""}
      <span class="pequeno texto-2">${E.G.ausentes.length ? `Outras ${NF.format(E.G.ausentes.length)} tags da Steam não aparecem em nenhum jogo seu e valem ${NF.format(PESO_AUSENTE * 100)}.` : "A lista de tags da Steam não chegou: só as tags dos seus jogos contam."}</span></div>`;
  $("#ver-todas-tags")?.addEventListener("click", () => { E.verTodasTags = !E.verTodasTags; renderTabelaTags(); });
}

function renderJogados() {
  const lista = E.jogos.filter((j) => j.min > 0).sort((a, b) => b.min - a.min).slice(0, 40);
  $("#painel-jogados").innerHTML = lista.length
    ? tabela([["Jogo"], ["Tempo", 1], ["Conquistas"], ["Reforça as tags"]], lista.map((j) =>
        `<tr><td>${celulaJogo(j)}</td><td class="numero">${tempoJogo(j)}</td><td>${celulaConq(j)}</td><td class="rs-reforco">${j.destaque > 0 ? `<span class="etiqueta" data-cor="secundaria">${ico("arrow-up")} +${NF.format(Math.round(j.destaque * 100))}%</span>` : '<span class="texto-2">não</span>'}</td></tr>`))
    : vazio("device-gamepad-2", "Nenhum jogo jogado", "A biblioteca não tem tempo de jogo registrado.");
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
  const el = $("#painel-nunca");
  if (!el || !E.P) return;
  const nunca = E.jogos.filter((j) => j.min === 0 && !j.familia);
  $("#contagem-nunca").textContent = nunca.length || "";
  if (!nunca.length) { el.innerHTML = vazio("circle-check", "Você já abriu todos", "Todo jogo da biblioteca tem algum tempo de jogo."); return; }
  const comAf = nunca.map((j) => ({ j, af: afinidade(E.P, j.vet) })).sort((a, b) => b.af - a.af);
  const max = Math.max(1e-9, ...comAf.map((x) => x.af));
  el.innerHTML = `<p class="pequeno texto-2">Jogos que você tem e nunca abriu, do que mais combina com o seu gosto para o que menos combina.</p><div class="grade-auto grade-midia rc-capas">${comAf.map(({ j, af }) =>
    cartaoJogo(j.id, j.nome, "", "", j.vet ? `Combina ${pct(Math.max(af, 0) / max)}` : "Sem tags ainda", porque(E.P, j.vet))
  ).join("")}</div>`;
}

// ------------------------------------------------------------ recomendações
async function gerarRecomendacoes() {
  if (!E.P || E.gerando || E.fase2) return;
  const prog = $("#progresso-recs"), erro = $("#erro-recs");
  const sid = E.steamid;
  const geracao = E.geracao;
  const ativo = () => E.geracao === geracao;
  erro.hidden = true;
  E.gerando = true;
  try {
    const topo = E.G.tags.filter((t) => !t.generica).slice(0, 10).map((t) => [t.nome, t.peso]);
    if (!topo.length) throw new Error("A biblioteca ainda não tem jogos com tags para montar o seu gosto.");
    const possuidos = new Set(E.jogos.map((j) => j.id));
    const cand = new Map();

    // Listas de jogos por tag: SteamSpy, cerca de 1 segundo cada (depois fica salvo por 7 dias).
    const listas = await emLotes(topo, 2, ([t]) => api(`/api/tag?tag=${encodeURIComponent(t)}`),
      (a, n) => mostrarProgresso(prog, "Buscando jogos com as suas tags", a, n), ativo);
    listas.forEach((l, i) => {
      if (!l || l.erroLote) return;
      const peso = topo[i][1];
      for (const [id, nome, pos, neg] of l.jogos) {
        if (possuidos.has(id) || RUIDO.test(nome)) continue;
        let c = cand.get(id);
        if (!c) { c = { id, nome, pos, neg, pre: 0 }; cand.set(id, c); }
        c.pre += peso;
      }
    });
    if (!cand.size && listas.every((l) => l?.erroLote)) throw new Error(listas[0].erroLote);

    const escolhidos = [...cand.values()]
      .filter((c) => c.pos + c.neg >= 50)
      .map((c) => { c.ord = c.pre * (0.35 + 0.65 * wilson(c.pos, c.neg)); return c; })
      .sort((a, b) => b.ord - a.ord)
      .slice(0, cfg.analise);

    if (!E.wish.size) {
      try { const d = await api(`/api/wishlist?steamid=${sid}`); E.wish = new Set(d.ids || []); } catch { /* segue sem */ }
    }
    const ids = new Set(escolhidos.map((c) => c.id));
    for (const id of E.wish) {
      if (!possuidos.has(id) && !ids.has(id)) { escolhidos.push({ id, nome: "", pos: 0, neg: 0 }); ids.add(id); }
    }

    const itens = await buscarItens(escolhidos.map((c) => c.id), ativo,
      (a, n) => mostrarProgresso(prog, "Lendo as tags de cada candidato na loja", a, n));
    if (!ativo()) { prog.hidden = true; return; }

    E.cand = [];
    for (const c of escolhidos) {
      const it = itens[c.id];
      const vet = vetorTags(it?.tags);
      if (!vet) continue;
      const temAval = it.pos + it.neg > 0;
      E.cand.push({
        id: c.id, nome: it.nome || c.nome || `App ${c.id}`,
        pos: temAval ? it.pos : c.pos, neg: temAval ? it.neg : c.neg, vet,
        af: afinidade(E.P, vet), por: porque(E.P, vet, 4), wish: E.wish.has(c.id),
        contra: Object.keys(vet).filter((t) => (E.P[t] ?? PESO_AUSENTE) < 0).slice(0, 3),
      });
    }
    prog.hidden = true;
  } catch (e) {
    prog.hidden = true;
    E.falhou = true;   // não tenta de novo sozinho; "Atualizar dados" no perfil recomeça
    mostrarErro(erro, "Não deu para gerar as recomendações", e.message);
  } finally {
    E.gerando = false;
    renderRecs();
  }
}

function cartaoRec(c, maxAf, i) {
  const n = c.pos + c.neg;
  const etqs = [];
  if (c.wish) etqs.push(`<span class="etiqueta" data-cor="secundaria">${ico("bookmark")} Na sua lista de desejos</span>`);
  const motivos = [];
  if (c.por.length) motivos.push(`<li>${ico("tags")}<span>Tags do seu gosto: <b>${esc(c.por.join(", "))}</b></span></li>`);
  if (c.contra.length) motivos.push(`<li data-sinal="menos">${ico("tag")}<span>Tags que você não tem: ${esc(c.contra.join(", "))} <em>(pesam contra)</em></span></li>`);
  motivos.push(`<li>${ico("thumb-up")}<span>${n ? `<b>${pct(c.pos / n)}</b> de avaliações positivas <em>(${NF.format(n)} avaliações na Steam)</em>` : "Ainda sem avaliações"}</span></li>`);
  return `<article class="painel rc-obra">
    <a class="rc-capa" href="${loja(c.id)}" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true">${imgFaixa(c.id)}${i != null ? `<span class="rc-posicao">${i + 1}</span>` : ""}</a>
    <div class="rc-obra-corpo">
      <div class="rc-obra-topo"><h3><a href="${loja(c.id)}" target="_blank" rel="noopener">${esc(c.nome)}</a></h3>
        <div class="rc-pontos"><span title="Quanto as tags do jogo combinam com o seu gosto, comparado com o que mais combina"><b data-acima>${pct(Math.max(c.af, 0) / maxAf)}</b>combina</span>${n ? `<span title="Avaliações positivas na Steam"><strong>${pct(c.pos / n)}</strong>positivas</span>` : ""}</div></div>
      ${etqs.length ? `<div class="rc-etiquetas">${etqs.join("")}</div>` : ""}
      <ul class="rc-motivos">${motivos.join("")}</ul>
      <div class="rc-acoes"><a class="botao" href="${loja(c.id)}" target="_blank" rel="noopener">${ico("external-link")} Abrir na loja da Steam</a></div>
    </div></article>`;
}

function renderRecs() {
  $("#recs-sem-perfil").hidden = !!E.P;
  $("#recs-com-perfil").hidden = !E.P;
  if (!E.P) return;
  const espera = $("#recs-espera");
  espera.hidden = !E.fase2;
  if (E.fase2) espera.innerHTML = RC.aviso("info", "Terminando de ler a biblioteca", `As recomendações liberam quando chegarem as tags dos jogos que saíram da loja: ${NF.format(E.fase2[0])} de ${NF.format(E.fase2[1])}. Enquanto isso, dá para olhar o perfil.`, "hourglass");
  const pR = $("#painel-recs"), pD = $("#painel-desejos");
  if (!E.cand) {
    $("#contagem-recs").textContent = "";
    $("#contagem-desejos").textContent = "";
    pR.innerHTML = E.fase2 ? vazio("wand", "Quase lá", "As recomendações saem assim que o perfil terminar de carregar.")
      : `<div aria-busy="true">${vazio("wand", "Gerando recomendações", "Leva alguns segundos.")}</div>`;
    if (!E.fase2 && !E.gerando && !E.falhou && location.hash === "#recomendacoes") gerarRecomendacoes();
    pD.innerHTML = vazio("bookmark", "Nada analisado ainda", "Os jogos da sua lista de desejos aparecem aqui depois de gerar as recomendações.");
    return;
  }
  const maxAf = Math.max(1e-9, ...E.cand.map((c) => c.af));
  const passa = (c) => { const n = c.pos + c.neg; return n >= cfg.minimo && n > 0 && c.pos / n >= cfg.positivas; };
  const ordenar = (l) => ajustarPopularidade(l.map((c) => ({ c, s: pontuar(c) }))).sort((a, b) => b.s - a.s).map((x) => x.c);

  const recs = ordenar(E.cand.filter(passa)).slice(0, cfg.qtd);
  const desejos = ordenar(E.cand.filter((c) => c.wish));
  $("#contagem-recs").textContent = recs.length || "";
  $("#contagem-desejos").textContent = desejos.length || "";

  pR.innerHTML = recs.length
    ? `<div class="rj-grade">${recs.map((c, i) => cartaoRec(c, maxAf, i)).join("")}</div>`
    : RC.vazio("filter-off", "Nenhum jogo passou nos filtros", "Baixe o mínimo de avaliações ou de avaliações positivas nos filtros.");
  pD.innerHTML = desejos.length
    ? `<p class="pequeno texto-2">Sua lista de desejos ordenada pelo quanto combina com você. Os filtros não se aplicam aqui.</p><div class="rj-grade">${desejos.map((c, i) => cartaoRec(c, maxAf, i)).join("")}</div>`
    : vazio("bookmark", "Lista de desejos vazia ou privada", "Para usar, deixe a lista de desejos pública nas configurações de privacidade da Steam.");
}

// ------------------------------------------------------------ continuações (Wikidata)
async function esperarTarefa(id, aoProgredir) {
  for (;;) {
    await new Promise((r) => setTimeout(r, 500));
    const r = await fetch("../api/tarefa?id=" + encodeURIComponent(id)).then((x) => x.json());
    if (r.estado === "pronta") return r.resultado;
    if (r.estado === "erro" || r.erro) throw new Error(r.erro || "A tarefa falhou.");
    aoProgredir?.(r.mensagem);
  }
}

async function renderCont() {
  const painel = $("#painel-cont"), prog = $("#progresso-cont"), erro = $("#erro-cont");
  if (!E.steamid) { painel.innerHTML = vazio("device-gamepad-2", "Nenhum perfil carregado", "Carregue um perfil da Steam na aba Perfil."); return; }
  if (!E.cont || E.cont.steamid !== E.steamid) {
    if (E.contCarregando) return;
    E.contCarregando = true; erro.hidden = true; painel.innerHTML = "";
    mostrarProgresso(prog, "Procurando as séries dos seus jogos no Wikidata");
    try {
      const { tarefa } = await api("/api/continuacoes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ steamid: E.steamid }) });
      E.cont = { steamid: E.steamid, ...(await esperarTarefa(tarefa, (m) => m && mostrarProgresso(prog, m))) };
    } catch (e) { mostrarErro(erro, "Não deu para buscar as continuações", e.message); return; }
    finally { E.contCarregando = false; prog.hidden = true; }
  }
  const C = E.cont;
  const meta = (c) => {
    const n = c.pos + c.neg;
    const quando = c.lancado ? (c.data || "").slice(0, 4) : c.data ? `Previsto para ${new Date(c.data + "T12:00:00").toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric" })}` : "Sem data";
    const pos = c.depoisDe ? ` · depois de ${esc(c.depoisDe)}` : c.antesDe ? ` · vem antes de ${esc(c.antesDe)}` : "";
    return `${quando}${pos}${c.serie ? `<span class="rc-porque">${esc(c.serie)}${n ? `, ${NFC.format(n)} avaliações` : ""}</span>` : ""}`;
  };
  const nota = (c) => { const n = c.pos + c.neg; return n ? `<span class="cartao-midia-nota">${ico("thumb-up")} ${pct(c.pos / n)}</span>` : ""; };
  const bloco = (titulo, L, txt) => `<section class="rc-secao"><div class="rc-secao-cabeca"><h2>${titulo} <span class="aba-contagem">${L.length}</span></h2></div>${L.length
    ? `<div class="grade-auto grade-midia rc-capas">${L.map((c) => cartaoJogo(c.id, c.nome, nota(c), "", meta(c), null)).join("")}</div>`
    : `<p class="texto-2">${txt}</p>`}</section>`;
  painel.innerHTML = `<p class="pequeno texto-2">${NF.format(C.series)} ${C.series === 1 ? "série encontrada" : "séries encontradas"} entre os seus jogos. Só entram jogos que estão na Steam.</p>`
    + bloco("Já lançados", C.lancados, "Nada pendente nas séries dos seus jogos.")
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
      document.getElementById(b.getAttribute("aria-controls")).hidden = !sel;
    }
  });
}

// ------------------------------------------------------------ ligações
function ligar() {
  rotear();
  window.addEventListener("hashchange", rotear);
  $$('[role="tablist"]').forEach(ligarAbas);

  $("#botao-carregar").addEventListener("click", () => carregarPerfil());
  $("#campo-perfil").addEventListener("keydown", (e) => { if (e.key === "Enter") carregarPerfil(); });
  $("#botao-atualizar").addEventListener("click", () => carregarPerfil(true));
  $("#botao-trocar").addEventListener("click", () => { $("#sem-perfil").hidden = false; $("#campo-perfil").focus(); $("#campo-perfil").select(); });

  // Filtros
  $$('input[name="pop"]').forEach((r) => { r.checked = r.value === cfg.pop; r.addEventListener("change", () => { cfg.pop = r.value; salvarCfg(); renderRecs(); }); });
  const fp = $("#filtro-positivas"), fm = $("#filtro-minimo");
  fp.value = String(cfg.positivas); fm.value = String(cfg.minimo);
  fp.addEventListener("change", () => { cfg.positivas = Number(fp.value); salvarCfg(); renderRecs(); });
  fm.addEventListener("change", () => { cfg.minimo = Number(fm.value); salvarCfg(); renderRecs(); });

  // Configurações do projeto
  for (const nome of ["qtd", "analise"]) {
    $$(`input[name="${nome}"]`).forEach((r) => {
      r.checked = Number(r.value) === cfg[nome];
      r.addEventListener("change", () => { cfg[nome] = Number(r.value); salvarCfg(); if (nome === "analise") E.cand = null; renderRecs(); });
    });
  }
  const fecharConfig = () => { $("#config").hidden = true; $('[data-od-alternar="config"]').setAttribute("aria-expanded", "false"); };
  $("#botao-familia").addEventListener("click", async () => {
    fecharConfig();
    if (!E.steamid) { mostrarErro($("#erro-perfil"), "Carregue o perfil primeiro", "Os jogos do Steam Family ficam guardados junto com o perfil."); location.hash = "#perfil"; return; }
    try { const d = await api(`/api/familia?steamid=${E.steamid}`); $("#campo-familia").value = d.ids.map((i) => `https://store.steampowered.com/app/${i}/`).join("\n"); } catch { /* segue vazio */ }
    OpenDesign.abrirDialogo("dlg-familia");
  });
  $("#salvar-familia").addEventListener("click", async () => {
    const b = $("#salvar-familia"); ocupar(b, true, "Salvando...");
    try {
      const r = await fetch("../api/jogos/familia", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ steamid: E.steamid, texto: $("#campo-familia").value }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.erro || "Não deu para salvar.");
      OpenDesign.fecharDialogo("dlg-familia");
      OpenDesign.toast({ texto: `${d.ids.length} ${d.ids.length === 1 ? "jogo salvo" : "jogos salvos"}. Recarregando o perfil.` });
      carregarPerfil(true);
    } catch (e) { $("#ajuda-familia").textContent = e.message; $("#ajuda-familia").dataset.tipo = "erro"; }
    finally { ocupar(b, false); }
  });
  /* Sair do perfil: esquece o último perfil (não abre mais sozinho) e volta à tela de entrada. */
  $("#botao-sair").addEventListener("click", () => {
    cfg.ultimo = ""; salvarCfg();
    $("#campo-perfil").value = "";
    fecharConfig();
    sairDoPerfil();
  });
  $$("[data-abrir-gosto]").forEach((b) => b.addEventListener("click", () => { fecharConfig(); OpenDesign.abrirDialogo("dlg-gosto"); }));
  $$("[data-fechar-gosto]").forEach((b) => b.addEventListener("click", () => OpenDesign.fecharDialogo("dlg-gosto")));

  /* números da explicação, tirados do gosto.js para a página e o código não divergirem */
  $$("[data-const]").forEach((el) => { el.textContent = NF.format(Math.round({ minimo: PESO_MINIMO, bonus: BONUS_MAX, ausente: PESO_AUSENTE, generica: PESO_GENERICA }[el.dataset.const] * 100)); });

  $("#campo-perfil").value = cfg.ultimo || "";
  renderRecs();
  verificarChave().then((tem) => { if (tem && cfg.ultimo) carregarPerfil(); });
}

ligar();
