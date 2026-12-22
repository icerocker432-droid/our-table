import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { translate, useT } from '../i18n';
import { newLocalId } from '../id';
import { Badge, Button, Modal, SelectField, Spinner } from '../ui';
import type { AbilityKey, CharacterSheet, CompendiumRecord, CompendiumSummary, FeatureEntry } from '../types';
import { ABILITY_LABELS, abilityMod } from '../types';
import {
  averageHp,
  featuresAt,
  grantsAbilityScore,
  grantsEpicBoon,
  hitDieOf,
  proficiencyBonus,
  subclassFeaturesAt,
  SUBCLASS_LEVEL,
  type ClassInfo,
} from '../rules/classes';

const ABILITY_KEYS: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

interface LevelUpDialogProps {
  open: boolean;
  sheet: CharacterSheet;
  onClose: () => void;
  onApply: (patch: Partial<CharacterSheet>) => void;
}

interface ClassChoice {
  key: string;
  name: string;
  ref: string;
  level: number;
  subclass: string;
  primary: boolean;
}

/** Plain text of a feature's HTML, trimmed to a readable snippet. */
function snippet(html: string | undefined, limit = 220): string {
  const text = String(html ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

function cleanTitle(title: string): string {
  return title.replace(/^(?:Уровень|Level)\s*\d+\s*[:.]\s*/i, '').trim();
}

export function LevelUpDialog({ open, sheet, onClose, onApply }: LevelUpDialogProps) {
  const t = useT();
  const [classes, setClasses] = useState<CompendiumSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedKey, setSelectedKey] = useState('');
  const [newClassSlug, setNewClassSlug] = useState('');
  const [info, setInfo] = useState<ClassInfo | null>(null);
  const [infoLoading, setInfoLoading] = useState(false);
  const [hpMode, setHpMode] = useState<'average' | 'roll' | 'manual'>('average');
  const [hpInput, setHpInput] = useState(0);
  const [rollValue, setRollValue] = useState(1);
  const [picked, setPicked] = useState<string[]>([]);
  const [subclassCode, setSubclassCode] = useState('');
  const [asiMode, setAsiMode] = useState<'none' | 'plus2' | 'plus1plus1' | 'feat'>('none');
  const [asiA, setAsiA] = useState<AbilityKey>('str');
  const [asiB, setAsiB] = useState<AbilityKey>('dex');
  const [featSlug, setFeatSlug] = useState('');
  const [feats, setFeats] = useState<CompendiumSummary[]>([]);
  const [featRecord, setFeatRecord] = useState<CompendiumRecord | null>(null);

  const multiclassLevels = useMemo(
    () => (sheet.multiclass ?? []).reduce((sum, entry) => sum + entry.level, 0),
    [sheet.multiclass],
  );
  const primaryLevel = Math.max(1, sheet.level - multiclassLevels);

  const choices: ClassChoice[] = useMemo(
    () => [
      {
        key: 'primary',
        name: sheet.className || t('Без класса'),
        ref: sheet.classRef,
        level: primaryLevel,
        subclass: sheet.subclass,
        primary: true,
      },
      ...(sheet.multiclass ?? []).map((entry) => ({
        key: `mc-${entry.ref}`,
        name: entry.name,
        ref: entry.ref,
        level: entry.level,
        subclass: entry.subclass,
        primary: false,
      })),
    ],
    [sheet.className, sheet.classRef, sheet.subclass, sheet.multiclass, primaryLevel, t],
  );

  const newClass = !selectedKey || selectedKey === 'new';
  const chosen = choices.find((choice) => choice.key === selectedKey) ?? null;
  const chosenSlug = newClass ? newClassSlug : chosen?.ref ?? '';
  const chosenName = newClass
    ? classes.find((entry) => entry.slug === newClassSlug)?.title ?? ''
    : chosen?.name ?? '';
  const newLevel = (newClass ? 0 : chosen?.level ?? 0) + 1;
  const isNewClass = newClass;

  // Load the class list and the feat list once the dialog opens.
  useEffect(() => {
    if (!open || classes.length) return;
    setLoading(true);
    Promise.all([
      api.compendium('classes', { limit: 200 }).catch(() => ({ items: [] })),
      api.compendium('feats', { limit: 200 }).catch(() => ({ items: [] })),
    ])
      .then(([classList, featList]) => {
        setClasses(classList.items);
        setFeats(featList.items);
      })
      .finally(() => setLoading(false));
  }, [open, classes.length]);

  // Default to the primary class each time the dialog opens.
  useEffect(() => {
    if (!open) return;
    setSelectedKey('primary');
    setNewClassSlug('');
    setHpMode('average');
    setPicked([]);
    setSubclassCode('');
    setAsiMode('none');
    setFeatSlug('');
    setFeatRecord(null);
  }, [open]);

  // Pull the class description so the dialog can show what unlocks at the level.
  useEffect(() => {
    if (!open || !chosenSlug) {
      setInfo(null);
      return;
    }
    let cancelled = false;
    setInfoLoading(true);
    api
      .record('classes', chosenSlug)
      .then((record) => {
        if (cancelled) return;
        setInfo((record?.classInfo ?? null) as unknown as ClassInfo | null);
      })
      .catch(() => {
        if (!cancelled) setInfo(null);
      })
      .finally(() => {
        if (!cancelled) setInfoLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, chosenSlug]);

  useEffect(() => {
    if (!open || !featSlug) {
      setFeatRecord(null);
      return;
    }
    let cancelled = false;
    api
      .record('feats', featSlug)
      .then((record) => {
        if (!cancelled) setFeatRecord(record ?? null);
      })
      .catch(() => {
        if (!cancelled) setFeatRecord(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, featSlug]);

  const die = chosenSlug ? hitDieOf(chosenSlug) : 8;
  const conMod = abilityMod(sheet.abilities.con);
  const fixedHp = averageHp(die, conMod);
  // One roll per dialog: the button shows the number the player would take.
  useEffect(() => {
    if (open) setRollValue(1 + Math.floor(Math.random() * die));
  }, [open, die]);
  const rolledHp = Math.max(1, rollValue + conMod);
  const hpGain = hpMode === 'average' ? fixedHp : hpMode === 'roll' ? rolledHp : Math.max(1, hpInput || 1);

  const levelFeatures = useMemo(() => {
    if (!info) return [] as Array<{ key: string; name: string; text: string }>;
    const fromBase = featuresAt(info, newLevel).map((feature) => ({
      key: `base-${feature.code ?? feature.title}`,
      name: cleanTitle(feature.title),
      text: snippet(feature.html).replace(/^(?:Уровень|Level)\s*\d+\s*[:.]\s*/i, ''),
    }));
    const fromSubclass = subclassFeaturesAt(info, subclassCode || chosen?.subclass || '', newLevel).map(
      (feature) => ({
        key: `sub-${feature.title}`,
        name: cleanTitle(feature.title),
        text: snippet(feature.html).replace(/^(?:Уровень|Level)\s*\d+\s*[:.]\s*/i, ''),
      }),
    );
    return [...fromBase, ...fromSubclass];
  }, [info, newLevel, subclassCode, chosen?.subclass]);

  // Feature checkboxes start ticked: the defaults are the sensible ones.
  useEffect(() => {
    setPicked(levelFeatures.map((feature) => feature.key));
  }, [levelFeatures]);

  const needsSubclass =
    newLevel === SUBCLASS_LEVEL && !(chosen?.subclass || '') && (info?.subclasses?.length ?? 0) > 0;
  const needsAsi = grantsAbilityScore(newLevel);
  const needsBoon = grantsEpicBoon(newLevel);
  const nextProf = proficiencyBonus(sheet.level + 1);
  const profChanges = nextProf !== sheet.proficiencyBonus;

  const canApply = Boolean(chosenSlug) && !loading;

  const apply = () => {
    const features: FeatureEntry[] = levelFeatures
      .filter((feature) => picked.includes(feature.key))
      .map((feature) => ({
        id: newLocalId(),
        name: feature.name,
        text: feature.text,
      }));

    if (asiMode === 'feat' && featRecord) {
      features.push({
        id: newLocalId(),
        name: String(featRecord.title ?? ''),
        text: snippet(String(featRecord.descriptionHtml ?? ''), 400),
      });
    }

    const abilities = { ...sheet.abilities };
    if (asiMode === 'plus2') abilities[asiA] = Math.min(30, abilities[asiA] + 2);
    if (asiMode === 'plus1plus1') {
      abilities[asiA] = Math.min(30, abilities[asiA] + 1);
      abilities[asiB] = Math.min(30, abilities[asiB] + 1);
    }

    const patch: Partial<CharacterSheet> = {
      level: sheet.level + 1,
      proficiencyBonus: nextProf,
      maxHp: sheet.maxHp + hpGain,
      hp: sheet.hp + hpGain,
      features: [...(sheet.features ?? []), ...features],
    };

    if (Object.keys(abilities).some((key) => abilities[key as AbilityKey] !== sheet.abilities[key as AbilityKey])) {
      patch.abilities = abilities;
    }

    if (needsSubclass && subclassCode) {
      const subclassName = subclasses.find((entry) => entry.code === subclassCode)?.name ?? subclassCode;
      if (isNewClass) {
        patch.multiclass = [
          ...(sheet.multiclass ?? []),
          { name: chosenName, ref: chosenSlug, level: 1, subclass: subclassName },
        ];
      } else if (chosen?.primary) {
        patch.subclass = subclassName;
      } else {
        patch.multiclass = (sheet.multiclass ?? []).map((entry) =>
          entry.ref === chosenSlug ? { ...entry, subclass: subclassName } : entry,
        );
      }
    } else if (isNewClass) {
      patch.multiclass = [
        ...(sheet.multiclass ?? []),
        { name: chosenName, ref: chosenSlug, level: 1, subclass: '' },
      ];
    } else if (chosen && !chosen.primary) {
      patch.multiclass = (sheet.multiclass ?? []).map((entry) =>
        entry.ref === chosenSlug ? { ...entry, level: entry.level + 1 } : entry,
      );
    }

    onApply(patch);
    onClose();
  };

  const subclasses = info?.subclasses ?? [];
  const needsFeatList = asiMode === 'feat' || needsBoon;

  return (
    <Modal
      open={open}
      title={t('Повышение уровня')}
      onClose={onClose}
      footer={
        <div className="row" style={{ gap: '0.5rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <Button variant="ghost" onClick={onClose}>
            {t('Отмена')}
          </Button>
          <Button onClick={apply} disabled={!canApply}>
            {t('Повысить до {level} ур.', { level: sheet.level + 1 })}
          </Button>
        </div>
      }
    >
      {loading ? (
        <Spinner label={t('Загружаем классы…')} />
      ) : (
        <div className="stack levelup">
          <div className="levelup__summary">
            <Badge tone="gold">{t('{level} ур.', { level: sheet.level })}</Badge>
            <span className="faint">→</span>
            <Badge tone="green">{t('{level} ур.', { level: sheet.level + 1 })}</Badge>
            {profChanges && (
              <span className="levelup__note">
                {t('Бонус мастерства {from} → {to}', {
                  from: `+${sheet.proficiencyBonus}`,
                  to: `+${nextProf}`,
                })}
              </span>
            )}
          </div>

          <section className="levelup__block">
            <h3 className="levelup__title">{t('Класс')}</h3>
            <div className="levelup__choices">
              {choices.map((choice) => (
                <label
                  key={choice.key}
                  className={`levelup__choice${selectedKey === choice.key ? ' is-active' : ''}`}
                >
                  <input
                    type="radio"
                    name="levelup-class"
                    checked={selectedKey === choice.key}
                    onChange={() => setSelectedKey(choice.key)}
                  />
                  <span>
                    {t(choice.name)} · {t('{level} ур.', { level: choice.level })} →{' '}
                    {t('{level} ур.', { level: choice.level + 1 })}
                  </span>
                </label>
              ))}
              <label className={`levelup__choice${selectedKey === 'new' ? ' is-active' : ''}`}>
                <input
                  type="radio"
                  name="levelup-class"
                  checked={selectedKey === 'new'}
                  onChange={() => setSelectedKey('new')}
                />
                <span>{t('Новый класс (мультикласс)')}</span>
              </label>
            </div>
            {isNewClass && (
              <SelectField
                label={t('Какой класс добавить')}
                value={newClassSlug}
                onChange={(value) => setNewClassSlug(value)}
              >
                <option value="">{t('Выберите класс')}</option>
                {classes
                  .filter((entry) => !choices.some((choice) => choice.ref === entry.slug))
                  .map((entry) => (
                    <option value={entry.slug} key={entry.slug}>
                      {translate(entry.title)}
                    </option>
                  ))}
              </SelectField>
            )}
          </section>

          <section className="levelup__block">
            <h3 className="levelup__title">{t('Хиты')}</h3>
            <div className="row" style={{ gap: '0.4rem', flexWrap: 'wrap' }}>
              <Button
                size="sm"
                variant={hpMode === 'average' ? 'primary' : 'ghost'}
                onClick={() => setHpMode('average')}
              >
                {t('Среднее: {hp}', { hp: fixedHp })}
              </Button>
              <Button
                size="sm"
                variant={hpMode === 'roll' ? 'primary' : 'ghost'}
                onClick={() => setHpMode('roll')}
              >
                {t('Бросок к{die}: {hp}', { die, hp: rolledHp })}
              </Button>
              <Button
                size="sm"
                variant={hpMode === 'manual' ? 'primary' : 'ghost'}
                onClick={() => setHpMode('manual')}
              >
                {t('Вручную')}
              </Button>
              {hpMode === 'manual' && (
                <input
                  className="mini-input levelup__hp"
                  type="number"
                  min={1}
                  value={hpInput}
                  aria-label={t('Прибавка хитов')}
                  onChange={(event) => setHpInput(Number(event.target.value) || 0)}
                />
              )}
              <span className="faint small">
                {t('к{die} + {bonus} от Телосложения', { die, bonus: conMod })}
              </span>
            </div>
          </section>

          <section className="levelup__block">
            <div className="row row--between">
              <h3 className="levelup__title">{t('Что открывается на {level} уровне', { level: newLevel })}</h3>
              {infoLoading && <Spinner label={t('Загружаем…')} />}
            </div>
            {levelFeatures.length === 0 ? (
              <p className="faint small" style={{ margin: 0 }}>
                {t('На этом уровне новых умений класса нет — растут только хиты.')}
              </p>
            ) : (
              <ul className="levelup__features">
                {levelFeatures.map((feature) => (
                  <li key={feature.key}>
                    <label className="levelup__feature">
                      <input
                        type="checkbox"
                        checked={picked.includes(feature.key)}
                        onChange={(event) =>
                          setPicked((current) =>
                            event.target.checked
                              ? [...current, feature.key]
                              : current.filter((key) => key !== feature.key),
                          )
                        }
                      />
                      <span>
                        <strong>{translate(feature.name)}</strong>
                        {feature.text && <span className="levelup__snippet">{translate(feature.text)}</span>}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {needsSubclass && (
            <section className="levelup__block">
              <h3 className="levelup__title">{t('Подкласс')}</h3>
              <SelectField
                label={t('Подкласс выбирается на 3 уровне')}
                value={subclassCode}
                onChange={(value) => setSubclassCode(value)}
              >
                <option value="">{t('Выберите подкласс')}</option>
                {subclasses.map((entry) => (
                  <option value={entry.code} key={entry.code}>
                    {translate(entry.name)}
                  </option>
                ))}
              </SelectField>
            </section>
          )}

          {(needsAsi || needsBoon) && (
            <section className="levelup__block">
              <h3 className="levelup__title">
                {needsBoon ? t('Эпический дар') : t('Улучшение характеристик')}
              </h3>
              <div className="row" style={{ gap: '0.4rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
                <Button
                  size="sm"
                  variant={asiMode === 'plus2' ? 'primary' : 'ghost'}
                  onClick={() => setAsiMode('plus2')}
                >
                  {t('+2 к одной')}
                </Button>
                <Button
                  size="sm"
                  variant={asiMode === 'plus1plus1' ? 'primary' : 'ghost'}
                  onClick={() => setAsiMode('plus1plus1')}
                >
                  {t('+1 к двум')}
                </Button>
                <Button
                  size="sm"
                  variant={asiMode === 'feat' ? 'primary' : 'ghost'}
                  onClick={() => setAsiMode('feat')}
                >
                  {needsBoon ? t('Эпический дар') : t('Черта')}
                </Button>
                <Button size="sm" variant={asiMode === 'none' ? 'primary' : 'ghost'} onClick={() => setAsiMode('none')}>
                  {t('Пропустить')}
                </Button>
              </div>
              {asiMode === 'plus2' && (
                <SelectField label={t('Характеристика')} value={asiA} onChange={(value) => setAsiA(value as AbilityKey)}>
                  {ABILITY_KEYS.map((key) => (
                    <option value={key} key={key}>
                      {t(ABILITY_LABELS[key])} · {sheet.abilities[key]} → {sheet.abilities[key] + 2}
                    </option>
                  ))}
                </SelectField>
              )}
              {asiMode === 'plus1plus1' && (
                <div className="row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
                  <SelectField label={t('Первая')} value={asiA} onChange={(value) => setAsiA(value as AbilityKey)}>
                    {ABILITY_KEYS.map((key) => (
                      <option value={key} key={key}>
                        {t(ABILITY_LABELS[key])}
                      </option>
                    ))}
                  </SelectField>
                  <SelectField label={t('Вторая')} value={asiB} onChange={(value) => setAsiB(value as AbilityKey)}>
                    {ABILITY_KEYS.filter((key) => key !== asiA).map((key) => (
                      <option value={key} key={key}>
                        {t(ABILITY_LABELS[key])}
                      </option>
                    ))}
                  </SelectField>
                </div>
              )}
              {needsFeatList && asiMode === 'feat' && (
                <SelectField label={t('Черта')} value={featSlug} onChange={(value) => setFeatSlug(value)}>
                  <option value="">{t('Выберите черту')}</option>
                  {feats.map((entry) => (
                    <option value={entry.slug} key={entry.slug}>
                      {translate(entry.title)}
                    </option>
                  ))}
                </SelectField>
              )}
            </section>
          )}

          <p className="faint small" style={{ margin: 0 }}>
            {t('Уровень, бонус мастерства, хиты и выбранные умения применятся сразу; не забудьте сохранить лист.')}
          </p>
        </div>
      )}
    </Modal>
  );
}
