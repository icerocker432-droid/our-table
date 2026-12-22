import type { AbilityKey } from '../types';

/** Class progression data shared by the character builder and the level-up wizard. */

/** Hit die per class slug (2024 rules). */
export const HIT_DIE: Record<string, number> = {
  artificer: 8,
  bard: 8,
  barbarian: 12,
  cleric: 8,
  druid: 8,
  fighter: 10,
  monk: 8,
  paladin: 10,
  pugilist: 10,
  ranger: 10,
  rogue: 8,
  sorcerer: 6,
  warlock: 8,
  wizard: 6,
};

/** Saving throw proficiencies per class slug (2024 rules). */
export const CLASS_SAVES: Record<string, AbilityKey[]> = {
  artificer: ['con', 'int'],
  bard: ['dex', 'cha'],
  barbarian: ['str', 'con'],
  cleric: ['wis', 'cha'],
  druid: ['int', 'wis'],
  fighter: ['str', 'con'],
  monk: ['str', 'dex'],
  paladin: ['wis', 'cha'],
  pugilist: ['str', 'con'],
  ranger: ['str', 'dex'],
  rogue: ['dex', 'int'],
  sorcerer: ['con', 'cha'],
  warlock: ['wis', 'cha'],
  wizard: ['int', 'wis'],
};

/** Levels that grant an Ability Score Improvement (2024 phb). */
export const ASI_LEVELS = [4, 8, 12, 16];
/** Level that grants an epic boon instead of a regular feat. */
export const EPIC_BOON_LEVEL = 19;
/** Subclass choice happens at this class level. */
export const SUBCLASS_LEVEL = 3;

export interface ClassBaseFeature {
  level: number;
  title: string;
  code?: string;
  html?: string;
}

export interface ClassSubclass {
  name: string;
  code: string;
  features?: Array<{ level: number; title: string; html?: string }>;
}

export interface ClassInfo {
  subtitle?: string;
  table?: string[][];
  baseFeatures?: ClassBaseFeature[];
  subclasses?: ClassSubclass[];
}

export const proficiencyBonus = (level: number) => 2 + Math.floor((Math.max(1, level) - 1) / 4);

export const hitDieOf = (slug: string, fallback = 8) => HIT_DIE[slug] ?? fallback;

/** Fixed HP per level: half the die rounded up, plus the CON modifier (min 1). */
export const averageHp = (die: number, conMod: number) => Math.max(1, Math.floor(die / 2) + 1 + conMod);

export const grantsAbilityScore = (classLevel: number) => ASI_LEVELS.includes(classLevel);
export const grantsEpicBoon = (classLevel: number) => classLevel === EPIC_BOON_LEVEL;

/** Base features unlocked exactly at `level` (not earlier ones). */
export function featuresAt(info: ClassInfo | null, level: number): ClassBaseFeature[] {
  return (info?.baseFeatures ?? []).filter((feature) => feature.level === level);
}

/** Subclass features unlocked exactly at `level` for the chosen subclass. */
export function subclassFeaturesAt(
  info: ClassInfo | null,
  subclassCode: string,
  level: number,
): Array<{ level: number; title: string; html?: string }> {
  const subclass = (info?.subclasses ?? []).find((entry) => entry.code === subclassCode);
  return (subclass?.features ?? []).filter((feature) => feature.level === level);
}
