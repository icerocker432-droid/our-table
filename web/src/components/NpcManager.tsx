import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useDebounced } from '../hooks';
import { recordTitle } from '../compendium';
import { useT } from '../i18n';
import { newLocalId } from '../id';
import { useToast } from '../toast';
import { Button } from '../ui';
import type { CompendiumSummary, NpcEntry, NpcWeapon } from '../types';

interface NpcManagerProps {
  npcs: NpcEntry[];
  onChange: (next: NpcEntry[]) => Promise<string | null> | void;
}

type NpcChange = (next: NpcEntry[]) => Promise<boolean>;

const asNumber = (value: string): number | null => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : null;
};

const npcFromSummary = (summary: CompendiumSummary): NpcEntry => {
  const meta = (summary.meta ?? {}) as { ac?: number | null; hp?: number | null; cr?: string };
  return {
    id: newLocalId('npc'),
    name: summary.title,
    description: summary.tagline ?? '',
    ac: meta.ac ?? null,
    hp: meta.hp ?? null,
    cr: meta.cr ?? '',
    image: summary.image || undefined,
    slug: summary.slug,
    weapons: [],
  };
};

function weaponDamage(summary: CompendiumSummary): string {
  const damage = summary.params?.find((param) => /^урон$/i.test(param.label ?? ''));
  if (damage?.text) return damage.text;
  const printed = summary.params?.find((param) => /\d+\s*[кd]\s*\d+/i.test(param.text ?? ''));
  return printed?.text ?? '';
}

