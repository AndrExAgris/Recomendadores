import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { lerAvaliacoes } from '../src/adaptadores/jogos/bibliotecas.js';
import assert from 'node:assert/strict';
import { nomeBase } from '../src/adaptadores/jogos/steam.js';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DECLARADO, interesseAtual, interesseHistorico, percentilDeConquistas, percentilDeTempo } from '../src/adaptadores/jogos/interesse.js';
import { DIMENSOES, aplicarAjustes, caracteristicas, contarCatalogo, explicar, montarLista, montarPerfil, perfilPorDimensao, pontuar } from '../src/adaptadores/jogos/motor.js';
import { Ajustes } from '../src/util/ajustes.js';
import { validarAdaptador } from '../src/adaptadores/contrato.js';

test('nome base junta edições do mesmo jogo (Steam Family)', () => {
  assert.equal(nomeBase('The Elder Scrolls V: Skyrim Special Edition'), 'the elder scrolls v skyrim');
  assert.equal(nomeBase('The Elder Scrolls V: Skyrim'), 'the elder scrolls v skyrim');
  assert.equal(nomeBase("Assassin's Creed® III Remastered"), 'assassin s creed iii');
  assert.equal(nomeBase('DOOM (2016)'), 'doom');
});

test('adaptador de jogos segue o contrato', async () => {
  const { ADAPTADORES } = await import('../src/adaptadores/index.js');
  const { abrirBanco } = await import('../src/banco.js');
  const db = abrirBanco(':memory:');
  const { rotasJogos } = await import('../src/rotas/jogos.js');
  const rj = rotasJogos(db, '/tmp/recomendadores-teste');
  assert.ok(rj['POST /api/jogos/continuacoes']);
  assert.deepEqual(validarAdaptador(ADAPTADORES.jogos), []);
});

/* ---------- interesse ---------- */
const DIA = 86400, AGORA = 1.8e9;
const conq = (feitas, total, p = 50) => ({ tem: true, total, lista: Array.from({ length: total }, (_, i) => ({ f: i < feitas ? 1 : 0, p, t: 0 })) });

test('tempo vira percentil comparado com os outros jogadores', () => {
  assert.equal(percentilDeTempo(0, 1000, 500), 0);
  assert.ok(Math.abs(percentilDeTempo(500, 1000, 500) - 0.5) < 0.01, 'a mediana é o meio');
  assert.ok(percentilDeTempo(5000, 1000, 500) > 0.95);
  assert.ok(percentilDeTempo(300, 200, 100) > percentilDeTempo(300, 9000, 3000), '5 horas valem mais num jogo curto');
  assert.ok(percentilDeTempo(100, 0, 0) > 0, 'sem dados do SteamSpy usa uma mediana geral');
});

test('nunca aberto e largado cedo são neutros; conquistas somam e nunca tiram', () => {
  const est = { media: 1500, mediana: 600 };
  assert.equal(interesseHistorico({ min: 0 }, est).valor, 0);
  assert.equal(interesseHistorico({ min: 25, conq: conq(0, 20) }, est).valor, 0);
  const sem = interesseHistorico({ min: 900 }, est).valor;
  assert.equal(interesseHistorico({ min: 900, conq: conq(0, 20) }, est).valor, sem);
  assert.ok(interesseHistorico({ min: 900, conq: conq(10, 20, 5) }, est).valor > sem);
});

test('Família Steam: sem horas, as conquistas são o sinal principal, e as raras valem mais', () => {
  const muitas = interesseHistorico({ min: 0, conq: conq(30, 40, 10) }).valor, poucas = interesseHistorico({ min: 0, conq: conq(2, 40, 90) }).valor;
  assert.ok(muitas > 0.8); assert.equal(poucas, 0);
  assert.ok(percentilDeConquistas(conq(5, 40, 5).lista) > percentilDeConquistas(conq(5, 40, 60).lista));
  assert.equal(interesseHistorico({ min: 0, manual: true }).valor, DECLARADO);
});

test('jogo idle: o mesmo tempo pesa menos', () => {
  const est = { media: 1500, mediana: 600 };
  assert.ok(interesseHistorico({ min: 6000 }, est, true).valor < 0.4 * interesseHistorico({ min: 6000 }, est).valor);
});

test('interesse atual: o recente pesa mais e some com o tempo', () => {
  const j = (dias, x = {}) => interesseAtual({ min: 600, ultimo: AGORA - dias * DIA, ...x }, 0.6, AGORA);
  assert.ok(j(2) > j(45) && j(45) > j(120)); assert.equal(j(400), 0);
  assert.ok(Math.abs(j(45) / j(0) - 0.5) < 0.01);
  assert.equal(interesseAtual({ min: 10, ultimo: AGORA }, 0, AGORA), 0, 'só uma olhada');
  assert.ok(interesseAtual({ min: 600, min2: 300, ultimo: 0 }, 0.6, AGORA) > 0.4, 'sem data, valem as 2 semanas');
});

/* ---------- motor ---------- */
const jg = (id, tags, x = {}) => ({ id, n: 'Jogo ' + id, tags: Object.fromEntries(tags.map((t, i) => [t, 100 - i])), cat: [], dev: ['Estúdio ' + id], pub: [], fr: [], pos: 900, neg: 100, d: 1e9, ...x });
const TIPOS = [['RPG', 'Open World', 'Story Rich'], ['Puzzle', 'Linear', 'Relaxing'], ['FPS', 'Competitive', 'Fast-Paced'], ['Farming Sim', 'Sandbox', 'Cozy']];
function cenario() {
  const cat = Array.from({ length: 80 }, (_, i) => jg(i + 1, TIPOS[i % 4]));
  const hist = [1, 5, 9, 13].map((id) => ({ id, jg: cat[id - 1], e: 0.9 }));
  hist.push({ id: 3, jg: cat[2], e: 0 });                              // aberto e largado: neutro
  const P = montarPerfil(hist, contarCatalogo(cat)), fora = new Set(hist.map((h) => h.id));
  return { cat, P, cs: pontuar(P, cat.filter((j) => !fora.has(j.id)), null) };
}

