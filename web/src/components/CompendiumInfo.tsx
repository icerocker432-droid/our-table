import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useT } from '../i18n';
import { findSummaryByTitle } from '../local/compendium';
import type { CompendiumSummary } from '../types';

/** Minimum distance the popover keeps from the viewport edges. */
const GUTTER = 8;

/**
 * "?" button on an equipment or spell row. Opens a compact compendium card
 * with the same params the compendium page shows, so a phone user can check
 * damage, range, duration and the full text without leaving the sheet.
 */
export function CompendiumInfo({
  category,
  name,
}: {
  category: 'equipment' | 'spells';
  name: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [record, setRecord] = useState<CompendiumSummary | null | undefined>(undefined);
  const rootRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const trimmed = name.trim();

  useEffect(() => {
    setOpen(false);
    setRecord(undefined);
  }, [trimmed, category]);

  useEffect(() => {
    if (!open || record !== undefined) return undefined;
    let cancelled = false;
    findSummaryByTitle(category, trimmed)
      .then(async (found) => {
        // Magic items sit in their own category; an inventory row named after
        // one should still open its card instead of "не найдено".
        if (found || category !== 'equipment') return found;
        return findSummaryByTitle('items', trimmed);
      })
      .then((found) => {
        if (!cancelled) setRecord(found);
      })
      .catch(() => {
        if (!cancelled) setRecord(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, record, category, trimmed]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // The card is anchored to its "?" button, which can sit anywhere in the row.
  // On a phone that pushes part of the card off the left edge, where the page's
  // `overflow-x: clip` hides it for good. Nudge it back inside before paint.
  useLayoutEffect(() => {
    if (!open) return;
    const pop = popRef.current;
    if (!pop) return;
    pop.style.transform = '';
    pop.style.top = '';
    pop.style.bottom = '';

    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = document.documentElement.clientHeight;
    const rect = pop.getBoundingClientRect();

    let shift = 0;
    if (rect.left < GUTTER) shift = GUTTER - rect.left;
    else if (rect.right > viewportWidth - GUTTER) shift = viewportWidth - GUTTER - rect.right;
    if (shift) pop.style.transform = `translateX(${Math.round(shift)}px)`;

    // Flip above the row only when the button itself is on screen and the card
    // would run past the bottom edge; a row below the fold can keep opening
    // downwards, the user just scrolls to it.
    const trigger = rootRef.current?.getBoundingClientRect();
    const triggerVisible = !!trigger && trigger.bottom > 0 && trigger.top < viewportHeight;
    if (
      triggerVisible &&
      rect.bottom > viewportHeight - GUTTER &&
      trigger!.top > pop.offsetHeight + GUTTER
    ) {
      pop.style.top = 'auto';
      pop.style.bottom = 'calc(100% + 6px)';
    }
  }, [open, record]);

  if (trimmed.length < 2) return null;

  const labeled = (record?.params ?? []).filter((param) => param.label);
  const paragraphs = (record?.params ?? []).filter((param) => !param.label);
  const description = paragraphs
    .map((param) => param.text)
    .join('\n')
    .slice(0, 1200);

  return (
    <div className="hint" ref={rootRef}>
      <button
        type="button"
        className={`hint__btn${open ? ' is-open' : ''}`}
        aria-label={t('Подсказка из компендиума: {name}', { name: trimmed })}
        aria-expanded={open}
        title={t('Показать в компендиуме')}
        onClick={() => setOpen((current) => !current)}
      >
        ?
      </button>

      {open && (
        <div
          className="hint__pop"
          role="dialog"
          aria-label={t('Компендиум: {name}', { name: trimmed })}
          ref={popRef}
        >
          {record === undefined && (
            <p className="hint__muted">{t('Ищем в компендиуме…')}</p>
          )}
          {record === null && (
            <p className="hint__muted">
              {t(
                '«{name}» не найдено в компендиуме. Проверьте название — подсказка ищет по точному имени.',
                { name: trimmed },
              )}
            </p>
          )}
          {record && (
            <>
              <div className="hint__head">
                <strong>{record.title}</strong>
                {record.titleEn && <span className="hint__en">{record.titleEn}</span>}
              </div>

              {labeled.length > 0 && (
                <dl className="hint__params">
                  {labeled.map((param) => (
                    <div className="hint__param" key={`${param.label}-${param.text}`}>
                      <dt>{param.label}</dt>
                      <dd>{param.text}</dd>
                    </div>
                  ))}
                </dl>
              )}

              {description && <p className="hint__text">{description}</p>}

              <div className="hint__foot">
                <span className="hint__source">
                  {(record.sources ?? []).map((source) => source.code).join(' · ')}
                </span>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
