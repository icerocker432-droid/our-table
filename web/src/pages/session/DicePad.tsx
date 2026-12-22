import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { Button } from '../../ui';

type RollMode = 'normal' | 'advantage' | 'disadvantage';

const DICE = [4, 6, 8, 10, 12, 20, 100];

const MODES: Array<{ key: RollMode; label: string }> = [
  { key: 'normal', label: 'Обычный' },
  { key: 'advantage', label: 'Преимущество' },
  { key: 'disadvantage', label: 'Помеха' },
];

interface DicePadProps {
  onRoll: (formula: string, mode: RollMode, label?: string) => Promise<string | null>;
}

/** "1d20+2d6+3-1" из выбранных костей и модификаторов. */
function buildFormula(counts: Record<number, number>, mods: number[]): string {
  const dice: string[] = [];
  for (const sides of DICE) {
    const count = counts[sides] ?? 0;
    if (count > 0) dice.push(`${count}d${sides}`);
  }
  const modifiers = mods.map((mod) => `${mod >= 0 ? '+' : '-'}${Math.abs(mod)}`).join('');
  return `${dice.join('+')}${modifiers}`.replace(/^\+/, '');
}

/** Человекочитаемая подпись: "к20 + 2к6 + 3 − 1". */
function describe(counts: Record<number, number>, mods: number[]): string {
  const parts: string[] = [];
  for (const sides of DICE) {
    const count = counts[sides] ?? 0;
    if (count > 0) parts.push(`${count > 1 ? count : ''}к${sides}`);
  }
  for (const mod of mods) parts.push(`${mod >= 0 ? '+' : '−'}${Math.abs(mod)}`);
  return parts.join(' ') || '—';
}

