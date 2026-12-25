import { useState } from 'react';
import { CATEGORY_LABELS } from '../compendium';
import { useT } from '../i18n';
import { useToast } from '../toast';
import type { CompendiumMergeChange, CompendiumMergeProposal } from '../types';
import { Badge, Button, Modal } from '../ui';

interface OfferState {
  needsMerge: boolean;
  newCount: number;
  editCount: number;
  pendingCount?: number;
}

interface OfferProps {
  offer: OfferState | null;
  onSend: () => Promise<{ error?: string; created?: boolean; newCount?: number; editCount?: number }>;
  onDismiss: () => void;
}

/** Player-facing prompt shown after joining a table. Nothing is sent until confirmed. */
export function CompendiumMergeOffer({ offer, onSend, onDismiss }: OfferProps) {
  const t = useT();
  const { notify } = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!offer?.needsMerge) return null;

  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const ack = await onSend();
      if (ack.error) {
        setError(ack.error);
        return;
      }
      if (ack.created) {
        notify(t('Компендиум отправлен мастеру на согласование: новых записей — {newCount}, правок — {editCount}.', {
          newCount: ack.newCount ?? 0,
          editCount: ack.editCount ?? 0,
        }), 'success');
      } else {
        notify(t('Новых изменений для отправки нет'), 'info');
      }
      onDismiss();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={offer.needsMerge}
      title={t('Объединить компендиум с мастером?')}
      onClose={() => !busy && onDismiss()}
      footer={
        <>
          <Button variant="ghost" onClick={onDismiss} disabled={busy}>
            {t('Не сейчас')}
          </Button>
          <Button loading={busy} onClick={() => void send()} data-merge-send>
            {t('Отправить мастеру')}
          </Button>
        </>
      }
    >
      <div className="merge-offer">
        <p style={{ margin: 0 }}>
          {t('В вашем личном компендиуме есть отличия от компендиума мастера. Отправить их на согласование?')}
        </p>
        <ul className="merge-offer__summary">
          {offer.newCount > 0 && (
            <li>{t('Новые записи')}: <strong>{offer.newCount}</strong></li>
          )}
          {offer.editCount > 0 && (
            <li>{t('Изменения в записях')}: <strong>{offer.editCount}</strong></li>
          )}
        </ul>
        <p className="faint small" style={{ margin: 0 }}>
          {t('Мастер увидит название, характеристики, текст и урон. Картинки не сравниваются и не отправляются. Изменения станут общими только после одобрения мастером.')}
        </p>
        {error && <div className="notice notice--inline">{error}</div>}
      </div>
    </Modal>
  );
}

interface ReviewProps {
  open: boolean;
  proposals: CompendiumMergeProposal[];
  onDecide: (
    proposalId: string,
    changeId: string,
    decision: 'approved' | 'rejected',
  ) => Promise<{
    ok?: boolean;
    error?: string;
    proposal?: CompendiumMergeProposal;
    change?: CompendiumMergeChange;
    applied?: boolean;
    conflict?: string | null;
  }>;
  onClose: () => void;
}

const statusLabel = (change: CompendiumMergeChange) => {
  if (change.status === 'approved') return 'Одобрено';
  if (change.status === 'rejected') return 'Отклонено';
  if (change.status === 'conflict') return 'Конфликт';
  if (change.status === 'superseded') return 'Заменено новой версией';
  return 'Ожидает решения';
};

