import { test } from 'node:test';
import assert from 'node:assert/strict';
import { novaObra, novoRegistro } from '../src/modelo.js';
import { validarAdaptador } from '../src/adaptadores/contrato.js';
import { recomendar } from '../src/motor/index.js';
import { abrirBanco, gravarCache, lerCache } from '../src/banco.js';
import { criarServidor } from '../src/servidor.js';

test('obra e registro seguem o modelo comum', () => {
  const o = novaObra({ midia: 'filmes', idsExternos: { tmdb: '603' }, tituloOriginal: 'The Matrix', criadores: [{ nome: 'Lana Wachowski', papel: 'direcao' }] });
  assert.equal(o.id, null);
  assert.throws(() => novaObra({ midia: 'filmes', tituloOriginal: 'Sem id' }), /sem id externo/);
  assert.throws(() => novaObra({ midia: 'jogos', idsExternos: { steam: '1' }, tituloPt: 'X', criadores: [{ nome: 'A', papel: 'direcao' }] }), /papel direcao/);
  assert.equal(novoRegistro({ obra: 1, nota: 0.8 }).status, 'completo');
  assert.throws(() => novoRegistro({ obra: 1, nota: 8 }), /fora de 0 a 1/);
});

test('contrato do adaptador cobra as funções obrigatórias', () => {
  const fn = () => {};
  const completo = { id: 'x', midias: ['filmes'], importar: fn, resolver: fn, metadados: fn, candidatos: fn, gosto: fn, pesosPadrao: fn, filtrosExtras: [{ id: 'dub', nome: 'Dublagem', tipo: 'booleano' }] };
  assert.deepEqual(validarAdaptador(completo), []);
  const { gosto, ...semGosto } = completo;
  assert.match(validarAdaptador(semGosto).join(), /gosto/);
  assert.deepEqual(validarAdaptador({ ...completo, continuacoes: fn }), []);
});

test('motor tira o que o usuário já tem', () => {
  const r = recomendar({ registros: [{ obra: 1 }], candidatos: [{ id: 1 }, { id: 2 }] });
  assert.deepEqual(r.recomendacoes.map((x) => x.id), [2]);
});

test('banco cria o esquema e o cache respeita a validade', () => {
  const db = abrirBanco(':memory:');
  gravarCache(db, 'a', { x: 1 }, 60);
  assert.deepEqual(lerCache(db, 'a'), { x: 1 });
  gravarCache(db, 'b', 1, -1);
  assert.equal(lerCache(db, 'b'), undefined);
  db.close();
});


test('servidor: comprime quando o navegador aceita e responde 304 ao que não mudou', async () => {
  const s = criarServidor(); await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  try {
    const url = `http://127.0.0.1:${s.address().port}/comum/comum.css`, r = await fetch(url);
    assert.equal(r.headers.get('content-encoding'), 'gzip');
    assert.match(await r.text(), /rc-/);
    assert.equal((await fetch(url, { headers: { 'if-none-match': r.headers.get('etag') } })).status, 304);
    assert.equal((await fetch(url, { headers: { 'accept-encoding': 'identity' } })).headers.get('content-encoding'), null);
  } finally { s.closeAllConnections(); s.close(); }
});
