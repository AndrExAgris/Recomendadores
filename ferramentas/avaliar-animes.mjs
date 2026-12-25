/*
 * Mede os recomendadores de animes e de mangás com a lista de um ou mais perfis já carregados do AniList.
 * Uso: make avaliar-animes USUARIO=nome (ou: node ferramentas/avaliar-animes.mjs nome [ANIME|MANGA] [usuarios|conteudo])
 *
 * Em cada rodada esconde 20% das franquias vistas (a franquia inteira: ver a 2ª temporada entregaria a 1ª), refaz a
 * base e os candidatos sem elas e confere onde as boas escondidas (acima da sua média ou favoritas) aparecem.
 * Os planejados e os favoritos das franquias escondidas também saem. Compara com as mais populares entre os candidatos.
 */
import { abrirBanco } from '../src/banco.js';
import { config } from '../src/config.js';
import { Animes } from '../src/adaptadores/animes/index.js';
import { uniao } from '../src/motor/franquias.js';

const SORTEIOS = 2, RODADAS = 5, FORMATOS = { ANIME: ['TV', 'TV_SHORT', 'MOVIE', 'OVA', 'ONA', 'SPECIAL'], MANGA: ['MANGA', 'ONE_SHOT'] };

/** Os mesmos dados e as mesmas contas do servidor, com o perfil sem as franquias escondidas. */
class Medida extends Animes {
  perfil(nome) { return this.teste || super.perfil(nome); }
}

export function medir(lista, bons) {
  const pos = lista.map((k, i) => bons.has(k) ? i : -1).filter((i) => i >= 0), ate = (n) => pos.filter((i) => i < n).length;
  const ideal = Array.from({ length: Math.min(bons.size, 100) }, (_, i) => 1 / Math.log2(i + 2)).reduce((a, b) => a + b, 0);
  return { 'P@20': ate(20) / 20, 'R@50': ate(50) / bons.size, 'R@100': ate(100) / bons.size, 'NDCG@100': pos.filter((i) => i < 100).reduce((s, i) => s + 1 / Math.log2(i + 2), 0) / ideal };
}
function acima(ordem, bons, ruins) {
  const pos = new Map(ordem.map((k, i) => [k, i])), b = [...bons].filter((k) => pos.has(k)), r = [...ruins].filter((k) => pos.has(k));
  let s = 0; for (const x of b) for (const y of r) s += pos.get(x) < pos.get(y) ? 1 : 0;
  return b.length && r.length ? s / (b.length * r.length) : null;
}
/** A ordem que a página mostra. Quando a nota final vem pronta do servidor (c.final), vale ela. */
const notaDaPagina = (c) => c.final ?? (c.conteudo ? c.raw : c.raw * (c.m.averageScore ? 0.75 + 0.5 * c.m.averageScore / 100 : 1));

