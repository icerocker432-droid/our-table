import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { copyText } from '../copy';
import { useT } from '../i18n';
import type { TFunction } from '../i18n';
import { useSessionChannel } from '../realtime';
import { useAuth } from '../store';
import { useToast } from '../toast';
import { Badge, Button, Modal, Spinner, Tabs, TextArea, TextField } from '../ui';
import type {
  Character,
  Member,
  Message,
  CompendiumMergeChange,
  CompendiumMergeProposal,
  SessionState,
  SessionSummary,
} from '../types';
import { Chat } from './session/Chat';
import { Combat } from './session/Combat';
import { DicePad } from './session/DicePad';
import { Notes } from './session/Notes';
import { Party } from './session/Party';
import { AdventureTab } from './session/AdventureTab';
import { ShopTab, shopsOf } from './session/Shop';
import { MusicTab } from './session/Music';
import { musicPlayer } from '../music/player';
import { loadDicePreferences, saveDicePreferences } from '../dice-preferences';
import type { DicePreferences } from '../dice-preferences';
import { CompendiumMergeOffer, CompendiumMergeReview } from '../components/CompendiumMergeDialogs';

type TabKey = 'chat' | 'combat' | 'music' | 'shop' | 'adventure' | 'notes';
type RollMode = 'normal' | 'advantage' | 'disadvantage';

const roleLabel = (role: string, t: TFunction) => (role === 'dm' ? t('Мастер') : t('Игрок'));

