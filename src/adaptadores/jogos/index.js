/**
 * Adaptador de jogos: junta os dados (steam.js), o interesse em cada jogo (interesse.js), as relações das
 * bibliotecas (bibliotecas.js) e o motor (motor.js).
 */
import { Steam, RUIDO, erro, nomeBase } from './steam.js';
import { interesseHistorico, interesseAtual } from './interesse.js';
import { Relacoes } from './bibliotecas.js';
import { PESOS, aplicarAjustes, conteudo, contarCatalogo, ehIdle, montarLista, montarPerfil, perfilPorDimensao, pontuar } from './motor.js';
import { ajustarPopularidade } from '../../motor/popularidade.js';
import { Ajustes } from '../../util/ajustes.js';
import { emParalelo } from '../../util/comum.js';

export const OPCOES_PADRAO = { modo: 'normal', popularidade: 'equilibrado' };
const HORAS_CONTEXTO = 6, N_AGORA = 24;
const MIN_ATUAL = 0.1;

export class Jogos {
  constructor(db, pasta) {
    this.steam = new Steam(db); this.relacoes = new Relacoes(pasta); this.ajustes = new Ajustes(pasta, 'jogos');
    this.perfis = new Map(); this.contextos = new Map();
  }

  /** Esquece o que está montado em memória (a biblioteca mudou). */
  esquecer(sid) { this.perfis.delete(sid); this.contextos.delete(sid); }

  /**
   * A biblioteca com o interesse em cada jogo. jogos: [{ id, nome, min, min2, ultimo, icone, familia, tags, conq,
   * tempos, idle, interesse: { tempo, conquistas, valor, atual } }].
   */
  async perfil(sid, progresso, fresco = false) {
    const pronto = this.perfis.get(sid);
    if (pronto && !fresco && Date.now() - pronto.em < 30 * 60e3) return pronto;
    const S = this.steam;
    progresso?.('Lendo a biblioteca', null);
    const [resumo] = await Promise.all([S.resumo(sid), S.catalogo()]);
    if (!resumo.publico) throw erro(403, 'Esse perfil é privado. Deixe o perfil e os detalhes de jogos como Público em Editar perfil > Configurações de privacidade.');
    const jogos = (await S.jogos(sid, fresco)).jogos.map((j) => ({ ...j }));
    if (!jogos.length) throw erro(404, 'A biblioteca veio vazia. Confira se "Detalhes de jogos" está como Público.');
    const fichas = await S.detalhes(jogos.map((j) => j.id), progresso), abertos = jogos.filter((j) => j.min || j.familia);
    let feitos = 0, privado = null;
    const passo = () => progresso?.(`Lendo conquistas e o tempo dos outros jogadores: ${Math.floor(++feitos / 2)} de ${abertos.length}`, feitos / 2 / abertos.length);
    await Promise.all([
      emParalelo(abertos, 8, async (j) => { try { j.conq = await S.conquistas(sid, j.id, fresco, !!j.familia); } catch (e) { if (/privadas/.test(e.message)) privado = e; else throw e; } finally { passo(); } }),
      // sem resposta do SteamSpy o jogo usa uma mediana geral, e a próxima carga tenta de novo
      emParalelo(abertos, 3, async (j) => { try { if (j.min) j.tempos = await S.tempos(j.id); } finally { passo(); } }),
    ]);
    if (privado) throw privado;
    for (const j of jogos) {
      j.jg = fichas.get(j.id) || { id: j.id, n: j.nome, tags: {} }; j.tags = j.jg.tags; j.idle = ehIdle(j.tags); j.manual = j.familia === 'manual';
      const h = RUIDO.test(j.nome) ? { tempo: 0, conquistas: 0, valor: 0 } : interesseHistorico(j, j.tempos, j.idle);
      j.interesse = { ...h, atual: h.valor || j.min2 ? interesseAtual(j, h.valor) : 0 };
    }
    const p = { sid, em: Date.now(), resumo, jogos };
    this.perfis.set(sid, p); this.contextos.delete(sid);
    return p;
  }

