import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nomeBase } from '../src/adaptadores/jogos/steam.js';
import { validarAdaptador } from '../src/adaptadores/contrato.js';

test('nome base junta edições do mesmo jogo (Steam Family)', () => {
  assert.equal(nomeBase('The Elder Scrolls V: Skyrim Special Edition'), 'the elder scrolls v skyrim');
  assert.equal(nomeBase('The Elder Scrolls V: Skyrim'), 'the elder scrolls v skyrim');
  assert.equal(nomeBase("Assassin's Creed® III Remastered"), 'assassin s creed iii');
  assert.equal(nomeBase('DOOM (2016)'), 'doom');
});

test('adaptadores de jogos e livros seguem o contrato', async () => {
  const { ADAPTADORES } = await import('../src/adaptadores/index.js');
  const { abrirBanco } = await import('../src/banco.js');
  const db = abrirBanco(':memory:');
  const { rotasJogos } = await import('../src/rotas/jogos.js');
  const { rotasLivros } = await import('../src/rotas/livros.js');
  const rj = rotasJogos(db), rl = rotasLivros(db);
  assert.ok(rj['POST /api/jogos/continuacoes'] && rl['POST /api/livros/recomendacoes']);
  assert.deepEqual(validarAdaptador(ADAPTADORES.jogos), []);
  assert.deepEqual(validarAdaptador(ADAPTADORES.livros), []);
});
