import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirBanco } from '../src/banco.js';
import { Animes, pesoClasse, nomeDe, dnum, validadeRelacoes } from '../src/adaptadores/animes/index.js';
import { montarPerfil, pontuar, montarLista, explicar } from '../src/adaptadores/animes/motor.js';
import { lerIntroducao, melhorCasamento, dice } from '../src/adaptadores/animes/dublapedia.js';
import { uniao } from '../src/motor/franquias.js';
import { ajustarPopularidade } from '../src/motor/popularidade.js';

const obra = (id, extra = {}) => ({ id, type: 'ANIME', format: 'TV', title: { romaji: 'Obra ' + id }, ...extra });
const entrada = (id, score, status = 'COMPLETED') => ({ mediaId: id, score, status, media: obra(id) });

test('nome do usuário a partir do endereço, de @nome ou do nome', () => {
  assert.equal(nomeDe('https://anilist.co/user/Fulano/animelist'), 'Fulano');
  assert.equal(nomeDe('@Fulano'), 'Fulano');
  assert.equal(nomeDe('  Fulano '), 'Fulano');
  assert.equal(dnum({ year: 2020, month: 4, day: 2 }), 20200402);
});

test('franquias: união pelas relações', () => {
  const rel = { 1: [2], 2: [3], 4: [] };
  const raiz = uniao([1, 2, 3, 4], (id) => rel[id]);
  assert.equal(raiz(1), raiz(3));
  assert.notEqual(raiz(1), raiz(4));
});

test('base do gosto: faixas pela média, nota da franquia e peso dividido', () => {
  const a = new Animes(abrirBanco(join(mkdtempSync(join(tmpdir(), 'rc-')), 'b.sqlite')));
  // 1 e 2 são da mesma franquia; com menos de 30 notas a média fica fixa em 6,5
  a.nos.set(1, { r: [2] }); a.nos.set(2, { r: [1] }); a.nos.set(3, { r: [] }); a.nos.set(4, { r: [] });
  const P = { lists: { ANIME: [entrada(1, 9), entrada(2, 8), entrada(3, 4), entrada(4, 0)] }, favs: { ANIME: [] } };
  const { seeds, resumo } = a.base('ANIME', P, { favBonus: 1.5 });
  assert.equal(resumo.media, 6.5);
  assert.equal(resumo.propria, false);
  const s1 = seeds.find((s) => s.id === 1), s3 = seeds.find((s) => s.id === 3);
  assert.equal(s1.nota, 8.5);                               // média da franquia (9 e 8)
  assert.equal(s1.classe, 'boa');
  assert.equal(s1.w, pesoClasse('boa', 8.5, 6.5) / 2);       // dividido entre as 2 da franquia
  assert.equal(s3.classe, 'ruim');
  assert.ok(s3.w < 0);
  assert.ok(!seeds.some((s) => s.id === 4));                 // completo sem nota fica de fora por padrão
  const com = a.base('ANIME', P, { favBonus: 1.5, unscored: true }).seeds;
  assert.equal(com.find((s) => s.id === 4).classe, 'neutra');
});

test('abandonado pesa contra pela própria nota; em andamento sem nota fica neutro', () => {
  const a = new Animes(abrirBanco(join(mkdtempSync(join(tmpdir(), 'rc-')), 'b.sqlite')));
  for (const id of [1, 2, 3, 4, 5]) a.nos.set(id, { r: [] });
  a.nos.set(1, { r: [2] }); a.nos.set(2, { r: [1] });
  const P = { lists: { ANIME: [entrada(1, 9), entrada(2, 0, 'DROPPED'), entrada(3, 8, 'DROPPED'), entrada(4, 0, 'DROPPED'), entrada(5, 0, 'CURRENT')] }, favs: { ANIME: [] } };
  const { seeds } = a.base('ANIME', P, { favBonus: 1.5 });
  const s = (id) => seeds.find((x) => x.id === id);
  assert.equal(s(2).nota, 5);              // sem nota: média (6,5) − 1,5, mesmo com a franquia em 9
  assert.equal(s(2).classe, 'ruim');
  assert.equal(s(3).nota, 5.5);            // com nota 8: a menor entre 8 e média − 1
  assert.equal(s(3).classe, 'ruim');
  assert.equal(pesoClasse('ruim', 5, 6.5), -1.25);
  assert.equal(s(5).classe, 'neutra');     // em andamento sem nota e sem nota na franquia
});

