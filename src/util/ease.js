/**
 * Relações entre itens tiradas de muitas pessoas ("quem gostou deste também gostou daquele"), para os filmes
 * (MovieLens) e os jogos (bibliotecas públicas da Steam).
 *
 * Modelo: EASE (Steck, 2019), uma regressão linear de item para item com solução fechada. Com X = quem gostou de
 * quê, G = XᵀX e P = (G + λI)⁻¹, o peso do item i para o item j é −P[i,j] / P[j,j]. Roda em várias threads.
 */
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const BLOCO = 48;
export const compartilhado = (T, n) => new T(new SharedArrayBuffer(n * T.BYTES_PER_ELEMENT));

/** Um arquivo de relações pronto, em memória: { criado, <campo>: [ids], vizinhos, pesos }. Sem o arquivo, existe = false. */
export class RelacoesGravadas {
  constructor(caminho, campo) { this.caminho = caminho; this.campo = campo; this.lidoEm = null; this.recarregar(); }

  /** Relê se o arquivo mudou (treinado de novo ou copiado de outro servidor). */
  recarregar() {
    const em = existsSync(this.caminho) ? statSync(this.caminho).mtimeMs : 0;
    if (em === this.lidoEm) return;
    this.lidoEm = em; this.vizinhos = new Map(); this.criado = null;
    if (!em) return;
    try {
      const d = JSON.parse(gunzipSync(readFileSync(this.caminho))), ids = d[this.campo];
      ids.forEach((id, i) => this.vizinhos.set(id, { ids: d.vizinhos[i].map((k) => ids[k]), pesos: d.pesos[i] }));
      this.criado = d.criado;
    } catch (e) { console.warn('Arquivo de relações ilegível, sigo sem ele:', e.message); this.vizinhos = new Map(); }
  }

  get existe() { return this.vizinhos.size > 0; }
  /** O item está no arquivo? (fora dele o sinal é "não sei", não zero) */
  conhece(id) { return this.vizinhos.has(id); }
  de(id) { return this.vizinhos.get(id) || null; }
}

/** Roda uma etapa em todas as threads. */
function emThreads(dados) {
  const n = Math.max(1, Math.min(8, availableParallelism() - 2));
  const controle = compartilhado(Int32Array, 4);
  return Promise.all(Array.from({ length: n }, (_, i) => new Promise((ok, falha) => {
    new Worker(fileURLToPath(import.meta.url), { workerData: { ...dados, controle, n, i } }).on('error', falha).on('exit', (c) => c ? falha(new Error('O treino parou no meio.')) : ok());
  })));
}

/**
 * inicio e item (compartilhados): os itens da pessoa u são item[inicio[u]] até item[inicio[u + 1] - 1], com u a
 * partir de 1. itens: quantos itens há. Relação com menos de minPares pessoas em comum fica fora.
 * Devolve { vizinhos: [[j, ...]], pesos: [[w, ...]] }, do mais forte para o mais fraco. progresso(etapa, 0 a 1).
 */
export async function relacoesEntreItens({ inicio, item, itens: n, minPares, lambda, vizinhos: maximo, progresso = () => {} }) {
  progresso('contar', 0);
  const pessoas = inicio.length - 2, k = inicio[pessoas + 1], G = compartilhado(Float32Array, n * n);
  // a mesma contagem pelo lado do item: quem gostou dele
  const inicioF = compartilhado(Uint32Array, n + 1), quem = compartilhado(Uint32Array, k);
  for (let q = 0; q < k; q++) inicioF[item[q] + 1]++;
  for (let i = 0; i < n; i++) inicioF[i + 1] += inicioF[i];
  const p = inicioF.slice();
  for (let u = 1; u <= pessoas; u++) for (let q = inicio[u]; q < inicio[u + 1]; q++) quem[p[item[q]]++] = u;
  await emThreads({ etapa: 'contar', G, tamanho: n, inicio, item, inicioF, quem });
  // pares com gente de menos: guardados antes de inverter, porque a inversão reescreve G
  const poucos = new Uint8Array(n * n);
  for (let q = 0; q < G.length; q++) if (G[q] < minPares) poucos[q] = 1;
  for (let i = 0; i < n; i++) G[i * n + i] += lambda;
  progresso('treinar', 0.33);
  await emThreads({ etapa: 'inverter', G, tamanho: n });
  progresso('gravar', 1);
  const vizinhos = [], pesos = [];
  for (let i = 0; i < n; i++) {
    const l = [];
    for (let j = 0; j < n; j++) if (j !== i && !poucos[i * n + j]) { const w = -G[i * n + j] / G[j * n + j]; if (w > 0) l.push([j, w]); }
    l.sort((a, b) => b[1] - a[1]); l.length = Math.min(l.length, maximo);
    vizinhos.push(l.map((x) => x[0])); pesos.push(l.map((x) => +x[1].toFixed(4)));
  }
  return { vizinhos, pesos };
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
