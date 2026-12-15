// Database: one SQLite file in DATA_DIR. Files live in DATA_DIR/files.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILES = path.join(DATA_DIR, 'files');
const TMP = path.join(DATA_DIR, 'tmp');
for (const d of [DATA_DIR, FILES, TMP]) fs.mkdirSync(d, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'kontraband.db'));
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA busy_timeout = 5000;');
db.exec(`
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
-- Everything in the library: made here or imported.
CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('image','beat','song','stem','audio','video')),
  title TEXT NOT NULL,
  prompt TEXT NOT NULL DEFAULT '',
  lyrics TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL,          -- kontraband, midjourney, suno, higgsfield, other
  folder TEXT NOT NULL DEFAULT '',
  file TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  hash TEXT NOT NULL,
  parent_id TEXT,
  meta TEXT NOT NULL DEFAULT '{}',
  fav INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS items_type ON items (type, created);
CREATE INDEX IF NOT EXISTS items_hash ON items (hash);
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','working','done','failed')),
  input TEXT NOT NULL,
  est_cents REAL NOT NULL DEFAULT 0,
  result TEXT NOT NULL DEFAULT '[]',
  error TEXT,
  created INTEGER NOT NULL,
  finished INTEGER
);
CREATE INDEX IF NOT EXISTS jobs_status ON jobs (status, created);
-- Cloned singing voices (Mureka vocal ids).
CREATE TABLE IF NOT EXISTS voices (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  vocal_id TEXT NOT NULL,
  sample_item TEXT,
  created INTEGER NOT NULL
);
`);

const now = () => Date.now();
const newId = () => crypto.randomBytes(9).toString('base64url');
const get = (sql, ...a) => db.prepare(sql).get(...a);
const all = (sql, ...a) => db.prepare(sql).all(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);
const kvGet = k => { const r = get('SELECT v FROM kv WHERE k = ?', k); return r ? r.v : null; };
const kvSet = (k, v) => run('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, String(v));

module.exports = { db, DATA_DIR, FILES, TMP, now, newId, get, all, run, kvGet, kvSet };
