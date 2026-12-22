/**
 * Turns free-text sheet rows into compendium-backed numbers.
 *
 * The offline compendium index is already on the device, so a row named
 * "Длинный меч +1" or "Огненный снаряд" can show its real damage dice,
 * damage type and the modifiers that apply to this character.
 */
import { findSummaryByTitle } from './local/compendium';
import type { AbilityKey, CompendiumSummary } from './types';

export interface WeaponProfile {
  damageDice: string;
  damageType: string;
  ranged: boolean;
  finesse: boolean;
  versatileDice: string;
  magicBonus: number;
  /** An explicit DM formula is complete: do not add the ability modifier again. */
  customFormula?: boolean;
}

export interface SpellProfile {
  level: number;
  school: string;
  attack: boolean;
  save: boolean;
  damageDice: string;
  /** Flat damage printed after the die, e.g. "+1" in "1к4 + 1". */
  damageBonus: number;
  /** Darts, rays or beams the spell creates in one casting. */
  projectiles: number;
  damageType: string;
}

const DICE_SOURCE = String.raw`(\d*)\s*[кd]\s*(\d+)`;

function normalizeDice(value: string): string {
  const match = value.match(new RegExp(DICE_SOURCE, 'i'));
  if (!match) return '';
  return `${match[1] || '1'}d${match[2]}`;
}

/** First real damage die in a text; natural-20 notation is ignored. */
function firstDamageDice(text: string): string {
  for (const match of text.matchAll(new RegExp(DICE_SOURCE, 'gi'))) {
    const sides = Number(match[2]);
    if (sides === 20) continue;
    return `${match[1] || '1'}d${sides}`;
  }
  return '';
}

const DAMAGE_TYPES: Array<[RegExp, string]> = [
  [/урон[а-я]*\s+огн|огн[её]м|огненн|огн[ьяею]|огонь/i, 'Огонь'],
  [/урон[а-я]*\s+холод|холодом|холодн/i, 'Холод'],
  [/электрич|молни/i, 'Электричество'],
  [/урон[а-я]*\s+звук|звуком|громов/i, 'Звук'],
  [/кислот/i, 'Кислота'],
  [/\bяд(ом|а|ов|овитый)?\b/i, 'Яд'],
  [/некрот/i, 'Некротический'],
  [/силов/i, 'Силовой'],
  [/психич/i, 'Психический'],
  [/излучен/i, 'Излучение'],
  [/дробящ/i, 'Дробящий'],
  [/колющ/i, 'Колющий'],
  [/рубящ/i, 'Рубящий'],
  [/урон[а-я]*\s+свет|светом/i, 'Свет'],
];

/** "1к4 + 1" → 1; "2к6" → 0. Reads the modifier printed right after the die. */
function damageFlatBonus(text: string): number {
  const match = text.match(new RegExp(`${DICE_SOURCE}\\s*\\+\\s*(\\d+)`, 'i'));
  return match ? Number(match[3]) : 0;
}

const COUNT_WORDS: Record<string, number> = {
  один: 1,
  два: 2,
  три: 3,
  четыре: 4,
  пять: 5,
  шесть: 6,
};

/** "три светящихся дротика" → 3; a plain single beam stays 1. */
function projectileCount(text: string): number {
  const match = text.match(
    /(\d+|один|два|три|четыре|пять|шесть)\s+(?:[а-яё]+\s+){0,2}(?:дротик|луч|снаряд|игл)/i,
  );
  if (!match) return 1;
  const raw = match[1].toLowerCase();
  const count = /^\d+$/.test(raw) ? Number(raw) : COUNT_WORDS[raw] ?? 1;
  return Math.min(10, Math.max(1, count));
}

/** Weapon row from the equipment compendium, or null for non-weapons. */
export function parseWeapon(record: CompendiumSummary, itemName: string): WeaponProfile | null {
  const kind = record.params?.[0]?.text ?? '';
  if (!/оружи/i.test(kind)) return null;

  const damageParam =
    record.params?.find((param) => /^Урон$/i.test(param.label ?? '')) ??
    record.params?.find((param) => new RegExp(`^\\s*${DICE_SOURCE}`, 'i').test(param.text ?? ''));
  const damageText = damageParam?.text ?? '';
  const editedDice = String(record.damageDice ?? '').replace(/к/gi, 'd').replace(/\s+/g, '');
  const editedText = String(record.damageText ?? '');
  const damageDice = record.damageEdited
    ? editedDice || firstDamageDice(editedText)
    : normalizeDice(editedDice) || firstDamageDice(editedText) || firstDamageDice(damageText);
  if (!damageDice) return null;

  const allText = (record.params ?? []).map((param) => param.text).join(' ');
  const versatile = allText.match(/Универсальн[\s\S]*?(\d+\s*[кd]\s*\d+)/i);
  const magic = itemName.match(/([+-])\s*(\d+)\s*$/);

  return {
    damageDice,
    damageType: (editedText || damageText).split(',')[1]?.trim() ?? '',
    ranged: /дальнобойн/i.test(kind),
    finesse: /фехтовальн/i.test(allText),
    versatileDice: versatile ? normalizeDice(versatile[1]) : '',
    magicBonus: magic ? Number(`${magic[1]}${magic[2]}`) : 0,
    // Bare dice still receive the usual ability modifier. An expression with
    // +, −, × or parentheses is already complete and must not be modified again.
    customFormula: /[+\-*/()]/.test(damageDice),
  };
}

