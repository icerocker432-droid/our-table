import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { getLang, useT } from '../i18n';
import { useToast } from '../toast';
import { Badge, Button, EmptyState, Spinner } from '../ui';
import type { Adventure } from '../types';

function formatWhen(value: string): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleString(getLang() === 'en' ? 'en-GB' : 'ru-RU', {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function Adventures() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const t = useT();
  const [adventures, setAdventures] = useState<Adventure[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setAdventures(await api.adventures());
      setError('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('Не удалось прочитать приключения'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const duplicate = async (adventure: Adventure) => {
    setBusyId(adventure.id);
    try {
      const copy = await api.duplicateAdventure(adventure.id);
      await load();
      notify(t('Создана копия «{name}»', { name: copy.title }), 'success');
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : t('Не удалось скопировать'), 'error');
    } finally {
      setBusyId('');
    }
  };

  const remove = async (adventure: Adventure) => {
    if (
      !window.confirm(
        t('Удалить приключение «{name}»? Это действие необратимо.', { name: adventure.title }),
      )
    ) {
      return;
    }
    setBusyId(adventure.id);
    try {
      await api.deleteAdventure(adventure.id);
      setAdventures((current) => current.filter((entry) => entry.id !== adventure.id));
      notify(t('Приключение удалено'), 'success');
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : t('Не удалось удалить'), 'error');
    } finally {
      setBusyId('');
    }
  };

  return (
    <main className="page">
      <div className="page-head">
        <div className="page-head__text">
          <span className="eyebrow">{t('Подготовка')}</span>
          <h1>{t('Приключения')}</h1>
          <p>
            {t(
              'Готовьте сцены, противников и награды заранее — прямо на устройстве, без сервера. Когда стол собран, опубликуйте приключение в комнату мастера.',
            )}
          </p>
        </div>
        <div className="row">
          <Button onClick={() => navigate('/adventures/new')}>{t('Новое приключение')}</Button>
        </div>
      </div>

      <div className="notice notice--info adv-hint">
        <strong>{t('Хранятся на этом устройстве.')}</strong>{' '}
        {t(
          'Приключения не пропадут без Wi-Fi, но и не видны другим игрокам, пока вы не опубликуете их в свой стол на сервере.',
        )}
      </div>

      {loading ? (
        <Spinner label={t('Читаем приключения…')} />
      ) : error ? (
        <div className="notice">{error}</div>
      ) : adventures.length === 0 ? (
        <EmptyState
          title={t('Пока ни одного приключения')}
          text={t(
            'Соберите первую сцену: название, пара противников из бестиария и заметки мастера. Всё можно изменить позже.',
          )}
          action={
            <Button onClick={() => navigate('/adventures/new')}>{t('Создать приключение')}</Button>
          }
        />
      ) : (
        <div className="grid grid--cards">
          {adventures.map((adventure) => (
            <article className="card adv-card" key={adventure.id}>
              <div className="adv-card__top">
                <Link to={`/adventures/${adventure.id}`} className="adv-card__title">
                  {adventure.title}
                </Link>
                {adventure.levelRange ? (
                  <Badge tone="gold">{adventure.levelRange}</Badge>
                ) : (
                  <Badge>{t('без уровня')}</Badge>
                )}
              </div>

              <p className="muted small adv-card__summary">
                {adventure.summary || t('Без краткого описания')}
              </p>

              <div className="adv-card__meta">
                <span>{t('{n} сцен', { n: adventure.scenes.length })}</span>
                <span>{t('{n} противн.', { n: adventure.npcs.length })}</span>
                <span className="adv-card__when">
                  {t('изм. {when}', { when: formatWhen(adventure.updatedAt) })}
                </span>
              </div>

              <div className="row adv-card__actions">
                <Link to={`/adventures/${adventure.id}`} className="btn btn--ghost btn--sm">
                  {t('Открыть')}
                </Link>
                <Button
                  size="sm"
                  variant="subtle"
                  loading={busyId === adventure.id}
                  onClick={() => void duplicate(adventure)}
                >
                  {t('Копия')}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={busyId === adventure.id}
                  onClick={() => void remove(adventure)}
                >
                  {t('Удалить')}
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
