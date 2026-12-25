import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import type { CustomCompendiumInput } from '../api';
import { CATEGORY_LABELS } from '../compendium';
import { useT } from '../i18n';
import { useMode } from '../mode';
import { Button, Modal, SelectField, TextArea, TextField } from '../ui';
import type { CompendiumRecord } from '../types';

interface ParamDraft {
  label: string;
  text: string;
}

interface Draft {
  category: string;
  title: string;
  titleEn: string;
  tagline: string;
  description: string;
  params: ParamDraft[];
}

const emptyDraft = (): Draft => ({
  category: 'monsters',
  title: '',
  titleEn: '',
  tagline: '',
  description: '',
  params: [],
});

const decode = (value: string) =>
  value
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");

/** Homebrew is stored as safe paragraphs; the editor works in plain text. */
export function htmlToText(html: string): string {
  return decode(
    String(html ?? '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li|h\d)>/gi, '\n\n')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function draftFromRecord(record: CompendiumRecord): Draft {
  return {
    category: record.category,
    title: record.title,
    titleEn: record.titleEn ?? '',
    tagline: record.tagline ?? '',
    description: htmlToText(record.descriptionHtml),
    params: (record.params ?? []).map((param) => ({ label: param.label, text: param.text })),
  };
}

interface CustomCompendiumProps {
  /** Called after a create/update/delete so the parent can refresh counts and search. */
  onChanged?: () => void;
}

export function CustomCompendium({ onChanged }: CustomCompendiumProps) {
  const t = useT();
  const mode = useMode();
  const [records, setRecords] = useState<CompendiumRecord[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [canPublish, setCanPublish] = useState(true);
  const [loading, setLoading] = useState(mode !== 'local');
  const [error, setError] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [saving, setSaving] = useState(false);

  const load = async (force = false) => {
    if (mode === 'local') return;
    setLoading(true);
    try {
      const data = await api.customCompendium(force);
      setRecords(data.records);
      setCanEdit(data.canEdit);
      setCanPublish(data.canPublish);
      setError('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('Не удалось загрузить домашние статьи'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  if (mode === 'local') return null;
  // DMs manage the shared library. A player's manager lists only their own
  // drafts; published server articles remain visible in the normal compendium.
  const listedRecords = canPublish ? records : records.filter((record) => record.personal);

  const openCreate = () => {
    setEditingId(null);
    setDraft(emptyDraft());
    setError('');
    setEditorOpen(true);
  };

  const openEdit = (record: CompendiumRecord) => {
    setEditingId(record.id);
    setDraft(draftFromRecord(record));
    setError('');
    setEditorOpen(true);
  };

  const patchDraft = (value: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...value }));
  };

  const patchParam = (index: number, value: Partial<ParamDraft>) => {
    setDraft((current) => ({
      ...current,
      params: current.params.map((param, row) =>
        row === index ? { ...param, ...value } : param,
      ),
    }));
  };

  const save = async () => {
    if (!draft.title.trim()) {
      setError(t('Укажите название статьи'));
      return;
    }

    const payload: CustomCompendiumInput = {
      category: draft.category,
      title: draft.title,
      titleEn: draft.titleEn,
      tagline: draft.tagline,
      description: draft.description,
      params: draft.params.filter((param) => param.text.trim()),
    };

    setSaving(true);
    try {
      if (editingId) await api.updateCustomRecord(editingId, payload);
      else await api.createCustomRecord(payload);
      setEditorOpen(false);
      setError('');
      await load(true);
      onChanged?.();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('Не удалось сохранить статью'));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (record: CompendiumRecord) => {
    if (!window.confirm(t('Удалить домашнюю статью «{name}»?', { name: record.title }))) return;
    try {
      await api.deleteCustomRecord(record.id);
      await load(true);
      onChanged?.();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('Не удалось удалить статью'));
    }
  };

  return (
    <section className="card" style={{ marginBottom: '1.25rem' }}>
      <div className="row row--between" style={{ gap: '0.75rem', flexWrap: 'wrap' }}>
        <div>
          <h2 className="side-title" style={{ margin: 0 }}>
            {canPublish ? t('Домашние статьи') : t('Личные статьи')}
            <span className="faint small">{listedRecords.length}</span>
          </h2>
          <p className="faint small" style={{ margin: '0.25rem 0 0' }}>
            {canPublish
              ? t('Свои монстры, предметы и правила. Их видят все участники сервера.')
              : t('Ваши черновики. При подключении к столу их можно отправить мастеру на согласование — другие игроки их пока не видят.')}
          </p>
        </div>
        {canEdit && (
          <Button size="sm" variant="ghost" onClick={openCreate}>
            {canPublish ? t('+ Своя статья') : t('+ Личная статья')}
          </Button>
        )}
      </div>

      {error && !editorOpen && <div className="notice notice--inline">{error}</div>}

      {loading ? (
        <p className="faint small" style={{ margin: '0.7rem 0 0' }}>
          {t('Загружаем…')}
        </p>
      ) : listedRecords.length === 0 ? (
        <p className="faint small" style={{ margin: '0.7rem 0 0' }}>
          {canPublish
            ? t('Пока ничего не добавлено. Создайте статью для своих противников, предметов или правил.')
            : t('У вас пока нет личных статей. Создайте предмет, заклинание или другую запись — мастер сможет добавить её в общий компендиум после одобрения.')}
        </p>
      ) : (
        <div className="comp-list" style={{ marginTop: '0.7rem' }}>
          {listedRecords.map((record) => (
            <div className="party-item" key={record.id}>
              <span className="party-item__name">
                <Link to={`/compendium/${record.category}/${encodeURIComponent(record.slug)}`}>
                  {record.title}
                </Link>
                <span className="faint small" style={{ display: 'block' }}>
                  {t(CATEGORY_LABELS[record.category] ?? record.category)}
                  {record.titleEn ? ` · ${record.titleEn}` : ''}
                </span>
              </span>
              {(canPublish || (canEdit && record.personal)) && (
                <div className="row" style={{ gap: '0.25rem', flexWrap: 'nowrap' }}>
                  <Button size="sm" variant="subtle" onClick={() => openEdit(record)}>
                    {t('Изменить')}
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => void remove(record)}>
                    ×
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal
        open={editorOpen}
        title={editingId ? t('Изменить домашнюю статью') : t('Новая домашняя статья')}
        onClose={() => setEditorOpen(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditorOpen(false)}>
              {t('Отмена')}
            </Button>
            <Button onClick={() => void save()} loading={saving}>
              {t('Сохранить')}
            </Button>
          </>
        }
      >
        <div className="stack">
          {error && <div className="notice notice--inline">{error}</div>}

          <SelectField
            label={t('Раздел')}
            value={draft.category}
            onChange={(value) => patchDraft({ category: value })}
          >
            {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
              <option value={key} key={key}>
                {t(label)}
              </option>
            ))}
          </SelectField>

          <TextField
            label={t('Название')}
            value={draft.title}
            maxLength={120}
            required
            onChange={(event) => patchDraft({ title: event.target.value })}
          />
          <TextField
            label={t('Английское название')}
            value={draft.titleEn}
            maxLength={120}
            onChange={(event) => patchDraft({ titleEn: event.target.value })}
          />
          <TextField
            label={t('Краткое описание')}
            value={draft.tagline}
            maxLength={240}
            onChange={(event) => patchDraft({ tagline: event.target.value })}
          />
          <TextArea
            label={t('Текст статьи')}
            value={draft.description}
            maxLength={20000}
            rows={8}
            hint={t('Пустая строка начинает новый абзац.')}
            onChange={(event) => patchDraft({ description: event.target.value })}
          />

          <div>
            <div className="row row--between" style={{ marginBottom: '0.4rem' }}>
              <span className="field__label">{t('Характеристики')}</span>
              <Button
                size="sm"
                variant="subtle"
                onClick={() => patchDraft({ params: [...draft.params, { label: '', text: '' }] })}
              >
                {t('+ Строка')}
              </Button>
            </div>
            {draft.params.length === 0 ? (
              <p className="faint small" style={{ margin: 0 }}>
                {t('Например: «КД» — 15, «Хиты» — 22, «Опасность» — 1.')}
              </p>
            ) : (
              <div className="stack" style={{ gap: '0.35rem' }}>
                {draft.params.map((param, index) => (
                  <div
                    className="row"
                    key={`param-${index}`}
                    style={{ gap: '0.35rem', flexWrap: 'nowrap' }}
                  >
                    <input
                      className="mini-input"
                      style={{ width: 110 }}
                      value={param.label}
                      maxLength={60}
                      placeholder={t('Метка')}
                      aria-label={t('Метка характеристики {n}', { n: index + 1 })}
                      onChange={(event) => patchParam(index, { label: event.target.value })}
                    />
                    <input
                      className="mini-input"
                      style={{ flex: 1, minWidth: 0 }}
                      value={param.text}
                      maxLength={1000}
                      placeholder={t('Значение')}
                      aria-label={t('Значение характеристики {n}', { n: index + 1 })}
                      onChange={(event) => patchParam(index, { text: event.target.value })}
                    />
                    <Button
                      size="sm"
                      variant="danger"
                      title={t('Удалить строку')}
                      onClick={() =>
                        patchDraft({
                          params: draft.params.filter((_, row) => row !== index),
                        })
                      }
                    >
                      ×
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </Modal>
    </section>
  );
}
