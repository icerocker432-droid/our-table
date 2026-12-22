import { useEffect, useMemo, useState } from 'react';
import { recordTitle } from '../compendium';
import { useT } from '../i18n';
import { summaries, searchSummaries } from '../local/compendium';
import {
  hasClassSpells,
  itemGroupOf,
  itemKindOf,
  itemWeightOf,
  maxSpellLevelFor,
  spellClassesOf,
  spellFits,
  spellLevelOf,
  spellSchoolOf,
} from '../sheet-picker';
import type { ItemGroup, PickerMode } from '../sheet-picker';
import { normalizeName } from '../sheet-picker';
import { Button, Modal, Spinner } from '../ui';
import type { CharacterSheet, CompendiumSummary } from '../types';

const PAGE = 60;

const EQUIPMENT_GROUPS: Array<{ key: ItemGroup; label: string }> = [
  { key: 'all', label: 'Все' },
  { key: 'weapon', label: 'Оружие' },
  { key: 'armor', label: 'Доспехи' },
  { key: 'tool', label: 'Инструменты' },
  { key: 'other', label: 'Прочее' },
];

const MAGIC_GROUPS: Array<{ key: ItemGroup; label: string }> = [
  { key: 'all', label: 'Все' },
  { key: 'weapon', label: 'Оружие' },
  { key: 'armor', label: 'Доспехи' },
  { key: 'other', label: 'Прочее' },
];

  interface CompendiumPickerProps {
  open: boolean;
  mode: PickerMode;
  sheet: CharacterSheet;
  existing: string[];
  onPick: (summary: CompendiumSummary) => void;
  onCustom: () => void;
  onClose: () => void;
}

/**
 * Compendium-backed "Добавить" dialog for equipment and spells.
 *
 * Everything is filtered on the device: the offline index is already loaded for
 * the sheet tooltips. Equipment is split into mundane gear and magic items, and
 * the spell tab defaults to the character's own class list and castable levels.
 */
