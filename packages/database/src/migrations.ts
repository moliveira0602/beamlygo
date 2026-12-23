/** Migrações numeradas. NUNCA editar uma migração já publicada: criar uma nova. */
export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial',
    sql: `
CREATE TABLE service (
  id TEXT PRIMARY KEY, name TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
);
CREATE TABLE slide (
  id TEXT PRIMARY KEY,
  service_id TEXT NOT NULL REFERENCES service(id),
  position INTEGER NOT NULL,
  rev INTEGER NOT NULL DEFAULT 1,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
);
CREATE INDEX idx_slide_service ON slide(service_id, deleted_at, position);
-- Revisões são imutáveis: o que está no ar referencia (slide_id, rev).
CREATE TABLE slide_revision (
  slide_id TEXT NOT NULL REFERENCES slide(id),
  rev INTEGER NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (slide_id, rev)
);
CREATE TABLE library_item (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('song','verse','topic','notice')),
  title TEXT NOT NULL,
  contents TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
);
CREATE TABLE media_asset (
  hash TEXT PRIMARY KEY, mime TEXT NOT NULL, size INTEGER NOT NULL,
  original_name TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE device (
  id TEXT PRIMARY KEY, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('operator','remote','stage','display','viewer')),
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL, last_seen_at TEXT, revoked_at TEXT
);
CREATE TABLE pairing (
  code_hash TEXT PRIMARY KEY,
  role TEXT NOT NULL, name TEXT NOT NULL,
  expires_at TEXT NOT NULL, used_at TEXT
);
CREATE TABLE live_state (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE live_event (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, type TEXT NOT NULL, payload TEXT NOT NULL
);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE import_map (
  source TEXT NOT NULL, legacy_id TEXT NOT NULL, new_id TEXT NOT NULL,
  PRIMARY KEY (source, legacy_id)
);
`,
  },
  {
    version: 2,
    name: 'device-expiry',
    // Dispositivos de rede (Remote) expiram; o do Studio (local) não.
    sql: `
ALTER TABLE device ADD COLUMN expires_at TEXT;
ALTER TABLE pairing ADD COLUMN device_ttl_hours INTEGER;
`,
  },
  {
    version: 3,
    name: 'moments',
    // Beamly Flow: momentos do culto. O estado "em curso" não é guardado (deriva do que está no ar).
    sql: `
CREATE TABLE moment (
  id TEXT PRIMARY KEY,
  service_id TEXT NOT NULL REFERENCES service(id),
  position INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('welcome','prayer','worship','announcements','offering','sermon','custom','closing')),
  title TEXT NOT NULL,
  responsible TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  planned_seconds INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','prepared','done','skipped')),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
);
CREATE INDEX idx_moment_service ON moment(service_id, deleted_at, position);
ALTER TABLE slide ADD COLUMN moment_id TEXT REFERENCES moment(id);
`,
  },
  {
    version: 4,
    name: 'stage-note',
    // Nota autorizada para o palco, separada da nota privada do operador.
    sql: `ALTER TABLE slide ADD COLUMN stage_note TEXT NOT NULL DEFAULT '';`,
  },
  {
    version: 5,
    name: 'bible',
    // Traduções instaladas pelo utilizador (nunca distribuídas com o Beamly). A licença declarada fica registada.
    sql: `
CREATE TABLE bible_translation (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  abbreviation TEXT NOT NULL,
  language TEXT NOT NULL,
  license TEXT NOT NULL CHECK (license IN ('public-domain','open','user-licensed')),
  license_note TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  verse_count INTEGER NOT NULL,
  installed_at TEXT NOT NULL
);
CREATE TABLE bible_verse (
  translation_id TEXT NOT NULL REFERENCES bible_translation(id) ON DELETE CASCADE,
  book INTEGER NOT NULL,
  chapter INTEGER NOT NULL,
  verse INTEGER NOT NULL,
  text TEXT NOT NULL,
  PRIMARY KEY (translation_id, book, chapter, verse)
) WITHOUT ROWID;
CREATE VIRTUAL TABLE bible_fts USING fts5(
  text, translation_id UNINDEXED, book UNINDEXED, chapter UNINDEXED, verse UNINDEXED,
  tokenize = 'unicode61 remove_diacritics 2'
);
`,
  },
  {
    version: 6,
    name: 'songs',
    // Biblioteca musical: letra em secções (estrofe, refrão…), arranjos como listas ordenadas de secções,
    // favoritos e histórico de uso (que culto, quando). Substitui os "louvores" soltos da library_item.
    sql: `
CREATE TABLE song (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  authors TEXT NOT NULL DEFAULT '',
  copyright TEXT NOT NULL DEFAULT '',
  ccli TEXT NOT NULL DEFAULT '',
  song_key TEXT NOT NULL DEFAULT '',
  themes TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  sections TEXT NOT NULL,
  arrangements TEXT NOT NULL DEFAULT '[]',
  favorite INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
);
CREATE INDEX idx_song_title ON song(deleted_at, title COLLATE NOCASE);
CREATE TABLE song_use (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  song_id TEXT NOT NULL REFERENCES song(id),
  service_id TEXT,
  used_at TEXT NOT NULL
);
CREATE INDEX idx_song_use_song ON song_use(song_id, used_at DESC);
`,
  },
  {
    version: 7,
    name: 'media-credit',
    // Crédito do autor de uma imagem (p.ex. fotos da Pexels): nome e ligação para a página da foto.
    sql: `
ALTER TABLE media_asset ADD COLUMN credit TEXT NOT NULL DEFAULT '';
ALTER TABLE media_asset ADD COLUMN credit_url TEXT NOT NULL DEFAULT '';
`,
  },
];

export const LATEST_VERSION = MIGRATIONS[MIGRATIONS.length - 1]!.version;