  /** O perfil do motor pelo interesse pedido: 'valor' (histórico) ou 'atual'. */
  montar(jogos, qual, contagem) {
    // edições do mesmo jogo (o Skyrim original e a Special Edition) contam uma vez, pela de maior interesse
    const porNome = new Map();
    for (const j of jogos) {
      const e = j.interesse[qual], b = nomeBase(j.nome) || j.id;
      if (e > 0 && e >= (qual === 'atual' ? MIN_ATUAL : 0) && !(porNome.get(b)?.e >= e)) porNome.set(b, { id: j.id, jg: j.jg, e });
    }
    return montarPerfil([...porNome.values()], contagem);
  }
  contagem() {
    if (this.contagemDe !== this.steam.populares) { this.contagemDe = this.steam.populares; this.contagemPronta = contarCatalogo([...this.steam.populares.values()]); }
    return this.contagemPronta;
  }
  dimensoes(p, qual = 'valor') { const P = this.montar(p.jogos, qual, this.contagem()); return P.jogos.length ? perfilPorDimensao(P) : []; }

  /** combina: de 0 a 100, o quanto as características de cada jogo nunca aberto combinam com o perfil. */
  comCombinacao(p) {
    const P = this.montar(p.jogos, 'valor', this.contagem()), nunca = p.jogos.filter((j) => !j.min && !j.familia), v = nunca.map((j) => conteudo(P, j.jg).total), maior = Math.max(1e-9, ...v);
    nunca.forEach((j, i) => { j.combina = Math.round(100 * v[i] / maior); });
    return p.jogos;
  }

  /** Candidatos: o catálogo popular da loja, os que as relações apontam e a lista de desejos. */
  async candidatos(P, possuidos, desejos, progresso) {
    const S = this.steam;
    const ids = new Set([...(await S.catalogo(progresso)).keys(), ...desejos]);
    for (const h of P.jogos) for (const id of this.relacoes.de(h.id)?.ids || []) ids.add(id);
    const bases = new Set([...possuidos.values()].map(nomeBase).filter((b) => b.length >= 4)), fichas = await S.detalhes([...ids], progresso), agora = Date.now() / 1000;
    // fora: os que já tem, outra edição de um deles, o que não é jogo, o que não está à venda e os só para adultos
    const serve = (j) => !possuidos.has(j.id) && !bases.has(nomeBase(j.n)) && !RUIDO.test(j.n) && !j.adulto && j.preco && j.d && j.d <= agora && Object.keys(j.tags).length;
    // uma edição de cada jogo: a mais avaliada
    const porNome = new Map();
    for (const j of fichas.values()) { if (!serve(j)) continue; const b = nomeBase(j.n) || String(j.id), a = porNome.get(b); if (!a || a.pos + a.neg < j.pos + j.neg) porNome.set(b, j); }
    return [...porNome.values()];
  }

  /** Os candidatos já pontuados pelos dois interesses, sem os ajustes. Fica em memória por algumas horas. */
  async contexto(sid, progresso, opcoes = {}) {
    this.relacoes.recarregar();
    const p = opcoes.perfil || await this.perfil(sid, progresso);
    const pronto = this.contextos.get(sid);
    if (!opcoes.perfil && pronto && pronto.p === p && pronto.relacoes === this.relacoes.lidoEm && Date.now() - pronto.em < HORAS_CONTEXTO * 3600e3) return pronto;
    await this.steam.catalogo(progresso);
    const contagem = this.contagem(), P = this.montar(p.jogos, 'valor', contagem), A = this.montar(p.jogos, 'atual', contagem);
    if (!P.jogos.length) throw erro(400, 'Nenhum jogo com dedicação suficiente para montar o seu gosto. Jogue um pouco mais ou inclua os jogos da Família Steam.');
    const desejos = opcoes.perfil ? { ids: [] } : await this.steam.wishlist(sid);
    const fichas = await this.candidatos(P, new Map(p.jogos.map((j) => [j.id, j.nome])), desejos.ids, progresso);
    progresso?.('Calculando', null);
    const ctx = { em: Date.now(), p, relacoes: this.relacoes.lidoEm, P, A, desejos, cs: pontuar(P, fichas, this.relacoes), agora: A.jogos.length ? pontuar(A, fichas, this.relacoes) : [] };
    if (!opcoes.perfil) this.contextos.set(sid, ctx);
    return ctx;
  }

