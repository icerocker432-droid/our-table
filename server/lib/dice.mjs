// Dice notation parser and roller: "2d6+3", "4d6kh3", "d20", "1d8-1".
// Russian keyboard letters are accepted ("2к6" == "2d6").

const TERM_RE = /([+-]?)(?:(\d*)d(\d+)(?:(kh|kl|dh|dl)(\d+))?|(\d+))/g;

export const MAX_DICE = 100;
export const MAX_SIDES = 1000;

const randomInt = (sides) => Math.floor(Math.random() * sides) + 1;

function normalizeFormula(formula) {
  return String(formula || '')
    .toLowerCase()
    .replace(/[к]/g, 'd')
    .replace(/[х]/g, 'h')
    .replace(/\s+/g, '');
}

function parseTerms(cleaned, original) {
  const terms = [];
  let consumed = 0;

  for (const match of cleaned.matchAll(TERM_RE)) {
    if (match.index !== consumed) throw new Error(`Не удалось разобрать формулу: «${original}»`);
    consumed += match[0].length;

    const [, sign, countText, sidesText, keepType, keepText, valueText] = match;
    const signValue = sign === '-' ? -1 : 1;

    if (valueText !== undefined) {
      terms.push({ sign: signValue, value: Number(valueText) });
      continue;
    }

    const count = countText ? Number(countText) : 1;
    const sides = Number(sidesText);
    if (count < 1) throw new Error('Количество костей должно быть ≥ 1');
    if (count > MAX_DICE) throw new Error(`Не больше ${MAX_DICE} костей за бросок`);
    if (sides < 2) throw new Error('У кости должно быть ≥ 2 граней');
    if (sides > MAX_SIDES) throw new Error(`Не больше ${MAX_SIDES} граней`);

    terms.push({
      sign: signValue,
      count,
      sides,
      keep: keepType ? { type: keepType, n: Number(keepText) } : undefined,
    });
  }

  if (consumed !== cleaned.length || terms.length === 0) {
    throw new Error(`Не удалось разобрать формулу: «${original}»`);
  }
  return terms;
}

/** Picks which indexes survive for keep/drop modifiers. */
function keptIndexes(rolls, keep) {
  const all = rolls.map((_, index) => index);
  if (!keep) return all;
  const byValue = [...all].sort((a, b) => rolls[b] - rolls[a]);
  const n = Math.min(Math.max(keep.n, 0), rolls.length);

  switch (keep.type) {
    case 'kh':
      return byValue.slice(0, n).sort((a, b) => a - b);
    case 'kl':
      return byValue.slice(-n).sort((a, b) => a - b);
    case 'dh':
      return byValue.slice(n).sort((a, b) => a - b);
    case 'dl':
      return byValue.slice(0, rolls.length - n).sort((a, b) => a - b);
    default:
      return all;
  }
}

/**
 * @param {string} formula
 * @param {{ mode?: 'normal' | 'advantage' | 'disadvantage' }} options
 */
export function rollFormula(formula, { mode = 'normal' } = {}) {
  const cleaned = normalizeFormula(formula);
  if (!cleaned) throw new Error('Пустая формула броска');
  if (cleaned.length > 80) throw new Error('Слишком длинная формула');

  const terms = parseTerms(cleaned, formula);

  // Advantage/disadvantage applies to the single d20 of a check; plain
  // constants (a modifier) do not disqualify the roll: "1d20+5" still
  // counts as a d20 check and rolls twice with advantage.
  const diceTerms = terms.filter((term) => term.value === undefined);
  const checkTerm =
    diceTerms.length === 1 &&
    diceTerms[0].sides === 20 &&
    diceTerms[0].count === 1 &&
    !diceTerms[0].keep
      ? diceTerms[0]
      : null;
  const useAdvantage = Boolean(checkTerm) && mode !== 'normal';

  const rolled = [];
  let total = 0;

  for (const term of terms) {
    if (term.value !== undefined) {
      total += term.sign * term.value;
      rolled.push({
        type: 'constant',
        sign: term.sign,
        value: term.value,
        subtotal: term.sign * term.value,
      });
      continue;
    }

    const rolls = useAdvantage
      ? [randomInt(20), randomInt(20)]
      : Array.from({ length: term.count }, () => randomInt(term.sides));

    const kept =
      useAdvantage && mode === 'advantage'
        ? [rolls.indexOf(Math.max(...rolls))]
        : useAdvantage
          ? [rolls.indexOf(Math.min(...rolls))]
          : keptIndexes(rolls, term.keep);

    const dropped = rolls.map((_, index) => index).filter((index) => !kept.includes(index));
    const subtotal = kept.reduce((sum, index) => sum + rolls[index], 0) * term.sign;
    total += subtotal;

    rolled.push({
      type: 'dice',
      sign: term.sign,
      count: rolls.length,
      sides: term.sides,
      keep: term.keep,
      rolls,
      kept: kept.map((index) => rolls[index]),
      keptIndexes: kept,
      dropped: dropped.map((index) => rolls[index]),
      subtotal,
    });
  }

  const isD20Check = diceTerms.length === 1 && diceTerms[0].sides === 20;
  const rolledD20 = rolled.find((term) => term.type === 'dice' && term.sides === 20);

  return {
    formula: String(formula).trim(),
    mode,
    total,
    terms: rolled,
    natural20: isD20Check && Boolean(rolledD20?.kept.includes(20)),
    natural1: isD20Check && rolledD20?.kept.length === 1 && rolledD20.kept[0] === 1,
    text: describe(rolled, total),
  };
}

function describe(terms, total) {
  const parts = terms.map((term) => {
    if (term.type === 'constant') return `${term.sign < 0 ? '−' : '+'}${term.value}`;
    const dice = term.rolls
      .map((value, index) => (term.keptIndexes.includes(index) ? `${value}` : `(${value})`))
      .join(', ');
    const sign = term.sign < 0 ? '−' : '';
    return `${sign}${term.count}d${term.sides} [${dice}]`;
  });
  return `${parts.join(' ')} = ${total}`;
}