test('popularidade: equilibrado tira metade da vantagem, menos conhecidos tira toda', () => {
  const gerar = () => Array.from({ length: 20 }, (_, i) => ({ id: i, pop: 10 ** (2 + i / 5), score: 1 + i / 5 + (i % 2) * 0.1 }));
  const inclinacao = (l) => { const x = l.map((c) => Math.log10(1 + c.pop)), y = l.map((c) => c.score), mx = x.reduce((a, b) => a + b) / x.length, my = y.reduce((a, b) => a + b) / y.length; let sxy = 0, sxx = 0; x.forEach((v, i) => { sxy += (v - mx) * (y[i] - my); sxx += (v - mx) ** 2; }); return sxy / sxx; };
  const b0 = inclinacao(gerar());
  const eq = gerar(); ajustarPopularidade(eq, 'equilibrado', (c) => c.pop);
  const me = gerar(); ajustarPopularidade(me, 'menos', (c) => c.pop);
  const co = gerar(); ajustarPopularidade(co, 'conhecidos', (c) => c.pop);
  assert.ok(Math.abs(inclinacao(eq) - b0 / 2) < 1e-6);
  assert.ok(Math.abs(inclinacao(me)) < 1e-6);
  assert.equal(inclinacao(co), b0);
});

test('agregar: voto vale em relação ao total da obra, com teto a favor e metade contra; ignora outro tipo e voto negativo', () => {
  const a = new Animes(abrirBanco(join(mkdtempSync(join(tmpdir(), 'rc-')), 'b.sqlite')));
  const seeds = [{ id: 1, w: 2, m: obra(1), classe: 'boa' }, { id: 2, w: -1, m: obra(2), classe: 'ruim' }];
  const recs = new Map([
    [1, [{ rating: 6, mediaRecommendation: obra(10) }, { rating: -3, mediaRecommendation: obra(11) }, { rating: 5, mediaRecommendation: obra(12, { type: 'MANGA' }) }]],
    [2, [{ rating: 2, mediaRecommendation: obra(10) }]],
  ]);
  const c = a.agregar('ANIME', seeds, recs);
  assert.deepEqual([...c.keys()], [10]);
  assert.ok(Math.abs(c.get(10).raw - 2 * (Math.log2(8) / Math.log2(10) - 0.5 * Math.log2(4) / Math.log2(6))) < 1e-12);   // × 2: uma obra só aponta para ela
  const duas = a.agregar('ANIME', [seeds[0], { id: 3, w: 1, m: obra(3), classe: 'boa' }], new Map([...recs, [3, recs.get(1)]]));
  assert.ok(duas.get(10).raw > c.get(10).raw * 2);           // duas obras apontando valem mais que o dobro de uma
  assert.equal(c.get(10).from.length, 1);                    // só quem empurra para cima explica
});

test('Dublapédia: lê a introdução e casa com o AniList', () => {
  const e = lerIntroducao('Shingeki no Kyojin (anime)', "'''Attack on Titan''' ({{nihongo|Attack on Titan|進撃の巨人|Shingeki no Kyojin}}) é um anime");
  assert.equal(e.n, '進撃の巨人');
  assert.equal(e.r, 'Shingeki no Kyojin');
  assert.ok(e.k.includes('Attack on Titan'));
  assert.equal(dice('abc', 'abc'), 1);
  const m = melhorCasamento({ ...e, f: 'serie' }, [
    { id: 1, format: 'MOVIE', title: { romaji: 'Shingeki no Kyojin Movie' } },
    { id: 2, format: 'TV', title: { romaji: 'Shingeki no Kyojin', native: '進撃の巨人' } },
  ]);
  assert.equal(m.id, 2);
  assert.equal(melhorCasamento({ n: 'xyz', f: 'serie' }, [{ id: 3, format: 'TV', title: { romaji: 'Outra coisa' } }]), null);
});

