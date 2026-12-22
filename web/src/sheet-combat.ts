/**
 * Combat numbers for sheet rows.
 *
 * Everything is derived from the sheet plus the compendium profile of the row,
 * so a weapon or spell shows the same bonus the table would calculate by hand:
 * ability modifier + proficiency + magic bonus, and the real damage dice.
 */
import type { AbilityKey, CharacterSheet, InventoryItem } from './types';
import { abilityMod } from './types';
import type { SpellProfile, WeaponProfile } from './sheet-compendium';
import { castingAbility } from './sheet-compendium';

export interface CombatStats {
  ability: AbilityKey;
  abilityLabel: string;
  attackBonus: number;
  /** Ready-to-roll damage formula, empty when the row deals no damage. */
  damageFormula: string;
  damageDice: string;
  damageType: string;
  /** Versatile damage dice for two-handed use, empty when not versatile. */
  versatileDice: string;
  saveDC: number | null;
  proficient: boolean;
}

const ABILITY_SHORT: Record<AbilityKey, string> = {
  str: 'СИЛ',
  dex: 'ЛОВ',
  con: 'ТЕЛ',
  int: 'ИНТ',
  wis: 'МДР',
  cha: 'ХАР',
};

export function signed(value: number): string {
  if (value === 0) return '';
  return value > 0 ? `+${value}` : `${value}`;
}

/** "1d8", +4 → "1d8+4"; zero modifier keeps the bare dice. */
export function damageFormula(dice: string, modifier: number): string {
  return dice ? `${dice}${signed(modifier)}` : '';
}

/**
 * Melee uses Strength, ranged uses Dexterity, finesse picks the better of the
 * two. This mirrors the 2024 weapon rules without asking the player.
 */
function weaponAbility(profile: WeaponProfile, sheet: CharacterSheet): AbilityKey {
  if (profile.ranged) return 'dex';
  if (profile.finesse) {
    return abilityMod(sheet.abilities.dex) > abilityMod(sheet.abilities.str) ? 'dex' : 'str';
  }
  return 'str';
}

export function weaponStats(
  profile: WeaponProfile,
  sheet: CharacterSheet,
  item: InventoryItem,
): CombatStats {
  const ability = weaponAbility(profile, sheet);
  const proficient = item.proficient !== false;
  const modifier = abilityMod(sheet.abilities[ability]);
  const total = modifier + profile.magicBonus;

  return {
    ability,
    abilityLabel: ABILITY_SHORT[ability],
    attackBonus: total + (proficient ? sheet.proficiencyBonus : 0),
    damageFormula: profile.customFormula
      ? profile.damageDice
      : damageFormula(profile.damageDice, total),
    damageDice: profile.damageDice,
    damageType: profile.damageType,
    versatileDice: profile.versatileDice,
    saveDC: null,
    proficient,
  };
}

/** Cantrips add a die at character levels 5, 11 and 17. */
function scaleCantripDice(dice: string, level: number): string {
  const match = dice.match(/^(\d+)d(\d+)$/);
  if (!match) return dice;
  const tier = level >= 17 ? 4 : level >= 11 ? 3 : level >= 5 ? 2 : 1;
  return `${Number(match[1]) * tier}d${match[2]}`;
}

/** Multi-projectile spells roll all their darts at once, flat bonus included. */
function spellDamage(profile: SpellProfile, sheet: CharacterSheet): string {
  if (!profile.damageDice) return '';
  const base =
    profile.level === 0 ? scaleCantripDice(profile.damageDice, sheet.level) : profile.damageDice;
  const match = base.match(/^(\d+)d(\d+)$/);
  if (!match) return base;
  const count = Math.max(1, profile.projectiles);
  return `${Number(match[1]) * count}d${match[2]}${signed(profile.damageBonus * count)}`;
}

export function spellStats(profile: SpellProfile, sheet: CharacterSheet): CombatStats {
  const ability = sheet.spellAbility || castingAbility(sheet.className);
  const modifier = abilityMod(sheet.abilities[ability]);
  const total = modifier + sheet.proficiencyBonus;
  const damage = spellDamage(profile, sheet);

  return {
    ability,
    abilityLabel: ABILITY_SHORT[ability],
    attackBonus: total,
    // Spell damage is the dice printed in the spell; only the attack roll and
    // the save DC gain the casting modifier.
    damageFormula: damage,
    damageDice: damage,
    damageType: profile.damageType,
    versatileDice: '',
    saveDC: profile.save ? 8 + total : null,
    proficient: true,
  };
}
