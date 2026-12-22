// Read-only access to the scraped compendium JSON with a small in-memory cache.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, ROOT } from './db.mjs';

// In the installed app user data lives outside the program directory, so
// DATA_DIR has no compendium copy. web/dist carries the same full records the
// browser reads; use that self-contained copy for server validation/search.
const BUNDLED_COMPENDIUM_DIR = path.join(ROOT, 'web', 'dist', 'offline', 'compendium');
const COMPENDIUM_DIR = fs.existsSync(path.join(BUNDLED_COMPENDIUM_DIR, 'meta.json'))
  ? BUNDLED_COMPENDIUM_DIR
  : path.join(DATA_DIR, 'compendium');

export const CATEGORIES = [
  { key: 'spells', label: 'Заклинания', icon: '✨' },
  { key: 'monsters', label: 'Бестиарий', icon: '🐉' },
  { key: 'items', label: 'Магические предметы', icon: '🔮' },
  { key: 'equipment', label: 'Снаряжение', icon: '🛡️' },
  { key: 'feats', label: 'Черты', icon: '🎯' },
  { key: 'backgrounds', label: 'Предыстории', icon: '📜' },
  { key: 'species', label: 'Виды', icon: '🧬' },
  { key: 'classes', label: 'Классы', icon: '⚔️' },
  { key: 'glossary', label: 'Глоссарий', icon: '📖' },
];

const CATEGORY_KEYS = new Set(CATEGORIES.map((category) => category.key));

/** @type {Map<string, { mtime: number, records: any[] }>} */
const cache = new Map();
let searchCache = { mtime: 0, entries: [] };

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function isCategory(key) {
  return CATEGORY_KEYS.has(key);
}

export function loadCategory(key) {
  if (!isCategory(key)) return [];
  const file = path.join(COMPENDIUM_DIR, `${key}.json`);
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return [];
  }
  const hit = cache.get(key);
  if (hit && hit.mtime === stat.mtimeMs) return hit.records;

  const records = readJson(file);
  const list = Array.isArray(records) ? records.filter(Boolean) : [];
  cache.set(key, { mtime: stat.mtimeMs, records: list });
  return list;
}

export function loadSearchIndex() {
  const file = path.join(COMPENDIUM_DIR, 'search-index.json');
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return [];
  }
  if (searchCache.mtime === stat.mtimeMs) return searchCache.entries;
  const entries = readJson(file);
  const list = Array.isArray(entries) ? entries : [];
  searchCache = { mtime: stat.mtimeMs, entries: list };
  return list;
}

export function loadFacets(key) {
  if (!isCategory(key)) return {};
  return readJson(path.join(COMPENDIUM_DIR, `${key}.facets.json`)) || {};
}

export function loadMeta() {
  return readJson(path.join(COMPENDIUM_DIR, 'meta.json')) || { total: 0, categories: [] };
}

/** Light projection used by list endpoints and search results. */
export { summarize } from './lib/summary.mjs';

const normalize = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Splits a query into tokens and checks that every token is present in the
 * record's searchable text. Handles Russian inflection crudely by matching
 * word prefixes ("дракон" finds "драконы").
 */
export function matchesQuery(record, tokens) {
  if (!tokens.length) return true;
  const haystack = normalize(
    [record.title, record.titleEn, record.tagline, ...(record.params || []).map((p) => p.text)].join(' '),
  );
  return tokens.every((token) => haystack.includes(token));
}

/** Cheap relevance score so the best title matches surface first. */
export function scoreRecord(record, tokens, rawQuery) {
  const title = normalize(record.title);
  const english = normalize(record.titleEn);
  const query = normalize(rawQuery);
  let score = 0;

  if (title === query) score += 100;
  else if (title.startsWith(query)) score += 60;
  else if (title.includes(query)) score += 35;

  if (english && english === query) score += 90;
  else if (english && english.startsWith(query)) score += 45;
  else if (english && english.includes(query)) score += 20;

  for (const token of tokens) {
    if (title.startsWith(token)) score += 12;
    else if (title.includes(token)) score += 6;
    if (english.includes(token)) score += 3;
  }
  return score;
}
