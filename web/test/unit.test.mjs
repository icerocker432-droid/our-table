import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildInventory,
  matchEquipment,
  parseBackgroundGear,
  parseItemChunk,
} from '../src/background-gear.ts';
import {
  mergeInventory,
  parseBackstoryGear,
  parseEquipmentFromBackstory,
} from '../src/backstory-gear.ts';
import { rollFormula } from '../src/local/dice.ts';
import { castingAbility, parseSpell, parseWeapon } from '../src/sheet-compendium.ts';
import { weaponStats } from '../src/sheet-combat.ts';
import { defaultFaceLabels, faceIndexForValue, MAX_VISUAL_DICE, rollItems } from '../src/dice3d/roll-items.ts';
import {
  categories as compendiumCategories,
  record as compendiumRecord,
  search as compendiumSearch,
  setCustomRecords,
  setCompendiumOverrides,
  summaries as compendiumSummaries,
} from '../src/local/compendium.ts';

const bundleDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'offline', 'compendium');

// Serve the bundled JSON from disk so the local compendium runs in Node too.
globalThis.fetch = async (input) => {
  const file = path.join(bundleDir, String(input).replace('/offline/compendium/', ''));
  const text = await fs.readFile(file, 'utf8');
  return {
    ok: true,
    status: 200,
    json: async () => JSON.parse(text),
  };
};

const summary = (overrides) => ({
  id: overrides.slug,
  slug: overrides.slug,
  category: 'equipment',
  title: overrides.title,
  titleEn: '',
  url: `/compendium/equipment/${overrides.slug}`,
  sources: [{ code: 'PH24', name: 'Player Handbook' }],
  image: '',
  params: overrides.params ?? [],
  tagline: '',
  meta: {},
});

const equipment = [
  summary({
    slug: 'dagger',
    title: 'Кинжал',
    params: [
      { label: '', text: 'Простое Рукопашное оружие' },
      { label: 'Вес', text: '1 фнт.' },
      { label: 'Стоимость', text: '2 ЗМ' },
    ],
  }),
  summary({
    slug: 'thieves-tools',
    title: 'Воровские инструменты',
    params: [
      { label: '', text: 'Инструменты' },
      { label: 'Вес', text: '1 фнт.' },
      { label: 'Стоимость', text: '25 ЗМ' },
    ],
  }),
  summary({
    slug: 'longbow',
    title: 'Длинный лук',
    params: [
      { label: '', text: 'Дальнобойное оружие' },
      { label: 'Вес', text: '2 фнт.' },
      { label: 'Стоимость', text: '50 ЗМ' },
    ],
  }),
];

test('parseItemChunk keeps counts and strips units', () => {
  assert.deepEqual(parseItemChunk('2 Кинжала'), { name: 'Кинжала', qty: 2 });
  assert.deepEqual(parseItemChunk('5 фляг Масла'), { name: 'Масла', qty: 5 });
  assert.deepEqual(parseItemChunk('Рационы на 3 дня'), { name: 'Рационы', qty: 3 });
  assert.equal(parseItemChunk('   '), null);
});

test('parseBackgroundGear splits А/Б and coin amounts', () => {
  const gear = parseBackgroundGear(
    '(А) Кинжал, Воровские инструменты, 16 ЗМ; или (Б) 50 ЗМ',
  );
  assert.ok(gear);
  assert.deepEqual(gear.a.items.map((item) => item.name), ['Кинжал', 'Воровские инструменты']);
  assert.equal(gear.a.coins, 16);
  assert.deepEqual(gear.b.items, []);
  assert.equal(gear.b.coins, 50);
});

test('buildInventory enriches rows from the equipment index', () => {
  const gear = parseBackgroundGear('(А) Кинжал, Воровские инструменты, 16 ЗМ; или (Б) 50 ЗМ');
  const items = buildInventory(gear.a, equipment);
  assert.equal(items.length, 2);
  assert.equal(items[0].name, 'Кинжал');
  assert.equal(items[0].weight, 1);
  assert.equal(items[0].price, 2);
  assert.equal(items[0].proficient, true);
  assert.equal(items[1].proficient, false);
});

test('matchEquipment handles Russian genitive endings', () => {
  assert.equal(matchEquipment('Кинжала', equipment)?.title, 'Кинжал');
  assert.equal(matchEquipment('лука', equipment), null);
});

