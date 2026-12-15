/**
 * Servidor: a página (web/) e a API local. O navegador fala só com este servidor; as fontes externas
 * (TMDB, AniList, Skoob, Steam...) são chamadas daqui, pelos adaptadores.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, chavesConfiguradas } from './config.js';
import { abrirBanco } from './banco.js';
import { ADAPTADORES, MIDIAS_PAGINA } from './adaptadores/index.js';
import { contarSessoes } from './sessoes.js';

export const VERSAO = '0.1.0';
const WEB = fileURLToPath(new URL('../web/', import.meta.url));
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.md': 'text/plain; charset=utf-8',
};

function json(res, status, corpo) {
  res.writeHead(status, { 'Content-Type': TIPOS['.json'], 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(corpo));
}

const ROTAS = {
  'GET /api/saude': () => ({ ok: true, versao: VERSAO }),
  'GET /api/midias': () => {
    const configuradas = chavesConfiguradas();
    return MIDIAS_PAGINA.map((m) => ({
      ...m,
      disponivel: Boolean(ADAPTADORES[m.id]),
      faltaChave: m.chaves.filter((c) => !configuradas[c]),
    }));
  },
  'GET /api/estado': () => ({ versao: VERSAO, chaves: chavesConfiguradas(), sessoesAbertas: contarSessoes() }),
};

async function servirArquivo(res, caminhoUrl) {
  const relativo = decodeURIComponent(caminhoUrl === '/' ? '/index.html' : caminhoUrl);
  const caminho = normalize(join(WEB, relativo));
  if (!caminho.startsWith(WEB.endsWith(sep) ? WEB : WEB + sep)) { res.writeHead(403).end(); return; }
  try {
    const conteudo = await readFile(caminho);
    res.writeHead(200, { 'Content-Type': TIPOS[extname(caminho)] || 'application/octet-stream' });
    res.end(conteudo);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Não encontrado');
  }
}

export function criarServidor() {
  return createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const url = new URL(req.url, 'http://localhost');
    const rota = ROTAS[`${req.method} ${url.pathname}`];
    try {
      if (rota) return json(res, 200, await rota(req, url));
      if (url.pathname.startsWith('/api/')) return json(res, 404, { erro: 'Rota não encontrada' });
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
      await servirArquivo(res, url.pathname);
    } catch (e) {
      console.error(`${req.method} ${url.pathname}:`, e.message);
      json(res, 500, { erro: 'Erro interno' });
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  abrirBanco(config.dados).close();
  criarServidor().listen(config.porta, config.host, () => {
    console.log(`Recomendadores ${VERSAO} em http://${config.host}:${config.porta}`);
  });
}
