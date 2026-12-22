/**
 * Optional backstory gear parser.
 *
 * Unlike `background-gear.ts`, which understands the «Снаряжение» parameter of
 * a compendium background, this module accepts a free-form backstory write-up
 * with `feat:` / `gear:` lines. It is kept separate so imported or hand-written
 * backgrounds can be turned into inventory rows without changing the compendium
 * parser.
 *
 * Supported shapes:
 *
 *   gear: (А) Кинжал, Воровские инструменты, 16 ЗМ; или (Б) 50 ЗМ
 *   gear: 2 факела, Верёвка, 5 ЗМ
 *   feat: Бдительный
 *   gear: ...
 */
import {
  buildInventory,
  matchEquipment,
  parseBackgroundGear,
  parseItemChunk,
} from './background-gear';
import type { GearOption } from './background-gear';
import { newLocalId } from './id';
import { itemKindOf, itemPriceOf, itemWeightOf, normalizeName } from './sheet-picker';
import type { CompendiumSummary, InventoryItem } from './types';

export { parseItemChunk };

const COIN_ONLY = /^(\d+(?:[.,]\d+)?)\s*(пм|зм|эм|см|мм)$/i;
const COIN_GP: Record<string, number> = { пм: 10, зм: 1, эм: 0.5, см: 0.1, мм: 0.01 };

export type BackstoryGearChoice = 'a' | 'b';

export interface BackstoryGear {
  a: GearOption;
  b: GearOption;
}

function hydrateItem(item: { name: string; qty: number }, equipment: CompendiumSummary[]): InventoryItem {
  const match = matchEquipment(item.name, equipment);
  const kind = match ? itemKindOf(match, 'equipment') : '';
  return {
    id: newLocalId('item'),
    name: match?.title ?? item.name,
    qty: item.qty,
    weight: match ? itemWeightOf(match) : 0,
    price: match ? itemPriceOf(match) : 0,
    proficient: /оружи/i.test(kind),
    notes: '',
  };
}

/** Reads a `gear:` line, or the whole text when the prefix is absent. */
function gearBody(text: string): string {
  const match = /(?:^|\n)\s*gear\s*:\s*([\s\S]*)$/i.exec(String(text ?? ''));
  return (match ? match[1] : String(text ?? '')).trim();
}

/** Fallback for one-option free-form gear lists without the (А)/(Б) markers. */
function parseLooseOption(raw: string): GearOption {
  const option: GearOption = { items: [], coins: 0 };

  for (const chunk of raw.split(/[,;]+|\s+или\s+/i)) {
    const text = chunk.trim().replace(/^[\s,.;]+|[\s,.;]+$/g, '');
    if (!text) continue;

    const coin = text.match(COIN_ONLY);
    if (coin) {
      option.coins += Number(coin[1].replace(',', '.')) * (COIN_GP[coin[2].toLowerCase()] ?? 0);
      continue;
    }

    const item = parseItemChunk(text);
    if (item) option.items.push(item);
  }

  option.coins = Math.round(option.coins * 100) / 100;
  return option;
}

/** Both printed options, with names matched against the equipment index. */
export function parseBackstoryGear(
  text: string,
  equipmentList: CompendiumSummary[],
): { a: InventoryItem[]; b: InventoryItem[]; coinsA: number; coinsB: number } | null {
  const source = gearBody(text);
  if (!source) return null;

  const printed = parseBackgroundGear(source);
  const options = printed ?? {
    a: parseLooseOption(source),
    b: { items: [], coins: 0 },
  };

  const a = buildInventory(options.a, equipmentList);
  const b = buildInventory(options.b, equipmentList);
  if (a.length === 0 && b.length === 0 && options.a.coins === 0 && options.b.coins === 0) {
    return null;
  }
  return { a, b, coinsA: options.a.coins, coinsB: options.b.coins };
}

/**
 * Selected gear option as sheet rows. Defaults to А, matching the paper sheet's
 * first printed choice.
 */
export function parseEquipmentFromBackstory(
  text: string,
  equipmentList: CompendiumSummary[],
  choice: BackstoryGearChoice = 'a',
): InventoryItem[] {
  const source = gearBody(text);
  if (!source) return [];

  const printed = parseBackgroundGear(source);
  if (printed) {
    return buildInventory(choice === 'b' ? printed.b : printed.a, equipmentList);
  }

  // No (А)/(Б) markers: a loose list is treated as a single option. It is
  // re-parsed here rather than run through parseItemChunk directly so names
  // still receive weight, price and weapon proficiency from the index.
  const loose = parseLooseOption(source);
  return loose.items.map((item) => hydrateItem(item, equipmentList));
}

/**
 * Merge rows while keeping the last definition of a repeated item. Backstory
 * gear wins over the sheet's starting rows, which is what the builder expects.
 */
export function mergeInventory(
  baseItems: InventoryItem[],
  backstoryItems: InventoryItem[],
): InventoryItem[] {
  const seen = new Map<string, InventoryItem>();

  for (const item of baseItems) {
    seen.set(normalizeName(item.name), item);
  }

  for (const item of backstoryItems) {
    seen.set(normalizeName(item.name), item);
  }

  return Array.from(seen.values());
}
