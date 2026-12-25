// Compendium browsing + global search over scraped dnd.su content.
import { Router } from 'express';
import {
  CATEGORIES,
  isCategory,
  loadCategory,
  loadFacets,
  loadMeta,
  loadSearchIndex,
  matchesQuery,
  scoreRecord,
  summarize,
} from '../compendium.mjs';
import { requireAuth } from '../auth.mjs';
import {
  canAuthor,
  createCustomRecord,
  deleteCustomRecord,
  listCustomRecords,
  updateCustomRecord,
  validateInput,
} from '../custom-compendium.mjs';
import {
  createPersonalRecord,
  deletePersonalOverride,
  deletePersonalRecord,
  getPersonalOverride,
  listPersonalOverrides,
  listPersonalRecords,
  savePersonalOverride,
  updatePersonalRecord,
  validatePersonalOverride,
} from '../personal-compendium.mjs';
import {
  deleteOverride,
  getOverride,
  listOverrides,
  saveOverride,
  validateOverride,
} from '../compendium-overrides.mjs';
import { badRequest } from '../lib/util.mjs';

export const compendiumRouter = Router();
compendiumRouter.use(requireAuth);

const tokenize = (query) =>
  String(query || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .split(/[^a-zа-я0-9]+/i)
    .filter((token) => token.length > 0);

/** Maps a facet key to the field it filters on. */
function fieldValue(record, key) {
  switch (key) {
    case 'level':
      return record.spell?.level;
    case 'school':
      return record.spell?.school;
    case 'class':
      return record.spell?.classes;
    case 'cr':
      return record.monster?.cr;
    case 'type':
      return record.monster?.type ?? record.item?.type;
    case 'size':
      return record.monster?.size;
    case 'rarity':
      return record.item?.rarity;
    case 'tags':
      return [
        record.spell?.concentration ? 'Концентрация' : null,
        record.spell?.ritual ? 'Ритуал' : null,
      ].filter(Boolean);
    default:
      return null;
  }
}

function applyFilters(records, filters) {
  return filters.reduce((list, { key, value }) => {
    const needle = String(value).toLowerCase();
    return list.filter((record) => {
      const actual = fieldValue(record, key);
      if (actual == null) return false;
      if (Array.isArray(actual)) return actual.some((item) => String(item).toLowerCase() === needle);
      return String(actual).toLowerCase() === needle;
    });
  }, records);
}

compendiumRouter.get('/categories', (_req, res) => {
  const meta = loadMeta();
  const counts = new Map((meta.categories || []).map((row) => [row.category, row.count]));

  res.json({
    categories: CATEGORIES.map((category) => ({
      ...category,
      count: counts.get(category.key) ?? loadCategory(category.key).length,
    })),
    generatedAt: meta.generatedAt || null,
    total: meta.total || 0,
  });
});

compendiumRouter.get('/search', (req, res) => {
  const query = String(req.query.q || '').trim();
  const limit = Math.min(Number(req.query.limit) || 40, 120);
  if (query.length < 2) return res.json({ query, results: [], total: 0 });

  const tokens = tokenize(query);
  const results = [];

  for (const category of CATEGORIES) {
    for (const record of loadCategory(category.key)) {
      const summary = summarize(record);
      if (!matchesQuery(summary, tokens)) continue;
      results.push({ ...summary, score: scoreRecord(summary, tokens, query) });
    }
  }

  results.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'ru'));
  res.json({ query, total: results.length, results: results.slice(0, limit) });
});

compendiumRouter.get('/custom', (req, res) => {
  const canPublish = canAuthor(req.user.id);
  const sharedRecords = listCustomRecords();
  if (canPublish) {
    return res.json({
      records: sharedRecords,
      overrides: listOverrides(),
      canEdit: true,
      canPublish: true,
      scope: 'shared',
    });
  }
  // A player gets the public library plus their own private edits. Nothing from
  // other players' personal layers is ever returned here.
  res.json({
    records: [...sharedRecords, ...listPersonalRecords(req.user.id)],
    overrides: [...listOverrides(), ...listPersonalOverrides(req.user.id)],
    canEdit: true,
    canPublish: false,
    scope: 'personal',
  });
});

// Edits to bundled records are stored separately and merged on the client.
// DMs publish to the shared layer; players save private proposals.
compendiumRouter.put('/overrides/:category/:id', (req, res) => {
  const { category, id } = req.params;
  if (!isCategory(category)) return badRequest(res, 'Неизвестный раздел');
  const base = loadCategory(category).find((record) => record.id === id);
  if (!base) return res.status(404).json({ error: 'Запись компендиума не найдена' });
  if (!canAuthor(req.user.id)) {
    const checkedPersonal = validatePersonalOverride(
      req.body || {},
      getPersonalOverride(req.user.id, category, id),
    );
    if (checkedPersonal.error) return badRequest(res, checkedPersonal.error);
    return res.json({
      override: savePersonalOverride(req.user.id, category, id, checkedPersonal.values),
    });
  }
  // An override row is sparse. On its first save inherit factual seeded damage
  // from the bundled article, otherwise editing only the text would hide it.
  const existing = getOverride(category, id) || {
    descriptionHtml: '',
    image: '',
    damageText: base.damageText || '',
    damageDice: base.damageDice || '',
    damageEdited: false,
  };
  const checked = validateOverride(req.body || {}, existing);
  if (checked.error) return badRequest(res, checked.error);
  res.json({ override: saveOverride(req.user.id, category, id, checked.values) });
});

