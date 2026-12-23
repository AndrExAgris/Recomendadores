/**
 * Relações entre filmes tiradas do MovieLens ("quem gostou deste também gostou daquele").
 *
 * O servidor só lê o arquivo pronto (Relacoes). O treino é um comando à parte (make movielens ou o botão das
 * configurações), que roda este mesmo arquivo num processo próprio: baixa o ml-32m da fonte oficial, treina,
 * grava dados/movielens/relacoes.json.gz e apaga os dados brutos.
 *
 * Modelo: EASE (Steck, 2019), uma regressão linear de filme para filme com solução fechada. Com X = quem gostou de
 * quê (nota acima da média da própria pessoa), G = XᵀX e P = (G + λI)⁻¹, o peso do filme i para o filme j é
 * −P[i,j] / P[j,j]. Nos usuários fora do treino acerta bem mais que a semelhança de cosseno (docs/filmes.md).
 */
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync, closeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createInflateRaw, gunzipSync, gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FONTE = 'https://files.grouplens.org/datasets/movielens/ml-32m.zip';
const MIN_NOTAS_FILME = 500;    // filme com menos avaliações que isto fica fora
const MIN_PARES = 50;           // e cada relação precisa de tantas pessoas que gostaram dos dois
const VIZINHOS = 100;
const LAMBDA = 500;
const BLOCO = 48;

export const arquivoRelacoes = (pasta) => join(pasta, 'movielens', 'relacoes.json.gz');

/** O arquivo pronto, em memória. Sem o arquivo, existe = false e o sinal fica desligado. */
export class Relacoes {
  constructor(pasta) { this.caminho = arquivoRelacoes(pasta); this.lidoEm = null; this.recarregar(); }

  /** Relê se o arquivo mudou (treinado de novo ou copiado de outro servidor). */
  recarregar() {
    const em = existsSync(this.caminho) ? statSync(this.caminho).mtimeMs : 0;
    if (em === this.lidoEm) return;
    this.lidoEm = em; this.vizinhos = new Map(); this.criado = null;
    if (!em) return;
    try {
      const d = JSON.parse(gunzipSync(readFileSync(this.caminho)));
      d.filmes.forEach((id, i) => this.vizinhos.set(id, { ids: d.vizinhos[i].map((k) => d.filmes[k]), pesos: d.pesos[i] }));
      this.criado = d.criado;
    } catch (e) { console.warn('Arquivo do MovieLens ilegível, sigo sem ele:', e.message); this.vizinhos = new Map(); }
  }

  get existe() { return this.vizinhos.size > 0; }
  /** O filme está no arquivo? (fora dele o sinal é "não sei", não zero) */
  conhece(id) { return this.vizinhos.has(id); }
  de(id) { return this.vizinhos.get(id) || null; }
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
const compartilhado = (T, n) => new T(new SharedArrayBuffer(n * T.BYTES_PER_ELEMENT));

/** Roda uma etapa em todas as threads. */
function emThreads(dados) {
  const n = Math.max(1, Math.min(8, availableParallelism() - 2));
  const controle = compartilhado(Int32Array, 4);
  return Promise.all(Array.from({ length: n }, (_, i) => new Promise((ok, falha) => {
    new Worker(fileURLToPath(import.meta.url), { workerData: { ...dados, controle, n, i } }).on('error', falha).on('exit', (c) => c ? falha(new Error('O treino parou no meio.')) : ok());
  })));
}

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
    progresso('Contando quem gostou dos mesmos filmes', 0.65);
    const G = compartilhado(Float32Array, n * n);
    // a mesma contagem pelo lado do filme: quem gostou dele
    const inicioF = compartilhado(Uint32Array, n + 1), quem = compartilhado(Uint32Array, k);
    for (let q = 0; q < k; q++) inicioF[item[q] + 1]++;
    for (let i = 0; i < n; i++) inicioF[i + 1] += inicioF[i];
    const p = inicioF.slice();
    for (let u = 1; u <= usuarios; u++) for (let q = inicio[u]; q < inicio[u + 1]; q++) quem[p[item[q]]++] = u;
    await emThreads({ etapa: 'contar', G, tamanho: n, inicio, item, inicioF, quem });
    // pares com gente de menos: guardados antes de inverter, porque a inversão reescreve G
    const poucos = new Uint8Array(n * n);
    for (let q = 0; q < G.length; q++) if (G[q] < MIN_PARES) poucos[q] = 1;
    for (let i = 0; i < n; i++) G[i * n + i] += LAMBDA;
    progresso('Treinando as relações', 0.75);
    await emThreads({ etapa: 'inverter', G, tamanho: n });
    progresso('Gravando o arquivo', 0.95);
    const vizinhos = [], pesos = [];
    for (let i = 0; i < n; i++) {
      const l = [];
      for (let j = 0; j < n; j++) if (j !== i && !poucos[i * n + j]) { const w = -G[i * n + j] / G[j * n + j]; if (w > 0) l.push([j, w]); }
      l.sort((a, b) => b[1] - a[1]); l.length = Math.min(l.length, VIZINHOS);
      vizinhos.push(l.map((x) => x[0])); pesos.push(l.map((x) => +x[1].toFixed(4)));
    }
    const destino = arquivoRelacoes(pasta);
    writeFileSync(destino + '.novo', gzipSync(JSON.stringify({ fonte: 'MovieLens ml-32m', criado: new Date().toISOString(), filmes: filmes.map((m) => tmdb.get(m)), vizinhos, pesos })));
    renameSync(destino + '.novo', destino);
    progresso('Pronto', 1);
    return { filmes: n, usuarios, avaliacoes: total };
  } finally { if (!opcoes.zip) rmSync(bruto, { force: true }); }
}

