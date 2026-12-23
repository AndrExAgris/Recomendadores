/*
 * Mede o recomendador de jogos com a biblioteca de um perfil público da Steam.
 * Uso: make avaliar-jogos PERFIL=nome (ou o link, ou o SteamID64)
 *
 * Em cada rodada esconde 20% da biblioteca, refaz o perfil e os candidatos sem esses jogos e confere onde aparecem os
 * bons escondidos (interesse de 0,35 ou mais). A lista de desejos e os ajustes do botão ficam de fora.
 */
import { abrirBanco } from '../src/banco.js';
import { config } from '../src/config.js';
import { Jogos } from '../src/adaptadores/jogos/index.js';
import { avaliacoes, montarLista, MODOS, PESOS } from '../src/adaptadores/jogos/motor.js';
import { ajustarPopularidade } from '../src/motor/popularidade.js';

const SORTEIOS = 3, BOM = 0.35;

export function medir(lista, bons) {
  const pos = lista.map((id, i) => bons.has(id) ? i : -1).filter((i) => i >= 0), ate = (n) => pos.filter((i) => i < n).length;
  const ideal = Array.from({ length: Math.min(bons.size, 100) }, (_, i) => 1 / Math.log2(i + 2)).reduce((a, b) => a + b, 0);
  return { 'P@20': ate(20) / 20, 'R@50': ate(50) / bons.size, 'R@100': ate(100) / bons.size, 'R@200': ate(200) / bons.size, 'NDCG@100': pos.filter((i) => i < 100).reduce((s, i) => s + 1 / Math.log2(i + 2), 0) / ideal };
}

/** extra(contexto, perfil sem os escondidos): { nome: lista de ids }, para comparar outro método nas mesmas rodadas. */
export async function avaliar(J, entrada, extra) {
  const { steamid } = await J.steam.resolver(entrada), p = await J.perfil(steamid, () => {}), soma = new Map();
  const anotar = (nome, m) => (soma.get(nome) || soma.set(nome, []).get(nome)).push(m);
  let semente = 11;
  for (let s = 0; s < SORTEIOS; s++) {
    const ids = p.jogos.map((j) => j.id).sort((a, b) => a - b);
    for (let i = ids.length - 1; i > 0; i--) { semente = (semente * 48271) % 2147483647; const j = semente % (i + 1); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    for (let rodada = 0; rodada < 5; rodada++) {
      const fora = new Set(ids.filter((_, i) => i % 5 === rodada)), perfil = { ...p, jogos: p.jogos.filter((j) => !fora.has(j.id)) };
      const bons = new Set(p.jogos.filter((j) => fora.has(j.id) && j.interesse.valor >= BOM).map((j) => j.id));
      if (!bons.size) continue;
      const c = await J.contexto(steamid, null, { perfil });
      const variante = (nome, valor) => anotar(nome, medir([...c.cs].sort((a, b) => valor(b) - valor(a)).map((x) => x.id), bons));
      variante('mais populares', (x) => avaliacoes(x.jg));
      variante('motor', (x) => x.base);
      for (const k of ['vizinhos', 'conteudo', 'qualidade', 'popular']) variante('  sem ' + k, (x) => x.base - (PESOS[x.conhecido ? 'comVizinhos' : 'semVizinhos'][k] || 0) * (x.z[k] || 0));
      const ordem = c.cs.map((x) => ({ ...x, nota: x.base, pedido: 0, pedidos: [] }));
      ajustarPopularidade(ordem, 'equilibrado', (x) => avaliacoes(x.jg), { campo: 'nota' });
      ordem.sort((a, b) => b.nota - a.nota);
      for (const modo of Object.keys(MODOS)) anotar('lista ' + modo, medir(montarLista(c.P, ordem, modo).map((x) => x.id), bons));
      for (const [nome, l] of Object.entries(extra?.(c, perfil) || {})) anotar(nome, medir(l, bons));
    }
  }
  const tabela = {};
  for (const [nome, L] of soma) tabela[nome] = Object.fromEntries(Object.keys(L[0]).map((k) => [k, +(L.reduce((a, m) => a + m[k], 0) / L.length).toFixed(3)]));
  return { nome: p.resumo.nome, jogos: p.jogos.length, bons: p.jogos.filter((j) => j.interesse.valor >= BOM).length, tabela };
}

if (process.argv[1]?.endsWith('avaliar-jogos.mjs')) {
  if (!process.argv[2]) { console.error('Diga o perfil: make avaliar-jogos PERFIL=nome'); process.exit(1); }
  const r = await avaliar(new Jogos(abrirBanco(config.dados), config.dados), process.argv[2]);
  console.log(`${r.nome}: ${r.jogos} jogos, ${r.bons} com interesse de verdade`);
  console.table(r.tabela);
  console.log(`Média de ${SORTEIOS * 5} rodadas. Com uma biblioteca só, diferenças pequenas podem ser acaso.`);
}
