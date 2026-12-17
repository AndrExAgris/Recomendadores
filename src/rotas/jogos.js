/** API dos jogos. A Steam, o SteamSpy e o Wikidata são chamados daqui, nunca pela página. */
import { Jogos, erro } from '../adaptadores/jogos/steam.js';
import { registrarAdaptador } from '../adaptadores/index.js';
import { iniciarTarefa } from '../util/tarefas.js';

const json = (corpo) => JSON.parse(corpo?.toString() || '{}');

export function rotasJogos(db) {
  const jogos = new Jogos(db);
  // catálogo de versões do SteamSpy (para achar os jogos do Steam Family), uma página por minuto, em segundo plano
  if (process.env.NODE_ENV === 'production') setTimeout(() => jogos.baixarPaginasSpy(), 5000).unref?.();
  const sid = (url) => { const s = url.searchParams.get('steamid') || ''; if (!/^\d{17}$/.test(s)) throw erro(400, 'SteamID inválido.'); return s; };
  const fresco = (url) => !!url.searchParams.get('fresco');

  registrarAdaptador('jogos', {
    id: 'steam', midias: ['jogos'],
    importar: (entrada) => jogos.resolver(entrada).then(({ steamid }) => jogos.jogos(steamid)),
    resolver: async (ids) => ids,                       // o appid da Steam já é o id canônico
    metadados: async (id) => (await jogos.itens([id]))[id] || null,
    candidatos: (tag) => jogos.tag(tag),                // a pontuação fica na página, como no antigo
    gosto: () => null,                                  // calculado na página (web/jogos/gosto.js): frequência das tags e bônus de tempo
    pesosPadrao: () => ({ ausente: -0.4, minimo: 0.15, bonus: 0.5, generica: 0.3 }),
    continuacoes: (steamid) => jogos.jogos(steamid).then(({ jogos: js }) => jogos.continuacoes(js.filter((j) => j.min > 0 || j.familia), new Set(js.map((j) => j.id)))),
  });

  return {
    'GET /api/jogos/estado': () => jogos.estado(),
    'GET /api/jogos/resolver': (req, url) => jogos.resolver(url.searchParams.get('entrada')),
    'GET /api/jogos/resumo': (req, url) => jogos.resumo(sid(url)),
    'GET /api/jogos/jogos': (req, url) => jogos.jogos(sid(url), fresco(url)),
    'GET /api/jogos/conquistas': (req, url) => jogos.conquistas(sid(url), +url.searchParams.get('appid'), fresco(url)),
    'GET /api/jogos/spy': (req, url) => jogos.spy(+url.searchParams.get('appid')),
    'GET /api/jogos/itens': (req, url) => jogos.itens((url.searchParams.get('ids') || '').split(',')),
    'GET /api/jogos/tag': (req, url) => jogos.tag(url.searchParams.get('tag') || ''),
    /** Todas as tags da loja da Steam (nomes em inglês, como o SteamSpy), para o gosto saber as que você não tem. */
    'GET /api/jogos/tags': async () => ({ tags: Object.values(await jogos.lerNomesTags()).sort() }),
    'GET /api/jogos/wishlist': (req, url) => jogos.wishlist(sid(url), fresco(url)),
    'GET /api/jogos/familia': (req, url) => ({ ids: jogos.lerFamilia(sid(url)) }),
    'POST /api/jogos/familia': (req, url, corpo) => { const { steamid, texto } = json(corpo); return jogos.salvarFamilia(steamid, texto); },
    'GET /api/jogos/inferidos': (req, url) => jogos.inferidos(sid(url), fresco(url)),
    /** Continuações pelo Wikidata (tarefa: a primeira vez pode levar alguns segundos). */
    'POST /api/jogos/continuacoes': (req, url, corpo) => {
      const { steamid } = json(corpo);
      if (!/^\d{17}$/.test(steamid || '')) throw erro(400, 'Carregue o perfil antes.');
      return { tarefa: iniciarTarefa(async (progresso) => {
        progresso('Procurando as séries dos seus jogos no Wikidata…', null);
        const { jogos: js } = await jogos.jogos(steamid);
        const jogados = js.filter((j) => j.min > 0 || j.familia).sort((a, b) => b.min - a.min);
        return jogos.continuacoes(jogados, new Set(js.map((j) => j.id)), js.map((j) => j.nome));
      }) };
    },
  };
}
