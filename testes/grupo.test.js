import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cabeNoGrupo, ehMultijogador, gostoDoGrupo, ordenarGrupo, separarCompras, situacaoDoAmigo } from '../src/adaptadores/jogos/grupo.js';
import { limiteDoTexto, trechoDoArtigo } from '../src/adaptadores/jogos/limite.js';

test('grupo: o jogo precisa aceitar todo mundo, e sem limite conhecido só avisa', () => {
  assert.equal(cabeNoGrupo({ max: 4 }, 5), 'nao');
  assert.equal(cabeNoGrupo({ max: 4 }, 4), 'cabe');
  assert.equal(cabeNoGrupo({ max: 2 }, 2), 'cabe');
  assert.equal(cabeNoGrupo({ mmo: true }, 50), 'cabe');
  assert.equal(cabeNoGrupo(null, 2), 'desconhecido');
  assert.equal(cabeNoGrupo({ min: 10 }, 5), 'cabe');          // "5v5" prova que cabem 10
  assert.equal(cabeNoGrupo({ min: 2 }, 5), 'desconhecido');   // "1v1" não prova que 5 não cabem
});

test('limite: lê o teto da descrição e não confunde time, disputa e vendas com o limite', () => {
  const casos = [
    ['A 1-4 player co-op FPS', { max: 4 }], ['Up to 32 players online', { max: 32 }], ['for 1–10 players', { max: 10 }],
    ['play with up to three friends', { max: 4 }], ['Up to four friends can play', { min: 4 }], ['Invite 1-7 players to join you', { max: 8 }],
    ['with up to 3 other players', { max: 4 }], ['intense 5v5 matches', { min: 10 }], ['four-player co-op', { min: 4 }],
    ['a squad of up to 4 players', { min: 4 }], ['8v8 battles, or co-op for up to 4 players', { min: 16 }],
    ['Over 10,000,000 players', null], ['A story about two people', null], ['', null],
  ];
  for (const [texto, certo] of casos) {
    const l = limiteDoTexto(texto);
    if (l) delete l.trecho;
    assert.deepEqual(l, certo, texto);
  }
});

test('limite: do artigo só valem a abertura e a jogabilidade', () => {
  const t = trechoDoArtigo("'''Jogo''' is a game.<ref>up to 99 players</ref>\n== Gameplay ==\nIt supports up to [[Multiplayer|six players]].\n== Reception ==\nThe sequel has up to 64 players.\n");
  assert.equal(limiteDoTexto(t).max, 6);
});

test('compras: quem não tem precisa comprar, e gratuito é de todos', () => {
  const grupo = ['eu', 'ana', 'bia'];
  assert.deepEqual(separarCompras(grupo, new Set(['eu', 'bia']), false), { tem: ['eu', 'bia'], compram: ['ana'] });
  assert.deepEqual(separarCompras(grupo, undefined, false), { tem: [], compram: grupo });
  assert.deepEqual(separarCompras(grupo, undefined, true), { tem: grupo, compram: [] });
  assert.deepEqual(separarCompras(grupo, new Set(['outro']), false).compram, grupo);
});

test('grupo: menos compras primeiro e, dentro disso, o gosto', () => {
  const l = ordenarGrupo([{ n: 'a', compram: ['x'], gosto: 0.9 }, { n: 'b', compram: [], gosto: 0.1 }, { n: 'c', compram: [], gosto: 0.5 }]);
  assert.deepEqual(l.map((x) => x.n), ['c', 'b', 'a']);
  assert.ok(gostoDoGrupo([0.6, 0.6]) > gostoDoGrupo([1, 0.2]), 'agradar aos dois vale mais do que agradar a um só');
  assert.equal(gostoDoGrupo([]), 0);
});

test('amigos: perfil privado e jogos ocultos não podem ser escolhidos, com o motivo', () => {
  const publico = { communityvisibilitystate: 3 };
  assert.deepEqual(situacaoDoAmigo({ communityvisibilitystate: 1 }, undefined), { pode: false, motivo: 'Perfil privado' });
  assert.deepEqual(situacaoDoAmigo(publico, {}), { pode: false, motivo: 'Jogos ocultos' });
  assert.deepEqual(situacaoDoAmigo(publico, { game_count: 0 }), { pode: false, motivo: 'Sem jogos na conta' });
  assert.deepEqual(situacaoDoAmigo(publico, null), { pode: false, motivo: 'A Steam não respondeu' });
  assert.equal(situacaoDoAmigo(publico, { game_count: 1, games: [{ id: 1, min: 0 }] }).pode, true);
});

test('multijogador: só campanha fica de fora', () => {
  assert.equal(ehMultijogador([2]), false);
  assert.equal(ehMultijogador([2, 38]), true);
  assert.equal(ehMultijogador(undefined), false);
});
