/**
 * Banco SQLite (node:sqlite, embutido no Node 24): obras canônicas, ids externos, registros importados,
 * perfis, feedback e o cache dos dados públicos. Nunca guarda chave de API nem login.
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const ESQUEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
-- Obra canônica: os campos do modelo comum vão em dados (JSON); edições e traduções apontam para ela por ids_externos.
CREATE TABLE IF NOT EXISTS obras (
  id INTEGER PRIMARY KEY,
  midia TEXT NOT NULL,
  titulo TEXT NOT NULL DEFAULT '',
  ano INTEGER,
  dados TEXT NOT NULL DEFAULT '{}',
  atualizada INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ids_externos (
  obra INTEGER NOT NULL REFERENCES obras(id) ON DELETE CASCADE,
  fonte TEXT NOT NULL,
  valor TEXT NOT NULL,
  PRIMARY KEY (fonte, valor)
);
CREATE INDEX IF NOT EXISTS ids_externos_obra ON ids_externos (obra);
-- Perfil importado de uma fonte (ex.: um usuário do Letterboxd): nome, quando foi importado e o que não é registro (watchlist, não encontrados).
CREATE TABLE IF NOT EXISTS perfis (
  midia TEXT NOT NULL,
  usuario TEXT NOT NULL,
  dados TEXT NOT NULL DEFAULT '{}',
  importado INTEGER NOT NULL,
  PRIMARY KEY (midia, usuario)
);
CREATE TABLE IF NOT EXISTS registros (
  midia TEXT NOT NULL,
  usuario TEXT NOT NULL,
  obra INTEGER NOT NULL REFERENCES obras(id) ON DELETE CASCADE,
  nota REAL,
  favorito INTEGER NOT NULL DEFAULT 0,
  curtido INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completo',
  data TEXT,
  extras TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY (midia, usuario, obra)
);
-- Respostas da pessoa às recomendações: visto (com nota), mais (mais assim), nao (não me interessa).
CREATE TABLE IF NOT EXISTS feedback (
  midia TEXT NOT NULL,
  usuario TEXT NOT NULL,
  obra INTEGER NOT NULL,
  tipo TEXT NOT NULL,
  valor REAL,
  PRIMARY KEY (midia, usuario, obra, tipo)
);
CREATE TABLE IF NOT EXISTS cache (
  chave TEXT PRIMARY KEY,
  valor TEXT NOT NULL,
  expira INTEGER NOT NULL
);
`;

export function abrirBanco(pasta) {
  let caminho = ':memory:';
  if (pasta !== ':memory:') {
    mkdirSync(pasta, { recursive: true });
    caminho = join(pasta, 'recomendadores.sqlite');
  }
  const db = new DatabaseSync(caminho);
  db.exec(ESQUEMA);
  return db;
}

let principal = null;
/** Banco do servidor, aberto uma vez. */
export function banco(pasta) {
  if (!principal) principal = abrirBanco(pasta);
  return principal;
}

/** Cache com validade, em segundos. undefined = não tem ou venceu. */
export function lerCache(db, chave) {
  const linha = db.prepare('SELECT valor, expira FROM cache WHERE chave = ?').get(chave);
  if (!linha || linha.expira < Date.now()) return undefined;
  return JSON.parse(linha.valor);
}

export function gravarCache(db, chave, valor, segundos) {
  db.prepare('INSERT OR REPLACE INTO cache (chave, valor, expira) VALUES (?, ?, ?)').run(chave, JSON.stringify(valor), Date.now() + segundos * 1000);
}

export function lerCacheVarios(db, chaves) {
  const out = new Map();
  const ler = db.prepare('SELECT valor, expira FROM cache WHERE chave = ?');
  const agora = Date.now();
  for (const c of chaves) { const l = ler.get(c); if (l && l.expira >= agora) out.set(c, JSON.parse(l.valor)); }
  return out;
}

export function emTransacao(db, fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

/**
 * Grava (ou atualiza) a obra canônica de um id externo e devolve o id interno.
 * Se outro id externo da mesma obra já existe (ex.: outra edição), use ligarExterno.
 */
export function gravarObra(db, midia, fonte, valor, titulo, ano, dados) {
  const achada = db.prepare('SELECT obra FROM ids_externos WHERE fonte = ? AND valor = ?').get(fonte, String(valor));
  const json = JSON.stringify(dados);
  if (achada) {
    db.prepare('UPDATE obras SET titulo = ?, ano = ?, dados = ?, atualizada = ? WHERE id = ?').run(titulo || '', ano ?? null, json, Date.now(), achada.obra);
    return achada.obra;
  }
  const r = db.prepare('INSERT INTO obras (midia, titulo, ano, dados, atualizada) VALUES (?, ?, ?, ?, ?)').run(midia, titulo || '', ano ?? null, json, Date.now());
  const id = Number(r.lastInsertRowid);
  db.prepare('INSERT INTO ids_externos (obra, fonte, valor) VALUES (?, ?, ?)').run(id, fonte, String(valor));
  return id;
}

export function obraPorExterno(db, fonte, valor) {
  return db.prepare('SELECT obra FROM ids_externos WHERE fonte = ? AND valor = ?').get(fonte, String(valor))?.obra ?? null;
}

export function ligarExterno(db, obra, fonte, valor) {
  db.prepare('INSERT OR IGNORE INTO ids_externos (obra, fonte, valor) VALUES (?, ?, ?)').run(obra, fonte, String(valor));
}
