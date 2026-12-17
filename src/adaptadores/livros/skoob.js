/**
 * Leitura da estante do Skoob pela API interna do site (prd-api.skoob.com.br). Porte do skoob.py do recomendador
 * de livros antigo (repositório Projetos); a lógica de login e paginação segue a ferramenta tropxeskoob (MIT/Apache).
 * A API não é oficial: se o Skoob mudar, ajuste os nomes aqui (o diagnóstico da página mostra os campos achados).
 *
 * O login (email e senha, ou token) nunca é gravado: só o token fica na memória (src/sessoes.js).
 */
import { sleep, buscarComPrazo } from '../../util/comum.js';

const API = 'https://prd-api.skoob.com.br/api/v1';
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36';
const PAUSA_PAGINAS = 1500;

export class ErroSkoob extends Error {}

/* Cabeçalhos iguais aos do site novo do Skoob (Next.js, dez/2026): Authorization com o token puro (vazio antes
   do login), JSON e, no login por senha, platform-origin-login: web. Origin e Referer são os que o navegador manda. */
const cabecalhos = (token) => ({
  'User-Agent': UA, Accept: 'application/json', 'Content-Type': 'application/json',
  Origin: 'https://www.skoob.com.br', Referer: 'https://www.skoob.com.br/', Authorization: token || '',
});

/** Faz o pedido e devolve { status, dados }. etapa diz, nas mensagens de erro, o que estava sendo feito. */
async function pedirCru(url, dados, cab, etapa) {
  let r;
  try {
    r = await buscarComPrazo(url, 30000, { method: dados ? 'POST' : 'GET', headers: cab, body: dados ? JSON.stringify(dados) : undefined });
  } catch (e) {
    throw new ErroSkoob(`Não consegui falar com o Skoob ao ${etapa} (${e.name === 'AbortError' ? 'demorou demais' : e.message}). Confira a internet do servidor.`);
  }
  const texto = await r.text();
  /* Desde dez/2026 o Skoob fica atrás do desafio anti-robô do Cloudflare ("Just a moment..."): qualquer pedido que
     não venha de um navegador recebe 403, com senha certa ou token válido. Só a exportação pelo navegador passa. */
  if (r.status === 403 && (r.headers.get('cf-mitigated') || /Just a moment|challenge-platform/i.test(texto))) {
    throw new ErroSkoob(`O Skoob bloqueou o pedido do servidor ao ${etapa}: ele agora só aceita navegadores (proteção anti-robô do Cloudflare), então senha e token não funcionam daqui. Use a importação por arquivo: o comando roda no seu navegador, no Skoob, e baixa a estante num arquivo.`);
  }
  let json = null;
  try { json = texto ? JSON.parse(texto) : null; } catch { /* HTML ou vazio */ }
  return { status: r.status, dados: json, texto };
}

async function pedir(url, dados, cab, etapa) {
  const { status, dados: json, texto } = await pedirCru(url, dados, cab, etapa);
  if (status === 401 || status === 403) {
    throw new ErroSkoob(`O Skoob aceitou o login, mas recusou ${etapa} (resposta ${status}). O token pode ter expirado: copie um novo ou entre de novo com email e senha.`);
  }
  if (status < 200 || status >= 300) throw new ErroSkoob(`O Skoob respondeu ${status} ao ${etapa}: ${texto.slice(0, 200)}`);
  if (json === null) throw new ErroSkoob(`O Skoob devolveu algo que não é JSON ao ${etapa}.`);
  return json;
}

/** O token é um JWT; o id do usuário fica no campo 'id' do payload. */
export function idDoToken(token) {
  try {
    const dados = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    for (const k of ['id', 'user_id', 'sub']) if (dados[k] !== undefined && dados[k] !== null && dados[k] !== '') return String(dados[k]);
  } catch { /* não é JWT */ }
  return null;
}

export function limparToken(token) {
  let t = String(token || '').trim().replace(/^"|"$/g, '');
  try { t = decodeURIComponent(t); } catch { /* fica como está */ }
  if (t.toLowerCase().startsWith('bearer ')) t = t.slice(7).trim();
  return t.replace(/^tokenClient=/, '').trim();
}