test('parseBackstoryGear accepts hand-written gear lines', () => {
  const gear = parseBackstoryGear(
    'feat: Бдительный\ngear: (А) 2 Кинжала, 16 ЗМ; или (Б) 50 ЗМ',
    equipment,
  );
  assert.ok(gear);
  assert.equal(gear.a.length, 1);
  assert.equal(gear.a[0].qty, 2);
  assert.equal(gear.a[0].name, 'Кинжал');
  assert.equal(gear.coinsA, 16);
  assert.equal(gear.coinsB, 50);
});

test('parseEquipmentFromBackstory supports loose comma lists', () => {
  const items = parseEquipmentFromBackstory('gear: Кинжал, Воровские инструменты, 5 ЗМ', equipment);
  assert.deepEqual(items.map((item) => item.name), ['Кинжал', 'Воровские инструменты']);
});

test('mergeInventory keeps the later definition of a duplicate', () => {
  const merged = mergeInventory(
    [{ id: 'a', name: 'Кинжал', qty: 1, weight: 0, price: 0 }],
    [{ id: 'b', name: 'кинжал', qty: 2, weight: 1, price: 2 }],
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].qty, 2);
});

test('offline dice engine rolls deterministic formulas', () => {
  const roll = rollFormula('1d2+2');
  assert.ok(roll.total === 3 || roll.total === 4);
  assert.equal(roll.terms.length, 2);
  assert.throws(() => rollFormula('1d'), /Не удалось разобрать/);
});

test('offline dice engine accepts Russian dice letters', () => {
  const roll = rollFormula('2к2');
  assert.ok(roll.total >= 2 && roll.total <= 4);
  assert.equal(roll.terms[0].count, 2);
});

test('sheet-weapon parser reads damage and ranged flags', () => {
  const melee = parseWeapon(
    {
      ...summary({ slug: 'sword', title: 'Меч' }),
      params: [
        { label: '', text: 'Простое Рукопашное оружие' },
        { label: 'Урон', text: '1к8 рубящий' },
      ],
    },
    'Меч +1',
  );
  assert.ok(melee);
  assert.equal(melee.damageDice, '1d8');
  assert.equal(melee.ranged, false);
  assert.equal(melee.magicBonus, 1);
  assert.equal(melee.customFormula, false);

  const ranged = parseWeapon(
    {
      ...summary({ slug: 'bow', title: 'Лук' }),
      params: [
        { label: '', text: 'Дальнобойное оружие' },
        { label: 'Урон', text: '1к8 колющий' },
      ],
    },
    'Лук',
  );
  assert.equal(ranged?.ranged, true);
});

test('sheet-spell parser extracts level, damage and casting ability', () => {
  const spell = parseSpell(
    {
      ...summary({ slug: 'fire', title: 'Огненный снаряд' }),
      category: 'spells',
      meta: { level: 1, school: 'Воплощение' },
      params: [{ label: '', text: '1к10 урона огнём' }],
    },
    1,
  );
  assert.ok(spell);
  assert.equal(spell.level, 1);
  assert.equal(spell.damageDice, '1d10');
  assert.equal(spell.damageType, 'Огонь');
  assert.equal(castingAbility('Волшебник'), 'int');
  assert.equal(castingAbility('Жрец'), 'wis');
  assert.equal(castingAbility('Бард'), 'cha');
});

test('edited damage lines override seeded weapon dice and type', () => {
  const hammer = parseWeapon(
    {
      ...summary({ slug: 'edited-hammer', title: 'Лёгкий молот' }),
      category: 'equipment',
      params: [{ label: '', text: 'Простое Рукопашное оружие' }, { label: 'Урон', text: '1к4, Дробящий' }],
      damageText: '2к6 + 4, рубящий',
      damageDice: '2d6+4',
      damageEdited: true,
    },
    'Лёгкий молот',
  );
  assert.equal(hammer?.damageDice, '2d6+4');
  assert.equal(hammer?.damageType, 'рубящий');
  assert.equal(hammer?.customFormula, true);
  const stats = weaponStats(
    hammer,
    { abilities: { str: 18, dex: 10 }, level: 1, proficiencyBonus: 2 },
    { proficient: true },
  );
  // The explicit +4 is already in the edited formula; Strength +4 is not added twice.
  assert.equal(stats.damageFormula, '2d6+4');
});

