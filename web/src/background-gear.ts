/**
 * Reads the «Снаряжение» line of a 2024 background and turns it into rows the
 * character sheet can carry.
 *
 * Every background prints the same shape:
 *
 *   "Выберите А или Б: (А) Кинжал, Воровские инструменты, 16 ЗМ; или (Б) 50 ЗМ"
 *
 * so the parser splits the two options, keeps counts such as "2 Кинжала" or
 * "5 фляг Масла", and pulls the coin amount out of the item list. Item names
 * are then matched against the equipment index so weight and price arrive
 * filled in instead of zero.
 */
import { newLocalId } from './id';
import { itemKindOf, itemPriceOf, itemWeightOf, normalizeName } from './sheet-picker';
import type { CompendiumSummary, InventoryItem } from './types';

export interface GearItem {
  name: string;
  qty: number;
}

export interface GearOption {
  items: GearItem[];
  /** Starting coins, already converted to gold pieces. */
  coins: number;
}

export interface BackgroundGear {
  a: GearOption;
  b: GearOption;
}

const COIN_GP: Record<string, number> = { пм: 10, зм: 1, эм: 0.5, см: 0.1, мм: 0.01 };

/** "фляг Масла", "9 листов Пергамента": the count belongs to the item after it. */
const UNIT_WORDS = new Set([
  'фляг',
  'фляга',
  'фляги',
  'флягу',
  'лист',
  'листа',
  'листов',
  'штук',
  'штуки',
  'шт',
]);

const COIN_ONLY = /^(\d+)\s*(пм|зм|эм|см|мм)$/i;
const COIN_TAIL = /^(.*?)\s+и\s+(\d+)\s*(пм|зм|эм|см|мм)$/i;

function cleanText(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.;]+/, '')
    .replace(/[\s,.;]+$/, '')
    .trim();
}

export function parseItemChunk(chunk: string): GearItem | null {
  let text = cleanText(chunk);
  if (!text) return null;

  let qty = 1;

  // "Рационы на 3 дня": the count is a duration, not a prefix.
  const duration = text.match(/^(.*?)\s+на\s+(\d+)\s+дн(?:я|ей|и)$/i);
  if (duration) {
    qty = Number(duration[2]);
    text = cleanText(duration[1]);
  }

  // "Масло (3 фляги)", "Пергамент (8 листов)": the count hides in the
  // parentheses. A parenthetical without a count ("Книга (история)") is just
  // flavour and is dropped.
  const paren = text.match(/\(([^)]*)\)/);
  if (paren) {
    const inner = paren[1].trim();
    const count = inner.match(/^(\d+)\s*([а-яё]+)/i);
    if (count && UNIT_WORDS.has(count[2].toLowerCase())) qty = Number(count[1]);
    text = cleanText(text.replace(paren[0], ''));
  }

  const leading = text.match(/^(\d+)\s+(.+)$/);
  if (leading) {
    qty = Number(leading[1]);
    text = leading[2];
  }

  const words = text.split(' ');
  if (words.length > 1 && UNIT_WORDS.has(words[0].toLowerCase())) {
    text = words.slice(1).join(' ');
  }

  text = cleanText(text);
  if (!text || !Number.isFinite(qty) || qty <= 0) return null;
  return { name: text, qty: Math.min(999, qty) };
}

function parseOption(raw: string): GearOption {
  const option: GearOption = { items: [], coins: 0 };

  for (const chunk of raw.split(',')) {
    const text = cleanText(chunk);
    if (!text) continue;

    const coinOnly = text.match(COIN_ONLY);
    if (coinOnly) {
      option.coins += Number(coinOnly[1]) * (COIN_GP[coinOnly[2].toLowerCase()] ?? 0);
      continue;
    }

    let itemText = text;
    const tail = text.match(COIN_TAIL);
    if (tail) {
      option.coins += Number(tail[2]) * (COIN_GP[tail[3].toLowerCase()] ?? 0);
      itemText = tail[1];
    }

    const item = parseItemChunk(itemText);
    if (item) option.items.push(item);
  }

  option.coins = Math.round(option.coins * 100) / 100;
  return option;
}

/** "Выберите А или Б: …" → both options; null when the line has another shape. */
export function parseBackgroundGear(text: string): BackgroundGear | null {
  const raw = String(text ?? '');
  const aStart = raw.indexOf('(А)');
  const bStart = raw.indexOf('(Б)');
  if (aStart < 0 || bStart < 0 || bStart < aStart) return null;

  const aRaw = raw.slice(aStart + 3, bStart).replace(/[;\s]*или\s*$/i, '');
  const bRaw = raw.slice(bStart + 3);
  const a = parseOption(aRaw);
  const b = parseOption(bRaw);
  if (a.items.length === 0 && b.items.length === 0 && a.coins === 0 && b.coins === 0) return null;
  return { a, b };
}

/**
 * Match a printed item ("Кинжала", "Стрел", "Кошеля") to its equipment card.
 * Exact title wins; otherwise the first four letters are enough to survive the
 * genitive endings the source uses after a count.
 */
export function matchEquipment(
  name: string,
  equipment: CompendiumSummary[],
): CompendiumSummary | null {
  const key = normalizeName(name);
  if (!key) return null;

  const exact = equipment.find((item) => normalizeName(item.title) === key);
  if (exact) return exact;

  const stem = key.slice(0, 4);
  if (stem.length < 4) return null;

  const candidates = equipment.filter((item) => normalizeName(item.title).startsWith(stem));
  if (candidates.length === 0) return null;

  const prefix = candidates.find((item) => {
    const title = normalizeName(item.title);
    return title.startsWith(key) || key.startsWith(title);
  });
  if (prefix) return prefix;

  return [...candidates].sort((a, b) => a.title.length - b.title.length)[0];
}

/** Turn the chosen option into inventory rows with weight, price and proficiency. */
export function buildInventory(
  option: GearOption,
  equipment: CompendiumSummary[],
): InventoryItem[] {
  return option.items.map((item) => {
    const match = matchEquipment(item.name, equipment);
    const kind = match ? itemKindOf(match, 'equipment') : '';
    return {
      id: newLocalId('item'),
      name: match?.title ?? item.name,
      qty: item.qty,
      weight: match ? itemWeightOf(match) : 0,
      price: match ? itemPriceOf(match) : 0,
      proficient: /оружи/i.test(kind),
    };
  });
}
