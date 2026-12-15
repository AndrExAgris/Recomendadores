/* Página inicial: um cartão por mídia, lidos do backend (/api/midias). Cada mídia vira link quando o
   adaptador dela ficar pronto (fases 3 a 6 do plano). */
const ICONES = {
  'movie': '<path d="M4 6a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2l0 -12"/><path d="M8 4l0 16"/><path d="M16 4l0 16"/><path d="M4 8l4 0"/><path d="M4 16l4 0"/><path d="M4 12l16 0"/><path d="M16 8l4 0"/><path d="M16 16l4 0"/>',
  'device-tv': '<path d="M3 9a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v9a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2l0 -9"/><path d="M16 3l-4 4l-4 -4"/>',
  'device-gamepad-2': '<path d="M12 5h3.5a5 5 0 0 1 0 10h-5.5l-4.015 4.227a2.3 2.3 0 0 1 -3.923 -2.035l1.634 -8.173a5 5 0 0 1 4.904 -4.019h3.4"/><path d="M14 15l4.07 4.284a2.3 2.3 0 0 0 3.925 -2.023l-1.6 -8.232"/><path d="M8 9v2"/><path d="M7 10h2"/><path d="M14 10h2"/>',
  book: '<path d="M3 19a9 9 0 0 1 9 0a9 9 0 0 1 9 0"/><path d="M3 6a9 9 0 0 1 9 0a9 9 0 0 1 9 0"/><path d="M3 6l0 13"/><path d="M12 6l0 13"/><path d="M21 6l0 13"/>',
  'book-2': '<path d="M19 4v16h-12a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2h12"/><path d="M19 16h-12a2 2 0 0 0 -2 2"/><path d="M9 8h6"/>',
  'alert-triangle': '<path d="M12 9v4"/><path d="M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0"/><path d="M12 16h.01"/>',
};
const NOMES_CHAVE = { tmdb: 'a chave do TMDB', steam: 'a chave da Steam' };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const icone = (nome) => `<svg class="icone" viewBox="0 0 24 24" aria-hidden="true">${ICONES[nome] || ''}</svg>`;

function cartao(m) {
  const falta = m.faltaChave.length ? `<span class="rc-midia-falta">Falta ${m.faltaChave.map((c) => NOMES_CHAVE[c] || c).join(' e ')} no .env do servidor</span>` : '';
  const estado = m.disponivel ? '' : `<span class="etiqueta">Em breve: fase ${m.fase}</span>`;
  const conteudo = `
    <span class="quadro-icone">${icone(m.icone)}</span>
    <span class="cartao-atalho-nome">${esc(m.nome)}</span>
    <span class="cartao-atalho-descricao">${esc(m.descricao)}</span>
    <span class="rc-midia-estado">${estado}${falta}</span>`;
  const cor = `data-categoria="${m.cor}" style="--cor-categoria: var(--primitive-color-${m.cor}-action)"`;
  return m.disponivel
    ? `<li><a class="cartao-atalho cartao-atalho-quadro" href="${m.id}/" data-od-navega ${cor}>${conteudo}</a></li>`
    : `<li><div class="cartao-atalho cartao-atalho-quadro" aria-disabled="true" ${cor}>${conteudo}</div></li>`;
}

async function iniciar() {
  const lista = document.getElementById('midias');
  try {
    const [midias, saude] = await Promise.all([fetch('api/midias').then((r) => r.json()), fetch('api/saude').then((r) => r.json())]);
    lista.innerHTML = midias.map(cartao).join('');
    document.getElementById('versao').textContent = `Versão ${saude.versao}`;
  } catch {
    const aviso = document.getElementById('aviso');
    aviso.hidden = false;
    aviso.innerHTML = `<div class="aviso" data-tipo="erro" role="alert">${icone('alert-triangle')}<div><p class="aviso-titulo">O servidor não respondeu</p><p>Confira se o container está de pé (make status) e recarregue a página.</p></div></div>`;
  }
}
iniciar();
