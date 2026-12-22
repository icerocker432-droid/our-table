import { useEffect, useState } from 'react';
import { api } from '../../api';
import { newLocalId } from '../../id';
import { useT } from '../../i18n';
import { useToast } from '../../toast';
import { Badge, Button } from '../../ui';
import { hueOf, initialsOf } from '../../portrait';
import type {
  Character,
  Combatant,
  CombatState,
  CompendiumRecord,
  CompendiumSummary,
  NpcEntry,
  SessionState,
} from '../../types';
import { abilityMod } from '../../types';

type RollMode = 'normal' | 'advantage' | 'disadvantage';

interface CombatProps {
  state: SessionState;
  characters: Character[];
  isDm: boolean;
  onChange: (patch: Partial<SessionState>) => Promise<string | null>;
  onRoll: (formula: string, mode: RollMode, label?: string) => Promise<string | null>;
}

const CONDITIONS = [
  'Испуган',
  'Отравлен',
  'Оглушён',
  'Ослеплён',
  'Сбит с ног',
  'Очарован',
  'Замедлен',
  'Невидим',
];

const KIND_LABEL: Record<Combatant['kind'], string> = {
  player: 'игрок',
  npc: 'НПС',
  monster: 'монстр',
};

const byInitiative = (a: Combatant, b: Combatant) =>
  b.initiative - a.initiative || a.name.localeCompare(b.name, 'ru');

function initiativeBonus(combatant: Combatant, characters: Character[]): number {
  const character = characters.find((entry) => entry.id === combatant.characterId);
  if (!character?.sheet) return 0;
  const sheet = character.sheet;
  const bonus = Number(sheet.initiativeBonus);
  if (Number.isFinite(bonus) && bonus !== 0) return bonus;
  return abilityMod(sheet.abilities.dex);
}