  /** As listas de uma pessoa: principal (interesse histórico), agora (interesse atual) e a lista de desejos. */
  async recomendar(sid, opcoes = {}, progresso, teste = {}) {
    const O = { ...OPCOES_PADRAO, ...opcoes }, ajustes = teste.ajustes || this.ajustes.ler(sid), ctx = await this.contexto(sid, progresso, teste);
    await this.steam.detalhes(ajustes.filter((a) => a.alvo.startsWith('jogo:')).map((a) => +a.alvo.slice(5)));
    const jogoDe = (id) => this.steam.fichas.get(id) || this.steam.populares.get(id), desejos = new Set(ctx.desejos.ids);
    const ordenar = (P, cs) => {
      const l = aplicarAjustes(P, cs, ajustes, { vizinhos: this.relacoes, jogoDe, desejos });
      ajustarPopularidade(l, O.popularidade, (c) => c.jg.pos + c.jg.neg, { campo: 'nota' });
      return l.sort((a, b) => b.nota - a.nota);
    };
    const ordem = ordenar(ctx.P, ctx.cs), lista = montarLista(ctx.P, ordem, O.modo);
    return {
      ...ctx, ordem, lista, ajustes, desejados: ordem.filter((c) => c.desejo),
      listaAgora: ctx.agora.length ? montarLista(ctx.A, ordenar(ctx.A, ctx.agora).filter((c) => c.jg.pos + c.jg.neg >= 200 && c.jg.pos >= 0.7 * (c.jg.pos + c.jg.neg)), O.modo, N_AGORA) : [],
    };
  }

  /** Procura os jogos da Família Steam pelas conquistas, no catálogo popular e nos jogos da base de bibliotecas. */
  async varrerFamilia(sid, progresso) {
    const populares = await this.steam.catalogo(progresso), r = await this.steam.varrerConquistas(sid, [...new Set([...populares.keys(), ...this.relacoes.vizinhos.keys()])], progresso);
    this.esquecer(sid);
    return r;
  }

  async continuacoes(sid) {
    const { jogos } = await this.perfil(sid), jogados = jogos.filter((j) => j.min > 0 || j.familia).sort((a, b) => b.min - a.min);
    const fora = new Set(this.ajustes.ler(sid).filter((a) => a.acao === 'nenhuma').map((a) => a.alvo));
    const r = await this.steam.continuacoes(jogados, new Set(jogos.map((j) => j.id)), jogos.map((j) => j.nome));
    for (const k of ['lancados', 'anunciados']) r[k] = r[k].filter((c) => !fora.has('jogo:' + c.id));
    return r;
  }
}

/** O adaptador de jogos no formato do contrato (src/adaptadores/contrato.js). */
export function adaptadorJogos(jogos) {
  return {
    id: 'steam', midias: ['jogos'],
    importar: async (entrada, progresso) => jogos.perfil((await jogos.steam.resolver(entrada)).steamid, progresso),
    resolver: async (ids) => ids,                       // o appid da Steam já é o id canônico
    metadados: async (id) => (await jogos.steam.detalhes([+id])).get(+id) || null,
    candidatos: async (sid, progresso) => (await jogos.contexto(sid, progresso)).cs.map((c) => c.jg),
    gosto: (j) => j.interesse?.valor ?? null,
    pesosPadrao: () => PESOS,
    continuacoes: (sid) => jogos.continuacoes(sid),
  };
}
