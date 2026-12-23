/**
 * Relações entre filmes tiradas do MovieLens ("quem gostou deste também gostou daquele").
 *
 * O servidor só lê o arquivo pronto (Relacoes). O treino é um comando à parte (make movielens ou o botão das
 * configurações), que roda este mesmo arquivo num processo próprio: baixa o ml-32m da fonte oficial, treina,
 * grava dados/movielens/relacoes.json.gz e apaga os dados brutos.
 *
 * Modelo: EASE (src/util/ease.js), com quem gostou de quê: nota acima da média da própria pessoa. Nos usuários fora
 * do treino acerta bem mais que a semelhança de cosseno (docs/filmes.md).
 */
import { createReadStream, createWriteStream, mkdirSync, openSync, readSync, renameSync, rmSync, statSync, writeFileSync, closeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createInflateRaw, gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compartilhado, relacoesEntreItens, RelacoesGravadas } from '../../util/ease.js';

const FONTE = 'https://files.grouplens.org/datasets/movielens/ml-32m.zip';
const MIN_NOTAS_FILME = 500;    // filme com menos avaliações que isto fica fora
const MIN_PARES = 50;           // e cada relação precisa de tantas pessoas que gostaram dos dois
const VIZINHOS = 100;
const LAMBDA = 500;

export const arquivoRelacoes = (pasta) => join(pasta, 'movielens', 'relacoes.json.gz');

/** O arquivo pronto, em memória. Sem o arquivo, existe = false e o sinal fica desligado. */
export class Relacoes extends RelacoesGravadas {
  constructor(pasta) { super(arquivoRelacoes(pasta), 'filmes'); }
}

/* ---------- leitura do zip em fluxo: nada é extraído no disco ---------- */
function abrirZip(caminho) {
  const fd = openSync(caminho, 'r'), tam = statSync(caminho).size;
  const cauda = Buffer.alloc(Math.min(65557, tam));
  readSync(fd, cauda, 0, cauda.length, tam - cauda.length);
  const f = cauda.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (f < 0) throw new Error('O arquivo do MovieLens não é um .zip.');
  const total = cauda.readUInt16LE(f + 10), dir = Buffer.alloc(cauda.readUInt32LE(f + 12));
  readSync(fd, dir, 0, dir.length, cauda.readUInt32LE(f + 16));
  const entradas = {};
  for (let p = 0, i = 0; i < total; i++) {
    const n = dir.readUInt16LE(p + 28);
    entradas[dir.toString('utf8', p + 46, p + 46 + n).split('/').pop()] = { tam: dir.readUInt32LE(p + 20), pos: dir.readUInt32LE(p + 42) };
    p += 46 + n + dir.readUInt16LE(p + 30) + dir.readUInt16LE(p + 32);
  }
  return {
    fechar: () => closeSync(fd),
    fluxo(nome) {
      const e = entradas[nome], cab = Buffer.alloc(30);
      if (!e) throw new Error(`O zip do MovieLens não tem ${nome}.`);
      readSync(fd, cab, 0, 30, e.pos);
      const inicio = e.pos + 30 + cab.readUInt16LE(26) + cab.readUInt16LE(28);
      return createReadStream(caminho, { start: inicio, end: inicio + e.tam - 1, highWaterMark: 1 << 20 }).pipe(createInflateRaw({ chunkSize: 1 << 20 }));
    },
  };
}

/** userId,movieId,nota,data: os dígitos da nota viram um inteiro (4.5 → 45). */
async function lerNotas(zip, aoLer) {
  let campo = 0, v = 0, u = 0, m = 0, r = 0, cabecalho = true;
  for await (const b of zip.fluxo('ratings.csv')) for (let k = 0; k < b.length; k++) {
    const c = b[k];
    if (cabecalho) { if (c === 10) cabecalho = false; continue; }
    if (c === 44) { if (campo === 0) u = v; else if (campo === 1) m = v; else if (campo === 2) r = v; campo++; v = 0; }
    else if (c === 10) { aoLer(u, m, r); campo = 0; v = 0; }
    else if (campo < 3 && c >= 48 && c <= 57) v = v * 10 + c - 48;
  }
}