export default function SessionView() {
  const { id = '' } = useParams<{ id: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { notify } = useToast();
  const t = useT();

  const [session, setSession] = useState<SessionSummary | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [characters, setCharacters] = useState<Character[]>([]);
  const [state, setState] = useState<SessionState | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [tab, setTab] = useState<TabKey>('chat');
  const [sideOpen, setSideOpen] = useState(false);
  const [mergeOffer, setMergeOffer] = useState<{
    needsMerge: boolean;
    newCount: number;
    editCount: number;
    pendingCount?: number;
  } | null>(null);
  const [mergeProposals, setMergeProposals] = useState<CompendiumMergeProposal[]>([]);
  const [mergeReviewOpen, setMergeReviewOpen] = useState(false);
  const [dicePrefs, setDicePrefs] = useState<DicePreferences>(loadDicePreferences);
  const updateDicePrefs = useCallback((patch: Partial<DicePreferences>) => {
    setDicePrefs((current) => {
      const next = { ...current, ...patch };
      saveDicePreferences(next);
      return next;
    });
  }, []);

  // Уходя со стола, глушим музыку: иначе она играет на других страницах.
  useEffect(
    () => () => {
      musicPlayer.pause();
    },
    [],
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');

    api
      .session(id)
      .then((data) => {
        if (cancelled) return;
        setSession(data.session);
        setMembers(data.members);
        setCharacters(data.characters);
        setState(data.state);
        setMessages(data.messages);
        setName(data.session.name);
        setDescription(data.session.description);
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : t('Не удалось открыть стол'));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  const isDm = session?.role === 'dm';

  // Mobile side panel behaves like a drawer: Escape or a tab switch closes it.
  useEffect(() => {
    if (!sideOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSideOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sideOpen]);

  const handleState = useCallback((next: SessionState) => {
    setState(next);
  }, []);

  useEffect(() => {
    setMergeOffer(null);
    setMergeProposals([]);
    setMergeReviewOpen(false);
  }, [id]);

  const channel = useSessionChannel(session ? id : null, {
    onMessage: (message) => {
      setMessages((current) =>
        current.some((entry) => entry.id === message.id) ? current : [...current, message],
      );
    },
    onState: handleState,
    onCompendiumOffer: (payload) => {
      if (payload.sessionId === id && payload.needsMerge) setMergeOffer(payload);
    },
    onCompendiumProposal: ({ sessionId, proposal }) => {
      if (sessionId !== id) return;
      setMergeProposals((current) => {
        const found = current.some((entry) => entry.id === proposal.id);
        return found ? current.map((entry) => (entry.id === proposal.id ? proposal : entry)) : [...current, proposal];
      });
      if (proposal.changes.some((change) => change.status === 'pending')) setMergeReviewOpen(true);
    },
    onCompendiumMergeResult: ({ sessionId, change, conflict }) => {
      if (sessionId !== id) return;
      if (conflict) notify(conflict, 'info');
      else if (change.status === 'approved') {
        notify(t('Мастер одобрил изменение: {title}', { title: change.title }), 'success');
      } else if (change.status === 'rejected') {
        notify(t('Мастер отклонил изменение: {title}', { title: change.title }), 'info');
      }
    },
    onCompendiumChanged: ({ sessionId }) => {
      if (sessionId === id) void api.customCompendium(true).catch(() => undefined);
    },
    onKicked: () => {
      notify(t('Мастер удалил вас из этого стола'), 'error');
      navigate('/', { replace: true });
    },
    onCharacter: ({ characterId, name: nextName, sheet }) => {
      setCharacters((current) =>
        current.map((character) =>
          character.id === characterId
            ? {
                ...character,
                name: nextName,
                sheet,
                summary: {
                  ...character.summary,
                  className: sheet.className,
                  level: sheet.level,
                  species: sheet.species,
                  ac: sheet.ac,
                  hp: sheet.hp,
                  maxHp: sheet.maxHp,
                },
              }
            : character,
        ),
      );
    },
  });

  // Presence updates tell us that somebody joined or left the table. Refresh the
  // membership snapshot too, otherwise "N участн." and the party list stay at
  // the values loaded when this tab was first opened.
  const onlineKey = channel.online
    .map((entry) => entry.userId)
    .sort()
    .join(',');
  useEffect(() => {
    if (!channel.connected) return undefined;
    let cancelled = false;
    api
      .session(id)
      .then((data) => {
        if (cancelled) return;
        setSession(data.session);
        setMembers(data.members);
        setCharacters(data.characters);
      })
      .catch(() => {
        // A transient refresh failure must not close an otherwise live table.
      });
    return () => {
      cancelled = true;
    };
  }, [id, channel.connected, onlineKey]);

  const applyState = useCallback(
    async (patch: Partial<SessionState>) => {
      const ack = await channel.updateState(patch);
      if (ack.error) return ack.error;
      if (ack.state) setState(ack.state);
      return null;
    },
    [channel.updateState],
  );

  /** Re-reads the party after local sheets were published into this room. */
  const refreshParty = useCallback(async () => {
    try {
      setCharacters(await api.characters(id));
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : t('Не удалось обновить отряд'), 'error');
    }
  }, [id, notify, t]);

  const sendCompendiumMerge = useCallback(async () => {
    return channel.proposeCompendium();
  }, [channel.proposeCompendium]);

  const decideCompendiumMerge = useCallback(
    async (proposalId: string, changeId: string, decision: 'approved' | 'rejected'): Promise<{
      ok?: boolean;
      error?: string;
      proposal?: CompendiumMergeProposal;
      change?: CompendiumMergeChange;
      applied?: boolean;
      conflict?: string | null;
    }> => {
      const ack = await channel.decideCompendium(proposalId, changeId, decision);
      const updated = ack.proposal;
      if (ack.ok && updated) {
        setMergeProposals((current) => {
          const found = current.some((entry) => entry.id === updated.id);
          return found ? current.map((entry) => (entry.id === updated.id ? updated : entry)) : [...current, updated];
        });
      }
      return ack;
    },
    [channel.decideCompendium],
  );

  const mergePendingCount = mergeProposals.reduce(
    (sum, proposal) => sum + proposal.changes.filter((change) => change.status === 'pending').length,
    0,
  );

  const sendMessage = useCallback(
    async (text: string) => {
      const ack = await channel.sendMessage(text);
      return ack.error ?? null;
    },
    [channel.sendMessage],
  );

  const sendRoll = useCallback(
    async (formula: string, mode: RollMode, label?: string) => {
      const ack = await channel.rollDice(formula, mode, label ?? '', isDm && !dicePrefs.dmRollsVisible);
      return ack.error ?? null;
    },
    [channel.rollDice, dicePrefs.dmRollsVisible, isDm],
  );

  const copyCode = async () => {
    if (!session) return;
    const copied = await copyText(session.code);
    if (copied) notify(t('Код {code} скопирован', { code: session.code }), 'success');
    else notify(t('Код приглашения: {code}', { code: session.code }), 'info');
  };

  const openSettings = () => {
    if (!session) return;
    setName(session.name);
    setDescription(session.description);
    setSettingsOpen(true);
  };

  const saveSettings = async () => {
    if (!session) return;
    setBusy(true);
    try {
      const next = await api.updateSession(session.id, { name, description });
      setSession({ ...session, ...next, role: session.role });
      setSettingsOpen(false);
      notify(t('Стол обновлён'), 'success');
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : t('Не удалось сохранить стол'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const kickMember = async (memberId: string) => {
    setBusy(true);
    try {
      const data = await api.kickMember(id, memberId);
      setMembers(data.members);
      notify(t('Участник удалён'), 'success');
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : t('Не удалось удалить участника'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const leaveSession = async () => {
    if (!window.confirm(t('Покинуть стол? Вы сможете вернуться по коду приглашения.'))) return;
    setBusy(true);
    try {
      await api.leaveSession(id);
      navigate('/');
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : t('Не удалось покинуть стол'), 'error');
      setBusy(false);
    }
  };

  const deleteSession = async () => {
    if (
      !window.confirm(t('Удалить стол вместе с сообщениями и общим состоянием? Персонажи останутся.'))
    ) {
      return;
    }
    setBusy(true);
    try {
      await api.deleteSession(id);
      navigate('/');
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : t('Не удалось удалить стол'), 'error');
      setBusy(false);
    }
  };

  const tabs = useMemo(
    () => [
      { key: 'chat', label: t('Чат') },
      { key: 'combat', label: t('Бой'), count: state?.combat.combatants.length || undefined },
      { key: 'music', label: t('Музыка') },
      // The shop tab only reaches the players while the master keeps a shop open.
      ...(isDm || (state ? shopsOf(state).some((shop) => shop.open) : false)
        ? [{ key: 'shop', label: t('Магазины') }]
        : []),
      ...(isDm
        ? [
            { key: 'adventure', label: t('Приключение') },
            { key: 'notes', label: t('Мастер') },
          ]
        : []),
    ],
    [isDm, state, t],
  );

  const anyShopOpen = state ? shopsOf(state).some((shop) => shop.open) : false;

  // A player standing on the shop tab when the master hides the shops goes back to chat.
  useEffect(() => {
    if (!isDm && tab === 'shop' && !anyShopOpen) setTab('chat');
  }, [isDm, tab, anyShopOpen]);

  if (loading) {
    return (
      <main className="page">
        <Spinner label={t('Открываем стол…')} />
      </main>
    );
  }

  if (error || !session || !state) {
    return (
      <main className="page">
        <div className="page-head">
          <div className="page-head__text">
            <span className="eyebrow">{t('Стол')}</span>
            <h1>{t('Не удалось открыть')}</h1>
          </div>
          <Link to="/" className="btn btn--ghost btn--md">
            {t('К столам')}
          </Link>
        </div>
        <div className="notice">{error || t('Стол не найден')}</div>
      </main>
    );
  }

  return (
    <div className="table-shell">
      <header className="table-head">
        <div className="table-head__title">
          <h1>{session.name}</h1>
          <div className="table-head__sub">
            <Badge tone={isDm ? 'gold' : 'blue'}>{roleLabel(session.role ?? 'player', t)}</Badge>
            <button
              type="button"
              className="session-card__code"
              onClick={() => void copyCode()}
              title={t('Скопировать код приглашения')}
            >
              {session.code}
            </button>
            <span className="table-head__count">{t('{n} участн.', { n: members.length })}</span>
            <span className={`table-head__link${channel.connected ? '' : ' faint'}`}>
              {channel.connected ? t('на связи') : t('нет связи')}
            </span>
          </div>
        </div>

        <div className="presence" aria-label={t('Участники в сети')}>
          {channel.online.slice(0, 6).map((entry) => (
            <span className="presence__dot" key={entry.userId} title={entry.name}>
              {entry.name.slice(0, 1).toUpperCase()}
            </span>
          ))}
          {channel.online.length === 0 && <span className="faint small">{t('никого в сети')}</span>}
        </div>

        <div className="table-head__actions">
          {isDm && mergePendingCount > 0 && (
            <Button
              size="sm"
              variant="subtle"
              onClick={() => setMergeReviewOpen(true)}
              data-merge-open
            >
              {t('Слияние компендиума ({n})', { n: mergePendingCount })}
            </Button>
          )}
          <Button
            className="table-head__side-toggle"
            size="sm"
            variant="subtle"
            onClick={() => setSideOpen((open) => !open)}
            aria-expanded={sideOpen}
            aria-controls="session-side"
          >
            {sideOpen ? t('Скрыть') : t('Отряд')}
          </Button>
          <Button size="sm" variant="ghost" onClick={openSettings}>
            {t('Стол')}
          </Button>
        </div>

        <Tabs
          tabs={tabs}
          value={tab}
          onChange={(key) => {
            setTab(key as TabKey);
            setSideOpen(false);
          }}
        />
      </header>

      <div className="table-body">
        <div className="table-grid">
          <div className="table-main">
            {tab === 'chat' && (
              <Chat
                messages={messages}
                currentUserId={user?.id ?? null}
                connected={channel.connected}
                onSend={sendMessage}
                isDm={isDm}
                showDice3d={dicePrefs.show3d}
                dmRollsVisible={dicePrefs.dmRollsVisible}
                onShowDice3dChange={(value) => updateDicePrefs({ show3d: value })}
                onDmRollsVisibleChange={(value) => updateDicePrefs({ dmRollsVisible: value })}
              />
            )}
            {tab === 'combat' && (
              <Combat
                state={state}
                characters={characters}
                isDm={isDm}
                onChange={applyState}
                onRoll={sendRoll}
              />
            )}
            {tab === 'music' && <MusicTab state={state} isDm={isDm} onChange={applyState} />}
            {tab === 'shop' && (
              <ShopTab state={state} isDm={isDm} onChange={applyState} />
            )}
            {tab === 'adventure' && isDm && (
              <AdventureTab state={state} onChange={applyState} />
            )}
            {tab === 'notes' && isDm && <Notes state={state} onChange={applyState} />}
          </div>

          {sideOpen && (
            <button
              type="button"
              className="table-side__backdrop"
              aria-label={t('Закрыть панель отряда')}
              onClick={() => setSideOpen(false)}
            />
          )}

          <aside id="session-side" className={`table-side${sideOpen ? ' is-open' : ''}`}>
            {/* Drawer-only header: on phones the table header sits behind the
                backdrop, so the panel needs its own close control. */}
            <div className="table-side__bar">
              <span className="side-title">{t('Отряд и кости')}</span>
              <Button size="sm" variant="subtle" onClick={() => setSideOpen(false)}>
                {t('Закрыть')}
              </Button>
            </div>

            <Party
              characters={characters}
              members={members}
              online={channel.online}
              sessionId={session.id}
              isDm={isDm}
              onRefresh={refreshParty}
            />

            <DicePad onRoll={sendRoll} />

            <section className="card">
              <h2 className="side-title">{t('Приглашение')}</h2>
              <p className="faint small" style={{ marginTop: 0 }}>
                {t('Отправьте игрокам код — они введут его на странице «Столы».')}
              </p>
              <Button variant="ghost" size="sm" className="btn--block" onClick={() => void copyCode()}>
                {t('Скопировать {code}', { code: session.code })}
              </Button>
              <Link
                to={`/characters/new?session=${session.id}`}
                className="btn btn--ghost btn--sm btn--block"
                style={{ marginTop: '0.45rem' }}
              >
                {t('Создать персонажа')}
              </Link>
            </section>
          </aside>
        </div>
      </div>

      <Modal
        open={settingsOpen}
        title={t('Настройки стола')}
        onClose={() => setSettingsOpen(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setSettingsOpen(false)}>
              {t('Закрыть')}
            </Button>
            {isDm && (
              <Button onClick={() => void saveSettings()} loading={busy} disabled={!name.trim()}>
                {t('Сохранить')}
              </Button>
            )}
          </>
        }
      >
        <div className="stack">
          {isDm ? (
            <>
              <TextField
                label={t('Название')}
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={80}
              />
              <TextArea
                label={t('Описание')}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={600}
              />
            </>
          ) : (
            <p className="muted small" style={{ margin: 0 }}>
              {session.description || t('Без описания')}
            </p>
          )}

          <div>
            <div className="side-title" style={{ marginTop: '0.4rem' }}>
              {t('Код приглашения')}
            </div>
            <Button variant="ghost" size="sm" className="btn--block" onClick={() => void copyCode()}>
              {t('{code} — скопировать', { code: session.code })}
            </Button>
          </div>

          <div>
            <div className="side-title" style={{ marginTop: '0.4rem' }}>
              {t('Участники')}
            </div>
            {members.map((member) => (
              <div className="party-item" key={member.userId}>
                <span className="party-item__name">
                  {member.displayName}
                  <span className="faint small"> · {roleLabel(member.role, t)}</span>
                </span>
                {isDm && member.userId !== user?.id && (
                  <Button
                    size="sm"
                    variant="subtle"
                    loading={busy}
                    onClick={() => void kickMember(member.userId)}
                  >
                    {t('удалить')}
                  </Button>
                )}
              </div>
            ))}
          </div>

          <div className="row" style={{ justifyContent: 'space-between', marginTop: '0.4rem' }}>
            {isDm ? (
              <Button variant="danger" size="sm" onClick={() => void deleteSession()} loading={busy}>
                {t('Удалить стол')}
              </Button>
            ) : (
              <Button variant="danger" size="sm" onClick={() => void leaveSession()} loading={busy}>
                {t('Покинуть стол')}
              </Button>
            )}
            <span className="faint small">{t('Персонажи не удаляются вместе со столом')}</span>
          </div>
        </div>
      </Modal>
      <CompendiumMergeOffer
        offer={mergeOffer}
        onSend={sendCompendiumMerge}
        onDismiss={() => setMergeOffer(null)}
      />
      {isDm && (
        <CompendiumMergeReview
          open={mergeReviewOpen}
          proposals={mergeProposals}
          onDecide={decideCompendiumMerge}
          onClose={() => setMergeReviewOpen(false)}
        />
      )}
    </div>
  );
}
