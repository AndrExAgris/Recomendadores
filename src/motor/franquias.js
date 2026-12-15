/**
 * Franquias e séries (motor comum): união de conjuntos sobre as relações entre obras. Cada obra aponta para
 * a raiz da sua franquia. Usado nos animes (relações do AniList) e serve às séries de livros e às coleções.
 */
export function uniao(ids, relacoesDe) {
  const pai = new Map();
  const achar = (x) => { let r = x; while (pai.has(r)) r = pai.get(r); while (pai.has(x) && x !== r) { const p = pai.get(x); pai.set(x, r); x = p; } return r; };
  const unir = (a, b) => { a = achar(a); b = achar(b); if (a !== b) pai.set(a, b); };
  for (const id of ids) for (const n of relacoesDe(id) || []) unir(id, n);
  return achar;
}