/** Spell row from the spells compendium, or null when the name is unknown. */
export function parseSpell(
  record: CompendiumSummary,
  fallbackLevel: number,
): SpellProfile | null {
  const text = (record.params ?? []).map((param) => param.text).join(' ');
  const editedText = String(record.damageText ?? '');
  const editedDiceText = `${editedText} ${record.damageDice ?? ''}`.trim();
  const meta = (record.meta ?? {}) as Record<string, unknown>;
  const level = Number(meta.level ?? fallbackLevel) || 0;

  const attack = /бросок атаки|атакой заклинани|атаку заклинани|дальнобойн[а-я]* атак|рукопашн[а-я]* атак/i.test(
    `${text} ${editedText}`,
  );
  const save = /спасбросок|спасброска|спасброски/i.test(`${text} ${editedText}`);
  const damageDice =
    normalizeDice(String(record.damageDice ?? '')) ||
    (/урон/i.test(text) || editedDiceText ? firstDamageDice(editedDiceText || text) : '');
  const typeMatch = DAMAGE_TYPES.find(([pattern]) => pattern.test(editedText || text));

  if (!attack && !save && !damageDice) return null;

  return {
    level,
    school: String(meta.school ?? ''),
    attack,
    save,
    damageDice,
    damageBonus: damageDice ? damageFlatBonus(editedDiceText || text) : 0,
    projectiles: damageDice ? projectileCount(text) : 1,
    damageType: typeMatch?.[1] ?? '',
  };
}

const CASTING_ABILITIES: Array<[RegExp, AbilityKey]> = [
  [/волшебник|артефактор|маг\b/i, 'int'],
  [/жрец|друид|следопыт/i, 'wis'],
  [/бард|чародей|колдун|паладин/i, 'cha'],
];

/** Class → spellcasting ability, matching the Russian class names. */
export function castingAbility(className: string): AbilityKey {
  const found = CASTING_ABILITIES.find(([pattern]) => pattern.test(className));
  return found ? found[1] : 'int';
}

/** Level label used in spell chips: "Заговор", "1 ур." … */
export function spellLevelLabel(level: number): string {
  return level > 0 ? `${level} ур.` : 'Заговор';
}

export async function lookupEquipment(name: string): Promise<CompendiumSummary | null> {
  const gear = await findSummaryByTitle('equipment', name);
  if (gear) return gear;
  // Magic items live in their own category; a "Кинжал яда" row is still a
  // weapon for the attack card, and its tooltip comes from the same record.
  return findSummaryByTitle('items', name);
}

export async function lookupSpell(name: string): Promise<CompendiumSummary | null> {
  return findSummaryByTitle('spells', name);
}

/** Magic weapon type → base mundane weapon: "Оружие (Длинный меч)" → "Длинный меч". */
function baseWeaponName(summary: CompendiumSummary): string | null {
  const type = String((summary.meta ?? {}).type ?? '');
  if (!/оружи/i.test(type)) return null;
  const inside = type.match(/\(([^)]+)\)/)?.[1] ?? '';
  const first = inside.split(/\s+или\s+|,/i)[0]?.trim() ?? '';
  if (first.length < 2 || /любо|варьиру|рукопашн|боеприпас/i.test(first)) return null;
  return first;
}

/**
 * Enhancement printed in a magic item's prose: "Вы обладаете бонусом +1 к
 * броскам атаки и урона, совершаемым с этим магическим оружием" → 1.
 */
function printedMagicBonus(summary: CompendiumSummary): number {
  const text = (summary.params ?? []).map((param) => param.text).join(' ');
  const match = text.match(/бонус[а-яё]*\s*([+-])\s*(\d+)\s*к\s+броскам\s+атаки/i);
  return match ? Number(`${match[1]}${match[2]}`) : 0;
}

/**
 * Combat profile for an inventory row.
 *
 * Mundane weapons parse straight from their own card. A magic weapon has no
 * damage param of its own, so the base weapon named in its type is resolved
 * from the equipment index and its enhancement (`+N` in the row name, or the
 * bonus printed on the magic item card) is applied on top.
 */
export async function parseInventoryItem(itemName: string): Promise<WeaponProfile | null> {
  // A magic item's own card is prose ("2к10 урона ядом"), so it is never read
  // as a weapon: only a mundane equipment card can define the attack.
  const gear = await findSummaryByTitle('equipment', itemName);
  const direct = gear ? parseWeapon(gear, itemName) : null;
  if (direct) return direct;

  const record = gear ?? (await findSummaryByTitle('items', itemName));
  if (!record) return null;

  const base = baseWeaponName(record);
  if (!base) return null;

  const baseRecord = await findSummaryByTitle('equipment', base);
  if (!baseRecord) return null;

  const profile = parseWeapon(baseRecord, itemName);
  if (!profile) return null;

  const magic = itemName.match(/([+-])\s*(\d+)\s*$/);
  if (magic) return { ...profile, magicBonus: Number(`${magic[1]}${magic[2]}`) };

  const printed = printedMagicBonus(record);
  return printed ? { ...profile, magicBonus: printed } : profile;
}