/**
 * Login por email e senha, como a tela "Entrar com email" do site: primeiro confere se o email tem conta
 * (/v1/user/check-email), depois manda email e senha (/v1/user/signin-by-password). O site apara os espaços do
 * email e da senha; aqui também. Cada etapa tem a sua mensagem de erro, para saber onde parou.
 */
export async function entrar(emailBruto, senhaBruta) {
  const email = String(emailBruto || '').trim(), senha = String(senhaBruta || '').trim();
  const conta = await pedirCru(`${API}/user/check-email?email=${encodeURIComponent(email)}`, null, cabecalhos(), 'conferir o email');
  if (conta.status === 404) throw new ErroSkoob(`O Skoob não achou conta com o email ${email}. Confira o email ou use o token.`);
  const r = await pedirCru(`${API}/user/signin-by-password`, { email, password: senha }, { ...cabecalhos(), 'platform-origin-login': 'web' }, 'entrar');
  if (r.status === 401 || r.status === 403) {
    throw new ErroSkoob(`O Skoob recusou a senha (resposta ${r.status}; o email ${conta.status === 200 ? 'existe' : 'não pôde ser conferido'}). Se a senha está certa, use o token: ele não depende do login por senha.`);
  }
  if (r.status < 200 || r.status >= 300 || !r.dados) throw new ErroSkoob(`O Skoob respondeu ${r.status} ao entrar: ${r.texto.slice(0, 200)}`);
  const blocos = [r.dados, r.dados?.response || {}];
  const token = blocos.find((b) => b && typeof b === 'object' && b.token)?.token;
  let usuario = null;
  for (const b of blocos) if (b && typeof b.user === 'object' && b.user?.id != null) { usuario = String(b.user.id); break; }
  if (!token) throw new ErroSkoob('O login passou, mas o Skoob não devolveu um token. Use o token copiado do site.');
  return { token, usuario: usuario || idDoToken(token) };
}

/** Lista bruta dos itens de todas as estantes de livros. */
export async function lerEstante(token, usuario, progresso) {
  const itens = [];
  for (let pagina = 1; ; pagina++) {
    const q = new URLSearchParams({ page: pagina, limit: 30, bookshelf_type: 'book', user_id: usuario, filter: 'all', search_type: 'title' });
    const dados = await pedir(`${API}/bookshelf?${q}`, null, cabecalhos(token), `a leitura da estante (página ${pagina})`);
    const lote = dados.items || [];
    const total = parseInt(dados.total_pages || 1, 10);
    itens.push(...lote);
    progresso?.(pagina, total, itens.length);
    if (!lote.length || pagina >= total) break;
    await sleep(PAUSA_PAGINAS);
  }
  return itens;
}

/* ------------------------------------------------------------------ normalização
   O formato dos itens não é documentado, então cada campo é procurado pelo nome. */

export function achatar(obj, prefixo = '') {
  const saida = {};
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    for (const [k, v] of Object.entries(obj)) Object.assign(saida, achatar(v, prefixo ? `${prefixo}.${k}` : String(k)));
  } else if (Array.isArray(obj)) {
    if (obj.length && obj.every((x) => x === null || typeof x !== 'object')) saida[prefixo] = obj;
    else obj.slice(0, 5).forEach((v, i) => Object.assign(saida, achatar(v, `${prefixo}[${i}]`)));
  } else saida[prefixo] = obj;
  return saida;
}

const ultima = (c) => c.split('.').pop().replace(/\[\d+\]/g, '').toLowerCase();

