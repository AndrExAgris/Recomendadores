/**
 * As mídias do projeto e os adaptadores prontos. Cada adaptador entra na sua fase do plano
 * (3 filmes, 4 mangás e animes, 5 jogos); até lá a mídia aparece na página como "em breve".
 */
import { validarAdaptador } from './contrato.js';

export const MIDIAS_PAGINA = Object.freeze([
  { id: 'filmes', nome: 'Filmes', fonte: 'Letterboxd + TMDB', icone: 'movie', cor: 'wine', fase: 3, chaves: ['tmdb'],
    descricao: 'Lê a exportação do Letterboxd e procura filmes que você ainda não viu: o que agradou quem gostou dos mesmos que você e o que você costuma gostar em direção, elenco e temas.',
    recursos: ['Perfil com notas, gêneros, décadas, diretores e elenco', 'Recomendações com o porquê, em três modos, e um botão para ajustar a lista', 'Continuações das coleções que você começou'] },
  { id: 'animes', nome: 'Animes', fonte: 'AniList', icone: 'device-tv', cor: 'violet', fase: 4, chaves: [],
    descricao: 'Lê a sua lista pública de animes do AniList. Só a lista de animes conta: o que você leu em mangá não muda nada aqui.',
    recursos: ['Por usuários: o que quem tem gosto parecido recomenda', 'Por conteúdo: estúdios, staff, tags e gêneros', 'Novidades, continuações e filtro de dublagem'] },
  { id: 'mangas', nome: 'Mangás', fonte: 'AniList', icone: 'book', cor: 'plum', fase: 4, chaves: [], adaptador: 'animes',
    descricao: 'Lê a sua lista pública de mangás do AniList, com perfil e gosto próprios, separados dos animes.',
    recursos: ['Perfil de leitura com notas e gêneros', 'Recomendações dos usuários do AniList', 'Novidades das obras que você completou'] },
  { id: 'jogos', nome: 'Jogos', fonte: 'Steam + SteamSpy + Wikidata', icone: 'device-gamepad-2', cor: 'teal', fase: 5, chaves: ['steam'],
    descricao: 'Lê a biblioteca pública da Steam. O gosto sai das tags dos jogos que você tem; as horas jogadas só reforçam.',
    recursos: ['Perfil com tags, horas e conquistas', 'Jogos que combinam com as suas tags e a lista de desejos', 'Continuações das séries pelo Wikidata'] },
]);

/** id da mídia da página → adaptador (conferido pelo contrato). */
export const ADAPTADORES = {};

export function registrarAdaptador(idMidia, adaptador) {
  const problemas = validarAdaptador(adaptador);
  if (problemas.length) throw new Error(`Adaptador ${idMidia} fora do contrato: ${problemas.join('; ')}`);
  ADAPTADORES[idMidia] = adaptador;
}
