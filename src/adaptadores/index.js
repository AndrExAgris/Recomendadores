/**
 * As mídias do projeto e os adaptadores prontos. Cada adaptador entra na sua fase do plano
 * (3 filmes, 4 mangás e animes, 5 jogos, 6 livros); até lá a mídia aparece na página como "em breve".
 */
import { validarAdaptador } from './contrato.js';

export const MIDIAS_PAGINA = Object.freeze([
  { id: 'filmes', nome: 'Filmes', descricao: 'A partir da exportação do Letterboxd, com dados do TMDB.', icone: 'movie', cor: 'wine', fase: 3, chaves: ['tmdb'] },
  { id: 'animes', nome: 'Animes', descricao: 'A partir da sua lista pública do AniList: por usuários e por conteúdo, com continuações e dublagem.', icone: 'device-tv', cor: 'violet', fase: 4, chaves: [] },
  { id: 'mangas', nome: 'Mangás', descricao: 'A partir da sua lista pública do AniList, pelas recomendações dos usuários, com continuações.', icone: 'book', cor: 'plum', fase: 4, chaves: [], adaptador: 'animes' },
  { id: 'jogos', nome: 'Jogos', descricao: 'A partir do perfil público da Steam, com horas, conquistas e continuações pelo Wikidata.', icone: 'device-gamepad-2', cor: 'teal', fase: 5, chaves: ['steam'] },
  { id: 'livros', nome: 'Livros', descricao: 'A partir da estante do Skoob, com Open Library e Wikidata, e continuações das séries.', icone: 'book-2', cor: 'copper', fase: 6, chaves: [] },
]);

/** id da mídia da página → adaptador (conferido pelo contrato). */
export const ADAPTADORES = {};

export function registrarAdaptador(idMidia, adaptador) {
  const problemas = validarAdaptador(adaptador);
  if (problemas.length) throw new Error(`Adaptador ${idMidia} fora do contrato: ${problemas.join('; ')}`);
  ADAPTADORES[idMidia] = adaptador;
}
