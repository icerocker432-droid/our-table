import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { buildInventory, parseBackgroundGear } from '../background-gear';
import { translate, useT } from '../i18n';
import { newLocalId } from '../id';
import { useMode } from '../mode';
import { useToast } from '../toast';
import { Badge, Button, SelectField, Spinner, TextField } from '../ui';
import type {
  AbilityKey,
  CharacterSheet,
  CompendiumRecord,
  CompendiumSummary,
  FeatureEntry,
  SessionSummary,
} from '../types';
import { ABILITY_LABELS, SKILLS, abilityMod, emptySheet, formatMod } from '../types';
import { CLASS_SAVES, HIT_DIE } from '../rules/classes';
import type { ClassInfo } from '../rules/classes';

const ABILITY_KEYS: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];
const STEPS = ['Личность', 'Класс', 'Характеристики'];
const MAX_FEATURES = 40;
const MAX_FEATS = 12;
const FEATURE_TEXT_LIMIT = 400;
const NOTE_LIMIT = 4000;
/** The list endpoint caps a page at 200 rows, and the feat list is longer. */
const PAGE_LIMIT = 200;


const RU_ABILITY: Record<string, AbilityKey> = {
  Сила: 'str',
  Ловкость: 'dex',
  Телосложение: 'con',
  Интеллект: 'int',
  Мудрость: 'wis',
  Харизма: 'cha',
};


/** A feat picked in the builder; becomes a row in `sheet.features`. */
interface ChosenFeat {
  id: string;
  slug: string;
  title: string;
  text: string;
}

function paramText(item: CompendiumSummary | undefined | null, label: string): string {
  return item?.params?.find((param) => param.label === label)?.text ?? '';
}

/** Reads every page of a category: feats overflow the 200-row page cap. */
async function loadAllSummaries(category: string): Promise<CompendiumSummary[]> {
  const collected: CompendiumSummary[] = [];
  for (let offset = 0; offset < 2000; offset += PAGE_LIMIT) {
    const page = await api.compendium(category, { limit: PAGE_LIMIT, offset });
    collected.push(...page.items);
    if (!page.hasMore || page.items.length === 0) break;
  }
  return collected;
}

/** Feat cards carry their kind in the first unlabelled param. */
function featKind(item: CompendiumSummary): string {
  return item.params?.find((param) => !param.label && param.text)?.text ?? '';
}

/** The longest param is the feat description; the short ones are headers. */
function featDescription(item: CompendiumSummary): string {
  return (item.params ?? []).reduce(
    (longest, param) => (param.text.length > longest.length ? param.text : longest),
    '',
  );
}

/** Origin feats all share one kind, so show their first sentence instead. */
function featHint(item: CompendiumSummary): string {
  const kind = featKind(item);
  if (!kind.toLowerCase().startsWith('черта происхождения')) return kind;
  const description = featDescription(item).replace(/^Вы получаете следующие преимущества:\s*/i, '');
  const stop = description.search(/[.!?]\s/);
  return shorten(stop > 0 ? description.slice(0, stop + 1) : description, 80);
}

/** 16 → "16", 2.5 → "2,5". */
function formatCoins(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace('.', ',');
}

/** "Сила, Ловкость, Харизма" → ability keys. */
function parseAbilityList(text: string): AbilityKey[] {
  const keys: AbilityKey[] = [];
  for (const part of text.split(/[,;/]|\sи\s/)) {
    const key = RU_ABILITY[part.trim()];
    if (key && !keys.includes(key)) keys.push(key);
  }
  return keys;
}