compendiumRouter.delete('/overrides/:category/:id', (req, res) => {
  if (!isCategory(req.params.category)) return badRequest(res, 'Неизвестный раздел');
  if (!canAuthor(req.user.id)) {
    deletePersonalOverride(req.user.id, req.params.category, req.params.id);
    return res.json({ ok: true });
  }
  deleteOverride(req.params.category, req.params.id);
  res.json({ ok: true });
});

compendiumRouter.post('/custom', (req, res) => {
  if (!canAuthor(req.user.id)) {
    const checked = createPersonalRecord(req.user.id, req.body);
    if (checked.error) return badRequest(res, checked.error);
    return res.status(201).json({ record: checked.record });
  }
  const checked = validateInput(req.body);
  if (checked.error) return badRequest(res, checked.error);
  res.status(201).json({ record: createCustomRecord(req.user.id, checked.values) });
});

compendiumRouter.put('/custom/:id', (req, res) => {
  if (!canAuthor(req.user.id)) {
    const checkedPersonal = updatePersonalRecord(req.user.id, req.params.id, req.body);
    if (checkedPersonal.error) return badRequest(res, checkedPersonal.error);
    if (!checkedPersonal.record) return res.status(404).json({ error: 'Личная статья не найдена' });
    return res.json({ record: checkedPersonal.record });
  }
  const checked = validateInput(req.body);
  if (checked.error) return badRequest(res, checked.error);
  const record = updateCustomRecord(req.params.id, checked.values);
  if (!record) return res.status(404).json({ error: 'Статья не найдена' });
  res.json({ record });
});

compendiumRouter.delete('/custom/:id', (req, res) => {
  if (!canAuthor(req.user.id)) {
    if (!deletePersonalRecord(req.user.id, req.params.id)) {
      return res.status(404).json({ error: 'Личная статья не найдена' });
    }
    return res.json({ ok: true });
  }
  if (!deleteCustomRecord(req.params.id)) {
    return res.status(404).json({ error: 'Статья не найдена' });
  }
  res.json({ ok: true });
});

compendiumRouter.get('/:category', (req, res) => {
  const { category } = req.params;
  if (!isCategory(category)) return badRequest(res, 'Неизвестный раздел');

  const query = String(req.query.q || '').trim();
  const limit = Math.min(Number(req.query.limit) || 60, 200);
  const offset = Math.max(Number(req.query.offset) || 0, 0);

  const filters = [];
  for (const [key, value] of Object.entries(req.query)) {
    if (key === 'q' || key === 'limit' || key === 'offset' || key === 'sort') continue;
    if (typeof value !== 'string' || !value) continue;
    filters.push({ key, value });
  }

  const records = filters.length
    ? applyFilters(loadCategory(category), filters)
    : loadCategory(category);
  let items = records.map(summarize);

  if (query.length >= 2) {
    const tokens = tokenize(query);
    items = items
      .filter((item) => matchesQuery(item, tokens))
      .map((item) => ({ ...item, score: scoreRecord(item, tokens, query) }))
      .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'ru'));
  } else {
    items.sort((a, b) => a.title.localeCompare(b.title, 'ru'));
  }

  res.json({
    category,
    total: items.length,
    items: items.slice(offset, offset + limit),
    hasMore: offset + limit < items.length,
  });
});

compendiumRouter.get('/:category/facets', (req, res) => {
  if (!isCategory(req.params.category)) return badRequest(res, 'Неизвестный раздел');
  res.json({ facets: loadFacets(req.params.category) });
});

compendiumRouter.get('/:category/:slug', (req, res) => {
  const { category, slug } = req.params;
  if (!isCategory(category)) return badRequest(res, 'Неизвестный раздел');

  const records = loadCategory(category);
  const decoded = decodeURIComponent(slug);
  const record =
    records.find((item) => item.slug === decoded) ||
    records.find((item) => item.id === decoded) ||
    records.find((item) => item.url === `/compendium/${category}/${decoded}`);

  if (!record) return res.status(404).json({ error: 'Запись не найдена' });
  res.json({ record });
});

// Keeps the search index warm so /api/search stays fast after content updates.
export function primeCompendium() {
  for (const category of CATEGORIES) loadCategory(category.key);
  loadSearchIndex();
}
