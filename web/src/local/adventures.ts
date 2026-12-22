/**
 * Prepared adventures. Always local, in both modes: a DM writes them on the
 * device and later publishes a copy into a room's `state.adventure`.
 */
import { newLocalId } from '../id';
import type { Adventure, AdventureInput, AdventureScene, NpcEntry, NpcWeapon } from '../types';
import { cloneJson, readLocal, writeLocal } from './storage';
import { translate } from '../i18n-core';

const STORAGE_KEY = 'dnd.local.adventures';
const TITLE_LIMIT = 100;

type Rows = Adventure[];

const readRows = (): Rows => {
  const rows = readLocal<Rows>(STORAGE_KEY, []);
  return Array.isArray(rows) ? rows.filter((row) => row && typeof row.id === 'string') : [];
};

const writeRows = (rows: Rows): void => writeLocal(STORAGE_KEY, rows);

const text = (value: unknown, limit: number): string => String(value ?? '').slice(0, limit);

function cleanScenes(scenes: AdventureScene[] | undefined): AdventureScene[] {
  if (!Array.isArray(scenes)) return [];
  return scenes.slice(0, 60).map((scene) => ({
    id: scene?.id || newLocalId('scene'),
    title: text(scene?.title, 120),
    description: text(scene?.description, 12_000),
    encounter: text(scene?.encounter, 4_000),
  }));
}

function cleanWeapons(weapons: NpcWeapon[] | undefined): NpcWeapon[] {
  if (!Array.isArray(weapons)) return [];
  return weapons.slice(0, 20).map((weapon) => ({
    id: weapon?.id || newLocalId('weapon'),
    name: text(weapon?.name, 120),
    ...(weapon?.damage ? { damage: text(weapon.damage, 80) } : {}),
    ...(weapon?.notes ? { notes: text(weapon.notes, 500) } : {}),
  }));
}

function cleanNpcs(npcs: NpcEntry[] | undefined): NpcEntry[] {
  if (!Array.isArray(npcs)) return [];
  return npcs.slice(0, 80).map((npc) => ({
    id: npc?.id || newLocalId('npc'),
    name: text(npc?.name, 120),
    description: text(npc?.description, 8_000),
    ac: typeof npc?.ac === 'number' ? npc.ac : null,
    hp: typeof npc?.hp === 'number' ? npc.hp : null,
    cr: text(npc?.cr, 80),
    ...(npc?.image ? { image: text(npc.image, 500) } : {}),
    ...(npc?.slug ? { slug: text(npc.slug, 200) } : {}),
    ...(Array.isArray(npc?.weapons) ? { weapons: cleanWeapons(npc.weapons) } : {}),
  }));
}

function normalize(input: AdventureInput, previous?: Adventure): Adventure {
  const title = text(input.title, TITLE_LIMIT).replace(/\s+/g, ' ').trim();
  if (!title) throw new Error(translate('Укажите название приключения'));
  const now = new Date().toISOString();

  return {
    id: previous?.id ?? newLocalId('adv'),
    title,
    summary: text(input.summary, 600),
    levelRange: text(input.levelRange, 40),
    scenes: cleanScenes(input.scenes),
    npcs: cleanNpcs(input.npcs),
    rewards: text(input.rewards, 4_000),
    notes: text(input.notes, 20_000),
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  };
}

export function listAdventures(): Adventure[] {
  return readRows()
    .slice()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getAdventure(id: string): Adventure {
  const row = readRows().find((entry) => entry.id === id);
  if (!row) throw new Error(translate('Приключение не найдено'));
  return row;
}

export function createAdventure(input: AdventureInput): Adventure {
  const adventure = normalize(input);
  writeRows([...readRows(), adventure]);
  return adventure;
}

export function saveAdventure(id: string, input: AdventureInput): Adventure {
  const rows = readRows();
  const index = rows.findIndex((entry) => entry.id === id);
  if (index < 0) throw new Error(translate('Приключение не найдено'));

  const updated = normalize(input, rows[index]);
  const next = rows.slice();
  next[index] = updated;
  writeRows(next);
  return updated;
}

export function deleteAdventure(id: string): void {
  const rows = readRows();
  const next = rows.filter((entry) => entry.id !== id);
  if (next.length === rows.length) throw new Error(translate('Приключение не найдено'));
  writeRows(next);
}

export function duplicateAdventure(id: string): Adventure {
  const source = getAdventure(id);
  const now = new Date().toISOString();
  const copy: Adventure = {
    ...cloneJson(source),
    id: newLocalId('adv'),
    title: `${source.title} (копия)`.slice(0, TITLE_LIMIT + 9),
    createdAt: now,
    updatedAt: now,
  };
  writeRows([...readRows(), copy]);
  return copy;
}

/** A detached copy for `state.adventure`, so later local edits do not leak. */
export function adventureSnapshot(id: string): Adventure {
  return cloneJson(getAdventure(id));
}
