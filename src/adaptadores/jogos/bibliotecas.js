/**
 * Relações entre jogos tiradas de bibliotecas públicas da Steam ("quem jogou bastante este também jogou aquele").
 * É o papel do MovieLens nos filmes: o servidor só lê o arquivo pronto; o treino é um comando à parte
 * (make bibliotecas ou o botão nos ajustes), que baixa a base, treina, grava dados/bibliotecas/relacoes.json.gz e
 * apaga os dados brutos. O arquivo gerado não vai no Git.
 *
 * Base: Steam Video Game and Bundle Data (Kang e McAuley, UCSD): 88 mil bibliotecas, com o tempo de cada jogo.
 * Tem quase só jogos lançados até 2017; os mais novos entram pelos outros sinais (motor.js).
 */
import { createReadStream, createWriteStream, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { createGunzip, gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compartilhado, relacoesEntreItens, RelacoesGravadas } from '../../util/ease.js';

const FONTE = 'https://mcauleylab.ucsd.edu/public_datasets/data/steam/australian_users_items.json.gz';
const MIN_MINUTOS = 60;        // uma hora ou mais: a pessoa jogou de verdade
const MIN_JOGADORES = 80;      // jogo com menos gente que isto fica fora
const MIN_PARES = 15;          // e cada relação precisa de tantas pessoas em comum
const VIZINHOS = 100;
const LAMBDA = 200;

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
    progresso(`Baixando as bibliotecas: ${Math.round(lido / 1e6)} de ${Math.round(total / 1e6)} MB`, total ? 0.6 * lido / total : null);
  }
  await new Promise((ok, falha) => saida.end((e) => e ? falha(e) : ok()));
  if (total && lido !== total) throw new Error('A base de bibliotecas chegou incompleta. Tente de novo.');
}

/** Treina e grava o arquivo. opcoes.arquivo usa uma base já baixada, sem apagá-la; opcoes.fora(pessoa, jogos) tira pessoas (para o teste). */
export async function treinar(pasta, progresso, opcoes = {}) {
  const dir = join(pasta, 'bibliotecas'), bruto = opcoes.arquivo || join(dir, 'bibliotecas.json.gz');
  mkdirSync(dir, { recursive: true });
  try {
    if (!opcoes.arquivo) await baixar(bruto, progresso);
    progresso('Lendo as bibliotecas', 0.6);
    const pessoas = [], jogadores = new Map();
    await lerBibliotecas(bruto, (pessoa, jogos) => {
      if (opcoes.fora?.(pessoa, jogos)) return;
      const l = jogos.filter((j) => j[1] >= MIN_MINUTOS).map((j) => j[0]);
      if (l.length < 2) return;
      pessoas.push(Uint32Array.from(l));
      for (const j of l) jogadores.set(j, (jogadores.get(j) || 0) + 1);
    });
    const jogos = [...jogadores].filter(([, n]) => n >= MIN_JOGADORES).sort((a, b) => b[1] - a[1]).map(([j]) => j);
    const indice = new Map(jogos.map((j, i) => [j, i]));
    const inicio = compartilhado(Uint32Array, pessoas.length + 2), item = compartilhado(Uint16Array, pessoas.reduce((s, l) => s + l.length, 0));
    let k = 0;
    pessoas.forEach((l, u) => { inicio[u + 1] = k; for (const j of l) { const i = indice.get(j); if (i !== undefined) item[k++] = i; } });
    inicio[pessoas.length + 1] = k;
    const { vizinhos, pesos } = await relacoesEntreItens({ inicio, item, itens: jogos.length, minPares: MIN_PARES, lambda: LAMBDA, vizinhos: VIZINHOS,
      progresso: (etapa, p) => progresso({ contar: 'Contando quem jogou os mesmos jogos', treinar: 'Treinando as relações', gravar: 'Gravando o arquivo' }[etapa], 0.7 + 0.25 * p) });
    const destino = arquivoRelacoes(pasta);
    writeFileSync(destino + '.novo', gzipSync(JSON.stringify({ fonte: 'UCSD Steam Video Game and Bundle Data', criado: new Date().toISOString(), jogos, vizinhos, pesos })));
    renameSync(destino + '.novo', destino);
    progresso('Pronto', 1);
    return { jogos: jogos.length, pessoas: pessoas.length };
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
    console.log(`Relações de ${r.jogos} jogos (${r.pessoas} bibliotecas) gravadas em ${arquivoRelacoes(config.dados)}, em ${Math.round((Date.now() - inicio) / 1000)} s.`);
  } catch (e) { if (process.send) process.send({ erro: e.message }); console.error(e.message); process.exitCode = 1; }
}
