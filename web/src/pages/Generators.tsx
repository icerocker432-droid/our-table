import { useEffect, useState } from 'react';
import { api } from '../api';
import { useT } from '../i18n';
import { useToast } from '../toast';
import { Button, Tabs, TextArea, TextField } from '../ui';
import { FilesLibrary } from '../generators/FilesLibrary';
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
  const text = backgroundText(result);
  return (
    <section className="generator-panel card" data-tool="background">
      <div className="generator-panel__head">
        <div>
          <span className="eyebrow">{t('Новая жизнь для персонажа')}</span>
          <h2>{t('Генератор предысторий')}</h2>
          <p className="muted small">{t('Оригинальная история из детства, наставника, переломного события и личной цели. Детали можно свободно менять под кампанию.')}</p>
        </div>
        <Button onClick={() => setResult(generateBackground(randomRng()))}>{t('Другая предыстория')}</Button>
      </div>
      <div className="generator-actions">
        <SaveActions name="backstory.md" text={text} onSave={onSave} />
      </div>
      <article className="story-card">
        <span className="eyebrow">{t('Зацепка для героя')}</span>
        <h3>{result.title}</h3>
        {result.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
        <div className="story-card__questions">
          <span>{t('Вопрос мастеру: что в этой истории скрыто и кто сможет подтвердить её правдивость?')}</span>
        </div>
      </article>
    </section>
  );
}

function NamesGenerator({ onSave }: { onSave: SaveFn }) {
  const t = useT();
  const [selected, setSelected] = useState<string[]>(['north', 'elven', 'dwarven']);
  const [customSamples, setCustomSamples] = useState('');
  const [includeCustom, setIncludeCustom] = useState(false);
  const [sections, setSections] = useState<Array<{ label: string; names: string[] }>>([]);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<string[]>(() => {
    try {
      return JSON.parse(window.localStorage.getItem('ourtable.generatedNames.v1') || '[]').slice(0, 20);
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem('ourtable.generatedNames.v1', JSON.stringify(saved));
    } catch {
      // Private-mode storage failure must not break the generator.
    }
  }, [saved]);

  const generate = () => {
    const rng = randomRng();
    const next = NAME_CULTURES.filter((culture) => selected.includes(culture.key)).map((culture) => ({
      label: t(culture.label),
      names: generateNames(culture.samples, 5, rng),
    }));
    if (includeCustom) {
      const samples = customSamples.split(/[,;\n]+/).map((value) => value.trim()).filter((value) => value.length >= 3);
      if (!samples.length) {
        setError(t('Введите хотя бы одно имя или название длиной от трёх букв.'));
        return;
      }
      next.push({ label: t('Свой список'), names: generateNames(samples, 5, rng) });
    }
    if (!next.length) {
      setError(t('Выберите хотя бы один народ или свой список.'));
      return;
    }
    setError('');
    setSections(next);
  };

  const text = sections.length
    ? ['# Сгенерированные имена', '', ...sections.flatMap((section) => [`## ${section.label}`, section.names.map((name) => `- ${name}`).join('\n'), ''])].join('\n')
    : '';
  return (
    <section className="generator-panel card" data-tool="names">
      <div className="generator-panel__head">
        <div>
          <span className="eyebrow">{t('Имена и названия')}</span>
          <h2>{t('Генератор имён')}</h2>
          <p className="muted small">{t('Выберите культуры или вставьте свой список имён через запятую. Генератор соберёт пять новых сочетаний для каждого выбранного списка.')}</p>
        </div>
        <Button onClick={generate}>{t('Сгенерировать')}</Button>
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
          style={{ flex: '1 1 320px' }}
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
                <h3 className="eyebrow">{section.label}</h3>
                <ul>
                  {section.names.map((name) => (
                    <li key={name}>
                      <span>{name}</span>
                      <button type="button" title={t('Сохранить имя')} aria-label={`${t('Сохранить имя')}: ${name}`} onClick={() => setSaved((current) => current.includes(name) ? current : [...current, name].slice(0, 20))}>☆</button>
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
        {saved.length === 0 ? <p className="faint small">{t('Нажмите ☆ рядом с именем, чтобы сохранить его на этом устройстве.')}</p> : <div className="saved-names__list">{saved.map((name) => <span className="chip" key={name}>{name}</span>)}</div>}
      </div>
      {sections.length === 0 && <p className="faint small" style={{ marginBottom: 0 }}>{t('Выберите наборы и нажмите «Сгенерировать» — результаты появятся здесь.')}</p>}
    </section>
  );
}

function RandomizerTool({ onSave }: { onSave: SaveFn }) {
  const t = useT();
  const [category, setCategory] = useState('trinkets');
  const [custom, setCustom] = useState('');
  const [current, setCurrent] = useState<{ label: string; value: string } | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [error, setError] = useState('');
  const roll = () => {
    let items: string[];
    let label: string;
    if (category === 'custom') {
      items = parseCustomTable(custom);
      label = t('Своя таблица');
    } else {
      const table = RANDOM_TABLES.find((entry) => entry.key === category) ?? RANDOM_TABLES[0];
      items = table.items;
      label = t(table.label);
    }
    if (!items.length) {
      setError(t('Добавьте в свою таблицу хотя бы одну строку.'));
      return;
    }
    const value = rollTable(items, randomRng());
    setError('');
    setCurrent({ label, value });
    setHistory((existing) => [`${label}: ${value}`, ...existing].slice(0, 7));
  };
  const text = current ? [`# ${current.label}`, '', current.value, ...(history.length > 1 ? ['', '## История', ...history.slice(1).map((entry) => `- ${entry}`)] : [])].join('\n') : '';
  return (
    <section className="generator-panel card" data-tool="random">
      <div className="generator-panel__head">
        <div>
          <span className="eyebrow">{t('Импровизация за столом')}</span>
          <h2>{t('Рандомизатор')}</h2>
          <p className="muted small">{t('Случайные вещи, артефакты, находки, события, места и эффекты — или собственная таблица, по одному элементу на строку.')}</p>
        </div>
        <Button onClick={roll}>{t('Бросить')}</Button>
      </div>
      <div className="randomizer-controls row">
        <label className="field" style={{ flex: '1 1 220px' }}>
          <span className="field__label">{t('Таблица')}</span>
          <select value={category} onChange={(event) => setCategory(event.target.value)}>
            {RANDOM_TABLES.map((table) => <option key={table.key} value={table.key}>{table.icon} {t(table.label)}</option>)}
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
            <p>{current.value}</p>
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
