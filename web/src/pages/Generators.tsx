import { useEffect, useState } from 'react';
import { api } from '../api';
import { useLang, useT } from '../i18n';
import { useToast } from '../toast';
import { Button, Tabs, TextArea, TextField } from '../ui';
import { FilesLibrary } from '../generators/FilesLibrary';
import { summaries } from '../local/compendium';
import type { CompendiumSummary } from '../types';
import { generateVoiceNames, nameMeaning } from '../translator/engine';
import {
  NAME_CULTURES,
  RANDOM_TABLES,
  TAVERN_FIELDS,
  backgroundText,
  generateBackground,
  generateNames,
  generateNewspaper,
  generateTavern,
  newSeed,
  newspaperText,
  parseCustomTable,
  pick,
  rngFromSeed,
  rollTable,
  tavernText,
  type BackgroundResult,
  type BackgroundContext,
  type NewspaperIssue,
  type Rng,
} from '../generators/engine';

type ToolKey = 'tavern' | 'background' | 'names' | 'newspaper' | 'random' | 'files';
type SaveFn = (name: string, text: string) => Promise<void>;

function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function SaveActions({ name, text, onSave }: { name: string; text: string; onSave: SaveFn }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  return (
    <div className="generator-actions">
      <Button size="sm" variant="ghost" onClick={() => downloadText(name.replace(/\.md$/, '.txt'), text)}>
        {t('Скачать .txt')}
      </Button>
      <Button
        size="sm"
        variant="subtle"
        loading={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await onSave(name, text);
          } finally {
            setBusy(false);
          }
        }}
      >
        {t('Сохранить в Мои файлы')}
      </Button>
    </div>
  );
}

function randomRng(): Rng {
  return rngFromSeed(newSeed());
}

function backgroundContext(row: CompendiumSummary): BackgroundContext {
  const param = (label: string) => row.params?.find((item) => item.label === label)?.text ?? '';
  return {
    id: row.id,
    title: row.title,
    titleEn: row.titleEn,
    characteristics: param('Характеристики'),
    feat: param('Черта'),
    skills: param('Навыки'),
    tools: param('Инструменты'),
  };
}

