// SQLite storage for accounts, sessions, characters and chat.
// Uses Node's built-in `node:sqlite` (no native modules to compile).
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');
// DND_DATA_DIR позволяет держать базу вне каталога программы: тогда обновление
// или переустановка приложения не задевает аккаунты и столы.
export const DATA_DIR = process.env.DND_DATA_DIR
  ? path.resolve(process.env.DND_DATA_DIR)
  : path.join(ROOT, 'data');
const DB_PATH = process.env.DND_DB || path.join(DATA_DIR, 'app.db');

fs.mkdirSync(DATA_DIR, { recursive: true });

// Первый запуск после переезда: подхватываем базу, оставшуюся рядом с программой.
const LEGACY_DIR = path.join(ROOT, 'data');
const legacyDb = path.join(LEGACY_DIR, 'app.db');
if (!fs.existsSync(DB_PATH) && DATA_DIR !== LEGACY_DIR && fs.existsSync(legacyDb)) {
  for (const suffix of ['', '-wal', '-shm']) {
    const from = legacyDb + suffix;
    if (fs.existsSync(from)) fs.copyFileSync(from, DB_PATH + suffix);
  }
}

export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');
db.exec('PRAGMA busy_timeout = 5000');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id           TEXT PRIMARY KEY,
  username     TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  pass_hash    TEXT NOT NULL,
  pass_salt    TEXT NOT NULL,
  created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tokens (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id          TEXT PRIMARY KEY,
  code        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  dm_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS members (
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       TEXT NOT NULL CHECK (role IN ('dm', 'player')),
  joined_at  TEXT NOT NULL,
  PRIMARY KEY (session_id, user_id)
);

CREATE TABLE IF NOT EXISTS characters (
  id         TEXT PRIMARY KEY,
  session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
  owner_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  sheet      TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id         TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  user_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
  kind       TEXT NOT NULL DEFAULT 'chat',
  text       TEXT NOT NULL,
  meta       TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS session_state (
  session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  state      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS custom_compendium (
  id               TEXT PRIMARY KEY,
  category         TEXT NOT NULL,
  slug             TEXT NOT NULL UNIQUE,
  title            TEXT NOT NULL,
  title_en         TEXT NOT NULL DEFAULT '',
  tagline          TEXT NOT NULL DEFAULT '',
  params           TEXT NOT NULL DEFAULT '[]',
  description_html TEXT NOT NULL DEFAULT '',
  created_by       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_custom_compendium_category ON custom_compendium(category);
-- DM edits of the bundled compendium. Only the fields that differ are stored;
-- an empty row is removed by the UI so the original article returns.
CREATE TABLE IF NOT EXISTS compendium_overrides (
  category         TEXT NOT NULL,
  record_id        TEXT NOT NULL,
  description_html TEXT NOT NULL DEFAULT '',
  image_url        TEXT NOT NULL DEFAULT '',
  damage_text      TEXT NOT NULL DEFAULT '',
  damage_dice      TEXT NOT NULL DEFAULT '',
  damage_edited    INTEGER NOT NULL DEFAULT 0,
  updated_by       TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at       TEXT NOT NULL,
  PRIMARY KEY (category, record_id)
);

-- Per-user compendium workspace. Players prepare new articles and edits here;
-- nothing in this table becomes visible to other users until a DM approves a
-- merge proposal. Images are intentionally not stored in the personal layer.
CREATE TABLE IF NOT EXISTS personal_compendium (
  user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  records     TEXT NOT NULL DEFAULT '[]',
  overrides   TEXT NOT NULL DEFAULT '[]',
  updated_at  TEXT NOT NULL
);

-- Reviewable snapshots of a player's personal changes. A proposal belongs to
-- one session, and each change inside it is approved or rejected separately.
CREATE TABLE IF NOT EXISTS compendium_merge_proposals (
  id          TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  author_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author_name TEXT NOT NULL DEFAULT '',
  changes     TEXT NOT NULL DEFAULT '[]',
  status      TEXT NOT NULL DEFAULT 'pending',
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_compendium_merge_session ON compendium_merge_proposals(session_id, status);
CREATE INDEX IF NOT EXISTS idx_compendium_merge_author ON compendium_merge_proposals(session_id, author_id);
-- Private user documents (PDF and UTF-8 text). Stored as SQLite BLOBs with an
-- owner on every row; no filesystem paths and no shared read endpoint.
CREATE TABLE IF NOT EXISTS user_files (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  mime       TEXT NOT NULL,
  size       INTEGER NOT NULL,
  data       BLOB NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_files_owner ON user_files(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_characters_session ON characters(session_id);
CREATE INDEX IF NOT EXISTS idx_characters_owner ON characters(owner_id);
  CREATE INDEX IF NOT EXISTS idx_members_user ON members(user_id);
`);

// Additive migration for a database that already had the override table
// before explicit damage edits got their own flag.
if (!db.prepare('PRAGMA table_info(compendium_overrides)').all().some((column) => column.name === 'damage_edited')) {
  db.exec('ALTER TABLE compendium_overrides ADD COLUMN damage_edited INTEGER NOT NULL DEFAULT 0');
}

/**
 * Older databases created `characters.session_id` with ON DELETE CASCADE, so
 * deleting a table silently deleted every character in it. SQLite cannot alter
 * a foreign key in place; rebuild the table once and keep the rows.
 */
function migrateCharacterSessionForeignKey() {
  const foreignKey = db
    .prepare('PRAGMA foreign_key_list(characters)')
    .all()
    .find((row) => row.from === 'session_id');
  if (!foreignKey || foreignKey.on_delete !== 'CASCADE') return;

  db.exec('PRAGMA foreign_keys = OFF');
  try {
    db.exec('BEGIN');
    db.exec(`
      DROP TABLE IF EXISTS characters_new;
      CREATE TABLE characters_new (
        id         TEXT PRIMARY KEY,
        session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
        owner_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name       TEXT NOT NULL,
        sheet      TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO characters_new (id, session_id, owner_id, name, sheet, created_at, updated_at)
        SELECT id, session_id, owner_id, name, sheet, created_at, updated_at FROM characters;
      DROP TABLE characters;
      ALTER TABLE characters_new RENAME TO characters;
    `);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_characters_session ON characters(session_id);
    CREATE INDEX IF NOT EXISTS idx_characters_owner ON characters(owner_id);
  `);
}

migrateCharacterSessionForeignKey();

/** Runs a function inside a transaction, rolling back on any throw. */
export function transaction(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export const now = () => new Date().toISOString();

/** `DatabaseSync` returns null-prototype rows; hand plain objects to callers. */
export const plain = (row) => (row ? { ...row } : row);
export const plainAll = (rows) => rows.map((row) => ({ ...row }));

export function getSessionState(sessionId) {
  const row = db.prepare('SELECT state FROM session_state WHERE session_id = ?').get(sessionId);
  if (!row) return defaultSessionState();
  try {
    return migrateSessionState({ ...defaultSessionState(), ...JSON.parse(row.state) });
  } catch {
    return defaultSessionState();
  }
}

/**
 * Older tables kept a single `shop` object. It becomes the first entry of the
 * `shops` list so nothing is lost when the master opens the table again.
 */
export function migrateSessionState(state) {
  if (Array.isArray(state.shops) && state.shops.length) return state;
  const legacy = state.shop;
  if (legacy && (legacy.title || (legacy.items ?? []).length)) {
    return {
      ...state,
      shops: [
        {
          id: 'shop-legacy',
          title: legacy.title ?? '',
          open: Boolean(legacy.open),
          items: Array.isArray(legacy.items) ? legacy.items : [],
        },
      ],
      shop: null,
    };
  }
  return { ...state, shops: Array.isArray(state.shops) ? state.shops : [], shop: null };
}

export function saveSessionState(sessionId, state) {
  db.prepare(
    `INSERT INTO session_state (session_id, state, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(session_id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at`,
  ).run(sessionId, JSON.stringify(state), now());
}

export function defaultSessionState() {
  return {
    groups: [],
    npcs: [],
    combat: { active: false, round: 1, turnIndex: 0, combatants: [] },
    adventure: null,
    shops: [],
    music: null,
    notes: '',
    updatedAt: null,
  };
}