test('animes e mangás separados: Novidades e staff favorita só do tipo pedido', async () => {
  const { Animes } = await import('../src/adaptadores/animes/index.js');
  const a = new Animes(abrirBanco(':memory:'));
  const anime = (id) => ({ id, type: 'ANIME', format: 'TV', title: { romaji: 'A' + id } });
  const manga = (id) => ({ id, type: 'MANGA', format: 'MANGA', title: { romaji: 'M' + id } });
  const P = {
    user: { name: 'x' }, favs: { ANIME: [], MANGA: [], STAFF: [{ id: 50, name: { full: 'Mangaká' } }], STUDIO: [{ id: 9, name: 'Estúdio' }] },
    lists: { ANIME: [{ mediaId: 1, score: 80, status: 'COMPLETED', media: anime(1) }], MANGA: [{ mediaId: 2, score: 90, status: 'COMPLETED', media: manga(2) }] },
  };
  a.perfil = () => P;
  // relações em cache: o mangá 2 tem uma continuação em anime (3) e outra em mangá (4); o anime 1 tem a 5
  const { gravarCache } = await import('../src/banco.js');
  gravarCache(a.db, 'al:rel:1', [{ relationType: 'SEQUEL', node: anime(5) }], 86400);
  gravarCache(a.db, 'al:rel:2', [{ relationType: 'SEQUEL', node: anime(3) }, { relationType: 'SEQUEL', node: manga(4) }], 86400);
  const so = (l) => l.map((f) => f.n.id).sort();
  assert.deepEqual(so(await a.novidades('x', 'ANIME', () => {})), [5]);
  assert.deepEqual(so(await a.novidades('x', 'MANGA', () => {})), [4]);
  // o mangaká só trabalhou no mangá 2: vale para mangás, não para animes; estúdios só nos animes
  gravarCache(a.db, 'al:staffm:ANIME:50', [77], 86400);
  gravarCache(a.db, 'al:staffm:MANGA:50', [2], 86400);
  assert.deepEqual(await a.staffFavoritos('x', 'ANIME'), { staff: [], estudios: [9] });
  assert.deepEqual(await a.staffFavoritos('x', 'MANGA'), { staff: [50], estudios: [] });
});

test('motor dos animes: aprende o gosto, dá motivo e não repete estúdio', () => {
  const m = (id, est, genero, extra = {}) => ({ id, format: 'TV', genres: [genero], tags: [], studios: { nodes: [{ id: est, name: 'E' + est }] }, staff: { nodes: [] }, averageScore: 75, popularity: 50000, startDate: { year: 2015 }, title: { romaji: 'A' + id }, ...extra });
  const catalogo = Array.from({ length: 60 }, (_, i) => m(i + 1, i % 6, i % 2 ? 'Drama' : 'Comedy'));
  const P = montarPerfil([{ e: 1, obras: [m(101, 90, 'Comedy')] }, { e: 1.2, obras: [m(102, 91, 'Comedy')] }, { e: -1, obras: [m(103, 92, 'Drama')] }], catalogo);
  const cs = pontuar(P, catalogo);
  for (const c of cs) c.nota = c.base;
  cs.sort((a, b) => b.nota - a.nota);
  assert.ok(cs.slice(0, 20).every((c) => c.m.genres[0] === 'Comedy'));
  assert.equal(explicar(cs[0], (x) => x.title.romaji)[0].nome, 'Comedy');
  const lista = montarLista(P, cs);
  assert.equal(new Set(lista.map((c) => c.m.id)).size, 60);   // ninguém some nem repete
  const vezes = new Map();
  for (const c of lista.slice(0, 6)) vezes.set(c.m.studios.nodes[0].id, (vezes.get(c.m.studios.nodes[0].id) || 0) + 1);
  assert.ok(Math.max(...vezes.values()) <= 2);
});

test('obra escondida sai da lista junto com a franquia, e volta ao desfazer', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'rc-')), a = new Animes(abrirBanco(join(pasta, 'b.sqlite')), pasta);
  a.nos.set(1, { r: [2] }); a.nos.set(2, { r: [] }); a.nos.set(3, { r: [] });
  const lista = [{ m: obra(2) }, { m: obra(3) }];
  a.escondidas.ANIME.marcar('ana', 'nenhuma', [{ alvo: 'obra:1', nome: 'Um' }]);
  assert.deepEqual(a.semEscondidas('ana', 'ANIME', lista).map((c) => c.m.id), [3]);
  assert.equal(a.semEscondidas('ana', 'MANGA', lista).length, 2);
  a.escondidas.ANIME.desfazer('ana', 'obra:1');
  assert.equal(a.semEscondidas('ana', 'ANIME', lista).length, 2);
});

test('novidades: obra antiga e parada vale dias; nova ou com continuação anunciada, um dia', () => {
  const velha = { startDate: { year: 2010 } }, fim = [{ node: { status: 'FINISHED' } }];
  assert.ok(validadeRelacoes(velha, fim, 3, 2026) >= 5);
  assert.equal(validadeRelacoes({ startDate: { year: 2025 } }, fim, 3, 2026), 1);
  assert.equal(validadeRelacoes(velha, [{ relationType: 'SEQUEL', node: { status: 'NOT_YET_RELEASED' } }], 3, 2026), 1);
  assert.ok(validadeRelacoes(velha, [{ relationType: 'ADAPTATION', node: { status: 'RELEASING' } }], 3, 2026) >= 5);
});
