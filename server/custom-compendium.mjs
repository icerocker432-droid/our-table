// DM-authored compendium articles.
//
// The scraped bundle stays read-only, so homebrew lives in its own SQLite table
// and is merged into the bundled index on the client. Only a user who runs at
// least one table (a DM) may write here; every signed-in user can read.
import { db, now, plain, plainAll } from './db.mjs';
import { isCategory } from './compendium.mjs';
import { cleanText, newId } from './lib/util.mjs';

export const CUSTOM_SOURCE = { code: 'HOME', name: 'Домашняя статья' };

const MAX_TITLE = 120;
const MAX_TITLE_EN = 120;
const MAX_TAGLINE = 240;
const MAX_PARAMS = 20;
const MAX_PARAM_LABEL = 60;
const MAX_PARAM_TEXT = 1000;
const MAX_DESCRIPTION = 20_000;

function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Plain text from the editor becomes safe paragraphs; no raw HTML is stored. */
export function textToHtml(text) {
  return String(text ?? '')
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

function parseParams(raw) {
  if (!Array.isArray(raw)) return [];
  const params = [];
  for (const entry of raw.slice(0, MAX_PARAMS)) {
    if (!entry || typeof entry !== 'object') continue;
    const label = typeof entry.label === 'string' ? entry.label.trim().slice(0, MAX_PARAM_LABEL) : '';
    const text = typeof entry.text === 'string' ? entry.text.trim().slice(0, MAX_PARAM_TEXT) : '';
    if (!text) continue;
    params.push({ label, text });
  }
  return params;
}

/** Validates an editor payload; returns `{ error }` or `{ values }`. */
export function validateInput(input) {
  const category = String(input?.category ?? '');
  if (!isCategory(category)) return { error: 'Неизвестный раздел' };

  const title = cleanText(input?.title, { min: 1, max: MAX_TITLE });
  if (!title) return { error: `Название: 1–${MAX_TITLE} символов` };

  const rawTitleEn = input?.titleEn == null ? '' : input.titleEn;
  const titleEn = cleanText(rawTitleEn, { max: MAX_TITLE_EN }) ?? '';
  if (typeof rawTitleEn === 'string' && rawTitleEn.trim().length > MAX_TITLE_EN) {
    return { error: `Английское название: до ${MAX_TITLE_EN} символов` };
  }

  const rawTagline = input?.tagline == null ? '' : input.tagline;
  const tagline = cleanText(rawTagline, { max: MAX_TAGLINE }) ?? '';
  if (typeof rawTagline === 'string' && rawTagline.trim().length > MAX_TAGLINE) {
    return { error: `Краткое описание: до ${MAX_TAGLINE} символов` };
  }

  const description = typeof input?.description === 'string' ? input.description : '';
  if (description.length > MAX_DESCRIPTION) {
    return { error: `Текст статьи: до ${MAX_DESCRIPTION} символов` };
  }

  return {
    values: {
      category,
      title,
      titleEn,
      tagline,
      params: parseParams(input?.params),
      descriptionHtml: textToHtml(description),
    },
  };
}

export function canAuthor(userId) {
  if (!userId) return false;
  const row = db
    .prepare(`SELECT 1 AS ok FROM members WHERE user_id = ? AND role = 'dm' LIMIT 1`)
    .get(userId);
  return Boolean(row);
}

/** DB row → the compendium record shape the client already renders. */
export function serialize(row) {
  const params = (() => {
    try {
      const parsed = JSON.parse(row.params);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  })();

  return {
    id: row.id,
    slug: row.slug,
    category: row.category,
    title: row.title,
    titleEn: row.title_en || '',
    tagline: row.tagline || '',
    url: `/compendium/${row.category}/${row.slug}`,
    sources: [CUSTOM_SOURCE],
    image: '',
    params,
    descriptionHtml: row.description_html || '',
    custom: true,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listCustomRecords() {
  return plainAll(db.prepare('SELECT * FROM custom_compendium ORDER BY updated_at DESC').all()).map(
    serialize,
  );
}

export function getCustomRecord(id) {
  const row = plain(db.prepare('SELECT * FROM custom_compendium WHERE id = ?').get(id));
  return row ? serialize(row) : null;
}

export function createCustomRecord(userId, values) {
  const id = newId();
  const stamp = now();
  db.prepare(
    `INSERT INTO custom_compendium
       (id, category, slug, title, title_en, tagline, params, description_html,
        created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    values.category,
    `custom-${id}`,
    values.title,
    values.titleEn,
    values.tagline,
    JSON.stringify(values.params),
    values.descriptionHtml,
    userId,
    stamp,
    stamp,
  );
  return getCustomRecord(id);
}

export function updateCustomRecord(id, values) {
  const existing = db.prepare('SELECT id FROM custom_compendium WHERE id = ?').get(id);
  if (!existing) return null;
  db.prepare(
    `UPDATE custom_compendium
        SET category = ?, title = ?, title_en = ?, tagline = ?, params = ?,
            description_html = ?, updated_at = ?
      WHERE id = ?`,
  ).run(
    values.category,
    values.title,
    values.titleEn,
    values.tagline,
    JSON.stringify(values.params),
    values.descriptionHtml,
    now(),
    id,
  );
  return getCustomRecord(id);
}

export function deleteCustomRecord(id) {
  const result = db.prepare('DELETE FROM custom_compendium WHERE id = ?').run(id);
  return Number(result.changes) > 0;
}
