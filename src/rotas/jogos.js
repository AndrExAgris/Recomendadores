/** API dos jogos. A Steam, a loja, o SteamSpy e o Wikidata são chamados daqui, nunca pela página. */
import { lerPedido as pedido } from '../util/comum.js';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Jogos, OPCOES_PADRAO, adaptadorJogos } from '../adaptadores/jogos/index.js';
import { DIMENSOES, MODOS, caracteristicas, explicar } from '../adaptadores/jogos/motor.js';
import { Grupo } from '../adaptadores/jogos/grupo.js';
import { registrarAdaptador } from '../adaptadores/index.js';
import { chavesConfiguradas } from '../config.js';
import { iniciarTarefa } from '../util/tarefas.js';

/** Com quem se joga, pelas categorias da loja. MMO conta como contra e junto. */
const COM_QUEM = { sozinho: [2], coop: [38, 48], local: [24, 37, 39], contra: [36, 37, 49, 47, 20] };
const TREINO = fileURLToPath(new URL('../adaptadores/jogos/bibliotecas.js', import.meta.url));
const erro400 = (m) => Object.assign(new Error(m), { status: 400 });

export function rotasJogos(db, pasta) {
  const jogos = new Jogos(db, pasta), S = jogos.steam, grupo = new Grupo(jogos);
  registrarAdaptador('jogos', adaptadorJogos(jogos));
  const valido = (s) => { if (!/^\d{17}$/.test(s || '')) throw erro400('Carregue o perfil antes.'); return s; };
  const sid = (url) => valido(url.searchParams.get('steamid'));
  const base = () => { jogos.relacoes.recarregar(); return { existe: jogos.relacoes.existe, criado: jogos.relacoes.criado, jogos: jogos.relacoes.vizinhos.size }; };
  let treino = null;
  const varreduras = new Map();

  /** Candidato no formato da página. compat: 0 a 100, em relação à melhor sugestão da lista. */
  const enxuto = (P, maior) => (c) => {
    const { tags, cat, adulto, ...f } = c.jg, grupos = {}, com = Object.keys(COM_QUEM).filter((k) => COM_QUEM[k].some((x) => cat?.includes(x)));
    for (const [g, l] of Object.entries(caracteristicas(c.jg))) if (l.length) grupos[g] = l.map(([alvo, nome]) => [alvo, nome]);
    return { ...f, com, grupos, compat: Math.max(1, Math.min(100, Math.round(100 * c.nota / maior))), descoberta: c.descoberta, desejo: c.desejo, exp: explicar(P, c).map((x) => ({ ...x, v: Math.round(x.v * 100) / 100 })) };
  };

  return {
    'GET /api/jogos/config': async () => {
      const temChave = chavesConfiguradas().steam;
      return { temChave, opcoesPadrao: OPCOES_PADRAO, modos: MODOS, dimensoes: DIMENSOES, bibliotecas: base(), tags: temChave ? await S.tagsEmPortugues().catch(() => ({})) : {} };
    },

    /** Corpo: { entrada (link, nome ou SteamID64), fresco }. A primeira vez leva 1 a 2 minutos, pelo limite do SteamSpy. */
    'POST /api/jogos/perfil': (req, url, corpo) => {
      const { entrada, fresco } = pedido(corpo);
      return { tarefa: iniciarTarefa(async (progresso) => {
        const { steamid } = await S.resolver(entrada), p = await jogos.perfil(steamid, progresso, !!fresco), desejos = await S.wishlist(steamid, !!fresco);
        return {
          steamid, resumo: p.resumo, desejos: { total: desejos.ids.length, aviso: desejos.aviso || '' }, varredura: S.varredura(steamid),
          dimensoes: jogos.dimensoes(p), atual: jogos.dimensoes(p, 'atual'), ajustes: jogos.ajustes.ler(steamid),
          jogos: jogos.comCombinacao(p).map(({ jg, manual, ...j }) => j),
        };
      }) };
    },

    /** Corpo: { steamid, opcoes: { modo, popularidade } }. */
    'POST /api/jogos/recomendar': (req, url, corpo) => {
      const { steamid, opcoes = {} } = pedido(corpo);
      valido(steamid);
      return { tarefa: iniciarTarefa(async (progresso) => {
        const inicio = Date.now(), R = await jogos.recomendar(steamid, opcoes, progresso);
        const lista = (P, l) => l.map(enxuto(P, Math.max(0.1, ...l.map((c) => c.nota))));
        return {
          lista: lista(R.P, R.lista), agora: lista(R.A, R.listaAgora), desejos: lista(R.P, R.desejados), ajustes: R.ajustes,
          jogandoAgora: [...R.A.jogos].sort((a, b) => b.e - a.e).slice(0, 6).map((h) => h.jg.n),
          resumo: { jogados: R.P.jogos.length, candidatos: R.cs.length, bibliotecas: base().existe },
          segundos: Math.round((Date.now() - inicio) / 100) / 10,
        };
      }) };
    },

    /** Família Steam. GET: os incluídos à mão; POST { steamid, texto } grava; POST remover { steamid, id }; POST varrer { steamid }. */
    'GET /api/jogos/familia': (req, url) => ({ ids: S.lerFamilia(sid(url)) }),
    'POST /api/jogos/familia': (req, url, corpo) => { const { steamid, texto } = pedido(corpo); const r = S.salvarFamilia(valido(steamid), texto); jogos.esquecer(steamid); return r; },
    'POST /api/jogos/familia/remover': (req, url, corpo) => { const { steamid, id } = pedido(corpo); S.tirarDaFamilia(valido(steamid), +id); jogos.esquecer(steamid); return { ok: true }; },
    'POST /api/jogos/familia/varrer': (req, url, corpo) => {
      const { steamid } = pedido(corpo);
      valido(steamid);
      if (!varreduras.has(steamid)) varreduras.set(steamid, iniciarTarefa((progresso) => jogos.varrerFamilia(steamid, progresso).finally(() => varreduras.delete(steamid))));
      return { tarefa: varreduras.get(steamid) };
    },

    /** Jogar com amigos. amigos: { steamid, fresco }, quem dá para escolher; grupo: { steamid, amigos: [ids] }, os jogos. */
    'POST /api/jogos/amigos': (req, url, corpo) => {
      const { steamid, fresco } = pedido(corpo);
      valido(steamid);
      return { tarefa: iniciarTarefa((progresso) => grupo.amigos(steamid, progresso, !!fresco)) };
    },
    'POST /api/jogos/grupo': (req, url, corpo) => {
      const { steamid, amigos } = pedido(corpo);
      valido(steamid);
      if (!Array.isArray(amigos) || !amigos.length) throw erro400('Escolha pelo menos um amigo.');
      amigos.forEach(valido);
      return { tarefa: iniciarTarefa((progresso) => grupo.paraJogar(steamid, amigos, progresso)) };
    },

    /** Continuações pelo Wikidata (tarefa: a primeira vez pode levar alguns segundos). */
    'POST /api/jogos/continuacoes': (req, url, corpo) => {
      const { steamid } = pedido(corpo);
      valido(steamid);
      return { tarefa: iniciarTarefa((progresso) => { progresso('Procurando as séries dos seus jogos no Wikidata…', null); return jogos.continuacoes(steamid); }) };
    },

    /** Ajustes do botão. POST { steamid, acao, motivos: [{ alvo, nome }], jogo: { id, t } }; DELETE com ?alvo= desfaz um, sem ele apaga todos. */
    'POST /api/jogos/ajustes': (req, url, corpo) => { const { steamid, acao, motivos, jogo } = pedido(corpo); return jogos.ajustes.marcar(valido(steamid), acao, motivos, jogo); },
    'DELETE /api/jogos/ajustes': (req, url) => { const alvo = url.searchParams.get('alvo'); return alvo ? jogos.ajustes.desfazer(sid(url), alvo) : jogos.ajustes.limpar(sid(url)); },

    /** Treina as relações das bibliotecas num processo à parte. Um por vez. */
    'POST /api/jogos/bibliotecas': () => {
      treino ||= iniciarTarefa((progresso) => new Promise((ok, falha) => {
        let erro = 'O treino parou no meio. Veja os logs do container.';
        const p = fork(TREINO, [], { execArgv: [] });
        p.on('message', (m) => { if (m.erro) erro = m.erro; else progresso(m.mensagem, m.progresso); });
        p.on('error', falha);
        p.on('exit', (c) => { treino = null; if (c) falha(new Error(erro)); else ok(base()); });
      }));
      return { tarefa: treino };
    },
  };
}
