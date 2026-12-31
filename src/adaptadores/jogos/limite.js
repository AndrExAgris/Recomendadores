/**
 * Quantas pessoas cabem num jogo. A Steam não tem esse campo, então o limite sai, nesta ordem:
 *
 *   loja        a descrição em inglês do próprio jogo ("up to 8 players", "1-4 player co-op")
 *   Wikidata    número máximo de jogadores (P1873)
 *   Wikipédia   os trechos de abertura e de jogabilidade do artigo em inglês, com as mesmas regras
 *
 * O PCGamingWiki e o Co-Optimus têm o dado, mas barram programas (verificação do Cloudflare).
 *
 * Um limite tem { max } quando o texto diz o teto, ou só { min } quando prova que cabem N sem dizer o teto ("5v5").
 * Na dúvida vale o { min }: um teto baixo demais esconderia um jogo que serve.
 */
const EXTENSO = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, sixteen: 16, twenty: 20, 'thirty-two': 32, 'sixty-four': 64 };
const NUMERO = `(\\d{1,4}|${Object.keys(EXTENSO).sort((a, b) => b.length - a.length).join('|')})`;
const QUAIS = '((?:(?:human|online|other|more|additional|simultaneous|concurrent|local|different|of your|your|real|total|fellow|remote|co-?op) ?)*)';
const GENTE = '(players?|people|persons?|friends|gamers|buddies|users|participants|survivors|teammates|crewmates)\\b';
const MODO = '(?=[- ](?:(?:online|local|player|drop-in|split-screen|couch|cooperative) ?-?)*(?:co-?op|online|local|multiplayer|pvp|split|lan|cooperative|battles?|match(?:es)?|versus|mode|party|squad|couch))';
const ANTES = '((?:\\S+ ){0,3})';
const FAIXA = new RegExp(`${ANTES}\\b${NUMERO} ?(?:-|–|—|to|~) ?${NUMERO}[- ]?${QUAIS}${GENTE}`, 'gi');
const TETO = new RegExp(`${ANTES}\\b(?:up to|maximum of|max\\.? of|max|as many as) ${NUMERO}[- ]?${QUAIS}${GENTE}`, 'gi');
const SOLTO = new RegExp(`\\b${NUMERO}[- ]?${QUAIS}${GENTE}${MODO}`, 'gi');
const CONTRA = /\b(\d{1,2}) ?(?:v|vs\.?|versus) ?(\d{1,2})\b/gi;
const MAIOR = 1000;                        // acima disso o texto fala de vendas ou de comunidade, não de uma partida
const numero = (x) => EXTENSO[x.toLowerCase()] ?? +x;

/** Quantos o texto diz que cabem: { max?, min?, trecho } ou null. */
export function limiteDoTexto(texto) {
  const t = String(texto || '').replace(/<[^>]*>|\[[^\]]*\]/g, ' ').replace(/[‐‑‒]/g, '-').replace(/(\d),(\d{3})/g, '$1$2').replace(/\s+/g, ' ');
  let max = null, min = null;
  const anotar = (n, teto, trecho) => {
    if (n < 2 || n > MAIOR) return;
    if (teto) { if (!(max?.n >= n)) max = { n, trecho }; } else if (!(min?.n >= n)) min = { n, trecho };
  };
  const contar = (m, n, antes, quais, gente) => {
    const trecho = m[0].trim(), convida = /\b(with|invite|join|bring|alongside|and)\b/i.test(antes), outros = /other|more|additional|fellow/i.test(quais);
    // "com até 3 amigos" são 4; "até 4 amigos jogam" são 4; sem saber quem conta, só o mínimo
    if (outros || (convida && /your|friends|buddies|teammates|crewmates/i.test(quais + gente)) || /\binvite\b/i.test(antes)) anotar(n + 1, true, trecho);
    else anotar(n, !/friends|buddies|teammates|crewmates/i.test(gente), trecho);
  };
  // times e esquadrões dizem o tamanho do time, não o do jogo
  const time = (m) => /\b(teams?|squads?|parties|party|groups?|crews?|fireteams?|clans?|tribes?) (of|with)\b/i.test(m[0]);
  for (const m of t.matchAll(FAIXA)) if (numero(m[3]) > numero(m[2])) { if (time(m)) anotar(numero(m[3]), false, m[0].trim()); else contar(m, numero(m[3]), m[1], m[4], m[5]); }
  for (const m of t.matchAll(TETO)) { if (time(m)) anotar(numero(m[2]), false, m[0].trim()); else contar(m, numero(m[2]), m[1], m[3], m[4]); }
  for (const m of t.matchAll(SOLTO)) anotar(numero(m[1]), false, m[0].trim());
  for (const m of t.matchAll(CONTRA)) anotar(+m[1] + +m[2], false, m[0].trim());
  if (max && !(min?.n > max.n)) return { max: max.n, trecho: max.trecho };
  return min ? { min: min.n, trecho: min.trecho } : null;
}

/** Do artigo da Wikipédia (wikitexto), só a abertura e a jogabilidade: o resto fala de outros jogos, vendas e história. */
export function trechoDoArtigo(wikitexto) {
  const limpo = String(wikitexto || '').replace(/<ref[^>]*\/>|<ref[\s\S]*?<\/ref>|<!--[\s\S]*?-->/g, '').replace(/\{\{[^{}]*\}\}/g, '').replace(/\{\{[^{}]*\}\}/g, '').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/'{2,}/g, '');
  const partes = limpo.split(/^==([^=].*?)==\s*$/m);
  return partes[0] + partes.slice(1).filter((_, i, l) => i % 2 && /gameplay|multiplayer|game modes|modes/i.test(l[i - 1])).join('\n');
}