function WeaponPicker({ onAdd }: { onAdd: (weapon: NpcWeapon) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CompendiumSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const debounced = useDebounced(query, 300);

  useEffect(() => {
    const term = debounced.trim();
    if (!open || term.length < 2) {
      setResults([]);
      setSearching(false);
      return undefined;
    }

    let cancelled = false;
    setSearching(true);
    api
      .compendium('equipment', { q: term, limit: 12 })
      .then((data) => {
        if (cancelled) return;
        setResults(data.items.filter((item) => /оружи/i.test(item.params?.[0]?.text ?? '')));
      })
      .catch(() => {
        if (!cancelled) setResults([]);
      })
      .finally(() => {
        if (!cancelled) setSearching(false);
      });

    return () => {
      cancelled = true;
    };
  }, [debounced, open]);

  return (
    <div style={{ marginTop: '0.35rem' }}>
      <Button size="sm" variant="subtle" onClick={() => setOpen((value) => !value)}>
        {open ? t('Скрыть поиск оружия') : t('+ Оружие из компендиума')}
      </Button>
      {open && (
        <div style={{ marginTop: '0.35rem' }}>
          <input
            className="mini-input"
            style={{ width: '100%' }}
            value={query}
            maxLength={60}
            placeholder={t('Длинный меч, лук, кинжал…')}
            aria-label={t('Поиск оружия в компендиуме')}
            onChange={(event) => setQuery(event.target.value)}
          />
          {searching && <p className="faint small">{t('Ищем…')}</p>}
          {!searching && query.trim().length >= 2 && results.length === 0 && (
            <p className="faint small">{t('Оружие не найдено.')}</p>
          )}
          {results.map((item) => (
            <button
              type="button"
              className="chip"
              key={item.slug}
              style={{ margin: '0.25rem 0.25rem 0 0' }}
              onClick={() => {
                onAdd({
                  id: newLocalId('weapon'),
                  name: recordTitle(item),
                  damage: weaponDamage(item),
                });
                setQuery('');
                setResults([]);
              }}
            >
              {recordTitle(item)}
              {weaponDamage(item) ? ` · ${weaponDamage(item)}` : ''}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function WeaponList({
  weapons,
  onChange,
}: {
  weapons: NpcWeapon[];
  onChange: (next: NpcWeapon[]) => void;
}) {
  const t = useT();
  return (
    <div style={{ marginTop: '0.35rem' }}>
      {weapons.length > 0 && (
        <div className="stack" style={{ gap: '0.25rem' }}>
          {weapons.map((weapon) => (
            <div className="row row--between" key={weapon.id}>
              <span className="small">
                {weapon.name}
                {weapon.damage && <span className="faint"> · {weapon.damage}</span>}
              </span>
              <button
                type="button"
                className="iconbtn iconbtn--danger"
                title={t('Убрать оружие')}
                aria-label={t('Убрать {name}', { name: weapon.name })}
                onClick={() => onChange(weapons.filter((entry) => entry.id !== weapon.id))}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      <WeaponPicker onAdd={(weapon) => onChange([...weapons, weapon])} />
    </div>
  );
}

function NpcEditCard({
  npc,
  busy,
  onSave,
  onCancel,
}: {
  npc: NpcEntry;
  busy: boolean;
  onSave: (next: NpcEntry) => Promise<boolean>;
  onCancel: () => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState<NpcEntry>(() => ({
    ...npc,
    weapons: [...(npc.weapons ?? [])],
  }));
  const [error, setError] = useState('');

  const patch = (value: Partial<NpcEntry>) => setDraft((current) => ({ ...current, ...value }));

  const save = async () => {
    if (!draft.name.trim()) {
      setError(t('Укажите имя противника'));
      return;
    }
    if (await onSave({ ...draft, name: draft.name.trim() })) setError('');
  };

  return (
    <article className="npc-card">
      {error && <div className="notice notice--inline">{error}</div>}
      <div className="npc-card__grid">
        <label className="field">
          <span className="field__label">{t('Имя')}</span>
          <input
            className="mini-input"
            value={draft.name}
            maxLength={120}
            onChange={(event) => patch({ name: event.target.value })}
          />
        </label>
        <label className="field">
          <span className="field__label">{t('КД')}</span>
          <input
            className="mini-input"
            inputMode="numeric"
            value={draft.ac ?? ''}
            aria-label={t('Класс доспеха')}
            onChange={(event) => patch({ ac: asNumber(event.target.value) })}
          />
        </label>
        <label className="field">
          <span className="field__label">{t('Хиты')}</span>
          <input
            className="mini-input"
            inputMode="numeric"
            value={draft.hp ?? ''}
            aria-label={t('Хиты')}
            onChange={(event) => patch({ hp: asNumber(event.target.value) })}
          />
        </label>
        <label className="field">
          <span className="field__label">{t('ОП')}</span>
          <input
            className="mini-input"
            value={draft.cr}
            maxLength={12}
            aria-label={t('Опасность')}
            onChange={(event) => patch({ cr: event.target.value })}
          />
        </label>
      </div>

      <label className="field" style={{ marginTop: '0.4rem' }}>
        <span className="field__label">{t('Описание')}</span>
        <textarea
          className="field__input field__input--area"
          style={{ minHeight: 70 }}
          value={draft.description}
          maxLength={4000}
          rows={3}
          onChange={(event) => patch({ description: event.target.value })}
        />
      </label>

      <WeaponList
        weapons={draft.weapons ?? []}
        onChange={(weapons) => patch({ weapons })}
      />

      <div className="row" style={{ justifyContent: 'flex-end', gap: '0.35rem', marginTop: '0.5rem' }}>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {t('Отмена')}
        </Button>
        <Button size="sm" onClick={() => void save()} loading={busy}>
          {t('Сохранить')}
        </Button>
      </div>
    </article>
  );
}

export function NpcManager({ npcs, onChange }: NpcManagerProps) {
  const t = useT();
  const { notify } = useToast();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CompendiumSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manual, setManual] = useState({
    name: '',
    ac: '',
    hp: '',
    cr: '',
    weapons: [] as NpcWeapon[],
  });
  const [error, setError] = useState('');
  const debounced = useDebounced(query, 350);

  const commit: NpcChange = async (next) => {
    setBusy(true);
    try {
      const failure = await onChange(next);
      if (failure) {
        setError(failure);
        return false;
      }
      setError('');
      return true;
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const term = debounced.trim();
    if (term.length < 2) {
      setResults([]);
      setSearching(false);
      return undefined;
    }

    let cancelled = false;
    setSearching(true);
    api
      .compendium('monsters', { q: term, limit: 8 })
      .then((data) => {
        if (!cancelled) setResults(data.items);
      })
      .catch(() => {
        if (!cancelled) setResults([]);
      })
      .finally(() => {
        if (!cancelled) setSearching(false);
      });

    return () => {
      cancelled = true;
    };
  }, [debounced]);

  const addSummary = async (summary: CompendiumSummary) => {
    if (npcs.some((npc) => npc.slug === summary.slug || npc.name === summary.title)) {
      setError(t('Этот противник уже добавлен'));
      return;
    }
    const ok = await commit([...npcs, npcFromSummary(summary)]);
    if (ok) {
      setQuery('');
      setResults([]);
      notify(t('{name} добавлен', { name: summary.title }), 'success');
    }
  };

  const addManual = async () => {
    const name = manual.name.trim();
    if (!name) {
      setError(t('Укажите имя противника'));
      return;
    }
    if (npcs.some((npc) => npc.name.toLowerCase() === name.toLowerCase())) {
      setError(t('Такой противник уже добавлен'));
      return;
    }
    const ok = await commit([
      ...npcs,
      {
        id: newLocalId('npc'),
        name,
        description: '',
        ac: asNumber(manual.ac),
        hp: asNumber(manual.hp),
        cr: manual.cr.trim(),
        weapons: manual.weapons,
      },
    ]);
    if (ok) {
      setManual({ name: '', ac: '', hp: '', cr: '', weapons: [] });
      setManualOpen(false);
      notify(t('{name} добавлен', { name }), 'success');
    }
  };

  const saveNpc = async (next: NpcEntry): Promise<boolean> => {
    const ok = await commit(npcs.map((npc) => (npc.id === next.id ? next : npc)));
    if (ok) setEditingId(null);
    return ok;
  };

  const removeNpc = async (npc: NpcEntry) => {
    await commit(npcs.filter((entry) => entry.id !== npc.id));
  };

  return (
    <section className="card">
      <div className="row row--between" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
        <h2 className="side-title" style={{ margin: 0, gap: '0.45rem' }}>
          {t('НПС и противники')}
          <span className="faint small">{npcs.length}</span>
        </h2>
        <Button size="sm" variant="subtle" onClick={() => setManualOpen((value) => !value)}>
          {manualOpen ? t('Скрыть') : t('+ Свой противник')}
        </Button>
      </div>

      {error && <div className="notice notice--inline">{error}</div>}

      <input
        className="mini-input"
        style={{ width: '100%', marginTop: '0.6rem' }}
        placeholder={t('Поиск по бестиарию…')}
        value={query}
        maxLength={60}
        aria-label={t('Поиск противника в бестиарии')}
        onChange={(event) => setQuery(event.target.value)}
      />

      {query.trim().length >= 2 && (
        <div className="adv-search">
          {searching && <p className="faint small">{t('Ищем…')}</p>}
          {!searching && results.length === 0 && (
            <p className="faint small">{t('Ничего не найдено в бестиарии.')}</p>
          )}
          {results.map((summary) => (
            <div className="party-item" key={summary.id}>
              <span className="party-item__name">
                <Link to={`/compendium/monsters/${encodeURIComponent(summary.slug)}`}>
                  {summary.title}
                </Link>
                <span className="faint small" style={{ display: 'block' }}>
                  {summary.tagline || t('бестиарий')}
                </span>
              </span>
              <Button size="sm" variant="subtle" onClick={() => void addSummary(summary)}>
                {t('Добавить')}
              </Button>
            </div>
          ))}
        </div>
      )}

      {manualOpen && (
        <article className="npc-card">
          <div className="row row--between" style={{ marginBottom: '0.4rem' }}>
            <strong className="small">{t('Свой противник')}</strong>
            <span className="faint small">{t('статы можно менять позже')}</span>
          </div>
          <div className="npc-card__grid">
            <label className="field" style={{ gridColumn: '1 / -1' }}>
              <span className="field__label">{t('Имя')}</span>
              <input
                className="mini-input"
                value={manual.name}
                maxLength={120}
                placeholder={t('Например, Гоблин-шаман')}
                aria-label={t('Имя своего противника')}
                onChange={(event) => setManual((current) => ({ ...current, name: event.target.value }))}
              />
            </label>
            <label className="field">
              <span className="field__label">{t('КД')}</span>
              <input
                className="mini-input"
                inputMode="numeric"
                value={manual.ac}
                placeholder="15"
                aria-label={t('Класс доспеха своего противника')}
                onChange={(event) => setManual((current) => ({ ...current, ac: event.target.value }))}
              />
            </label>
            <label className="field">
              <span className="field__label">{t('Хиты')}</span>
              <input
                className="mini-input"
                inputMode="numeric"
                value={manual.hp}
                placeholder="22"
                aria-label={t('Хиты своего противника')}
                onChange={(event) => setManual((current) => ({ ...current, hp: event.target.value }))}
              />
            </label>
            <label className="field">
              <span className="field__label">{t('ОП')}</span>
              <input
                className="mini-input"
                value={manual.cr}
                maxLength={12}
                placeholder="1"
                aria-label={t('Опасность своего противника')}
                onChange={(event) => setManual((current) => ({ ...current, cr: event.target.value }))}
              />
            </label>
          </div>

          <WeaponList
            weapons={manual.weapons}
            onChange={(weapons) => setManual((current) => ({ ...current, weapons }))}
          />

          <div className="row" style={{ justifyContent: 'flex-end', marginTop: '0.5rem' }}>
            <Button size="sm" variant="ghost" onClick={() => setManualOpen(false)}>
              {t('Отмена')}
            </Button>
            <Button size="sm" onClick={() => void addManual()} loading={busy} disabled={!manual.name.trim()}>
              {t('Добавить')}
            </Button>
          </div>
        </article>
      )}

      <div style={{ marginTop: '0.6rem' }}>
        {npcs.length === 0 ? (
          <p className="faint small" style={{ margin: 0 }}>
            {t('Добавьте противников из бестиария или создайте своего — потом их можно отправить в бой.')}
          </p>
        ) : (
          npcs.map((npc) =>
            editingId === npc.id ? (
              <NpcEditCard
                key={npc.id}
                npc={npc}
                busy={busy}
                onSave={saveNpc}
                onCancel={() => setEditingId(null)}
              />
            ) : (
              <div className="party-item" key={npc.id}>
                <span className="party-item__name">
                  {npc.slug ? (
                    <Link to={`/compendium/monsters/${encodeURIComponent(npc.slug)}`}>
                      {npc.name}
                    </Link>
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
                <div className="row" style={{ gap: '0.2rem', flexWrap: 'nowrap' }}>
                  <Button
                    size="sm"
                    variant="subtle"
                    title={t('Изменить статы')}
                    onClick={() => setEditingId(npc.id)}
                  >
                    {t('Изменить')}
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    title={t('Убрать противника')}
                    onClick={() => void removeNpc(npc)}
                  >
                    ×
                  </Button>
                </div>
              </div>
            ),
          )
        )}
      </div>
    </section>
  );
}
