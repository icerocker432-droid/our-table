import { useCallback, useEffect, useState } from 'react';
import type { CSSProperties, ChangeEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { CompendiumInfo } from '../components/CompendiumInfo';
import { LevelUpDialog } from '../components/LevelUpDialog';
import { fileToPortrait, hueOf, initialsOf } from '../portrait';
import { CompendiumPicker } from '../components/CompendiumPicker';
import { SheetCombat } from '../components/SheetCombat';
import { SheetValueEditor } from '../components/SheetValueEditor';
import type { EditorValues } from '../components/SheetValueEditor';
import { ConditionTracker, DeathSaveTracker, SpellSlotTracker } from '../components/SheetTrackers';
import { useLongPress } from '../hooks';
import { useT } from '../i18n';
import { newLocalId } from '../id';
import { useSessionChannel } from '../realtime';
import { loadDicePreferences } from '../dice-preferences';
import { castingAbility } from '../sheet-compendium';
import { itemKindOf, itemPriceOf, itemWeightOf, normalizeName, spellLevelOf } from '../sheet-picker';
import { useAuth } from '../store';
import { useToast } from '../toast';
import { Badge, Button, SelectField, Spinner, TextArea, TextField } from '../ui';
import type {
  AbilityKey,
  Character,
  CharacterSheet,
  CompendiumSummary,
  DeathSaves,
  FeatureEntry,
  InventoryItem,
  RollResult,
  SessionSummary,
  SpellEntry,
  SpellSlot,
} from '../types';
import { ABILITY_LABELS, SKILLS, abilityMod, emptySheet, formatMod } from '../types';

const ABILITY_KEYS: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

type SheetCharacter = Character & { sheet: CharacterSheet };

interface LocalRoll {
  id: string;
  label: string;
  total: number;
}

/** Numeric input that only commits a valid, clamped value on blur or Enter. */
function NumField({
  value,
  onChange,
  ariaLabel,
  min,
  max,
  className = 'mini-input',
  disabled,
  style,
}: {
  value: number;
  onChange: (value: number) => void;
  ariaLabel: string;
  min?: number;
  max?: number;
  className?: string;
  disabled?: boolean;
  style?: CSSProperties;
}) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = () => {
    const parsed = Number.parseInt(draft, 10);
    if (!Number.isFinite(parsed)) {
      setDraft(String(value));
      return;
    }
    const next = Math.min(max ?? Number.POSITIVE_INFINITY, Math.max(min ?? Number.NEGATIVE_INFINITY, parsed));
    setDraft(String(next));
    if (next !== value) onChange(next);
  };

  return (
    <input
      className={className}
      style={style}
      inputMode="numeric"
      value={draft}
      aria-label={ariaLabel}
      disabled={disabled}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
}

/** Proficiency button: 0 → 1 → 2 → 0. */
function ProfButton({
  level,
  max = 2,
  disabled,
  onCycle,
  label,
}: {
  level: number;
  max?: number;
  disabled: boolean;
  onCycle: () => void;
  label: string;
}) {
  const t = useT();
  const title = level === 2 ? t('Экспертиза') : level === 1 ? t('Владение') : t('Нет владения');
  const tone = level === 2 ? ' is-expert' : level === 1 ? ' is-prof' : '';
  return (
    <button
      type="button"
      className={`skill-row__prof${tone}`}
      onClick={onCycle}
      disabled={disabled}
      aria-label={`${label}: ${title}`}
      title={t('{title} — нажмите, чтобы изменить', { title })}
    >
      {level === 2 ? t('Э') : level === 1 ? t('В') : max === 1 ? '' : ''}
    </button>
  );
}

function SkillRow({
  label,
  bonus,
  prof,
  maxProf,
  disabled,
  onCycle,
  onRoll,
}: {
  label: string;
  bonus: number;
  prof: number;
  maxProf?: number;
  disabled: boolean;
  onCycle: () => void;
  onRoll?: () => void;
}) {
  const t = useT();
  const labelText = t(label);
  return (
    <div className="skill-row">
      <ProfButton
        level={prof}
        max={maxProf}
        disabled={disabled}
        onCycle={onCycle}
        label={labelText}
      />
      {onRoll ? (
        <button
          type="button"
          className="skill-row__name"
          onClick={onRoll}
          title={t('Бросить проверку')}
        >
          {labelText}
        </button>
      ) : (
        <span className="skill-row__name">{labelText}</span>
      )}
      <span className="skill-row__bonus">{formatMod(bonus)}</span>
    </div>
  );
}

function normalizeSheet(raw: Partial<CharacterSheet> | null | undefined): CharacterSheet {
  const base = emptySheet();
  if (!raw) return base;
  return {
    ...base,
    ...raw,
    abilities: { ...base.abilities, ...(raw.abilities ?? {}) },
    saveProf: { ...base.saveProf, ...(raw.saveProf ?? {}) },
    skillProf: { ...(raw.skillProf ?? {}) },
    coins: { ...base.coins, ...(raw.coins ?? {}) },
    spellSlots: Object.fromEntries(
      Object.entries(raw.spellSlots ?? {}).map(([level, slot]) => [
        level,
        {
          max: Math.max(0, Number(slot?.max ?? 0) || 0),
          used: Math.max(0, Number(slot?.used ?? 0) || 0),
        },
      ]),
    ),
    conditions: Array.isArray(raw.conditions)
      ? raw.conditions.filter((condition): condition is string => typeof condition === 'string')
      : [],
    deathSaves: {
      success: Math.min(3, Math.max(0, Number(raw.deathSaves?.success ?? 0) || 0)),
      failure: Math.min(3, Math.max(0, Number(raw.deathSaves?.failure ?? 0) || 0)),
    },
    inventory: Array.isArray(raw.inventory)
      ? raw.inventory.map((row: Partial<InventoryItem>) => ({
          id: String(row?.id ?? ''),
          name: String(row?.name ?? ''),
          qty: Math.max(0, Number(row?.qty ?? 0) || 0),
          weight: Math.max(0, Number(row?.weight ?? 0) || 0),
          price: Math.max(0, Number(row?.price ?? 0) || 0),
          proficient: row?.proficient !== false,
          notes: String(row?.notes ?? ''),
        }))
      : [],
    spells: Array.isArray(raw.spells) ? raw.spells : [],
    features: Array.isArray(raw.features) ? raw.features : [],
  };
}

function modFormula(mod: number): string {
  return mod === 0 ? '1d20' : `1d20${mod > 0 ? '+' : ''}${mod}`;
}

export default function CharacterSheetPage() {
  const { id = '' } = useParams<{ id: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { notify } = useToast();
  const t = useT();

  const [character, setCharacter] = useState<SheetCharacter | null>(null);
  const [name, setName] = useState('');
  const [sheet, setSheet] = useState<CharacterSheet>(emptySheet);
  const [selectedSession, setSelectedSession] = useState('');
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [lastRolls, setLastRolls] = useState<LocalRoll[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [levelUpOpen, setLevelUpOpen] = useState(false);
  const [portraitBusy, setPortraitBusy] = useState(false);
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);
  const [picker, setPicker] = useState<'items' | 'spells' | null>(null);
  const [editor, setEditor] = useState<{ kind: 'item' | 'spell'; id: string } | null>(null);

  const { rollDice, updateCharacter } = useSessionChannel(character?.sessionId ?? null, {});

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .character(id)
      .then((data) => {
        if (cancelled) return;
        setCharacter(data);
        setName(data.name);
        setSheet(normalizeSheet(data.sheet));
        setSelectedSession(data.sessionId ?? '');
        setDirty(false);
        setError('');
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : t('Не удалось открыть лист'));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    api
      .sessions()
      .then((data) => {
        if (!cancelled) setSessions(data);
      })
      .catch(() => {
        if (!cancelled) setSessions([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const patch = (updates: Partial<CharacterSheet>) => {
    setSheet((current) => ({ ...current, ...updates }));
    setDirty(true);
  };

  /** Resizes the chosen photo and keeps it in the sheet as a data URL. */
  const onPortraitPicked = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setPortraitBusy(true);
    try {
      const portrait = await fileToPortrait(file);
      patch({ portrait });
      notify(t('Фото добавлено — не забудьте сохранить лист'), 'success');
    } catch {
      notify(t('Не удалось прочитать фото'), 'error');
    } finally {
      setPortraitBusy(false);
    }
  };

  const setAbility = (key: AbilityKey, value: number) => {
    setSheet((current) => {
      const abilities = { ...current.abilities, [key]: value };
      return {
        ...current,
        abilities,
        initiativeBonus: key === 'dex' ? abilityMod(value) : current.initiativeBonus,
      };
    });
    setDirty(true);
  };

  const setLevel = (level: number) => {
    patch({ level, proficiencyBonus: 2 + Math.floor((level - 1) / 4) });
  };

  const cycleSkill = (key: string) => {
    setSheet((current) => {
      const next = { ...current.skillProf };
      const value = ((next[key] ?? 0) + 1) % 3;
      if (value === 0) delete next[key];
      else next[key] = value;
      return { ...current, skillProf: next };
    });
    setDirty(true);
  };

  const toggleSave = (key: AbilityKey) => {
    setSheet((current) => ({
      ...current,
      saveProf: { ...current.saveProf, [key]: !current.saveProf[key] },
    }));
    setDirty(true);
  };

  const roll = useCallback(
    async (formula: string, label: string) => {
      try {
        let rolled: RollResult | undefined;
        if (character?.sessionId) {
          const ack = await rollDice(formula, 'normal', label, !loadDicePreferences().dmRollsVisible);
          if (ack.error) throw new Error(ack.error);
          rolled = ack.roll;
        }
        if (!rolled) rolled = await api.roll(formula);

        setLastRolls((current) =>
          [{ id: newLocalId('roll'), label, total: rolled.total }, ...current].slice(0, 6),
        );
        notify(`${label}: ${rolled.total}`, rolled.natural20 ? 'success' : 'info');
      } catch (caught) {
        notify(caught instanceof Error ? caught.message : t('Не удалось бросить'), 'error');
      }
    },
    [character?.sessionId, rollDice, notify, t],
  );

  const save = async () => {
    if (!character) return;
    setSaving(true);
    try {
      const updated = await api.saveCharacter(character.id, {
        name: name.trim() || character.name,
        sheet,
        sessionId: selectedSession || null,
      });
      setCharacter({ ...character, ...updated, sheet: updated.sheet ?? sheet });
      setName(updated.name);
      setSelectedSession(updated.sessionId ?? '');

      // Keep an open table page in sync; the REST call already persisted the sheet.
      if (updated.sessionId) {
        await updateCharacter(updated.id, sheet, updated.name);
      }

      setDirty(false);
      notify(t('Лист сохранён'), 'success');
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : t('Не удалось сохранить лист'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const discard = async () => {
    if (!dirty || !window.confirm(t('Отменить несохранённые изменения?'))) return;
    setLoading(true);
    try {
      const data = await api.character(id);
      setCharacter(data);
      setName(data.name);
      setSheet(normalizeSheet(data.sheet));
      setSelectedSession(data.sessionId ?? '');
      setDirty(false);
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : t('Не удалось перезагрузить лист'), 'error');
    } finally {
      setLoading(false);
    }
  };

  const duplicate = async () => {
    if (!character) return;
    try {
      const copy = await api.duplicateCharacter(character.id);
      notify(t('Создана копия «{name}»', { name: copy.name }), 'success');
      navigate(`/characters/${copy.id}`);
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : t('Не удалось скопировать'), 'error');
    }
  };

  const remove = async () => {
    if (!character) return;
    if (!window.confirm(t('Удалить «{name}»? Это действие необратимо.', { name: character.name })))
      return;
    try {
      await api.deleteCharacter(character.id);
      notify(t('Персонаж удалён'), 'success');
      navigate('/characters');
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : t('Не удалось удалить'), 'error');
    }
  };

  const addItem = () => {
    const row: InventoryItem = {
      id: newLocalId('item'),
      name: '',
      qty: 1,
      weight: 0,
      price: 0,
      proficient: true,
    };
    setSheet((current) => ({ ...current, inventory: [...current.inventory, row] }));
    setDirty(true);
  };

  const updateItem = (rowId: string, updates: Partial<InventoryItem>) => {
    setSheet((current) => ({
      ...current,
      inventory: current.inventory.map((row) => (row.id === rowId ? { ...row, ...updates } : row)),
    }));
    setDirty(true);
  };

  /** Flips weapon proficiency; an unset value counts as proficient. */
  const toggleItemProficiency = (rowId: string) => {
    const item = sheet.inventory.find((row) => row.id === rowId);
    if (!item) return;
    updateItem(rowId, { proficient: item.proficient === false });
  };

  // Tracker updates arrive as updaters so two taps in one tick cannot lose the
  // first one to a stale `sheet` captured by the row component.
  const setDeathSaves = (update: (current: DeathSaves) => DeathSaves) => {
    setSheet((current) => ({ ...current, deathSaves: update(current.deathSaves) }));
    setDirty(true);
  };
  const setConditions = (update: (current: string[]) => string[]) => {
    setSheet((current) => ({ ...current, conditions: update(current.conditions) }));
    setDirty(true);
  };
  const setSpellSlots = (update: (current: Record<string, SpellSlot>) => Record<string, SpellSlot>) => {
    setSheet((current) => ({ ...current, spellSlots: update(current.spellSlots) }));
    setDirty(true);
  };

  const addSpell = () => {
    const row: SpellEntry = {
      id: newLocalId('spell'),
      name: '',
      level: 0,
      prepared: true,
      notes: '',
    };
    setSheet((current) => ({ ...current, spells: [...current.spells, row] }));
    setDirty(true);
  };

  const updateSpell = (rowId: string, updates: Partial<SpellEntry>) => {
    setSheet((current) => ({
      ...current,
      spells: current.spells.map((row) => (row.id === rowId ? { ...row, ...updates } : row)),
    }));
    setDirty(true);
  };

  /** Fills a sheet row from the picker's light index summary. */
  const pickFromCompendium = (summary: CompendiumSummary) => {
    const key = normalizeName(summary.title);
    if (picker === 'spells') {
      setSheet((current) => {
        if (current.spells.some((row) => normalizeName(row.name) === key)) return current;
        return {
          ...current,
          spells: [
            ...current.spells,
            {
              id: newLocalId('spell'),
              name: summary.title,
              level: spellLevelOf(summary),
              prepared: true,
              notes: '',
              url: summary.url,
            },
          ],
        };
      });
      setDirty(true);
      return;
    }

    const category = summary.category === 'items' ? 'items' : 'equipment';
    const kind = itemKindOf(summary, category);
    setSheet((current) => {
      if (current.inventory.some((row) => normalizeName(row.name) === key)) return current;
      return {
        ...current,
        inventory: [
          ...current.inventory,
          {
            id: newLocalId('item'),
            name: summary.title,
            qty: 1,
            weight: itemWeightOf(summary),
            price: itemPriceOf(summary),
            proficient: /оружи/i.test(kind),
          },
        ],
      };
    });
    setDirty(true);
  };

  const editorItem =
    editor?.kind === 'item' ? sheet.inventory.find((row) => row.id === editor.id) : undefined;
  const editorSpell =
    editor?.kind === 'spell' ? sheet.spells.find((row) => row.id === editor.id) : undefined;

  const editorInitial: EditorValues | null = editorItem
    ? {
        name: editorItem.name,
        qty: editorItem.qty,
        weight: editorItem.weight,
        price: editorItem.price,
        notes: editorItem.notes ?? '',
        proficient: editorItem.proficient !== false,
        level: 0,
        prepared: false,
      }
    : editorSpell
      ? {
          name: editorSpell.name,
          qty: 1,
          weight: 0,
          price: 0,
          notes: editorSpell.notes,
          proficient: false,
          level: editorSpell.level,
          prepared: editorSpell.prepared,
        }
      : null;

  const saveEditor = (values: EditorValues) => {
    if (!editor) return;
    if (editor.kind === 'item') {
      updateItem(editor.id, {
        name: values.name,
        qty: values.qty,
        weight: values.weight,
        price: values.price,
        proficient: values.proficient,
        notes: values.notes,
      });
    } else {
      updateSpell(editor.id, {
        name: values.name,
        level: values.level,
        prepared: values.prepared,
        notes: values.notes,
      });
    }
  };

  const addFeature = () => {
    const row: FeatureEntry = { id: newLocalId('feature'), name: '', text: '' };
    patch({ features: [...sheet.features, row] });
  };

  const updateFeature = (rowId: string, updates: Partial<FeatureEntry>) =>
    patch({
      features: sheet.features.map((row) => (row.id === rowId ? { ...row, ...updates } : row)),
    });

  const updateTraits = (value: string) => patch({ traits: value });

  if (loading) {
    return (
      <main className="page">
        <Spinner label={t('Открываем лист…')} />
      </main>
    );
  }

  if (error || !character) {
    return (
      <main className="page">
        <div className="page-head">
          <div className="page-head__text">
            <span className="eyebrow">{t('Лист персонажа')}</span>
            <h1>{t('Не удалось открыть')}</h1>
          </div>
          <Button variant="ghost" onClick={() => navigate('/characters')}>
            {t('К персонажам')}
          </Button>
        </div>
        <div className="notice">{error || t('Персонаж не найден')}</div>
      </main>
    );
  }

  const readOnly = !character.canEdit;
  const isOwner = character.ownerId === user?.id;

  // Multiclassed sheets show every class with its own level: "Fighter 3 / Wizard 2".
  const multiclassLevels = (sheet.multiclass ?? []).reduce((sum, entry) => sum + entry.level, 0);
  const primaryLevel = Math.max(1, sheet.level - multiclassLevels);
  const classSummary =
    sheet.multiclass && sheet.multiclass.length
      ? [
          `${t(sheet.className || 'Без класса')} ${primaryLevel}`,
          ...sheet.multiclass.map((entry) => `${t(entry.name)} ${entry.level}`),
        ].join(' / ')
      : sheet.className;

  return (
    <main className="page">
      <div className="page-head">
        <div className="sheet-identity">
          <label
            className={`portrait portrait--head${readOnly ? ' is-static' : ''}${portraitBusy ? ' is-busy' : ''}`}
            title={readOnly ? t('Фото меняет владелец') : t('Загрузить фото')}
          >
            {sheet.portrait ? (
              <img src={sheet.portrait} alt={name || character.name} />
            ) : (
              <span className="portrait__initials" style={{ ['--hue' as string]: hueOf(name || character.name) }}>
                {initialsOf(name || character.name)}
              </span>
            )}
            {!readOnly && (
              <>
                <span className="portrait__hint">{t('Фото')}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="visually-hidden"
                  onChange={(event) => void onPortraitPicked(event)}
                />
              </>
            )}
          </label>
          <div className="page-head__text">
            <span className="eyebrow">{t('Лист персонажа')}</span>
            <h1>{name || character.name}</h1>
            <p>
              {[sheet.species, classSummary, sheet.subclass]
                .filter(Boolean)
                .map((part) => t(part))
                .join(' · ') || t('Без класса')}{' '}
              · {t('{level} ур.', { level: sheet.level })}
              {dirty && <span className="faint small"> · {t('есть несохранённые изменения')}</span>}
            </p>
          </div>
        </div>
        <div className="row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
          <Button variant="ghost" onClick={() => navigate('/characters')}>
            {t('К персонажам')}
          </Button>
          {readOnly ? (
            <Badge tone="blue">{t('только чтение')}</Badge>
          ) : (
            <>
              <Button variant="subtle" onClick={() => setLevelUpOpen(true)}>
                {t('Повысить уровень')}
              </Button>
              <Button variant="subtle" onClick={() => void discard()} disabled={!dirty}>
                {t('Сбросить')}
              </Button>
              <Button onClick={() => void save()} loading={saving} disabled={!dirty}>
                {t('Сохранить')}
              </Button>
            </>
          )}
        </div>
      </div>

      {readOnly && (
        <div className="notice notice--info" style={{ marginBottom: '1rem' }}>
          {t(
            'Это лист другого игрока. Вы видите его как участник стола, но менять может только владелец или мастер.',
          )}
        </div>
      )}

      <div className="sheet">
        <div className="sheet__main">
          <section className="card">
            <h2 className="card__title">{t('Личность')}</h2>
            <div className="sheet__identity" style={{ marginTop: '0.7rem' }}>
              <TextField
                label={t('Имя')}
                value={name}
                maxLength={60}
                disabled={readOnly}
                onChange={(event) => {
                  setName(event.target.value);
                  setDirty(true);
                }}
              />
              <TextField
                label={t('Вид')}
                value={sheet.species}
                maxLength={60}
                disabled={readOnly}
                onChange={(event) => patch({ species: event.target.value })}
              />
              <TextField
                label={t('Класс')}
                value={sheet.className}
                maxLength={60}
                disabled={readOnly}
                onChange={(event) => patch({ className: event.target.value })}
              />
              <TextField
                label={t('Подкласс')}
                value={sheet.subclass}
                maxLength={60}
                disabled={readOnly}
                onChange={(event) => patch({ subclass: event.target.value })}
              />
              <TextField
                label={t('Предыстория')}
                value={sheet.background}
                maxLength={60}
                disabled={readOnly}
                onChange={(event) => patch({ background: event.target.value })}
              />
              <TextField
                label={t('Мировоззрение')}
                value={sheet.alignment}
                maxLength={40}
                disabled={readOnly}
                onChange={(event) => patch({ alignment: event.target.value })}
              />
              <label className="field">
                <span className="field__label">{t('Уровень')}</span>
                <NumField
                  className="field__input"
                  min={1}
                  max={20}
                  value={sheet.level}
                  disabled={readOnly}
                  ariaLabel={t('Уровень персонажа')}
                  onChange={setLevel}
                />
              </label>
            </div>
          </section>

          <section className="card">
            <div className="row row--between">
              <h2 className="card__title">{t('Характеристики')}</h2>
              <span className="faint small">
                {t('Бонус мастерства {bonus}', { bonus: formatMod(sheet.proficiencyBonus) })}
              </span>
            </div>

            <div className="sheet__abilities" style={{ marginTop: '0.7rem' }}>
              {ABILITY_KEYS.map((key) => {
                const score = sheet.abilities[key];
                const mod = abilityMod(score);
                return (
                  <div className="ability-box" key={key}>
                    <span className="ability-box__label">{t(ABILITY_LABELS[key])}</span>
                    <NumField
                      min={1}
                      max={30}
                      className=""
                      value={score}
                      disabled={readOnly}
                      ariaLabel={t(ABILITY_LABELS[key])}
                      onChange={(value) => setAbility(key, value)}
                    />
                    <span className="ability-box__mod">{formatMod(mod)}</span>
                    <button
                      type="button"
                      className="ability-box__roll"
                      onClick={() => void roll(modFormula(mod), t(ABILITY_LABELS[key]))}
                    >
                      {t('к20')}
                    </button>
                  </div>
                );
              })}
            </div>

            <h3 className="card__section" style={{ marginTop: '1rem' }}>
              {t('Спасброски')}
            </h3>
            <div className="grid grid--two">
              {ABILITY_KEYS.slice(0, 3).map((key) => (
                <SaveRow
                  key={key}
                  ability={key}
                  sheet={sheet}
                  readOnly={readOnly}
                  onToggle={() => toggleSave(key)}
                  onRoll={() =>
                    void roll(
                      modFormula(
                        abilityMod(sheet.abilities[key]) + (sheet.saveProf[key] ? sheet.proficiencyBonus : 0),
                      ),
                      t('Спасбросок {ability}', { ability: t(ABILITY_LABELS[key]).toLowerCase() }),
                    )
                  }
                />
              ))}
              {ABILITY_KEYS.slice(3).map((key) => (
                <SaveRow
                  key={key}
                  ability={key}
                  sheet={sheet}
                  readOnly={readOnly}
                  onToggle={() => toggleSave(key)}
                  onRoll={() =>
                    void roll(
                      modFormula(
                        abilityMod(sheet.abilities[key]) + (sheet.saveProf[key] ? sheet.proficiencyBonus : 0),
                      ),
                      t('Спасбросок {ability}', { ability: t(ABILITY_LABELS[key]).toLowerCase() }),
                    )
                  }
                />
              ))}
            </div>
          </section>

          <section className="card">
            <div className="row row--between">
              <h2 className="card__title">{t('Навыки')}</h2>
              <span className="faint small">{t('кружок: владение → экспертиза')}</span>
            </div>
            <div style={{ marginTop: '0.6rem' }}>
              {SKILLS.map((skill) => {
                const prof = sheet.skillProf[skill.key] ?? 0;
                const bonus = abilityMod(sheet.abilities[skill.ability]) + prof * sheet.proficiencyBonus;
                return (
                  <SkillRow
                    key={skill.key}
                    label={skill.label}
                    bonus={bonus}
                    prof={prof}
                    disabled={readOnly}
                    onCycle={() => cycleSkill(skill.key)}
                    onRoll={() => void roll(modFormula(bonus), t(skill.label))}
                  />
                );
              })}
            </div>
          </section>

          <SheetCombat
            sheet={sheet}
            readOnly={readOnly}
            onRoll={(formula, label) => void roll(formula, label)}
            onToggleProficiency={toggleItemProficiency}
          />

          <section className="card">
            <div className="row row--between">
              <h2 className="card__title">{t('Снаряжение')}</h2>
              {!readOnly && (
                <Button size="sm" variant="subtle" onClick={() => setPicker('items')}>
                  {t('Добавить')}
                </Button>
              )}
            </div>
            {sheet.inventory.length === 0 ? (
              <p className="faint small" style={{ margin: '0.5rem 0 0' }}>
                {t('Предметы, добыча и всё, что лежит в рюкзаке.')}
              </p>
            ) : (
              <div className="list-editor" style={{ marginTop: '0.6rem' }}>
                {sheet.inventory.map((item) => (
                  <InventoryRow
                    key={item.id}
                    item={item}
                    readOnly={readOnly}
                    onUpdate={(updates) => updateItem(item.id, updates)}
                    onEdit={() => setEditor({ kind: 'item', id: item.id })}
                    onDelete={() =>
                      patch({ inventory: sheet.inventory.filter((row) => row.id !== item.id) })
                    }
                  />
                ))}
              </div>
            )}
          </section>

          <section className="card">
            <div className="row row--between">
              <h2 className="card__title">{t('Заклинания')}</h2>
              <div className="row" style={{ gap: '0.35rem', flexWrap: 'wrap' }}>
                <select
                  className="mini-input spell-ability"
                  value={sheet.spellAbility}
                  disabled={readOnly}
                  aria-label={t('Характеристика заклинаний')}
                  title={t('Характеристика, по которой считаются бросок атаки и СЛ спасброска')}
                  onChange={(event) =>
                    patch({ spellAbility: event.target.value as AbilityKey | '' })
                  }
                >
                  <option value="">
                    {t('авто · {ability}', {
                      ability: t(ABILITY_LABELS[castingAbility(sheet.className)]),
                    })}
                  </option>
                  {ABILITY_KEYS.map((key) => (
                    <option value={key} key={key}>
                      {t(ABILITY_LABELS[key])}
                    </option>
                  ))}
                </select>
                {!readOnly && (
                  <Button size="sm" variant="subtle" onClick={() => setPicker('spells')}>
                    {t('Добавить')}
                  </Button>
                )}
              </div>
            </div>
            {sheet.spells.length === 0 ? (
              <p className="faint small" style={{ margin: '0.5rem 0 0' }}>
                {t('Заговоры и заклинания с уровнем. Отметьте подготовленные.')}
              </p>
            ) : (
              <div className="list-editor" style={{ marginTop: '0.6rem' }}>
                {sheet.spells.map((spell) => (
                  <SpellRow
                    key={spell.id}
                    spell={spell}
                    readOnly={readOnly}
                    onUpdate={(updates) => updateSpell(spell.id, updates)}
                    onEdit={() => setEditor({ kind: 'spell', id: spell.id })}
                    onDelete={() =>
                      patch({ spells: sheet.spells.filter((row) => row.id !== spell.id) })
                    }
                  />
                ))}
              </div>
            )}
          </section>

          <section className="card">
            <div className="row row--between">
              <h2 className="card__title">{t('Умения и особенности')}</h2>
              {!readOnly && (
                <Button size="sm" variant="subtle" onClick={addFeature}>
                  {t('Добавить')}
                </Button>
              )}
            </div>
            {sheet.features.length === 0 ? (
              <p className="faint small" style={{ margin: '0.5rem 0 0' }}>
                {t('Классовые умения, черты и всё, что действует постоянно.')}
              </p>
            ) : (
              <div className="list-editor" style={{ marginTop: '0.6rem' }}>
                {sheet.features.map((feature) => (
                  <div className="list-editor__row list-editor__row--feature" key={feature.id}>
                    <input
                      className="mini-input"
                      placeholder={t('Название')}
                      maxLength={80}
                      value={feature.name}
                      disabled={readOnly}
                      aria-label={t('Название умения')}
                      onChange={(event) => updateFeature(feature.id, { name: event.target.value })}
                    />
                    <input
                      className="mini-input"
                      placeholder={t('Краткое описание')}
                      maxLength={400}
                      value={feature.text}
                      disabled={readOnly}
                      aria-label={t('Описание умения')}
                      onChange={(event) => updateFeature(feature.id, { text: event.target.value })}
                    />
                    {!readOnly && (
                      <Button
                        size="sm"
                        variant="danger"
                        title={t('Удалить умение')}
                        onClick={() =>
                          patch({ features: sheet.features.filter((row) => row.id !== feature.id) })
                        }
                      >
                        ×
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card">
            <h2 className="card__title">{t('Черты')}</h2>
            <p className="faint small" style={{ margin: '0.35rem 0 0' }}>
              {t('Особенности характера, мотивы и всё, что отличает персонажа от других.')}
            </p>
            <TextArea
              className="field"
              style={{ marginTop: '0.5rem' }}
              rows={6}
              maxLength={4000}
              placeholder={t('Черты характера, идеалы, привязанности, слабости…')}
              value={sheet.traits ?? ''}
              disabled={readOnly}
              aria-label={t('Черты характера')}
              onChange={(event) => updateTraits(event.target.value)}
            />
          </section>

          <section className="card">
            <h2 className="card__title">{t('Заметки')}</h2>
            <TextArea
              className="field"
              style={{ marginTop: '0.5rem' }}
              rows={10}
              maxLength={8000}
              placeholder={t('Характер, цели, связи, важные детали…')}
              value={sheet.notes}
              disabled={readOnly}
              aria-label={t('Заметки о персонаже')}
              onChange={(event) => patch({ notes: event.target.value })}
            />
          </section>
        </div>

        <aside className="sheet__side">
          <section className="card">
            <h2 className="card__title">{t('Защита и хиты')}</h2>
            <div className="grid grid--two" style={{ marginTop: '0.6rem' }}>
              <label className="field">
                <span className="field__label">{t('КД')}</span>
                <NumField
                  className="field__input"
                  min={0}
                  max={40}
                  value={sheet.ac}
                  disabled={readOnly}
                  ariaLabel={t('Класс доспеха')}
                  onChange={(value) => patch({ ac: value })}
                />
              </label>
              <label className="field">
                <span className="field__label">{t('Инициатива')}</span>
                <NumField
                  className="field__input"
                  min={-10}
                  max={20}
                  value={sheet.initiativeBonus}
                  disabled={readOnly}
                  ariaLabel={t('Бонус инициативы')}
                  onChange={(value) => patch({ initiativeBonus: value })}
                />
              </label>
              <label className="field">
                <span className="field__label">{t('Скорость, фт')}</span>
                <NumField
                  className="field__input"
                  min={0}
                  max={200}
                  value={sheet.speed}
                  disabled={readOnly}
                  ariaLabel={t('Скорость')}
                  onChange={(value) => patch({ speed: value })}
                />
              </label>
              <label className="field">
                <span className="field__label">{t('Кости хитов')}</span>
                <input
                  className="field__input"
                  maxLength={20}
                  placeholder="1d8"
                  value={sheet.hitDice}
                  disabled={readOnly}
                  aria-label={t('Кости хитов')}
                  onChange={(event) => patch({ hitDice: event.target.value })}
                />
              </label>
            </div>

            <div className="hp-controls" style={{ marginTop: '0.8rem' }}>
              <Button
                size="sm"
                variant="subtle"
                title={t('Получить урон')}
                onClick={() => patch({ hp: Math.max(0, sheet.hp - 1) })}
                disabled={readOnly}
              >
                −
              </Button>
              <div className="hp-big">
                {sheet.hp}
                <span> / {sheet.maxHp}</span>
              </div>
              <Button
                size="sm"
                variant="subtle"
                title={t('Лечение')}
                onClick={() => patch({ hp: Math.min(sheet.maxHp, sheet.hp + 1) })}
                disabled={readOnly}
              >
                +
              </Button>
            </div>

            <div className="grid grid--two" style={{ marginTop: '0.5rem' }}>
              <label className="field">
                <span className="field__label">{t('Текущие хиты')}</span>
                <NumField
                  className="field__input"
                  min={0}
                  max={999}
                  value={sheet.hp}
                  disabled={readOnly}
                  ariaLabel={t('Текущие хиты')}
                  onChange={(value) => patch({ hp: value })}
                />
              </label>
              <label className="field">
                <span className="field__label">{t('Максимум')}</span>
                <NumField
                  className="field__input"
                  min={0}
                  max={999}
                  value={sheet.maxHp}
                  disabled={readOnly}
                  ariaLabel={t('Максимальные хиты')}
                  onChange={(value) =>
                    patch({ maxHp: value, hp: Math.min(sheet.hp || value, value) })
                  }
                />
              </label>
              <label className="field">
                <span className="field__label">{t('Временные')}</span>
                <NumField
                  className="field__input"
                  min={0}
                  max={999}
                  value={sheet.tempHp}
                  disabled={readOnly}
                  ariaLabel={t('Временные хиты')}
                  onChange={(value) => patch({ tempHp: value })}
                />
              </label>
              <label className="field">
                <span className="field__label">{t('Бонус мастерства')}</span>
                <NumField
                  className="field__input"
                  min={0}
                  max={10}
                  value={sheet.proficiencyBonus}
                  disabled={readOnly}
                  ariaLabel={t('Бонус мастерства')}
                  onChange={(value) => patch({ proficiencyBonus: value })}
                />
              </label>
            </div>

            <Button
              variant="ghost"
              size="sm"
              className="btn--block"
              style={{ marginTop: '0.6rem' }}
              onClick={() =>
                void roll(
                  modFormula(sheet.initiativeBonus),
                  t('Инициатива — {name}', { name: name || character.name }),
                )
              }
            >
              {t('Бросить инициативу')}
            </Button>
          </section>

          <section className="card">
            <h2 className="card__title">{t('Активные эффекты')}</h2>

            <h3 className="card__section" style={{ marginTop: '0.5rem' }}>
              {t('Спасброски смерти')}
            </h3>
            <DeathSaveTracker value={sheet.deathSaves} readOnly={readOnly} onChange={setDeathSaves} />

            <h3 className="card__section" style={{ marginTop: '0.9rem' }}>
              {t('Состояния')}
            </h3>
            <ConditionTracker
              conditions={sheet.conditions}
              readOnly={readOnly}
              onChange={setConditions}
            />

            <h3 className="card__section" style={{ marginTop: '0.9rem' }}>
              {t('Клетки заклинаний')}
            </h3>
            <SpellSlotTracker sheet={sheet} readOnly={readOnly} onChange={setSpellSlots} />
          </section>

          <section className="card">
            <h2 className="card__title">{t('Монеты')}</h2>
            <div className="coin-row" style={{ marginTop: '0.6rem' }}>
              {(
                [
                  ['cp', 'мм'],
                  ['sp', 'см'],
                  ['ep', 'эм'],
                  ['gp', 'зм'],
                  ['pp', 'пм'],
                ] as const
              ).map(([key, label]) => (
                <div className="coin" key={key}>
                  <label htmlFor={`coin-${key}`}>{t(label)}</label>
                  <NumField
                    className=""
                    min={0}
                    max={999999}
                    value={sheet.coins[key]}
                    disabled={readOnly}
                    ariaLabel={t('Монеты: {coin}', { coin: t(label) })}
                    onChange={(value) => patch({ coins: { ...sheet.coins, [key]: value } })}
                  />
                </div>
              ))}
            </div>
          </section>

          <section className="card">
            <h2 className="card__title">{t('Стол')}</h2>
            {isOwner ? (
              <SelectField
                label={t('Привязан к столу')}
                value={selectedSession}
                className="field"
                hint={
                  selectedSession
                    ? t('Персонаж виден участникам стола и попадает в отряд.')
                    : t('Без стола лист видите только вы.')
                }
                onChange={(value) => {
                  setSelectedSession(value);
                  setDirty(true);
                }}
              >
                <option value="">{t('Без стола')}</option>
                {sessions.map((session) => (
                  <option value={session.id} key={session.id}>
                    {session.name} · {session.role === 'dm' ? t('мастер') : t('игрок')}
                  </option>
                ))}
              </SelectField>
            ) : (
              <p className="faint small">
                {character.sessionId ? t('Персонаж привязан к общему столу.') : t('Без стола.')}
              </p>
            )}

            {!readOnly && (
              <Button
                className="btn--block"
                style={{ marginTop: '0.6rem' }}
                onClick={() => void save()}
                loading={saving}
                disabled={!dirty}
              >
                {t('Сохранить лист')}
              </Button>
            )}

            {isOwner && (
              <div className="row" style={{ gap: '0.4rem', marginTop: '0.5rem' }}>
                <Button size="sm" variant="subtle" onClick={() => void duplicate()}>
                  {t('Копия')}
                </Button>
                <span style={{ flex: 1 }} />
                <Button size="sm" variant="danger" onClick={() => void remove()}>
                  {t('Удалить')}
                </Button>
              </div>
            )}
          </section>

          {lastRolls.length > 0 && (
            <section className="card">
              <h2 className="card__title">{t('Броски')}</h2>
              <div style={{ marginTop: '0.4rem' }}>
                {lastRolls.map((entry) => (
                  <div className="row row--between" key={entry.id} style={{ padding: '0.15rem 0' }}>
                    <span className="faint small">{entry.label}</span>
                    <strong>{entry.total}</strong>
                  </div>
                ))}
              </div>
            </section>
          )}
        </aside>
      </div>

      <CompendiumPicker
        open={picker !== null}
        mode={picker ?? 'items'}
        sheet={sheet}
        existing={
          picker === 'spells'
            ? sheet.spells.map((spell) => spell.name)
            : sheet.inventory.map((item) => item.name)
        }
        onPick={pickFromCompendium}
        onCustom={() => {
          const mode = picker;
          setPicker(null);
          if (mode === 'spells') addSpell();
          else addItem();
        }}
        onClose={() => setPicker(null)}
      />

      {editor && editorInitial && (
        <SheetValueEditor
          key={`${editor.kind}-${editor.id}`}
          kind={editor.kind}
          initial={editorInitial}
          onSave={saveEditor}
          onClose={() => setEditor(null)}
        />
      )}

      <LevelUpDialog
        open={levelUpOpen}
        sheet={sheet}
        onClose={() => setLevelUpOpen(false)}
        onApply={(updates) => patch(updates)}
      />
    </main>
  );
}

function SaveRow({
  ability,
  sheet,
  readOnly,
  onToggle,
  onRoll,
}: {
  ability: AbilityKey;
  sheet: CharacterSheet;
  readOnly: boolean;
  onToggle: () => void;
  onRoll: () => void;
}) {
  const prof = sheet.saveProf[ability];
  const bonus = abilityMod(sheet.abilities[ability]) + (prof ? sheet.proficiencyBonus : 0);
  return (
    <SkillRow
      label={ABILITY_LABELS[ability]}
      bonus={bonus}
      prof={prof ? 1 : 0}
      maxProf={1}
      disabled={readOnly}
      onCycle={onToggle}
      onRoll={onRoll}
    />
  );
}

/**
 * One inventory row. The whole row opens the value editor on a right click or
 * a 1.5 s press, while the inline fields keep working as before.
 */
function InventoryRow({
  item,
  readOnly,
  onUpdate,
  onEdit,
  onDelete,
}: {
  item: InventoryItem;
  readOnly: boolean;
  onUpdate: (updates: Partial<InventoryItem>) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const press = useLongPress(onEdit);
  const t = useT();

  return (
    <div className="list-editor__row list-editor__row--item sheet-row" {...press}>
      <label className="field-stack field-stack--name">
        <span className="field-stack__label">{t('Предмет')}</span>
        <input
          className="mini-input"
          placeholder={t('Название')}
          maxLength={80}
          value={item.name}
          disabled={readOnly}
          aria-label={t('Название предмета')}
          onChange={(event) => onUpdate({ name: event.target.value })}
        />
      </label>
      <label className="field-stack">
        <span className="field-stack__label">{t('Кол-во')}</span>
        <NumField
          min={0}
          max={9999}
          value={item.qty}
          disabled={readOnly}
          ariaLabel={t('Количество')}
          onChange={(value) => onUpdate({ qty: value })}
        />
      </label>
      <label className="field-stack">
        <span className="field-stack__label">{t('Вес')}</span>
        <NumField
          min={0}
          max={9999}
          value={item.weight}
          disabled={readOnly}
          ariaLabel={t('Вес')}
          onChange={(value) => onUpdate({ weight: value })}
        />
      </label>
      <label className="field-stack">
        <span className="field-stack__label">{t('Цена')}</span>
        <NumField
          min={0}
          max={9999999}
          value={item.price}
          disabled={readOnly}
          ariaLabel={t('Цена в золотых')}
          onChange={(value) => onUpdate({ price: value })}
        />
      </label>
      <label className="field-stack field-stack--notes">
        <span className="field-stack__label">{t('Заметки')}</span>
        <input
          className="mini-input"
          placeholder={t('заметка')}
          maxLength={120}
          value={item.notes ?? ''}
          disabled={readOnly}
          aria-label={t('Заметка к предмету «{name}»', {
            name: item.name || t('без названия'),
          })}
          onChange={(event) => onUpdate({ notes: event.target.value })}
        />
      </label>
      <CompendiumInfo category="equipment" name={item.name} />
      {!readOnly && (
        <>
          <Button
            size="sm"
            variant="subtle"
            title={t('Изменить предмет (ПКМ или удержание строки)')}
            aria-label={t('Изменить предмет «{name}»', {
              name: item.name || t('без названия'),
            })}
            onClick={onEdit}
          >
            ✎
          </Button>
          <Button size="sm" variant="danger" title={t('Удалить предмет')} onClick={onDelete}>
            ×
          </Button>
        </>
      )}
    </div>
  );
}

/** One spell row, with the same right click / long press editor. */
function SpellRow({
  spell,
  readOnly,
  onUpdate,
  onEdit,
  onDelete,
}: {
  spell: SpellEntry;
  readOnly: boolean;
  onUpdate: (updates: Partial<SpellEntry>) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const press = useLongPress(onEdit);
  const t = useT();

  return (
    <div className="list-editor__row list-editor__row--spell sheet-row" {...press}>
      <NumField
        min={0}
        max={9}
        value={spell.level}
        disabled={readOnly}
        ariaLabel={t('Уровень заклинания')}
        onChange={(value) => onUpdate({ level: value })}
      />
      <input
        className="mini-input"
        placeholder={t('Название')}
        maxLength={80}
        value={spell.name}
        disabled={readOnly}
        aria-label={t('Название заклинания')}
        onChange={(event) => onUpdate({ name: event.target.value })}
      />
      <label
        className="row"
        style={{ gap: '0.25rem', fontSize: '0.72rem' }}
        title={t('Подготовлено')}
      >
        <input
          type="checkbox"
          checked={spell.prepared}
          disabled={readOnly}
          onChange={(event) => onUpdate({ prepared: event.target.checked })}
        />
        {t('подг.')}
      </label>
      <input
        className="mini-input"
        placeholder={t('заметка')}
        maxLength={80}
        value={spell.notes}
        disabled={readOnly}
        aria-label={t('Заметка к заклинанию')}
        onChange={(event) => onUpdate({ notes: event.target.value })}
      />
      <CompendiumInfo category="spells" name={spell.name} />
      {!readOnly && (
        <>
          <Button
            size="sm"
            variant="subtle"
            title={t('Изменить заклинание (ПКМ или удержание строки)')}
            aria-label={t('Изменить заклинание «{name}»', {
              name: spell.name || t('без названия'),
            })}
            onClick={onEdit}
          >
            ✎
          </Button>
          <Button size="sm" variant="danger" title={t('Удалить заклинание')} onClick={onDelete}>
            ×
          </Button>
        </>
      )}
    </div>
  );
}
