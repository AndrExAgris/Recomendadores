import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { lerZip } from '../src/util/zip.js';
import { lerCsv } from '../src/util/comum.js';
import { mkdtempSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lerDuracao, lerExportacao, arquivosDoEnvio } from '../src/adaptadores/filmes/index.js';
import { montarHistorico, montarPerfil, pontuar, conteudo, aplicarAjustes, montarLista, explicar, mesmaEquipe, MODOS } from '../src/adaptadores/filmes/motor.js';
import { Ajustes } from '../src/util/ajustes.js';
import { Relacoes } from '../src/adaptadores/filmes/movielens.js';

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

test('exportação do Letterboxd: notas só do ratings.csv, curtidas, favoritos, watchlist e pastas ignoradas', () => {
  const arq = lerZip(zip({
    'profile.csv': 'Username,Given Name,Favorite Films\nana,Ana,https://boxd.it/a\n',
    'watched.csv': 'Date,Name,Year,Letterboxd URI\n2025-01-01,Arrival,2016,https://boxd.it/a\n2025-01-02,Her,2013,https://boxd.it/b\n',
    'ratings.csv': 'Date,Name,Year,Letterboxd URI,Rating\n2025-01-01,Arrival,2016,https://boxd.it/a,5\n',
    'diary.csv': 'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2025-01-02,Her,2013,https://boxd.it/b,2,Yes,,2025-01-03\n',
    'likes/films.csv': 'Date,Name,Year,Letterboxd URI\n2025-01-02,Her,2013,https://boxd.it/b\n',
    'watchlist.csv': 'Date,Name,Year,Letterboxd URI\n2025-01-01,Paprika,2006,x\n2025-01-01,Her,2013,y\n',
    'deleted/watched.csv': 'Date,Name,Year,Letterboxd URI\n2025-01-01,Cats,2019,z\n',
  }));
  const D = lerExportacao(arq);
  assert.equal(D.user, 'ana');
  assert.deepEqual(D.films.map((f) => [f.n, f.r, f.l, f.fav]), [['Arrival', 5, false, true], ['Her', null, true, false]]);
  assert.deepEqual(D.wl.map((f) => f.n), ['Paprika']);
});

const ft = (id, x = {}) => ({ id, t: 'F' + id, o: 'F' + id, y: 2010, d: '2010-01-01', l: 'en', g: [18], va: 7, vc: 5000, rt: 100, dir: [[1000 + id, 'D' + id]], wri: [], cast: [], kw: [], emp: [], ctry: ['US'], coll: null, ...x });
const visto = (f, r, x = {}) => ({ id: f.id, n: f.t, ft: f, r, l: false, fav: false, ...x });
const semRede = { vizinhos: null, recomendados: new Map() };
function cenario(vistos, candidatos) {
  const P = montarPerfil(montarHistorico(vistos), [...vistos.map((f) => f.ft), ...candidatos]);
  return { P, cs: pontuar(P, candidatos, semRede), ftDe: (id) => [...vistos.map((f) => f.ft), ...candidatos].find((f) => f.id === id) };
}

test('gosto: em relação à própria média; sem nota é neutro; curtida e favorito são fortes mesmo com nota baixa', () => {
  const { filmes, media } = montarHistorico([visto(ft(1), 5), visto(ft(2), 3), visto(ft(3), 1), visto(ft(4), null), visto(ft(5), 2, { l: true }), visto(ft(6), 1, { fav: true })]);
  assert.equal(media, 12 / 5);
  assert.ok(filmes[0].e > 0 && filmes[2].e < 0);
  assert.equal(filmes[3].e, 0);
  assert.ok(filmes[4].e >= 1 && filmes[5].e >= 2);
});

test('uma coincidência isolada pesa muito menos que um diretor repetido', () => {
  const outros = Array.from({ length: 40 }, (_, i) => ft(200 + i, { kw: [[500 + i, 't' + i]] }));
  const vistos = [1, 2, 3].map((i) => visto(ft(i, { dir: [[7, 'Bom']] }), 5)).concat([visto(ft(4, { kw: [[9, 'melancólico']] }), 5), ...[5, 6, 7, 8].map((i) => visto(ft(i), 2))]);
  const doDiretor = ft(100, { dir: [[7, 'Bom']] }), coincidencia = ft(101, { kw: [[9, 'melancólico'], ...Array.from({ length: 12 }, (_, i) => [900 + i, 'x' + i])] });
  const { P } = cenario(vistos, [doDiretor, coincidencia, ...outros]);
  assert.ok(conteudo(P, doDiretor).total > 3 * conteudo(P, coincidencia).total);
});