const REGRAS = {
  titulo: { nomes: ['title', 'titulo', 'nome_portugues', 'nome', 'name', 'book_title'], preferir: ['book', 'edicao', 'edition', 'livro'], evitar: ['author', 'autor', 'publisher', 'editora', 'user', 'serie'] },
  subtitulo: { nomes: ['subtitle', 'subtitulo'], preferir: ['book', 'edicao'], evitar: [] },
  autor: { nomes: ['author', 'autor', 'authors', 'autores', 'author_name', 'name', 'nome'], exigir: ['author', 'autor'], preferir: [], evitar: ['id'] },
  isbn: { contem: 'isbn', preferir: ['13'], evitar: [] },
  nota: { nomes: ['rating', 'nota', 'ranking', 'rate', 'user_rating', 'stars', 'avaliacao', 'score'], preferir: ['user', 'usuario', 'bookshelf', 'estante'], evitar: ['media', 'average', 'avg', 'total', 'count', 'book.', 'edicao.'] },
  status: { nomes: ['status', 'type', 'tipo', 'shelf', 'bookshelf', 'estante', 'reading_status', 'shelf_id', 'bookshelf_id', 'type_id'], preferir: ['bookshelf', 'estante', 'shelf', 'user'], evitar: ['book.', 'edicao.', 'print', 'media'] },
  progresso: { contemAlgum: ['percent', 'porcent', 'progress'], preferir: [], evitar: [] },
  paginas: { nomes: ['pages', 'paginas', 'page_count', 'num_pages', 'number_of_pages', 'pages_count'], preferir: [], evitar: ['read', 'lidas', 'current'] },
  ano: { nomes: ['year', 'ano', 'published_year', 'publication_year', 'release_year'], preferir: [], evitar: ['read', 'leitura'] },
  editora: { nomes: ['publisher', 'editora', 'publisher_name', 'name', 'nome'], exigirCaminho: ['publisher', 'editora'], preferir: [], evitar: ['id'] },
  capa: { contemAlgum: ['cover', 'capa', 'image', 'img'], preferir: ['big', 'grande', 'large', 'medium'], evitar: ['user', 'usuario', 'avatar', 'author', 'autor'] },
  serie: { contemAlgum: ['serie', 'series', 'colecao', 'collection'], preferir: ['name', 'nome', 'title'], evitar: ['id', 'number', 'numero', 'volume', 'order'] },
  volume: { nomes: ['volume', 'serie_number', 'series_number', 'numero', 'number', 'order', 'series_order', 'volume_number'], exigirCaminho: ['serie', 'series', 'volume', 'colecao', 'collection'], preferir: [], evitar: ['id'] },
  id: { nomes: ['book_id', 'livro_id', 'id'], preferir: ['book', 'livro', 'edicao'], evitar: ['user', 'usuario', 'author', 'autor', 'publisher', 'edition'] },
  edicao: { nomes: ['edition_id', 'edicao_id', 'edition'], preferir: [], evitar: ['user', 'usuario'] },
};

function candidatosCampo(plano, campo) {
  const r = REGRAS[campo], saida = [];
  for (const [caminho, valor] of Object.entries(plano)) {
    const nome = ultima(caminho), baixo = caminho.toLowerCase();
    if (r.nomes && !r.nomes.includes(nome)) continue;
    if (r.contem && !nome.includes(r.contem)) continue;
    if (r.contemAlgum && !r.contemAlgum.some((t) => baixo.includes(t))) continue;
    if (r.exigir && !r.exigir.some((t) => baixo.includes(t))) continue;
    if (r.exigirCaminho && !r.exigirCaminho.some((t) => baixo.includes(t))) continue;
    if (valor === null || valor === undefined || valor === '' || (Array.isArray(valor) && !valor.length)) continue;
    let pontos = 2 * r.preferir.filter((t) => baixo.includes(t)).length;
    pontos -= 3 * r.evitar.filter((t) => baixo.includes(t)).length;
    pontos -= (baixo.match(/\./g) || []).length;
    saida.push([pontos, caminho]);
  }
  return saida.sort((a, b) => b[0] - a[0]).map(([, c]) => c);
}

export function numero(v) {
  if (typeof v === 'boolean') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') { const m = v.match(/^\s*(-?\d+(?:[.,]\d+)?)\s*%?\s*$/); if (m) return parseFloat(m[1].replace(',', '.')); }
  return null;
}
const isbnValido = (v) => [10, 13].includes(String(v ?? '').replace(/[^0-9Xx]/g, '').length);

