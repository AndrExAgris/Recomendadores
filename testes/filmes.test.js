import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { lerZip } from '../src/util/zip.js';
import { lerCsv } from '../src/util/comum.js';
import { lerExportacao, atributos, qualidade, cfg } from '../src/adaptadores/filmes/index.js';
import { montarHistorico, montarModelo, contribuicao, diversificar } from '../src/motor/index.js';

/** Monta um .zip mínimo (deflate) para o teste do leitor. */
function zip(arquivos) {
  const locais = [], centrais = []; let pos = 0;
  for (const [nome, texto] of Object.entries(arquivos)) {
    const dados = deflateRawSync(Buffer.from(texto)), n = Buffer.from(nome);
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(dados.length, 18); l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(dados.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(pos, 42);
    locais.push(l, n, dados); centrais.push(c, n); pos += 30 + n.length + dados.length;
  }
  const central = Buffer.concat(centrais), fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(Object.keys(arquivos).length, 10); fim.writeUInt32LE(central.length, 12); fim.writeUInt32LE(pos, 16);
  return Buffer.concat([...locais, central, fim]);
}

test('lê o zip e o csv com aspas', () => {
  const a = lerZip(zip({ 'ratings.csv': 'Name,Rating\n"Um, dois",4\n' }));
  assert.deepEqual(lerCsv(a.get('ratings.csv').toString()), [{ Name: 'Um, dois', Rating: '4' }]);
});

test('exportação do Letterboxd: notas, curtidas, favoritos, watchlist e pastas ignoradas', () => {
  const arq = lerZip(zip({
    'profile.csv': 'Username,Given Name,Favorite Films\nana,Ana,https://boxd.it/a\n',
    'watched.csv': 'Date,Name,Year,Letterboxd URI\n2025-01-01,Arrival,2016,https://boxd.it/a\n2025-01-02,Her,2013,https://boxd.it/b\n',
    'ratings.csv': 'Date,Name,Year,Letterboxd URI,Rating\n2025-01-01,Arrival,2016,https://boxd.it/a,5\n',
    'likes/films.csv': 'Date,Name,Year,Letterboxd URI\n2025-01-02,Her,2013,https://boxd.it/b\n',
    'watchlist.csv': 'Date,Name,Year,Letterboxd URI\n2025-01-01,Paprika,2006,x\n2025-01-01,Her,2013,y\n',
    'deleted/watched.csv': 'Date,Name,Year,Letterboxd URI\n2025-01-01,Cats,2019,z\n',
  }));
  const D = lerExportacao(arq);
  assert.equal(D.user, 'ana');
  assert.deepEqual(D.films.map((f) => [f.n, f.r, f.l, f.fav]), [['Arrival', 5, false, true], ['Her', null, true, false]]);
  assert.deepEqual(D.wl.map((f) => f.n), ['Paprika']);
});

const ft = (id, dir, kw, va = 7.5, vc = 5000, coll = null) => ({ id, t: 'F' + id, dir: [[dir, 'D' + dir]], wri: [], prod: [], comp: [], dop: [], cast: [], kw: kw.map((k) => [k, 'k' + k]), g: [878], va, vc, coll });

test('motor: curtidos e favoritos pesam mais, e o diretor de que gosta sobe', () => {
  const obras = [
    { id: 1, n: 'A', gosto: 0.8, curtido: true, favorito: true, ft: ft(1, 10, [1, 2]) },
    { id: 2, n: 'B', gosto: 0.6, curtido: true, favorito: false, ft: ft(2, 10, [1]) },
    { id: 3, n: 'C', gosto: -0.4, curtido: false, favorito: false, ft: ft(3, 20, [3]) },
    { id: 4, n: 'D', gosto: -0.2, curtido: false, favorito: false, ft: ft(4, 20, [3, 4]) },
  ];
  const A = { bonus: 1, qualidade: 1 };
  montarHistorico(obras, A, cfg);
  assert.ok(obras[0].rb > obras[0].gosto && obras[0].rc >= 0.2);
  const M = montarModelo(obras, A, [], cfg);
  const bom = contribuicao(ft(9, 10, [1]), M, cfg).total, ruim = contribuicao(ft(8, 20, [3]), M, cfg).total;
  assert.ok(bom > 0 && ruim < 0, `${bom} ${ruim}`);
  assert.ok(qualidade(8, 10) < qualidade(8, 100000));
  assert.ok(atributos(ft(1, 10, [1])).autor.length === 1);
});

test('motor: diversidade segura 2 por diretor e 1 por franquia no topo', () => {
  const fts = new Map();
  const lista = [];
  for (let i = 1; i <= 8; i++) { const f = ft(i, i <= 4 ? 1 : i, [i], 7.5, 5000, i >= 5 && i <= 6 ? [99, 'Saga'] : null); fts.set(i, f); lista.push({ id: i, score: 10 - i }); }
  const out = diversificar(lista, { lambda: 1 }, cfg, (id) => fts.get(id)).map((c) => c.id);
  assert.deepEqual(out.slice(0, 5), [1, 2, 5, 7, 8]);
});
