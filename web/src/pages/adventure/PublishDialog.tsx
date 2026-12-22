import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { translate, useT } from '../../i18n';
import { useMode } from '../../mode';
import { useToast } from '../../toast';
import { Badge, Button, Modal, Spinner } from '../../ui';
import type { SessionSummary } from '../../types';

interface PublishDialogProps {
  open: boolean;
  onClose: () => void;
  adventureId: string;
  ensureSaved: () => Promise<string | null>;
  title: string;
}

export function PublishDialog({
  open,
  onClose,
  adventureId,
  ensureSaved,
  title,
}: PublishDialogProps) {
  const mode = useMode();
  const { notify } = useToast();
  const t = useT();
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [published, setPublished] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!open) return undefined;
    setPublished({});
    if (mode !== 'server') {
      setSessions([]);
      setError('');
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    setLoading(true);
    api
      .sessions()
      .then((data) => {
        if (cancelled) return;
        setSessions(data.filter((session) => session.role === 'dm'));
        setError('');
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(
            caught instanceof Error ? caught.message : translate('Не удалось загрузить столы'),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, mode]);

  const publish = async (session: SessionSummary) => {
    if (mode !== 'server') return;
    const confirmed = window.confirm(
      t(
        'Приключение «{adventure}» заменит текущее приключение на столе «{table}». Игроки увидят новую версию сразу. Продолжить?',
        { adventure: title || t('Без названия'), table: session.name },
      ),
    );
    if (!confirmed) return;

    setBusyId(session.id);
    try {
      const id = adventureId || (await ensureSaved());
      if (!id) return;
      await api.saveState(session.id, { adventure: api.adventureSnapshot(id) });
      setPublished((current) => ({ ...current, [session.id]: true }));
      notify(t('Приключение опубликовано в «{name}»', { name: session.name }), 'success');
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : t('Не удалось опубликовать'), 'error');
    } finally {
      setBusyId('');
    }
  };

  return (
    <Modal
      open={open}
      title={t('Опубликовать в стол')}
      onClose={onClose}
      footer={
        <Button variant="ghost" onClick={onClose}>
          {t('Закрыть')}
        </Button>
      }
    >
      {mode !== 'server' ? (
        <div className="stack">
          <div className="notice notice--info" style={{ margin: 0 }}>
            {t(
              'Столы и общий чат работают только через сервер. Сейчас приключение сохранено на устройстве и никуда не пропадёт.',
            )}
          </div>
          <p className="muted small" style={{ margin: 0 }}>
            {t(
              'Когда все соберутся на одной Wi-Fi: переключите режим кнопкой «Локально» в шапке, подключитесь к серверу мастера и откройте это приключение снова.',
            )}
          </p>
        </div>
      ) : loading ? (
        <Spinner label={t('Ищем ваши столы…')} />
      ) : error ? (
        <div className="notice">{error}</div>
      ) : sessions.length === 0 ? (
        <div className="stack">
          <p className="muted small" style={{ margin: 0 }}>
            {t(
              'Среди ваших столов нет ни одного, где вы мастер. Создайте стол или попросите мастера открыть доступ.',
            )}
          </p>
          <Link to="/" className="btn btn--ghost btn--sm" onClick={onClose}>
            {t('Перейти к столам')}
          </Link>
        </div>
      ) : (
        <div className="stack">
          <p className="faint small" style={{ margin: 0 }}>
            {t(
              'Приключение копируется в состояние стола. Дальнейшие правки на устройстве не меняют опубликованную версию — публикуйте заново.',
            )}
          </p>
          {sessions.map((session) => (
            <div className="party-item" key={session.id}>
              <span className="party-item__name">
                {session.name}
                <span className="faint small" style={{ display: 'block' }}>
                  {t('код {code}', { code: session.code })} ·{' '}
                  {t('{n} участн.', { n: session.memberCount })}
                </span>
              </span>
              {published[session.id] ? (
                <Badge tone="green">{t('опубликовано')}</Badge>
              ) : (
                <Button
                  size="sm"
                  loading={busyId === session.id}
                  disabled={Boolean(busyId) && busyId !== session.id}
                  onClick={() => void publish(session)}
                >
                  {t('Опубликовать')}
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
