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

  /* Cor pelo tipo de dado (especificação 10.6), igual em todas as mídias:
     - quantidade (contagens, horas): sequencial, do passo 3 ao 7 pelo tamanho (os passos 1 e 2 são escuros demais
       para barra isolada, 10.5);
     - nota: térmica, de frio (nota baixa) a quente (nota alta);
     - gosto (peso ou afinidade calculada pelo recomendador): a cor de destaque;
     - partes de um todo: categórica (proporcao); acima ou abaixo de uma referência: divergente (divergentes).
     A cor nunca vai sozinha: cada barra tem o número escrito ao lado. */
  const lim = (f) => Math.max(0, Math.min(1, Number.isFinite(f) ? f : 0));
  const seq = (f) => `var(--primitive-chart-sequential-${3 + Math.round(lim(f) * 4)})`;
  const term = (f) => `var(--primitive-chart-thermal-${1 + Math.round(lim(f) * 6)})`;
  const DESTAQUE = "var(--primaria-texto)";
  /** Cor de um item: escala "quantidade" (padrão), "nota" (fração da nota em item.nota, de 0 a 1) ou "gosto". */
  function corDe(escala, fracao, nota) {
    if (escala === "gosto") return DESTAQUE;
    if (escala === "nota") return term(nota ?? fracao);
    return seq(fracao);
  }

  /** Barras horizontais. itens: [{ rotulo, valor, texto?, extra?, extraTipo?, dica?, link?, partes?: [{valor, cor}] }]. */
  function barras(itens, op = {}) {
    if (!itens.length) return `<p class="rc-sem-dados">${esc(op.vazio || "Ainda sem dados suficientes.")}</p>`;
    const max = op.max ?? Math.max(1e-9, ...itens.map((x) => x.valor));
    const temExtra = itens.some((x) => x.extra != null && x.extra !== "");
    return `<div class="rc-barras"${temExtra ? " data-extra" : ""} role="list">${itens.map((x) => {
      const partes = x.partes || [{ valor: x.valor, cor: x.cor || op.cor || corDe(op.escala, Math.max(0, x.valor) / max, x.nota) }];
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
    return `<div class="rc-colunas" role="img" aria-label="${esc((op.titulo ? op.titulo + ". " : "") + desc)}" style="--altura:${op.altura || 12}rem">${itens.map((x, i) => {
      const h = x.valor / max * 100;
      /* nota: a coluna i de n vai do frio ao quente; quantidade: pela altura */
      const cor = x.cor || op.cor || corDe(op.escala, x.valor / max, op.escala === "nota" ? (x.nota ?? i / Math.max(1, itens.length - 1)) : null);
      const txt = x.valor ? (x.texto ?? NF.format(x.valor)) : "";
      return `<div class="rc-coluna" title="${esc(x.dica || `${x.rotulo}: ${x.texto ?? NF.format(x.valor)}`)}"><span class="rc-coluna-area"><span class="rc-coluna-valor" style="bottom:calc(${h}% + 4px)">${txt}</span><i style="height:${h}%;--cor:${cor}"></i></span><span class="rc-coluna-rotulo">${esc(x.rotulo)}</span></div>`;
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

  /** Painel de um gráfico. anexos: gráficos finos (uma barra de proporção, por exemplo) que vão dentro do mesmo
      painel, embaixo, em vez de ocupar um painel sozinhos. */
  const cabeca = (titulo, icone, ajuda, nivel = 3) => `<div class="rc-grafico-cabeca">${icone ? ico(icone) : ""}<div><h${nivel}>${esc(titulo)}</h${nivel}>${ajuda ? `<p class="rc-grafico-ajuda">${ajuda}</p>` : ""}</div></div>`;
  function painel({ titulo, icone, ajuda, corpo, nota, largo, anexos = [] }) {
    return `<section class="painel rc-grafico"${largo ? " data-largo" : ""}>
      ${cabeca(titulo, icone, ajuda)}
      ${corpo}${nota ? `<p class="rc-grafico-nota">${nota}</p>` : ""}${anexos.filter(Boolean).map((a) => `<div class="rc-anexo">${cabeca(a.titulo, a.icone, a.ajuda, 4)}${a.corpo}${a.nota ? `<p class="rc-grafico-nota">${a.nota}</p>` : ""}</div>`).join("")}</section>`;
  }

  /** Disposição dos gráficos: uma linha com duas colunas; cada coluna é um painel ou uma lista de painéis
      empilhados (os baixos se empilham para acompanhar um alto ao lado). Uma coluna só ocupa a linha inteira. */
  function linha(...colunas) {
    const cols = colunas.filter((c) => c && (!Array.isArray(c) || c.filter(Boolean).length));
    if (!cols.length) return "";
    return `<div class="rc-linha"${cols.length === 1 ? " data-uma" : ""}>${cols.map((c) => Array.isArray(c) ? `<div class="rc-pilha">${c.filter(Boolean).join("")}</div>` : `<div class="rc-pilha">${c}</div>`).join("")}</div>`;
  }

  const metrica = (icone, rotulo, valor, extra) => `<div class="metrica"><span class="metrica-rotulo">${ico(icone)} ${esc(rotulo)}</span><span class="metrica-valor">${valor}</span>${extra ? `<span class="metrica-variacao">${extra}</span>` : ""}</div>`;
  const vazio = (icone, titulo, texto = "", acao = "") => `<div class="vazio">${ico(icone)}<strong>${esc(titulo)}</strong>${texto ? `<span class="pequeno">${texto}</span>` : ""}${acao}</div>`;
  const aviso = (tipo, titulo, texto, icone) => `<div class="aviso" data-tipo="${tipo}" role="${tipo === "erro" ? "alert" : "status"}">${ico(icone || (tipo === "erro" ? "circle-x" : tipo === "aviso" ? "alert-triangle" : "info-circle"))}<div><p class="aviso-titulo">${esc(titulo)}</p><p>${texto}</p></div></div>`;

  /**
   * Cartão de uma obra, o mesmo nas quatro mídias. Textos em `titulo` e `original` são escapados aqui; o resto já
   * chega como HTML. fatos: a linha com ano, duração e afins; combina: 0 a 100; notas: [{ fonte, valor, dica }];
   * motivos: [<li>]; largo: imagem de lado a lado em cima (jogos).
   */
  function obra({ id, link, capa, pos, titulo, original, fatos = [], detalhe, combina, combinaDica, notas = [], etiquetas, motivos = [], notaMotivos, sobre, acoes, destaque, largo }) {
    const alvo = `href="${esc(link)}" target="_blank" rel="noopener"`, lista = fatos.filter(Boolean);
    return `<article class="painel rc-obra"${id ? ` data-id="${id}"` : ""}${destaque ? " data-destaque" : ""}${largo ? " data-largo" : ""}>
      <a class="rc-capa" ${alvo} tabindex="-1" aria-hidden="true">${capa || `<span>${esc(titulo)}</span>`}${pos ? `<span class="rc-posicao">${pos}</span>` : ""}</a>
      <div class="rc-obra-cabeca">
        <div class="rc-obra-titulo"><h3><a ${alvo}>${esc(titulo)}</a></h3>${original ? `<p class="rc-original">${esc(original)}</p>` : ""}</div>
        ${combina ? `<span class="rc-combina" style="--parte:${combina}" title="${combinaDica || "Quanto combina com você, em relação à melhor sugestão da lista (100)"}"><span><b>${combina}</b></span><small>combina</small></span>` : ""}
        ${lista.length ? `<p class="rc-fatos">${lista.map((f) => `<span>${f}</span>`).join("")}</p>` : ""}
        ${detalhe ? `<p class="rc-obra-meta">${detalhe}</p>` : ""}
        <div class="rc-notas">${notasDe(notas)}</div>
      </div>
      <div class="rc-obra-corpo">
        ${etiquetas ? `<div class="rc-etiquetas">${etiquetas}</div>` : ""}
        ${motivos.length ? `<div class="rc-porques"><h4>Por que combina com você</h4><ul class="rc-motivos">${motivos.join("")}</ul></div>` : ""}
        ${notaMotivos || ""}
        ${sobre ? `<details class="rc-sinopse"><summary>${sobre.titulo}${ico("chevron-down")}</summary>${sobre.corpo}</details>` : ""}
        ${acoes ? `<div class="rc-acoes">${acoes}</div>` : ""}
      </div></article>`;
  }
  /** Cartão de capa das continuações: uma linha por informação, cortada, para as fileiras ficarem alinhadas. */
  const continuacao = ({ link, titulo, img, nota, linhas }) => `<a class="cartao-midia" href="${esc(link)}" target="_blank" rel="noopener" title="${esc(titulo)}"><div class="cartao-midia-capa"><span class="rc-sem-capa" aria-hidden="true">${esc(titulo)}</span>${img || ""}${nota ? `<span class="cartao-midia-nota">${nota}</span>` : ""}</div><span class="cartao-midia-titulo">${esc(titulo)}</span><span class="cartao-midia-meta rc-capa-linhas">${linhas.filter(Boolean).map((l) => `<span title="${esc(l)}">${esc(l)}</span>`).join("")}</span></a>`;
  const notasDe = (notas) => notas.map((n) => `<span class="rc-nota" title="${esc(n.dica || n.fonte)}">${n.icone ? ico(n.icone) : ""}<b>${n.valor}</b> <small>${esc(n.fonte)}</small></span>`).join("");
  /** Enquanto a lista não chega: n cartões vazios do mesmo formato. */
  const esqueletos = (n, largo) => `<div class="painel rc-obra rc-esqueleto"${largo ? " data-largo" : ""} aria-hidden="true"><span class="esqueleto rc-capa"></span><div class="rc-obra-cabeca"><span class="esqueleto esqueleto-texto" style="width:70%"></span><span class="esqueleto esqueleto-texto" style="width:45%"></span><span class="esqueleto esqueleto-texto" style="width:60%"></span></div><div class="rc-obra-corpo"><span class="esqueleto esqueleto-texto" style="width:90%"></span><span class="esqueleto esqueleto-texto" style="width:75%"></span></div></div>`.repeat(n);

  /**
   * Conversa com o servidor, igual nas três páginas. api(caminho, opções) devolve o JSON ou um erro legível;
   * esperar(id, aoProgredir) acompanha uma tarefa longa. Uma falha de rede no meio da espera (celular que apagou a
   * tela, wi-fi que piscou) não perde a tarefa: tenta de novo por uns 15 segundos.
   */
  function servidor(midia) {
    const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));
    async function api(caminho, opcoes = {}) {
      let r;
      try { r = await fetch(`../api/${midia}/${caminho}`, { signal: AbortSignal.timeout(120000), ...opcoes }); }
      catch { throw new Error("O servidor não respondeu. Confira se o container está de pé."); }
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.erro || `O servidor respondeu com erro ${r.status}.`);
      return j;
    }
    const postar = (caminho, corpo) => api(caminho, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
    async function esperar(id, aoProgredir) {
      for (let espera = 120, falhas = 0;; espera = Math.min(500, espera * 2)) {      // a maioria das listas fica pronta em 0,3 s
        await pausa(falhas ? 1500 : espera);
        let r;
        try { r = await fetch("../api/tarefa?id=" + encodeURIComponent(id)).then((x) => x.json()); falhas = 0; }
        catch { if (++falhas > 10) throw new Error("O servidor parou de responder. Confira se o container está de pé."); continue; }
        if (r.estado === "pronta") return r.resultado;
        if (r.estado === "erro" || r.erro) throw new Error(r.erro || "A tarefa falhou.");
        aoProgredir?.(r.mensagem, r.progresso);
      }
    }
    return { api, postar, esperar, tarefa: async (caminho, corpo, aoProgredir) => esperar((await postar(caminho, corpo)).tarefa, aoProgredir) };
  }

  /** Filtros que voltam depois de recarregar ou de sair e voltar para a página. Valem até fechar a aba. */
  const filtrosSalvos = {
    ler(chave, padrao) {
      try { const v = JSON.parse(sessionStorage.getItem(chave) || "{}"); for (const k in padrao) if (k in v) padrao[k] = padrao[k] instanceof Set ? new Set(v[k]) : v[k]; } catch { /* sem armazenamento: fica o padrão */ }
      return padrao;
    },
    gravar(chave, F) { try { sessionStorage.setItem(chave, JSON.stringify(F, (k, v) => v instanceof Set ? [...v] : v)); } catch { /* idem */ } },
  };

  /** Quando foi importado: hoje, ontem, há N dias. */
  const diasDesde = (ms) => Math.max(0, Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 864e5));
  const quando = (ms) => { const d = diasDesde(ms); return d === 0 ? "hoje" : d === 1 ? "ontem" : `há ${d} dias`; };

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

  /**
   * Filtros ligados, à vista acima da lista: cada ficha tira um. lista: [{ rotulo, tirar }]; ao mudar, a página chama
   * de novo. O número também vai no botão Filtros do celular.
   */
  function filtrosAtivos(barra, lista, quantos) {
    // no celular os filtros cobrem a lista: o botão de fechar diz quantos sobraram
    const fechar = document.querySelector(".rc-filtros .rc-fechar-filtros");
    if (fechar && quantos !== undefined) fechar.innerHTML = quantos ? `${ico("check")} Ver ${NF.format(quantos)} ${quantos === 1 ? "sugestão" : "sugestões"}` : `${ico("filter-off")} Nenhuma sugestão: afrouxe os filtros`;
    let box = barra.nextElementSibling;
    if (!box || !box.classList.contains("rc-ativos")) { box = document.createElement("div"); box.className = "rc-ativos rc-fichas"; barra.after(box); }
    box.hidden = !lista.length;
    box.innerHTML = lista.map((f, i) => `<button type="button" class="rc-ficha" data-i="${i}" aria-label="Tirar o filtro ${esc(f.rotulo)}">${esc(f.rotulo)} ${ico("x")}</button>`).join("")
      + (lista.length > 1 ? `<button type="button" class="botao botao-terciario rc-tirar-todos" data-todos>Limpar tudo</button>` : "");
    box.onclick = (ev) => {
      const b = ev.target.closest("button"); if (!b) return;
      if ("todos" in b.dataset) lista.forEach((f, i) => f.tirar(i === lista.length - 1)); else lista[+b.dataset.i].tirar(true);
    };
    const botao = barra.querySelector("[data-abrir-filtros]");
    if (botao) { let n = botao.querySelector(".rc-n-ativos"); if (!n) { n = document.createElement("span"); n.className = "rc-n-ativos"; botao.append(n); } n.textContent = lista.length || ""; n.hidden = !lista.length; }
  }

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

  window.RC = { servidor, filtrosSalvos, preencherIcones, filtrosAtivos, NF, NF1, NFC, esc, ico, barras, divergentes, colunas, proporcao, painel, linha, corDe, seq, term, DESTAQUE, metrica, vazio, aviso, obra, continuacao, notasDe, esqueletos, quando, diasDesde, contar, cat,
    fmtN: (n) => NF.format(n || 0), fmt1: (n) => NF1.format(n || 0) };
})();
