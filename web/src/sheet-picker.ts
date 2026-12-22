/**
 * Turns a compendium pick into sheet values.
 *
 * The picker works with the light index summaries, which already carry the
 * labelled params (`Вес`, `Урон`) and spell metadata (`level`, `classes`), so a
 * picked row can be filled without loading the full record.
 */
import type { CompendiumSummary } from './types';

export type PickerMode = 'items' | 'spells';
export type ItemGroup = 'all' | 'weapon' | 'armor' | 'tool' | 'other';

const META = (summary: CompendiumSummary): Record<string, unknown> =>
  (summary.meta ?? {}) as Record<string, unknown>;

/** Case-, «ё»- and whitespace-insensitive key used to spot duplicate rows. */
export function normalizeName(value: string): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ');
}

/** "4 фнт.", "1/2 фнт.", "0,5 фнт." → pounds; anything else → 0. */
export function parseWeight(text: string): number {
  const raw = String(text ?? '').replace(',', '.');
  const fraction = raw.match(/(\d+)\s*\/\s*(\d+)/);
  if (fraction) {
    const denominator = Number(fraction[2]);
    if (denominator > 0) return Math.round((Number(fraction[1]) / denominator) * 100) / 100;
  }
  const number = raw.match(/\d+(?:\.\d+)?/);
  return number ? Math.round(Number(number[0]) * 100) / 100 : 0;
}

const COIN_IN_GOLD: Record<string, number> = {
  пм: 10,
  зм: 1,
  эм: 0.5,
  см: 0.1,
  мм: 0.01,
};

/**
 * "5 ЗМ", "2 СМ", "40 000 ЗМ", "1 ЗМ 5 СМ" → price in gold pieces.
 * Returns 0 for "—", an empty string or anything without a coin amount.
 */
export function parsePrice(text: string): number {
  const raw = String(text ?? '')
    .replace(/ё/g, 'е')
    // Thousands are printed with a space: "40 000 ЗМ".
    .replace(/(\d)\s+(?=\d)/g, '$1');
  let total = 0;
  for (const match of raw.matchAll(/(\d+(?:[.,]\d+)?)\s*(пм|зм|эм|см|мм)/gi)) {
    total += Number(match[1].replace(',', '.')) * (COIN_IN_GOLD[match[2].toLowerCase()] ?? 0);
  }
  return Math.round(total * 100) / 100;
}

/** Label of the item kind: "Простое Рукопашное оружие", "Зелье" … */
export function itemKindOf(summary: CompendiumSummary, category: 'equipment' | 'items'): string {
  if (category === 'items') {
    const type = META(summary).type;
    if (type) return String(type);
  }
  return String(summary.params?.[0]?.text ?? summary.tagline ?? '');
}

/** Weight printed on the compendium card; magic items usually have none. */
export function itemWeightOf(summary: CompendiumSummary): number {
  const param = (summary.params ?? []).find((row) => /^вес$/i.test(row.label ?? ''));
  return param ? parseWeight(param.text) : 0;
}

/** Price printed on the card: "Стоимость" for gear, "Рекомендованная стоимость" for magic items. */
export function itemPriceOf(summary: CompendiumSummary): number {
  const params = summary.params ?? [];
  const param =
    params.find((row) => /^стоимость$/i.test(row.label ?? '')) ??
    params.find((row) => /рекомендованная стоимость/i.test(row.label ?? ''));
  return param ? parsePrice(param.text) : 0;
}

/** Coarse group used by the picker chips. */
export function itemGroupOf(
  summary: CompendiumSummary,
  category: 'equipment' | 'items',
): Exclude<ItemGroup, 'all'> {
  const kind = itemKindOf(summary, category);
  if (/оружие|боеприпас/i.test(kind)) return 'weapon';
  if (/доспех|щит/i.test(kind)) return 'armor';
  if (/инструмент/i.test(kind)) return 'tool';
  return 'other';
}

/** Spell level from metadata, with the printed header as a fallback. */
export function spellLevelOf(summary: CompendiumSummary): number {
  const level = Number(META(summary).level);
  if (Number.isFinite(level)) return Math.max(0, Math.min(9, Math.trunc(level)));
  const head = String(summary.params?.[0]?.text ?? '');
  if (/заговор/i.test(head)) return 0;
  const match = head.match(/(\d+)\s*уровень/i);
  return match ? Number(match[1]) : 0;
}

export function spellSchoolOf(summary: CompendiumSummary): string {
  return String(META(summary).school ?? '');
}

export function spellClassesOf(summary: CompendiumSummary): string[] {
  const classes = META(summary).classes;
  return Array.isArray(classes) ? classes.map((row) => String(row)) : [];
}

const FULL_CASTERS =
  /волшебник|чародей|бард|друид|жрец|колдун|артефактор|маг\b|чернокнижник|пробудитель/i;
const HALF_CASTERS = /паладин|следопыт|охотник|рыцарь смерти/i;

/**
 * Highest spell level the class can cast at this character level. Unknown
 * classes keep the full range so homebrew lists are not silently cut.
 */
export function maxSpellLevelFor(className: string, level: number): number {
  const lvl = Math.max(1, Math.min(20, Math.trunc(level) || 1));

  if (HALF_CASTERS.test(className)) {
    if (lvl >= 17) return 5;
    if (lvl >= 13) return 4;
    if (lvl >= 9) return 3;
    if (lvl >= 5) return 2;
    return lvl >= 2 ? 1 : 0;
  }

  if (FULL_CASTERS.test(className)) {
    return Math.min(9, Math.max(1, Math.ceil(lvl / 2)));
  }

  return 9;
}

/** True when the character's class list contains at least one spell. */
export function hasClassSpells(list: CompendiumSummary[], className: string): boolean {
  if (!className) return false;
  const needle = className.trim().toLowerCase();
  return list.some((spell) =>
    spellClassesOf(spell).some((row) => row.toLowerCase() === needle),
  );
}

export function spellFits(
  summary: CompendiumSummary,
  className: string,
  maxLevel: number,
  classOnly: boolean,
  levelOnly: boolean,
): boolean {
  if (levelOnly && spellLevelOf(summary) > maxLevel) return false;
  if (classOnly && className) {
    const needle = className.trim().toLowerCase();
    if (!spellClassesOf(summary).some((row) => row.toLowerCase() === needle)) return false;
  }
  return true;
}
