import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { newLocalId } from '../../id';
import {
  clearPublishedCharacters,
  listCharacters,
  markCharacterPublished,
  publishedCharacterIds,
  toPublishPayload,
} from '../../local/characters';
import { useT } from '../../i18n';
import { useMode } from '../../mode';
import { useToast } from '../../toast';
import { Button } from '../../ui';
import { emptySheet } from '../../types';
import type { Character, CharacterSheet, InventoryItem, Member } from '../../types';
import type { OnlineUser } from '../../realtime';

interface PartyProps {
  characters: Character[];
  members: Member[];
  online: OnlineUser[];
  sessionId: string;
  /** The DM may hand a sheet over to another player. */
  isDm: boolean;
  onRefresh: () => Promise<void>;
}

export function Party({ characters, members, online, sessionId, isDm, onRefresh }: PartyProps) {
  const onlineIds = new Set(online.map((entry) => entry.userId));
  const mode = useMode();
  const { notify } = useToast();
  const t = useT();

  const [localSheets, setLocalSheets] = useState<Character[]>([]);
  const [hiddenCount, setHiddenCount] = useState(0);
  const [publishing, setPublishing] = useState('');
  const [publishError, setPublishError] = useState('');
  const [assigning, setAssigning] = useState('');

  const loadLocal = useCallback(() => {
    if (mode !== 'server') {
      setLocalSheets([]);
      setHiddenCount(0);
      return;
    }
    const all = listCharacters();
    const published = new Set(publishedCharacterIds(sessionId));
    setLocalSheets(all.filter((entry) => !published.has(entry.id)));
    setHiddenCount(all.filter((entry) => published.has(entry.id)).length);
  }, [mode, sessionId]);

  useEffect(() => {
    loadLocal();
  }, [loadLocal]);

  const publish = async (entry: Character) => {
    setPublishing(entry.id);
    setPublishError('');
    try {
      const payload = toPublishPayload(entry.id);
      await api.createCharacter({ name: payload.name, sessionId, sheet: payload.sheet });
      markCharacterPublished(sessionId, entry.id);
      loadLocal();
      await onRefresh();
      notify(t('{name} добавлен в отряд', { name: payload.name }), 'success');
    } catch (caught) {
      setPublishError(caught instanceof Error ? caught.message : t('Не удалось опубликовать лист'));
    } finally {
      setPublishing('');
    }
  };

  const showPublished = () => {
    if (
      !window.confirm(
        t(
          'Показать листы, уже добавленные в этот стол? Повторная публикация создаст ещё одну копию.',
        ),
      )
    ) {
      return;
    }
    clearPublishedCharacters(sessionId);
    loadLocal();
  };

  /** DM hands the character to another player of this table. */
  const assignOwner = async (character: Character, ownerId: string) => {
    if (ownerId === character.ownerId) return;
    setAssigning(character.id);
    try {
      await api.assignCharacterOwner(character.id, ownerId);
      await onRefresh();
      const name = members.find((member) => member.userId === ownerId)?.displayName ?? 'игроку';
      notify(t('«{name}» привязан к {player}', { name: character.name, player: name }), 'success');
    } catch (caught) {
      notify(
        caught instanceof Error ? caught.message : t('Не удалось привязать персонажа'),
        'error',
      );
    } finally {
      setAssigning('');
    }
  };

  return (
    <section className="card">
      <h2 className="side-title">
        {t('Отряд')}
        <span className="faint small">
          {t('{online}/{total} онлайн', { online: online.length, total: members.length })}
        </span>
      </h2>

      {characters.length === 0 ? (
        <p className="faint small" style={{ margin: 0 }}>
          {t('Пока нет персонажей.')}{' '}
          <Link to={`/characters/new?session=${sessionId}`}>{t('Создать лист →')}</Link>
        </p>
      ) : (
        <div>
          {characters.map((character) => {
            const summary = character.summary;
            const ratio =
              summary.maxHp && summary.maxHp > 0
                ? Math.max(0, Math.min(1, (summary.hp ?? 0) / summary.maxHp))
                : 0;
            const tone = ratio > 0.5 ? '' : ratio > 0.2 ? ' hpbar__fill--hurt' : ' hpbar__fill--crit';
            return (
              <div className="party-block" key={character.id}>
                <Link to={`/characters/${character.id}`} className="party-item">
                  <span
                    className={`presence__dot ${onlineIds.has(character.ownerId) ? '' : 'presence__dot--off'}`}
                    aria-hidden="true"
                  >
                    {summary.level}
                  </span>
                  <span className="party-item__name">
                    {character.name}
                    <span className="faint small" style={{ display: 'block' }}>
                      {[summary.className, summary.species]
                        .filter(Boolean)
                        .map((part) => t(part))
                        .join(' · ') || t('без класса')}
                    </span>
                  </span>
                  <span className="party-item__hp">
                    {summary.hp ?? '—'}/{summary.maxHp ?? '—'}
                    <span className="hpbar" style={{ width: 46 }}>
                      <span className={`hpbar__fill${tone}`} style={{ width: `${ratio * 100}%` }} />
                    </span>
                  </span>
                </Link>

                {isDm && (
                  <label className="party-owner">
                    {t('Игрок')}
                    <select
                      className="mini-input"
                      value={character.ownerId}
                      disabled={assigning === character.id}
                      onChange={(event) => void assignOwner(character, event.target.value)}
                    >
                      {members.map((member) => (
                        <option value={member.userId} key={member.userId}>
                          {member.displayName}
                          {member.role === 'dm' ? ` (${t('мастер')})` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {character.canEdit && character.sheet && (
                  <PartyGear character={character} onSaved={onRefresh} />
                )}
              </div>
            );
          })}
        </div>
      )}

      {mode === 'server' && (
        <div style={{ marginTop: '0.7rem' }}>
          <div className="side-title">{t('С этого устройства')}</div>
          {publishError && <div className="notice notice--inline">{publishError}</div>}

          {localSheets.length === 0 ? (
            <p className="faint small" style={{ margin: 0 }}>
              {hiddenCount > 0
                ? t('Все локальные листы уже добавлены в этот стол.')
                : t('Листов без сервера нет. Их можно создать в локальном режиме — например, в приложении без Wi-Fi.')}
            </p>
          ) : (
            localSheets.map((entry) => (
              <div className="party-item" key={entry.id}>
                <span className="party-item__name">
                  {entry.name}
                  <span className="faint small" style={{ display: 'block' }}>
                    {[entry.summary.className, entry.summary.species]
                      .filter(Boolean)
                      .map((part) => t(part))
                      .join(' · ') || t('без класса')}
                    {` · ${t('{level} ур.', { level: entry.summary.level })}`}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="subtle"
                  loading={publishing === entry.id}
                  disabled={Boolean(publishing) && publishing !== entry.id}
                  onClick={() => void publish(entry)}
                >
                  {t('В отряд')}
                </Button>
              </div>
            ))
          )}

          {hiddenCount > 0 && (
            <Button
              size="sm"
              variant="ghost"
              className="btn--block"
              style={{ marginTop: '0.35rem' }}
              onClick={showPublished}
            >
              {t('Показать уже добавленные ({n})', { n: hiddenCount })}
            </Button>
          )}
        </div>
      )}

      <div style={{ marginTop: '0.6rem' }}>
        <div className="side-title">{t('Участники')}</div>
        {members.map((member) => (
          <div className="party-item" key={member.userId}>
            <span className="party-item__name">
              {member.displayName}
              {member.role === 'dm' && <span className="faint small"> · {t('мастер')}</span>}
            </span>
            <span className={`badge badge--${onlineIds.has(member.userId) ? 'green' : 'neutral'}`}>
              {onlineIds.has(member.userId) ? t('в сети') : t('офлайн')}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * Quick gear editor inside the party panel: the DM (or the owner) fixes names,
 * counts and rows without leaving the table. Saves the whole sheet, the same
 * way the character page does.
 */
function PartyGear({
  character,
  onSaved,
}: {
  character: Character;
  onSaved: () => Promise<void>;
}) {
  const { notify } = useToast();
  const t = useT();
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState<CharacterSheet>(() => character.sheet ?? emptySheet());
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setSheet(character.sheet ?? emptySheet());
    setDirty(false);
    // Re-seed only when the editor moves to another sheet, not on every refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [character.id]);

  const patchRow = (id: string, updates: Partial<InventoryItem>) => {
    setSheet((current) => ({
      ...current,
      inventory: current.inventory.map((row) => (row.id === id ? { ...row, ...updates } : row)),
    }));
    setDirty(true);
  };

  const addRow = () => {
    const row: InventoryItem = {
      id: newLocalId('item'),
      name: '',
      qty: 1,
      weight: 0,
      price: 0,
      notes: '',
    };
    setSheet((current) => ({ ...current, inventory: [...current.inventory, row] }));
    setDirty(true);
    setOpen(true);
  };

  const removeRow = (id: string) => {
    setSheet((current) => ({
      ...current,
      inventory: current.inventory.filter((row) => row.id !== id),
    }));
    setDirty(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      await api.saveCharacter(character.id, { name: character.name, sheet });
      await onSaved();
      setDirty(false);
      notify(t('Снаряжение сохранено'), 'success');
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : t('Не удалось сохранить снаряжение'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const count = sheet.inventory.length;

  return (
    <div className="party-gear">
      <button
        type="button"
        className="party-gear__toggle"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
        {t('Снаряжение')}: {count}
        {dirty ? ` · ${t('изменено')}` : ''}
      </button>

      {open && (
        <>
          <div className="party-gear__list">
            {sheet.inventory.map((item) => (
              <div className="party-gear__row" key={item.id}>
                <input
                  className="mini-input"
                  value={item.name}
                  placeholder={t('Предмет')}
                  maxLength={80}
                  aria-label={`${t('Предмет')}: ${item.name || ''}`.trim()}
                  onChange={(event) => patchRow(item.id, { name: event.target.value })}
                />
                <input
                  className="mini-input"
                  type="number"
                  min={0}
                  max={9999}
                  value={item.qty}
                  aria-label={`${t('Количество')}: ${item.name || ''}`}
                  onChange={(event) =>
                    patchRow(item.id, { qty: Math.max(0, Number(event.target.value) || 0) })
                  }
                />
                <Button
                  size="sm"
                  variant="danger"
                  title={t('Убрать предмет')}
                  aria-label={`${t('Убрать предмет')}: ${item.name || ''}`.trim()}
                  onClick={() => removeRow(item.id)}
                >
                  ×
                </Button>
              </div>
            ))}
            {count === 0 && (
              <p className="faint small" style={{ margin: 0 }}>
                {t('Пока пусто.')}
              </p>
            )}
          </div>

          <div className="row" style={{ gap: '0.3rem', marginTop: '0.35rem' }}>
            <Button size="sm" variant="subtle" onClick={addRow}>
              + {t('предмет')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              loading={saving}
              disabled={!dirty}
              onClick={() => void save()}
            >
              {t('Сохранить')}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
