import { test } from 'node:test';
import assert from 'node:assert/strict';
import { novaObra, novoRegistro } from '../src/modelo.js';
import { validarAdaptador } from '../src/adaptadores/contrato.js';
import { recomendar } from '../src/motor/index.js';
import { abrirBanco, gravarCache, lerCache } from '../src/banco.js';
import { abrirSessao, lerSessao, encerrarSessao } from '../src/sessoes.js';

test('obra e registro seguem o modelo comum', () => {
  const o = novaObra({ midia: 'filmes', idsExternos: { tmdb: '603' }, tituloOriginal: 'The Matrix', criadores: [{ nome: 'Lana Wachowski', papel: 'direcao' }] });
  assert.equal(o.id, null);
  assert.throws(() => novaObra({ midia: 'filmes', tituloOriginal: 'Sem id' }), /sem id externo/);
  assert.throws(() => novaObra({ midia: 'livros', idsExternos: { ol: 'OL1W' }, tituloPt: 'X', criadores: [{ nome: 'A', papel: 'direcao' }] }), /papel direcao/);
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

test('motor vazio devolve perfil vazio e tira o que o usuário já tem', () => {
  const r = recomendar({ midia: 'filmes', registros: [{ obra: 1 }], candidatos: [{ id: 1 }, { id: 2 }] });
  assert.deepEqual(r.perfil, { midia: 'filmes', generos: {}, tags: {}, criadores: {} });
  assert.deepEqual(r.recomendacoes.map((x) => x.obra.id), [2]);
});

test('banco cria o esquema e o cache respeita a validade', () => {
  const db = abrirBanco(':memory:');
  gravarCache(db, 'a', { x: 1 }, 60);
  assert.deepEqual(lerCache(db, 'a'), { x: 1 });
  gravarCache(db, 'b', 1, -1);
  assert.equal(lerCache(db, 'b'), undefined);
  db.close();
});

test('login fica só na memória, nunca no banco', () => {
  const db = abrirBanco(':memory:');
  const id = abrirSessao('livros', { email: 'a@b.c', senha: 'segredo' });
  assert.equal(lerSessao(id).senha, 'segredo');
  const tabelas = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name);
  for (const t of tabelas) {
    const linhas = JSON.stringify(db.prepare(`SELECT * FROM ${t}`).all());
    assert.ok(!linhas.includes('segredo'), `tabela ${t} com o login`);
  }
  assert.ok(encerrarSessao(id));
  assert.equal(lerSessao(id), null);
  db.close();
});