test('dimensões: toda tag da tabela em uma dimensão só, e as 5 pedidas existem', () => {
  const T = JSON.parse(readFileSync(new URL('../src/adaptadores/jogos/dimensoes.json', import.meta.url))), todas = Object.values(T.dimensoes).flatMap((d) => d.tags);
  assert.equal(new Set(todas).size, todas.length);
  for (const d of ['gameplay', 'estrutura', 'progressao', 'experiencia', 'social']) assert.ok(DIMENSOES[d]?.nome);
  const c = caracteristicas(jg(1, ['RPG', 'Open World'], { cat: [9] }));
  assert.equal(c.progressao[0][0], 'progressao:RPG'); assert.equal(c.estrutura[0][1], 'Open World'); assert.equal(c.social[0][1], 'Co-op', 'categoria da loja completa a tag');
});

test('motor: o que combina com o perfil vem antes, e jogo neutro não entra no perfil', () => {
  const { P, cs } = cenario(), ordem = [...cs].sort((a, b) => b.base - a.base);
  assert.equal(P.jogos.length, 4); assert.ok(!P.est.has('gameplay:FPS'));
  assert.ok(ordem.slice(0, 16).every((c) => c.jg.tags.RPG));
  const perfil = perfilPorDimensao(P);
  assert.equal(perfil.find((d) => d.id === 'estrutura').itens[0].nome, 'Open World');
});

test('ajustes: nenhuma bloqueia, menos desce, mais sobe', () => {
  const { P, cs } = cenario(), com = (acao, alvo) => aplicarAjustes(P, cs, [{ alvo, acao, nome: 'x' }], { vizinhos: null, jogoDe: () => null });
  assert.ok(!com('nenhuma', 'progressao:RPG').some((c) => c.jg.tags.RPG));
  const nota = (l, tag) => l.find((c) => c.jg.tags[tag]).nota, sem = com('mais', 'jogo:999');
  assert.ok(nota(com('menos', 'progressao:RPG'), 'RPG') < nota(sem, 'RPG'));
  assert.ok(nota(com('mais', 'gameplay:Puzzle'), 'Puzzle') > nota(sem, 'Puzzle'));
});

test('lista: um jogo por franquia no trecho e até 2 do mesmo estúdio a cada 20', () => {
  const cat = Array.from({ length: 60 }, (_, i) => jg(i + 1, TIPOS[i % 4], { fr: i < 6 ? ['Série'] : [], dev: [i < 30 ? 'Grande' : 'Estúdio ' + i] }));
  const P = montarPerfil([100, 101].map((id) => ({ id, jg: jg(id, TIPOS[0]), e: 1 })), contarCatalogo(cat));
  const L = montarLista(P, aplicarAjustes(P, pontuar(P, cat, null), [], { vizinhos: null, jogoDe: () => null }), 'normal', 20);
  assert.ok(L.filter((c) => c.jg.fr.length).length <= 1);
  assert.ok(L.filter((c) => c.jg.dev[0] === 'Grande').length <= 2);
  assert.ok(explicar(P, L[0]).length >= 1);
});

test('ajustes dos jogos ficam num arquivo próprio e recusam alvo desconhecido', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'aj-')), A = new Ajustes(pasta, 'jogos');
  A.marcar('7656', 'menos', [{ alvo: "gameplay:Beat 'em up", nome: "Beat 'em up" }], { id: 1, t: 'X' });
  assert.equal(A.ler('7656')[0].alvo, "gameplay:Beat 'em up");
  assert.equal(new Ajustes(pasta).ler('7656').length, 0, 'filmes não enxergam');
  assert.throws(() => A.marcar('7656', 'mais', [{ alvo: 'diretor:1' }]), /motivo/);
  rmSync(pasta, { recursive: true });
});

test('avaliações: lê o zip em pedaços pequenos e só conta quem recomenda e jogou 1 hora', async () => {
  const csv = 'app_id,helpful,funny,date,is_recommended,hours,user_id,review_id\n'
    + '10,0,0,2022-01-01,true,1.0,7,0\n10,0,0,2022-01-01,true,0.9,8,1\n20,3,1,2022-01-01,false,50.5,7,2\n4000000,0,0,2022-01-01,true,1000.0,14306064,3\n';
  const nome = Buffer.from('recommendations.csv'), extra = Buffer.alloc(20), cab = Buffer.alloc(30);
  cab.writeUInt32LE(0x04034b50, 0); cab.writeUInt16LE(nome.length, 26); cab.writeUInt16LE(extra.length, 28);
  const zip = Buffer.concat([cab, nome, extra, deflateRawSync(csv), Buffer.from('o que vem depois dos dados')]);
  const lidos = [], pedacos = async function* (b) { for (let i = 0; i < b.length; i += 7) yield b.subarray(i, i + 7); };
  assert.equal(await lerAvaliacoes(pedacos(zip), (pessoa, jogo) => lidos.push([pessoa, jogo])), 4);
  assert.deepEqual(lidos, [[7, 10], [14306064, 4000000]]);
  await assert.rejects(lerAvaliacoes(pedacos(Buffer.from('<!doctype html><html lang="en"><body>x</body></html>')), () => {}), /formato esperado/);
});
