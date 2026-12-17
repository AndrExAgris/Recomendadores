/* Recomendadores: utilidades comuns às páginas (window.RC). Carregar depois de icones.js e antes do script da página.
   Gráficos em HTML puro, com as paletas de visualização do Open Design (especificação, 10): rótulo direto em cada
   barra (a cor nunca é o único canal) e o valor exato no title, que aparece ao passar o mouse. */
(function () {
  "use strict";
  const NF = new Intl.NumberFormat("pt-BR");
  const NF1 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const NFC = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const ico = (n, classe = "") => `<svg class="icone${classe ? " " + classe : ""}" viewBox="0 0 24 24" aria-hidden="true">${(window.RC_ICONES || {})[n] || (window.RC_ICONES || {})["help-circle"] || ""}</svg>`;

  /* Ordem de cores para partes encostadas (especificação 10.6, chartAdjacentOrder). */
  const ORDEM = { 1: [1], 2: [1, 2], 3: [1, 2, 3], 4: [1, 2, 5, 3], 5: [1, 2, 5, 6, 3], 6: [1, 2, 4, 3, 5, 6] };
  const ORDEM_OUTROS = { 3: [2, 5, 7], 4: [2, 3, 5, 7], 5: [2, 1, 3, 5, 7], 6: [1, 2, 5, 3, 4, 7] };
  const cat = (i) => `var(--primitive-chart-categorical-${i})`;

  /** Barras horizontais. itens: [{ rotulo, valor, texto?, extra?, extraTipo?, dica?, link?, partes?: [{valor, cor}] }]. */
  function barras(itens, op = {}) {
    if (!itens.length) return `<p class="rc-sem-dados">${esc(op.vazio || "Ainda sem dados suficientes.")}</p>`;
    const max = op.max ?? Math.max(1e-9, ...itens.map((x) => x.valor));
    const temExtra = itens.some((x) => x.extra != null && x.extra !== "");
    return `<div class="rc-barras"${temExtra ? " data-extra" : ""} role="list">${itens.map((x) => {
      const partes = x.partes || [{ valor: x.valor, cor: op.cor }];
      const dica = x.dica || `${x.rotulo}: ${x.texto ?? NF.format(x.valor)}`;
      const rot = x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener">${esc(x.rotulo)}</a>` : esc(x.rotulo);
      return `<div class="rc-barra" role="listitem" title="${esc(dica)}"><span class="rc-barra-rotulo">${rot}</span>
        <span class="rc-trilho" aria-hidden="true">${partes.map((p) => `<i style="width:${Math.max(0, p.valor) / max * 100}%${p.cor ? `;--cor:${p.cor}` : ""}"></i>`).join("")}</span>
        <span class="rc-barra-valor">${x.texto ?? `<b>${NF.format(x.valor)}</b>`}</span>${temExtra ? `<span class="rc-barra-extra"${x.extraTipo ? ` data-tipo="${x.extraTipo}"` : ""}>${x.extra ?? ""}</span>` : ""}</div>`;
    }).join("")}</div>`;
  }

  /** Barras divergentes, em torno de zero: abaixo à esquerda (azul), acima à direita (vermelho). */
  function divergentes(itens, op = {}) {
    if (!itens.length) return `<p class="rc-sem-dados">${esc(op.vazio || "Ainda sem dados suficientes.")}</p>`;
    const max = op.max ?? Math.max(1e-9, ...itens.map((x) => Math.abs(x.valor)));
    return `<div class="rc-barras" role="list">${itens.map((x) => {
      const w = Math.abs(x.valor) / max * 100;
      const rot = x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener">${esc(x.rotulo)}</a>` : esc(x.rotulo);
      return `<div class="rc-barra" role="listitem" title="${esc(x.dica || x.rotulo)}"><span class="rc-barra-rotulo">${rot}</span>
        <span class="rc-trilho rc-trilho-div" aria-hidden="true"><span>${x.valor < 0 ? `<i style="width:${w}%"></i>` : ""}</span><span>${x.valor > 0 ? `<i style="width:${w}%"></i>` : ""}</span></span>
        <span class="rc-barra-valor">${x.texto}</span></div>`;
    }).join("")}</div>`;
  }

  /** Colunas (histograma). itens: [{ rotulo, valor, texto?, dica? }]. op.altura em rem. */
  function colunas(itens, op = {}) {
    if (!itens.some((x) => x.valor > 0)) return `<p class="rc-sem-dados">${esc(op.vazio || "Ainda sem dados suficientes.")}</p>`;
    const max = Math.max(1e-9, ...itens.map((x) => x.valor));
    const desc = itens.map((x) => `${x.rotulo}: ${x.texto ?? NF.format(x.valor)}`).join("; ");
    return `<div class="rc-colunas" role="img" aria-label="${esc((op.titulo ? op.titulo + ". " : "") + desc)}" style="--altura:${op.altura || 12}rem${op.cor ? `;--cor:${op.cor}` : ""}">${itens.map((x) => {
      const h = x.valor / max * 100;
      const txt = x.valor ? (x.texto ?? NF.format(x.valor)) : "";
      return `<div class="rc-coluna" title="${esc(x.dica || `${x.rotulo}: ${x.texto ?? NF.format(x.valor)}`)}"><span class="rc-coluna-area"><span class="rc-coluna-valor" style="bottom:calc(${h}% + 4px)">${txt}</span><i style="height:${h}%"></i></span><span class="rc-coluna-rotulo">${esc(x.rotulo)}</span></div>`;
    }).join("")}</div>`;
  }

  /** Proporção numa barra só: até 5 partes, o resto vira "Outros" (cinza, por último). partes: [{ rotulo, valor }]. */
  function proporcao(partes, op = {}) {
    const total = partes.reduce((s, p) => s + p.valor, 0);
    if (!total) return `<p class="rc-sem-dados">${esc(op.vazio || "Ainda sem dados suficientes.")}</p>`;
    let L = partes.filter((p) => p.valor > 0);
    if (!op.manterOrdem) L.sort((a, b) => b.valor - a.valor);
    let outros = null;
    if (L.length > 5) { outros = { rotulo: "Outros", valor: L.slice(4).reduce((s, p) => s + p.valor, 0) }; L = L.slice(0, 4); }
    const n = L.length + (outros ? 1 : 0);
    const ordem = outros ? ORDEM_OUTROS[n] : ORDEM[n];
    const todas = outros ? [...L, outros] : L;
    todas.forEach((p, i) => { p.cor = cat(ordem[i]); });
    const pct = (v) => Math.round(v / total * 100);
    return `<div class="rc-proporcao" role="img" aria-label="${esc(todas.map((p) => `${p.rotulo}: ${NF.format(p.valor)} (${pct(p.valor)}%)`).join("; "))}">${todas.map((p) => `<i style="width:${p.valor / total * 100}%;--cor:${p.cor}" title="${esc(`${p.rotulo}: ${NF.format(p.valor)} (${pct(p.valor)}%)`)}"></i>`).join("")}</div>
      <div class="rc-legenda">${todas.map((p) => `<span><i style="--cor:${p.cor}"></i>${esc(p.rotulo)} <b>${NF.format(p.valor)}</b> ${pct(p.valor)}%</span>`).join("")}</div>`;
  }

  /** Painel de um gráfico. */
  function painel({ titulo, icone, ajuda, corpo, nota, largo }) {
    return `<section class="painel rc-grafico"${largo ? " data-largo" : ""}>
      <div class="rc-grafico-cabeca">${icone ? ico(icone) : ""}<div><h3>${esc(titulo)}</h3>${ajuda ? `<p class="rc-grafico-ajuda">${ajuda}</p>` : ""}</div></div>
      ${corpo}${nota ? `<p class="rc-grafico-nota">${nota}</p>` : ""}</section>`;
  }

  const metrica = (icone, rotulo, valor, extra) => `<div class="metrica"><span class="metrica-rotulo">${ico(icone)} ${esc(rotulo)}</span><span class="metrica-valor">${valor}</span>${extra ? `<span class="metrica-variacao">${extra}</span>` : ""}</div>`;
  const vazio = (icone, titulo, texto = "", acao = "") => `<div class="vazio">${ico(icone)}<strong>${esc(titulo)}</strong>${texto ? `<span class="pequeno">${texto}</span>` : ""}${acao}</div>`;
  const aviso = (tipo, titulo, texto, icone) => `<div class="aviso" data-tipo="${tipo}" role="${tipo === "erro" ? "alert" : "status"}">${ico(icone || (tipo === "erro" ? "circle-x" : tipo === "aviso" ? "alert-triangle" : "info-circle"))}<div><p class="aviso-titulo">${esc(titulo)}</p><p>${texto}</p></div></div>`;

  /** Conta itens por chave e devolve [[chave, n]] em ordem decrescente. */
  function contar(lista, chave) {
    const m = new Map();
    for (const x of lista) for (const k of [].concat(chave(x) ?? [])) if (k != null && k !== "") m.set(k, (m.get(k) || 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  }

  /** Fecha o painel da engrenagem (links que levam a outra tela). */
  document.addEventListener("click", (ev) => {
    if (!ev.target.closest || !ev.target.closest("[data-fecha-config]")) return;
    const c = document.getElementById("config");
    if (c) c.hidden = true;
    document.querySelector('[data-od-alternar="config"]')?.setAttribute("aria-expanded", "false");
  });
  /* Gaveta de filtros no celular */
  document.addEventListener("click", (ev) => {
    const t = ev.target.closest ? ev.target : ev.target.parentElement;
    if (!t) return;
    if (t.closest("[data-abrir-filtros]")) document.body.dataset.filtrosAbertos = "";
    else if (t.closest("[data-fechar-filtros]")) delete document.body.dataset.filtrosAbertos;
  });
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") delete document.body.dataset.filtrosAbertos; });

  /** Ícones escritos no HTML como <svg class="icone" data-i="nome"></svg>. */
  function preencherIcones(raiz = document) {
    raiz.querySelectorAll("svg[data-i]").forEach((s) => {
      s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true");
      if (!s.classList.contains("icone")) s.classList.add("icone");
      s.innerHTML = (window.RC_ICONES || {})[s.dataset.i] || "";
      s.removeAttribute("data-i");
    });
  }
  preencherIcones();

  window.RC = { preencherIcones, NF, NF1, NFC, esc, ico, barras, divergentes, colunas, proporcao, painel, metrica, vazio, aviso, contar, cat,
    fmtN: (n) => NF.format(n || 0), fmt1: (n) => NF1.format(n || 0) };
})();
