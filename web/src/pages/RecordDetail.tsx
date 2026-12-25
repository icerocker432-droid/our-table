import { useEffect, useState } from 'react';
import type { MouseEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import type { CompendiumOverrideInput } from '../api';
import {
  CATEGORY_LABELS,
  recordAltTitle,
  recordTitle,
  translateParamValue,
  translateSourceName,
} from '../compendium';
import { getLang, useT } from '../i18n';
import { Badge, Button, EmptyState, Modal, RichText, Spinner, TextArea, TextField } from '../ui';
import { ImageLightbox } from '../components/ImageLightbox';
import { htmlToText } from '../components/CustomCompendium';
import { useToast } from '../toast';
import { formatMod } from '../types';
import type { AbilityKey, CompendiumRecord } from '../types';

interface Param {
  label: string;
  text: string;
  html?: string;
}

interface Entry {
  name?: string;
  nameEn?: string;
  kind?: string;
  html?: string;
}

interface MonsterData {
  size?: string;
  type?: string;
  subtype?: string;
  alignment?: string;
  ac?: number;
  initiative?: { bonus?: string; total?: number };
  hp?: number;
  hitDice?: string;
  speed?: string;
  abilities?: Record<string, number>;
  mods?: Record<string, string>;
  skills?: string;
  resistances?: string;
  immunities?: string;
  vulnerabilities?: string;
  senses?: string;
  languages?: string;
  cr?: string;
  proficiencyBonus?: number;
  habitat?: string;
  treasure?: string;
  equipment?: string;
  traits?: Entry[];
  actions?: Entry[];
  bonusActions?: Entry[];
  reactions?: Entry[];
  legendaryActions?: Entry[];
  legendaryIntro?: string;
  lairActions?: Entry[];
}

interface SpellData {
  level?: number;
  school?: string;
  castTime?: string;
  range?: string;
  components?: string;
  duration?: string;
  concentration?: boolean;
  ritual?: boolean;
  classes?: string[];
  subclasses?: string[];
  higherLevelsHtml?: string;
}

interface ItemData {
  type?: string;
  rarity?: string;
  price?: string | number;
  attunement?: string | boolean;
}

interface ClassFeature {
  level?: number;
  title?: string;
  code?: string;
  html?: string;
}

interface ClassInfo {
  subtitle?: string;
  table?: string[][];
  baseFeatures?: ClassFeature[];
  subclasses?: Array<{ name?: string; code?: string; features?: ClassFeature[] }>;
}

const ABILITY_ORDER: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const ABILITY_SHORT: Record<AbilityKey, string> = {
  str: 'СИЛ',
  dex: 'ЛОВ',
  con: 'ТЕЛ',
  int: 'ИНТ',
  wis: 'МДР',
  cha: 'ХАР',
};

const decode = (value: string) =>
  value
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&laquo;/g, '«')
    .replace(/&raquo;/g, '»')
    .replace(/&mdash;/g, '—');

const stripTags = (html: string) =>
  decode(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();

/** Downscale a picked image entirely in the browser before sending it to the DM table. */
function resizeImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      try {
        const scale = Math.min(1, 1024 / image.naturalWidth, 1024 / image.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('canvas');
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/webp', 0.86));
      } catch {
        reject(new Error('Не удалось обработать изображение'));
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Не удалось открыть файл как изображение'));
    };
    image.src = objectUrl;
  });
}

function ParamList({ params }: { params: Param[] }) {
  const t = useT();
  if (!params.length) return null;
  return (
    <ul className="param-list">
      {params.map((param, index) => (
        <li key={`${param.label}-${index}`}>
          <span className="param-list__label">{t(param.label)}</span>
          <span className="param-list__value">{translateParamValue(param.text)}</span>
        </li>
      ))}
    </ul>
  );
}

function EntrySection({ title, intro, entries }: { title: string; intro?: string; entries?: Entry[] }) {
  const list = (entries ?? []).filter((entry) => entry.html || entry.name);
  if (!list.length && !intro) return null;

  return (
    <section className="record-section">
      <h2 className="record-section__title">{title}</h2>
      {intro && <p className="record-section__intro">{intro}</p>}
      {list.map((entry, index) => (
        <div className="feature" key={`${entry.name ?? title}-${index}`}>
          {entry.name && (
            <div className="feature__title">
              {entry.name}
              {entry.nameEn && <span className="feature__kind">{entry.nameEn}</span>}
            </div>
          )}
          <RichText html={entry.html ?? ''} />
        </div>
      ))}
    </section>
  );
}

