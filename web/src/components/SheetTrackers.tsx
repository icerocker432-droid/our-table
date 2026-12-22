import { useT } from '../i18n';
import type { CharacterSheet, DeathSaves, SpellSlot } from '../types';

/**
 * Active trackers for the sheet: death saves, conditions and spell slots.
 *
 * All three live inside `CharacterSheet`, so the tracker state travels with
 * the saved sheet and is visible to the DM on the table page.
 */

const CONDITIONS: Array<{ name: string; hint: string }> = [
  { name: 'Бессознательный', hint: 'Без сознания: недееспособен, не может двигаться, падает ничком.' },
  { name: 'Испуганный', hint: 'Помеха на проверки и атаки, пока источник страха в поле зрения.' },
  { name: 'Невидимый', hint: 'Не виден без специальных средств; атаки по нему с помехой.' },
  { name: 'Недееспособный', hint: 'Не может совершать действия, бонусные действия и реакции.' },
  { name: 'Оглушённый', hint: 'Не слышит и автоматически проваливает проверки, требующие слуха.' },
  { name: 'Окаменевший', hint: 'Превращён в камень: недееспособен, сопротивление всему урону.' },
  { name: 'Опутанный', hint: 'Скорость 0; атаки по нему с преимуществом, его атаки — с помехой.' },
  { name: 'Ослеплённый', hint: 'Не видит; атаки по нему с преимуществом, его атаки — с помехой.' },
  { name: 'Отравленный', hint: 'Помеха на броски атаки и проверки характеристик.' },
  { name: 'Очарованный', hint: 'Не может атаковать очаровавшего; он имеет преимущество на социальные проверки.' },
  { name: 'Ошеломлённый', hint: 'Недееспособен, не может двигаться, автоматически проваливает спасброски Силы и Ловкости.' },
  { name: 'Парализованный', hint: 'Недееспособен, скорость 0; атаки в упор автоматически критические.' },
  { name: 'Сбитый с ног', hint: 'Скорость 0 до вставания; атаки в упор с преимуществом.' },
  { name: 'Схваченный', hint: 'Скорость 0; состояние заканчивается, если схвативший отпустит.' },
];

const EXHAUSTION = 'Истощение';
const MAX_EXHAUSTION = 6;

function exhaustionLevel(conditions: string[]): number {
  const found = conditions.find((condition) => condition.startsWith(EXHAUSTION));
  const level = Number.parseInt(found?.replace(EXHAUSTION, '').trim() ?? '', 10);
  return Number.isFinite(level) ? Math.min(MAX_EXHAUSTION, Math.max(0, level)) : 0;
}

export function DeathSaveTracker({
  value,
  readOnly,
  onChange,
}: {
  value: DeathSaves;
  readOnly: boolean;
  onChange: (update: (current: DeathSaves) => DeathSaves) => void;
}) {
  const t = useT();

  const set = (kind: keyof DeathSaves, index: number) => {
    onChange((current) => {
      const next = current[kind] === index + 1 ? index : index + 1;
      return { ...current, [kind]: next };
    });
  };

  const reset = () => onChange(() => ({ success: 0, failure: 0 }));

  return (
    <div className="death-saves">
      <div className="death-saves__row">
        <span className="death-saves__label">{t('Успехи')}</span>
        {[0, 1, 2].map((index) => (
          <button
            type="button"
            key={`s-${index}`}
            className={`death-pip death-pip--ok${value.success > index ? ' is-on' : ''}`}
            aria-label={t('Успех {n}', { n: index + 1 })}
            disabled={readOnly}
            onClick={() => set('success', index)}
          />
        ))}
      </div>
      <div className="death-saves__row">
        <span className="death-saves__label">{t('Провалы')}</span>
        {[0, 1, 2].map((index) => (
          <button
            type="button"
            key={`f-${index}`}
            className={`death-pip death-pip--fail${value.failure > index ? ' is-on' : ''}`}
            aria-label={t('Провал {n}', { n: index + 1 })}
            disabled={readOnly}
            onClick={() => set('failure', index)}
          />
        ))}
      </div>
      <div className="death-saves__foot">
        <span className="faint small">
          {value.failure >= 3
            ? t('Три провала — персонаж мёртв.')
            : value.success >= 3
              ? t('Три успеха — стабилизировался.')
              : t('0 хитов: бросайте спасбросок смерти каждый ход.')}
        </span>
        {!readOnly && (
          <button type="button" className="linkish" onClick={reset}>
            {t('сброс')}
          </button>
        )}
      </div>
    </div>
  );
}

