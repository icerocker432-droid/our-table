import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { appServer, changeServer, isApp } from '../bridge';
import { copyText } from '../copy';
import { getLang, useT } from '../i18n';
import { setMode, useMode } from '../mode';
import { useToast } from '../toast';
import { Badge, Button, EmptyState, Modal, Spinner, TextArea, TextField } from '../ui';
import type { SessionSummary } from '../types';

export default function Sessions() {
  const { notify } = useToast();
  const mode = useMode();
  const t = useT();
  const local = mode === 'local';
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (mode === 'local') {
      setSessions([]);
      setError('');
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setSessions(await api.sessions());
      setError('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('Не удалось загрузить столы'));
    } finally {
      setLoading(false);
    }
  }, [mode, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const session = await api.createSession(name.trim(), description.trim());
      setSessions((current) => [session, ...current]);
      setCreateOpen(false);
      setName('');
      setDescription('');
      notify(t('Стол создан. Код для игроков: {code}', { code: session.code }), 'success');
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : t('Не удалось создать стол'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (event: FormEvent) => {
    event.preventDefault();
    if (!code.trim()) return;
    setBusy(true);
    try {
      const session = await api.joinSession(code.trim());
      setJoinOpen(false);
      setCode('');
      await load();
      notify(t('Вы присоединились к «{name}»', { name: session.name }), 'success');
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : t('Не удалось присоединиться'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const copyCode = async (value: string) => {
    const copied = await copyText(value);
    if (copied) notify(t('Код {code} скопирован', { code: value }), 'success');
    else notify(t('Код: {code}', { code: value }), 'info');
  };

  const connectServer = () => {
    if (
      !window.confirm(
        t(
          'Подключиться к серверу?\n\nПерсонажи и приключения останутся на этом устройстве — их можно будет отправить в стол.',
        ),
      )
    ) {
      return;
    }
    setMode('server');
    // The phone app cannot reach the table server until an address is set, and
    // on the login screen that control sits below the fold. Ask right away.
    if (isApp() && !appServer()) changeServer();
  };

  return (
    <main className="page">
      <div className="page-head">
        <div className="page-head__text">
          <span className="eyebrow">{t('Столы')}</span>
          <h1>{local ? t('Игра без сервера') : t('Ваши кампании')}</h1>
          <p>
            {local
              ? t(
                  'Персонажи, приключения и броски уже работают. Столы и общий чат появятся, когда вы подключитесь к серверу мастера.',
                )
              : t(
                  'Создайте стол как мастер или присоединитесь к чужому по шестизначному коду. Все столы живут на этом сервере.',
                )}
          </p>
        </div>
        <div className="row">
          {local ? (
            <Button variant="ghost" onClick={connectServer}>
              {t('Подключиться к серверу')}
            </Button>
          ) : (
            <>
              <Button variant="ghost" onClick={() => setJoinOpen(true)}>
                {t('Присоединиться по коду')}
              </Button>
              <Button onClick={() => setCreateOpen(true)}>{t('Новый стол')}</Button>
            </>
          )}
        </div>
      </div>

      {local ? (
        <div className="local-panel">
          <section className="card local-panel__lead">
            <span className="eyebrow">{t('Локальный режим')}</span>
            <h2>{t('Всё для подготовки уже на устройстве')}</h2>
            <p className="muted" style={{ margin: 0 }}>
              {t(
                'Лист персонажа, броски, бестиарий и приключение работают без сети — данные хранятся в памяти приложения на этом устройстве.',
              )}
            </p>
            <div className="row">
              <Link to="/characters/new" className="btn btn--primary btn--md">
                {t('Создать персонажа')}
              </Link>
              <Link to="/adventures/new" className="btn btn--ghost btn--md">
                {t('Собрать приключение')}
              </Link>
            </div>
          </section>

          <section className="card">
            <h2 className="side-title">{t('Как собраться за одним столом')}</h2>
            <ol className="local-steps">
              <li>
                <strong>{t('1. Подготовьтесь порознь.')}</strong>
                {' '}
                {t(
                  'Игроки создают персонажей, мастер — приключение. Сервер и Wi-Fi на этом шаге не нужны.',
                )}
              </li>
              <li>
                <strong>{t('2. Соберитесь на одной Wi-Fi.')}</strong>
                {' '}
                {t(
                  'Мастер запускает сервер на компьютере и создаёт стол — появится шестизначный код для игроков.',
                )}
              </li>
              <li>
                <strong>{t('3. Подключитесь.')}</strong>
                {' '}
                {t(
                  'Нажмите «Локально» в шапке и войдите на сервер. В столе нажмите «В отряд» у своего листа; мастер публикует приключение кнопкой «Опубликовать в стол».',
                )}
              </li>
            </ol>
            <div className="row" style={{ marginTop: '0.9rem' }}>
              <Link to="/characters" className="btn btn--subtle btn--sm">
                {t('Мои персонажи')}
              </Link>
              <Link to="/adventures" className="btn btn--subtle btn--sm">
                {t('Мои приключения')}
              </Link>
            </div>
          </section>
        </div>
      ) : loading ? (
        <Spinner label={t('Загружаем столы…')} />
      ) : error ? (
        <div className="notice">{error}</div>
      ) : sessions.length === 0 ? (
        <EmptyState
          title={t('Пока ни одного стола')}
          text={t('Создайте первый стол — он сразу получит код приглашения для игроков.')}
          action={<Button onClick={() => setCreateOpen(true)}>{t('Создать стол')}</Button>}
        />
      ) : (
        <div className="grid grid--cards">
          {sessions.map((session) => (
            <Link key={session.id} to={`/session/${session.id}`} className="card session-card">
              <div className="session-card__top">
                <h3>{session.name}</h3>
                <Badge tone={session.role === 'dm' ? 'gold' : 'blue'}>
                  {session.role === 'dm' ? t('Мастер') : t('Игрок')}
                </Badge>
              </div>
              {session.description ? (
                <p className="muted small" style={{ margin: 0 }}>
                  {session.description}
                </p>
              ) : (
                <p className="faint small" style={{ margin: 0 }}>
                  {t('Без описания')}
                </p>
              )}
              <div className="row row--between">
                <button
                  type="button"
                  className="session-card__code"
                  onClick={(event) => {
                    event.preventDefault();
                    void copyCode(session.code);
                  }}
                  title={t('Скопировать код приглашения')}
                >
                  {session.code}
                </button>
                <span className="faint small">
                  {t('обновлён {date}', { date: formatDate(session.updatedAt) })}
                </span>
              </div>
              <div className="session-card__meta">
                <span>{t('{n} участн.', { n: session.memberCount })}</span>
                <span>{t('{n} персонаж.', { n: session.characterCount })}</span>
              </div>
            </Link>
          ))}
        </div>
      )}

      <Modal
        open={createOpen}
        title={t('Новый стол')}
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              {t('Отмена')}
            </Button>
            <Button onClick={handleCreate} loading={busy} disabled={!name.trim()}>
              {t('Создать')}
            </Button>
          </>
        }
      >
        <form className="stack" onSubmit={handleCreate}>
          <TextField
            label={t('Название')}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t('Проклятие Страда')}
            maxLength={80}
            required
          />
          <TextArea
            label={t('Описание')}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder={t('Коротко о кампании, расписание, состав')}
            maxLength={600}
          />
        </form>
      </Modal>

      <Modal
        open={joinOpen}
        title={t('Присоединиться к столу')}
        onClose={() => setJoinOpen(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setJoinOpen(false)}>
              {t('Отмена')}
            </Button>
            <Button onClick={handleJoin} loading={busy} disabled={code.trim().length < 4}>
              {t('Войти за стол')}
            </Button>
          </>
        }
      >
        <form className="stack" onSubmit={handleJoin}>
          <TextField
            label={t('Код приглашения')}
            value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase())}
            placeholder="ABC234"
            maxLength={8}
            hint={t(
              'Мастер покажет код на странице стола. Буквы O, I и цифры 0, 1 не используются.',
            )}
            autoFocus
            required
          />
        </form>
      </Modal>
    </main>
  );
}

export function formatDate(value: string): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(getLang() === 'en' ? 'en-GB' : 'ru-RU', {
    day: 'numeric',
    month: 'short',
  });
}
