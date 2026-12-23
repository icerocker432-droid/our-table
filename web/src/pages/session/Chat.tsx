import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useT } from '../../i18n';
import type { Message } from '../../types';
import { Button } from '../../ui';
import { DiceRollStage } from '../../dice3d/DiceRollStage';
import { DiceTextureDialog } from '../../dice3d/DiceTextureDialog';

interface ChatProps {
  messages: Message[];
  currentUserId: string | null;
  connected: boolean;
  onSend: (text: string) => Promise<string | null>;
  isDm: boolean;
  showDice3d: boolean;
  dmRollsVisible: boolean;
  onShowDice3dChange: (value: boolean) => void;
  onDmRollsVisibleChange: (value: boolean) => void;
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || '·';

const clock = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
};

export function Chat({
  messages,
  currentUserId,
  connected,
  onSend,
  isDm,
  showDice3d,
  dmRollsVisible,
  onShowDice3dChange,
  onDmRollsVisibleChange,
}: ChatProps) {
  const t = useT();
  const logRef = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [tray, setTray] = useState<{ id: string; roll: NonNullable<NonNullable<Message['meta']>['roll']> } | null>(null);
  const [textureOpen, setTextureOpen] = useState(false);
  const [textureRevision, setTextureRevision] = useState(0);
  const seenIds = useRef<Set<string> | null>(null);

  // Animate only rolls that arrive while this chat is open; history stays numeric.
  // A disabled renderer never creates a tray, canvas or Three.js chunk.
  useEffect(() => {
    if (seenIds.current === null) {
      seenIds.current = new Set(messages.map((message) => message.id));
      return;
    }
    const fresh = messages.filter(
      (message) => !seenIds.current?.has(message.id) && message.kind === 'roll' && message.meta?.roll,
    );
    for (const message of messages) seenIds.current.add(message.id);
    if (fresh.length && showDice3d) {
      const latest = fresh[fresh.length - 1];
      if (latest.meta?.roll) setTray({ id: latest.id, roll: latest.meta.roll });
    }
  }, [messages, showDice3d]);

  useEffect(() => {
    if (!showDice3d) setTray(null);
  }, [showDice3d]);

  useEffect(() => {
    const node = logRef.current;
    if (!node) return;
    const distance = node.scrollHeight - node.scrollTop - node.clientHeight;
    if (distance < 260) node.scrollTop = node.scrollHeight;
  }, [messages.length, tray?.id]);

  const submit = async () => {
    const value = text.trim();
    if (!value || busy) return;
    setBusy(true);
    setError('');
    const failure = await onSend(value);
    setBusy(false);
    if (failure) {
      setError(failure);
      return;
    }
    setText('');
  };

  const handleKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  };

  return (
    <div className="chat">
      <div className="chat__prefs">
        <div className="dice-pref">
          <label className="dice-pref__copy" htmlFor="chat-dice-render">
            <span className="dice-pref__title">{t('3D-кубики в чате')}</span>
            <span className="dice-pref__state">{showDice3d ? t('включены') : t('выключены')}</span>
          </label>
          <input
            id="chat-dice-render"
            type="range"
            className={`dice-pref__slider${showDice3d ? ' is-on' : ''}`}
            min={0}
            max={1}
            step={1}
            value={showDice3d ? 1 : 0}
            aria-label={t('Показывать 3D-кубики в чате')}
            aria-valuetext={showDice3d ? t('включены') : t('выключены')}
            onChange={(event) => onShowDice3dChange(event.target.value === '1')}
          />
          {showDice3d && (
            <button type="button" className="chip dice-pref__skins" onClick={() => setTextureOpen(true)}>
              {t('Текстуры')}
            </button>
          )}
        </div>
        {isDm && (
          <div className="dice-pref">
            <label className="dice-pref__copy" htmlFor="chat-dice-dm-visible">
              <span className="dice-pref__title">{t('Броски мастера видны игрокам')}</span>
              <span className="dice-pref__state">{dmRollsVisible ? t('видны') : t('скрыты')}</span>
            </label>
            <input
              id="chat-dice-dm-visible"
              type="range"
              className={`dice-pref__slider${dmRollsVisible ? ' is-on' : ''}`}
              min={0}
              max={1}
              step={1}
              value={dmRollsVisible ? 1 : 0}
              aria-label={t('Броски мастера видны игрокам')}
              aria-valuetext={dmRollsVisible ? t('видны') : t('скрыты')}
              onChange={(event) => onDmRollsVisibleChange(event.target.value === '1')}
            />
          </div>
        )}
      </div>
      {showDice3d && tray && (
        <DiceRollStage
          key={tray.id}
          roll={tray.roll}
          revision={textureRevision}
          onFinished={() => setTray((current) => (current?.id === tray.id ? null : current))}
        />
      )}
      <div className="chat__log" ref={logRef}>
        {messages.length === 0 && (
          <p className="faint small">
            {t('Здесь появится история стола: сообщения, броски и системные события.')}
          </p>
        )}

        {messages.map((message) => {
          const roll = message.meta?.roll;
          const own = message.userId != null && message.userId === currentUserId;
          const classes = [
            'msg',
            own ? 'msg--own' : '',
            message.kind === 'roll' ? 'msg--roll' : '',
            message.meta?.dmOnly ? 'msg--dm-hidden' : '',
            message.kind === 'system' ? 'msg--system' : '',
          ]
            .filter(Boolean)
            .join(' ');

          if (message.kind === 'system') {
            return (
              <div className={classes} key={message.id}>
                <div className="msg__bubble">{message.text}</div>
              </div>
            );
          }

          return (
            <div className={classes} key={message.id}>
              <div className="msg__avatar" aria-hidden="true">
                {initials(message.author)}
              </div>
              <div className="msg__head">
                <span className="msg__author">{message.author}</span>
                <span className="msg__time">{clock(message.createdAt)}</span>
                {message.meta?.label && <span className="msg__label">{message.meta.label}</span>}
                {message.meta?.dmOnly && (
                  <span className="msg__privacy">{t('скрыт от игроков')}</span>
                )}
              </div>
              <div className="msg__bubble">
                {roll ? (
                  <>
                    <div className="roll-total">
                      {roll.total}
                      {roll.natural20 && <span className="roll-nat roll-nat--20">{t('крит')}</span>}
                      {roll.natural1 && <span className="roll-nat roll-nat--1">{t('провал')}</span>}
                    </div>
                    <div className="roll-detail">{message.text}</div>
                  </>
                ) : (
                  message.text
                )}
              </div>
            </div>
          );
        })}
      </div>

      {error && <div className="notice notice--inline">{error}</div>}

      <div className="composer">
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={handleKey}
          placeholder={connected ? t('Сообщение столу…') : t('Нет связи — сообщение не отправится')}
          rows={1}
          maxLength={4000}
          aria-label={t('Сообщение')}
        />
        <Button onClick={submit} loading={busy} disabled={!text.trim() || !connected}>
          {t('Отправить')}
        </Button>
      </div>
      <DiceTextureDialog
        open={textureOpen}
        onClose={() => setTextureOpen(false)}
        onChanged={() => setTextureRevision((value) => value + 1)}
      />
    </div>
  );
}