export function CompendiumPicker({
  open,
  mode,
  sheet,
  existing,
  onPick,
  onCustom,
  onClose,
}: CompendiumPickerProps) {
  const t = useT();
  const [pool, setPool] = useState<Record<string, CompendiumSummary[]>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'equipment' | 'items'>('equipment');
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<ItemGroup>('all');
  const [visible, setVisible] = useState(PAGE);
  const [classOnly, setClassOnly] = useState(true);
  const [levelOnly, setLevelOnly] = useState(true);

  useEffect(() => {
    if (!open) return undefined;
    setQuery('');
    setVisible(PAGE);
  }, [open]);

  // `pool` is deliberately not a dependency below: this effect owns the pool
  // updates, so listing it would cancel its own request as soon as the data
  // arrives and leave the dialog stuck on the spinner forever.
  useEffect(() => {
    if (!open) return undefined;
    const wanted = mode === 'spells' ? ['spells'] : ['equipment', 'items'];
    const missing = wanted.filter((category) => !pool[category]);
    if (missing.length === 0) {
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    setLoading(true);
    setError('');
    Promise.all(
      missing.map(async (category) => [category, await summaries(category)] as const),
    )
      .then((loaded) => {
        if (cancelled) return;
        setPool((current) => ({ ...current, ...Object.fromEntries(loaded) }));
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : t('Не удалось открыть компендиум'));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, mode]);

  useEffect(() => {
    setVisible(PAGE);
  }, [tab, query, group, classOnly, levelOnly, mode]);

  const className = sheet.className.trim();
  const maxLevel = maxSpellLevelFor(className, sheet.level);
  const spells = pool.spells ?? [];
  const classAvailable = useMemo(
    () => hasClassSpells(spells, className),
    [spells, className],
  );
  const effectiveClassOnly = classOnly && classAvailable;

  const added = useMemo(() => {
    const set = new Set<string>();
    for (const name of existing) set.add(normalizeName(name));
    return set;
  }, [existing]);

  const category = tab;
  const source = mode === 'spells' ? spells : pool[tab] ?? [];

  const results = useMemo(() => {
    const trimmed = query.trim();
    let list = searchSummaries(source, trimmed);

    // Description text is searchable too, so "яда" would otherwise match every
    // item that merely mentions poison. Keep name hits when there are any.
    if (trimmed.length >= 2) {
      const named = list.filter((item) => (item.score ?? 0) > 0);
      if (named.length > 0) list = named;
    }

    if (mode === 'spells') {
      list = list.filter((spell) =>
        spellFits(spell, className, maxLevel, effectiveClassOnly, levelOnly),
      );
      if (trimmed.length < 2) {
        list.sort(
          (a, b) =>
            spellLevelOf(a) - spellLevelOf(b) || a.title.localeCompare(b.title, 'ru'),
        );
      }
    } else {
      if (group !== 'all') {
        list = list.filter((item) => itemGroupOf(item, category) === group);
      }
      if (trimmed.length < 2) {
        list.sort((a, b) => a.title.localeCompare(b.title, 'ru'));
      }
    }

    return list;
  }, [source, query, mode, className, maxLevel, effectiveClassOnly, levelOnly, group, category]);

  const shown = results.slice(0, visible);
  const title = mode === 'spells' ? t('Добавить заклинание') : t('Добавить снаряжение');

  const rowSubtitle = (summary: CompendiumSummary): string => {
    if (mode === 'spells') {
      const level = spellLevelOf(summary);
      const school = spellSchoolOf(summary);
      const levelLabel = level > 0 ? t('{n} ур.', { n: level }) : t('Заговор');
      return [levelLabel, school].filter(Boolean).join(' · ');
    }
    const weight = itemWeightOf(summary);
    return [
      summary.tagline || itemKindOf(summary, category),
      weight > 0 ? t('{weight} фнт.', { weight }) : '',
    ]
      .filter(Boolean)
      .join(' · ');
  };

  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <div className="row row--between picker__foot">
          <Button variant="ghost" size="sm" onClick={onCustom}>
            {mode === 'spells' ? t('Своё заклинание') : t('Своя строка')}
          </Button>
          <Button variant="subtle" size="sm" onClick={onClose}>
            {t('Готово')}
          </Button>
        </div>
      }
    >
      <div className="picker">
        <input
          className="mini-input picker__search"
          type="search"
          placeholder={
            mode === 'spells' ? t('Поиск: огненный шар, лечение…') : t('Поиск: меч, зелье, верёвка…')
          }
          aria-label={t('Поиск по компендиуму')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />

        {mode === 'items' && (
          <div className="tabs picker__tabs" role="tablist" aria-label={t('Раздел снаряжения')}>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'equipment'}
              className={`tabs__tab${tab === 'equipment' ? ' is-active' : ''}`}
              onClick={() => setTab('equipment')}
            >
              {t('Снаряжение')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'items'}
              className={`tabs__tab${tab === 'items' ? ' is-active' : ''}`}
              onClick={() => setTab('items')}
            >
              {t('Магические предметы')}
            </button>
          </div>
        )}

        {mode === 'items' ? (
          <div className="picker__chips" role="group" aria-label={t('Тип предметов')}>
            {(tab === 'equipment' ? EQUIPMENT_GROUPS : MAGIC_GROUPS).map((entry) => (
              <button
                type="button"
                key={entry.key}
                className={`picker__chip${group === entry.key ? ' is-active' : ''}`}
                onClick={() => setGroup(entry.key)}
              >
                {t(entry.label)}
              </button>
            ))}
          </div>
        ) : (
          <div className="picker__filters">
            <label className="picker__check">
              <input
                type="checkbox"
                checked={classOnly}
                disabled={!classAvailable}
                onChange={(event) => setClassOnly(event.target.checked)}
              />
              <span>
                {t('Только мой класс')}
                {className ? ` (${className})` : ''}
              </span>
            </label>
            <label className="picker__check">
              <input
                type="checkbox"
                checked={levelOnly}
                onChange={(event) => setLevelOnly(event.target.checked)}
              />
              <span>{t('Доступные уровни (до {maxLevel})', { maxLevel })}</span>
            </label>
            {className && !classAvailable && (
              <p className="faint small picker__note">
                {t('В компендиуме нет списка заклинаний для класса «{className}» — показаны все.', {
                  className,
                })}
              </p>
            )}
          </div>
        )}

        {loading && <Spinner label={t('Открываем компендиум…')} />}
        {error && <p className="notice">{error}</p>}

        {!loading && !error && (
          <>
            <div className="picker__meta">
              <span>
                {results.length > 0
                  ? t('Найдено: {n}', { n: results.length })
                  : t('Ничего не найдено')}
              </span>
              {query.trim().length === 1 && <span>{t('Введите хотя бы два символа')}</span>}
            </div>

            <div className="picker__list" role="list">
              {shown.map((item) => {
                const isAdded = added.has(normalizeName(item.title));
                const weight = mode === 'items' ? itemWeightOf(item) : 0;
                return (
                  <button
                    type="button"
                    role="listitem"
                    key={`${item.category}-${item.id}`}
                    className={`picker__row${isAdded ? ' is-added' : ''}`}
                    disabled={isAdded}
                    onClick={() => {
                      if (!isAdded) onPick(item);
                    }}
                    title={
                      isAdded
                        ? t('Уже в списке: {name}', { name: recordTitle(item) })
                        : t('Добавить: {name}', { name: recordTitle(item) })
                    }
                  >
                    <span className="picker__text">
                      <strong>{recordTitle(item)}</strong>
                      <span className="picker__sub">{rowSubtitle(item)}</span>
                    </span>
                    <span className="picker__tags">
                      {weight > 0 && (
                        <span className="picker__tag">{t('{weight} фнт.', { weight })}</span>
                      )}
                      {mode === 'spells' && spellClassesOf(item).length > 0 && (
                        <span className="picker__tag">{spellClassesOf(item)[0]}</span>
                      )}
                      {isAdded && (
                        <span className="picker__tag picker__tag--on">{t('в списке')}</span>
                      )}
                    </span>
                    <span className="picker__plus" aria-hidden="true">
                      {isAdded ? '✓' : '+'}
                    </span>
                  </button>
                );
              })}
            </div>

            {visible < results.length && (
              <Button variant="subtle" size="sm" onClick={() => setVisible((n) => n + PAGE)}>
                {t('Показать ещё ({n})', { n: results.length - visible })}
              </Button>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