test('edited spell dice and damage type take priority over description heuristics', () => {
  const spell = parseSpell(
    {
      ...summary({ slug: 'edited-spell', title: 'Огненный шар' }),
      category: 'spells',
      meta: { level: 3, school: 'Воплощение' },
      params: [{ label: '', text: 'Старый текст без урона' }],
      damageText: '3к8 + 2, огонь',
      damageDice: '3d8+2',
    },
    3,
  );
  assert.equal(spell?.damageDice, '3d8');
  assert.equal(spell?.damageBonus, 2);
  assert.equal(spell?.damageType, 'Огонь');
});

test('DM override layers text, image and independent damage fields over bundled record', async () => {
  await compendiumSummaries('equipment');
  setCompendiumOverrides([
    {
      category: 'equipment',
      recordId: '6',
      descriptionHtml: '<p>Наш вариант статьи.</p>',
      image: 'data:image/webp;base64,UklGRg==',
      damageText: '3к6, рубящий',
      damageDice: '3d6',
    },
  ]);
  const edited = await compendiumRecord('equipment', '6-light-hammer');
  assert.match(edited.descriptionHtml, /Наш вариант статьи/);
  assert.ok(edited.image.startsWith('data:image/webp'));
  assert.equal(edited.damageDice, '3d6');
  assert.equal(edited.params.find((param) => param.label === 'Урон')?.text, '3к6, рубящий');
  const summaryAfter = (await compendiumSummaries('equipment')).find((item) => item.id === '6');
  assert.equal(summaryAfter?.damageDice, '3d6');
  setCompendiumOverrides([]);
  const restored = await compendiumRecord('equipment', '6-light-hammer');
  assert.match(restored.descriptionHtml, /простое рукопашное оружие/);
  assert.equal(restored.damageDice, '1d4');
});

test('local compendium merges DM-authored homebrew records', async () => {
  const custom = {
    id: 'custom-c1',
    slug: 'custom-c1',
    category: 'monsters',
    title: 'Тестовый голем',
    titleEn: 'Test golem',
    url: '/compendium/monsters/custom-c1',
    sources: [{ code: 'HOME', name: 'Домашняя статья' }],
    image: '',
    params: [
      { label: 'КД', text: '17' },
      { label: 'Хиты', text: '45' },
      { label: 'Опасность', text: '4' },
    ],
    descriptionHtml: '<p>Каменный страж.</p>',
    custom: true,
  };

  setCustomRecords([custom]);

  const monsters = await compendiumSummaries('monsters');
  const summary = monsters.find((entry) => entry.slug === custom.slug);
  assert.ok(summary);
  assert.equal(summary.custom, true);
  assert.equal(summary.meta?.ac, 17);
  assert.equal(summary.meta?.hp, 45);
  assert.equal(summary.meta?.cr, '4');

  const detail = await compendiumRecord('monsters', custom.slug);
  assert.equal(detail.title, custom.title);
  assert.equal(detail.descriptionHtml, custom.descriptionHtml);

  const search = await compendiumSearch('Тестовый голем', 5);
  assert.ok(search.results.some((entry) => entry.slug === custom.slug));

  const categories = await compendiumCategories();
  const monstersCategory = categories.categories.find((entry) => entry.key === 'monsters');
  assert.ok(monstersCategory.count > 0);

  setCustomRecords([]);
  assert.equal((await compendiumSummaries('monsters')).some((entry) => entry.slug === custom.slug), false);
});

test('level-up rules: proficiency, hit points and feature tables', async () => {
  const {
    averageHp,
    featuresAt,
    grantsAbilityScore,
    grantsEpicBoon,
    hitDieOf,
    proficiencyBonus,
    subclassFeaturesAt,
  } = await import('../src/rules/classes.ts');

  // Proficiency bonus follows the 2024 table.
  assert.equal(proficiencyBonus(1), 2);
  assert.equal(proficiencyBonus(4), 2);
  assert.equal(proficiencyBonus(5), 3);
  assert.equal(proficiencyBonus(8), 3);
  assert.equal(proficiencyBonus(9), 4);
  assert.equal(proficiencyBonus(17), 6);
  assert.equal(proficiencyBonus(20), 6);

  // Average HP is half the die plus one, plus CON, never below 1.
  assert.equal(averageHp(10, 2), 8);
  assert.equal(averageHp(6, 0), 4);
  assert.equal(averageHp(6, -5), 1);

  assert.equal(hitDieOf('barbarian'), 12);
  assert.equal(hitDieOf('wizard'), 6);
  assert.equal(hitDieOf('unknown-class'), 8);

  const info = {
    baseFeatures: [
      { level: 1, title: 'Уровень 1: Боевой стиль' },
      { level: 2, title: 'Уровень 2: Всплеск действий' },
      { level: 3, title: 'Уровень 3: Подкласс' },
    ],
    subclasses: [
      { name: 'Мастер боя', code: 'subclass.battlemaster', features: [{ level: 3, title: 'Уровень 3: Боевое превосходство' }] },
      { name: 'Чемпион', code: 'subclass.champion', features: [{ level: 3, title: 'Уровень 3: Улучшенный критический удар' }] },
    ],
  };

  assert.deepEqual(featuresAt(info, 2).map((entry) => entry.title), ['Уровень 2: Всплеск действий']);
  assert.equal(featuresAt(info, 5).length, 0);
  assert.deepEqual(
    subclassFeaturesAt(info, 'subclass.champion', 3).map((entry) => entry.title),
    ['Уровень 3: Улучшенный критический удар'],
  );
  assert.equal(subclassFeaturesAt(info, '', 3).length, 0);

  assert.equal(grantsAbilityScore(4), true);
  assert.equal(grantsAbilityScore(5), false);
  assert.equal(grantsEpicBoon(19), true);
  assert.equal(grantsEpicBoon(18), false);
});