export function detectarCampos(itens) {
  const votos = Object.fromEntries(Object.keys(REGRAS).map((c) => [c, new Map()]));
  for (const item of itens.slice(0, 40)) {
    const plano = achatar(item);
    for (const campo of Object.keys(REGRAS)) {
      let cands = candidatosCampo(plano, campo);
      if (campo === 'isbn') { const v = cands.filter((c) => isbnValido(plano[c])); if (v.length) cands = v; }
      if (campo === 'capa') cands = cands.filter((c) => typeof plano[c] === 'string' && plano[c].startsWith('http'));
      if (['serie', 'titulo', 'autor'].includes(campo)) cands = cands.filter((c) => typeof plano[c] === 'string' || Array.isArray(plano[c]));
      if (['nota', 'progresso', 'paginas', 'ano', 'volume'].includes(campo)) cands = cands.filter((c) => numero(plano[c]) !== null);
      if (cands.length) { const c = cands[0].replace(/\[\d+\]/g, '[0]'); votos[campo].set(c, (votos[campo].get(c) || 0) + 1); }
    }
  }
  const mapa = {};
  for (const [campo, v] of Object.entries(votos)) if (v.size) mapa[campo] = [...v].sort((a, b) => b[1] - a[1])[0][0];
  return mapa;
}

function pegar(item, caminho) {
  let atual = item;
  for (const parte of caminho.match(/[^.[\]]+|\[\d+\]/g) || []) {
    if (parte.startsWith('[')) { const i = +parte.slice(1, -1); if (!Array.isArray(atual) || i >= atual.length) return null; atual = atual[i]; }
    else { if (!atual || typeof atual !== 'object' || Array.isArray(atual)) return null; atual = atual[parte]; }
    if (atual === null || atual === undefined) return null;
  }
  return atual;
}

function todosAutores(item, caminho) {
  if (!caminho) return [];
  const m = caminho.match(/^(.*?)\[0\](.*)$/);
  if (!m) {
    const v = pegar(item, caminho);
    if (Array.isArray(v)) return v.filter(Boolean).map(String);
    if (typeof v === 'string') return v.split(/\s*[,;/]\s*|\s+e\s+/).map((a) => a.trim()).filter(Boolean);
    return [];
  }
  const nomes = [];
  for (let i = 0; i < 10; i++) { const v = pegar(item, `${m[1]}[${i}]${m[2]}`); if (v === null) break; nomes.push(String(v)); }
  return nomes;
}

const STATUS_EXATO = { read: 'lido', reading: 'lendo', want_to_read: 'quero_ler', rereading: 'relendo', abandoned: 'abandonado' };
const STATUS_TEXTO = [['abandon', 'abandonado'], ['larg', 'abandonado'], ['relend', 'relendo'], ['reread', 'relendo'], ['quero', 'quero_ler'], ['want', 'quero_ler'],
  ['desej', 'quero_ler'], ['lendo', 'lendo'], ['reading', 'lendo'], ['current', 'lendo'], ['lido', 'lido'], ['read', 'lido'], ['finish', 'lido']];
const STATUS_NUMERO = { 1: 'lido', 2: 'lendo', 3: 'quero_ler', 4: 'relendo', 5: 'abandonado' };

function status(v) {
  if (v === null || v === undefined) return 'desconhecido';
  const n = numero(v);
  if (n !== null) return STATUS_NUMERO[Math.trunc(n)] || 'desconhecido';
  const s = String(v).toLowerCase().trim();
  if (STATUS_EXATO[s]) return STATUS_EXATO[s];
  for (const [t, st] of STATUS_TEXTO) if (s.includes(t)) return st;
  return 'desconhecido';
}

