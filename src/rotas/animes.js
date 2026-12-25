/** API dos mangás e animes. O AniList e a Dublapédia são chamados daqui, nunca pela página. */
import { Animes, MIDIA } from '../adaptadores/animes/index.js';
import { catalogo } from '../adaptadores/animes/conteudo.js';
import { lerBanco, validarBanco, gravarBanco, atualizarBanco } from '../adaptadores/animes/dublapedia.js';
import { registrarAdaptador } from '../adaptadores/index.js';
import { iniciarTarefa } from '../util/tarefas.js';

const json = (corpo) => JSON.parse(corpo?.toString() || '{}');

let servico = null;
/** Baixa o catálogo dos animes por conteúdo, se ainda não estiver no cache. Falhar aqui não atrapalha o servidor. */
export const aquecerAnimes = () => catalogo(servico).catch((e) => console.warn('Catálogo de animes:', e.message));

export function rotasAnimes(db, pasta) {
  const animes = servico = new Animes(db, pasta);
  let atualizando = null;
  registrarAdaptador(MIDIA, {
    id: 'anilist', midias: ['animes', 'mangas'],
    importar: (nome, p) => animes.importar(nome, p),
    resolver: async (ids) => ids,                       // o AniList já dá o id canônico de cada obra
    metadados: async (id) => { await animes.carregarObras([id]); return animes.obras.get(id) || null; },
    candidatos: (nome, t, op, p) => animes.recomendar(nome, t, op, p),
    gosto: (e) => e.score > 0 ? e.score / 10 : null,
    pesosPadrao: () => ({ favBonus: 1.5, mediaFixa: 6.5, minNotas: 30 }),
    porUsuarios: (t, ids, p) => animes.recomendacoesDe(t, ids, p),
    continuacoes: (nome, p, t = 'ANIME') => animes.novidades(nome, t, p),
    filtrosExtras: [{ id: 'dub', nome: 'Dublagem', tipo: 'idioma' }],
  });

  /** Junta { id: franquia } às listas, com as relações já guardadas: o perfil mostra uma obra por franquia. */
  const comFranquias = (P) => P && { ...P, franquias: animes.franquiasDe(Object.values(P.lists).flat().map((e) => e.mediaId)) };
  const tipoValido = (t) => { if (!['ANIME', 'MANGA'].includes(t)) throw Object.assign(new Error('Tipo deve ser ANIME ou MANGA.'), { status: 400 }); return t; };
  const perfilValido = (n) => { if (!n) throw Object.assign(new Error('Falta o usuário.'), { status: 400 }); return n; };

  return {
    /** Obras escondidas da lista. POST { nome, tipo, id, titulo }; DELETE ?nome=&tipo=&id= mostra de novo. */
    'GET /api/animes/escondidas': (req, url) => animes.escondidas[tipoValido(url.searchParams.get('tipo'))].ler(perfilValido(url.searchParams.get('nome'))),
    'POST /api/animes/escondidas': (req, url, corpo) => {
      const { nome, tipo, id, titulo } = json(corpo);
      return animes.escondidas[tipoValido(tipo)].marcar(perfilValido(nome), 'nenhuma', [{ alvo: 'obra:' + id, nome: titulo }], { id, t: titulo });
    },
    'DELETE /api/animes/escondidas': (req, url) => animes.escondidas[tipoValido(url.searchParams.get('tipo'))].desfazer(perfilValido(url.searchParams.get('nome')), 'obra:' + url.searchParams.get('id')),
    /** Corpo: { nome }. Lê o perfil, as listas e os favoritos do AniList. */
    'POST /api/animes/carregar': (req, url, corpo) => {
      const { nome } = json(corpo);
      return { tarefa: iniciarTarefa(async (p) => comFranquias(await animes.importar(nome, p))) };
    },
    'GET /api/animes/perfil': (req, url) => comFranquias(animes.perfil(url.searchParams.get('nome') || '')) || { _status: 404, erro: 'Perfil não carregado.' },
    'GET /api/animes/usuarios': () => db.prepare('SELECT usuario, importado FROM perfis WHERE midia = ? ORDER BY importado DESC').all(MIDIA),
    /** Corpo: { nome, tipo: ANIME|MANGA, unscored, formats, verVistos, favBonus }. */
    'POST /api/animes/recomendar': (req, url, corpo) => {
      const { nome, tipo, ...opcoes } = json(corpo);
      if (!['ANIME', 'MANGA'].includes(tipo)) throw Object.assign(new Error('Tipo deve ser ANIME ou MANGA.'), { status: 400 });
      return { tarefa: iniciarTarefa((p) => animes.recomendar(nome, tipo, opcoes, p)) };
    },
    /** Corpo: { idioma, ids }. Devolve { id: true|false }. */
    'POST /api/animes/dublagem': (req, url, corpo) => { const { idioma, ids = [] } = json(corpo); return animes.dublagem(idioma, ids); },
    /** Corpo: { nome, tipo: ANIME|MANGA }. Só obras e continuações do tipo pedido. */
    'POST /api/animes/novidades': (req, url, corpo) => {
      const { nome, tipo = 'ANIME' } = json(corpo);
      if (!['ANIME', 'MANGA'].includes(tipo)) throw Object.assign(new Error('Tipo deve ser ANIME ou MANGA.'), { status: 400 });
      return { tarefa: iniciarTarefa((p) => animes.novidades(nome, tipo, p)) };
    },
    /** Staff e estúdios favoritos que valem para o tipo (ANIME ou MANGA). */
    'GET /api/animes/favoritos-tipo': (req, url) => animes.staffFavoritos(url.searchParams.get('nome') || '', url.searchParams.get('tipo') || 'ANIME'),
    'GET /api/animes/dublapedia': () => ({ banco: lerBanco(db), atualizando }),
    'POST /api/animes/dublapedia/atualizar': () => {
      if (atualizando) return { tarefa: atualizando };
      atualizando = iniciarTarefa((p) => atualizarBanco(db, p).finally(() => { atualizando = null; }));
      return { tarefa: atualizando };
    },
    /** Corpo: o JSON exportado antes. */
    'POST /api/animes/dublapedia/importar': (req, url, corpo) => {
      const raw = json(corpo);
      if (!validarBanco(raw)) throw Object.assign(new Error('Esse arquivo não parece ser um banco de dublagem exportado por aqui.'), { status: 400 });
      gravarBanco(db, raw);
      return { ok: true };
    },
  };
}
