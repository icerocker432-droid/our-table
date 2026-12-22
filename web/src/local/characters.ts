/**
 * Offline character sheets.
 *
 * Mirrors the server's character contract closely enough that every page works
 * unchanged: `canEdit` is always true (there are no other users), `sessionId`
 * is always null (rooms only exist on the server), and the sheet travels with
 * the list because there is nobody to hide it from.
 */
import { newLocalId } from '../id';
import { LOCAL_USER } from '../mode';
import { emptySheet } from '../types';
import type { Character, CharacterSheet } from '../types';
import { cloneJson, readLocal, writeLocal } from './storage';
import { translate } from '../i18n-core';

const STORAGE_KEY = 'dnd.local.characters';
const NAME_LIMIT = 60;

interface LocalCharacterRow {
  id: string;
  name: string;
  sheet: CharacterSheet;
  createdAt: string;
  updatedAt: string;
}

type Rows = LocalCharacterRow[];

const readRows = (): Rows => {
  const rows = readLocal<Rows>(STORAGE_KEY, []);
  return Array.isArray(rows) ? rows.filter((row) => row && typeof row.id === 'string') : [];
};

const writeRows = (rows: Rows): void => writeLocal(STORAGE_KEY, rows);

function cleanName(raw: unknown, fallback: string): string {
  const name = String(raw ?? fallback)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_LIMIT);
  if (!name) throw new Error(translate('Укажите имя персонажа'));
  return name;
}

function summarize(sheet: CharacterSheet | null): Character['summary'] {
  return {
    className: sheet?.className || '',
    level: sheet?.level || 1,
    species: sheet?.species || '',
    ac: sheet?.ac ?? null,
    hp: sheet?.hp ?? null,
    maxHp: sheet?.maxHp ?? null,
  };
}

function toCharacter(row: LocalCharacterRow): Character {
  return {
    id: row.id,
    name: row.name,
    ownerId: LOCAL_USER.id,
    sessionId: null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    canEdit: true,
    sheet: row.sheet,
    summary: summarize(row.sheet),
  };
}

function findRow(id: string): LocalCharacterRow {
  const row = readRows().find((entry) => entry.id === id);
  if (!row) throw new Error(translate('Персонаж не найден'));
  return row;
}

export function listCharacters(): Character[] {
  return readRows()
    .slice()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map(toCharacter);
}

export function getCharacter(id: string): Character & { sheet: CharacterSheet } {
  return toCharacter(findRow(id)) as Character & { sheet: CharacterSheet };
}

export function createCharacter(payload: {
  name: string;
  sessionId?: string | null;
  sheet?: Partial<CharacterSheet>;
}): Character {
  const name = cleanName(payload.name, '');
  const now = new Date().toISOString();
  const sheet = { ...emptySheet(), ...(payload.sheet ?? {}) } as CharacterSheet;
  const row: LocalCharacterRow = {
    id: newLocalId('char'),
    name,
    sheet,
    createdAt: now,
    updatedAt: now,
  };
  writeRows([...readRows(), row]);
  return toCharacter(row);
}

export function saveCharacter(
  id: string,
  payload: { name: string; sheet: CharacterSheet; sessionId?: string | null },
): Character {
  const rows = readRows();
  const index = rows.findIndex((entry) => entry.id === id);
  if (index < 0) throw new Error(translate('Персонаж не найден'));
  if (!payload.sheet || typeof payload.sheet !== 'object') {
    throw new Error(translate('Некорректный лист персонажа'));
  }

  const updated: LocalCharacterRow = {
    ...rows[index],
    name: cleanName(payload.name, rows[index].name),
    sheet: cloneJson(payload.sheet),
    updatedAt: new Date().toISOString(),
  };
  const next = rows.slice();
  next[index] = updated;
  writeRows(next);
  return toCharacter(updated);
}

export function deleteCharacter(id: string): void {
  const rows = readRows();
  const next = rows.filter((entry) => entry.id !== id);
  if (next.length === rows.length) throw new Error(translate('Персонаж не найден'));
  writeRows(next);
}

export function duplicateCharacter(id: string): Character {
  const source = findRow(id);
  const now = new Date().toISOString();
  const copy: LocalCharacterRow = {
    id: newLocalId('char'),
    name: `${source.name} (копия)`.slice(0, NAME_LIMIT + 9),
    sheet: cloneJson(source.sheet),
    createdAt: now,
    updatedAt: now,
  };
  writeRows([...readRows(), copy]);
  return toCharacter(copy);
}

/**
 * Copies a local sheet into the shape the server expects when publishing it to
 * a room. The local original stays untouched.
 */
export function toPublishPayload(id: string): { name: string; sheet: CharacterSheet } {
  const row = findRow(id);
  return { name: row.name, sheet: cloneJson(row.sheet) };
}

/**
 * Publishing is a one-time import: the room receives its own server copy and
 * every later edit happens there. These markers only keep an already imported
 * sheet out of the publish list, per room.
 */
const publishedKey = (sessionId: string): string => `dnd.local.published.${sessionId}`;

export function publishedCharacterIds(sessionId: string): string[] {
  const rows = readLocal<string[]>(publishedKey(sessionId), []);
  return Array.isArray(rows) ? rows.filter((row) => typeof row === 'string') : [];
}

export function markCharacterPublished(sessionId: string, characterId: string): void {
  const ids = publishedCharacterIds(sessionId);
  if (ids.includes(characterId)) return;
  writeLocal(publishedKey(sessionId), [...ids, characterId]);
}

/** Escape hatch when the server copy was deleted and the sheet is needed again. */
export function clearPublishedCharacters(sessionId: string): void {
  writeLocal(publishedKey(sessionId), []);
}