test('3D dice items mirror factual rolls, dropped advantage die and d100 pair metadata', () => {
  const roll = {
    formula: '1d20+2d6+1d100',
    mode: 'advantage',
    total: 42,
    text: 'synthetic',
    natural20: false,
    natural1: false,
    terms: [
      { type: 'dice', sign: 1, count: 2, sides: 20, rolls: [19, 4], keptIndexes: [0], kept: [19], dropped: [4], subtotal: 19 },
      { type: 'dice', sign: 1, count: 2, sides: 6, rolls: [5, 2], keptIndexes: [0, 1], kept: [5, 2], subtotal: 7 },
      { type: 'constant', sign: 1, value: 1, subtotal: 1 },
      { type: 'dice', sign: 1, count: 1, sides: 100, rolls: [100], keptIndexes: [0], kept: [100], subtotal: 100 },
    ],
  };
  const { items, total, truncated } = rollItems(roll);
  assert.equal(total, 5);
  assert.equal(truncated, 0);
  assert.deepEqual(items.map((item) => [item.sides, item.value, item.dropped]), [
    [20, 19, false],
    [6, 5, false],
    [6, 2, false],
    [100, 100, false],
    [20, 4, true],
  ]);
  assert.equal(items[3].skinSides, 100);
  // An unsupported side count still visualizes the real rolled value on a token.
  const odd = rollItems({ ...roll, terms: [{ type: 'dice', sign: 1, count: 1, sides: 7, rolls: [7], keptIndexes: [0], subtotal: 7 }] });
  assert.deepEqual([odd.items[0].shape, odd.items[0].value, odd.items[0].tokenLabel], [6, 7, '7']);
});

test('3D dice tray caps gigantic pools, keeps scoring dice first and reports truncation', () => {
  const rolls = Array.from({ length: 40 }, (_, index) => index + 1);
  const keptIndexes = rolls.slice(0, 30).map((_, index) => index);
  const huge = {
    formula: '40d100', mode: 'normal', total: 1, natural20: false, natural1: false, text: 'synthetic', terms: [
      { type: 'dice', sign: 1, count: 40, sides: 100, rolls, keptIndexes, subtotal: 1 },
    ],
  };
  const { items, total, truncated } = rollItems(huge);
  assert.equal(total, 40);
  assert.equal(items.length, MAX_VISUAL_DICE);
  assert.equal(truncated, 40 - MAX_VISUAL_DICE);
  assert.ok(items.every((item) => !item.dropped));
  assert.equal(items[0].value, 1);
});

test('every standard die maps each factual value to the face carrying that exact label', () => {
  for (const shape of [4, 6, 8, 10, 12, 20]) {
    const labels = defaultFaceLabels(shape);
    assert.equal(labels.length, shape);
    assert.equal(new Set(labels).size, shape);
    for (let value = 1; value <= shape; value += 1) {
      assert.equal(labels[faceIndexForValue(shape, value)], String(value), `d${shape} value ${value}`);
    }
  }
  // Opposite cube sides must sum to seven, including the non-sequential order.
  assert.deepEqual(defaultFaceLabels(6), ['1', '6', '2', '5', '3', '4']);
  assert.equal(faceIndexForValue(6, 2), 2);
  assert.equal(faceIndexForValue(6, 4), 5);
});