/* ---------- etapas paralelas ---------- */
function contar({ G, tamanho: n, inicio, item, inicioF, quem, controle }) {
  for (;;) {
    const i = Atomics.add(controle, 0, 1);
    if (i >= n) return;
    const linha = G.subarray(i * n, i * n + n);
    for (let q = inicioF[i]; q < inicioF[i + 1]; q++) { const u = quem[q]; for (let j = inicio[u]; j < inicio[u + 1]; j++) linha[item[j]]++; }
  }
}

/** Inversão no lugar (Gauss-Jordan em blocos): cada thread cuida de uma faixa de linhas e espera as outras por etapa. */
function inverter({ G: A, tamanho: N, controle, n, i: eu }) {
  let rodada = 0;
  const esperar = () => {
    rodada++;
    if (Atomics.add(controle, 1, 1) === n - 1) { Atomics.store(controle, 1, 0); Atomics.store(controle, 2, rodada); Atomics.notify(controle, 2); }
    else while (Atomics.load(controle, 2) < rodada) Atomics.wait(controle, 2, rodada - 1);
  };
  const de = Math.floor(N * eu / n), ate = Math.floor(N * (eu + 1) / n);
  const D = new Float64Array(BLOCO * BLOCO), L = new Float64Array(BLOCO * N), w = new Float64Array(BLOCO);
  for (let b = 0; b < N; b += BLOCO) {
    const t = Math.min(BLOCO, N - b);
    // todas as threads invertem o mesmo bloco da diagonal e copiam as linhas dele
    for (let r = 0; r < t; r++) for (let c = 0; c < t; c++) D[r * t + c] = A[(b + r) * N + b + c];
    for (let p = 0; p < t; p++) {
      const d = 1 / D[p * t + p]; D[p * t + p] = 1;
      for (let c = 0; c < t; c++) D[p * t + c] *= d;
      for (let r = 0; r < t; r++) if (r !== p) { const f = D[r * t + p]; D[r * t + p] = 0; for (let c = 0; c < t; c++) D[r * t + c] -= f * D[p * t + c]; }
    }
    // linhas do bloco já multiplicadas pela inversa
    L.fill(0);
    for (let r = 0; r < t; r++) for (let s = 0; s < t; s++) { const f = D[r * t + s], o = (b + s) * N, l = r * N; for (let c = 0; c < N; c++) L[l + c] += f * A[o + c]; }
    esperar();
    for (let r = de; r < ate; r++) {
      if (r >= b && r < b + t) continue;
      const o = r * N;
      for (let s = 0; s < t; s++) w[s] = A[o + b + s];
      let s = 0;
      for (; s + 3 < t; s += 4) {
        const a0 = w[s], a1 = w[s + 1], a2 = w[s + 2], a3 = w[s + 3], l0 = s * N, l1 = l0 + N, l2 = l1 + N, l3 = l2 + N;
        for (let c = 0; c < N; c++) A[o + c] -= a0 * L[l0 + c] + a1 * L[l1 + c] + a2 * L[l2 + c] + a3 * L[l3 + c];
      }
      for (; s < t; s++) { const f = w[s], l = s * N; for (let c = 0; c < N; c++) A[o + c] -= f * L[l + c]; }
      for (let c = 0; c < t; c++) { let v = 0; for (let q = 0; q < t; q++) v -= w[q] * D[q * t + c]; A[o + b + c] = v; }
    }
    esperar();
    for (let r = Math.max(de, b); r < Math.min(ate, b + t); r++) {
      const o = r * N, l = (r - b) * N;
      for (let c = 0; c < N; c++) A[o + c] = L[l + c];
      for (let c = 0; c < t; c++) A[o + b + c] = D[(r - b) * t + c];
    }
    esperar();
    if (eu === 0 && b % (BLOCO * 10) === 0) parentPort?.postMessage(b / N);
  }
}

if (!isMainThread && workerData?.etapa) (workerData.etapa === 'contar' ? contar : inverter)(workerData);

/* ---------- comando: node src/adaptadores/filmes/movielens.js [--zip=caminho] ---------- */
if (isMainThread && process.argv[1] === fileURLToPath(import.meta.url)) {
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