function StatStrip({ cells }: { cells: Array<{ label: string; value: string }> }) {
  const visible = cells.filter((cell) => cell.value);
  if (!visible.length) return null;
  return (
    <div className="stat-strip">
      {visible.map((cell) => (
        <div className="stat-strip__cell" key={cell.label}>
          <span className="stat-strip__label">{cell.label}</span>
          <span className="stat-strip__value">{translateParamValue(cell.value)}</span>
        </div>
      ))}
    </div>
  );
}

function MonsterBlock({ monster }: { monster: MonsterData }) {
  const t = useT();
  const abilities = monster.abilities ?? {};
  const mods = monster.mods ?? {};

  const details: Param[] = [
    { label: t('Навыки'), text: monster.skills ?? '' },
    { label: t('Сопротивление'), text: monster.resistances ?? '' },
    { label: t('Иммунитет'), text: monster.immunities ?? '' },
    { label: t('Уязвимости'), text: monster.vulnerabilities ?? '' },
    { label: t('Чувства'), text: monster.senses ?? '' },
    { label: t('Языки'), text: monster.languages ?? '' },
    { label: t('Среда обитания'), text: monster.habitat ?? '' },
    { label: t('Сокровища'), text: monster.treasure ?? '' },
    { label: t('Снаряжение'), text: monster.equipment ?? '' },
  ].filter((detail) => detail.text);

  return (
    <>
      <StatStrip
        cells={[
          { label: t('КЗ'), value: monster.ac != null ? String(monster.ac) : '' },
          {
            label: t('Инициатива'),
            value: monster.initiative
              ? `${monster.initiative.bonus ?? ''}${
                  monster.initiative.total != null ? ` (${monster.initiative.total})` : ''
                }`
              : '',
          },
          {
            label: t('Хиты'),
            value:
              monster.hp != null
                ? `${monster.hp}${monster.hitDice ? ` (${monster.hitDice})` : ''}`
                : '',
          },
          { label: t('Скорость'), value: monster.speed ?? '' },
          { label: t('Опасность'), value: monster.cr ?? '' },
          {
            label: t('Бонус владения'),
            value: monster.proficiencyBonus != null ? formatMod(monster.proficiencyBonus) : '',
          },
        ]}
      />

      <div className="ability-strip">
        {ABILITY_ORDER.map((key) => {
          const score = abilities[key];
          if (score == null) return null;
          return (
            <div className="ability-cell" key={key}>
              <div className="ability-cell__name">{t(ABILITY_SHORT[key])}</div>
              <div className="ability-cell__score">{score}</div>
              <div className="ability-cell__mod">{mods[key] ?? formatMod(formatScoreMod(score))}</div>
            </div>
          );
        })}
      </div>

      {details.length > 0 && (
        <section className="record-section">
          <h2 className="record-section__title">{t('Параметры')}</h2>
          <ParamList params={details} />
        </section>
      )}
    </>
  );
}

/** Mirrors the server's ability modifier formula for monsters without a `mods` map. */
function formatScoreMod(score: number): number {
  return Math.floor((score - 10) / 2);
}

type ArticleEditor = 'image' | 'text' | 'damage';

