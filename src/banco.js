/**
 * Banco SQLite (node:sqlite, embutido no Node 24): obras canônicas, ids externos, criadores, registros e o
 * cache dos dados públicos (metadados e respostas das fontes). Nunca guarda chave de API nem login.
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const ESQUEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS obras (
  id INTEGER PRIMARY KEY,
  midia TEXT NOT NULL,
  titulo_original TEXT NOT NULL DEFAULT '',
  titulo_pt TEXT NOT NULL DEFAULT '',
  ano INTEGER,
  generos TEXT NOT NULL DEFAULT '[]',
  tags TEXT NOT NULL DEFAULT '[]',
  popularidade REAL,
  franquia_id TEXT,
  franquia_nome TEXT,
  franquia_posicao REAL,
  atualizada INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS obras_franquia ON obras (midia, franquia_id);
CREATE TABLE IF NOT EXISTS ids_externos (
  obra INTEGER NOT NULL REFERENCES obras(id) ON DELETE CASCADE,
  fonte TEXT NOT NULL,
  valor TEXT NOT NULL,
  PRIMARY KEY (fonte, valor)
);
CREATE INDEX IF NOT EXISTS ids_externos_obra ON ids_externos (obra);
CREATE TABLE IF NOT EXISTS criadores (
  obra INTEGER NOT NULL REFERENCES obras(id) ON DELETE CASCADE,
  papel TEXT NOT NULL,
  nome TEXT NOT NULL,
  id_externo TEXT
);
CREATE INDEX IF NOT EXISTS criadores_obra ON criadores (obra);
CREATE TABLE IF NOT EXISTS registros (
  usuario TEXT NOT NULL,
  midia TEXT NOT NULL,
  obra INTEGER NOT NULL REFERENCES obras(id) ON DELETE CASCADE,
  nota REAL,
  favorito INTEGER NOT NULL DEFAULT 0,
  curtido INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  data TEXT,
  PRIMARY KEY (usuario, midia, obra)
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

/** Cache com validade, em segundos. */
export function lerCache(db, chave) {
  const linha = db.prepare('SELECT valor, expira FROM cache WHERE chave = ?').get(chave);
  if (!linha || linha.expira < Date.now()) return undefined;
  return JSON.parse(linha.valor);
}

export function gravarCache(db, chave, valor, segundos) {
  db.prepare('INSERT OR REPLACE INTO cache (chave, valor, expira) VALUES (?, ?, ?)').run(chave, JSON.stringify(valor), Date.now() + segundos * 1000);
}
