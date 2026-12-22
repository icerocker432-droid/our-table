// DM edits layered over the read-only, rewritten compendium bundle.
// The static article stays intact; resetting a row simply reveals it again.
import { db, now, plain, plainAll } from './db.mjs';
import { textToHtml } from './custom-compendium.mjs';

export const MAX_IMAGE_URL = 1_350_000;
const IMAGE_DATA = /^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=\s]+$/i;

export function serializeOverride(row) {
  if (!row) return null;
  return {
    category: row.category,
    recordId: row.record_id,
    descriptionHtml: row.description_html || '',
    image: row.image_url || '',
    damageText: row.damage_text || '',
    damageDice: row.damage_dice || '',
    damageEdited: Boolean(row.damage_edited),
    updatedAt: row.updated_at,
  };
}

export function listOverrides() {
  return plainAll(db.prepare('SELECT * FROM compendium_overrides ORDER BY updated_at DESC').all()).map(
    serializeOverride,
  );
}

export function getOverride(category, recordId) {
  return serializeOverride(
    plain(
      db
        .prepare('SELECT * FROM compendium_overrides WHERE category = ? AND record_id = ?')
        .get(category, recordId),
    ),
  );
}

/** Validate a partial edit; fields omitted by the caller keep their old value. */
export function validateOverride(input, existing = {}) {
  const next = {
    descriptionHtml: existing.descriptionHtml || '',
    image: existing.image || '',
    damageText: existing.damageText || '',
    damageDice: existing.damageDice || '',
  };
  if ('description' in input) {
    if (typeof input.description !== 'string') return { error: 'Текст описания должен быть строкой' };
    if (input.description.length > 20_000) return { error: 'Текст описания: до 20 000 символов' };
    next.descriptionHtml = textToHtml(input.description);
  }
  if ('image' in input) {
    if (typeof input.image !== 'string') return { error: 'Некорректное изображение' };
    const image = input.image.trim();
    if (image.length > MAX_IMAGE_URL) return { error: 'Картинка слишком большая: уменьшите её до 1 МБ' };
    if (image && !IMAGE_DATA.test(image) && !/^(?:https?:\/\/|\/[^/])/i.test(image)) {
      return { error: 'Нужен адрес http(s), путь с / или файл PNG/JPEG/WebP/GIF' };
    }
    if (image.startsWith('data:') && !IMAGE_DATA.test(image)) return { error: 'Неподдерживаемый формат изображения' };
    next.image = image;
  }
  if ('damageText' in input) {
    if (typeof input.damageText !== 'string') return { error: 'Урон должен быть строкой' };
    const damageText = input.damageText.trim().replace(/\s+/g, ' ');
    if (damageText.length > 300) return { error: 'Урон: до 300 символов' };
    next.damageText = damageText;
  }
  if ('damageDice' in input) {
    if (typeof input.damageDice !== 'string') return { error: 'Кубы должны быть строкой' };
    const damageDice = input.damageDice.trim().replace(/[–—−]/g, '-').replace(/\s+/g, ' ');
    if (damageDice.length > 80) return { error: 'Формула кубов: до 80 символов' };
    if (damageDice && !/^[0-9dк+\-*/().,\s]+$/i.test(damageDice)) {
      return { error: 'Формула кубов: используйте числа, к/d, +, − и скобки, например 2к6+3' };
    }
    next.damageDice = damageDice;
  }
  next.damageEdited =
    Boolean(existing.damageEdited) || 'damageText' in input || 'damageDice' in input;
  return { values: next };
}

export function saveOverride(userId, category, recordId, values) {
  const stamp = now();
  db.prepare(
    `INSERT INTO compendium_overrides
       (category, record_id, description_html, image_url, damage_text, damage_dice, damage_edited, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(category, record_id) DO UPDATE SET
       description_html = excluded.description_html, image_url = excluded.image_url,
       damage_text = excluded.damage_text, damage_dice = excluded.damage_dice,
       damage_edited = excluded.damage_edited,
       updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
  ).run(
    category,
    recordId,
    values.descriptionHtml || '',
    values.image || '',
    values.damageText || '',
    values.damageDice || '',
    values.damageEdited ? 1 : 0,
    userId,
    stamp,
  );
  return getOverride(category, recordId);
}

export function deleteOverride(category, recordId) {
  const result = db
    .prepare('DELETE FROM compendium_overrides WHERE category = ? AND record_id = ?')
    .run(category, recordId);
  return Number(result.changes) > 0;
}
