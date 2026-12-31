/**
 * Servidor: a página (web/) e a API local. O navegador fala só com este servidor; as fontes externas
 * (TMDB, AniList, Steam...) são chamadas daqui, pelos adaptadores.
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, chavesConfiguradas } from './config.js';
import { banco, lerCache } from './banco.js';
import { rotasFilmes } from './rotas/filmes.js';
import { rotasAnimes, aquecerAnimes } from './rotas/animes.js';
import { rotasJogos } from './rotas/jogos.js';
import { lerTarefa } from './util/tarefas.js';
import { ADAPTADORES, MIDIAS_PAGINA } from './adaptadores/index.js';

export const VERSAO = '0.2.0';
const WEB = fileURLToPath(new URL('../web/', import.meta.url));
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.md': 'text/plain; charset=utf-8',
};

const comprimir = promisify(gzip);
const COMPRIME = /json|text|javascript|svg/, MINIMO_GZIP = 1400;
const aceitaGzip = (req) => /\bgzip\b/.test(req.headers['accept-encoding'] || '');

/** As listas têm de 1 a 2 MB de JSON; comprimidas, cerca de um décimo. */
async function json(req, res, status, corpo) {
  let dados = Buffer.from(JSON.stringify(corpo));
  const cab = { 'Content-Type': TIPOS['.json'], 'Cache-Control': 'no-store', Vary: 'Accept-Encoding' };
  if (dados.length > MINIMO_GZIP && aceitaGzip(req)) { dados = await comprimir(dados, { level: 5 }); cab['Content-Encoding'] = 'gzip'; }
  res.writeHead(status, { ...cab, 'Content-Length': dados.length });
  res.end(dados);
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
  'GET /api/estado': () => ({ versao: VERSAO, chaves: chavesConfiguradas() }),
  'GET /api/tarefa': (req, url) => lerTarefa(url.searchParams.get('id')) || { _status: 404, erro: 'Tarefa não encontrada (o servidor pode ter reiniciado).' },
};

export function montarRotas(db) {
  /** Para a página inicial: o último perfil importado de cada mídia (nome e quando), sem os dados. */
  ROTAS['GET /api/perfis'] = () => {
    const out = {};
    for (const p of db.prepare('SELECT midia, usuario, importado FROM perfis ORDER BY importado DESC').all()) out[p.midia] ||= { usuario: p.usuario, importado: p.importado };
    return out;
  };
  Object.assign(ROTAS, rotasFilmes(db, config.dados), rotasAnimes(db, config.dados), rotasJogos(db, config.dados));
}

/* Páginas que reusam o HTML de outra: a de mangás é a mesma dos animes (ela vê o tipo pelo endereço). */
/* /mangas/ usa os mesmos arquivos de /animes/ (index.html, app.js, app.css); o tipo vem do endereço. */
const MESMA_PASTA = { '/mangas/': '/animes/' };
const mesmaPagina = (c) => { for (const [de, para] of Object.entries(MESMA_PASTA)) if (c.startsWith(de)) return para + c.slice(de.length); return c; };

/** Arquivos da página na memória, já comprimidos; relidos quando mudam no disco. */
const arquivos = new Map();
async function arquivo(caminho) {
  const st = await stat(caminho), marca = `${st.mtimeMs}-${st.size}`;
  let a = arquivos.get(caminho);
  if (a?.marca === marca) return a;
  const bruto = await readFile(caminho), tipo = TIPOS[extname(caminho)] || 'application/octet-stream';
  a = { marca, tipo, bruto, gz: COMPRIME.test(tipo) && bruto.length > MINIMO_GZIP ? await comprimir(bruto) : null, etag: `"${createHash('sha1').update(bruto).digest('base64url')}"` };
  arquivos.set(caminho, a);
  return a;
}

async function servirArquivo(req, res, caminhoUrl) {
  let relativo = decodeURIComponent(mesmaPagina(caminhoUrl));
  if (relativo.endsWith('/')) relativo += 'index.html';
  else if (!extname(relativo)) {
    const pasta = await stat(normalize(join(WEB, relativo))).catch(() => null);
    if (pasta?.isDirectory()) { res.writeHead(301, { Location: caminhoUrl + '/' }).end(); return; }
  }
  const caminho = normalize(join(WEB, relativo));
  if (!caminho.startsWith(WEB.endsWith(sep) ? WEB : WEB + sep)) { res.writeHead(403).end(); return; }
  try {
    const a = await arquivo(caminho), gz = a.gz && aceitaGzip(req), etag = gz ? a.etag.replace(/"$/, '-gz"') : a.etag;
    // no-cache: o navegador guarda, mas pergunta se mudou; depois de make update ninguém fica com a página velha
    const cab = { ETag: etag, 'Cache-Control': 'no-cache', Vary: 'Accept-Encoding' };
    if ((req.headers['if-none-match'] || '').split(/,\s*/).includes(etag)) { res.writeHead(304, cab).end(); return; }
    const dados = gz ? a.gz : a.bruto;
    res.writeHead(200, { ...cab, 'Content-Type': a.tipo, 'Content-Length': dados.length, ...(gz ? { 'Content-Encoding': 'gzip' } : {}) });
    res.end(req.method === 'HEAD' ? undefined : dados);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Não encontrado');
  }
}

export function criarServidor() {
  return createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    let url;
    // fora do try de baixo, um endereço impossível ("//") derrubava o processo inteiro
    try { url = new URL(req.url, 'http://localhost'); decodeURIComponent(url.pathname); } catch { return json(req, res, 400, { erro: 'Endereço inválido.' }); }
    const rota = ROTAS[`${req.method} ${url.pathname}`];
    try {
      if (rota) {
        const corpo = req.method === 'POST' ? await lerCorpo(req) : null;
        const r = await rota(req, url, corpo);
        const status = r?._status || 200;
        if (r && r._status) delete r._status;
        return await json(req, res, status, r);
      }
      if (url.pathname.startsWith('/api/')) return await json(req, res, 404, { erro: 'Rota não encontrada' });
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
      await servirArquivo(req, res, url.pathname);
    } catch (e) {
      if (!e.status) console.error(`${req.method} ${url.pathname}:`, e);
      if (!res.headersSent) await json(req, res, e.status || 500, { erro: e.status || e.fatal ? e.message : 'Erro interno: ' + e.message });
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const db = banco(config.dados);
  montarRotas(db);
  const servidor = criarServidor();
  // make down e make restart: sem isto o Docker espera 10 s e mata o processo com o banco aberto
  let parando = false;
  for (const sinal of ['SIGTERM', 'SIGINT']) process.on(sinal, () => {
    if (parando) return;
    parando = true;
    const fim = () => { try { db.close(); } catch { /* já fechado */ } process.exit(0); };
    servidor.close(fim); servidor.closeIdleConnections();
    setTimeout(fim, 3000).unref();
  });
  servidor.listen(config.porta, config.host, () => {
    console.log(`Recomendadores ${VERSAO} em http://${config.host}:${config.porta}`);
    // o catálogo dos animes por conteúdo leva cerca de 1 minuto só na primeira vez: fica pronto antes de alguém pedir
    setTimeout(aquecerAnimes, 5000).unref();
  });
}