export function normalizar(itens) {
  const mapa = detectarCampos(itens), livros = [];
  for (const item of itens) {
    const campo = (nome) => (mapa[nome] ? pegar(item, mapa[nome]) : null);
    const isbn = String(campo('isbn') ?? '').replace(/[^0-9Xx]/g, '').toUpperCase();
    let nota = numero(campo('nota'));
    if (nota !== null) { if (nota > 5) nota /= 2; if (nota <= 0) nota = null; }
    let prog = numero(campo('progresso'));
    if (prog !== null && prog > 0 && prog <= 1 && !(mapa.progresso || '').includes('percent')) prog *= 100;
    const capa = campo('capa');
    const livro = {
      skoob_id: String(campo('id') ?? ''), edicao_id: String(campo('edicao') ?? ''),
      titulo: String(campo('titulo') ?? '').trim(), subtitulo: String(campo('subtitulo') ?? '').trim(),
      autores: todosAutores(item, mapa.autor), isbn: [10, 13].includes(isbn.length) ? isbn : '',
      nota, status: status(campo('status')), progresso: prog,
      paginas: Math.trunc(numero(campo('paginas')) || 0) || null, ano: Math.trunc(numero(campo('ano')) || 0) || null,
      editora: String(campo('editora') ?? '').trim(), capa: typeof capa === 'string' ? capa : '',
      serie: String(campo('serie') ?? '').trim(), volume: numero(campo('volume')),
      /* trecho da página da edição que o comando de exportação traz (título, título original e ISBN) */
      pagina_skoob: typeof item.__pagina === 'string' ? item.__pagina.slice(0, 20000) : '',
    };
    if (livro.titulo) livros.push(livro);
  }
  return { livros, mapa };
}

/* ------------------------------------------------------------------ página pública da edição
   A estante não traz ISBN, título original e série, mas www.skoob.com.br/book/<edição> mostra. */

function textoHtml(html) {
  let h = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  h = h.replace(/<br\s*\/?>|<\/(p|div|h[1-6]|li|span|a|section|header)>/gi, '\n');
  let t = h.replace(/<[^>]+>/g, ' ');
  for (const [a, b] of [['&amp;', '&'], ['&quot;', '"'], ['&#x27;', "'"], ['&#39;', "'"], ['&lt;', '<'], ['&gt;', '>'], ['&nbsp;', ' ']]) t = t.split(a).join(b);
  return t.split('\n').filter((l) => l.trim()).map((l) => l.replace(/\s+/g, ' ').trim());
}

const LINHA_TITULO = /^(.+?)(?:\s*\(([^()]*?)\s*#\s*(\d+(?:[.,]\d+)?)\))?\s+-\s*(.*)$/;

export function analisarPagina(html, autor = '') {
  const linhas = textoHtml(html), corrido = linhas.join('\n');
  const saida = { isbn13: '', isbn10: '', titulo_original: '', serie: '', volume: null };
  let m = corrido.match(/ISBN-13:\s*(97[89]\d{10})/);
  if (m) saida.isbn13 = m[1];
  m = corrido.match(/ISBN-10:\s*(\d{9}[\dXx])/);
  if (m) saida.isbn10 = m[1].toUpperCase();
  let candidata = null;
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  if (h1) {
    candidata = textoHtml(h1[1]).join(' ');
    if (autor && candidata.endsWith(autor)) candidata = candidata.slice(0, -autor.length).trimEnd();
  }
  if (!candidata || !(candidata + ' ').includes(' -')) {
    const primeiro = (autor || '').split(',')[0].trim().toLowerCase();
    for (let i = 0; i < linhas.length - 1; i++) {
      const l = linhas[i];
      if ((l.endsWith(' -') || l.includes(' - ')) && primeiro && linhas[i + 1].toLowerCase().includes(primeiro)) { candidata = l; break; }
    }
  }
  if (candidata) {
    m = (candidata.includes(' -') ? candidata : candidata + ' -').match(LINHA_TITULO);
    if (m) {
      saida.titulo_original = (m[4] || '').trim();
      if (m[2]) { saida.serie = m[2].trim(); saida.volume = parseFloat(m[3].replace(',', '.')); }
    }
  }
  return saida;
}

let bloqueado = false;
export async function detalhesEdicao(edicaoId, autor = '') {
  try {
    /* Atrás do Cloudflare, a página não abre daqui: devolve null sem esperar 30 s por livro. */
    if (bloqueado) return null;
    const r = await buscarComPrazo(`https://www.skoob.com.br/book/${edicaoId}`, 30000, { headers: { 'User-Agent': UA, Accept: 'text/html' } });
    if (r.status === 403 && r.headers.get('cf-mitigated')) { bloqueado = true; return null; }
    if (!r.ok) return null;
    return analisarPagina(await r.text(), autor);
  } catch { return null; }
}
