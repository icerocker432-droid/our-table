import type { RollResult } from '../types';

export type DieShape = 4 | 6 | 8 | 10 | 12 | 20;
export const MAX_VISUAL_DICE = 24;

export interface VisualDie {
  sides: number;
  shape: DieShape;
  /** Which PNG skin to load (d100 uses its own two-die skin if uploaded). */
  skinSides: number;
  value: number;
  dropped: boolean;
  /** Unsupported-sided dice keep their factual rolled number on a d6-shaped token. */
  tokenLabel?: string;
}

const SHAPES: ReadonlySet<number> = new Set([4, 6, 8, 10, 12, 20]);

/** Face order matches geometry builders: d6 is ordered by axis (opposites sum to 7). */
export function defaultFaceLabels(shape: DieShape): string[] {
  if (shape === 4) return ['1', '2', '3', '4'];
  if (shape === 6) return ['1', '6', '2', '5', '3', '4'];
  if (shape === 8) return ['1', '2', '3', '4', '5', '6', '7', '8'];
  if (shape === 10) return ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
  if (shape === 12) return ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
  return Array.from({ length: 20 }, (_, index) => String(index + 1));
}

/** The face whose texture label equals the factual rolled value. */
export function faceIndexForValue(shape: DieShape, value: number): number {
  return Math.max(0, defaultFaceLabels(shape).indexOf(String(value)));
}

/** Flatten factual RollResult terms into individual visible dice. Never invents values. */
export function rollItems(roll: RollResult): { items: VisualDie[]; total: number; truncated: number } {
  const items: VisualDie[] = [];
  for (const term of roll.terms ?? []) {
    if (term.type !== 'dice' || term.sides == null || term.sides < 2 || !Array.isArray(term.rolls)) continue;
    const kept = new Set(term.keptIndexes ?? term.rolls.map((_, index) => index));
    for (let index = 0; index < term.rolls.length; index += 1) {
      const value = Number(term.rolls[index]);
      if (!Number.isFinite(value)) continue;
      const hundred = term.sides === 100;
      const supported = SHAPES.has(term.sides) || hundred;
      items.push({
        sides: term.sides,
        shape: hundred ? 10 : supported ? (term.sides as DieShape) : 6,
        skinSides: supported ? term.sides : 6,
        value,
        dropped: !kept.has(index),
        tokenLabel: supported ? undefined : String(value),
      });
    }
  }
  const total = items.length;
  // Kept dice carry the result, so show them first when a giant pool is capped.
  const ordered = [...items.filter((item) => !item.dropped), ...items.filter((item) => item.dropped)];
  const shown = ordered.slice(0, MAX_VISUAL_DICE);
  return { items: shown, total, truncated: Math.max(0, total - shown.length) };
}

export function rollDiceAriaLabel(roll: RollResult): string {
  const parts = rollItems({ ...roll, terms: roll.terms.map((term) => ({ ...term })) }).items.map(
    (item) => `d${item.sides}: ${item.value}${item.dropped ? ' (отброшено)' : ''}`,
  );
  return `3D-кубики, результат ${roll.total}: ${parts.join('; ')}`;
}