export function ConditionTracker({
  conditions,
  readOnly,
  onChange,
}: {
  conditions: string[];
  readOnly: boolean;
  onChange: (update: (current: string[]) => string[]) => void;
}) {
  const t = useT();
  const exhaustion = exhaustionLevel(conditions);

  const toggle = (name: string) => {
    onChange((current) =>
      current.includes(name)
        ? current.filter((condition) => condition !== name)
        : [...current, name],
    );
  };

  const cycleExhaustion = () => {
    onChange((current) => {
      const level = exhaustionLevel(current);
      const rest = current.filter((condition) => !condition.startsWith(EXHAUSTION));
      const next = level >= MAX_EXHAUSTION ? 0 : level + 1;
      return next === 0 ? rest : [...rest, `${EXHAUSTION} ${next}`];
    });
  };

  return (
    <div className="cond-list">
      <button
        type="button"
        className={`cond-chip${exhaustion > 0 ? ' is-on' : ''}`}
        disabled={readOnly}
        title={t('Истощение: помеха на к20 и −5 фт скорости за каждый уровень')}
        onClick={cycleExhaustion}
      >
        {t(EXHAUSTION)}
        {exhaustion > 0 ? ` ${exhaustion}` : ''}
      </button>

      {CONDITIONS.map((condition) => (
        <button
          type="button"
          key={condition.name}
          className={`cond-chip${conditions.includes(condition.name) ? ' is-on' : ''}`}
          disabled={readOnly}
          title={t(condition.hint)}
          aria-pressed={conditions.includes(condition.name)}
          onClick={() => toggle(condition.name)}
        >
          {t(condition.name)}
        </button>
      ))}
    </div>
  );
}

export function SpellSlotTracker({
  sheet,
  readOnly,
  onChange,
}: {
  sheet: CharacterSheet;
  readOnly: boolean;
  onChange: (update: (slots: Record<string, SpellSlot>) => Record<string, SpellSlot>) => void;
}) {
  const t = useT();
  const levels = new Set<number>();
  for (const spell of sheet.spells) {
    if (spell.level > 0 && spell.level <= 9) levels.add(spell.level);
  }
  for (const [key, slot] of Object.entries(sheet.spellSlots)) {
    const level = Number(key);
    if (level > 0 && level <= 9 && slot.max > 0) levels.add(level);
  }
  const rows = [...levels].sort((a, b) => a - b);

  if (rows.length === 0) {
    return (
      <p className="faint small">
        {t('Добавьте заклинания 1-го уровня и выше — здесь появятся клетки для их отметок.')}
      </p>
    );
  }

  const update = (level: number, next: Partial<SpellSlot>) => {
    onChange((currentSlots) => {
      const key = String(level);
      const current = currentSlots[key] ?? { max: 0, used: 0 };
      const value: SpellSlot = { ...current, ...next };
      value.max = Math.min(12, Math.max(0, value.max));
      value.used = Math.min(value.max, Math.max(0, value.used));
      return { ...currentSlots, [key]: value };
    });
  };

  return (
    <div className="slot-list">
      {rows.map((level) => {
        const key = String(level);
        const slot = sheet.spellSlots[key] ?? { max: 0, used: 0 };
        return (
          <div className="slot-row" key={key}>
            <span className="slot-row__label">{t('{level} ур.', { level })}</span>

            <div className="slot-row__pips">
              {Array.from({ length: slot.max }).map((_, index) => (
                <button
                  type="button"
                  // Pips are positional; the index is the slot number.
                  // eslint-disable-next-line react/no-array-index-key
                  key={index}
                  className={`slot-pip${slot.used > index ? ' is-used' : ''}`}
                  aria-label={t('{level} уровень: клетка {slot}', { level, slot: index + 1 })}
                  disabled={readOnly}
                  onClick={() => update(level, { used: slot.used === index + 1 ? index : index + 1 })}
                />
              ))}
              {slot.max === 0 && <span className="faint small">{t('нет клеток')}</span>}
            </div>

            {!readOnly && (
              <div className="slot-row__step">
                <button
                  type="button"
                  className="slot-step"
                  aria-label={t('Убрать клетку {level} уровня', { level })}
                  onClick={() => update(level, { max: slot.max - 1 })}
                >
                  −
                </button>
                <button
                  type="button"
                  className="slot-step"
                  aria-label={t('Добавить клетку {level} уровня', { level })}
                  onClick={() => update(level, { max: slot.max + 1 })}
                >
                  +
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
