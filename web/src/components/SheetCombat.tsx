import { useT } from '../i18n';
import { Button } from '../ui';
import { spellStats, weaponStats, signed } from '../sheet-combat';
import { useSheetProfiles } from '../use-sheet-compendium';
import type { CharacterSheet } from '../types';
import { formatMod } from '../types';

interface CombatRow {
  id: string;
  kind: 'weapon' | 'spell';
  name: string;
  meta: string[];
  attackBonus: number | null;
  damageFormula: string;
  damageType: string;
  versatileDice: string;
  saveDC: number | null;
  proficient: boolean;
  prepared?: boolean;
}

/**
 * Replaces the hand-written «Атаки» list: every weapon in «Снаряжение» and
 * every combat spell in «Заклинания» shows the numbers the compendium and the
 * sheet produce together, with a one-tap attack and damage roll.
 */
export function SheetCombat({
  sheet,
  readOnly,
  onRoll,
  onToggleProficiency,
}: {
  sheet: CharacterSheet;
  readOnly: boolean;
  onRoll: (formula: string, label: string) => void;
  onToggleProficiency: (itemId: string) => void;
}) {
  const t = useT();
  const profiles = useSheetProfiles(sheet);
  const rows: CombatRow[] = [];

  for (const item of sheet.inventory) {
    const profile = profiles.weapons[item.id];
    if (!profile) continue;
    const stats = weaponStats(profile, sheet, item);
    rows.push({
      id: item.id,
      kind: 'weapon',
      name: item.name.trim(),
      meta: [t(stats.abilityLabel), stats.proficient ? t('владение') : t('без владения')],
      attackBonus: stats.attackBonus,
      damageFormula: stats.damageFormula,
      damageType: stats.damageType,
      versatileDice: stats.versatileDice,
      saveDC: null,
      proficient: stats.proficient,
    });
  }

  for (const spell of sheet.spells) {
    const profile = profiles.spells[spell.id];
    if (!profile) continue;
    if (!profile.attack && !profile.save && !profile.damageDice) continue;
    const stats = spellStats(profile, sheet);
    rows.push({
      id: spell.id,
      kind: 'spell',
      name: spell.name.trim(),
      meta: [
        profile.level > 0 ? t('{level} ур.', { level: profile.level }) : t('Заговор'),
        profile.school ? t(profile.school) : '',
      ].filter(Boolean),
      attackBonus: profile.attack ? stats.attackBonus : null,
      damageFormula: stats.damageFormula,
      damageType: stats.damageType,
      versatileDice: '',
      saveDC: stats.saveDC,
      proficient: true,
      prepared: spell.prepared,
    });
  }

  const weaponCount = rows.filter((row) => row.kind === 'weapon').length;
  const spellCount = rows.length - weaponCount;

  return (
    <section className="card">
      <div className="row row--between">
        <h2 className="card__title">{t('Бой')}</h2>
        <span className="faint small">
          {t('Оружие: {weapons} · Заклинания: {spells}', {
            weapons: weaponCount,
            spells: spellCount,
          })}
        </span>
      </div>

      {rows.length === 0 ? (
        <p className="faint small" style={{ margin: '0.5rem 0 0' }}>
          {t(
            'Добавьте оружие в «Снаряжение» или заклинание в «Заклинания» — значения из компендиума и кнопки бросков появятся здесь.',
          )}
        </p>
      ) : (
        <div className="combat-list" style={{ marginTop: '0.6rem' }}>
          {rows.map((row) => (
            <div className="combat-row" key={`${row.kind}-${row.id}`}>
              <div className="combat-row__name">
                <strong>{row.name}</strong>
                <span className="combat-row__meta">
                  {row.meta.map((part) => (
                    <span className="combat-tag" key={part}>
                      {part}
                    </span>
                  ))}
                  {row.kind === 'spell' && row.prepared === false && (
                    <span className="combat-tag combat-tag--off">{t('не подг.')}</span>
                  )}
                </span>
              </div>

              <div className="combat-row__rolls">
                {row.attackBonus !== null && (
                  <Button
                    size="sm"
                    variant="subtle"
                    title={t('Бросок атаки: к20 + модификатор')}
                    onClick={() =>
                      onRoll(formula(row.attackBonus ?? 0), t('{name} — атака', { name: row.name }))
                    }
                  >
                    {t('к20 {bonus}', { bonus: formatMod(row.attackBonus) })}
                  </Button>
                )}

                {row.saveDC !== null && (
                  <span className="combat-chip" title={t('Сложность спасброска против заклинания')}>
                    {t('СЛ {dc}', { dc: row.saveDC })}
                  </span>
                )}

                {row.damageFormula && (
                  <Button
                    size="sm"
                    variant="ghost"
                    title={row.damageType ? t('Урон: {type}', { type: row.damageType }) : t('Урон')}
                    onClick={() =>
                      onRoll(row.damageFormula, t('{name} — урон', { name: row.name }))
                    }
                  >
                    {t('урон {formula}', { formula: row.damageFormula })}
                  </Button>
                )}

                {row.kind === 'weapon' && !readOnly && (
                  <button
                    type="button"
                    className={`combat-chip combat-chip--toggle${row.proficient ? ' is-on' : ''}`}
                    title={t('Владение оружием — влияет на бросок атаки')}
                    onClick={() => onToggleProficiency(row.id)}
                  >
                    {row.proficient ? t('В') : '—'}
                  </button>
                )}
              </div>

              {(row.damageType || row.versatileDice) && (
                <p className="combat-row__note">
                  {[
                    row.damageType ? t(row.damageType) : '',
                    row.versatileDice ? t('двуручно {dice}', { dice: row.versatileDice }) : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      <p className="faint small" style={{ margin: '0.6rem 0 0' }}>
        {t(
          'Бросок атаки учитывает характеристику, бонус мастерства и «+N» в названии. Урон заклинаний — кости из компендиума; модификатор добавляется, только если это указано в описании.',
        )}
      </p>
    </section>
  );
}

function formula(bonus: number): string {
  return bonus === 0 ? '1d20' : `1d20${signed(bonus)}`;
}
