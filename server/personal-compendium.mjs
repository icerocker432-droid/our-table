// Per-user compendium workspace. Pure players author here; only an approved
// merge proposal is copied into the shared custom_compendium/overrides tables.
// Images are deliberately outside this layer and outside merge proposals.
import { db, now, plain } from './db.mjs';
import { newId } from './lib/util.mjs';
import { validateInput } from './custom-compendium.mjs';
import { validateOverride } from './compendium-overrides.mjs';
import { createHash } from 'node:crypto';

const EMPTY = { records: [], overrides: [] };

export function readPersonalCompendium(userId) {
  const row = plain(db.prepare('SELECT records, overrides FROM personal_compendium WHERE user_id = ?').get(userId));
  if (!row) return { records: [], overrides: [] };
  try {
    const records = JSON.parse(row.records);
    const overrides = JSON.parse(row.overrides);
    return {
      records: Array.isArray(records) ? records.filter(Boolean) : [],
      overrides: Array.isArray(overrides) ? overrides.filter(Boolean) : [],
    };
  } catch {
    return { records: [], overrides: [] };
  }
}

export function writePersonalCompendium(userId, data) {
  const stamp = now();
  db.prepare(
    `INSERT INTO personal_compendium (user_id, records, overrides, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET records = excluded.records, overrides = excluded.overrides, updated_at = excluded.updated_at`,
  ).run(userId, JSON.stringify(data.records ?? []), JSON.stringify(data.overrides ?? []), stamp);
}

function serializePersonalRecord(row) {
  return {
    id: row.id,
    slug: row.slug,
    category: row.category,
    title: row.title,
    titleEn: row.title_en ?? '',
    tagline: row.tagline ?? '',
    url: `/compendium/${row.category}/${row.slug}`,
    sources: [{ code: 'PERSONAL', name: 'Личная статья' }],
    image: '',
    params: Array.isArray(row.params) ? row.params : [],
    descriptionHtml: row.descriptionHtml ?? '',
    custom: true,
    personal: true,
    editable: true,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function listPersonalRecords(userId) {
  return readPersonalCompendium(userId).records.map(serializePersonalRecord);
}

export function getPersonalRecord(userId, id) {
  return listPersonalRecords(userId).find((record) => record.id === id) ?? null;
}

export function createPersonalRecord(userId, input) {
  const checked = validateInput(input);
  if (checked.error) return checked;
  const stamp = now();
  const id = newId();
  const data = readPersonalCompendium(userId);
  data.records.push({
    id,
    slug: `personal-${id}`,
    category: checked.values.category,
    title: checked.values.title,
    title_en: checked.values.titleEn,
    tagline: checked.values.tagline,
    params: checked.values.params,
    descriptionHtml: checked.values.descriptionHtml,
    createdAt: stamp,
    updatedAt: stamp,
  });
  writePersonalCompendium(userId, data);
  return { record: getPersonalRecord(userId, id) };
}

export function updatePersonalRecord(userId, id, input) {
  const checked = validateInput(input);
  if (checked.error) return checked;
  const data = readPersonalCompendium(userId);
  const index = data.records.findIndex((record) => record.id === id);
  if (index < 0) return { record: null };
  data.records[index] = {
    ...data.records[index],
    ...checked.values,
    title_en: checked.values.titleEn,
    updatedAt: now(),
  };
  writePersonalCompendium(userId, data);
  return { record: getPersonalRecord(userId, id) };
}

export function deletePersonalRecord(userId, id) {
  const data = readPersonalCompendium(userId);
  const index = data.records.findIndex((record) => record.id === id);
  if (index < 0) return false;
  data.records.splice(index, 1);
  writePersonalCompendium(userId, data);
  return true;
}

export function listPersonalOverrides(userId) {
  return readPersonalCompendium(userId).overrides.map((edit) => ({
    ...edit,
    image: '',
    personal: true,
  }));
}

export function getPersonalOverride(userId, category, recordId) {
  return (
    readPersonalCompendium(userId).overrides.find(
      (edit) => edit.category === category && edit.recordId === recordId,
    ) ?? null
  );
}

/**
 * Personal edits use the same validators as server edits, but never accept an
 * image. The stored row is sparse: descriptionHtml is empty until text was
 * edited, and damage fields only count when damageEdited is true.
 */
export function validatePersonalOverride(input, existing = null) {
  if ('image' in input) return { error: 'Изображения не отправляются на согласование' };
  const checked = validateOverride(input, existing || {
    descriptionHtml: '',
    image: '',
    damageText: '',
    damageDice: '',
    damageEdited: false,
  });
  if (checked.error) return checked;
  return {
    values: {
      ...checked.values,
      image: '',
      personal: true,
    },
  };
}

export function savePersonalOverride(userId, category, recordId, values) {
  const data = readPersonalCompendium(userId);
  const stamp = now();
  const next = {
    category,
    recordId,
    descriptionHtml: values.descriptionHtml || '',
    image: '',
    damageText: values.damageEdited ? values.damageText || '' : '',
    damageDice: values.damageEdited ? values.damageDice || '' : '',
    damageEdited: Boolean(values.damageEdited),
    personal: true,
    updatedAt: stamp,
  };
  const index = data.overrides.findIndex(
    (edit) => edit.category === category && edit.recordId === recordId,
  );
  if (index >= 0) data.overrides[index] = next;
  else data.overrides.push(next);
  writePersonalCompendium(userId, data);
  return next;
}

export function deletePersonalOverride(userId, category, recordId) {
  const data = readPersonalCompendium(userId);
  const before = data.overrides.length;
  data.overrides = data.overrides.filter(
    (edit) => !(edit.category === category && edit.recordId === recordId),
  );
  if (data.overrides.length === before) return false;
  writePersonalCompendium(userId, data);
  return true;
}

export function removePersonalRecordIfUnchanged(userId, id, sourceHash) {
  const data = readPersonalCompendium(userId);
  const raw = data.records.find((record) => record.id === id);
  if (!raw) return;
  if (personalRecordHash(raw) !== sourceHash) return;
  data.records = data.records.filter((record) => record.id !== id);
  writePersonalCompendium(userId, data);
}

export function removePersonalOverrideIfUnchanged(userId, category, recordId, sourceHash) {
  const current = getPersonalOverride(userId, category, recordId);
  if (!current) return;
  if (personalOverrideHash(current) !== sourceHash) return;
  deletePersonalOverride(userId, category, recordId);
}

/** Deterministic content fingerprints: never include images or server timestamps. */
export function personalRecordHash(record) {
  const fields = [
    record.category || '',
    record.title || '',
    record.title_en ?? record.titleEn ?? '',
    record.tagline || '',
    Array.isArray(record.params)
      ? record.params.map((param) => [param.label || '', param.text || ''])
      : [],
    record.descriptionHtml || '',
  ];
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex');
}

export function personalOverrideHash(edit) {
  const damage = Boolean(edit.damageEdited);
  return createHash('sha256')
    .update(JSON.stringify([edit.descriptionHtml || '', damage, damage ? edit.damageText || '' : '', damage ? edit.damageDice || '' : '']))
    .digest('hex');
}