/** DM review queue: per-change text diff, with no image payloads in proposals. */
export function CompendiumMergeReview({ open, proposals, onDecide, onClose }: ReviewProps) {
  const t = useT();
  const { notify } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  const decide = async (
    proposalId: string,
    changeId: string,
    decision: 'approved' | 'rejected',
  ) => {
    const key = `${proposalId}:${changeId}`;
    setBusy(key);
    setError('');
    try {
      const ack = await onDecide(proposalId, changeId, decision);
      if (ack.error) {
        setError(ack.error);
        return;
      }
      if (ack.conflict) {
        notify(t('Изменение не применено: {reason}', { reason: ack.conflict }), 'info');
      } else if (decision === 'rejected') {
        notify(t('Изменение отклонено'), 'info');
      } else if (ack.applied) {
        notify(
          ack.change?.kind === 'new'
            ? t('Новая запись добавлена в общий компендиум')
            : t('Изменение записи одобрено'),
          'success',
        );
      }
    } finally {
      setBusy(null);
    }
  };

  const pending = proposals.reduce(
    (sum, proposal) => sum + proposal.changes.filter((change) => change.status === 'pending').length,
    0,
  );

  return (
    <Modal
      open={open}
      title={t('Слияние компендиума')}
      onClose={() => !busy && onClose()}
      footer={
        <>
          <span className="faint small" style={{ flex: 1 }}>
            {t('Ожидают решения: {n}. Изображения в сравнение не входят.', { n: pending })}
          </span>
          <Button onClick={onClose} disabled={Boolean(busy)}>{t('Закрыть')}</Button>
        </>
      }
    >
      <div className="merge-review">
        {error && <div className="notice notice--inline">{error}</div>}
        {proposals.length === 0 && <p className="faint">{t('Предложений на согласование нет.')}</p>}
        {proposals.map((proposal) => (
          <section className="merge-proposal" key={proposal.id} data-merge-proposal={proposal.id}>
            <header className="merge-proposal__head">
              <strong>{proposal.authorName}</strong>
              <span className="faint small">
                {t('предлагает изменения в компендиуме')}
              </span>
            </header>
            {proposal.changes.map((change) => {
              const key = `${proposal.id}:${change.id}`;
              const isPending = change.status === 'pending';
              return (
                <article
                  className={`merge-change merge-change--${change.kind}`}
                  key={change.id}
                  data-merge-change={change.id}
                  data-merge-status={change.status}
                >
                  <header className="merge-change__head">
                    <Badge tone={change.kind === 'new' ? 'green' : 'gold'}>
                      {change.kind === 'new' ? t('Новая запись') : t('Изменение записи')}
                    </Badge>
                    <strong>{change.title}</strong>
                    <span className="faint small">{t(CATEGORY_LABELS[change.category] ?? change.category)}</span>
                    <Badge tone={change.status === 'approved' ? 'green' : change.status === 'rejected' || change.status === 'conflict' ? 'red' : 'neutral'}>
                      {t(statusLabel(change))}
                    </Badge>
                  </header>
                  <div className="merge-change__fields">
                    {change.fields.map((field, index) => (
                      <div className="merge-field" key={field.key}>
                        <div className="merge-field__label">{t(field.label)}</div>
                        {field.before == null ? (
                          <div className="merge-diff merge-diff--added">
                            <pre>{field.after || t('— пусто —')}</pre>
                          </div>
                        ) : (
                          <div className="merge-diff">
                            <div className="merge-diff__before">
                              <span className="merge-diff__caption">{t('Было')}</span>
                              <pre>{field.before || t('— пусто —')}</pre>
                            </div>
                            <div className="merge-diff__after">
                              <span className="merge-diff__caption">{t('Станет')}</span>
                              <pre>{field.after || t('— пусто —')}</pre>
                            </div>
                          </div>
                        )}
                        {index < change.fields.length - 1 && <span className="merge-field__divider" aria-hidden="true" />}
                      </div>
                    ))}
                  </div>
                  {change.error && <div className="notice notice--inline small">{change.error}</div>}
                  {isPending && (
                    <div className="merge-change__actions">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy !== null}
                        onClick={() => void decide(proposal.id, change.id, 'rejected')}
                        data-merge-reject
                      >
                        {t('Отклонить')}
                      </Button>
                      <Button
                        size="sm"
                        loading={busy === key}
                        disabled={busy !== null}
                        onClick={() => void decide(proposal.id, change.id, 'approved')}
                        data-merge-approve
                      >
                        {t('Одобрить')}
                      </Button>
                    </div>
                  )}
                </article>
              );
            })}
          </section>
        ))}
      </div>
    </Modal>
  );
}
