/**
 * Configuração, toda por variável de ambiente (no Docker, o .env do servidor, lido pelo docker-compose).
 * As chaves de API nunca vão para o Git, para a página nem para o log: a página só fica sabendo se cada
 * chave está configurada (sim ou não).
 */
const ambiente = process.env;

export const config = {
  host: ambiente.HOST || '127.0.0.1',
  porta: Number(ambiente.PORTA) || 8150,
  /** Pasta do banco SQLite (no Docker, o volume ./dados). Só cache e dados importados; nada de chave nem login. */
  dados: ambiente.DADOS || new URL('../dados/', import.meta.url).pathname,
  /** Email do Skoob que já vem preenchido na importação dos livros. A senha nunca fica aqui: é digitada na hora. */
  skoobEmail: (ambiente.SKOOB_EMAIL || '').trim(),
};

/** Chaves lidas do ambiente. Vazias quando não configuradas. */
const chaves = {
  tmdb: ambiente.TMDB_API_KEY || '',
  steam: ambiente.STEAM_API_KEY || '',
  openLibraryContato: ambiente.OPEN_LIBRARY_CONTATO || '',
};

/** Valor de uma chave, só para os adaptadores usarem no servidor. */
export function chave(nome) {
  return chaves[nome] || '';
}

/** O que a página pode saber: se cada chave existe, nunca o valor. */
export function chavesConfiguradas() {
  return Object.fromEntries(Object.entries(chaves).map(([nome, valor]) => [nome, valor.length > 0]));
}
