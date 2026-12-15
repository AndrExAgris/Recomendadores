"use strict";
/* Jogos (Recomendadores): lógica da página, a mesma do recomendador Steam antigo.
   Conversa só com o servidor (src/rotas/jogos.js), que chama a Steam, o SteamSpy e o Wikidata. */
(() => {

/* Ícones Tabler 3.50.0 (MIT), traço, embutidos: só os que a página usa */
const ICO = {"users-group":"<path d=\"M10 13a2 2 0 1 0 4 0a2 2 0 0 0 -4 0\"/><path d=\"M8 21v-1a2 2 0 0 1 2 -2h4a2 2 0 0 1 2 2v1\"/><path d=\"M15 5a2 2 0 1 0 4 0a2 2 0 0 0 -4 0\"/><path d=\"M17 10h2a2 2 0 0 1 2 2v1\"/><path d=\"M5 5a2 2 0 1 0 4 0a2 2 0 0 0 -4 0\"/><path d=\"M3 13v-1a2 2 0 0 1 2 -2h2\"/>",
  "wand":"<path d=\"M6 21l15 -15l-3 -3l-15 15l3 3\"/><path d=\"M15 6l3 3\"/><path d=\"M9 3a2 2 0 0 0 2 2a2 2 0 0 0 -2 2a2 2 0 0 0 -2 -2a2 2 0 0 0 2 -2\"/><path d=\"M19 13a2 2 0 0 0 2 2a2 2 0 0 0 -2 2a2 2 0 0 0 -2 -2a2 2 0 0 0 2 -2\"/>",
  "bookmark":"<path d=\"M18 7v14l-6 -4l-6 4v-14a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4\"/>",
  "circle-check":"<path d=\"M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0\"/><path d=\"M9 12l2 2l4 -4\"/>",
  "circle-x":"<path d=\"M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0\"/><path d=\"M10 10l4 4m0 -4l-4 4\"/>",
  "clock":"<path d=\"M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0\"/><path d=\"M12 7v5l3 3\"/>",
  "device-gamepad":"<path d=\"M2 8a2 2 0 0 1 2 -2h16a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-16a2 2 0 0 1 -2 -2l0 -8\"/><path d=\"M6 12h4m-2 -2v4\"/><path d=\"M15 11l0 .01\"/><path d=\"M18 13l0 .01\"/>",
  "device-gamepad-2":"<path d=\"M12 5h3.5a5 5 0 0 1 0 10h-5.5l-4.015 4.227a2.3 2.3 0 0 1 -3.923 -2.035l1.634 -8.173a5 5 0 0 1 4.904 -4.019h3.4\"/><path d=\"M14 15l4.07 4.284a2.3 2.3 0 0 0 3.925 -2.023l-1.6 -8.232\"/><path d=\"M8 9v2\"/><path d=\"M7 10h2\"/><path d=\"M14 10h2\"/>",
  "filter-off":"<path d=\"M8 4h12v2.172a2 2 0 0 1 -.586 1.414l-3.914 3.914m-.5 3.5v4l-6 2v-8.5l-4.48 -4.928a2 2 0 0 1 -.52 -1.345v-2.227\"/><path d=\"M3 3l18 18\"/>",
  "heart":"<path d=\"M19.5 12.572l-7.5 7.428l-7.5 -7.428a5 5 0 1 1 7.5 -6.566a5 5 0 1 1 7.5 6.572\"/>",
  "help-circle":"<path d=\"M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0\"/><path d=\"M12 16v.01\"/><path d=\"M12 13a2 2 0 0 0 .914 -3.782a1.98 1.98 0 0 0 -2.414 .483\"/>",
  "hourglass":"<path d=\"M6.5 7h11\"/><path d=\"M6.5 17h11\"/><path d=\"M6 20v-2a6 6 0 1 1 12 0v2a1 1 0 0 1 -1 1h-10a1 1 0 0 1 -1 -1\"/><path d=\"M6 4v2a6 6 0 1 0 12 0v-2a1 1 0 0 0 -1 -1h-10a1 1 0 0 0 -1 1\"/>",
  "loader-2":"<path d=\"M12 3a9 9 0 1 0 9 9\"/>",
  "minus":"<path d=\"M5 12l14 0\"/>",
  "percentage":"<path d=\"M16 17a1 1 0 1 0 2 0a1 1 0 1 0 -2 0\"/><path d=\"M6 7a1 1 0 1 0 2 0a1 1 0 1 0 -2 0\"/><path d=\"M6 18l12 -12\"/>",
  "refresh":"<path d=\"M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4\"/><path d=\"M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4\"/>",
  "thumb-down":"<path d=\"M7 13v-8a1 1 0 0 0 -1 -1h-2a1 1 0 0 0 -1 1v7a1 1 0 0 0 1 1h3a4 4 0 0 1 4 4v1a2 2 0 0 0 4 0v-5h3a2 2 0 0 0 2 -2l-1 -5a2 3 0 0 0 -2 -2h-7a3 3 0 0 0 -3 3\"/>",
  "thumb-up":"<path d=\"M7 11v8a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1v-7a1 1 0 0 1 1 -1h3a4 4 0 0 0 4 -4v-1a2 2 0 0 1 4 0v5h3a2 2 0 0 1 2 2l-1 5a2 3 0 0 1 -2 2h-7a3 3 0 0 1 -3 -3\"/>",
  "trophy":"<path d=\"M8 21l8 0\"/><path d=\"M12 17l0 4\"/><path d=\"M7 4l10 0\"/><path d=\"M17 4v8a5 5 0 0 1 -10 0v-8\"/><path d=\"M3 9a2 2 0 1 0 4 0a2 2 0 1 0 -4 0\"/><path d=\"M17 9a2 2 0 1 0 4 0a2 2 0 1 0 -4 0\"/>"};
const ico = (n, extra = "") => `<svg class="icone${extra ? " " + extra : ""}" viewBox="0 0 24 24" aria-hidden="true">${ICO[n] || ICO["help-circle"] || ""}</svg>`;


// ------------------------------------------------------------ utilidades
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const NF = new Intl.NumberFormat("pt-BR");
const NF1 = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const NFC = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct = x => `${NF.format(Math.round(x * 100))}%`;

/* Jogo do Steam Family sem tempo informado pela Steam: "sem registro" em vez de 0 min. */
const tempoJogo = j => j.familia && !j.min ? "sem registro" : horas(j.min);

function horas(min) {
  if (!min) return "0 min";
  if (min < 60) return `${min} min`;
  const h = min / 60;
  return h < 10 ? `${NF1.format(h)} h` : `${NF.format(Math.round(h))} h`;
}

const loja = id => `https://store.steampowered.com/app/${id}/`;
const CDN = "https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/";
const urlIcone = j => j.icone ? `https://media.steampowered.com/steamcommunity/public/images/apps/${j.id}/${j.icone}.jpg` : "";
const imgCapa = id => `<img alt="" loading="lazy" src="${CDN}${id}/library_600x900.jpg" data-alt="${CDN}${id}/header.jpg" onerror="capaFalhou(this)">`;
window.capaFalhou = img => {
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
// ativo(): enquanto devolver true, continua; quando o perfil muda, os trabalhadores param.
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
  steamid: null, resumo: null, jogos: [], P: null,
  wish: new Set(), avisoWish: "", cand: null,
  carregando: false, gerando: false, fase2: null,
  geracao: 0,   // aumenta a cada perfil carregado; cargas antigas param ao ver o número mudar
};

// ------------------------------------------------------------ modelo de gosto
// Tags que aparecem em quase tudo e dizem pouco sobre gosto: pesam menos e não puxam candidatos.
const GENERICAS = new Set([
  "Singleplayer", "Indie", "Casual", "Action", "Adventure", "2D", "3D", "Atmospheric",
  "Great Soundtrack", "Colorful", "Cute", "Funny", "Family Friendly", "Multiplayer",
  "Early Access", "Free to Play", "Controller", "Stylized", "Beautiful", "Cartoony",
]);
const PESO_GENERICA = 0.3;
// Jogos idle ficam abertos sozinhos: o tempo deles diz menos.
const IDLE = new Set(["Idler", "Clicker", "Incremental"]);
const RUIDO = /soundtrack|\bost\b|\bdemo\b|playtest|dedicated server|\bsdk\b|artbook/i;

function vetorTags(tags) {
  const ent = Object.entries(tags || {}).sort((a, b) => b[1] - a[1]).slice(0, 20);
  if (!ent.length) return null;
  const max = ent[0][1] || 1;
  const v = {};
  for (const [t, n] of ent) v[t] = Math.sqrt(n / max) * (GENERICAS.has(t) ? PESO_GENERICA : 1);
  return v;
}

/* Gosto de -1 (não curtiu) a 1 (adorou). Três sinais, nesta ordem de peso:
   1. horas totais (50%): 1 h é neutro, 200 h ou mais é o máximo;
   2. tempo comparado com a mediana de quem jogou, do SteamSpy (30%);
   3. conquistas (20%), sem contar as que 60% ou mais dos jogadores têm,
      porque muitas saem só de abrir o jogo.
   Se um sinal falta (sem mediana ainda, sem conquistas relevantes), os outros
   dividem o peso dele. */
const PESOS = { horas: 0.5, mediana: 0.3, conquistas: 0.2 };

/* Jogo do Steam Family sem tempo registrado (a Steam só mostra o tempo dos emprestados jogados nas
   últimas duas semanas): o gosto sai só das conquistas, e sem conquistas ele não conta. */
function gostoSoConquistas(j) {
  const c = j.conq;
  if (!c?.tem || !c.total) return null;
  const feitas = c.lista.filter(x => x.f);
  j.feitas = feitas.length;
  if (!feitas.length) return null;
  const comp = feitas.length / c.lista.length;
  const g = comp >= 1 ? 1 : clamp(-0.2 + 1.2 * comp, -0.2, 1);
  return { g, motivo: `pelo Steam Family, ${pct(comp)} das conquistas (sem tempo de jogo registrado)`, provisorio: false };
}
const CONQUISTA_TRIVIAL = 60;

function calcularGosto(j) {
  const min = j.min;
  if (!min && j.familia) return gostoSoConquistas(j);
  if (!min) return null;
  const idle = Object.keys(j.tags || {}).some(t => IDLE.has(t));
  const ref = j.spy ? (j.spy.mediana || j.spy.media || 0) : 0;

  let horasS = clamp(Math.log2(min / 60) / 7.6, -1, 1);
  let medS = null, relX = null;
  if (ref > 0) {
    relX = min / Math.max(ref, 20);
    medS = clamp((Math.log2(relX) + 1) / 3, -1, 1);   // metade da mediana = 0; 4x = 1
  }
  if (min < 10 && (ref === 0 || ref > 60)) horasS = Math.min(horasS, -0.6);
  if (idle) {
    horasS = Math.min(horasS, 0.4);
    if (medS != null) medS = Math.min(medS, 0.4);
  }

  let conqS = null, comp = null, rara = null;
  const c = j.conq;
  if (c?.tem && c.total) {
    j.feitas = c.lista.filter(x => x.f).length;
    const relevantes = c.lista.filter(x => x.p == null || x.p < CONQUISTA_TRIVIAL);
    if (relevantes.length) {
      const feitas = relevantes.filter(x => x.f);
      comp = feitas.length / relevantes.length;
      const ps = feitas.map(x => x.p).filter(p => p != null);
      rara = ps.length ? Math.min(...ps) : null;
      const prof = rara == null ? 0 : clamp((50 - rara) / 40, 0, 1);
      conqS = comp >= 1 ? 1 : clamp(0.6 * comp + 0.4 * prof, 0, 1);
      // Com 5 ou mais conquistas relevantes e menos de 10% feitas, conta contra (até -0,5).
      if (relevantes.length >= 5 && comp < 0.1) conqS = -0.5 * (1 - comp / 0.1);
    }
  }

  const partes = [[horasS, PESOS.horas], [medS, PESOS.mediana], [conqS, PESOS.conquistas]].filter(([v]) => v != null);
  const soma = partes.reduce((s, [, w]) => s + w, 0);
  const g = partes.reduce((s, [v, w]) => s + v * w, 0) / soma;

  const motivo = [`${horas(min)} jogadas`];
  if (relX != null) motivo.push(relX < 0.1 ? "menos de 0,1× a mediana" : `${NF1.format(relX)}× a mediana`);
  if (comp != null) motivo.push(`${pct(comp)} das conquistas relevantes`);
  if (rara != null && rara < 20 && comp < 1) motivo.push(`uma conquista de ${NF1.format(rara)}% dos jogadores`);
  if (idle) motivo.push("jogo idle, o tempo pesa menos");
  return { g, motivo: motivo.join(", "), provisorio: ref === 0 && !j.spyFeito };
}

function rotuloGosto(g) {
  if (g == null) return { txt: "Sem dados", cor: "", icone: "help-circle" };
  if (g >= 0.7) return { txt: "Adorou", cor: "secundaria", icone: "heart" };
  if (g >= 0.15) return { txt: "Gostou", cor: "secundaria", icone: "thumb-up" };
  if (g > -0.2) return { txt: "Neutro", cor: "", icone: "minus" };
  return { txt: "Não curtiu", cor: "erro", icone: "thumb-down" };
}

// Soma as tags de cada jogo jogado, pesadas pelo gosto. Desgosto pesa metade (é um sinal mais ruidoso).
function montarPerfilTags(jogos) {
  const P = {};
  for (const j of jogos) {
    if (!j.gosto || !j.vet) continue;
    const g = j.gosto.g;
    const ga = g >= 0 ? g : g * 0.5;
    const peso = 0.6 + 0.4 * Math.min(1, Math.log10(1 + j.min / 60) / 2);
    for (const [t, w] of Object.entries(j.vet)) P[t] = (P[t] || 0) + ga * w * peso;
  }
  const max = Math.max(1e-9, ...Object.values(P).map(Math.abs));
  for (const t in P) P[t] /= max;
  return P;
}

function afinidade(P, vet) {
  if (!vet) return 0;
  let s = 0, n = 0;
  for (const [t, w] of Object.entries(vet)) { s += (P[t] || 0) * w; n += w; }
  return n ? s / n : 0;
}

function porque(P, vet, k = 3) {
  return Object.entries(vet || {})
    .map(([t, w]) => [t, (P[t] || 0) * w])
    .filter(([t, v]) => v > 0 && !GENERICAS.has(t))
    .sort((a, b) => b[1] - a[1]).slice(0, k).map(x => x[0]);
}

// Limite inferior de Wilson: nota que desconfia de poucas avaliações.
function wilson(pos, neg, z = 1.64) {
  const n = pos + neg;
  if (!n) return 0;
  const p = pos / n, z2 = z * z;
  return (p + z2 / (2 * n) - z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / (1 + z2 / n);
}

function pontuar(c) {
  const q = wilson(c.pos, c.neg);
  return Math.max(c.af, 0) * (0.35 + 0.65 * q);
}

/* Ajuste de popularidade comum a todas as mídias (mesma conta de src/motor/popularidade.js): mede, entre os
   candidatos, quanto a pontuação cresce com o log das avaliações e tira parte dessa vantagem.
   Mais conhecidos: nada; Equilibrado: metade; Menos conhecidos: tudo. Multiplicativo (sobre o log da pontuação). */
const NIVEIS_POP = { conhecidos: 1, equilibrado: 0.5, menos: 0 };
function ajustarPopularidade(itens) {
  const k = NIVEIS_POP[cfg.pop] ?? 0.5;
  const pts = itens.filter(x => x.s > 0).map(x => ({ x, a: Math.log10(1 + x.c.pos + x.c.neg), b: Math.log(x.s) }));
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
  el.innerHTML = `<div class="progresso-grupo" aria-live="polite">
    <div class="progresso-legenda"><span>${esc(texto)}</span><span>${total ? `${NF.format(feito)} / ${NF.format(total)}` : ""}</span></div>
    ${total ? `<progress class="progresso" value="${feito}" max="${total}"></progress>` : `<progress class="progresso"></progress>`}
  </div>`;
}

function mostrarErro(el, titulo, msg) {
  el.hidden = false;
  el.innerHTML = `<div class="aviso" data-tipo="erro" role="alert">${ico("circle-x")}<div><p class="aviso-titulo">${esc(titulo)}</p><p>${esc(msg)}</p></div></div>`;
}

function vazio(icone, titulo, texto) {
  return `<div class="vazio">${ico(icone)}<strong>${esc(titulo)}</strong><span class="pequeno">${esc(texto)}</span></div>`;
}

function ocupar(botao, ocupado, textoOcupado) {
  if (!botao.dataset.original) botao.dataset.original = botao.innerHTML;
  botao.setAttribute("aria-disabled", ocupado ? "true" : "false");
  botao.disabled = ocupado;
  botao.innerHTML = ocupado
    ? `${ico("loader-2", "girando")} ${esc(textoOcupado)}`
    : botao.dataset.original;
}

const celulaJogo = j => `<div class="rs-jogo">${j.icone ? `<img alt="" loading="lazy" src="${urlIcone(j)}" onerror="this.replaceWith(Object.assign(document.createElement('span'), {className: 'rs-jogo-sem-icone'}))">` : '<span class="rs-jogo-sem-icone"></span>'}<a href="${loja(j.id)}" target="_blank" rel="noopener">${esc(j.nome)}</a></div>`;

function celulaConq(j) {
  if (!j.conq?.tem) return `<span class="texto-2">n/d</span>`;
  const f = j.feitas, t = j.conq.total;
  return `<div class="progresso-grupo rs-conq"><div class="progresso-legenda"><span>${NF.format(f)} / ${NF.format(t)}</span><span>${pct(f / t)}</span></div><progress class="progresso" value="${f}" max="${t}"></progress></div>`;
}

function etiquetaGosto(j) {
  const r = rotuloGosto(j.gosto?.g);
  return `<span class="etiqueta"${r.cor ? ` data-cor="${r.cor}"` : ""}>${ico(r.icone)} ${r.txt}</span>`;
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
    <span class="cartao-midia-meta">${meta}${porqueLista?.length ? `<span class="rs-porque">${esc(porqueLista.join(", "))}</span>` : ""}</span>
  </a>`;
}

// ------------------------------------------------------------ navegação
const VISTAS = ["perfil", "recomendacoes", "continuacoes"];
function rotear() {
  const h = location.hash.slice(1);
  if (h && !VISTAS.includes(h)) return;            // âncoras internas, como #conteudo
  const v = h || "perfil";
  $$("[data-vista-painel]").forEach(s => { s.hidden = s.dataset.vistaPainel !== v; });
  if (v === "recomendacoes") renderRecs();
  if (v === "continuacoes") renderCont();
  $$(".topo-site .aba").forEach(a => {
    if (a.dataset.vista === v) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
}

// ------------------------------------------------------------ chave da API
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
    // Fase 1: só a Steam, que é rápida. Depois disso o perfil já aparece.
    mostrarProgresso(prog, "Achando o perfil");
    const { steamid } = await api(`/api/resolver?entrada=${encodeURIComponent(entrada)}`);
    const resumo = await api(`/api/resumo?steamid=${steamid}`);
    if (!resumo.publico) throw new Error("Esse perfil é privado. Deixe o perfil e os detalhes de jogos como Público em Editar perfil > Configurações de privacidade.");

    mostrarProgresso(prog, "Lendo a biblioteca");
    const { jogos } = await api(`/api/jogos?steamid=${steamid}${f}`);
    if (!jogos.length) throw new Error("A biblioteca veio vazia. Confira se \"Detalhes de jogos\" está como Público.");

    mostrarProgresso(prog, "Lendo tags e avaliações na loja");
    const itens = await buscarItens(jogos.map(j => j.id), ativo);
    for (const j of jogos) j.tags = itens[j.id]?.tags || {};

    const jogados = jogos.filter(j => j.min > 0 || j.familia);
    const rc = await emLotes(jogados, 8,
      j => api(`/api/conquistas?steamid=${steamid}&appid=${j.id}${f}`),
      (a, t) => mostrarProgresso(prog, "Lendo as conquistas", a, t), ativo);
    if (!ativo()) return;
    const privado = rc.find(r => r?.erroLote && /privad/i.test(r.erroLote));
    if (privado) throw new Error(privado.erroLote);
    jogados.forEach((j, i) => { j.conq = rc[i]?.erroLote ? null : rc[i]; });

    for (const j of jogos) { j.vet = vetorTags(j.tags); j.gosto = calcularGosto(j); }
    Object.assign(E, { steamid, resumo, jogos, P: montarPerfilTags(jogos), cand: null, falhou: false, wish: new Set(), avisoWish: "" });
    cfg.ultimo = entrada; salvarCfg();
    prog.hidden = true;
    E.fase2 = [0, jogados.length];
    renderPerfil();
    renderRecs();

    api(`/api/wishlist?steamid=${steamid}${f}`).then(d => {
      if (!ativo()) return;
      E.wish = new Set(d.ids || []);
      E.avisoWish = d.aviso || "";
      renderMetricas();
    }).catch(() => {});

    // Em segundo plano: jogos jogados pelo Steam Family (conquistas em versões que não estão na biblioteca).
    lerInferidos(steamid, ativo, f);

    // Fase 2, em segundo plano: tempo médio no SteamSpy (1 pedido por segundo).
    lerMedianas(jogados, ativo);
  } catch (e) {
    prog.hidden = true;
    mostrarErro(erro, "Não deu para carregar o perfil", e.message);
  } finally {
    E.carregando = false;
    ocupar($("#botao-carregar"), false);
    ocupar($("#botao-atualizar"), false);
  }
}

/* Steam Family inferido: jogo fora da biblioteca com pelo menos uma conquista conta como jogado. */
async function lerInferidos(steamid, ativo, f) {
  let d;
  try { d = await api(`/api/inferidos?steamid=${steamid}${f}`); } catch { return; }
  if (!ativo() || !d.jogos?.length) return;
  const ja = new Set(E.jogos.map(j => j.id));
  const novos = d.jogos.filter(j => !ja.has(j.id));
  if (!novos.length) return;
  const itens = await buscarItens(novos.map(j => j.id), ativo);
  for (const j of novos) {
    j.tags = itens[j.id]?.tags || {};
    try { j.conq = await api(`/api/conquistas?steamid=${steamid}&appid=${j.id}`); } catch { j.conq = null; }
    j.vet = vetorTags(j.tags);
    j.gosto = calcularGosto(j);
  }
  if (!ativo()) return;
  E.jogos.push(...novos);
  E.P = montarPerfilTags(E.jogos);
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

async function lerMedianas(jogados, ativo) {
  // Os mais jogados primeiro: são os que mais pesam no seu gosto.
  const ordem = [...jogados].sort((a, b) => b.min - a.min);
  let ultimoDesenho = 0;
  await emLotes(ordem, 3, async j => {
    try {
      const s = await api(`/api/spy?appid=${j.id}`);
      j.spy = s;
      if (!Object.keys(j.tags).length && s.tags) { j.tags = s.tags; j.vet = vetorTags(s.tags); }
    } finally {
      j.spyFeito = true;
      j.gosto = calcularGosto(j);
    }
  }, (a, t) => {
    if (!ativo()) return;
    E.fase2 = [a, t];
    if (Date.now() - ultimoDesenho > 3000 || a === t) {
      ultimoDesenho = Date.now();
      E.P = montarPerfilTags(E.jogos);
      renderGostoTudo();
    }
  }, ativo);
  if (!ativo()) return;
  E.fase2 = null;
  E.P = montarPerfilTags(E.jogos);
  renderGostoTudo();
  renderRecs();
}

// Redesenha o que depende do gosto, sem mexer na aba aberta.
function renderGostoTudo() {
  renderAvisoFase2();
  renderJogados();
  renderGosto();
  renderNunca();
  renderTags();
  renderRecs();
}

function renderAvisoFase2() {
  const el = $("#aviso-fase2");
  if (!el) return;
  if (!E.fase2) { el.hidden = true; return; }
  el.hidden = false;
  const [a, t] = E.fase2;
  el.innerHTML = `<div class="progresso-grupo" aria-live="polite"><div class="progresso-legenda"><span>Ajustando o gosto com o tempo médio de cada jogo</span><span>${NF.format(a)} / ${NF.format(t)}</span></div><progress class="progresso" value="${a}" max="${t}"></progress></div>`;
}

// ------------------------------------------------------------ desenhar perfil
function renderPerfil() {
  const r = E.resumo;
  $("#perfil-avatar").src = r.avatar;
  $("#perfil-nome").textContent = r.nome;
  $("#perfil-link").href = r.link;
  $("#conteudo-perfil").hidden = false;
  renderAvisoFase2();
  renderMetricas();
  renderJogados();
  renderGosto();
  renderQuase();
  renderNunca();
  renderTags();
}

function metrica(icone, rotulo, valor, extra) {
  return `<div class="metrica"><span class="metrica-rotulo">${ico(icone)} ${rotulo}</span><span class="metrica-valor">${valor}</span>${extra ? `<span class="metrica-variacao">${extra}</span>` : ""}</div>`;
}

function renderMetricas() {
  const js = E.jogos;
  const jogados = js.filter(j => j.min > 0);
  const totalMin = js.reduce((s, j) => s + j.min, 0);
  const comConq = jogados.filter(j => j.conq?.tem);
  const iniciados = comConq.filter(j => j.feitas > 0);
  const perfeitos = comConq.filter(j => j.feitas === j.conq.total);
  const media = iniciados.length ? iniciados.reduce((s, j) => s + j.feitas / j.conq.total, 0) / iniciados.length : null;
  const nunca = js.length - jogados.length;

  const nFam = js.filter(j => j.familia).length;
  let html = metrica("device-gamepad", "Jogos", NF.format(js.length), `${NF.format(nunca)} nunca jogados${nFam ? `, ${NF.format(nFam)} pelo Steam Family` : ""}`)
    + metrica("clock", "Tempo de jogo", horas(totalMin).replace(" h", "<small>h</small>"), `em ${NF.format(jogados.length)} jogos`)
    + metrica("trophy", "Jogos com 100%", NF.format(perfeitos.length), `de ${NF.format(comConq.length)} com conquistas`)
    + metrica("percentage", "Conclusão média", media == null ? "n/d" : pct(media), "nos jogos com alguma conquista");
  if (E.wish.size) html += metrica("bookmark", "Lista de desejos", NF.format(E.wish.size), "jogos");
  else if (E.avisoWish) html += metrica("bookmark", "Lista de desejos", "n/d", esc(E.avisoWish));
  $("#perfil-metricas").innerHTML = html;
}

function renderJogados() {
  const lista = E.jogos.filter(j => j.min > 0).sort((a, b) => b.min - a.min).slice(0, 40);
  $("#painel-jogados").innerHTML = lista.length
    ? tabela([["Jogo"], ["Tempo", 1], ["Conquistas"], ["Gosto"]], lista.map(j =>
        `<tr><td>${celulaJogo(j)}</td><td class="numero">${tempoJogo(j)}</td><td>${celulaConq(j)}</td><td>${etiquetaGosto(j)}</td></tr>`))
    : vazio("device-gamepad-2", "Nenhum jogo jogado", "A biblioteca não tem tempo de jogo registrado.");
}

function renderGosto() {
  const lista = E.jogos.filter(j => j.gosto).sort((a, b) => b.gosto.g - a.gosto.g);
  $("#painel-gosto").innerHTML = `<p class="pequeno texto-2">Pesa primeiro as horas totais, depois o tempo comparado com a mediana de quem jogou e por último as conquistas (sem as que quase todo mundo tem). Jogos com tempo zero ficam de fora.</p>`
    + tabela([["Jogo"], ["Gosto"], ["Por quê"], ["Tempo", 1]], lista.map(j =>
        `<tr><td>${celulaJogo(j)}</td><td>${etiquetaGosto(j)}</td><td class="rs-motivo">${esc(j.gosto.motivo)}</td><td class="numero">${tempoJogo(j)}</td></tr>`));
}

function renderQuase() {
  const lista = E.jogos
    .filter(j => j.conq?.tem && j.feitas / j.conq.total >= 0.5 && j.feitas < j.conq.total)
    .sort((a, b) => b.feitas / b.conq.total - a.feitas / a.conq.total);
  $("#contagem-quase").textContent = lista.length || "";
  $("#painel-quase").innerHTML = lista.length
    ? tabela([["Jogo"], ["Conquistas"], ["Faltam", 1], ["Mais fácil que falta", 1]], lista.map(j => {
        const faltam = j.conq.lista.filter(x => !x.f);
        const ps = faltam.map(x => x.p).filter(p => p != null);
        const facil = ps.length ? `${NF1.format(Math.max(...ps))}% dos jogadores` : "n/d";
        return `<tr><td>${celulaJogo(j)}</td><td>${celulaConq(j)}</td><td class="numero">${NF.format(faltam.length)}</td><td class="numero">${facil}</td></tr>`;
      }))
    : vazio("trophy", "Nada pela metade", "Nenhum jogo está entre 50% e 99% das conquistas.");
}

function renderNunca() {
  const el = $("#painel-nunca");
  if (!el || !E.P) return;
  const nunca = E.jogos.filter(j => j.min === 0 && !j.familia);
  $("#contagem-nunca").textContent = nunca.length || "";
  if (!nunca.length) { el.innerHTML = vazio("circle-check", "Você já abriu todos", "Todo jogo da biblioteca tem algum tempo de jogo."); return; }
  const comAf = nunca.map(j => ({ j, af: afinidade(E.P, j.vet) })).sort((a, b) => b.af - a.af);
  const max = Math.max(1e-9, ...comAf.map(x => x.af));
  const aviso = `<p class="pequeno texto-2">Jogos que você tem e nunca abriu, do que mais combina com você para o que menos combina.</p>`;
  el.innerHTML = aviso + `<div class="grade-auto grade-midia">${comAf.map(({ j, af }) =>
    cartaoJogo(j.id, j.nome, "", "", j.vet ? `Combina ${pct(Math.max(af, 0) / max)}` : "Sem tags ainda", porque(E.P, j.vet))
  ).join("")}</div>`;
}

function renderTags() {
  const ent = Object.entries(E.P);
  const bons = ent.filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 15);
  const ruins = ent.filter(([, v]) => v < 0).sort((a, b) => a[1] - b[1]).slice(0, 8);
  // Barras negativas em meter, para a base pintar com a cor de erro.
  const barra = ([t, v]) => `<div class="progresso-grupo"><div class="progresso-legenda"><span>${esc(t)}${GENERICAS.has(t) ? ' <span class="texto-2">(comum)</span>' : ""}</span><span>${NF.format(Math.round(Math.abs(v) * 100))}</span></div>${v >= 0
    ? `<progress class="progresso" value="${v}" max="1"></progress>`
    : `<meter class="progresso" value="${-v}" min="0" max="1" low="0.001" high="0.002" optimum="0"></meter>`}</div>`;
  $("#painel-tags").innerHTML = `<div class="grade-auto rs-tags">
    <div><h3>O que mais combina com você</h3>${bons.length ? bons.map(barra).join("") : '<p class="texto-2">Ainda sem dados.</p>'}</div>
    <div><h3>O que menos combina</h3>${ruins.length ? ruins.map(barra).join("") : '<p class="texto-2">Nenhuma tag ficou negativa.</p>'}</div>
  </div>`;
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
    const topo = Object.entries(E.P).filter(([t, v]) => v > 0 && !GENERICAS.has(t)).sort((a, b) => b[1] - a[1]).slice(0, 10);
    if (!topo.length) throw new Error("Ainda não há jogos jogados o bastante para montar seu gosto.");
    const possuidos = new Set(E.jogos.map(j => j.id));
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
    if (!cand.size && listas.every(l => l?.erroLote)) throw new Error(listas[0].erroLote);

    const escolhidos = [...cand.values()]
      .filter(c => c.pos + c.neg >= 50)
      .map(c => { c.ord = c.pre * (0.35 + 0.65 * wilson(c.pos, c.neg)); return c; })
      .sort((a, b) => b.ord - a.ord)
      .slice(0, cfg.analise);

    if (!E.wish.size) {
      try { const d = await api(`/api/wishlist?steamid=${sid}`); E.wish = new Set(d.ids || []); } catch { /* segue sem */ }
    }
    const ids = new Set(escolhidos.map(c => c.id));
    for (const id of E.wish) {
      if (!possuidos.has(id) && !ids.has(id)) { escolhidos.push({ id, nome: "", pos: 0, neg: 0 }); ids.add(id); }
    }

    // Tags e avaliações de cada candidato: loja da Steam, 50 por pedido.
    const itens = await buscarItens(escolhidos.map(c => c.id), ativo,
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
        pos: temAval ? it.pos : c.pos, neg: temAval ? it.neg : c.neg,
        af: afinidade(E.P, vet), por: porque(E.P, vet), wish: E.wish.has(c.id),
      });
    }
    prog.hidden = true;
    renderRecs();
  } catch (e) {
    prog.hidden = true;
    E.falhou = true;   // não tenta de novo sozinho; "Atualizar dados" no perfil recomeça
    mostrarErro(erro, "Não deu para gerar as recomendações", e.message);
  } finally {
    E.gerando = false;
    renderRecs();
  }
}

function cartaoRec(c, maxAf) {
  const n = c.pos + c.neg;
  const nota = n ? `<span class="cartao-midia-nota">${ico("thumb-up")} ${pct(c.pos / n)}</span>` : "";
  const etq = c.wish ? `<span class="etiqueta" data-cor="secundaria">${ico("bookmark")} Desejado</span>` : "";
  const meta = `Combina ${pct(Math.max(c.af, 0) / maxAf)}, ${NFC.format(n)} avaliações`;
  return cartaoJogo(c.id, c.nome, nota, etq, meta, c.por);
}

function renderRecs() {
  $("#recs-sem-perfil").hidden = !!E.P;
  $("#recs-com-perfil").hidden = !E.P;
  if (!E.P) return;
  const espera = $("#recs-espera");
  espera.hidden = !E.fase2;
  if (E.fase2) {
    espera.innerHTML = `<div class="aviso">${ico("hourglass")}<div><p class="aviso-titulo">Terminando de ler seu perfil</p><p>As recomendações liberam quando o tempo médio de todos os jogos jogados chegar: ${NF.format(E.fase2[0])} de ${NF.format(E.fase2[1])}. Enquanto isso, dá para olhar o perfil.</p></div></div>`;
  }
  const pR = $("#painel-recs"), pD = $("#painel-desejos");
  if (!E.cand) {
    $("#contagem-recs").textContent = "";
    $("#contagem-desejos").textContent = "";
    pR.innerHTML = E.fase2 ? vazio("wand", "Quase lá", "As recomendações saem assim que o perfil terminar de carregar.")
      : `<div class="pilha" aria-busy="true">${vazio("wand", "Gerando recomendações", "Leva alguns segundos.")}</div>`;
    if (!E.fase2 && !E.gerando && !E.falhou && location.hash === "#recomendacoes") gerarRecomendacoes();
    pD.innerHTML = vazio("bookmark", "Nada analisado ainda", "Os jogos da sua lista de desejos aparecem aqui depois de gerar as recomendações.");
    return;
  }
  const maxAf = Math.max(1e-9, ...E.cand.map(c => c.af));
  const passa = c => { const n = c.pos + c.neg; return n >= cfg.minimo && n > 0 && c.pos / n >= cfg.positivas; };
  const ordenar = l => ajustarPopularidade(l.map(c => ({ c, s: pontuar(c) }))).sort((a, b) => b.s - a.s).map(x => x.c);

  const recs = ordenar(E.cand.filter(passa)).slice(0, cfg.qtd);
  const desejos = ordenar(E.cand.filter(c => c.wish));
  $("#contagem-recs").textContent = recs.length || "";
  $("#contagem-desejos").textContent = desejos.length || "";

  pR.innerHTML = recs.length
    ? `<div class="grade-auto grade-midia">${recs.map(c => cartaoRec(c, maxAf)).join("")}</div>`
    : vazio("filter-off", "Nenhum jogo passou nos filtros", "Baixe o mínimo de avaliações ou de avaliações positivas nos filtros ao lado.");
  pD.innerHTML = desejos.length
    ? `<p class="pequeno texto-2">Sua lista de desejos ordenada pelo quanto combina com você. Os filtros não se aplicam aqui.</p><div class="grade-auto grade-midia">${desejos.map(c => cartaoRec(c, maxAf)).join("")}</div>`
    : vazio("bookmark", "Lista de desejos vazia ou privada", "Para usar, deixe a lista de desejos pública nas configurações de privacidade da Steam.");
}

// ------------------------------------------------------------ continuações (Wikidata)
async function esperarTarefa(id, aoProgredir) {
  for (;;) {
    await new Promise(r => setTimeout(r, 500));
    const r = await fetch("../api/tarefa?id=" + encodeURIComponent(id)).then(x => x.json());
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
      E.cont = { steamid: E.steamid, ...(await esperarTarefa(tarefa, m => m && mostrarProgresso(prog, m))) };
    } catch (e) { mostrarErro(erro, "Não deu para buscar as continuações", e.message); return; }
    finally { E.contCarregando = false; prog.hidden = true; }
  }
  const C = E.cont;
  const meta = c => {
    const n = c.pos + c.neg;
    const quando = c.lancado ? (c.data || "").slice(0, 4) : c.data ? `Previsto para ${new Date(c.data + "T12:00:00").toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric" })}` : "Sem data";
    const pos = c.depoisDe ? ` · depois de ${esc(c.depoisDe)}` : c.antesDe ? ` · vem antes de ${esc(c.antesDe)}` : "";
    return `${quando}${pos}${c.serie ? `<span class="rs-porque">${esc(c.serie)}${n ? `, ${NFC.format(n)} avaliações` : ""}</span>` : ""}`;
  };
  const nota = c => { const n = c.pos + c.neg; return n ? `<span class="cartao-midia-nota">${ico("thumb-up")} ${pct(c.pos / n)}</span>` : ""; };
  const bloco = (titulo, L, txt) => `<section class="rs-cont-bloco"><h2>${titulo} <span class="aba-contagem">${L.length}</span></h2>${L.length
    ? `<div class="grade-auto grade-midia">${L.map(c => cartaoJogo(c.id, c.nome, nota(c), "", meta(c), null)).join("")}</div>`
    : `<p class="texto-2">${txt}</p>`}</section>`;
  painel.innerHTML = `<p class="pequeno texto-2">${NF.format(C.series)} ${C.series === 1 ? "série" : "séries"} encontradas entre os seus jogos. Só entram jogos que estão na Steam.</p>`
    + bloco("Já lançados", C.lancados, "Nada pendente nas séries dos seus jogos.")
    + bloco("Anunciados", C.anunciados, "Nenhum jogo anunciado nessas séries.");
}

// ------------------------------------------------------------ ligações
function ligar() {
  rotear();
  window.addEventListener("hashchange", rotear);

  $("#botao-carregar").addEventListener("click", () => carregarPerfil());
  $("#campo-perfil").addEventListener("keydown", e => { if (e.key === "Enter") carregarPerfil(); });
  $("#botao-atualizar").addEventListener("click", () => carregarPerfil(true));

  // Filtros
  $$('input[name="pop"]').forEach(r => { r.checked = r.value === cfg.pop; r.addEventListener("change", () => { cfg.pop = r.value; salvarCfg(); renderRecs(); }); });
  const fp = $("#filtro-positivas"), fm = $("#filtro-minimo");
  fp.value = String(cfg.positivas); fm.value = String(cfg.minimo);
  fp.addEventListener("change", () => { cfg.positivas = Number(fp.value); salvarCfg(); renderRecs(); });
  fm.addEventListener("change", () => { cfg.minimo = Number(fm.value); salvarCfg(); renderRecs(); });

  // Configurações do projeto
  for (const nome of ["qtd", "analise"]) {
    $$(`input[name="${nome}"]`).forEach(r => {
      r.checked = Number(r.value) === cfg[nome];
      r.addEventListener("change", () => { cfg[nome] = Number(r.value); salvarCfg(); if (nome === "analise") E.cand = null; renderRecs(); });
    });
  }
  const fecharConfig = () => { $("#config").hidden = true; $('[data-od-alternar="config"]').setAttribute("aria-expanded", "false"); };
  $("#botao-familia").addEventListener("click", async () => {
    fecharConfig();
    if (!E.steamid) { mostrarErro($("#erro-perfil"), "Carregue o perfil primeiro", "Os jogos do Steam Family ficam guardados junto com o perfil."); location.hash = "#perfil"; return; }
    try { const d = await api(`/api/familia?steamid=${E.steamid}`); $("#campo-familia").value = d.ids.map(i => `https://store.steampowered.com/app/${i}/`).join("\n"); } catch { /* segue vazio */ }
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
  $("#botao-esquecer").addEventListener("click", () => {
    cfg.ultimo = ""; salvarCfg();
    $("#campo-perfil").value = "";
  });

  $("#campo-perfil").value = cfg.ultimo || "";
  renderRecs();
  verificarChave().then(tem => { if (tem && cfg.ultimo) carregarPerfil(); });
}

ligar();
})();