async function baixar(destino, progresso) {
  const [r, md5] = await Promise.all([fetch(FONTE), fetch(FONTE + '.md5').then((x) => x.text())]);
  if (!r.ok) throw new Error('O GroupLens respondeu com erro ' + r.status + '.');
  const total = +r.headers.get('content-length') || 0, soma = createHash('md5'), saida = createWriteStream(destino);
  let lido = 0;
  for await (const b of r.body) {
    soma.update(b); lido += b.length;
    if (!saida.write(b)) await new Promise((ok) => saida.once('drain', ok));
    progresso(`Baixando o MovieLens: ${Math.round(lido / 1e6)} de ${Math.round(total / 1e6)} MB`, total ? 0.5 * lido / total : null);
  }
  await new Promise((ok, falha) => saida.end((e) => e ? falha(e) : ok()));
  if (soma.digest('hex') !== md5.trim().split(/\s+/)[0]) throw new Error('O arquivo do MovieLens chegou corrompido. Tente de novo.');
}

/* ---------- treino ---------- */
/**
 * Treina e grava o arquivo. opcoes.zip usa um zip já baixado, sem apagá-lo.
 */
export async function treinar(pasta, progresso, opcoes = {}) {
  const dir = join(pasta, 'movielens'), bruto = opcoes.zip || join(dir, 'ml-32m.zip');
  mkdirSync(dir, { recursive: true });
  try {
    if (!opcoes.zip) await baixar(bruto, progresso);
    progresso('Lendo 32 milhões de avaliações', 0.5);
    const zip = abrirZip(bruto);
    let links = '';
    for await (const b of zip.fluxo('links.csv')) links += b;
    const tmdb = new Map();
    for (const l of links.split('\n').slice(1)) { const [m, , t] = l.trim().split(','); if (+t) tmdb.set(+m, +t); }
    // 1ª leitura: quantas avaliações tem cada filme e cada usuário; 2ª: só os filmes que ficam
    const porFilme = new Map(); let total = 0, usuarios = 0;
    await lerNotas(zip, (u, m) => { porFilme.set(m, (porFilme.get(m) || 0) + 1); total++; if (u > usuarios) usuarios = u; });
    const filmes = [...porFilme].filter(([m, n]) => n >= MIN_NOTAS_FILME && tmdb.has(m)).sort((a, b) => b[1] - a[1]).map(([m]) => m);
    const indice = new Map(filmes.map((m, i) => [m, i])), n = filmes.length;
    const inicio = compartilhado(Uint32Array, usuarios + 2), item = compartilhado(Uint16Array, total);
    let atual = 0, k = 0, linha = [];
    // só entra o que a pessoa avaliou acima da própria média
    const fechar = () => {
      if (!atual) return;
      const media = linha.reduce((s, x) => s + x[1], 0) / linha.length;
      for (const [m, r] of linha) { const i = r > media ? indice.get(m) : undefined; if (i !== undefined) item[k++] = i; }
      linha = [];
    };
    await lerNotas(zip, (u, m, r) => { if (u !== atual) { fechar(); while (atual < u) inicio[++atual] = k; } linha.push([m, r]); });
    fechar(); inicio[usuarios + 1] = k;
    zip.fechar();
    const { vizinhos, pesos } = await relacoesEntreItens({ inicio, item, itens: n, minPares: MIN_PARES, lambda: LAMBDA, vizinhos: VIZINHOS,
      progresso: (etapa, p) => progresso({ contar: 'Contando quem gostou dos mesmos filmes', treinar: 'Treinando as relações', gravar: 'Gravando o arquivo' }[etapa], 0.65 + 0.3 * p) });
    const destino = arquivoRelacoes(pasta);
    writeFileSync(destino + '.novo', gzipSync(JSON.stringify({ fonte: 'MovieLens ml-32m', criado: new Date().toISOString(), filmes: filmes.map((m) => tmdb.get(m)), vizinhos, pesos })));
    renameSync(destino + '.novo', destino);
    progresso('Pronto', 1);
    return { filmes: n, usuarios, avaliacoes: total };
  } finally { if (!opcoes.zip) rmSync(bruto, { force: true }); }
}

/* ---------- comando: node src/adaptadores/filmes/movielens.js [--zip=caminho] ---------- */
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { config } = await import('../../config.js');
  let ultima = '';
  const progresso = (mensagem, p) => {
    if (process.send) process.send({ mensagem, progresso: p });
    else if (mensagem.split(':')[0] !== ultima) { ultima = mensagem.split(':')[0]; console.log(mensagem.split(':')[0] + '…'); }
  };
  const zip = process.argv.find((a) => a.startsWith('--zip='))?.slice(6);
  const inicio = Date.now();
  try {
    const r = await treinar(config.dados, progresso, { zip });
    console.log(`Relações de ${r.filmes} filmes gravadas em ${arquivoRelacoes(config.dados)}, em ${Math.round((Date.now() - inicio) / 1000)} s.`);
  } catch (e) { if (process.send) process.send({ erro: e.message }); console.error(e.message); process.exitCode = 1; }
}
