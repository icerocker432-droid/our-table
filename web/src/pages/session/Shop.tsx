import { useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { recordTitle } from '../../compendium';
import { useDebounced } from '../../hooks';
import { useT } from '../../i18n';
import { newLocalId } from '../../id';
import { Button, EmptyState, Modal, Spinner, TextField } from '../../ui';
import type { CompendiumSummary, SessionState, Shop, ShopItem } from '../../types';

interface ShopProps {
  state: SessionState;
  isDm: boolean;
  onChange: (patch: Partial<SessionState>) => Promise<string | null>;
}

/** "2 ЗМ", "15 ЗМ 5 СМ", "1 СМ" → price in gold pieces. */
export function parsePrice(text: string): number {
  const rates: Record<string, number> = { ЗМ: 1, СМ: 0.1, ММ: 0.01, ЭМ: 0.5, ПМ: 10 };
  let total = 0;
  for (const match of String(text).matchAll(/(\d+(?:[.,]\d+)?)\s*(ЗМ|СМ|ММ|ЭМ|ПМ)/gi)) {
    total += Number(match[1].replace(',', '.')) * (rates[match[2].toUpperCase()] ?? 0);
  }
  return Math.round(total * 100) / 100;
}

/** Price printed on a compendium record, or 0 when the record has none. */
function priceOf(summary: CompendiumSummary): number {
  const param = (summary.params ?? []).find((entry) => /^стоимость$/i.test(entry.label ?? ''));
  return param ? parsePrice(param.text) : 0;
}

/** The table's shops, including the single shop of older tables. */
export function shopsOf(state: SessionState): Shop[] {
  const shops = Array.isArray(state.shops) ? state.shops : [];
  if (shops.length) return shops;
  const legacy = state.shop;
  if (legacy && (legacy.title || (legacy.items ?? []).length)) {
    return [
      {
        id: 'shop-legacy',
        title: legacy.title ?? '',
        open: Boolean(legacy.open),
        items: Array.isArray(legacy.items) ? legacy.items : [],
      },
    ];
  }
  return [];
}

export function ShopTab({ state, isDm, onChange }: ShopProps) {
  const t = useT();
  const shops = shopsOf(state);
  const [draft, setDraft] = useState<Shop[]>(shops);
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const committed = useRef(JSON.stringify(shops));
  const timer = useRef<number | undefined>(undefined);

  // Remote edits (another DM tab) replace the draft unless we just wrote it.
  useEffect(() => {
    const incoming = shopsOf(state);
    const serialized = JSON.stringify(incoming);
    if (serialized !== committed.current) {
      committed.current = serialized;
      setDraft(incoming);
    }
  }, [state]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  /** Applies a change locally and pushes it to the table after a short pause. */
  const apply = (next: Shop[]) => {
    setDraft(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      committed.current = JSON.stringify(next);
      void onChange({ shops: next, shop: null });
    }, 400);
  };

  const updateShop = (id: string, patch: Partial<Shop>) =>
    apply(draft.map((shop) => (shop.id === id ? { ...shop, ...patch } : shop)));

  const updateItem = (shopId: string, itemId: string, patch: Partial<ShopItem>) =>
    apply(
      draft.map((shop) =>
        shop.id === shopId
          ? {
              ...shop,
              items: shop.items.map((item) => (item.id === itemId ? { ...item, ...patch } : item)),
            }
          : shop,
      ),
    );

  const addShop = () => {
    const shop: Shop = { id: newLocalId(), title: '', open: false, items: [] };
    apply([...draft, shop]);
  };

  const removeShop = (id: string) => {
    const shop = draft.find((entry) => entry.id === id);
    const label = shop?.title || t('Без названия');
    if (!window.confirm(t('Удалить магазин «{name}»?', { name: label }))) return;
    apply(draft.filter((entry) => entry.id !== id));
  };

  const addItem = (shopId: string, item: ShopItem) => {
    apply(
      draft.map((shop) => (shop.id === shopId ? { ...shop, items: [...shop.items, item] } : shop)),
    );
  };

  const removeItem = (shopId: string, itemId: string) => {
    apply(
      draft.map((shop) =>
        shop.id === shopId ? { ...shop, items: shop.items.filter((item) => item.id !== itemId) } : shop,
      ),
    );
  };

  if (!isDm) {
    const open = shops.filter((shop) => shop.open);
    return (
      <div className="combat__scroll">
        {open.map((shop) => (
          <section className="shop-player" key={shop.id}>
            <div className="shop-head">
              <h2 className="shop-head__title">{shop.title || t('Магазин')}</h2>
              <span className="faint small">{t('Цены в золотых монетах')}</span>
            </div>
            {shop.items.length === 0 ? (
              <EmptyState title={t('Магазин пуст')} text={t('Мастер ещё не выложил товары.')} />
            ) : (
              <ul className="shop-list">
                {shop.items.map((item) => (
                  <li className="shop-item" key={item.id}>
                    <div className="shop-item__main">
                      <span className="shop-item__name">{item.name || t('без названия')}</span>
                      <span className="shop-item__price">
                        {item.price} {t('зм')}
                      </span>
                    </div>
                    <div className="shop-item__meta">
                      {item.qty > 0 && <span>{t('В наличии: {n}', { n: item.qty })}</span>}
                      {item.note && <span>{item.note}</span>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    );
  }

  return (
    <div className="combat__scroll">
      <div className="shop-head">
        <h2 className="shop-head__title">{t('Магазины')}</h2>
        <Button onClick={addShop}>{t('Новый магазин')}</Button>
      </div>

      {draft.length === 0 ? (
        <EmptyState
          title={t('Пока нет магазинов')}
          text={t('Создайте магазин, добавьте товары из компендиума и включите его для игроков.')}
          action={<Button onClick={addShop}>{t('Новый магазин')}</Button>}
        />
      ) : (
        draft.map((shop) => {
          const total = shop.items.reduce(
            (sum, item) => sum + (Number(item.price) || 0) * (Number(item.qty) || 0),
            0,
          );
          return (
            <section className="shop-card" key={shop.id}>
              <header className="shop-card__head">
                <input
                  className="mini-input shop-card__title"
                  value={shop.title}
                  placeholder={t('Название магазина')}
                  aria-label={t('Название магазина')}
                  onChange={(event) => updateShop(shop.id, { title: event.target.value })}
                />
                <label className="switch" title={t('Показывать магазин игрокам')}>
                  <input
                    type="checkbox"
                    checked={shop.open}
                    onChange={(event) => updateShop(shop.id, { open: event.target.checked })}
                  />
                  <span className="switch__track" aria-hidden="true">
                    <span className="switch__thumb" />
                  </span>
                  <span className="switch__label">
                    {shop.open ? t('Игроки видят магазин') : t('Игроки не видят магазин')}
                  </span>
                </label>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => removeShop(shop.id)}
                  title={t('Удалить магазин')}
                >
                  ×
                </Button>
              </header>

              <div className="row" style={{ gap: '0.5rem', margin: '0.6rem 0', flexWrap: 'wrap' }}>
                <Button size="sm" onClick={() => setPickerFor(shop.id)}>
                  {t('Добавить из компендиума')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    addItem(shop.id, { id: newLocalId(), name: '', price: 0, qty: 1, note: '' })
                  }
                >
                  {t('Добавить строку')}
                </Button>
                <span className="faint small" style={{ marginLeft: 'auto' }}>
                  {t('Позиций: {n} · на сумму {total} зм', {
                    n: shop.items.length,
                    total: Math.round(total * 100) / 100,
                  })}
                </span>
              </div>

              {shop.items.length === 0 ? (
                <p className="faint small" style={{ margin: 0 }}>
                  {t('Добавьте товары из компендиума или впишите строку вручную.')}
                </p>
              ) : (
                <ul className="shop-list">
                  {shop.items.map((item) => (
                    <li className="shop-item shop-item--edit" key={item.id}>
                      <input
                        className="mini-input shop-item__name"
                        value={item.name}
                        placeholder={t('Название товара')}
                        aria-label={t('Название товара')}
                        onChange={(event) => updateItem(shop.id, item.id, { name: event.target.value })}
                      />
                      <input
                        className="mini-input shop-item__price"
                        type="number"
                        min={0}
                        step="0.01"
                        value={item.price}
                        aria-label={t('Цена, ЗМ')}
                        onChange={(event) =>
                          updateItem(shop.id, item.id, { price: Number(event.target.value) || 0 })
                        }
                      />
                      <span className="faint small">{t('зм')}</span>
                      <input
                        className="mini-input shop-item__qty"
                        type="number"
                        min={0}
                        value={item.qty}
                        aria-label={t('В наличии')}
                        onChange={(event) =>
                          updateItem(shop.id, item.id, { qty: Number(event.target.value) || 0 })
                        }
                      />
                      <input
                        className="mini-input shop-item__note"
                        value={item.note}
                        placeholder={t('заметка')}
                        aria-label={t('Заметка к товару')}
                        onChange={(event) => updateItem(shop.id, item.id, { note: event.target.value })}
                      />
                      <Button
                        size="sm"
                        variant="danger"
                        title={t('Убрать товар')}
                        aria-label={t('Убрать товар')}
                        onClick={() => removeItem(shop.id, item.id)}
                      >
                        ×
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })
      )}

      <ShopPicker
        open={Boolean(pickerFor)}
        onClose={() => setPickerFor(null)}
        onPick={(item) => {
          if (pickerFor) addItem(pickerFor, item);
          setPickerFor(null);
        }}
      />
    </div>
  );
}

interface ShopPickerProps {
  open: boolean;
  onClose: () => void;
  onPick: (item: ShopItem) => void;
}

/** Small compendium search: equipment and magic items, with their price. */
function ShopPicker({ open, onClose, onPick }: ShopPickerProps) {
  const t = useT();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<Array<CompendiumSummary & { shopCategory: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const debounced = useDebounced(query.trim(), 250);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setLoading(true);
    setError('');
    Promise.all([
      api.compendium('equipment', { q: debounced, limit: 24 }).catch(() => ({ items: [] })),
      api.compendium('items', { q: debounced, limit: 24 }).catch(() => ({ items: [] })),
    ])
      .then(([equipment, magic]) => {
        if (cancelled) return;
        setItems([
          ...equipment.items.map((item) => ({ ...item, shopCategory: 'equipment' })),
          ...magic.items.map((item) => ({ ...item, shopCategory: 'items' })),
        ]);
      })
      .catch((caught) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : t('Ошибка'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, debounced, t]);

  return (
    <Modal open={open} title={t('Добавить из компендиума')} onClose={onClose}>
      <div className="stack">
        <TextField
          label={t('Поиск')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('меч, зелье, верёвка…')}
          autoFocus
        />
        {loading ? (
          <Spinner label={t('Ищем…')} />
        ) : error ? (
          <div className="notice">{error}</div>
        ) : items.length === 0 ? (
          <EmptyState title={t('Ничего не найдено')} text={t('Попробуйте другое слово.')} />
        ) : (
          <ul className="shop-picker">
            {items.map((item) => (
              <li key={`${item.category}-${item.id}`}>
                <button
                  type="button"
                  className="shop-picker__row"
                  onClick={() =>
                    onPick({
                      id: newLocalId(),
                      name: recordTitle(item),
                      price: priceOf(item),
                      qty: 1,
                      note: '',
                      slug: item.slug,
                      category: item.shopCategory,
                    })
                  }
                >
                  <span className="shop-picker__name">{recordTitle(item)}</span>
                  <span className="faint small">
                    {priceOf(item) > 0 ? `${priceOf(item)} ${t('зм')}` : t('без цены')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