export default function RecordDetail() {
  const { category = '', slug = '' } = useParams();
  const navigate = useNavigate();
  const t = useT();
  const { notify } = useToast();
  const [record, setRecord] = useState<CompendiumRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [zoomImage, setZoomImage] = useState<string | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [canPublish, setCanPublish] = useState(false);
  const [editor, setEditor] = useState<ArticleEditor | null>(null);
  const [descriptionDraft, setDescriptionDraft] = useState('');
  const [damageTextDraft, setDamageTextDraft] = useState('');
  const [damageDiceDraft, setDamageDiceDraft] = useState('');
  const [imageUrlText, setImageUrlText] = useState('');
  const [imageDataUrl, setImageDataUrl] = useState('');
  const [editError, setEditError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setZoomImage(null);
    setLoading(true);
    setRecord(null);
    setError('');
    api
      .record(category, slug)
      .then((data) => {
        if (!cancelled) setRecord(data);
      })
      .catch((caught) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : t('Не удалось загрузить запись'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    api
      .customCompendium(false)
      .then((access) => {
        if (!cancelled) setCanEdit(Boolean(access.canEdit));
        if (!cancelled) setCanPublish(Boolean(access.canPublish));
      })
      .catch(() => {
        if (!cancelled) setCanEdit(false);
        if (!cancelled) setCanPublish(false);
      });
    return () => {
      cancelled = true;
    };
  }, [category, slug, t]);

  // Internal compendium links inside scraped HTML become client-side navigation.
  const handleClick = (event: MouseEvent<HTMLElement>) => {
    const anchor = (event.target as HTMLElement).closest('a');
    const href = anchor?.getAttribute('href');
    if (!href || !href.startsWith('/')) return;
    if (anchor?.getAttribute('target') === '_blank') return;
    event.preventDefault();
    navigate(href);
  };

  const label = t(CATEGORY_LABELS[category] ?? category);
  const backLink = (
    <Link to={`/compendium/${category}`} className="small">
      ← {label}
    </Link>
  );

  if (loading) {
    return (
      <main className="page">
        {backLink}
        <Spinner label={t('Открываем запись…')} />
      </main>
    );
  }

  if (error || !record) {
    return (
      <main className="page">
        {backLink}
        <EmptyState
          title={t('Запись не найдена')}
          text={error || t('Возможно, страница ещё не загружена в компендиум.')}
        />
      </main>
    );
  }

  const openArticleEditor = (kind: ArticleEditor) => {
    setEditError('');
    if (kind === 'text') {
      setDescriptionDraft(htmlToText(String(record.override?.descriptionHtml || record.descriptionHtml || '')));
    } else if (kind === 'damage') {
      setDamageTextDraft(
        record.override ? String(record.override.damageText ?? '') : String(record.damageText ?? ''),
      );
      setDamageDiceDraft(
        record.override ? String(record.override.damageDice ?? '') : String(record.damageDice ?? ''),
      );
    } else {
      const current = String(record.override?.image ?? '');
      setImageDataUrl(current.startsWith('data:') ? current : '');
      setImageUrlText(current.startsWith('data:') ? '' : current);
    }
    setEditor(kind);
  };

  const pickImageFile = async (file: File | undefined) => {
    if (!file) return;
    setEditError('');
    if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) {
      setEditError(t('Подойдёт PNG, JPEG, WebP или GIF'));
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setEditError(t('Файл больше 8 МБ — выберите картинку поменьше'));
      return;
    }
    try {
      const data = await resizeImageFile(file);
      if (data.length > 1_350_000) {
        setEditError(t('Картинка слишком большая даже после сжатия'));
        return;
      }
      setImageDataUrl(data);
      setImageUrlText('');
    } catch (caught) {
      setEditError(caught instanceof Error ? caught.message : t('Не удалось обработать изображение'));
    }
  };

  const saveArticle = async () => {
    if (!editor) return;
    setEditError('');
    let payload: CompendiumOverrideInput;
    if (editor === 'image') {
      const image = imageDataUrl || imageUrlText.trim();
      if (!image) {
        setEditError(t('Выберите файл или укажите адрес изображения'));
        return;
      }
      payload = { image };
    } else if (editor === 'text') {
      if (!descriptionDraft.trim()) {
        setEditError(t('Текст описания не может быть пустым'));
        return;
      }
      payload = { description: descriptionDraft };
    } else {
      payload = { damageText: damageTextDraft, damageDice: damageDiceDraft };
    }
    setSaving(true);
    try {
      const updated = await api.saveCompendiumOverride(category, record.id, payload);
      setRecord(updated);
      setEditor(null);
      notify(canPublish ? t('Изменения сохранены') : t('Правка сохранена в личном компендиуме'), 'success');
    } catch (caught) {
      setEditError(caught instanceof Error ? caught.message : t('Не удалось сохранить изменения'));
    } finally {
      setSaving(false);
    }
  };

  const resetArticle = async () => {
    if (!editor) return;
    setSaving(true);
    setEditError('');
    try {
      const updated = await api.deleteCompendiumOverride(category, record.id);
      setRecord(updated);
      setEditor(null);
      notify(
        canPublish
          ? t('Правки сброшены — открыта исходная статья')
          : t('Личная правка сброшена — открыта исходная статья'),
        'success',
      );
    } catch (caught) {
      setEditError(caught instanceof Error ? caught.message : t('Не удалось сбросить правки'));
    } finally {
      setSaving(false);
    }
  };

  // English mode prefers the machine translation that ships with the bundle.
  const english = getLang() === 'en';
  const params = ((english && record.paramsEn ? record.paramsEn : record.params) ?? []) as Param[];
  const shortParams = params.filter((param) => param.label && param.text);
  const unlabeledParams = params.filter((param) => !param.label && (param.html || param.text));
  const features = ((english && record.featuresEn) || record.features || []) as Entry[];
  const description = (english ? record.descriptionEn : record.descriptionHtml) || record.descriptionHtml || '';
  const higherLevels =
    (english && record.higherLevelsEn) || (record.higherLevelsHtml as string | undefined) || '';
  const descriptionText = stripTags(description);
  const featuresRedundant =
    features.length > 0 &&
    descriptionText.length > 0 &&
    features.every((feature) => {
      const text = stripTags(feature.html ?? '').slice(0, 80);
      return !text || descriptionText.includes(text);
    });
  const showFeatures = features.length > 0 && !featuresRedundant;

  const monster = ((english && record.monsterEn) || record.monster) as MonsterData | undefined;
  const spell = ((english && record.spellEn) || record.spell) as SpellData | undefined;
  const item = ((english && record.itemEn) || record.item) as ItemData | undefined;
  const classInfo = record.classInfo as ClassInfo | undefined;
  const damageText = String(record.override ? record.override.damageText ?? '' : record.damageText ?? '');
  const damageDice = String(record.override ? record.override.damageDice ?? '' : record.damageDice ?? '');
  const editBuiltIn = canEdit && !record.custom;
  const hasOverride = Boolean(record.override);
  const previewImage = imageDataUrl || imageUrlText.trim() || record.image;

  return (
    <main className="page" onClick={handleClick}>
      <div className="row row--between" style={{ marginBottom: '0.75rem' }}>
        {backLink}
      </div>

      <article className="record">
        <div className="record__body">
          <header className="record__head">
            {record.image && (
              <button
                type="button"
                className="record__art-button"
                aria-label={`${t('Иллюстрация')}: ${recordTitle(record)}`}
                onClick={() => setZoomImage(record.image)}
              >
                <img
                  className="record__art"
                  src={record.image}
                  alt={`${recordTitle(record)} — ${t('Иллюстрация')}`}
                  loading="lazy"
                />
              </button>
            )}
            <div>
              <h1>{recordTitle(record)}</h1>
              {recordAltTitle(record) && <div className="record__en">{recordAltTitle(record)}</div>}
              {record.imageCredit && (
                <div className="record__credit">
                  {t('Иллюстрация')}:{' '}
                  {record.imageCredit.author ? `${record.imageCredit.author} · ` : ''}
                  {record.imageCredit.license}
                  {record.imageCredit.source && (
                    <>
                      {' · '}
                      <a href={record.imageCredit.source} target="_blank" rel="noreferrer noopener">
                        {t('источник')}
                      </a>
                    </>
                  )}
                </div>
              )}
              {classInfo?.subtitle && <p className="faint">{classInfo.subtitle}</p>}
              {spell && (
                <div className="row" style={{ gap: '0.4rem' }}>
                  {spell.concentration && <Badge tone="blue">{t('Концентрация')}</Badge>}
                  {spell.ritual && <Badge tone="gold">{t('Ритуал')}</Badge>}
                  {spell.classes?.length ? (
                    <span className="faint small">{spell.classes.map((part) => translateParamValue(part)).join(', ')}</span>
                  ) : null}
                </div>
              )}
            </div>
          </header>

          {editBuiltIn && (
            <div className="record__edit-bar" aria-label={t('Редактирование статьи')}>
              <span className="faint small">
                {canPublish
                  ? t('Мастер может оформить статью под свой стол:')
                  : t('Личная правка. Мастер увидит её при слиянии компендиумов:')}
              </span>
              <div className="row" style={{ gap: '0.4rem', flexWrap: 'wrap' }}>
                {canPublish && (
                  <Button size="sm" variant="ghost" onClick={() => openArticleEditor('image')}>
                    {t('Изменить изображение')}
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => openArticleEditor('text')}>
                  {t('Редактировать текст')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => openArticleEditor('damage')}>
                  {t('Урон и кубы')}
                </Button>
                {hasOverride && (
                  <Badge tone="gold">{canPublish ? t('изменено мастером') : t('ваша правка')}</Badge>
                )}
              </div>
            </div>
          )}

          {monster && <MonsterBlock monster={monster} />}

          {spell && (
            <StatStrip
              cells={[
                {
                  label: t('Уровень'),
                  value: spell.level === 0 ? t('Заговор') : spell.level != null ? String(spell.level) : '',
                },
                { label: t('Школа'), value: spell.school ?? '' },
                { label: t('Время'), value: spell.castTime ?? '' },
                { label: t('Дистанция'), value: spell.range ?? '' },
                { label: t('Компоненты'), value: spell.components ?? '' },
                { label: t('Длительность'), value: spell.duration ?? '' },
              ]}
            />
          )}

          {item && (
            <StatStrip
              cells={[
                { label: t('Тип'), value: item.type ?? '' },
                { label: t('Редкость'), value: item.rarity ?? '' },
                { label: t('Цена'), value: item.price != null ? String(item.price) : '' },
                {
                  label: t('Настройка'),
                  value:
                    typeof item.attunement === 'string'
                      ? item.attunement
                      : item.attunement
                        ? t('требуется')
                        : '',
                },
              ]}
            />
          )}

          {description && <RichText html={description} />}

          {(damageText || damageDice) && (
            <section className="record-section record-damage">
              <h2 className="record-section__title">{t('Урон и кубы')}</h2>
              <div className="record-damage__row">
                <span className="record-damage__label">{t('Урон')}</span>
                <span className="record-damage__value">{damageText || '—'}</span>
              </div>
              <div className="record-damage__row">
                <span className="record-damage__label">{t('Какие кубы бросать')}</span>
                <code className="record-damage__dice">{damageDice || '—'}</code>
              </div>
            </section>
          )}

          {!description &&
            unlabeledParams.map((param, index) => (
              <RichText key={`param-${index}`} html={param.html || param.text} />
            ))}

          {higherLevels && (
            <section className="record-section">
              <h2 className="record-section__title">{t('На более высоких уровнях')}</h2>
              <RichText html={higherLevels} />
            </section>
          )}

          {classInfo?.table && classInfo.table.length > 0 && (
            <ClassTable rows={classInfo.table} />
          )}

          {classInfo?.baseFeatures?.length ? (
            <section className="record-section">
              <h2 className="record-section__title">{t('Классовые умения')}</h2>
              {classInfo.baseFeatures.map((feature, index) => (
                <div className="feature" key={`${feature.code ?? feature.title ?? 'feature'}-${index}`}>
                  <RichText html={feature.html ?? ''} />
                </div>
              ))}
            </section>
          ) : null}

          {classInfo?.subclasses?.length ? (
            <section className="record-section">
              <h2 className="record-section__title">{t('Подклассы')}</h2>
              {classInfo.subclasses.map((subclass, index) => (
                <details className="subclass" key={`${subclass.code ?? subclass.name ?? 'subclass'}-${index}`}>
                  <summary>{subclass.name ?? t('Подкласс')}</summary>
                  {(subclass.features ?? []).map((feature, featureIndex) => (
                    <div className="feature" key={`${feature.code ?? feature.title ?? 'f'}-${featureIndex}`}>
                      <RichText html={feature.html ?? ''} />
                    </div>
                  ))}
                </details>
              ))}
            </section>
          ) : null}

          {monster && (
            <>
              <EntrySection title={t('Особенности')} entries={monster.traits} />
              <EntrySection title={t('Действия')} entries={monster.actions} />
              <EntrySection title={t('Бонусные действия')} entries={monster.bonusActions} />
              <EntrySection title={t('Реакции')} entries={monster.reactions} />
              <EntrySection
                title={t('Легендарные действия')}
                intro={monster.legendaryIntro}
                entries={monster.legendaryActions}
              />
              <EntrySection title={t('Действия логова')} entries={monster.lairActions} />
            </>
          )}

          {showFeatures && (
            <section className="record-section">
              <h2 className="record-section__title">{t('Особенности')}</h2>
              {features.map((feature, index) => (
                <div className="feature" key={`${feature.name ?? 'feature'}-${index}`}>
                  {feature.name && (
                    <div className="feature__title">
                      {feature.name}
                      {feature.kind && <span className="feature__kind">{feature.kind}</span>}
                    </div>
                  )}
                  <RichText html={feature.html ?? ''} />
                </div>
              ))}
            </section>
          )}
        </div>

        <aside className="record__aside">
          {shortParams.length > 0 && (
            <section className="card">
              <h2 className="side-title">{t('Сведения')}</h2>
              <ParamList params={shortParams} />
            </section>
          )}

          {record.sources?.length > 0 && (
            <section className="card">
              <h2 className="side-title">{t('Источники')}</h2>
              <div className="record__sources">
                {record.sources.map((source) => (
                  <Badge key={source.code + source.name} tone="gold">
                    {translateSourceName(source.name)}
                  </Badge>
                ))}
              </div>
            </section>
          )}

          <section className="card">
            <h2 className="side-title">{t('Раздел')}</h2>
            <Link className="btn btn--ghost btn--sm btn--block" to={`/compendium/${category}`}>
              {t('Все записи: {label}', { label })}
            </Link>
          </section>
</aside>
</article>
{editBuiltIn && canPublish && (
  <Modal
    open={editor === 'image'}
    title={t('Изменить изображение статьи')}
    onClose={() => !saving && setEditor(null)}
    footer={
      <>
        {hasOverride && (
          <Button variant="danger" size="sm" loading={saving} onClick={() => void resetArticle()}>
            {t('Сбросить правку')}
          </Button>
        )}
        <span style={{ flex: 1 }} />
        <Button variant="ghost" onClick={() => setEditor(null)} disabled={saving}>
          {t('Отмена')}
        </Button>
        <Button loading={saving} onClick={() => void saveArticle()}>
          {t('Сохранить изображение')}
        </Button>
      </>
    }
  >
    <div className="stack">
      <div className="record-edit-preview">
        {previewImage ? (
          <img src={previewImage} alt={t('Предпросмотр новой иллюстрации')} />
        ) : (
          <span className="faint">{t('У статьи пока нет изображения')}</span>
        )}
      </div>
      <label className="field">
        <span className="field__label">{t('Выбрать файл с картинкой')}</span>
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            void pickImageFile(file);
          }}
        />
        <span className="field__hint">
          {t('PNG, JPEG, WebP или GIF до 8 МБ. Картинка уменьшится до 1024 px и сохранится для всех участников.')}
        </span>
      </label>
      <TextField
        label={t('Или адрес изображения')}
        value={imageUrlText}
        maxLength={1_350_000}
        placeholder="https://… или /bestiary/…"
        hint={t('Поддерживается ссылка http(s) или путь к файлу внутри приложения.')}
        onChange={(event) => {
          setImageDataUrl('');
          setImageUrlText(event.target.value);
        }}
      />
      {editError && <div className="notice notice--inline">{editError}</div>}
    </div>
  </Modal>
)}
{editBuiltIn && (
  <Modal
    open={editor === 'text'}
    title={t('Редактировать текст статьи')}
    onClose={() => !saving && setEditor(null)}
    footer={
      <>
        {hasOverride && (
          <Button variant="danger" size="sm" loading={saving} onClick={() => void resetArticle()}>
            {t('Сбросить правку')}
          </Button>
        )}
        <span style={{ flex: 1 }} />
        <Button variant="ghost" onClick={() => setEditor(null)} disabled={saving}>
          {t('Отмена')}
        </Button>
        <Button loading={saving} onClick={() => void saveArticle()}>
          {t('Сохранить текст')}
        </Button>
      </>
    }
  >
    <div className="stack">
      <TextArea
        label={t('Текст описания')}
        value={descriptionDraft}
        rows={18}
        maxLength={20_000}
        style={{ minHeight: 360 }}
        hint={
          canPublish
            ? t('До 20 000 символов. Текст видят все участники столов. Пустая строка разделяет абзацы.')
            : t('До 20 000 символов. Правка хранится только в вашем личном компендиуме и станет общей после одобрения мастером. Пустая строка разделяет абзацы.')
        }
        onChange={(event) => setDescriptionDraft(event.target.value)}
      />
      {editError && <div className="notice notice--inline">{editError}</div>}
    </div>
  </Modal>
)}
{editBuiltIn && (
  <Modal
    open={editor === 'damage'}
    title={t('Урон и кубы для броска')}
    onClose={() => !saving && setEditor(null)}
    footer={
      <>
        {hasOverride && (
          <Button variant="danger" size="sm" loading={saving} onClick={() => void resetArticle()}>
            {t('Сбросить правку')}
          </Button>
        )}
        <span style={{ flex: 1 }} />
        <Button variant="ghost" onClick={() => setEditor(null)} disabled={saving}>
          {t('Отмена')}
        </Button>
        <Button loading={saving} onClick={() => void saveArticle()}>
          {t('Сохранить урон')}
        </Button>
      </>
    }
  >
    <div className="stack record-damage-editor">
      <TextField
        label={t('Урон')}
        value={damageTextDraft}
        maxLength={300}
        placeholder="Например: 1к8 + 3, рубящий"
        hint={t('Что написано в графе урона: кости, модификатор и при необходимости тип урона.')}
        onChange={(event) => setDamageTextDraft(event.target.value)}
      />
      <TextField
        label={t('Какие кубы бросать')}
        value={damageDiceDraft}
        maxLength={80}
        placeholder="Например: 1d8+3 или 2к6"
        hint={t('Отдельная строка с формулой для броска. Понимает к и d, плюсы, минусы и скобки.')}
        onChange={(event) => setDamageDiceDraft(event.target.value)}
      />
      <div className="notice notice--inline">
        {t('Эти две строки независимы: первую читает человек, вторую — кубики и лист персонажа.')}
      </div>
      {editError && <div className="notice notice--inline">{editError}</div>}
    </div>
  </Modal>
)}
{zoomImage && (
        <ImageLightbox
          src={zoomImage}
          alt={`${recordTitle(record)} — ${t('Иллюстрация')}`}
          onClose={() => setZoomImage(null)}
        />
      )}
    </main>
  );
}

