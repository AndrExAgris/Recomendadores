/**
 * Servidor: a página (web/) e a API local. O navegador fala só com este servidor; as fontes externas
 * (TMDB, AniList, Skoob, Steam...) são chamadas daqui, pelos adaptadores.
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, chavesConfiguradas } from './config.js';
import { banco, lerCache } from './banco.js';
import { rotasFilmes } from './rotas/filmes.js';
import { rotasAnimes } from './rotas/animes.js';
import { rotasJogos } from './rotas/jogos.js';
import { rotasLivros } from './rotas/livros.js';
import { lerTarefa } from './util/tarefas.js';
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

const LIMITE_CORPO = 80 * 1024 * 1024;

function lerCorpo(req) {
  return new Promise((ok, falha) => {
    const partes = []; let total = 0;
    req.on('data', (p) => { total += p.length; if (total > LIMITE_CORPO) { falha(Object.assign(new Error('Arquivo grande demais.'), { status: 413 })); req.destroy(); } else partes.push(p); });
    req.on('end', () => ok(Buffer.concat(partes)));
    req.on('error', falha);
  });
}

const ROTAS = {
  'GET /api/saude': () => ({ ok: true, versao: VERSAO }),
  'GET /api/midias': () => {
    const configuradas = chavesConfiguradas();
    return MIDIAS_PAGINA.map((m) => ({
      ...m,
      disponivel: Boolean(ADAPTADORES[m.adaptador || m.id]),
      faltaChave: m.chaves.filter((c) => !configuradas[c]),
    }));
  },
  'GET /api/estado': () => ({ versao: VERSAO, chaves: chavesConfiguradas(), sessoesAbertas: contarSessoes() }),
  'GET /api/tarefa': (req, url) => lerTarefa(url.searchParams.get('id')) || { _status: 404, erro: 'Tarefa não encontrada (o servidor pode ter reiniciado).' },
};

export function montarRotas(db) {
  /** Para a página inicial: o último perfil importado de cada mídia (nome e quando), sem os dados. */
  ROTAS['GET /api/perfis'] = () => {
    const out = {};
    for (const p of db.prepare('SELECT midia, usuario, importado FROM perfis ORDER BY importado DESC').all()) out[p.midia] ||= { usuario: p.usuario, importado: p.importado };
    const estante = lerCache(db, 'livros:estante');
    if (estante?.importado_em) out.livros = { usuario: 'Estante do Skoob', importado: Date.parse(estante.importado_em) };
    return out;
  };
  Object.assign(ROTAS, rotasFilmes(db), rotasAnimes(db), rotasJogos(db), rotasLivros(db));
}

/* Páginas que reusam o HTML de outra: a de mangás é a mesma dos animes (ela vê o tipo pelo endereço). */
/* /mangas/ usa os mesmos arquivos de /animes/ (index.html, app.js, app.css); o tipo vem do endereço. */
const MESMA_PASTA = { '/mangas/': '/animes/' };
const mesmaPagina = (c) => { for (const [de, para] of Object.entries(MESMA_PASTA)) if (c.startsWith(de)) return para + c.slice(de.length); return c; };

async function servirArquivo(res, caminhoUrl) {
  let relativo = decodeURIComponent(mesmaPagina(caminhoUrl));
  if (relativo.endsWith('/')) relativo += 'index.html';
  else if (!extname(relativo)) {
    const pasta = await stat(normalize(join(WEB, relativo))).catch(() => null);
    if (pasta?.isDirectory()) { res.writeHead(301, { Location: caminhoUrl + '/' }).end(); return; }
  }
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
      if (rota) {
        const corpo = req.method === 'POST' ? await lerCorpo(req) : null;
        const r = await rota(req, url, corpo);
        const status = r?._status || 200;
        if (r && r._status) delete r._status;
        return json(res, status, r);
      }
      if (url.pathname.startsWith('/api/')) return json(res, 404, { erro: 'Rota não encontrada' });
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
      await servirArquivo(res, url.pathname);
    } catch (e) {
      if (!e.status) console.error(`${req.method} ${url.pathname}:`, e);
      json(res, e.status || 500, { erro: e.status || e.fatal ? e.message : 'Erro interno: ' + e.message });
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  montarRotas(banco(config.dados));
  criarServidor().listen(config.porta, config.host, () => {
    console.log(`Recomendadores ${VERSAO} em http://${config.host}:${config.porta}`);
  });
}