/** 30 filmes com gêneros e diretores variados, para os ajustes e a lista. */
function muitos(n = 30) {
  return Array.from({ length: n }, (_, i) => ft(100 + i, { g: [i % 2 ? 35 : 28], dir: [[i % 5, 'Dir' + (i % 5)]], y: 1980 + (i % 4) * 10, vc: 200 + i * 900, coll: i < 4 ? [77, 'Saga'] : null, kw: [[i % 7, 'k' + (i % 7)]] }));
}
const vistosBase = [visto(ft(1, { g: [28], kw: [[1, 'k1']] }), 5), visto(ft(2, { g: [28] }), 4), visto(ft(3, { g: [35] }), 2), visto(ft(4, { g: [35] }), 3)];

test('ajustes: mais sobe, menos desce, nenhuma bloqueia e sem ajustes volta ao que era', () => {
  const { P, cs, ftDe } = cenario(vistosBase, muitos());
  const com = (...a) => aplicarAjustes(P, cs, a, { vizinhos: null, ftDe });
  const media = (l) => { const p = l.map((c, i) => c.ft.g[0] === 35 ? i : -1).filter((i) => i >= 0); return p.reduce((a, b) => a + b, 0) / p.length; };
  const normal = com();
  assert.ok(media(com({ alvo: 'genero:35', acao: 'mais', nome: 'Comédia' })) < media(normal));
  assert.ok(media(com({ alvo: 'genero:28', acao: 'menos', nome: 'Ação' })) < media(normal));
  assert.equal(com({ alvo: 'genero:28', acao: 'menos', nome: 'Ação' }).length, 30, 'menos não bloqueia');
  assert.ok(com({ alvo: 'genero:35', acao: 'nenhuma', nome: 'Comédia' }).every((c) => c.ft.g[0] !== 35));
  assert.equal(com({ alvo: 'filme:105', acao: 'nenhuma', nome: 'F105' }).length, 29, 'este filme bloqueia só ele');
  assert.deepEqual(com().map((c) => c.id), normal.map((c) => c.id));
  const x = com({ alvo: 'genero:35', acao: 'mais', nome: 'Comédia' }).find((c) => c.ft.g[0] === 35);
  assert.equal(explicar(P, x)[0].tipo, 'ajuste');
});

test('lista: um por franquia, dois por diretor em 20 e "mais" não enche a lista', () => {
  const candidatos = Array.from({ length: 60 }, (_, i) => ft(100 + i, { g: [i % 6 ? 28 : 35], dir: [[i % 25, 'Dir' + (i % 25)]], coll: i < 5 ? [77, 'Saga'] : null, vc: 3000 + i }));
  const { P, cs, ftDe } = cenario(vistosBase, candidatos);
  const lista = montarLista(P, aplicarAjustes(P, cs, [], { vizinhos: null, ftDe }));
  assert.equal(lista.filter((c) => c.ft.coll).length, 1);
  const dirs = lista.slice(0, 20).map((c) => c.ft.dir[0][0]);
  assert.ok(Math.max(...dirs.map((d) => dirs.filter((x) => x === d).length)) <= 2);
  const pedidos = [...Array(60).keys()].filter((i) => i % 6 === 0).map((i) => ({ alvo: 'filme:' + (100 + i), acao: 'mais', nome: 'x' }));
  const antes = new Set([...cs].sort((a, b) => b.base - a.base).slice(0, 30).map((c) => c.id));
  const com = montarLista(P, aplicarAjustes(P, cs, pedidos.slice(0, 1), { vizinhos: null, ftDe })).slice(0, 10);
  assert.ok(com.filter((c) => c.pedido > 0 && !antes.has(c.id)).length <= 3);
});

test('modos: 1, 3 ou 5 descobertas em cada 10, quando há descobertas', () => {
  const seguros = Array.from({ length: 40 }, (_, i) => ft(100 + i, { g: [28], kw: [[1, 'k1']], vc: 20000, ctry: ['US'] }));
  const raros = Array.from({ length: 40 }, (_, i) => ft(300 + i, { g: [28], kw: [[1, 'k1']], y: 1960, l: 'ja', ctry: ['JP'], vc: 900, va: 8 }));
  const comuns = Array.from({ length: 200 }, (_, i) => ft(500 + i, { g: [35], vc: 20000 }));
  const { P, cs, ftDe } = cenario([...vistosBase, ...[11, 12, 13].map((i) => visto(ft(i, { g: [28], kw: [[1, 'k1']], vc: 20000 }), 5))], [...seguros, ...raros, ...comuns]);
  const ordem = aplicarAjustes(P, cs, [], { vizinhos: null, ftDe });
  for (const [modo, n] of Object.entries(MODOS)) assert.equal(montarLista(P, ordem, modo).slice(0, 10).filter((c) => c.descoberta).length, n, modo);
});

