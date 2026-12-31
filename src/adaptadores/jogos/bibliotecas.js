/**
 * Relações entre jogos tiradas de outros jogadores da Steam ("quem jogou bastante este também jogou aquele").
 * É o papel do MovieLens nos filmes: o servidor só lê o arquivo pronto; o treino é um comando à parte
 * (make bibliotecas ou o botão nos ajustes), que baixa as bases, treina, grava dados/bibliotecas/relacoes.json.gz e
 * não guarda os dados brutos. O arquivo gerado não vai no Git.
 *
 * Duas bases, somadas como se fossem uma lista só de pessoas:
 *   bibliotecas  Steam Video Game and Bundle Data (Kang e McAuley, UCSD): 88 mil bibliotecas inteiras, até 2017
 *   avaliações   Game Recommendations on Steam (Anton Kozyriev, Kaggle, CC0): 41 milhões de avaliações da loja, com as
 *                horas de quem avaliou, até o fim de 2022. Vale cada jogo que a pessoa recomenda e jogou por 1 hora ou mais, se
 *                forem 4 jogos ou mais
 * Os jogos mais novos que isso entram pelos outros sinais (motor.js).
 */
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { createGunzip, createInflateRaw, gunzipSync, gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compartilhado, relacoesEntreItens, RelacoesGravadas } from '../../util/ease.js';

const FONTE = 'https://mcauleylab.ucsd.edu/public_datasets/data/steam/australian_users_items.json.gz';
const FONTE_AVALIACOES = 'https://www.kaggle.com/api/v1/datasets/download/antonkozyriev/game-recommendations-on-steam/recommendations.csv';
const MIN_MINUTOS = 60;        // uma hora ou mais: a pessoa jogou de verdade
const MIN_JOGADORES = 80;      // jogo com menos gente que isto nas bibliotecas
const MIN_AVALIADORES = 500;   // e menos que isto nas avaliações fica fora
const MIN_AVALIACOES = 4;      // quem recomendou menos jogos que isto não diz nada sobre pares
const MIN_PARES = 15;          // e cada relação precisa de tantas pessoas em comum
const VIZINHOS = 100;
const LAMBDA = 600;

export const arquivoRelacoes = (pasta) => join(pasta, 'bibliotecas', 'relacoes.json.gz');

export class Relacoes extends RelacoesGravadas {
  constructor(pasta) { super(arquivoRelacoes(pasta), 'jogos'); }
}

/** Uma biblioteca por linha: aoLer(id da pessoa, [[id do jogo, minutos], ...]). */
export async function lerBibliotecas(arquivo, aoLer) {
  const vistos = new Set();
  for await (const l of createInterface({ input: createReadStream(arquivo).pipe(createGunzip()), crlfDelay: Infinity })) {
    const pessoa = l.match(/'steam_id': '(\d+)'/)?.[1];
    // a base repete algumas pessoas; em número, porque o texto seguraria a linha inteira na memória
    const numero = +pessoa?.slice(7);
    if (!pessoa || vistos.has(numero)) continue;
    vistos.add(numero);
    const jogos = [];
    let id = 0;
    for (const m of l.matchAll(/'item_id': '(\d+)'|'playtime_forever': (\d+)/g)) { if (m[1]) id = +m[1]; else jogos.push([id, +m[2]]); }
    aoLer(pessoa, jogos);
  }
}

async function baixar(destino, progresso) {
  const r = await fetch(FONTE);
  if (!r.ok) throw new Error('A base de bibliotecas respondeu com erro ' + r.status + '.');
  const total = +r.headers.get('content-length') || 0, saida = createWriteStream(destino);
  let lido = 0;
  for await (const b of r.body) {
    lido += b.length;
    if (!saida.write(b)) await new Promise((ok) => saida.once('drain', ok));
    progresso(`Baixando as bibliotecas: ${Math.round(lido / 1e6)} de ${Math.round(total / 1e6)} MB`, total ? 0.08 * lido / total : null);
  }
  await new Promise((ok, falha) => saida.end((e) => e ? falha(e) : ok()));
  if (total && lido !== total) throw new Error('A base de bibliotecas chegou incompleta. Tente de novo.');
}

/**
 * O .zip das avaliações, em pedaços → aoLer(pessoa, jogo) para cada avaliação que conta. Lido byte a byte enquanto
 * chega: são 2 GB de texto que não precisam passar pelo disco nem ficar na memória. Devolve quantas linhas leu.
 * Colunas: app_id, helpful, funny, date, is_recommended, hours, user_id, review_id.
 */