function ClassTable({ rows }: { rows: string[][] }) {
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  const padRight = (row: string[]) => [...row, ...Array(width - row.length).fill('')];
  const padLeft = (row: string[]) => [...Array(width - row.length).fill(''), ...row];

  const [header, ...rest] = rows;
  const hasSubHeader =
    rest.length > 0 &&
    rest[0].length >= 4 &&
    rest[0].length < width &&
    rest[0].every((cell) => /^\d+$/.test(cell));
  const subHeader = hasSubHeader ? padLeft(rest[0]) : null;
  const body = hasSubHeader ? rest.slice(1) : rest;

  return (
    <div className="record-table-wrap">
      <table className="class-table">
        <thead>
          <tr>
            {padRight(header).map((cell, index) => (
              <th key={`head-${index}`} scope="col">
                {cell}
              </th>
            ))}
          </tr>
          {subHeader && (
            <tr>
              {subHeader.map((cell, index) => (
                <th key={`sub-${index}`} scope="col">
                  {cell}
                </th>
              ))}
            </tr>
          )}
        </thead>
        <tbody>
          {body.map((row, rowIndex) => (
            <tr key={`row-${rowIndex}`}>
              {padRight(row).map((cell, cellIndex) => (
                <td key={`cell-${rowIndex}-${cellIndex}`} className={cellIndex === 0 ? 'is-first' : undefined}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
