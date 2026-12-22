import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { hueOf, initialsOf } from '../portrait';
import { useT } from '../i18n';
import { useMode } from '../mode';
import { useToast } from '../toast';
import { Badge, Button, EmptyState, Spinner } from '../ui';
import type { Character } from '../types';

const hpTone = (hp: number | null, maxHp: number | null) => {
  if (hp == null || maxHp == null || maxHp <= 0) return 'neutral';
  const ratio = hp / maxHp;
  if (ratio <= 0) return 'red';
  if (ratio <= 0.35) return 'gold';
  return 'green';
};

export default function Characters() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const mode = useMode();
  const t = useT();
  const [characters, setCharacters] = useState<Character[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setCharacters(await api.characters());
      setError('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('Не удалось загрузить персонажей'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const duplicate = async (character: Character) => {
    setBusyId(character.id);
    try {
      const copy = await api.duplicateCharacter(character.id);
      notify(t('Создана копия «{name}»', { name: copy.name }), 'success');
      await load();
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : t('Не удалось скопировать'), 'error');
    } finally {
      setBusyId('');
    }
  };

  const remove = async (character: Character) => {
    if (
      !window.confirm(
        t('Удалить «{name}»? Это действие необратимо.', { name: character.name }),
      )
    ) {
      return;
    }
    setBusyId(character.id);
    try {
      await api.deleteCharacter(character.id);
      notify(t('Персонаж удалён'), 'success');
      await load();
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
          <span className="eyebrow">{t('Герои')}</span>
          <h1>{t('Персонажи')}</h1>
          <p>
            {mode === 'local'
              ? t(
                  'Листы хранятся на этом устройстве. При подключении к серверу мастера героя можно будет отправить в отряд кнопкой «В отряд».',
                )
              : t(
                  'Листы хранятся на этом сервере. Персонажа можно привязать к столу — тогда его увидят участники и он попадёт в отряд.',
                )}
          </p>
        </div>
        <Button onClick={() => navigate('/characters/new')}>{t('Новый персонаж')}</Button>
      </div>

      {loading ? (
        <Spinner label={t('Загружаем листы…')} />
      ) : error ? (
        <div className="notice">{error}</div>
      ) : characters.length === 0 ? (
        <EmptyState
          title={t('Пока нет персонажей')}
          text={t(
            'Соберите первого героя: вид, класс, характеристики и снаряжение. Всё по правилам 2024 года.',
          )}
          action={
            <Button onClick={() => navigate('/characters/new')}>{t('Создать персонажа')}</Button>
          }
        />
      ) : (
        <div className="grid grid--cards">
          {characters.map((character) => {
            const summary = character.summary;
            return (
              <article className="card" key={character.id}>
                <div className="row row--between" style={{ alignItems: 'flex-start' }}>
                  <div className="row" style={{ gap: '0.6rem', alignItems: 'center', minWidth: 0 }}>
                    <span className="portrait portrait--card" aria-hidden="true">
                      {summary.portrait ? (
                        <img src={summary.portrait} alt="" />
                      ) : (
                        <span
                          className="portrait__initials"
                          style={{ ['--hue' as string]: hueOf(character.name) }}
                        >
                          {initialsOf(character.name)}
                        </span>
                      )}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <h3 style={{ margin: 0 }}>
                        <Link to={`/characters/${character.id}`}>{character.name}</Link>
                      </h3>
                      <p className="faint small" style={{ margin: '0.2rem 0 0' }}>
                        {[summary.species, summary.className]
                          .filter(Boolean)
                          .map((part) => t(part))
                          .join(' · ') ||
                          t('без класса')}{' '}
                        · {t('{level} ур.', { level: summary.level })}
                      </p>
                    </div>
                  </div>
                  {character.sessionId ? (
                    <Badge tone="blue">{t('в столе')}</Badge>
                  ) : (
                    <Badge>{t('одиночка')}</Badge>
                  )}
                </div>

                <div className="row" style={{ gap: '0.5rem', marginTop: '0.7rem' }}>
                  <Badge tone="neutral">{t('КД {ac}', { ac: summary.ac ?? '—' })}</Badge>
                  <Badge tone={hpTone(summary.hp, summary.maxHp)}>
                    {t('Хиты {hp}/{max}', {
                      hp: summary.hp ?? '—',
                      max: summary.maxHp ?? '—',
                    })}
                  </Badge>
                </div>

                <div className="row" style={{ gap: '0.4rem', marginTop: '0.8rem' }}>
                  <Link to={`/characters/${character.id}`} className="btn btn--ghost btn--sm">
                    {t('Открыть лист')}
                  </Link>
                  <Button
                    size="sm"
                    variant="subtle"
                    loading={busyId === character.id}
                    onClick={() => void duplicate(character)}
                  >
                    {t('Копия')}
                  </Button>
                  <span style={{ flex: 1 }} />
                  <Button
                    size="sm"
                    variant="danger"
                    loading={busyId === character.id}
                    onClick={() => void remove(character)}
                  >
                    {t('Удалить')}
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