export async function lerAvaliacoes(pedacos, aoLer) {
  const inflar = createInflateRaw();
  // antes dos dados comprimidos vem o cabeçalho do zip: 30 bytes fixos, o nome do arquivo e um campo extra
  const alimentar = (async () => {
    let cabeca = Buffer.alloc(0), aberto = false;
    for await (const p of pedacos) {
      let b = Buffer.from(p);
      if (!aberto) {
        cabeca = Buffer.concat([cabeca, b]);
        if (cabeca.length < 30) continue;
        if (cabeca.readUInt32LE(0) !== 0x04034b50) throw new Error('A base de avaliações não veio no formato esperado.');
        const inicio = 30 + cabeca.readUInt16LE(26) + cabeca.readUInt16LE(28);
        if (cabeca.length < inicio) continue;
        b = cabeca.subarray(inicio); aberto = true;
      }
      if (!inflar.write(b)) await new Promise((ok) => { const pronto = () => { inflar.off('drain', pronto); inflar.off('close', pronto); ok(); }; inflar.on('drain', pronto); inflar.on('close', pronto); });
      if (inflar.destroyed) return;
    }
    inflar.end();
  })().catch((e) => inflar.destroy(e));
  let linhas = 0, cabecalho = true, coluna = 0, jogo = 0, decimos = 0, pessoa = 0, recomenda = 0;
  for await (const b of inflar) for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (cabecalho) { if (c === 10) cabecalho = false; continue; }
    if (c === 44) coluna++;                                                        // vírgula
    else if (c === 10) {
      linhas++;
      if (recomenda && decimos * 6 >= MIN_MINUTOS) aoLer(pessoa, jogo);
      coluna = jogo = decimos = pessoa = recomenda = 0;
    } else if (coluna === 0) jogo = jogo * 10 + c - 48;
    else if (coluna === 4) { if (c === 116) recomenda = 1; }                        // o t de true
    else if (coluna === 5) { if (c !== 46) decimos = decimos * 10 + c - 48; }       // horas com uma casa decimal
    else if (coluna === 6) pessoa = pessoa * 10 + c - 48;
  }
  await alimentar;
  return linhas;
}

/** Baixa e lê as avaliações. Devolve { pessoa: [Uint32Array], jogo: [Uint16Array], n, jogos: [ids], maior }, em blocos. */
async function baixarAvaliacoes(progresso, url = FONTE_AVALIACOES) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('A base de avaliações respondeu com erro ' + r.status + '.');
  const total = +r.headers.get('content-length') || 0, BLOCO = 1 << 20, A = { pessoa: [], jogo: [], n: 0, jogos: [], maior: 0 }, indice = new Map();
  let lido = 0;
  const contar = async function* () {
    for await (const b of r.body) { lido += b.length; progresso(`Baixando e lendo as avaliações: ${Math.round(lido / 1e6)} de ${Math.round(total / 1e6)} MB`, total ? 0.1 + 0.35 * lido / total : null); yield b; }
  };
  await lerAvaliacoes(contar(), (pessoa, jogo) => {
    let i = indice.get(jogo);
    if (i === undefined) { i = A.jogos.length; indice.set(jogo, i); A.jogos.push(jogo); }
    const k = A.n++ % BLOCO;
    if (!k) { A.pessoa.push(new Uint32Array(BLOCO)); A.jogo.push(new Uint16Array(BLOCO)); }
    A.pessoa[A.pessoa.length - 1][k] = pessoa; A.jogo[A.jogo.length - 1][k] = i;
    if (pessoa > A.maior) A.maior = pessoa;
  });
  if (total && lido !== total) throw new Error('A base de avaliações chegou incompleta. Tente de novo.');
  A.cada = (f) => { for (let q = 0; q < A.n; q++) f(A.pessoa[q >> 20][q % BLOCO], A.jogo[q >> 20][q % BLOCO]); };
  return A;
}

/** O arquivo que já existe foi feito com as avaliações? Se foi, um treino sem elas seria um passo atrás. */
function temAvaliacoes(pasta) {
  if (!existsSync(arquivoRelacoes(pasta))) return false;
  try { return Boolean(JSON.parse(gunzipSync(readFileSync(arquivoRelacoes(pasta)))).avaliacoes); } catch { return false; }
}

/**
 * Treina e grava o arquivo. opcoes.arquivo usa uma base de bibliotecas já baixada, sem apagá-la; opcoes.fora(pessoa,
 * jogos) tira pessoas dela (para o teste); opcoes.semAvaliacoes treina só com as bibliotecas.
 */
