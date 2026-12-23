/**
 * Notas de outros sites. IMDb: o arquivo público title.ratings (uso não comercial), guardado compacto em
 * dados/imdb/ e atualizado a cada 7 dias. Rotten Tomatoes: OMDb, com chave opcional, só para os filmes exibidos.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createGunzip } from 'node:zlib';
import { Readable } from 'node:stream';
import { chave } from '../../config.js';
import { lerCacheVarios, gravarCache } from '../../banco.js';
import { buscarComPrazo, emParalelo } from '../../util/comum.js';

const FONTE = 'https://datasets.imdbws.com/title.ratings.tsv.gz';
const VALIDADE = 7 * 864e5, REGISTRO = 9;   // id (4 bytes), votos (4), nota × 10 (1)

export class NotasImdb {
  constructor(pasta) { this.caminho = join(pasta, 'imdb', 'notas.bin'); this.dados = null; this.baixando = null; }

  /** Baixa se faltar ou estiver velho. Com arquivo velho, atualiza em segundo plano e segue com ele. */
  async preparar() {
    const existe = existsSync(this.caminho);
    if (existe && !this.dados) this.dados = readFileSync(this.caminho);
    if (existe && Date.now() - statSync(this.caminho).mtimeMs < VALIDADE) return;
    this.baixando ||= this.baixar().catch((e) => console.warn('Notas do IMDb não atualizadas:', e.message)).finally(() => { this.baixando = null; });
    if (!existe) await this.baixando;
  }

  async baixar() {
    const r = await fetch(FONTE);
    if (!r.ok) throw new Error('resposta ' + r.status);
    const linhas = [];
    let resto = '';
    for await (const b of Readable.fromWeb(r.body).pipe(createGunzip())) {
      const partes = (resto + b.toString('latin1')).split('\n');
      resto = partes.pop();
      for (const l of partes) { const m = /^tt(\d+)\t([\d.]+)\t(\d+)/.exec(l); if (m && +m[3] >= 50) linhas.push([+m[1], +m[3], Math.round(+m[2] * 10)]); }
    }
    if (linhas.length < 1000) throw new Error('arquivo inesperado');
    linhas.sort((a, b) => a[0] - b[0]);
    const d = Buffer.alloc(linhas.length * REGISTRO);
    linhas.forEach(([id, v, n], i) => { d.writeUInt32LE(id, i * REGISTRO); d.writeUInt32LE(v, i * REGISTRO + 4); d[i * REGISTRO + 8] = n; });
    mkdirSync(join(this.caminho, '..'), { recursive: true });
    writeFileSync(this.caminho + '.novo', d); renameSync(this.caminho + '.novo', this.caminho);
    this.dados = d;
  }

  /** { nota, votos } de um id "tt0123456", ou null. */
  de(imdb) {
    const alvo = +String(imdb || '').slice(2);
    if (!this.dados || !alvo) return null;
    for (let a = 0, b = this.dados.length / REGISTRO - 1; a <= b;) {
      const m = (a + b) >> 1, id = this.dados.readUInt32LE(m * REGISTRO);
      if (id === alvo) return { nota: this.dados[m * REGISTRO + 8] / 10, votos: this.dados.readUInt32LE(m * REGISTRO + 4) };
      if (id < alvo) a = m + 1; else b = m - 1;
    }
    return null;
  }
}

/** Rotten Tomatoes pelo OMDb: { id do TMDB: porcentagem ou null }. Sem chave, vazio. Cache de 30 dias. */
export async function notasRotten(db, filmes) {
  const k = chave('omdb').trim(), out = {};
  if (!k) return out;
  const doCache = lerCacheVarios(db, filmes.map((f) => 'omdb:' + f.imdb)), faltam = [];
  for (const f of filmes) { const v = doCache.get('omdb:' + f.imdb); if (v) out[f.id] = v.rt; else if (/^tt\d+$/.test(f.imdb)) faltam.push(f); }
  await emParalelo(faltam, 5, async (f) => {
    const r = await buscarComPrazo(`https://www.omdbapi.com/?i=${f.imdb}&apikey=${encodeURIComponent(k)}`, 8000).catch(() => null);
    if (!r?.ok) return;   // limite diário ou chave recusada: tenta de novo em outra hora
    const j = await r.json();
    if (j.Response === 'False' && !/not found|incorrect imdb/i.test(j.Error || '')) return;
    const valor = parseInt(j.Ratings?.find((x) => x.Source === 'Rotten Tomatoes')?.Value), rt = Number.isFinite(valor) ? valor : null;
    gravarCache(db, 'omdb:' + f.imdb, { rt }, 30 * 86400);
    out[f.id] = rt;
  });
  return out;
}
