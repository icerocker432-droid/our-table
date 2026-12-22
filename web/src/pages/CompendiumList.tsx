import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { CATEGORY_LABELS, FACET_LABELS, facetValueLabel, recordAltTitle, recordTitle } from '../compendium';
import { useDebounced } from '../hooks';
import { getLang, useT } from '../i18n';
import { Badge, Button, EmptyState, Spinner } from '../ui';
import type { CompendiumSummary } from '../types';

const PAGE_SIZE = 60;

export default function CompendiumList() {
  const { category = '' } = useParams();
  const t = useT();
  const label = t(CATEGORY_LABELS[category] ?? category);

  const [items, setItems] = useState<CompendiumSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [facets, setFacets] = useState<Record<string, string[]>>({});
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const debounced = useDebounced(query.trim(), 300);
  const requestId = useRef(0);

  useEffect(() => {
    setFilters({});
    setQuery('');
    api.facets(category).then(setFacets).catch(() => setFacets({}));
  }, [category]);

  const buildParams = useCallback(
    (offset: number) => ({
      q: debounced,
      limit: PAGE_SIZE,
      offset,
      ...filters,
    }),
    [debounced, filters],
  );

  useEffect(() => {
    const id = ++requestId.current;
    setLoading(true);
    api
      .compendium(category, buildParams(0))
      .then((data) => {
        if (id !== requestId.current) return;
        setItems(data.items);
        setTotal(data.total);
        setHasMore(data.hasMore);
        setError('');
      })
      .catch((caught) => {
        if (id === requestId.current) setError(caught instanceof Error ? caught.message : t('Ошибка'));
      })
      .finally(() => {
        if (id === requestId.current) setLoading(false);
      });
  }, [category, buildParams, t]);

  const loadMore = async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      const data = await api.compendium(category, buildParams(items.length));
      setItems((current) => [...current, ...data.items]);
      setHasMore(data.hasMore);
      setTotal(data.total);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('Ошибка'));
    } finally {
      setLoadingMore(false);
    }
  };

  const facetKeys = Object.keys(facets).filter(
    (key) => key !== 'sources' && Array.isArray(facets[key]) && facets[key].length > 1,
  );
  const activeCount = Object.values(filters).filter(Boolean).length;

  return (
    <main className="page">
      <div className="page-head">
        <div className="page-head__text">
          <Link to="/compendium" className="small">
            ← {t('Компендиум')}
          </Link>
          <h1 style={{ marginTop: '0.25rem' }}>{label}</h1>
          <p>
            {loading
              ? t('Загружаем…')
              : t('{total} записей', {
                  total: total.toLocaleString(getLang() === 'en' ? 'en-US' : 'ru-RU'),
                })}
            {debounced && !loading ? t(' по запросу «{query}»', { query: debounced }) : ''}
          </p>
        </div>
      </div>

      <div className="stack" style={{ marginBottom: '1rem' }}>
        <form className="comp-search" onSubmit={(event) => event.preventDefault()} role="search">
          <span className="comp-search__icon" aria-hidden="true">
            ⌕
          </span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('Поиск в разделе «{label}»', { label })}
            aria-label={t('Поиск в разделе {label}', { label })}
          />
          {query && (
            <Button variant="subtle" size="sm" onClick={() => setQuery('')}>
              {t('Сбросить')}
            </Button>
          )}
        </form>

        {facetKeys.length > 0 && (
          <div className="comp-toolbar">
            {facetKeys.map((key) => (
              <select
                key={key}
                className="select-inline"
                aria-label={t(FACET_LABELS[key] ?? key)}
                value={filters[key] ?? ''}
                onChange={(event) => {
                  const value = event.target.value;
                  setFilters((current) => {
                    const next = { ...current };
                    if (value) next[key] = value;
                    else delete next[key];
                    return next;
                  });
                }}
              >
                <option value="">
                  {t('{label}: все', { label: t(FACET_LABELS[key] ?? key) })}
                </option>
                {facets[key].map((value) => (
                  <option key={value} value={value}>
                    {facetValueLabel(key, value)}
                  </option>
                ))}
              </select>
            ))}
            {activeCount > 0 && (
              <Button variant="subtle" size="sm" onClick={() => setFilters({})}>
                {t('Сбросить фильтры ({n})', { n: activeCount })}
              </Button>
            )}
          </div>
        )}
      </div>

      {error && <div className="notice">{error}</div>}

      {loading ? (
        <Spinner label={t('Загружаем записи…')} />
      ) : items.length === 0 ? (
        <EmptyState
          title={t('Ничего не найдено')}
          text={t('Попробуйте изменить запрос или сбросить фильтры.')}
          action={
            (activeCount > 0 || query) && (
              <Button
                variant="ghost"
                onClick={() => {
                  setFilters({});
                  setQuery('');
                }}
              >
                {t('Сбросить всё')}
              </Button>
            )
          }
        />
      ) : (
        <>
          <div className="comp-list">
            {items.map((item) => (
              <Link
                key={item.slug}
                className="comp-row"
                to={`/compendium/${category}/${encodeURIComponent(item.slug)}`}
              >
                <div className="comp-row__main">
                  <div className="comp-row__title">
                    {recordTitle(item)}
                    {recordAltTitle(item) && (
                      <span className="comp-row__en">{recordAltTitle(item)}</span>
                    )}
                  </div>
                  {item.tagline && <div className="comp-row__sub">{item.tagline}</div>}
                </div>
                <div className="comp-row__side">
                  {item.sources?.[0] && <Badge tone="gold">{item.sources[0].code}</Badge>}
                  <span aria-hidden="true">›</span>
                </div>
              </Link>
            ))}
          </div>

          {hasMore && (
            <div className="row row--end" style={{ marginTop: '1rem' }}>
              <span className="faint small">
                {t('показано {n} из {total}', { n: items.length, total })}
              </span>
              <Button variant="ghost" onClick={loadMore} loading={loadingMore}>
                {t('Показать ещё')}
              </Button>
            </div>
          )}
        </>
      )}
    </main>
  );
}
