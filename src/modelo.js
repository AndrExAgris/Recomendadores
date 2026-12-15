/**
 * Modelo de dados comum (plano, "Modelo de dados comum"). Toda mídia vira estes três objetos; o motor só
 * enxerga eles, nunca o formato do AniList, do Letterboxd, do Skoob ou da Steam.
 */

export const MIDIAS = Object.freeze(['filmes', 'animes', 'mangas', 'livros', 'jogos']);

export const STATUS = Object.freeze(['completo', 'em_andamento', 'abandonado']);

/** Papéis dos criadores, por mídia. */
export const PAPEIS = Object.freeze({
  filmes: ['direcao', 'roteiro', 'producao', 'musica', 'fotografia', 'elenco'],
  animes: ['estudio', 'autor', 'direcao', 'staff'],
  mangas: ['autor', 'arte'],
  livros: ['autor', 'traducao'],
  jogos: ['desenvolvedora', 'publicadora'],
});

/**
 * @typedef {object} Criador
 * @property {string} nome
 * @property {string} papel        um dos PAPEIS da mídia
 * @property {string} [idExterno]  id na fonte (TMDB, AniList, Open Library...)
 */

/**
 * Obra canônica: edições e traduções de um mesmo título apontam para ela.
 * @typedef {object} Obra
 * @property {number|null} id                 id interno (do banco); null antes de gravar
 * @property {string} midia                   uma de MIDIAS
 * @property {Record<string,string>} idsExternos  ex.: { tmdb: '603', imdb: 'tt0133093' }
 * @property {string} tituloOriginal
 * @property {string} tituloPt
 * @property {number|null} ano
 * @property {Criador[]} criadores
 * @property {string[]} generos
 * @property {string[]} tags
 * @property {number|null} popularidade        na escala da fonte; o motor normaliza por mídia
 * @property {{id: string, nome: string, posicao: number|null}|null} franquia  série ou franquia e a posição nela
 */

/**
 * O que a pessoa fez com uma obra. A nota já vem normalizada de 0 a 1 pela função gosto do adaptador; o
 * quanto ela gostou é valor interno do motor e não aparece na tela.
 * @typedef {object} Registro
 * @property {number} obra             id interno da obra
 * @property {number|null} nota        0 a 1, ou null sem nota
 * @property {boolean} favorito
 * @property {boolean} curtido
 * @property {string} status           um de STATUS
 * @property {string|null} data        ISO 8601 (AAAA-MM-DD)
 */

/**
 * Pesos do gosto, gerados pelo motor a partir dos registros. Igual para todas as mídias.
 * @typedef {object} Perfil
 * @property {string} midia
 * @property {Record<string,number>} generos
 * @property {Record<string,number>} tags
 * @property {Record<string,number>} criadores   chave "papel:nome"
 */

export function novaObra(campos) {
  const obra = {
    id: null, midia: '', idsExternos: {}, tituloOriginal: '', tituloPt: '', ano: null,
    criadores: [], generos: [], tags: [], popularidade: null, franquia: null, ...campos,
  };
  const erros = [];
  if (!MIDIAS.includes(obra.midia)) erros.push(`mídia desconhecida: ${obra.midia}`);
  if (!obra.tituloOriginal && !obra.tituloPt) erros.push('obra sem título');
  if (!Object.keys(obra.idsExternos).length) erros.push('obra sem id externo');
  for (const c of obra.criadores) if (!PAPEIS[obra.midia]?.includes(c.papel)) erros.push(`papel ${c.papel} não existe em ${obra.midia}`);
  if (erros.length) throw new Error(`Obra inválida: ${erros.join('; ')}`);
  return obra;
}

export function novoRegistro(campos) {
  const r = { obra: null, nota: null, favorito: false, curtido: false, status: 'completo', data: null, ...campos };
  const erros = [];
  if (!Number.isInteger(r.obra)) erros.push('registro sem obra');
  if (r.nota !== null && !(r.nota >= 0 && r.nota <= 1)) erros.push(`nota fora de 0 a 1: ${r.nota}`);
  if (!STATUS.includes(r.status)) erros.push(`status desconhecido: ${r.status}`);
  if (erros.length) throw new Error(`Registro inválido: ${erros.join('; ')}`);
  return r;
}

export function perfilVazio(midia) {
  return { midia, generos: {}, tags: {}, criadores: {} };
}