function TavernGenerator({ onSave }: { onSave: SaveFn }) {
  const t = useT();
  const [doc, setDoc] = useState<Record<string, string>>(() => generateTavern(randomRng()));
  const [locked, setLocked] = useState<string[]>([]);

  const regenerate = () => {
    const rng = randomRng();
    setDoc((current) =>
      Object.fromEntries(TAVERN_FIELDS.map((field) => [field.key, locked.includes(field.key) ? current[field.key] : pick(field.values, rng)])),
    );
  };
  const reroll = (key: string, values: string[]) => {
    const value = pick(values, randomRng());
    setDoc((current) => ({ ...current, [key]: value }));
  };
  const text = tavernText(doc);
  return (
    <section className="generator-panel card" data-tool="tavern">
      <div className="generator-panel__head">
        <div>
          <span className="eyebrow">{t('Для мастеров и импровизации')}</span>
          <h2>{t('Генератор таверны')}</h2>
          <p className="muted small">{t('Закрепите понравившиеся поля и перегенерируйте остальные. Каждую строку можно обновить отдельно.')}</p>
        </div>
        <Button onClick={regenerate}>{t('Перегенерировать незакреплённые')}</Button>
      </div>
      <div className="generator-actions">
        <Button size="sm" variant="subtle" onClick={() => { setDoc(generateTavern(randomRng())); setLocked([]); }}>
          {t('Новая таверна целиком')}
        </Button>
        <SaveActions name="tavern.md" text={text} onSave={onSave} />
      </div>
      <div className="tavern-grid">
        {TAVERN_FIELDS.map((field) => (
          <article className={`tavern-field${locked.includes(field.key) ? ' is-locked' : ''}`} key={field.key} data-field={field.key}>
            <div className="tavern-field__label"><span aria-hidden="true">{field.icon}</span> {t(field.label)}</div>
            <p>{doc[field.key]}</p>
            <div className="tavern-field__actions">
              <label className="tavern-lock">
                <input
                  type="checkbox"
                  checked={locked.includes(field.key)}
                  onChange={(event) =>
                    setLocked((current) =>
                      event.target.checked ? [...current, field.key] : current.filter((key) => key !== field.key),
                    )
                  }
                />
                {t('Закрепить')}
              </label>
              <button type="button" className="tavern-reroll" onClick={() => reroll(field.key, field.values)} aria-label={`${t('Обновить поле')}: ${t(field.label)}`}>
                ↻
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function BackgroundGenerator({ onSave }: { onSave: SaveFn }) {
  const t = useT();
  const [result, setResult] = useState<BackgroundResult>(() => generateBackground(randomRng()));
  const [backgrounds, setBackgrounds] = useState<CompendiumSummary[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [query, setQuery] = useState('');
  const [loadError, setLoadError] = useState('');
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await api.customCompendium(true);
      } catch {
        // Local bundled backgrounds are still available if custom ones fail to load.
      }
      try {
        const rows = await summaries('backgrounds');
        if (cancelled) return;
        setBackgrounds(rows);
        const preferred = rows.find((row) => row.title === 'Солдат') ?? rows[0];
        if (preferred) {
          setSelectedId(preferred.id);
          setResult(generateBackground(randomRng(), backgroundContext(preferred)));
        }
      } catch (caught) {
        if (!cancelled) setLoadError(caught instanceof Error ? caught.message : t('Не удалось загрузить предыстории из компендиума'));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [t]);
  const selected = backgrounds.find((row) => row.id === selectedId);
  const search = query.trim().toLocaleLowerCase('ru-RU');
  const visible = backgrounds.filter((row) => !search || row.title.toLocaleLowerCase('ru-RU').includes(search) || row.titleEn.toLocaleLowerCase('en-US').includes(search));
  const choose = (row: CompendiumSummary) => {
    setSelectedId(row.id);
    setResult(generateBackground(randomRng(), backgroundContext(row)));
  };
  const text = backgroundText(result);
  return (
    <section className="generator-panel card" data-tool="background">
      <div className="generator-panel__head">
        <div>
          <span className="eyebrow">{t('Новая жизнь для персонажа')}</span>
          <h2>{t('Генератор предысторий')}</h2>
          <p className="muted small">{t('Выберите предысторию из компендиума — описание, навыки, черта и инструменты будут связаны с выбранной плашкой. Детали можно свободно менять под кампанию.')}</p>
        </div>
        <Button onClick={() => { if (selected) setResult(generateBackground(randomRng(), backgroundContext(selected))); }} disabled={!selected}>{t('Другая предыстория')}</Button>
      </div>
      <div className="background-picker">
        <div className="background-picker__head">
          <div>
            <span className="eyebrow">{t('Из компендиума · Предыстории')}</span>
            <strong>{t('Кем был герой до приключений?')}</strong>
          </div>
          <span className="faint small">{visible.length} / {backgrounds.length}</span>
        </div>
        <input
          type="search"
          className="field__input background-search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('Найти предысторию: солдат, дворянин, моряк…')}
          aria-label={t('Поиск предыстории в компендиуме')}
        />
        {loadError && <div className="notice notice--inline">{loadError}</div>}
        <div className="background-chips" role="group" aria-label={t('Выбор предыстории из компендиума')}>
          {visible.map((row) => (
            <button
              type="button"
              key={row.id}
              className={`background-chip${row.id === selectedId ? ' is-active' : ''}`}
              aria-pressed={row.id === selectedId}
              title={row.titleEn || row.title}
              data-background-chip={row.title}
              onClick={() => choose(row)}
            >
              {row.title}
            </button>
          ))}
          {backgrounds.length === 0 && !loadError && <span className="faint small">{t('Загружаем плашки предысторий…')}</span>}
          {backgrounds.length > 0 && visible.length === 0 && <span className="faint small">{t('Такой предыстории нет — попробуйте другое название.')}</span>}
        </div>
      </div>
      <div className="generator-actions">
        <SaveActions name="backstory.md" text={text} onSave={onSave} />
      </div>
      <article className="story-card">
        <span className="eyebrow">{t('Зацепка для героя')}</span>
        {result.background && <div className="story-card__background">{t('Предыстория')}: <strong>{result.background}</strong></div>}
        <h3>{result.title}</h3>
        {result.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
        {result.details && result.details.length > 0 && (
          <div className="story-card__mechanics">
            <span className="eyebrow">{t('Отражено из карточки компендиума')}</span>
            <div>{result.details.map((detail) => <span className="chip" key={detail}>{detail}</span>)}</div>
          </div>
        )}
        <div className="story-card__questions">
          <span>{t('Вопрос мастеру: что в этой истории скрыто и кто сможет подтвердить её правдивость?')}</span>
        </div>
      </article>
    </section>
  );
}

function NamesGenerator({ onSave }: { onSave: SaveFn }) {
  const t = useT();
  const lang = useLang();
  const [selected, setSelected] = useState<string[]>(['north', 'elven', 'dwarven', 'dragonborn']);
  const [gender, setGender] = useState<'male' | 'female'>('male');
  const [customSamples, setCustomSamples] = useState('');
  const [includeCustom, setIncludeCustom] = useState(false);
  const [sections, setSections] = useState<Array<{
    label: string;
    names: string[];
    voice?: string;
    gender?: 'male' | 'female';
    custom?: boolean;
  }>>([]);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<Array<{ name: string; voice?: string }>>(() => {
    try {
      const raw = JSON.parse(window.localStorage.getItem('ourtable.generatedNames.v2') || window.localStorage.getItem('ourtable.generatedNames.v1') || '[]');
      if (!Array.isArray(raw)) return [];
      return raw.map((item) => typeof item === 'string' ? { name: item } : { name: String(item?.name || ''), voice: typeof item?.voice === 'string' ? item.voice : undefined }).filter((item) => item.name).slice(0, 20);
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem('ourtable.generatedNames.v2', JSON.stringify(saved));
    } catch {
      // Private-mode storage failure must not break the generator.
    }
  }, [saved]);

  const generate = (chosenGender: 'male' | 'female' = gender) => {
    const rng = randomRng();
    const next: Array<{ label: string; names: string[]; voice?: string; gender?: 'male' | 'female'; custom?: boolean }> = NAME_CULTURES.filter((culture) => selected.includes(culture.key)).map((culture) => ({
      label: culture.label,
      gender: chosenGender,
      names: generateVoiceNames(culture.voice, chosenGender, 5, rng),
      voice: culture.voice,
    }));
    if (includeCustom) {
      const samples = customSamples.split(/[,;\n]+/).map((value) => value.trim()).filter((value) => value.length >= 3);
      if (!samples.length) {
        setError(t('Введите хотя бы одно имя или название длиной от трёх букв.'));
        return;
      }
      next.push({ label: 'custom', names: generateNames(samples, 5, rng), custom: true });
    }
    if (!next.length) {
      setError(t('Выберите хотя бы один народ или свой список.'));
      return;
    }
    setError('');
    setSections(next);
  };
  const changeGender = (next: 'male' | 'female') => {
    setGender(next);
    if (sections.length > 0) generate(next);
  };

  const sectionTitle = (section: { label: string; gender?: 'male' | 'female'; custom?: boolean; voice?: string }) =>
    section.voice
      ? `${t(section.label)} · ${section.gender === 'male' ? t('мужские имена') : t('женские имена')}`
      : section.custom ? t('Свой список') : section.label;
  const text = sections.length
    ? ['# Сгенерированные имена', '', ...sections.flatMap((section) => [`## ${sectionTitle(section)}`, section.names.map((name) => section.voice ? `- ${name} — ${nameMeaning(name, section.voice, lang)}` : `- ${name}`).join('\n'), ''])].join('\n')
    : '';
  return (
    <section className="generator-panel card" data-tool="names">
      <div className="generator-panel__head">
        <div>
          <span className="eyebrow">{t('Имена и названия')}</span>
          <h2>{t('Генератор имён')}</h2>
          <p className="muted small">{t('Пятьдесят народов. Имена строятся из звуков языка народа — как в «Толмаче»: дварфийские из дварфийской речи, драконьи из драконьей, эльфийские из эльфийской. У каждого народа свои мужские и женские окончания; свой список через запятую тоже работает. Под каждым именем сразу показано его звучное значение на языке приложения.')}</p>
        </div>
        <Button onClick={() => generate()}>{t('Сгенерировать')}</Button>
      </div>
      <div className="name-gender">
        <div>
          <span className="field__label">{t('Пол имени')}</span>
          <span className="faint small">{t('Переключение сразу обновит уже сгенерированные списки.')}</span>
        </div>
        <div className="name-gender__switch" role="group" aria-label={t('Выберите мужское или женское имя')}>
          <button type="button" className={gender === 'male' ? 'is-active' : ''} aria-pressed={gender === 'male'} onClick={() => changeGender('male')}>{t('Мужские')}</button>
          <button type="button" className={gender === 'female' ? 'is-active' : ''} aria-pressed={gender === 'female'} onClick={() => changeGender('female')}>{t('Женские')}</button>
        </div>
      </div>
      <div className="name-cultures">
        {NAME_CULTURES.map((culture) => (
          <label key={culture.key} className={`name-check${selected.includes(culture.key) ? ' is-active' : ''}`}>
            <input
              type="checkbox"
              checked={selected.includes(culture.key)}
              onChange={(event) =>
                setSelected((current) => event.target.checked ? [...current, culture.key] : current.filter((key) => key !== culture.key))
              }
            />
            {t(culture.label)}
          </label>
        ))}
      </div>
      <div className="names-custom row" style={{ alignItems: 'flex-end' }}>
        <TextArea
          label={t('Свой список имён или названий (через запятую)')}
          value={customSamples}
          onChange={(event) => setCustomSamples(event.target.value)}
          rows={2}
          placeholder={t('Например: Ариана, Борислав, Велеслава')}
          style={{ flex: '0 0 auto' }}
        />
        <label className="tavern-lock" style={{ marginBottom: '.45rem' }}>
          <input type="checkbox" checked={includeCustom} onChange={(event) => setIncludeCustom(event.target.checked)} />
          {t('Включить свой список')}
        </label>
      </div>
      {error && <div className="notice notice--inline">{error}</div>}
      {sections.length > 0 && (
        <>
          <div className="generator-actions"><SaveActions name="names.md" text={text} onSave={onSave} /></div>
          <div className="name-results">
            {sections.map((section) => (
              <article className="name-result" key={section.label}>
                <h3 className="eyebrow">{sectionTitle(section)}</h3>
                <ul>
                  {section.names.map((name) => (
                    <li key={name}>
                      <span className="name-result__text"><span className="name-result__name">{name}</span>{section.voice && <span className="name-result__meaning">{nameMeaning(name, section.voice, lang)}</span>}</span>
                      <button type="button" title={t('Сохранить имя')} aria-label={`${t('Сохранить имя')}: ${name}`} onClick={() => setSaved((current) => current.some((item) => item.name === name) ? current : [...current, { name, voice: section.voice }].slice(0, 20))}>☆</button>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </>
      )}
      <div className="saved-names">
        <div className="row row--between">
          <strong>{t('Сохранённые имена')} <span className="faint small">{saved.length}/20</span></strong>
          {saved.length > 0 && <Button size="sm" variant="ghost" onClick={() => setSaved([])}>{t('Очистить список')}</Button>}
        </div>
        {saved.length === 0 ? <p className="faint small">{t('Нажмите ☆ рядом с именем, чтобы сохранить его на этом устройстве.')}</p> : <div className="saved-names__list">{saved.map((item) => <span className="chip saved-name-chip" key={item.name}>{item.name}{item.voice && <small> — {nameMeaning(item.name, item.voice, lang)}</small>}</span>)}</div>}
      </div>
      {sections.length === 0 && <p className="faint small" style={{ marginBottom: 0 }}>{t('Выберите наборы и нажмите «Сгенерировать» — результаты появятся здесь.')}</p>}
    </section>
  );
}

function RandomizerTool({ onSave }: { onSave: SaveFn }) {
  const t = useT();
  const lang = useLang();
  const [category, setCategory] = useState('trinkets');
  const [custom, setCustom] = useState('');
  const [current, setCurrent] = useState<{
    label: string;
    value: string;
    racial?: { name: string; voice: string; race: string; gender: 'male' | 'female' };
  } | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [error, setError] = useState('');
  const roll = () => {
    let items: string[] = [];
    let label = '';
    let value = '';
    let racial: { name: string; voice: string; race: string; gender: 'male' | 'female' } | undefined;
    if (category === 'racialNames') {
      const rng = randomRng();
      const culture = pick(NAME_CULTURES, rng);
      const gender: 'male' | 'female' = rng() < 0.5 ? 'male' : 'female';
      const name = generateVoiceNames(culture.voice, gender, 1, rng)[0];
      label = t('Случайное имя народа');
      value = `${name} — ${nameMeaning(name, culture.voice, lang)} · ${t(culture.label)}, ${gender === 'male' ? t('мужское имя') : t('женское имя')}`;
      racial = { name, voice: culture.voice, race: culture.label, gender };
    } else if (category === 'custom') {
      items = parseCustomTable(custom);
      label = t('Своя таблица');
    } else {
      const table = RANDOM_TABLES.find((entry) => entry.key === category) ?? RANDOM_TABLES[0];
      items = table.items;
      label = t(table.label);
    }
    if (!value) {
      if (!items.length) {
        setError(t('Добавьте в свою таблицу хотя бы одну строку.'));
        return;
      }
      value = rollTable(items, randomRng());
    }
    setError('');
    setCurrent({ label, value, racial });
    setHistory((existing) => [`${label}: ${value}`, ...existing].slice(0, 7));
  };
  const currentValue = current?.racial
    ? `${current.racial.name} — ${nameMeaning(current.racial.name, current.racial.voice, lang)} · ${t(current.racial.race)}, ${current.racial.gender === 'male' ? t('мужское имя') : t('женское имя')}`
    : current?.value ?? '';
  const text = current ? [`# ${current.label}`, '', currentValue, ...(history.length > 1 ? ['', '## История', ...history.slice(1).map((entry) => `- ${entry}`)] : [])].join('\n') : '';
  return (
    <section className="generator-panel card" data-tool="random">
      <div className="generator-panel__head">
        <div>
          <span className="eyebrow">{t('Импровизация за столом')}</span>
          <h2>{t('Рандомизатор')}</h2>
          <p className="muted small">{t('Случайные вещи, артефакты, находки, события, места, эффекты и имена пятидесяти народов из слогов их языков с переводом значения — или собственная таблица, по одному элементу на строку.')}</p>
        </div>
        <Button onClick={roll}>{t('Бросить')}</Button>
      </div>
      <div className="randomizer-controls row">
        <label className="field" style={{ flex: '1 1 220px' }}>
          <span className="field__label">{t('Таблица')}</span>
          <select value={category} onChange={(event) => setCategory(event.target.value)}>
            {RANDOM_TABLES.map((table) => <option key={table.key} value={table.key}>{table.icon} {t(table.label)}</option>)}
            <option value="racialNames">🪶 {t('Случайное имя народа')}</option>
            <option value="custom">{t('Своя таблица')}</option>
          </select>
        </label>
        {category === 'custom' && (
          <TextArea
            label={t('Своя таблица — по одному варианту на строку')}
            value={custom}
            onChange={(event) => setCustom(event.target.value)}
            rows={4}
            placeholder={t('Золотая пыль\nСтарая карта\nПесня ветра')}
            style={{ flex: '1 1 100%' }}
          />
        )}
      </div>
      {error && <div className="notice notice--inline">{error}</div>}
      {current ? (
        <>
          <article className="randomizer-result" aria-live="polite">
            <span className="eyebrow">{current.label}</span>
            <p>{currentValue}</p>
          </article>
          <div className="generator-actions"><SaveActions name="randomizer.md" text={text} onSave={onSave} /></div>
        </>
      ) : <p className="faint small">{t('Нажмите «Бросить», чтобы вытянуть первый результат.')}</p>}
      {history.length > 1 && <div className="randomizer-history"><span className="faint small">{t('Ранее выпадало')}</span><ol>{history.slice(1).map((entry, index) => <li key={`${entry}-${index}`}>{entry}</li>)}</ol></div>}
    </section>
  );
}

function NewspaperGenerator({ onSave }: { onSave: SaveFn }) {
  const t = useT();
  const [issue, setIssue] = useState<NewspaperIssue>(() => generateNewspaper(randomRng()));
  const patch = (key: keyof NewspaperIssue, value: string) => setIssue((current) => ({ ...current, [key]: value }));
  const text = newspaperText(issue);
  const field = (key: keyof NewspaperIssue, label: string, long = false) =>
    long ? (
      <TextArea label={t(label)} value={issue[key]} onChange={(event) => patch(key, event.target.value)} rows={key === 'body' ? 8 : 3} />
    ) : (
      <TextField label={t(label)} value={issue[key]} onChange={(event) => patch(key, event.target.value)} />
    );
  return (
    <section className="generator-panel card" data-tool="newspaper">
      <div className="generator-panel__head no-print">
        <div>
          <span className="eyebrow">{t('Газета для игроков')}</span>
          <h2>{t('Генератор газет')}</h2>
          <p className="muted small">{t('Случайный готовый выпуск можно отредактировать и распечатать как PDF через диалог печати браузера. Это оригинальный оформитель для вымышленных миров.')}</p>
        </div>
        <div className="generator-actions">
          <Button onClick={() => setIssue(generateNewspaper(randomRng()))}>{t('Случайный номер')}</Button>
          <Button variant="subtle" onClick={() => window.print()}>{t('Печать / сохранить PDF')}</Button>
          <SaveActions name="newspaper.md" text={text} onSave={onSave} />
        </div>
      </div>
      <div className="newspaper-layout">
        <div className="newspaper-controls card no-print">
          <div className="row">
            {field('masthead', 'Название издания')}
            {field('issue', 'Номер')}
            {field('date', 'Дата')}
          </div>
          {field('headline', 'Главный заголовок')}
          {field('deck', 'Подзаголовок')}
          {field('body', 'Текст статьи', true)}
          {field('sidebarTitle', 'Рубрика сбоку')}
          {field('sidebarText', 'Заметка сбоку', true)}
          {field('footer', 'Нижняя строка')}
        </div>
        <article className="newspaper-sheet">
          <header className="newspaper-sheet__masthead">
            <div className="newspaper-sheet__topline"><span>{t('Выпуск')} № {issue.issue}</span><span>{issue.date}</span><span>{t('Цена договорная')}</span></div>
            <h2>{issue.masthead}</h2>
            <div className="newspaper-sheet__rule"><span>✦</span></div>
            <h3>{issue.headline}</h3>
            <p className="newspaper-sheet__deck">{issue.deck}</p>
          </header>
          <div className="newspaper-sheet__content">
            <div className="newspaper-sheet__body">{issue.body.split(/\n{2,}/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}</div>
            <aside className="newspaper-sheet__sidebar"><h4>{issue.sidebarTitle}</h4><p>{issue.sidebarText}</p></aside>
          </div>
          <footer><span>{issue.footer}</span><span>Our Table · {t('газета приключений')}</span></footer>
        </article>
      </div>
    </section>
  );
}

export default function Generators() {
  const t = useT();
  const { notify } = useToast();
  const [tab, setTab] = useState<ToolKey>('tavern');
  const [filesRevision, setFilesRevision] = useState(0);
  const tabs = [
    { key: 'tavern', label: `🍺 ${t('Таверна')}` },
    { key: 'background', label: `📜 ${t('Предыстории')}` },
    { key: 'names', label: `✒️ ${t('Имена')}` },
    { key: 'newspaper', label: `📰 ${t('Газета')}` },
    { key: 'random', label: `🎲 ${t('Рандомизатор')}` },
    { key: 'files', label: `📎 ${t('Мои файлы')}` },
  ];
  const saveGenerated: SaveFn = async (name, text) => {
    try {
      await api.uploadFile(new Blob([text], { type: 'text/markdown;charset=utf-8' }), name);
      setFilesRevision((value) => value + 1);
      notify(t('Сохранено в «Мои файлы»: {name}', { name }), 'success');
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : t('Не удалось сохранить файл'), 'error');
    }
  };
  return (
    <main className="page generator-page">
      <div className="page-head">
        <div className="page-head__text">
          <span className="eyebrow">{t('Инструменты стола')}</span>
          <h1>{t('Генераторы')}</h1>
          <p>{t('Вдохновение для мастера и игроков: таверны, предыстории, имена, газеты и случайные таблицы. Все результаты можно скачать текстом или сохранить в личные файлы.')}</p>
        </div>
      </div>
      <Tabs tabs={tabs} value={tab} onChange={(key) => setTab(key as ToolKey)} />
      <div className="generator-stage">
        {tab === 'tavern' && <TavernGenerator onSave={saveGenerated} />}
        {tab === 'background' && <BackgroundGenerator onSave={saveGenerated} />}
        {tab === 'names' && <NamesGenerator onSave={saveGenerated} />}
        {tab === 'newspaper' && <NewspaperGenerator onSave={saveGenerated} />}
        {tab === 'random' && <RandomizerTool onSave={saveGenerated} />}
        {tab === 'files' && <FilesLibrary revision={filesRevision} />}
      </div>
    </main>
  );
}