test('arquivo de ajustes: um por perfil, um pedido por motivo, desfazer, resetar e apagar à mão', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'ajustes-'));
  try {
    const A = new Ajustes(pasta), filme = { id: 9, t: 'Nove' };
    assert.deepEqual(A.ler('ana'), []);
    A.marcar('ana', 'mais', [{ alvo: 'genero:35', nome: 'Comédia' }, { alvo: 'filme:9', nome: 'Nove' }], filme);
    A.marcar('ana', 'nenhuma', [{ alvo: 'genero:35', nome: 'Comédia' }], filme);
    assert.deepEqual(A.ler('ana').map((a) => [a.alvo, a.acao]), [['filme:9', 'mais'], ['genero:35', 'nenhuma']]);
    assert.deepEqual(A.ler('../ana'), []);
    A.marcar('../ana', 'mais', [{ alvo: 'filme:1', nome: 'x' }], filme);
    assert.equal(readdirSync(join(pasta, 'ajustes')).length, 2, 'o nome do usuário não sai da pasta');
    assert.equal(A.desfazer('ana', 'filme:9').length, 1);
    assert.throws(() => A.marcar('ana', 'mais', [{ alvo: 'outra:1' }], filme), /motivo/);
    writeFileSync(A.arquivo('ana'), '{quebrado');
    assert.deepEqual(A.ler('ana'), []);
    A.marcar('ana', 'mais', [{ alvo: 'filme:9', nome: 'Nove' }], filme);
    rmSync(A.arquivo('ana'));
    assert.deepEqual(A.ler('ana'), []);
    assert.deepEqual(A.limpar('ana'), []);
  } finally { rmSync(pasta, { recursive: true }); }
});

test('sem o arquivo do MovieLens o motor segue com os outros sinais', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'ml-'));
  try {
    const R = new Relacoes(pasta);
    assert.equal(R.existe, false);
    const { P } = cenario(vistosBase, muitos());
    const cs = pontuar(P, muitos(), { vizinhos: R, recomendados: new Map([[1, [[105, 1]]]]) });
    assert.ok(cs.every((c) => Number.isFinite(c.base)) && cs.find((c) => c.id === 105).z.apoio > 1);
  } finally { rmSync(pasta, { recursive: true }); }
});

test('outra versão do mesmo filme: mesma direção e quase o mesmo elenco', () => {
  const elenco = (de) => Array.from({ length: 8 }, (_, i) => [de + i, 'A' + i]), dir = [[7, 'D']];
  assert.ok(mesmaEquipe(ft(1, { dir, cast: elenco(0) }), ft(2, { dir, cast: elenco(1) })));
  assert.ok(!mesmaEquipe(ft(1, { dir, cast: elenco(0) }), ft(2, { dir, cast: elenco(5) })));
  assert.ok(!mesmaEquipe(ft(1, { cast: elenco(0) }), ft(2, { cast: elenco(0) })));
});

test('importação: explica o arquivo errado e aceita os .csv soltos do Safari', () => {
  const envio = (nome, texto) => () => lerExportacao(arquivosDoEnvio(nome, Buffer.from(texto)));
  assert.throws(envio('foto.jpg', 'x'), /não é a exportação do Letterboxd/);
  assert.throws(envio('ratings-imdb.csv', 'Const,Your Rating\ntt1,9\n'), /lista do IMDb/);
  assert.throws(envio('watched.csv', 'Date,Name,Year,Letterboxd URI\n'), /nenhum filme visto/);
  const D = envio('arquivos.json', JSON.stringify({ 'watched.csv': 'Date,Name,Year,Letterboxd URI\n2024-01-01,Matrix,1999,u1\n', 'ratings.csv': 'Date,Name,Year,Letterboxd URI,Rating\n2024-01-01,Matrix,1999,u1,4.5\n' }))();
  assert.equal(D.films.length, 1);
  assert.equal(D.films[0].r, 4.5);
});

test('filtro de duração: intervalo com um lado só, invertido, curtas e filme sem duração', () => {
  assert.equal(lerDuracao(undefined), null);
  assert.equal(lerDuracao({ de: '', ate: '' }), null);
  assert.equal(lerDuracao({ de: 'x', ate: -5 }), null);
  const ate90 = lerDuracao({ de: '', ate: 90 }), longo = lerDuracao({ de: 180 }), livre = lerDuracao({ de: 130, ate: 100 });
  assert.deepEqual([40, 90, 91, 0, null].map(ate90.serve), [true, true, false, false, false]);
  assert.deepEqual([179, 180, 240].map(longo.serve), [false, true, true]);
  assert.deepEqual([99, 100, 130, 131].map(livre.serve), [false, true, true, false], 'de e até trocados');
  assert.equal(ate90.querCurtas, false);
  assert.equal(lerDuracao({ de: 5, ate: 30 }).querCurtas, true);
});