export async function treinar(pasta, progresso, opcoes = {}) {
  const dir = join(pasta, 'bibliotecas'), bruto = opcoes.arquivo || join(dir, 'bibliotecas.json.gz');
  mkdirSync(dir, { recursive: true });
  try {
    if (!opcoes.arquivo) await baixar(bruto, progresso);
    progresso('Lendo as bibliotecas', 0.08);
    const bibliotecas = [], jogadores = new Map(), somar = (m, j) => m.set(j, (m.get(j) || 0) + 1);
    await lerBibliotecas(bruto, (pessoa, jogos) => {
      if (opcoes.fora?.(pessoa, jogos)) return;
      const l = jogos.filter((j) => j[1] >= MIN_MINUTOS).map((j) => j[0]);
      if (l.length < 2) return;
      bibliotecas.push(Uint32Array.from(l));
      for (const j of l) somar(jogadores, j);
    });
    let A = null, aviso = '';
    if (!opcoes.semAvaliacoes) try { A = await baixarAvaliacoes(progresso, opcoes.avaliacoes); } catch (e) {
      if (temAvaliacoes(pasta)) throw e;
      aviso = e.message + ' Treinei só com as bibliotecas, que vão até 2017.'; console.warn(aviso);
    }
    progresso('Juntando as pessoas', 0.46);
    // quem avaliou bastante vira uma pessoa a mais, depois das bibliotecas
    const quantos = new Uint16Array((A?.maior || 0) + 1), avaliadores = new Map();
    A?.cada((p) => { if (quantos[p] < 65535) quantos[p]++; });
    if (A) { const n = new Uint32Array(A.jogos.length); A.cada((p, j) => { if (quantos[p] >= MIN_AVALIACOES) n[j]++; }); A.jogos.forEach((j, i) => avaliadores.set(j, n[i])); }
    const total = (j) => (jogadores.get(j) || 0) + (avaliadores.get(j) || 0);
    const jogos = [...new Set([...[...jogadores].filter(([, n]) => n >= MIN_JOGADORES), ...[...avaliadores].filter(([, n]) => n >= MIN_AVALIADORES)].map(([j]) => j))].sort((a, b) => total(b) - total(a));
    const indice = new Map(jogos.map((j, i) => [j, i])), daAvaliacao = A?.jogos.map((j) => indice.get(j) ?? -1);
    let pessoas = bibliotecas.length;
    const numero = new Uint32Array(quantos.length);
    for (let p = 0; p < quantos.length; p++) if (quantos[p] >= MIN_AVALIACOES) numero[p] = ++pessoas;
    // inicio[u] a inicio[u + 1]: onde ficam os jogos da pessoa u. Conta, acumula e preenche
    const inicio = compartilhado(Uint32Array, pessoas + 2);
    bibliotecas.forEach((l, i) => { for (const j of l) if (indice.has(j)) inicio[i + 1]++; });
    A?.cada((p, j) => { if (numero[p] && daAvaliacao[j] >= 0) inicio[numero[p]]++; });
    let k = 0;
    for (let u = 1; u <= pessoas; u++) { const n = inicio[u]; inicio[u] = k; k += n; }
    inicio[pessoas + 1] = k;
    const item = compartilhado(Uint16Array, k), vaga = inicio.slice();
    bibliotecas.forEach((l, i) => { for (const j of l) { const x = indice.get(j); if (x !== undefined) item[vaga[i + 1]++] = x; } });
    A?.cada((p, j) => { if (numero[p] && daAvaliacao[j] >= 0) item[vaga[numero[p]]++] = daAvaliacao[j]; });
    const avaliacoes = A?.n || 0;
    A = null; bibliotecas.length = 0;
    const { vizinhos, pesos } = await relacoesEntreItens({ inicio, item, itens: jogos.length, minPares: MIN_PARES, lambda: LAMBDA, vizinhos: VIZINHOS,
      progresso: (etapa, p) => progresso({ contar: 'Contando quem jogou os mesmos jogos', treinar: 'Treinando as relações (a parte mais demorada)', gravar: 'Gravando o arquivo' }[etapa], 0.5 + 0.48 * p) });
    const destino = arquivoRelacoes(pasta);
    writeFileSync(destino + '.novo', gzipSync(JSON.stringify({ fonte: 'UCSD Steam Video Game and Bundle Data' + (avaliacoes ? '; Game Recommendations on Steam (CC0)' : ''), avaliacoes, pessoas, criado: new Date().toISOString(), jogos, vizinhos, pesos })));
    renameSync(destino + '.novo', destino);
    progresso('Pronto', 1);
    return { jogos: jogos.length, pessoas, aviso };
  } finally { if (!opcoes.arquivo) rmSync(bruto, { force: true }); }
}

/* ---------- comando: node src/adaptadores/jogos/bibliotecas.js [--arquivo=caminho] ---------- */
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { config } = await import('../../config.js');
  let ultima = '';
  const progresso = (mensagem, p) => {
    if (process.send) process.send({ mensagem, progresso: p });
    else if (mensagem.split(':')[0] !== ultima) { ultima = mensagem.split(':')[0]; console.log(ultima + '…'); }
  };
  const inicio = Date.now();
  try {
    const r = await treinar(config.dados, progresso, { arquivo: process.argv.find((a) => a.startsWith('--arquivo='))?.slice(10) });
    console.log(`Relações de ${r.jogos} jogos (${r.pessoas} jogadores) gravadas em ${arquivoRelacoes(config.dados)}, em ${Math.round((Date.now() - inicio) / 1000)} s.`);
  } catch (e) { if (process.send) process.send({ erro: e.message }); console.error(e.message); process.exitCode = 1; }
}
