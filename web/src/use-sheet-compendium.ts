import { useEffect, useState } from 'react';
import { parseInventoryItem, parseSpell, lookupSpell } from './sheet-compendium';
import type { SpellProfile, WeaponProfile } from './sheet-compendium';
import type { CharacterSheet } from './types';

export interface SheetProfiles {
  weapons: Record<string, WeaponProfile | null>;
  spells: Record<string, SpellProfile | null>;
}

const EMPTY: SheetProfiles = { weapons: {}, spells: {} };

/**
 * Resolves every equipment and spell row against the offline compendium.
 *
 * The bundle is already on the device, and `findSummaryByTitle` keeps an index
 * map per category, so this is a local lookup rather than a network call.
 */
export function useSheetProfiles(sheet: CharacterSheet): SheetProfiles {
  const [profiles, setProfiles] = useState<SheetProfiles>(EMPTY);
  const equipmentKey = sheet.inventory.map((item) => item.name).join('\u0000');
  const spellKey = sheet.spells.map((spell) => `${spell.name}\u0001${spell.level}`).join('\u0000');

  useEffect(() => {
    let cancelled = false;

    const weapons = Promise.all(
      sheet.inventory.map(async (item) => {
        if (item.name.trim().length < 2) return [item.id, null] as const;
        try {
          return [item.id, await parseInventoryItem(item.name)] as const;
        } catch {
          return [item.id, null] as const;
        }
      }),
    );

    const spells = Promise.all(
      sheet.spells.map(async (spell) => {
        if (spell.name.trim().length < 2) return [spell.id, null] as const;
        try {
          const record = await lookupSpell(spell.name);
          return [spell.id, record ? parseSpell(record, spell.level) : null] as const;
        } catch {
          return [spell.id, null] as const;
        }
      }),
    );

    void Promise.all([weapons, spells]).then(([weaponRows, spellRows]) => {
      if (cancelled) return;
      setProfiles({
        weapons: Object.fromEntries(weaponRows),
        spells: Object.fromEntries(spellRows),
      });
    });

    return () => {
      cancelled = true;
    };
    // The signature keys cover every value the lookup depends on; `sheet` itself
    // changes identity on each keystroke and would restart the lookup needlessly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [equipmentKey, spellKey]);

  return profiles;
}