/** Numeric HP input that only pushes a change when the user commits it. */
function HpInput({ value, onCommit }: { value: number; onCommit: (next: number) => void }) {
  const t = useT();
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = () => {
    const parsed = Number.parseInt(draft, 10);
    if (Number.isFinite(parsed) && parsed !== value) onCommit(parsed);
    else setDraft(String(value));
  };

  return (
    <input
      className="hp-edit"
      inputMode="numeric"
      value={draft}
      aria-label={t('Текущие хиты')}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
}

function InitiativeInput({ value, onCommit }: { value: number; onCommit: (next: number) => void }) {
  const t = useT();
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = () => {
    const parsed = Number.parseInt(draft, 10);
    if (Number.isFinite(parsed) && parsed !== value) onCommit(parsed);
    else setDraft(String(value));
  };

  return (
    <input
      className="hp-edit"
      style={{ width: 46 }}
      inputMode="numeric"
      value={draft}
      aria-label={t('Инициатива')}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
}

/** Round token used both in the tracker strip and next to each combatant row. */
function Portrait({
  image,
  name,
  className,
}: {
  image?: string;
  name: string;
  className: string;
}) {
  return (
    <div className={className} style={{ ['--hue' as string]: hueOf(name) }} title={name}>
      {image ? <img src={image} alt="" loading="lazy" /> : <span>{initialsOf(name)}</span>}
    </div>
  );
}

function CombatantPortrait({ image, name }: { image?: string; name: string }) {
  return <Portrait image={image} name={name} className="combatant__portrait" />;
}

/** First number in a stat line: "19 (3d8 + 6)" → 19, "+2 (12)" → 2. */
function firstNumber(text: string | undefined): number | null {
  const match = String(text ?? '').match(/-?\d+/);
  return match ? Number(match[0]) : null;
}

export function Combat({ state, characters, isDm, onChange, onRoll }: CombatProps) {
  const t = useT();
  const { notify } = useToast();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [monsterQuery, setMonsterQuery] = useState('');
  const [monsterHits, setMonsterHits] = useState<CompendiumSummary[]>([]);
  const [monsterBusy, setMonsterBusy] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualHp, setManualHp] = useState('10');
  const [conditionDraft, setConditionDraft] = useState<Record<string, string>>({});
  const combat = state.combat;

  const push = async (next: Partial<CombatState>) => {
    setBusy(true);
    const failure = await onChange({ combat: { ...combat, ...next } });
    setBusy(false);
    if (failure) setError(failure);
    else setError('');
    return !failure;
  };

  const patchCombatant = (id: string, patch: Partial<Combatant>) =>
    push({
      combatants: combat.combatants.map((entry) =>
        entry.id === id ? { ...entry, ...patch } : entry,
      ),
    });

  const addCombatant = (entry: Omit<Combatant, 'id'>) =>
    push({ combatants: [...combat.combatants, { ...entry, id: newLocalId('combat') }] });

  const addFromParty = (characterId: string) => {
    if (!characterId) return;
    if (combat.combatants.some((entry) => entry.characterId === characterId)) {
      setError(t('Этот персонаж уже в бою'));
      return;
    }
    const character = characters.find((entry) => entry.id === characterId);
    if (!character) return;
    const summary = character.summary;
    void addCombatant({
      name: character.name,
      initiative: 0,
      hp: summary.hp ?? 0,
      maxHp: summary.maxHp ?? summary.hp ?? 0,
      ac: summary.ac ?? null,
      notes: '',
      kind: 'player',
      characterId: character.id,
      conditions: [],
      image: summary.portrait,
    });
  };

  const addNpc = (npcId: string) => {
    if (!npcId) return;
    const npc = state.npcs.find((entry) => entry.id === npcId);
    if (!npc) return;
    const weapons = (npc.weapons ?? [])
      .map((weapon) => `${weapon.name}${weapon.damage ? ` (${weapon.damage})` : ''}`)
      .join(', ');
    void addCombatant({
      name: npc.name,
      initiative: 0,
      hp: npc.hp ?? 0,
      maxHp: npc.hp ?? 0,
      ac: npc.ac,
      notes: [npc.cr ? t('ОП {cr}', { cr: npc.cr }) : '', weapons].filter(Boolean).join(' · '),
      kind: 'monster',
      conditions: [],
    });
  };

  /** Keeps the bestiary search in sync with what the DM types. */
  useEffect(() => {
    const query = monsterQuery.trim();
    if (query.length < 2) {
      setMonsterHits([]);
      return undefined;
    }
    let cancelled = false;
    setMonsterBusy(true);
    const timer = window.setTimeout(() => {
      api
        .compendium('monsters', { q: query, limit: 8 })
        .then((result) => {
          if (!cancelled) setMonsterHits(result.items ?? []);
        })
        .catch(() => {
          if (!cancelled) setMonsterHits([]);
        })
        .finally(() => {
          if (!cancelled) setMonsterBusy(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [monsterQuery]);

  const addMonster = async (slug: string) => {
    try {
      const record = (await api.record('monsters', slug)) as CompendiumRecord | undefined;
      if (!record) return;
      const params = (record.paramsEn ?? record.params ?? []) as Array<{ label: string; text: string }>;
      const param = (labels: string[]) => {
        const hit = params.find((entry) => labels.includes(entry.label.trim().toLowerCase()));
        return hit ? firstNumber(hit.text) : null;
      };
      const hp = param(['хиты', 'hit points']) ?? 0;
      const ac = param(['класс защиты', 'armor class', 'ac']);
      const cr = param(['опасность', 'challenge']);
      void addCombatant({
        name: String(record.titleEn || record.title),
        initiative: 0,
        hp,
        maxHp: hp,
        ac,
        notes: cr === null ? '' : t('ОП {cr}', { cr }),
        kind: 'monster',
        conditions: [],
        image: record.image || undefined,
      });
      setMonsterQuery('');
      setMonsterHits([]);
    } catch {
      setError(t('Не удалось добавить монстра'));
    }
  };

  const addManual = () => {
    const name = manualName.trim();
    if (!name) return;
    const hp = Math.max(0, Number.parseInt(manualHp, 10) || 0);
    setManualName('');
    void addCombatant({
      name,
      initiative: 0,
      hp,
      maxHp: hp,
      ac: null,
      notes: '',
      kind: 'npc',
      conditions: [],
    });
  };

  const rollInitiative = async (combatant: Combatant) => {
    const bonus = initiativeBonus(combatant, characters);
    const formula = bonus ? `1d20${bonus > 0 ? `+${bonus}` : bonus}` : '1d20';
    try {
      const roll = await api.roll(formula, 'normal');
      await patchCombatant(combatant.id, { initiative: roll.total });
      await onRoll(formula, 'normal', t('Инициатива — {name}', { name: combatant.name }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('Не удалось бросить инициативу'));
    }
  };

  const rollAll = async () => {
    setBusy(true);
    try {
      const rolled = await Promise.all(
        combat.combatants.map(async (combatant) => {
          const bonus = initiativeBonus(combatant, characters);
          const formula = bonus ? `1d20${bonus > 0 ? `+${bonus}` : bonus}` : '1d20';
          const roll = await api.roll(formula, 'normal');
          return { id: combatant.id, initiative: roll.total };
        }),
      );
      const byId = new Map(rolled.map((entry) => [entry.id, entry.initiative]));
      await push({
        combatants: combat.combatants
          .map((entry) => ({ ...entry, initiative: byId.get(entry.id) ?? entry.initiative }))
          .sort(byInitiative),
      });
      notify(t('Инициатива брошена за всех'), 'success');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('Не удалось бросить инициативу'));
    } finally {
      setBusy(false);
    }
  };

  const startCombat = async () => {
    const sorted = [...combat.combatants].sort(byInitiative);
    const ok = await push({ combatants: sorted, active: true, round: 1, turnIndex: 0 });
    if (ok && sorted[0]) notify(t('Бой начался. Ход: {name}', { name: sorted[0].name }), 'success');
  };

  const nextTurn = async () => {
    const count = combat.combatants.length;
    if (!count) return;
    const index = (combat.turnIndex + 1) % count;
    const round = index === 0 ? combat.round + 1 : combat.round;
    const ok = await push({ turnIndex: index, round });
    if (ok) {
      const active = combat.combatants[index];
      if (active) notify(t('Раунд {round}. Ход: {name}', { round, name: active.name }), 'info');
    }
  };

  const endCombat = async () => {
    await push({ active: false, round: 0, turnIndex: 0 });
    notify(t('Бой завершён'), 'info');
  };

  const addCondition = (combatant: Combatant) => {
    const value = (conditionDraft[combatant.id] ?? '').trim();
    if (!value) return;
    if (!combatant.conditions.includes(value)) {
      void patchCombatant(combatant.id, { conditions: [...combatant.conditions, value] });
    }
    setConditionDraft((current) => ({ ...current, [combatant.id]: '' }));
  };

  const removeCondition = (combatant: Combatant, condition: string) =>
    patchCombatant(combatant.id, {
      conditions: combatant.conditions.filter((entry) => entry !== condition),
    });

  const activeId = combat.active ? combat.combatants[combat.turnIndex]?.id : undefined;
  const display = [...combat.combatants].sort(byInitiative);
  /** Party members carry their portrait in the shared summary; monsters in `image`. */
  const portraitOf = (combatant: Combatant) =>
    combatant.image ||
    characters.find((entry) => entry.id === combatant.characterId)?.summary.portrait;

  return (
    <div className="combat">
      <div className="combat__scroll">
        <div className="combat__round">
          {combat.active ? (
            <Badge tone="gold">{t('Раунд {n}', { n: Math.max(1, combat.round) })}</Badge>
          ) : (
            <Badge>{t('Бой не начат')}</Badge>
          )}
          <span className="faint small">
            {t('{n} участников', { n: combat.combatants.length })}
          </span>
          <span style={{ flex: 1 }} />
          <Button size="sm" variant="ghost" onClick={() => void rollAll()} loading={busy} disabled={!combat.combatants.length}>
            {t('Бросить инициативу')}
          </Button>
          {combat.active ? (
            <>
              <Button size="sm" onClick={() => void nextTurn()} loading={busy}>
                {t('Следующий ход →')}
              </Button>
              <Button size="sm" variant="danger" onClick={() => void endCombat()} loading={busy}>
                {t('Завершить')}
              </Button>
            </>
          ) : (
            <Button size="sm" onClick={() => void startCombat()} loading={busy} disabled={!combat.combatants.length}>
              {t('Начать бой')}
            </Button>
          )}
        </div>

        {error && <div className="notice notice--inline">{error}</div>}

        {display.length > 0 && (
          <div className="initiative-strip" aria-label={t('Порядок инициативы')}>
            {display.map((combatant) => {
              const active = combatant.id === activeId;
              return (
                <div
                  className={`init-token${active ? ' is-active' : ''}${(!combatant.hidden || isDm) && combatant.hp <= 0 ? ' is-down' : ''}${combatant.hidden ? ' is-secret' : ''}`}
                  key={combatant.id}
                  title={combatant.name}
                >
                  {active && <span className="init-token__arrow" aria-hidden="true" />}
                  <Portrait
                    image={portraitOf(combatant)}
                    name={combatant.name}
                    className="init-token__portrait"
                  />
                  {(!combatant.hidden || isDm) && (
                    <span className="init-token__roll">{combatant.initiative}</span>
                  )}
                  <span className="init-token__name">{combatant.name}</span>
                </div>
              );
            })}
          </div>
        )}

        {display.length === 0 ? (
          <p className="faint small">
            {t('Добавьте персонажей отряда, НПС или впишите противника вручную — инициатива определит порядок ходов.')}
          </p>
        ) : (
          <div className="combat-list">
            {display.map((combatant) => {
              const active = combatant.id === activeId;
              const secret = Boolean(combatant.hidden);
              const reveal = !secret || isDm;
              const ratio =
                combatant.maxHp > 0
                  ? Math.max(0, Math.min(1, combatant.hp / combatant.maxHp))
                  : 0;
              const tone = ratio > 0.5 ? '' : ratio > 0.2 ? ' hpbar__fill--hurt' : ' hpbar__fill--crit';
              return (
                <div
                  className={`combatant${active ? ' is-active' : ''}${reveal && combatant.hp <= 0 ? ' is-down' : ''}${secret ? ' is-secret' : ''}`}
                  key={combatant.id}
                >
                  <CombatantPortrait image={portraitOf(combatant)} name={combatant.name} />
                  <div className="combatant__init">
                    {reveal ? (
                      <InitiativeInput
                        value={combatant.initiative}
                        onCommit={(next) => void patchCombatant(combatant.id, { initiative: next })}
                      />
                    ) : (
                      <span className="faint">—</span>
                    )}
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <div className="combatant__name">
                      {combatant.name}
                      {reveal && <span className="faint small">{t(KIND_LABEL[combatant.kind])}</span>}
                      {active && <span className="roll-nat roll-nat--20">{t('ход')}</span>}
                      {secret && (
                        <span className="chip chip--secret" title={t('Игроки видят только имя и фото')}>
                          {t('скрыт')}
                        </span>
                      )}
                      {reveal &&
                        combatant.conditions.map((condition) => (
                          <button
                            key={condition}
                            type="button"
                            className="chip is-active"
                            title={t('Убрать состояние')}
                            onClick={() => void removeCondition(combatant, condition)}
                          >
                            {t(condition)} ×
                          </button>
                        ))}
                    </div>
                    {reveal ? (
                      <>
                        <div className="combatant__sub">
                          <span>{t('КД {ac}', { ac: combatant.ac ?? '—' })}</span>
                          <span>
                            {t('Хиты {hp}/{max}', { hp: combatant.hp, max: combatant.maxHp })}
                          </span>
                          {combatant.notes && <span>{combatant.notes}</span>}
                        </div>
                        <span className="hpbar">
                          <span className={`hpbar__fill${tone}`} style={{ width: `${ratio * 100}%` }} />
                        </span>
                        <div className="row" style={{ gap: '0.3rem', marginTop: '0.35rem' }}>
                          <input
                            className="mini-input"
                            style={{ width: 130 }}
                            placeholder={t('состояние')}
                            value={conditionDraft[combatant.id] ?? ''}
                            list="condition-options"
                            aria-label={t('Состояние для {name}', { name: combatant.name })}
                            onChange={(event) =>
                              setConditionDraft((current) => ({ ...current, [combatant.id]: event.target.value }))
                            }
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') {
                                event.preventDefault();
                                addCondition(combatant);
                              }
                            }}
                          />
                          <Button size="sm" variant="subtle" onClick={() => addCondition(combatant)}>
                            +
                          </Button>
                        </div>
                      </>
                    ) : (
                      <div className="combatant__sub">
                        <span className="faint">{t('КД, хиты и состояния скрыты мастером')}</span>
                      </div>
                    )}
                  </div>

                  <div className="row combatant__actions" style={{ gap: '0.35rem' }}>
                    {reveal && (
                      <>
                        <Button
                          size="sm"
                          variant="subtle"
                          title={t('Ранение')}
                          onClick={() => void patchCombatant(combatant.id, { hp: Math.max(0, combatant.hp - 1) })}
                        >
                          −1
                        </Button>
                        <HpInput
                          value={combatant.hp}
                          onCommit={(next) =>
                            void patchCombatant(combatant.id, {
                              hp: Math.max(0, Math.min(combatant.maxHp || next, next)),
                            })
                          }
                        />
                        <Button
                          size="sm"
                          variant="subtle"
                          title={t('Лечение')}
                          onClick={() =>
                            void patchCombatant(combatant.id, {
                              hp: Math.min(combatant.maxHp || combatant.hp + 1, combatant.hp + 1),
                            })
                          }
                        >
                          +1
                        </Button>
                      </>
                    )}
                    {isDm && combatant.kind !== 'player' && (
                      <Button
                        size="sm"
                        variant={secret ? 'subtle' : 'ghost'}
                        title={secret ? t('Показать игрокам') : t('Скрыть от игроков')}
                        aria-label={secret ? t('Показать игрокам') : t('Скрыть от игроков')}
                        onClick={() => void patchCombatant(combatant.id, { hidden: !secret })}
                      >
                        {secret ? '🙈' : '👁'}
                      </Button>
                    )}
                    {reveal && (
                      <Button
                        size="sm"
                        variant="ghost"
                        title={t('Бросить инициативу')}
                        onClick={() => void rollInitiative(combatant)}
                      >
                        {t('к20')}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="danger"
                      title={t('Убрать из боя')}
                      onClick={() =>
                        void push({
                          combatants: combat.combatants.filter((entry) => entry.id !== combatant.id),
                        })
                      }
                    >
                      ×
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <datalist id="condition-options">
          {CONDITIONS.map((condition) => (
            <option value={condition} key={condition}>
              {t(condition)}
            </option>
          ))}
        </datalist>

        <section className="card" style={{ marginTop: '1rem' }}>
          <h2 className="side-title">{t('Добавить в бой')}</h2>

          <div className="row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
            <select
              className="mini-input"
              style={{ width: 200 }}
              aria-label={t('Добавить персонажа отряда')}
              value=""
              onChange={(event) => addFromParty(event.target.value)}
            >
              <option value="">{t('Персонаж отряда…')}</option>
              {characters.map((character) => (
                <option value={character.id} key={character.id}>
                  {character.name} · {character.summary.level}
                </option>
              ))}
            </select>

            <select
              className="mini-input"
              style={{ width: 200 }}
              aria-label={t('Добавить НПС')}
              value=""
              onChange={(event) => addNpc(event.target.value)}
            >
              <option value="">{t('НПС из заметок…')}</option>
              {state.npcs.map((npc: NpcEntry) => (
                <option value={npc.id} key={npc.id}>
                  {npc.name}
                  {npc.cr ? ` · ${t('ОП {cr}', { cr: npc.cr })}` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="row" style={{ gap: '0.5rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
            <input
              className="mini-input"
              style={{ flex: '1 1 200px' }}
              placeholder={t('Из бестиария: имя существа…')}
              value={monsterQuery}
              aria-label={t('Поиск существа в бестиарии')}
              onChange={(event) => setMonsterQuery(event.target.value)}
            />
            {monsterBusy && <span className="faint small">{t('Ищем…')}</span>}
          </div>

          {monsterHits.length > 0 && (
            <div className="bestiary-hits">
              {monsterHits.map((hit) => (
                <button
                  type="button"
                  className="bestiary-hit"
                  key={hit.slug}
                  onClick={() => void addMonster(hit.slug)}
                >
                  {hit.image && <img src={hit.image} alt="" loading="lazy" />}
                  <span>{hit.titleEn || hit.title}</span>
                  <span className="faint small">{hit.title}</span>
                </button>
              ))}
            </div>
          )}

          <div className="row" style={{ gap: '0.5rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
            <input
              className="mini-input"
              style={{ flex: '1 1 160px' }}
              placeholder={t('Имя противника')}
              value={manualName}
              maxLength={60}
              aria-label={t('Имя противника')}
              onChange={(event) => setManualName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  addManual();
                }
              }}
            />
            <input
              className="mini-input"
              style={{ width: 80 }}
              inputMode="numeric"
              value={manualHp}
              aria-label={t('Хиты противника')}
              onChange={(event) => setManualHp(event.target.value)}
            />
            <Button size="sm" variant="ghost" onClick={addManual} disabled={!manualName.trim()}>
              {t('В бой')}
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
