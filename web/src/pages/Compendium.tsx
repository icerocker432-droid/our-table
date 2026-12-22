import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { CustomCompendium } from '../components/CustomCompendium';
import { recordAltTitle, recordTitle } from '../compendium';
import { useDebounced } from '../hooks';
import { getLang, useT } from '../i18n';
import { Badge, EmptyState, Spinner } from '../ui';
import type { CategoryInfo, CompendiumSummary } from '../types';

export default function Compendium() {
  const t = useT();
  const [categories, setCategories] = useState<CategoryInfo[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CompendiumSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [version, setVersion] = useState(0);
  const debounced = useDebounced(query.trim());
  const requestId = useRef(0);

  useEffect(() => {
    let cancelled = false;
    api
      .categories()
      .then((data) => {
        if (cancelled) return;
        setCategories(data.categories);
        setTotal(data.total);
      })
      .catch((caught) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : t('Ошибка загрузки'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [version, t]);

  useEffect(() => {
    if (debounced.length < 2) {
      setResults([]);
      setSearching(false);
      return undefined;
    }
    const id = ++requestId.current;
    setSearching(true);
    api
      .search(debounced, 30)
      .then((data) => {
        if (id === requestId.current) setResults(data.results);
      })
      .catch(() => {
        if (id === requestId.current) setResults([]);
      })
      .finally(() => {
        if (id === requestId.current) setSearching(false);
      });
    return undefined;
  }, [debounced, version]);

  const searchingActive = query.trim().length >= 2;
  const categoryLabel = useMemo(
    () => new Map(categories.map((category) => [category.key, category])),
    [categories],
  );

  return (
    <main className="page">
      <div className="page-head">
        <div className="page-head__text">
          <span className="eyebrow">{t('Компендиум')}</span>
          <h1>{t('Правила и содержание')}</h1>
          <p>
            {total > 0
              ? t('{total} записей: оригинальные редакционные пересказы Our Table в духе настольных приключений. Названия и механика опираются на SRD 5.2.1.', {
                  total: total.toLocaleString(getLang() === 'en' ? 'en-US' : 'ru-RU'),
                })
              : t('Материалы готовятся к загрузке.')}
          </p>
        </div>
      </div>

      <form
        className="comp-search"
        style={{ marginBottom: '1.25rem' }}
        onSubmit={(event) => event.preventDefault()}
        role="search"
      >
        <span className="comp-search__icon" aria-hidden="true">
          ⌕
        </span>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('Огненный шар, дракон, невидимость, полуэльф…')}
          aria-label={t('Поиск по компендиуму')}
        />
        {searching && <span className="faint small">{t('ищем…')}</span>}
      </form>

      <CustomCompendium onChanged={() => setVersion((value) => value + 1)} />

      {searchingActive ? (
        <section>
          <div className="row row--between" style={{ marginBottom: '0.75rem' }}>
            <h2 style={{ margin: 0 }}>{t('Результаты поиска')}</h2>
            <span className="faint small">
              {t('{n} из {query}', { n: results.length, query: debounced })}
            </span>
          </div>
          {results.length === 0 ? (
            searching ? (
              <Spinner label={t('Ищем по всем разделам…')} />
            ) : (
              <EmptyState
                title={t('Ничего не найдено')}
                text={t('Попробуйте другое слово или проверьте раскладку.')}
              />
            )
          ) : (
            <div className="comp-list">
              {results.map((item) => (
                <Link
                  key={`${item.category}-${item.slug}`}
                  className="comp-row"
                  to={`/compendium/${item.category}/${encodeURIComponent(item.slug)}`}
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
                    <Badge>
                      {t(categoryLabel.get(item.category)?.label ?? item.category)}
                    </Badge>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      ) : loading ? (
        <Spinner />
      ) : error ? (
        <div className="notice">{error}</div>
      ) : (
        <div className="grid grid--cards">
          {categories.map((category) => (
            <Link key={category.key} to={`/compendium/${category.key}`} className="card session-card">
              <div className="row" style={{ gap: '0.65rem' }}>
                <span style={{ fontSize: '1.35rem' }} aria-hidden="true">
                  {category.icon}
                </span>
                <h3 style={{ margin: 0 }}>{t(category.label)}</h3>
              </div>
              <div className="faint small">
                {category.count > 0
                  ? t('{n} записей', { n: category.count })
                  : t('загрузка…')}
              </div>
              <span className="small" style={{ color: 'var(--gold-soft)', marginTop: 'auto' }}>
                {t('Открыть раздел →')}
              </span>
            </Link>
          ))}
        </div>
      )}
    </main>
  );
}
