import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useT } from '../../i18n';
import type { Message } from '../../types';
import { Button } from '../../ui';

interface ChatProps {
  messages: Message[];
  currentUserId: string | null;
  connected: boolean;
  onSend: (text: string) => Promise<string | null>;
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

export function Chat({ messages, currentUserId, connected, onSend }: ChatProps) {
  const t = useT();
  const logRef = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const node = logRef.current;
    if (!node) return;
    const distance = node.scrollHeight - node.scrollTop - node.clientHeight;
    if (distance < 260) node.scrollTop = node.scrollHeight;
  }, [messages.length]);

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
    </div>
  );
}