export function DicePad({ onRoll }: DicePadProps) {
  const t = useT();
  const [mode, setMode] = useState<RollMode>('normal');
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [mods, setMods] = useState<number[]>([]);
  const [modDraft, setModDraft] = useState('');
  const [formula, setFormula] = useState('1d20');
  const [showFormula, setShowFormula] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const total = useMemo(
    () => DICE.reduce((sum, sides) => sum + (counts[sides] ?? 0), 0) + mods.length,
    [counts, mods],
  );
  const pool = buildFormula(counts, mods);
  const singleD20 =
    (counts[20] ?? 0) === 1 && DICE.every((sides) => sides === 20 || !(counts[sides] ?? 0));

  const addDie = (sides: number) =>
    setCounts((current) => ({ ...current, [sides]: Math.min(50, (current[sides] ?? 0) + 1) }));
  const removeDie = (sides: number) =>
    setCounts((current) => {
      const next = { ...current, [sides]: Math.max(0, (current[sides] ?? 0) - 1) };
      if (!next[sides]) delete next[sides];
      return next;
    });
  const addMod = (value: number) => setMods((current) => [...current, value].slice(0, 10));
  const clear = () => {
    setCounts({});
    setMods([]);
    setError('');
  };

  const roll = async (value: string, label?: string) => {
    if (busy) return;
    if (!value.trim()) {
      setError(t('Выберите хотя бы одну кость'));
      return;
    }
    setBusy(true);
    setError('');
    const failure = await onRoll(value, mode, label);
    setBusy(false);
    if (failure) setError(failure);
  };

  return (
    <section className="card">
      <h2 className="side-title">
        {t('Кости')}
        <span className="faint small">
          {singleD20
            ? mode === 'normal'
              ? 'd20'
              : mode === 'advantage'
                ? t('d20 с преим.')
                : t('d20 с помехой')
            : t('несколько костей')}
        </span>
      </h2>

      <div className="row" style={{ gap: '0.3rem', marginBottom: '0.6rem' }}>
        {MODES.map((item) => (
          <button
            key={item.key}
            type="button"
            className={`chip ${mode === item.key ? 'is-active' : ''}${item.key !== 'normal' && !singleD20 ? ' is-muted' : ''}`}
            title={
              item.key !== 'normal' && !singleD20
                ? t('Преимущество работает только для одного к20')
                : undefined
            }
            onClick={() => setMode(item.key)}
          >
            {t(item.label)}
          </button>
        ))}
      </div>

      <div className="dice-pad">
        {DICE.map((sides) => {
          const count = counts[sides] ?? 0;
          return (
            <div className={`die-tile${count ? ' is-on' : ''}`} key={sides}>
              <button
                type="button"
                className="die-btn"
                onClick={() => addDie(sides)}
                disabled={busy}
                aria-label={t('Добавить к{n}', { n: sides })}
              >
                {t('к{n}', { n: sides })}
              </button>
              {count > 0 && (
                <span className="die-tile__count" aria-hidden="true">
                  {count}
                </span>
              )}
              {count > 0 && (
                <button
                  type="button"
                  className="die-tile__minus"
                  title={t('Убрать одну')}
                  aria-label={t('Убрать к{n}', { n: sides })}
                  onClick={() => removeDie(sides)}
                  disabled={busy}
                >
                  −
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="row" style={{ marginTop: '0.6rem', gap: '0.3rem', flexWrap: 'wrap' }}>
        {[-5, -3, -2, -1, 1, 2, 3, 5].map((value) => (
          <button
            key={value}
            type="button"
            className="chip chip--mod"
            onClick={() => addMod(value)}
            disabled={busy}
          >
            {value > 0 ? `+${value}` : `−${Math.abs(value)}`}
          </button>
        ))}
        <input
          className="mini-input"
          value={modDraft}
          onChange={(event) => setModDraft(event.target.value.replace(/[^\d+-]/g, '').slice(0, 3))}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            const parsed = Number.parseInt(modDraft.replace('−', '-'), 10);
            if (Number.isFinite(parsed) && parsed !== 0) addMod(parsed);
            setModDraft('');
          }}
          placeholder={t('свой')}
          aria-label={t('Свой модификатор')}
          style={{ maxWidth: '72px', textAlign: 'center' }}
        />
      </div>

      {mods.length > 0 && (
        <div className="dice-mods">
          {mods.map((mod, index) => (
            <button
              key={`${mod}-${index}`}
              type="button"
              className="chip is-active chip--mod"
              title={t('Убрать модификатор')}
              onClick={() => setMods((current) => current.filter((_, i) => i !== index))}
            >
              {mod > 0 ? `+${mod}` : `−${Math.abs(mod)}`} ×
            </button>
          ))}
        </div>
      )}

      <div className="dice-summary">
        <span>{describe(counts, mods)}</span>
        {total > 0 && (
          <button type="button" className="dice-summary__clear" onClick={clear} disabled={busy}>
            {t('Очистить')}
          </button>
        )}
      </div>

      <div className="row" style={{ marginTop: '0.5rem', gap: '0.4rem', flexWrap: 'wrap' }}>
        <Button
          size="sm"
          onClick={() => void roll(pool, describe(counts, mods))}
          loading={busy}
          disabled={!pool}
          style={{ flex: '1 1 auto' }}
        >
          {t('Бросить')}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setShowFormula((value) => !value)}>
          {showFormula ? t('Скрыть формулу') : t('Формула')}
        </Button>
      </div>

      {showFormula && (
        <div className="row" style={{ marginTop: '0.5rem', gap: '0.4rem' }}>
          <input
            className="mini-input"
            value={formula}
            onChange={(event) => setFormula(event.target.value)}
            placeholder={t('2к6+3')}
            aria-label={t('Формула броска')}
            maxLength={60}
            style={{ flex: '1 1 90px', minWidth: '80px' }}
          />
          <Button size="sm" variant="ghost" onClick={() => void roll(formula, '')} loading={busy}>
            {t('Бросить')}
          </Button>
        </div>
      )}
      {error && <div className="notice notice--inline">{error}</div>}
    </section>
  );
}
