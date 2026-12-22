import { useEffect, useState } from 'react';
import { NpcManager } from '../../components/NpcManager';
import { useT } from '../../i18n';
import { useToast } from '../../toast';
import { Button } from '../../ui';
import type { NpcEntry, SessionState } from '../../types';

interface NotesProps {
  state: SessionState;
  onChange: (patch: Partial<SessionState>) => Promise<string | null>;
}

export function Notes({ state, onChange }: NotesProps) {
  const t = useT();
  const { notify } = useToast();
  const [draft, setDraft] = useState(state.notes);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Pull in remote edits unless the DM is mid-edit locally.
  useEffect(() => {
    if (!dirty) setDraft(state.notes);
  }, [state.notes, dirty]);

  const saveNotes = async () => {
    setBusy(true);
    const failure = await onChange({ notes: draft });
    setBusy(false);
    if (failure) {
      setError(failure);
      return;
    }
    setDirty(false);
    setError('');
    notify(t('Заметки сохранены'), 'success');
  };

  const updateNpcs = async (npcs: NpcEntry[]) => onChange({ npcs });

  return (
    <div className="combat__scroll">
      {error && <div className="notice notice--inline">{error}</div>}

      <section className="card">
        <h2 className="side-title">
          {t('Заметки мастера')}
          <span className="faint small">{t('видит только мастер')}</span>
        </h2>
        <textarea
          className="field__input field__input--area"
          style={{ minHeight: 320 }}
          value={draft}
          maxLength={20000}
          placeholder={t('Сюжет, тайны, планы на следующую сцену…')}
          aria-label={t('Заметки мастера')}
          onChange={(event) => {
            setDraft(event.target.value);
            setDirty(true);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              void saveNotes();
            }
          }}
        />
        <div className="row" style={{ marginTop: '0.5rem', justifyContent: 'space-between' }}>
          <span className="faint small">
            {t('{n} символов · Ctrl+Enter — сохранить', { n: draft.length })}
          </span>
          <Button size="sm" onClick={() => void saveNotes()} loading={busy} disabled={!dirty}>
            {t('Сохранить')}
          </Button>
        </div>
      </section>

      <div style={{ marginTop: '0.9rem' }}>
        <NpcManager npcs={state.npcs} onChange={updateNpcs} />
      </div>
    </div>
  );
}