export async function avaliar(A, nome, t, visao, aviso = () => {}) {
  A.teste = null;
  const P = A.perfil(nome);
  if (!P) throw new Error(`Perfil ${nome} não encontrado. Carregue o usuário na página antes.`);
  const vistos = P.lists[t].filter((e) => e.status !== 'PLANNING');
  await A.carregarRelacoes([...vistos.map((e) => e.mediaId), ...P.favs[t].map((m) => m.id)], 'Franquias', aviso);
  const raiz0 = uniao([...A.nos.keys()], (id) => A.nos.get(id)?.r);
  const notas = vistos.filter((e) => e.score > 0).map((e) => e.score), media = notas.reduce((a, b) => a + b, 0) / Math.max(1, notas.length);
  const favs = new Set(P.favs[t].map((m) => m.id)), franquias = new Map();
  for (const e of vistos) { const k = raiz0(e.mediaId); (franquias.get(k) || franquias.set(k, []).get(k)).push(e); }
  const nota = (l) => { const n = l.filter((e) => e.score > 0); return n.length ? n.reduce((s, e) => s + e.score, 0) / n.length : null; };
  const boa = (l) => l.some((e) => favs.has(e.mediaId)) || nota(l) > media;
  const ruim = (l) => !boa(l) && (l.some((e) => e.status === 'DROPPED') || (nota(l) != null && nota(l) < media));
  const soma = new Map(), anotar = (n, m) => (soma.get(n) || soma.set(n, []).get(n)).push(m);
  let semente = 11, quantasBoas = 0;
  for (let s = 0; s < SORTEIOS; s++) {
    const ks = [...franquias.keys()].sort((a, b) => a - b);
    for (let i = ks.length - 1; i > 0; i--) { semente = (semente * 48271) % 2147483647; const j = semente % (i + 1); [ks[i], ks[j]] = [ks[j], ks[i]]; }
    for (let r = 0; r < RODADAS; r++) {
      const fora = new Set(ks.filter((_, i) => i % RODADAS === r)), fica = (id) => !fora.has(raiz0(id));
      A.teste = { ...P, lists: { ...P.lists, [t]: P.lists[t].filter((e) => fica(e.mediaId)) }, favs: { ...P.favs, [t]: P.favs[t].filter((m) => fica(m.id)) } };
      const { cands } = await A.recomendar(nome, t, { visao, formats: FORMATOS[t], popularidade: 'equilibrado', favBonus: 1.5 }, aviso);
      const raiz = uniao([...A.nos.keys()], (id) => A.nos.get(id)?.r), de = (ids) => new Set(ids.map((k) => raiz(k)));
      const bons = de([...fora].filter((k) => boa(franquias.get(k)))), ruins = de([...fora].filter((k) => ruim(franquias.get(k))));
      if (!bons.size) continue;
      quantasBoas += bons.size;
      const naLista = new Set(A.teste.lists[t].map((e) => e.mediaId));
      const cs = cands.filter((c) => FORMATOS[t].includes(c.m.format) && !naLista.has(c.m.id));
      const variante = (n, l) => { const ordem = l.map((c) => raiz(c.m.id)); anotar(n, { ...medir(ordem, bons), 'bons > ruins': acima(ordem, bons, ruins) }); };
      variante('mais populares', [...cs].sort((a, b) => (b.m.popularity || 0) - (a.m.popularity || 0)));
      variante('como na página', visao === 'conteudo' ? cs : [...cs].filter((c) => notaDaPagina(c) > 0).sort((a, b) => notaDaPagina(b) - notaDaPagina(a)));
    }
  }
  A.teste = null;
  const tabela = {};
  for (const [n, L] of soma) tabela[n] = Object.fromEntries(Object.keys(L[0]).map((k) => { const v = L.map((m) => m[k]).filter((x) => x != null); return [k, v.length ? +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(3) : null]; }));
  return { franquias: franquias.size, boas: Math.round(quantasBoas / SORTEIOS), tabela };
}

if (process.argv[1]?.endsWith('avaliar-animes.mjs')) {
  const [nomes, tipo, visao] = process.argv.slice(2);
  if (!nomes) { console.error('Diga o usuário: make avaliar-animes USUARIO=nome'); process.exit(1); }
  const A = new Medida(abrirBanco(config.dados));
  for (const nome of nomes.split(',')) for (const [t, v] of [['ANIME', 'usuarios'], ['ANIME', 'conteudo'], ['MANGA', 'usuarios']]) {
    if ((tipo && tipo !== t) || (visao && visao !== v)) continue;
    const r = await avaliar(A, nome, t, v);
    console.log(`${nome}, ${t === 'ANIME' ? 'animes' : 'mangás'} por ${v === 'usuarios' ? 'usuários' : 'conteúdo'}: ${r.franquias} franquias vistas, ${r.boas} boas`);
    console.table(r.tabela);
  }
  console.log(`Média de ${SORTEIOS * RODADAS} rodadas. Diferenças de 0,02 ou menos podem ser acaso.`);
}
