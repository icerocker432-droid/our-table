import { useState } from 'react';
import { Link } from 'react-router-dom';
import { newLocalId } from '../../id';
import { useT } from '../../i18n';
import { useToast } from '../../toast';
import { Badge, Button, EmptyState } from '../../ui';
import type { Combatant, NpcEntry, SessionState } from '../../types';

interface AdventureTabProps {
  state: SessionState;
  onChange: (patch: Partial<SessionState>) => Promise<string | null>;
}

const sameNpc = (left: NpcEntry, right: NpcEntry): boolean =>
  (Boolean(left.slug) && left.slug === right.slug) ||
  left.name.trim().toLowerCase() === right.name.trim().toLowerCase();

export function AdventureTab({ state, onChange }: AdventureTabProps) {
  const t = useT();
  const { notify } = useToast();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const adventure = state.adventure;

  const push = async (key: string, patch: Partial<SessionState>): Promise<boolean> => {
    setBusy(key);
    const failure = await onChange(patch);
    setBusy('');
    setError(failure ?? '');
    return !failure;
  };

  const addToCombat = async (npc: NpcEntry) => {
    const weapons = (npc.weapons ?? [])
      .map((weapon) => `${weapon.name}${weapon.damage ? ` (${weapon.damage})` : ''}`)
      .join(', ');
    const combatant: Combatant = {
      id: newLocalId('combat'),
      name: npc.name,
      initiative: 0,
      hp: npc.hp ?? 0,
      maxHp: npc.hp ?? 0,
      ac: npc.ac,
      notes: [npc.cr ? t('ОП {cr}', { cr: npc.cr }) : '', weapons].filter(Boolean).join(' · '),
      kind: 'monster',
      conditions: [],
      ...(npc.image ? { image: npc.image } : {}),
    };
    const ok = await push(`combat-${npc.id}`, {
      combat: { ...state.combat, combatants: [...state.combat.combatants, combatant] },
    });
    if (ok) notify(t('{name} добавлен в бой', { name: npc.name }), 'success');
  };

  const addToNotes = async (npc: NpcEntry) => {
    if (state.npcs.some((entry) => sameNpc(entry, npc))) {
      notify(t('Этот противник уже есть в заметках'), 'info');
      return;
    }
    const ok = await push(`notes-${npc.id}`, {
      npcs: [...state.npcs, { ...npc, id: newLocalId('npc') }],
    });
    if (ok) notify(t('{name} добавлен в заметки', { name: npc.name }), 'success');
  };

  const clearAdventure = async () => {
    if (!adventure) return;
    if (
      !window.confirm(
        t(
          'Убрать «{title}» со стола? Игроки перестанут видеть сцены, но копия останется в ваших приключениях на устройстве.',
          { title: adventure.title },
        ),
      )
    ) {
      return;
    }
    await push('clear', { adventure: null });
  };

  if (!adventure) {
    return (
      <div className="combat__scroll">
        <EmptyState
          title={t('Приключение не опубликовано')}
          text={t(
            'Подготовьте приключение на устройстве, откройте его и нажмите «Опубликовать в стол». Сцены и противники появятся здесь.',
          )}
          action={
            <Link to="/adventures" className="btn btn--primary btn--md">
              {t('Мои приключения')}
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="combat__scroll">
      {error && <div className="notice notice--inline">{error}</div>}

      <section className="card">
        <div className="adv-run__head">
          <div>
            <span className="eyebrow">{t('Приключение на столе')}</span>
            <h2>{adventure.title}</h2>
          </div>
          <div className="row">
            {adventure.levelRange && <Badge tone="gold">{adventure.levelRange}</Badge>}
            <Link to={`/adventures/${adventure.id}`} className="btn btn--subtle btn--sm">
              {t('Открыть подготовку')}
            </Link>
          </div>
        </div>
        {adventure.summary && <p className="muted">{adventure.summary}</p>}
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="faint small">
            {t('{scenes} сцен · {npcs} противн.', {
              scenes: adventure.scenes.length,
              npcs: adventure.npcs.length,
            })}
          </span>
          <Button
            size="sm"
            variant="danger"
            loading={busy === 'clear'}
            onClick={() => void clearAdventure()}
          >
            {t('Убрать из стола')}
          </Button>
        </div>
      </section>

      <section className="card" style={{ marginTop: '0.9rem' }}>
        <h2 className="side-title">
          {t('Сцены')}
          <span className="faint small">{adventure.scenes.length}</span>
        </h2>

        {adventure.scenes.length === 0 ? (
          <p className="faint small" style={{ margin: 0 }}>
            {t('В приключении пока нет сцен. Добавьте их в редакторе и опубликуйте заново.')}
          </p>
        ) : (
          <div className="scene-list">
            {adventure.scenes.map((scene, index) => (
              <article className="scene-run" key={scene.id}>
                <header className="scene-run__head">
                  <span className="scene-card__num" aria-hidden="true">
                    {index + 1}
                  </span>
                  <h3>{scene.title || t('Сцена {n}', { n: index + 1 })}</h3>
                </header>
                {scene.description ? (
                  <p className="adv-text">{scene.description}</p>
                ) : (
                  <p className="faint small">{t('Описание не заполнено.')}</p>
                )}
                {scene.encounter && (
                  <div className="scene-run__encounter">
                    <span className="side-title">{t('Столкновение')}</span>
                    <p className="adv-text">{scene.encounter}</p>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="card" style={{ marginTop: '0.9rem' }}>
        <h2 className="side-title">
          {t('Противники')}
          <span className="faint small">{adventure.npcs.length}</span>
        </h2>

        {adventure.npcs.length === 0 ? (
          <p className="faint small" style={{ margin: 0 }}>
            {t('Противники не добавлены. Это можно сделать в редакторе приключения.')}
          </p>
        ) : (
          adventure.npcs.map((npc) => (
            <div className="party-item adv-npc" key={npc.id}>
              <span className="party-item__name">
                {npc.slug ? (
                  <Link to={`/compendium/monsters/${npc.slug}`}>{npc.name}</Link>
                ) : (
                  npc.name
                )}
                <span className="faint small" style={{ display: 'block' }}>
                  {t('КД {ac} · Хиты {hp}', { ac: npc.ac ?? '—', hp: npc.hp ?? '—' })}
                  {npc.cr ? ` · ${t('ОП {cr}', { cr: npc.cr })}` : ''}
                </span>
                {npc.weapons && npc.weapons.length > 0 && (
                  <span className="faint small" style={{ display: 'block' }}>
                    {npc.weapons
                      .map((weapon) => `${weapon.name}${weapon.damage ? ` (${weapon.damage})` : ''}`)
                      .join(', ')}
                  </span>
                )}
              </span>
              <Button
                size="sm"
                variant="ghost"
                loading={busy === `combat-${npc.id}`}
                disabled={Boolean(busy) && busy !== `combat-${npc.id}`}
                onClick={() => void addToCombat(npc)}
              >
                {t('В бой')}
              </Button>
              <Button
                size="sm"
                variant="subtle"
                loading={busy === `notes-${npc.id}`}
                disabled={Boolean(busy) && busy !== `notes-${npc.id}`}
                onClick={() => void addToNotes(npc)}
              >
                {t('В заметки')}
              </Button>
            </div>
          ))
        )}
      </section>

      {(adventure.rewards || adventure.notes) && (
        <section className="card" style={{ marginTop: '0.9rem' }}>
          {adventure.rewards && (
            <div>
              <h2 className="side-title">{t('Награды')}</h2>
              <p className="adv-text">{adventure.rewards}</p>
            </div>
          )}
          {adventure.notes && (
            <div className={adventure.rewards ? 'card__section' : ''}>
              <h2 className="side-title">{t('Заметки мастера')}</h2>
              <p className="adv-text">{adventure.notes}</p>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