/** "Акробатика и Выступление" → skill keys. */
function parseSkillList(text: string): string[] {
  const keys: string[] = [];
  for (const part of text.split(/[,;/]|\sи\s/)) {
    const label = part.trim().toLowerCase();
    if (!label) continue;
    const skill = SKILLS.find((entry) => entry.label.toLowerCase() === label);
    if (skill && !keys.includes(skill.key)) keys.push(skill.key);
  }
  return keys;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

function stripHtml(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function shorten(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const slice = text.slice(0, limit - 1);
  const cut = slice.lastIndexOf(' ');
  return `${(cut > limit * 0.6 ? slice.slice(0, cut) : slice).trimEnd()}…`;
}

function plainText(html: string | undefined): string {
  return html ? stripHtml(html) : '';
}

/** "Уровень 3: Подкласс" → "Подкласс". */
function cleanTitle(title: string): string {
  return title.replace(/^(?:Уровень|Level)\s*\d+\s*[:.]\s*/i, '').trim();
}

function parseFeet(text: string): number | null {
  const match = /(\d+)\s*фут/i.exec(text);
  if (!match) return null;
  const feet = Number(match[1]);
  return Number.isFinite(feet) ? Math.min(200, Math.max(0, feet)) : null;
}

function speciesSubtitle(item: CompendiumSummary): string {
  return [paramText(item, 'Тип существа'), paramText(item, 'Скорость')].filter(Boolean).join(' · ');
}

function backgroundSubtitle(item: CompendiumSummary): string {
  const abilities = paramText(item, 'Характеристики');
  return abilities ? translate('Характеристики: {abilities}', { abilities }) : '';
}

function classSubtitle(item: CompendiumSummary): string {
  return item.titleEn || translate('класс');
}

/** Numeric input that keeps a draft while typing and commits a clamped value on blur. */
function NumberBox({
  value,
  onChange,
  ariaLabel,
  min = -10,
  max = 30,
}: {
  value: number;
  onChange: (value: number) => void;
  ariaLabel: string;
  min?: number;
  max?: number;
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
    const next = Math.min(max, Math.max(min, parsed));
    setDraft(String(next));
    if (next !== value) onChange(next);
  };

  return (
    <input
      className="mini-input"
      style={{ width: '74px' }}
      inputMode="numeric"
      value={draft}
      aria-label={ariaLabel}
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

export default function NewCharacter() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const t = useT();
  const appMode = useMode();
  const [searchParams] = useSearchParams();

  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [creating, setCreating] = useState(false);

  // Each step is its own long page: without this a «Далее» tap keeps the
  // scroll offset and drops the user at the bottom of the next step.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);

  const [speciesList, setSpeciesList] = useState<CompendiumSummary[]>([]);
  const [backgroundList, setBackgroundList] = useState<CompendiumSummary[]>([]);
  const [classList, setClassList] = useState<CompendiumSummary[]>([]);
  const [featList, setFeatList] = useState<CompendiumSummary[]>([]);
  const [equipmentList, setEquipmentList] = useState<CompendiumSummary[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);

  const [name, setName] = useState('');
  const [speciesSlug, setSpeciesSlug] = useState('');
  const [speciesRecord, setSpeciesRecord] = useState<CompendiumRecord | null>(null);
  const [backgroundSlug, setBackgroundSlug] = useState('');
  const [gearChoice, setGearChoice] = useState<'a' | 'b'>('a');
  const [chosenFeats, setChosenFeats] = useState<ChosenFeat[]>([]);
  const [featQuery, setFeatQuery] = useState('');
  const [classSlug, setClassSlug] = useState('');
  const [classRecord, setClassRecord] = useState<CompendiumRecord | null>(null);
  const [classLoading, setClassLoading] = useState(false);
  const [subclassCode, setSubclassCode] = useState('');
  const [level, setLevel] = useState(1);
  const [sessionChoice, setSessionChoice] = useState(searchParams.get('session') ?? '');

  const [mode, setMode] = useState<'array' | 'manual'>('array');
  const [arrayAssign, setArrayAssign] = useState<Record<AbilityKey, number>>({
    str: 15,
    dex: 14,
    con: 13,
    int: 12,
    wis: 10,
    cha: 8,
  });
  const [manual, setManual] = useState<Record<AbilityKey, number>>({
    str: 10,
    dex: 10,
    con: 10,
    int: 10,
    wis: 10,
    cha: 10,
  });

  const [bonusMode, setBonusMode] = useState<'2/1' | '1/1/1'>('2/1');
  const [plus2, setPlus2] = useState<AbilityKey | ''>('');
  const [plus1, setPlus1] = useState<AbilityKey | ''>('');
  const [triple, setTriple] = useState<Array<AbilityKey | ''>>(['', '', '']);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.compendium('species', { limit: 200 }),
      api.compendium('backgrounds', { limit: 200 }),
      api.compendium('classes', { limit: 200 }),
      loadAllSummaries('feats'),
      api.compendium('equipment', { limit: 200 }),
      appMode === 'local' ? Promise.resolve<SessionSummary[]>([]) : api.sessions(),
    ])
      .then(([speciesData, backgroundData, classData, featData, equipmentData, sessionData]) => {
        if (cancelled) return;
        const sortTitle = (items: CompendiumSummary[]) =>
          [...items].sort((a, b) => a.title.localeCompare(b.title, 'ru'));
        setSpeciesList(sortTitle(speciesData.items));
        setBackgroundList(sortTitle(backgroundData.items));
        setClassList(sortTitle(classData.items));
        setFeatList(sortTitle(featData));
        setEquipmentList(equipmentData.items);
        setSessions(sessionData);
        setLoadError('');
      })
      .catch((caught) => {
        if (!cancelled) {
          setLoadError(
            caught instanceof Error ? caught.message : t('Не удалось загрузить справочники'),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!speciesSlug) {
      setSpeciesRecord(null);
      return undefined;
    }
    let cancelled = false;
    api
      .record('species', speciesSlug)
      .then((record) => {
        if (!cancelled) setSpeciesRecord(record);
      })
      .catch(() => {
        if (!cancelled) setSpeciesRecord(null);
      });
    return () => {
      cancelled = true;
    };
  }, [speciesSlug]);

  useEffect(() => {
    setSubclassCode('');
    if (!classSlug) {
      setClassRecord(null);
      return undefined;
    }
    let cancelled = false;
    setClassLoading(true);
    api
      .record('classes', classSlug)
      .then((record) => {
        if (!cancelled) setClassRecord(record);
      })
      .catch(() => {
        if (!cancelled) setClassRecord(null);
      })
      .finally(() => {
        if (!cancelled) setClassLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [classSlug]);

  const speciesItem = useMemo(
    () => speciesList.find((item) => item.slug === speciesSlug),
    [speciesList, speciesSlug],
  );
  const backgroundItem = useMemo(
    () => backgroundList.find((item) => item.slug === backgroundSlug),
    [backgroundList, backgroundSlug],
  );
  const classItem = useMemo(
    () => classList.find((item) => item.slug === classSlug),
    [classList, classSlug],
  );

  const backgroundAbilities = useMemo(
    () => parseAbilityList(paramText(backgroundItem, 'Характеристики')),
    [backgroundItem],
  );

  const backgroundGear = useMemo(
    () => parseBackgroundGear(paramText(backgroundItem, 'Снаряжение')),
    [backgroundItem],
  );

  const gearOption = backgroundGear
    ? gearChoice === 'a'
      ? backgroundGear.a
      : backgroundGear.b
    : null;

  // Resolve printed names once so the preview already shows compendium titles.
  const gearPreview = useMemo(
    () => (gearOption ? buildInventory(gearOption, equipmentList) : []),
    [gearOption, equipmentList],
  );

  const featResults = useMemo(() => {
    const query = featQuery.trim().toLowerCase();
    if (query) {
      return featList.filter((item) => item.title.toLowerCase().includes(query)).slice(0, 20);
    }
    return featList
      .filter((item) => featKind(item).toLowerCase().startsWith('черта происхождения'))
      .slice(0, 40);
  }, [featList, featQuery]);

  useEffect(() => {
    setGearChoice('a');
  }, [backgroundSlug]);

  useEffect(() => {
    setBonusMode('2/1');
    setPlus2(backgroundAbilities[0] ?? '');
    setPlus1(backgroundAbilities[1] ?? '');
    setTriple([backgroundAbilities[0] ?? '', backgroundAbilities[1] ?? '', backgroundAbilities[2] ?? '']);
  }, [backgroundAbilities]);

  const classInfo = (classRecord?.classInfo ?? null) as unknown as ClassInfo | null;
  const subclasses = classInfo?.subclasses ?? [];
  const subclass = subclasses.find((entry) => entry.code === subclassCode) ?? null;

  const speed = useMemo(() => parseFeet(paramText(speciesItem, 'Скорость')) ?? 30, [speciesItem]);
  const hitDie = HIT_DIE[classSlug] ?? 8;
  const saves = CLASS_SAVES[classSlug] ?? [];

  const baseScores = mode === 'array' ? arrayAssign : manual;

  const bonusFor = (key: AbilityKey): number => {
    if (!backgroundAbilities.includes(key)) return 0;
    if (bonusMode === '2/1') {
      if (plus2 === key) return 2;
      if (plus1 === key) return 1;
      return 0;
    }
    return triple.includes(key) ? 1 : 0;
  };

  const scores = useMemo(() => {
    const next = { ...baseScores };
    for (const key of ABILITY_KEYS) next[key] += bonusFor(key);
    return next;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseScores, bonusMode, plus2, plus1, triple, backgroundAbilities]);

  const conMod = abilityMod(scores.con);
  const dexMod = abilityMod(scores.dex);
  const profBonus = 2 + Math.floor((level - 1) / 4);
  const hpPerLevel = Math.max(1, Math.floor(hitDie / 2) + 1 + conMod);
  const maxHp = Math.max(1, hitDie + conMod + (level - 1) * hpPerLevel);
  const ac = 10 + dexMod;

  const assignValue = (key: AbilityKey, value: number) => {
    setArrayAssign((current) => {
      const next = { ...current };
      const holder = ABILITY_KEYS.find((other) => other !== key && current[other] === value);
      if (holder) next[holder] = current[key];
      next[key] = value;
      return next;
    });
  };

  const setManualScore = (key: AbilityKey, value: number) => {
    setManual((current) => ({ ...current, [key]: value }));
  };

  const addFeat = (item: CompendiumSummary) => {
    setChosenFeats((current) => {
      if (current.length >= MAX_FEATS) return current;
      if (current.some((feat) => feat.slug === item.slug)) return current;
      return [
        ...current,
        {
          id: newLocalId('feat'),
          slug: item.slug,
          title: item.title,
          text: shorten(featDescription(item), FEATURE_TEXT_LIMIT),
        },
      ];
    });
    setFeatQuery('');
  };

  const removeFeat = (id: string) =>
    setChosenFeats((current) => current.filter((feat) => feat.id !== id));

  const buildFeatures = (): FeatureEntry[] => {
    const entries: FeatureEntry[] = [];
    const push = (featureName: string, html: string | undefined) => {
      const cleanName = cleanTitle(featureName);
      if (!cleanName || entries.length >= MAX_FEATURES) return;
      // Class feature HTML starts with its own "Уровень N: Название" heading;
      // drop it so the description field does not repeat the name.
      let text = plainText(html).replace(/^(?:Уровень|Level)\s*\d+\s*[:.]\s*/i, '');
      if (text.toLowerCase().startsWith(cleanName.toLowerCase())) {
        text = text.slice(cleanName.length).replace(/^[\s.:—–-]+/, '');
      }
      entries.push({ id: `feature-${entries.length}-${Date.now().toString(36)}`, name: cleanName, text: shorten(text, FEATURE_TEXT_LIMIT) });
    };

    // The scraped species record contains every lineage variant in one flat
    // list (for elf: drow, high elf, wood elf…). Continuation paragraphs have
    // an empty name. First attach those to the preceding trait, then keep only
    // the first variant of each trait so a level-1 sheet does not receive all
    // lineages repeated dozens of times.
    const speciesTraits: Array<{ name: string; html: string }> = [];
    for (const feature of speciesRecord?.features ?? []) {
      const traitName = cleanTitle(feature.name);
      if (traitName) {
        speciesTraits.push({ name: traitName, html: feature.html ?? '' });
      } else if (speciesTraits.length) {
        speciesTraits[speciesTraits.length - 1].html += feature.html ?? '';
      }
    }
    const seenSpeciesTraits = new Set<string>();
    for (const trait of speciesTraits) {
      const key = trait.name.toLocaleLowerCase('ru-RU');
      if (seenSpeciesTraits.has(key)) continue;
      seenSpeciesTraits.add(key);
      push(trait.name, trait.html);
    }

    for (const feature of classInfo?.baseFeatures ?? []) {
      if (feature.level <= level) push(cleanTitle(feature.title), feature.html);
    }

    if (subclass) {
      for (const feature of subclass.features ?? []) {
        if (feature.level <= level) push(cleanTitle(feature.title), feature.html);
      }
    }

    for (const feat of chosenFeats) {
      push(feat.title, feat.text);
    }

    return entries;
  };

  const create = async () => {
    if (!name.trim()) {
      setStep(0);
      notify(t('Введите имя персонажа'), 'error');
      return;
    }
    if (!speciesItem) {
      setStep(0);
      notify(t('Выберите вид'), 'error');
      return;
    }
    if (!backgroundItem) {
      setStep(0);
      notify(t('Выберите предысторию'), 'error');
      return;
    }
    if (!classSlug) {
      setStep(1);
      notify(t('Выберите класс'), 'error');
      return;
    }

    setCreating(true);
    try {
      const sheet: CharacterSheet = emptySheet();
      sheet.species = speciesItem.title;
      sheet.speciesRef = speciesItem.slug;
      sheet.background = backgroundItem.title;
      sheet.backgroundRef = backgroundItem.slug;
      sheet.className = classItem?.title ?? classSlug;
      sheet.classRef = classSlug;
      sheet.subclass = subclass?.name ?? '';
      sheet.level = level;
      sheet.abilities = scores;
      sheet.saveProf = {
        str: saves.includes('str'),
        dex: saves.includes('dex'),
        con: saves.includes('con'),
        int: saves.includes('int'),
        wis: saves.includes('wis'),
        cha: saves.includes('cha'),
      };
      sheet.skillProf = Object.fromEntries(
        parseSkillList(paramText(backgroundItem, 'Навыки')).map((key) => [key, 1]),
      );
      sheet.ac = ac;
      sheet.initiativeBonus = dexMod;
      sheet.speed = speed;
      sheet.proficiencyBonus = profBonus;
      sheet.maxHp = maxHp;
      sheet.hp = maxHp;
      sheet.hitDice = `${level}d${hitDie}`;
      sheet.features = buildFeatures();

      const gear = backgroundGear
        ? gearChoice === 'a'
          ? backgroundGear.a
          : backgroundGear.b
        : null;
      if (gear) {
        sheet.inventory = buildInventory(gear, equipmentList);
        sheet.coins = { ...sheet.coins, gp: gear.coins };
      }

      const flavor = backgroundItem.params.find((param) => !param.label)?.text ?? '';
      sheet.notes = shorten(flavor ? t('Предыстория: {text}', { text: flavor }) : '', NOTE_LIMIT);

      const created = await api.createCharacter({
        name: name.trim(),
        sessionId: sessionChoice || null,
        sheet,
      });
      notify(t('{name} готов к приключениям', { name: created.name }), 'success');
      // Replace the constructor entry: pressing Back on the new sheet should
      // return to the character list, not to a half-filled wizard.
      navigate(`/characters/${created.id}`, { replace: true });
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : t('Не удалось создать персонажа'), 'error');
    } finally {
      setCreating(false);
    }
  };

  const stepsDone = [Boolean(name.trim() && speciesItem && backgroundItem), Boolean(classSlug), true];

  const goNext = () => {
    if (step === 0) {
      if (!name.trim()) return notify(t('Введите имя персонажа'), 'error');
      if (!speciesItem) return notify(t('Выберите вид'), 'error');
      if (!backgroundItem) return notify(t('Выберите предысторию'), 'error');
    }
    if (step === 1 && !classSlug) return notify(t('Выберите класс'), 'error');
    setStep(Math.min(STEPS.length - 1, step + 1));
  };

  if (loading) {
    return (
      <main className="page">
        <Spinner label={t('Загружаем виды, классы и предыстории…')} />
      </main>
    );
  }

  return (
    <main className="page">
      <div className="page-head">
        <div className="page-head__text">
          <Link to="/characters" className="small">
            ← {t('Персонажи')}
          </Link>
          <h1 style={{ marginTop: '0.25rem' }}>{t('Новый персонаж')}</h1>
          <p>
            {t(
              'Вид, класс и характеристики берутся из компендиума 2024 года. Всё остальное можно поправить в листе после создания.',
            )}
          </p>
        </div>
      </div>

      {loadError ? (
        <div className="notice">{loadError}</div>
      ) : (
        <div className="sheet">
          <div className="sheet__main">
            <div className="builder-steps" role="tablist" aria-label={t('Шаги создания персонажа')}>
              {STEPS.map((label, index) => (
                <button
                  type="button"
                  key={label}
                  role="tab"
                  aria-selected={index === step}
                  className={`builder-step${index === step ? ' is-active' : ''}${
                    stepsDone[index] && index !== step ? ' is-done' : ''
                  }`}
                  onClick={() => setStep(index)}
                >
                  <span className="builder-step__num">{index + 1}</span>
                  {t(label)}
                </button>
              ))}
            </div>

            {step === 0 && (
              <div className="stack">
                <section className="card">
                  <h2 className="card__title">{t('Как зовут героя')}</h2>
                  <TextField
                    label={t('Имя персонажа')}
                    value={name}
                    maxLength={60}
                    placeholder={t('Например, Ильвена Тень Листа')}
                    className="field"
                    style={{ maxWidth: '420px' }}
                    onChange={(event) => setName(event.target.value)}
                  />
                </section>

                <section className="card">
                  <div className="row row--between">
                    <h2 className="card__title">{t('Вид')}</h2>
                    <span className="faint small">
                      {t('{n} вариантов', { n: speciesList.length })}
                    </span>
                  </div>
                  <div className="pick-grid" style={{ marginTop: '0.7rem' }}>
                    {speciesList.map((item) => (
                      <button
                        type="button"
                        key={item.slug}
                        className={`pick${item.slug === speciesSlug ? ' is-active' : ''}`}
                        aria-pressed={item.slug === speciesSlug}
                        onClick={() => setSpeciesSlug(item.slug)}
                      >
                        <span className="pick__title">{item.title}</span>
                        <span className="pick__sub">{speciesSubtitle(item) || item.titleEn}</span>
                      </button>
                    ))}
                  </div>
                </section>

                <section className="card">
                  <div className="row row--between">
                    <h2 className="card__title">{t('Предыстория')}</h2>
                    <span className="faint small">
                      {t('{n} вариантов', { n: backgroundList.length })}
                    </span>
                  </div>
                  <div className="pick-grid" style={{ marginTop: '0.7rem' }}>
                    {backgroundList.map((item) => (
                      <button
                        type="button"
                        key={item.slug}
                        className={`pick${item.slug === backgroundSlug ? ' is-active' : ''}`}
                        aria-pressed={item.slug === backgroundSlug}
                        onClick={() => setBackgroundSlug(item.slug)}
                      >
                        <span className="pick__title">{item.title}</span>
                        <span className="pick__sub">{backgroundSubtitle(item)}</span>
                      </button>
                    ))}
                  </div>

                  {backgroundGear && (
                    <div style={{ marginTop: '0.9rem' }}>
                      <div className="row row--between">
                        <span className="field__label">{t('Снаряжение предыстории')}</span>
                        <span className="faint small">{t('попадёт в инвентарь')}</span>
                      </div>
                      <div
                        className="row"
                        style={{ gap: '0.4rem', marginTop: '0.4rem', flexWrap: 'wrap' }}
                      >
                        <button
                          type="button"
                          className={`chip${gearChoice === 'a' ? ' is-active' : ''}`}
                          aria-pressed={gearChoice === 'a'}
                          onClick={() => setGearChoice('a')}
                        >
                          {t('Вариант А')}
                        </button>
                        <button
                          type="button"
                          className={`chip${gearChoice === 'b' ? ' is-active' : ''}`}
                          aria-pressed={gearChoice === 'b'}
                          onClick={() => setGearChoice('b')}
                        >
                          {t('Вариант Б · {amount} ЗМ', {
                            amount: formatCoins(backgroundGear.b.coins),
                          })}
                        </button>
                      </div>
                      <p className="small" style={{ margin: '0.5rem 0 0' }}>
                        {gearPreview.length === 0
                          ? t('Только монеты.')
                          : gearPreview.map((item) => `${item.qty} × ${item.name}`).join(', ')}
                        {gearOption && gearOption.coins > 0
                          ? `${gearPreview.length > 0 ? ' · ' : ''}${t('{amount} ЗМ', {
                              amount: formatCoins(gearOption.coins),
                            })}`
                          : ''}
                      </p>
                    </div>
                  )}
                </section>

                <section className="card">
                  <div className="row row--between">
                    <h2 className="card__title">{t('Черты')}</h2>
                    <span className="faint small">
                      {chosenFeats.length > 0
                        ? t('{n} выбрано', { n: chosenFeats.length })
                        : t('по желанию')}
                    </span>
                  </div>
                  <p className="faint small" style={{ margin: '0.35rem 0 0.65rem' }}>
                    {t(
                      'Предыстория больше не выдаёт черту автоматически. Выберите её здесь — она попадёт в «Умения и особенности» листа.',
                    )}
                  </p>

                  {chosenFeats.length > 0 && (
                    <div
                      className="row"
                      style={{ gap: '0.35rem', flexWrap: 'wrap', marginBottom: '0.7rem' }}
                    >
                      {chosenFeats.map((feat) => (
                        <button
                          type="button"
                          key={feat.id}
                          className="chip is-active"
                          title={t('Убрать черту')}
                          onClick={() => removeFeat(feat.id)}
                        >
                          {feat.title} ×
                        </button>
                      ))}
                    </div>
                  )}

                  <TextField
                    label={t('Найти черту')}
                    value={featQuery}
                    maxLength={60}
                    placeholder={t('Например, Бдительный')}
                    className="field"
                    style={{ maxWidth: '420px' }}
                    onChange={(event) => setFeatQuery(event.target.value)}
                  />

                  <div className="pick-grid" style={{ marginTop: '0.7rem' }}>
                    {featResults.map((item) => {
                      const picked = chosenFeats.some((feat) => feat.slug === item.slug);
                      return (
                        <button
                          type="button"
                          key={item.slug}
                          className={`pick${picked ? ' is-active' : ''}`}
                          aria-pressed={picked}
                          onClick={() => {
                            if (!picked) addFeat(item);
                          }}
                        >
                          <span className="pick__title">{item.title}</span>
                          <span className="pick__sub">
                            {picked ? t('уже добавлена') : featHint(item)}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {featResults.length === 0 && (
                    <p className="faint small" style={{ margin: '0.6rem 0 0' }}>
                      {t('Ничего не нашлось — попробуйте другое название.')}
                    </p>
                  )}
                </section>
              </div>
            )}

            {step === 1 && (
              <div className="stack">
                <section className="card">
                  <div className="row row--between">
                    <h2 className="card__title">{t('Класс')}</h2>
                    <span className="faint small">
                      {t('{n} классов', { n: classList.length })}
                    </span>
                  </div>
                  <div className="pick-grid" style={{ marginTop: '0.7rem' }}>
                    {classList.map((item) => (
                      <button
                        type="button"
                        key={item.slug}
                        className={`pick${item.slug === classSlug ? ' is-active' : ''}`}
                        aria-pressed={item.slug === classSlug}
                        onClick={() => setClassSlug(item.slug)}
                      >
                        <span className="pick__title">{item.title}</span>
                        <span className="pick__sub">{classSubtitle(item)}</span>
                      </button>
                    ))}
                  </div>
                </section>

                <section className="card">
                  <div className="row row--between">
                    <h2 className="card__title">{t('Подкласс')}</h2>
                    {classLoading && <span className="faint small">{t('Загружаем…')}</span>}
                  </div>
                  {!classSlug ? (
                    <p className="faint small" style={{ margin: '0.5rem 0 0' }}>
                      {t('Сначала выберите класс.')}
                    </p>
                  ) : subclasses.length === 0 ? (
                    <p className="faint small" style={{ margin: '0.5rem 0 0' }}>
                      {t('У этого класса нет подклассов в компендиуме.')}
                    </p>
                  ) : (
                    <>
                      <p className="faint small" style={{ margin: '0.35rem 0 0.7rem' }}>
                        {classInfo?.subtitle || t('Подкласс обычно выбирается на 3 уровне.')}
                      </p>
                      <div className="pick-grid">
                        <button
                          type="button"
                          className={`pick${subclassCode === '' ? ' is-active' : ''}`}
                          aria-pressed={subclassCode === ''}
                          onClick={() => setSubclassCode('')}
                        >
                          <span className="pick__title">{t('Без подкласса')}</span>
                          <span className="pick__sub">{t('выбрать позже')}</span>
                        </button>
                        {subclasses.map((item) => (
                          <button
                            type="button"
                            key={item.code}
                            className={`pick${item.code === subclassCode ? ' is-active' : ''}`}
                            aria-pressed={item.code === subclassCode}
                            onClick={() => setSubclassCode(item.code)}
                          >
                            <span className="pick__title">{item.name}</span>
                            <span className="pick__sub">
                              {t('{n} умений', { n: item.features?.length ?? 0 })}
                            </span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </section>

                <section className="card">
                  <h2 className="card__title">{t('Уровень')}</h2>
                  <div className="row" style={{ marginTop: '0.6rem' }}>
                    <SelectField
                      label={t('Уровень персонажа')}
                      value={String(level)}
                      className="field"
                      onChange={(value) => setLevel(Number(value))}
                    >
                      {Array.from({ length: 20 }, (_, index) => index + 1).map((value) => (
                        <option value={value} key={value}>
                          {t('{level} уровень', { level: value })}
                        </option>
                      ))}
                    </SelectField>
                  </div>
                  <p className="faint small" style={{ margin: '0.5rem 0 0' }}>
                    {t('Кость хитов класса: к{hitDie}. Бонус мастерства {bonus}.', {
                      hitDie,
                      bonus: formatMod(profBonus),
                    })}
                  </p>
                </section>
              </div>
            )}

            {step === 2 && (
              <div className="stack">
                <section className="card">
                  <div className="row row--between">
                    <h2 className="card__title">{t('Характеристики')}</h2>
                    <div className="row" style={{ gap: '0.35rem' }}>
                      <button
                        type="button"
                        className={`chip${mode === 'array' ? ' is-active' : ''}`}
                        onClick={() => setMode('array')}
                      >
                        {t('Стандартный набор')}
                      </button>
                      <button
                        type="button"
                        className={`chip${mode === 'manual' ? ' is-active' : ''}`}
                        onClick={() => setMode('manual')}
                      >
                        {t('Вручную')}
                      </button>
                    </div>
                  </div>

                  {mode === 'array' ? (
                    <>
                      <p className="faint small" style={{ margin: '0.5rem 0 0.6rem' }}>
                        {t(
                          'Набор 15, 14, 13, 12, 10, 8. Выберите значение для каждой характеристики — занятые значения меняются местами.',
                        )}
                      </p>
                      <div className="stack" style={{ gap: '0.35rem' }}>
                        {ABILITY_KEYS.map((key) => (
                          <div className="row row--between" key={key}>
                            <span>{t(ABILITY_LABELS[key])}</span>
                            <select
                              className="select-inline"
                              value={arrayAssign[key]}
                              aria-label={t('Значение для характеристики {ability}', {
                                ability: t(ABILITY_LABELS[key]),
                              })}
                              onChange={(event) => assignValue(key, Number(event.target.value))}
                            >
                              {STANDARD_ARRAY.map((value) => (
                                <option value={value} key={value}>
                                  {value}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="faint small" style={{ margin: '0.5rem 0 0.6rem' }}>
                        {t('Свои значения от 3 до 20. Бонусы предыстории добавятся сверху.')}
                      </p>
                      <div className="stack" style={{ gap: '0.35rem' }}>
                        {ABILITY_KEYS.map((key) => (
                          <div className="row row--between" key={key}>
                            <span>{t(ABILITY_LABELS[key])}</span>
                            <NumberBox
                              ariaLabel={t('Характеристика {ability}', {
                                ability: t(ABILITY_LABELS[key]),
                              })}
                              value={manual[key]}
                              min={3}
                              max={20}
                              onChange={(value) => setManualScore(key, value)}
                            />
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </section>

                {backgroundAbilities.length > 0 && (
                  <section className="card">
                    <div className="row row--between">
                      <h2 className="card__title">{t('Бонусы предыстории')}</h2>
                      <div className="row" style={{ gap: '0.35rem' }}>
                        <button
                          type="button"
                          className={`chip${bonusMode === '2/1' ? ' is-active' : ''}`}
                          onClick={() => setBonusMode('2/1')}
                        >
                          {t('+2 и +1')}
                        </button>
                        <button
                          type="button"
                          className={`chip${bonusMode === '1/1/1' ? ' is-active' : ''}`}
                          onClick={() => setBonusMode('1/1/1')}
                        >
                          {t('+1, +1 и +1')}
                        </button>
                      </div>
                    </div>
                    <p className="faint small" style={{ margin: '0.5rem 0 0.6rem' }}>
                      {t('{background} даёт бонусы к характеристикам {abilities}.', {
                        background: backgroundItem?.title ?? '',
                        abilities: backgroundAbilities
                          .map((key) => t(ABILITY_LABELS[key]))
                          .join(', '),
                      })}
                    </p>

                    {bonusMode === '2/1' ? (
                      <div className="row" style={{ gap: '0.75rem' }}>
                        <label className="field">
                          <span className="field__label">+2</span>
                          <select
                            className="select-inline"
                            value={plus2}
                            onChange={(event) => setPlus2(event.target.value as AbilityKey | '')}
                          >
                            {backgroundAbilities.map((key) => (
                              <option value={key} key={key}>
                                {t(ABILITY_LABELS[key])}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="field">
                          <span className="field__label">+1</span>
                          <select
                            className="select-inline"
                            value={plus1}
                            onChange={(event) => setPlus1(event.target.value as AbilityKey | '')}
                          >
                            {backgroundAbilities
                              .filter((key) => key !== plus2)
                              .map((key) => (
                                <option value={key} key={key}>
                                  {t(ABILITY_LABELS[key])}
                                </option>
                              ))}
                          </select>
                        </label>
                      </div>
                    ) : (
                      <div className="row" style={{ gap: '0.75rem' }}>
                        {triple.map((choice, index) => (
                          <label className="field" key={`triple-${index}`}>
                            <span className="field__label">+1</span>
                            <select
                              className="select-inline"
                              value={choice}
                              aria-label={t('Бонус +1 номер {n}', { n: index + 1 })}
                              onChange={(event) =>
                                setTriple((current) => {
                                  const next = [...current];
                                  next[index] = event.target.value as AbilityKey | '';
                                  return next;
                                })
                              }
                            >
                              {backgroundAbilities
                                .filter(
                                  (key) =>
                                    !triple.includes(key) || triple[index] === key,
                                )
                                .map((key) => (
                                  <option value={key} key={key}>
                                    {t(ABILITY_LABELS[key])}
                                  </option>
                                ))}
                            </select>
                          </label>
                        ))}
                      </div>
                    )}

                    {bonusMode === '1/1/1' && new Set(triple.filter(Boolean)).size < 3 && (
                      <p className="faint small" style={{ margin: '0.5rem 0 0' }}>
                        {t('Выберите три разные характеристики.')}
                      </p>
                    )}
                  </section>
                )}
              </div>
            )}

            <div className="row" style={{ gap: '0.5rem', marginTop: '1rem' }}>
              <Button
                variant="ghost"
                onClick={() => setStep(Math.max(0, step - 1))}
                disabled={step === 0}
              >
                {t('Назад')}
              </Button>
              <span style={{ flex: 1 }} />
              {step < STEPS.length - 1 ? (
                <Button onClick={goNext}>{t('Далее')}</Button>
              ) : (
                <Button onClick={() => void create()} loading={creating}>
                  {t('Создать персонажа')}
                </Button>
              )}
            </div>
          </div>

          <aside className="sheet__side">
            <section className="card">
              <h2 className="card__title">{t('Черновик')}</h2>
              <ul className="param-list" style={{ marginTop: '0.65rem' }}>
                <li>
                  <span className="param-list__label">{t('Имя')}</span>
                  <span className="param-list__value">{name.trim() || '—'}</span>
                </li>
                <li>
                  <span className="param-list__label">{t('Вид')}</span>
                  <span className="param-list__value">{speciesItem?.title ?? '—'}</span>
                </li>
                <li>
                  <span className="param-list__label">{t('Класс')}</span>
                  <span className="param-list__value">
                    {classItem?.title ?? '—'}
                    {subclass ? ` · ${subclass.name}` : ''}
                  </span>
                </li>
                <li>
                  <span className="param-list__label">{t('Предыстория')}</span>
                  <span className="param-list__value">{backgroundItem?.title ?? '—'}</span>
                </li>
                <li>
                  <span className="param-list__label">{t('Уровень')}</span>
                  <span className="param-list__value">
                    {t('{level} · бонус мастерства {bonus}', {
                      level,
                      bonus: formatMod(profBonus),
                    })}
                  </span>
                </li>
              </ul>

              <div className="row" style={{ gap: '0.4rem', marginTop: '0.75rem' }}>
                <Badge tone="neutral">{t('КД {ac}', { ac })}</Badge>
                <Badge tone="green">{t('Хиты {hp}', { hp: maxHp })}</Badge>
                <Badge tone="gold">{t('Иниц. {value}', { value: formatMod(dexMod) })}</Badge>
              </div>

              <div className="stack" style={{ gap: '0.25rem', marginTop: '0.75rem' }}>
                {ABILITY_KEYS.map((key) => (
                  <div className="row row--between" key={key}>
                    <span className="faint small">{t(ABILITY_LABELS[key])}</span>
                    <span className="small">
                      <strong>{scores[key]}</strong>{' '}
                      <span className="faint">{formatMod(abilityMod(scores[key]))}</span>
                      {bonusFor(key) > 0 && (
                        <span className="faint">
                          {' '}
                          {t('· +{bonus} предыстория', { bonus: bonusFor(key) })}
                        </span>
                      )}
                    </span>
                  </div>
                ))}
              </div>

              <p className="faint small" style={{ margin: '0.75rem 0 0' }}>
                {t('Кость хитов к{hitDie}, спасброски: {saves}.', {
                  hitDie,
                  saves:
                    saves.length > 0
                      ? saves.map((key) => t(ABILITY_LABELS[key])).join(', ')
                      : '—',
                })}
              </p>
            </section>

            <section className="card">
              <h2 className="card__title">{t('Стол')}</h2>
              {appMode === 'local' ? (
                <p className="muted small" style={{ margin: 0 }}>
                  {t(
                    'Локальный герой не привязан к столу. Когда подключитесь к серверу мастера, отправьте его в отряд кнопкой «В отряд» на странице персонажей.',
                  )}
                </p>
              ) : (
                <SelectField
                  label={t('Привязать к столу')}
                  value={sessionChoice}
                  className="field"
                  hint={
                    sessionChoice
                      ? t('Персонаж сразу появится в отряде стола.')
                      : t('Можно привязать позже в листе персонажа.')
                  }
                  onChange={setSessionChoice}
                >
                  <option value="">{t('Без стола')}</option>
                  {sessions.map((session) => (
                    <option value={session.id} key={session.id}>
                      {session.name} · {session.role === 'dm' ? t('мастер') : t('игрок')}
                    </option>
                  ))}
                </SelectField>
              )}
            </section>
          </aside>
        </div>
      )}
    </main>
  );
}
