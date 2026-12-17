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

test('gosto por tags: frequência na biblioteca, bônus de tempo e tags ausentes negativas', async () => {
  const { montarGosto, afinidade, vetorTags, PESO_AUSENTE, destaqueDoTempo } = await import('../web/jogos/gosto.js');
  const jogo = (id, min, ...tags) => ({ id, nome: 'Jogo ' + id, min, tags: Object.fromEntries(tags.map((t, i) => [t, 100 - i])) });
  const biblioteca = [
    jogo(1, 30, 'Puzzle'), jogo(2, 0, 'Puzzle'), jogo(3, 45, 'Puzzle', 'Platformer'), jogo(4, 60, 'Puzzle'),
    jogo(5, 18000, 'RPG', 'Open World'),                     // 300 horas: bônus para RPG e Mundo aberto
    jogo(6, 5, 'Party Game'),                                 // pouco tempo: não tira nada
    jogo(7, 90, 'Puzzle'), jogo(8, 120, 'Platformer'),
  ];
  const G = montarGosto(biblioteca, ['Puzzle', 'RPG', 'Open World', 'Platformer', 'Party Game', 'Horror']);
  const t = Object.fromEntries(G.tags.map((e) => [e.nome, e]));
  assert.equal(t.Puzzle.jogos, 5);
  assert.ok(t.Puzzle.base > t.Platformer.base && t.Platformer.base > t['Party Game'].base, 'mais jogos, mais peso base');
  assert.ok(t['Party Game'].peso > 0, 'um jogo só: fraca, mas positiva');
  assert.equal(t['Party Game'].bonus, 0, 'jogar pouco não tira nem dá bônus');
  assert.ok(t.RPG.bonus > 0.3 && t.RPG.peso > t.Platformer.peso, 'muitas horas reforçam a tag');
  assert.equal(G.pesos.Horror, PESO_AUSENTE);
  assert.deepEqual(G.ausentes, ['Horror']);
  assert.equal(Math.max(...Object.values(G.pesos)), 1);
  assert.equal(destaqueDoTempo(100, 60), 0);                 // menos que o dobro da mediana
  assert.equal(destaqueDoTempo(60 * 16, 60), 1);
  assert.ok(afinidade(G.pesos, vetorTags({ Puzzle: 10 })) > 0);
  assert.ok(afinidade(G.pesos, vetorTags({ Horror: 10 })) < 0, 'tag que você não tem conta contra');
});
