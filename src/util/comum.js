/** Utilidades comuns do servidor. */
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const DIA = 864e5;

/** Chave de título normalizada (sem acento, minúsculas, só letras e números). */
export const nk = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');

/** Roda fn em itens com n em paralelo. Erros com .fatal param tudo; os outros só ficam no log. */
export async function emParalelo(itens, n, fn, aoProgredir) {
  let i = 0, feitos = 0, fatal = null;
  const trabalhador = async () => {
    while (i < itens.length && !fatal) {
      const k = i++;
      try { await fn(itens[k], k); } catch (e) { if (e.fatal) fatal = e; else console.warn(e.message); }
      feitos++;
      if (aoProgredir) aoProgredir(feitos / itens.length, feitos, itens.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, trabalhador));
  if (fatal) throw fatal;
}

export function erroFatal(msg) { const e = new Error(msg); e.fatal = true; return e; }

export async function buscarComPrazo(url, ms = 15000, opcoes = {}) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, { ...opcoes, signal: c.signal }); } finally { clearTimeout(t); }
}

/** CSV com aspas, como o do Letterboxd. Devolve objetos pelo cabeçalho. */
export function lerCsv(texto) {
  const t = texto.replace(/^﻿/, ''), linhas = [];
  let linha = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { linha.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; linha.push(f); linhas.push(linha); linha = []; f = ''; }
    else f += c;
  }
  if (f || linha.length) { linha.push(f); linhas.push(linha); }
  const cab = (linhas.shift() || []).map((x) => x.trim());
  return linhas.filter((r) => r.length > 1).map((r) => Object.fromEntries(cab.map((k, i) => [k, (r[i] ?? '').trim()])));
}

/** Corpo JSON de um pedido à API, sempre um objeto. Malformado é erro de quem pediu (400), não do servidor. */
export function lerPedido(corpo) {
  let p;
  try { p = JSON.parse(corpo?.toString() || '{}'); } catch { p = null; }
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw Object.assign(new Error('Pedido malformado: esperava um objeto JSON.'), { status: 400 });
  return p;
}
