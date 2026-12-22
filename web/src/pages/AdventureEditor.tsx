import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { NpcManager } from '../components/NpcManager';
import { newLocalId } from '../id';
import { translate, useT } from '../i18n';
import { useToast } from '../toast';
import { Badge, Button, Spinner, TextArea, TextField } from '../ui';
import type { Adventure, AdventureInput, AdventureScene, NpcEntry } from '../types';
import { PublishDialog } from './adventure/PublishDialog';

interface Draft {
  title: string;
  summary: string;
  levelRange: string;
  scenes: AdventureScene[];
  npcs: NpcEntry[];
  rewards: string;
  notes: string;
}

const emptyDraft = (): Draft => ({
  title: '',
  summary: '',
  levelRange: '',
  scenes: [],
  npcs: [],
  rewards: '',
  notes: '',
});

const draftFrom = (adventure: Adventure): Draft => ({
  title: adventure.title,
  summary: adventure.summary,
  levelRange: adventure.levelRange,
  scenes: adventure.scenes.map((scene) => ({ ...scene })),
  npcs: adventure.npcs.map((npc) => ({ ...npc, weapons: [...(npc.weapons ?? [])] })),
  rewards: adventure.rewards,
  notes: adventure.notes,
});

export default function AdventureEditor() {
  const { id = 'new' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { notify } = useToast();
  const t = useT();
  const isNew = id === 'new';

  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [savedId, setSavedId] = useState(isNew ? '' : id);
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [publishOpen, setPublishOpen] = useState(false);

  useEffect(() => {
    if (id === 'new') {
      setDraft(emptyDraft());
      setSavedId('');
      setLoading(false);
      setError('');
      return undefined;
    }

    let cancelled = false;
    setLoading(true);
    api
      .adventure(id)
      .then((adventure) => {
        if (cancelled) return;
        setDraft(draftFrom(adventure));
        setSavedId(adventure.id);
        setError('');
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : translate('Приключение не найдено'));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  const patch = (value: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...value }));
  };

  const patchScene = (sceneId: string, value: Partial<AdventureScene>) => {
    patch({
      scenes: draft.scenes.map((scene) =>
        scene.id === sceneId ? { ...scene, ...value } : scene,
      ),
    });
  };

  const addScene = () => {
    patch({
      scenes: [
        ...draft.scenes,
        {
          id: newLocalId('scene'),
          title: t('Сцена {n}', { n: draft.scenes.length + 1 }),
          description: '',
          encounter: '',
        },
      ],
    });
  };

  const moveScene = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= draft.scenes.length) return;
    const next = draft.scenes.slice();
    [next[index], next[target]] = [next[target], next[index]];
    patch({ scenes: next });
  };

  const removeScene = (sceneId: string) => {
    patch({ scenes: draft.scenes.filter((scene) => scene.id !== sceneId) });
  };

  const save = async (): Promise<string | null> => {
    if (!draft.title.trim()) {
      setError(t('Укажите название приключения'));
      return null;
    }

    const input: AdventureInput = {
      title: draft.title,
      summary: draft.summary,
      levelRange: draft.levelRange,
      scenes: draft.scenes,
      npcs: draft.npcs,
      rewards: draft.rewards,
      notes: draft.notes,
    };

    setSaving(true);
    try {
      const saved = savedId
        ? await api.saveAdventure(savedId, input)
        : await api.createAdventure(input);
      setSavedId(saved.id);
      setDraft(draftFrom(saved));
      setError('');
      notify(t('Приключение сохранено'), 'success');
      if (isNew) navigate(`/adventures/${saved.id}`, { replace: true });
      return saved.id;
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : t('Не удалось сохранить приключение'),
      );
      return null;
    } finally {
      setSaving(false);
    }
  };

  const removeAdventure = async () => {
    if (!savedId) return;
    if (
      !window.confirm(
        t('Удалить приключение «{name}»? Это действие необратимо.', { name: draft.title }),
      )
    ) {
      return;
    }
    try {
      await api.deleteAdventure(savedId);
      notify(t('Приключение удалено'), 'success');
      navigate('/adventures', { replace: true });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('Не удалось удалить приключение'));
    }
  };

  if (loading && !draft.title) {
    return (
      <main className="page">
        <Spinner label={t('Открываем приключение…')} />
      </main>
    );
  }

  return (
    <main className="page page--wide">
      <div className="page-head">
        <div className="page-head__text">
          <Link to="/adventures" className="adv-back">
            {t('← Все приключения')}
          </Link>
          <span className="eyebrow">{isNew ? t('Новое приключение') : t('Редактор')}</span>
          <h1>{draft.title.trim() || t('Без названия')}</h1>
          <p>
            {t(
              'Сцены, противники и заметки мастера. Всё хранится на устройстве; опубликуйте, когда стол будет готов.',
            )}
          </p>
        </div>
        <div className="row">
          <Button variant="ghost" onClick={() => setPublishOpen(true)}>
            {t('Опубликовать в стол')}
          </Button>
          <Button onClick={() => void save()} loading={saving} disabled={!draft.title.trim()}>
            {t('Сохранить')}
          </Button>
        </div>
      </div>

      {error && (
        <div className="notice" style={{ marginBottom: '1rem' }}>
          {error}
        </div>
      )}

      <div className="adv-editor">
        <div className="stack">
          <section className="card">
            <h2 className="side-title">{t('Основа')}</h2>
            <div className="stack">
              <TextField
                label={t('Название')}
                value={draft.title}
                onChange={(event) => patch({ title: event.target.value })}
                placeholder={t('Пропавшая экспедиция')}
                maxLength={100}
                required
              />
              <TextField
                label={t('Уровни персонажей')}
                value={draft.levelRange}
                onChange={(event) => patch({ levelRange: event.target.value })}
                placeholder="1–4"
                hint={t('Свободный текст: «1–4», «5», «любой»')}
                maxLength={40}
              />
              <TextArea
                label={t('Кратко для игроков')}
                value={draft.summary}
                onChange={(event) => patch({ summary: event.target.value })}
                placeholder={t('Зацепка, место, тон приключения')}
                maxLength={600}
                rows={3}
              />
            </div>
          </section>

          <section className="card">
            <div className="card__head">
              <h2 className="side-title" style={{ margin: 0, gap: '0.45rem' }}>
                {t('Сцены')}
                <span className="faint small">{draft.scenes.length}</span>
              </h2>
              <Button size="sm" variant="ghost" onClick={addScene}>
                {t('Добавить сцену')}
              </Button>
            </div>

            {draft.scenes.length === 0 ? (
              <p className="faint small" style={{ margin: 0 }}>
                {t(
                  'Добавьте первую сцену: где начинается история, что узнают игроки и с кем столкнутся.',
                )}
              </p>
            ) : (
              <div className="scene-list">
                {draft.scenes.map((scene, index) => (
                  <article className="scene-card" key={scene.id}>
                    <header className="scene-card__head">
                      <span className="scene-card__num" aria-hidden="true">
                        {index + 1}
                      </span>
                      <input
                        className="scene-card__title"
                        value={scene.title}
                        maxLength={120}
                        placeholder={t('Сцена {n}', { n: index + 1 })}
                        aria-label={t('Название сцены {n}', { n: index + 1 })}
                        onChange={(event) => patchScene(scene.id, { title: event.target.value })}
                      />
                      <div className="row" style={{ flexWrap: 'nowrap', gap: '0.25rem' }}>
                        <button
                          type="button"
                          className="iconbtn"
                          title={t('Поднять сцену')}
                          aria-label={t('Поднять сцену')}
                          disabled={index === 0}
                          onClick={() => moveScene(index, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="iconbtn"
                          title={t('Опустить сцену')}
                          aria-label={t('Опустить сцену')}
                          disabled={index === draft.scenes.length - 1}
                          onClick={() => moveScene(index, 1)}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className="iconbtn iconbtn--danger"
                          title={t('Удалить сцену')}
                          aria-label={t('Удалить сцену')}
                          onClick={() => removeScene(scene.id)}
                        >
                          ×
                        </button>
                      </div>
                    </header>

                    <TextArea
                      label={t('Что происходит')}
                      value={scene.description}
                      onChange={(event) =>
                        patchScene(scene.id, { description: event.target.value })
                      }
                      placeholder={t(
                        'Описание места, события, подсказки и решения игроков',
                      )}
                      maxLength={12000}
                      rows={4}
                    />
                    <TextArea
                      label={t('Столкновение и проверки')}
                      value={scene.encounter}
                      onChange={(event) => patchScene(scene.id, { encounter: event.target.value })}
                      placeholder={t('2 гоблина; Скрытность СЛ 13; награда 50 зм')}
                      maxLength={4000}
                      rows={2}
                    />
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>

        <aside className="stack">
          <NpcManager npcs={draft.npcs} onChange={(npcs) => patch({ npcs })} />

          <section className="card">
            <h2 className="side-title">{t('Награды')}</h2>
            <TextArea
              value={draft.rewards}
              onChange={(event) => patch({ rewards: event.target.value })}
              placeholder={t('Золото, предметы, благосклонность фракций')}
              maxLength={4000}
              rows={3}
              aria-label={t('Награды')}
            />
          </section>

          <section className="card">
            <h2 className="side-title">
              {t('Заметки мастера')}
              <Badge>{t('локально')}</Badge>
            </h2>
            <TextArea
              value={draft.notes}
              onChange={(event) => patch({ notes: event.target.value })}
              placeholder={t('Тайны, мотивы NPC, ветки развития')}
              maxLength={20000}
              rows={12}
              aria-label={t('Заметки мастера')}
            />
          </section>

          <div className="row" style={{ justifyContent: 'space-between' }}>
            <Button onClick={() => void save()} loading={saving} disabled={!draft.title.trim()}>
              {t('Сохранить')}
            </Button>
            {savedId && (
              <Button variant="danger" size="sm" onClick={() => void removeAdventure()}>
                {t('Удалить приключение')}
              </Button>
            )}
          </div>
        </aside>
      </div>

      <PublishDialog
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        adventureId={savedId}
        ensureSaved={save}
        title={draft.title}
      />
    </main>
  );
}
