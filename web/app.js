/* Página inicial: um cartão grande por mídia, lido do servidor (/api/midias), com o que cada recomendador faz e o
   último perfil importado (/api/perfis; o dos jogos fica neste navegador). */
(function () {
  "use strict";
  const { esc, ico } = RC;
  const NOMES_CHAVE = { tmdb: "TMDB_API_KEY (TMDB)", steam: "STEAM_API_KEY (Steam)" };

  function quando(ms) {
    const dias = Math.floor((Date.now() - ms) / 864e5);
    return dias <= 0 ? "hoje" : dias === 1 ? "ontem" : `há ${dias} dias`;
  }
  function perfilLocal(id) {
    try {
      if (id === "jogos") { const c = JSON.parse(localStorage.getItem("recomendadores-jogos:config") || "{}"); return c.ultimo ? { usuario: c.ultimo.replace(/^https?:\/\/(www\.)?steamcommunity\.com\/(id|profiles)\//, "").replace(/\/$/, "") } : null; }
    } catch { /* sem armazenamento */ }
    return null;
  }

  function cartao(m, perfis) {
    const p = perfis[m.adaptador || m.id] || perfilLocal(m.id);
    const falta = m.faltaChave.map((c) => NOMES_CHAVE[c] || c);
    const estado = !m.disponivel ? `<span class="etiqueta">Em breve</span>`
      : falta.length ? `<span class="etiqueta" data-cor="aviso">${ico("key")} Falta ${esc(falta.join(" e "))} no .env</span>`
      : p ? `<span>${ico("user")} ${esc(p.usuario)}${p.importado ? `, importado ${quando(p.importado)}` : ""}</span>`
      : `<span>Nenhum perfil importado ainda</span>`;
    const corpo = `
      <div class="rc-midia-topo">
        <span class="quadro-icone" data-categoria="${m.cor}" style="--cor-categoria: var(--category-action)">${ico(m.icone)}</span>
        <div><h2>${esc(m.nome)}</h2><p class="rc-midia-fonte">${esc(m.fonte)}</p></div>
      </div>
      <p>${esc(m.descricao)}</p>
      <ul>${(m.recursos || []).map((r) => `<li>${ico("check")}<span>${esc(r)}</span></li>`).join("")}</ul>
      <div class="rc-midia-rodape">${estado}${m.disponivel ? `<span class="rc-abrir">Abrir ${ico("arrow-right")}</span>` : ""}</div>`;
    return m.disponivel
      ? `<a class="painel painel-interativo rc-midia" href="${m.id}/" data-od-navega>${corpo}</a>`
      : `<div class="painel rc-midia" aria-disabled="true">${corpo}</div>`;
  }

  async function iniciar() {
    const lista = document.getElementById("midias");
    try {
      const [midias, perfis, saude] = await Promise.all(["api/midias", "api/perfis", "api/saude"].map((u) => fetch(u).then((r) => r.json())));
      lista.innerHTML = midias.map((m) => cartao(m, perfis)).join("");
      document.getElementById("versao").textContent = `Versão ${saude.versao}`;
    } catch {
      const aviso = document.getElementById("aviso");
      aviso.hidden = false;
      aviso.innerHTML = RC.aviso("erro", "O servidor não respondeu", "Confira se o container está de pé (make status) e recarregue a página.");
    } finally { lista.removeAttribute("aria-busy"); }
  }
  iniciar();
})();
