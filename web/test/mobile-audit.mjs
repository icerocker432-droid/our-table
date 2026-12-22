// Mobile layout audit for the real client.
//
// Runs a headless Chromium (Edge/Chrome) against a running server, walks the
// main screens at phone widths and fails when:
//   * the page can be panned sideways (scrollWidth > viewport),
//   * a visible element sticks out of the viewport,
//   * cards lose their page margin or headings collide with their counters,
//   * the fixed bottom nav is not reserved for by the page padding,
//   * the client logs a runtime error.
//
// Start a throwaway server first, then run:
//   $env:DND_DB = "$env:TEMP\dnd-mobile.db"; $env:PORT = "3210"; npm start
//   npm --prefix web run test:mobile
//
// Override the target with MOBILE_BASE and the browser with BROWSER_PATH.
// Set MOBILE_REQUIRED=1 to fail instead of skip when no browser is installed.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const BASE = (process.env.MOBILE_BASE || 'http://127.0.0.1:3210').replace(/\/+$/, '');
const REQUIRED = process.env.MOBILE_REQUIRED === '1';
const VIEWPORTS = (process.env.MOBILE_VIEWPORTS || '320x568,360x640,390x844,412x915')
  .split(',')
  .map((entry) => {
    const [width, height] = entry.trim().split('x').map(Number);
    return { width, height };
  })
  .filter((entry) => entry.width > 0 && entry.height > 0);

let passed = 0;
let failed = 0;
const failures = [];
const consoleErrors = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`PASS ${name}`);
  } else {
    failed += 1;
    failures.push(`${name}${detail ? ` :: ${detail}` : ''}`);
    console.log(`FAIL ${name}${detail ? ` :: ${detail}` : ''}`);
  }
}

function findBrowser() {
  if (process.env.BROWSER_PATH) return process.env.BROWSER_PATH;

  const candidates = [];
  if (process.platform === 'win32') {
    candidates.push(
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    );
    for (const root of [
      'C:\\Program Files (x86)\\Microsoft\\EdgeCore',
      'C:\\Program Files\\Microsoft\\EdgeCore',
    ]) {
      try {
        for (const version of fs.readdirSync(root).sort().reverse()) {
          candidates.push(path.join(root, version, 'msedge.exe'));
        }
      } catch {
        // Edge is not installed there.
      }
    }
    try {
      const local = path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application');
      candidates.push(path.join(local, 'chrome.exe'));
    } catch {
      // Ignore.
    }
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    );
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser');
  }
  return candidates.find((candidate) => {
    try {
      return fs.existsSync(candidate);
    } catch {
      return false;
    }
  });
}

const browserPath = findBrowser();
if (!browserPath) {
  console.log('SKIP mobile audit: Chrome/Edge was not found. Set BROWSER_PATH to a Chromium binary.');
  if (REQUIRED) process.exit(1);
  process.exit(0);
}

const browser = await chromium.launch({ executablePath: browserPath, headless: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
  locale: 'ru-RU',
});
const page = await context.newPage();

page.on('pageerror', (error) => {
  consoleErrors.push({ page: page.url(), kind: 'pageerror', text: error.message });
});
page.on('console', (message) => {
  if (message.type() !== 'error') return;
  const text = message.text();
  // Missing favicons are noise; everything else is a client problem.
  if (/favicon|manifest/i.test(text)) return;
  // The signed-out auth probe on /login deliberately receives a 401.
  if (/status of 401/i.test(text) && page.url().includes('/login')) return;
  consoleErrors.push({ page: page.url(), kind: 'console', text });
});

async function api(method, route, data) {
  const response = await context.request.fetch(`${BASE}${route}`, {
    method,
    data,
    headers: { 'content-type': 'application/json' },
    failOnStatusCode: false,
  });
  const body = await response.text();
  if (!response.ok()) {
    throw new Error(`${method} ${route} -> ${response.status()}: ${body.slice(0, 300)}`);
  }
  return body ? JSON.parse(body) : null;
}

/** Collects sideways overflow, clipped text and spacing problems on the page. */
async function layoutSnapshot(label) {
  const snapshot = await page.evaluate(() => {
    const viewport = window.innerWidth;
    const doc = document.documentElement;
    const body = document.body;

    const isVisible = (element) => {
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const insideScroller = (element) => {
      let parent = element.parentElement;
      while (parent && parent !== body) {
        const style = getComputedStyle(parent);
        if (style.overflowX === 'auto' || style.overflowX === 'scroll') return true;
        parent = parent.parentElement;
      }
      return false;
    };

    const describe = (element) => {
      const rect = element.getBoundingClientRect();
      const classes =
        typeof element.className === 'string'
          ? element.className.trim().split(/\s+/).filter(Boolean).slice(0, 3).join('.')
          : '';
      const text = (element.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      return {
        tag: element.tagName.toLowerCase(),
        id: element.id || '',
        classes,
        text,
        left: Math.round(rect.left * 10) / 10,
        right: Math.round(rect.right * 10) / 10,
        width: Math.round(rect.width * 10) / 10,
      };
    };

    const offenders = [];
    for (const element of document.querySelectorAll('body *')) {
      if (element.classList.contains('sr-only')) continue;
      if (!isVisible(element)) continue;
      const rect = element.getBoundingClientRect();
      if (rect.left >= -1 && rect.right <= viewport + 1) continue;
      if (insideScroller(element)) continue;
      // Fixed overlays are clipped by their own viewport and do not widen the page.
      if (getComputedStyle(element).position === 'fixed') continue;
      offenders.push(describe(element));
      if (offenders.length >= 8) break;
    }

    const clipped = [];
    for (const element of document.querySelectorAll(
      '.card :is(h1,h2,h3,h4,p,span,button,a,strong,em,div)',
    )) {
      if (!isVisible(element)) continue;
      if (element.closest('.tabs, .mainnav, .chat__log, .combat__scroll, .table-main, .table-side')) {
        continue;
      }
      const style = getComputedStyle(element);
      const intentionallyScrollable =
        style.overflowX === 'auto' ||
        style.overflowX === 'scroll' ||
        style.textOverflow === 'ellipsis' ||
        style.whiteSpace === 'nowrap';
      if (intentionallyScrollable) continue;
      if (element.scrollWidth > element.clientWidth + 2 && element.clientWidth > 0) {
        clipped.push({
          ...describe(element),
          scroll: element.scrollWidth,
          client: element.clientWidth,
        });
        if (clipped.length >= 6) break;
      }
    }

    const cards = [];
    for (const element of document.querySelectorAll('.page .card, .table-main .card')) {
      if (!isVisible(element)) continue;
      if (element.closest('.tabs, .mainnav')) continue;
      const rect = element.getBoundingClientRect();
      cards.push({
        ...describe(element),
        marginLeft: Math.round(rect.left * 10) / 10,
        marginRight: Math.round((viewport - rect.right) * 10) / 10,
      });
    }
    const tightCards = cards.filter((card) => card.marginLeft < 5 || card.marginRight < 5);

    const nav = document.querySelector('.mainnav');
    const navVisible = nav ? isVisible(nav) : false;
    const navRect = nav ? nav.getBoundingClientRect() : null;
    const navTop = navRect ? viewport - navRect.height : viewport;

    const pageNode = document.querySelector('main.page');
    const shellNode = document.querySelector('.table-shell');
    const paddingNode = shellNode || pageNode;
    const pagePadding = paddingNode ? getComputedStyle(paddingNode) : null;

    const sideTitleCollisions = [];
    for (const title of document.querySelectorAll('.side-title')) {
      if (!isVisible(title)) continue;
      const children = [...title.children].filter(isVisible);
      for (let index = 1; index < children.length; index += 1) {
        const previous = children[index - 1].getBoundingClientRect();
        const current = children[index].getBoundingClientRect();
        const sameLine = current.top < previous.bottom - 1 && current.bottom > previous.top + 1;
        if (sameLine && current.left - previous.right < 3) {
          sideTitleCollisions.push({
            title: (title.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 70),
            gap: Math.round((current.left - previous.right) * 10) / 10,
          });
        }
      }
    }

    return {
      viewport,
      docScroll: doc.scrollWidth,
      bodyScroll: body.scrollWidth,
      offenders,
      clipped,
      tightCards,
      navVisible,
      navTop,
      pagePaddingBottom: pagePadding ? parseFloat(pagePadding.paddingBottom) : null,
      sideTitleCollisions,
    };
  });

  const overflow = Math.max(snapshot.docScroll, snapshot.bodyScroll) - snapshot.viewport;
  check(
    `${label}: no sideways page overflow`,
    overflow <= 1,
    `scrollWidth ${Math.max(snapshot.docScroll, snapshot.bodyScroll)} > viewport ${snapshot.viewport}` +
      (snapshot.offenders.length
        ? ` | ${snapshot.offenders.map((item) => `${item.tag}.${item.classes}[${item.left}..${item.right}] ${item.text}`).join(' ; ')}`
        : ''),
  );
  check(
    `${label}: no element leaves the viewport`,
    snapshot.offenders.length === 0,
    snapshot.offenders
      .map((item) => `${item.tag}.${item.classes}[${item.left}..${item.right}] ${item.text}`)
      .join(' ; '),
  );
  check(
    `${label}: no clipped card text`,
    snapshot.clipped.length === 0,
    snapshot.clipped
      .map((item) => `${item.tag}.${item.classes} ${item.scroll}>${item.client} ${item.text}`)
      .join(' ; '),
  );
  check(
    `${label}: cards keep a page margin`,
    snapshot.tightCards.length === 0,
    snapshot.tightCards.map((card) => `${card.classes} ${card.marginLeft}/${card.marginRight}`).join(' ; '),
  );
  check(
    `${label}: headings do not touch their counters`,
    snapshot.sideTitleCollisions.length === 0,
    snapshot.sideTitleCollisions
      .map((entry) => `"${entry.title}" gap ${entry.gap}px`)
      .join(' ; '),
  );
  if (snapshot.navVisible) {
    check(
      `${label}: bottom nav space is reserved`,
      snapshot.pagePaddingBottom !== null && snapshot.pagePaddingBottom >= 48,
      `padding-bottom ${snapshot.pagePaddingBottom}px`,
    );
  }
  return snapshot;
}

/**
 * Navigates inside the running SPA. A full `page.goto` per route would hit
 * `/api/me` every time and trip the 20-requests-per-minute auth limiter, which
 * is not how the app is used: the real client navigates without a reload.
 */
async function open(route, readySelector) {
  const current = new URL(page.url());
  if (current.pathname !== route) {
    await page.evaluate((next) => {
      window.history.pushState({}, '', next);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, route);
    await page.waitForTimeout(120);
  }
  if (readySelector) {
    await page.waitForSelector(readySelector, { timeout: 15000 });
  }
  await page.waitForTimeout(400);
}

// --- Registration through the real UI -------------------------------------

const suffix = Date.now().toString(36).slice(-7);
const username = `ui_${suffix}`;
const password = 'layout123';
const displayName = `Проверка вёрстки ${suffix}`;

await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.auth__card');
await layoutSnapshot('login @390');
await page.getByRole('button', { name: 'Зарегистрироваться' }).click();
await page.fill('input[name="username"]', username);
await page.fill('input[name="displayName"]', displayName);
await page.fill('input[name="password"]', password);
await page.getByRole('button', { name: 'Создать аккаунт' }).click();
await page.waitForURL(`${BASE}/`, { timeout: 15000 });
await page.waitForSelector('.page-head');
await layoutSnapshot('sessions (empty) @390');

// --- Seed a table, a hero and a local adventure ---------------------------

const longWord = 'Оченьдлинноесловобезпробелов';
const sessionName = `Стол ${'Проверка'.repeat(5)}`.slice(0, 80);
const sessionPayload = await api('POST', '/api/sessions', {
  name: sessionName,
  description: `${longWord}${longWord}${longWord}`.slice(0, 300),
});
const session = sessionPayload.session;

const equipmentName = `${longWord}${longWord}`.slice(0, 90);
const sheet = {
  species: 'Аасимар',
  speciesRef: 'aasimar',
  className: 'Волшебник',
  classRef: 'wizard',
  subclass: 'Школа ограждения',
  level: 12,
  background: 'Мудрец',
  backgroundRef: 'sage',
  alignment: 'Нейтрально-добрый',
  abilities: { str: 8, dex: 14, con: 12, int: 20, wis: 13, cha: 10 },
  saveProf: { str: false, dex: false, con: false, int: true, wis: true, cha: false },
  skillProf: { arcana: 2, history: 1, investigation: 1, insight: 1 },
  ac: 15,
  initiativeBonus: 2,
  speed: 30,
  proficiencyBonus: 4,
  hp: 67,
  maxHp: 67,
  tempHp: 0,
  hitDice: '12к6',
  spellAbility: 'int',
  spellSlots: {
    '1': { max: 4, used: 1 },
    '2': { max: 3, used: 0 },
    '3': { max: 3, used: 2 },
    '4': { max: 3, used: 0 },
    '5': { max: 2, used: 1 },
    '6': { max: 1, used: 0 },
  },
  conditions: ['Сосредоточен'],
  deathSaves: { success: 0, failure: 0 },
  inventory: [
    {
      id: 'item-1',
      name: equipmentName,
      qty: 1,
      weight: 3,
      price: 1200,
      proficient: true,
      notes: `${longWord}${longWord}`.slice(0, 200),
    },
    {
      id: 'item-2',
      name: 'Зелье лечения (высшее)',
      qty: 12,
      weight: 0.5,
      price: 150,
      proficient: false,
      notes: '2к4+8 хитов',
    },
  ],
  spells: [
    {
      id: 'spell-1',
      name: 'Огненный шар',
      level: 3,
      prepared: true,
      notes: '8к6 огнём, радиус 20 футов',
      url: 'https://next.dnd.su/spells/1-fireball',
    },
    {
      id: 'spell-2',
      name: `${longWord}${longWord}`.slice(0, 80),
      level: 1,
      prepared: false,
      notes: '',
    },
  ],
  features: [
    {
      id: 'feature-1',
      name: 'Тёмное зрение',
      text: 'Вы видите в темноте на расстоянии 60 футов.',
    },
    {
      id: 'feature-2',
      name: 'Долгое название особенности',
      text: `${longWord}${longWord}${longWord}`.slice(0, 300),
    },
  ],
  coins: { cp: 12, sp: 24, ep: 0, gp: 1234, pp: 5 },
  notes: `${longWord}${longWord}${longWord}`.slice(0, 400),
  traits: 'Высокий, с золотистыми глазами.',
};
const characterPayload = await api('POST', '/api/characters', {
  name: `Герой ${longWord}`.slice(0, 60),
  sessionId: session.id,
  sheet,
});
const character = characterPayload.character;

const adventure = {
  id: 'adv-audit-1',
  title: `Пропавшая экспедиция ${longWord}`.slice(0, 100),
  summary: `${longWord}${longWord}`.slice(0, 300),
  levelRange: '1–4',
  scenes: [
    {
      id: 'scene-1',
      title: `Сцена ${longWord}`.slice(0, 120),
      description: `${longWord}${longWord}${longWord}${longWord}`.slice(0, 1000),
      encounter: '2 гоблина и волк',
    },
    {
      id: 'scene-2',
      title: 'Подземелье',
      description: 'Узкий коридор уходит вниз. На стенах — древние фрески.',
      encounter: '',
    },
  ],
  npcs: [
    {
      id: 'npc-1',
      name: `Гоблин-вожак ${longWord}`.slice(0, 80),
      description: `${longWord}${longWord}`.slice(0, 300),
      ac: 15,
      hp: 27,
      cr: '2',
      weapons: [{ id: 'w1', name: 'Копьё', damage: '1к6+2' }],
    },
  ],
  rewards: '500 зм и свиток туманного облака',
  notes: `${longWord}${longWord}`.slice(0, 500),
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

await page.evaluate((value) => {
  localStorage.setItem('dnd.local.adventures', JSON.stringify([value]));
}, adventure);

// --- Routes at every width ------------------------------------------------

const routes = [
  ['sessions', '/', '.page-head'],
  ['characters', '/characters', '.page-head'],
  ['character sheet', `/characters/${character.id}`, '.sheet-grid, .sheet'],
  ['new character', '/characters/new', '.page-head'],
  ['compendium', '/compendium', '.page-head'],
  ['bestiary list', '/compendium/monsters', '.page-head'],
  ['bestiary record', '/compendium/monsters/19821-badger', '.record, .page-head'],
  ['items list', '/compendium/items', '.page-head'],
  ['spells list', '/compendium/spells', '.page-head'],
  ['adventures', '/adventures', '.page-head'],
  ['adventure editor', `/adventures/${adventure.id}`, '.page-head'],
];

for (const viewport of VIEWPORTS) {
  await page.setViewportSize(viewport);
  const tag = `${viewport.width}x${viewport.height}`;

  for (const [name, route, ready] of routes) {
    await open(route, ready);
    await layoutSnapshot(`${name} @${tag}`);
  }

  // All three steps of the character builder, not only the first one.
  await open('/characters/new', '.builder-steps');
  for (const step of ['Класс', 'Характеристики']) {
    await page.getByRole('tab', { name: new RegExp(step) }).click();
    await page.waitForTimeout(300);
    await layoutSnapshot(`new character ${step.toLowerCase()} @${tag}`);
  }

  // Table screen: every tab and the party drawer.
  await open(`/session/${session.id}`, '.table-shell');
  await layoutSnapshot(`table chat @${tag}`);

  for (const tab of ['Бой', 'Приключение', 'Мастер']) {
    await page.getByRole('tab', { name: tab }).click();
    await page.waitForTimeout(300);
    await layoutSnapshot(`table ${tab.toLowerCase()} @${tag}`);
  }

  await page.getByRole('button', { name: 'Отряд' }).click();
  await page.waitForTimeout(300);
  await layoutSnapshot(`party drawer @${tag}`);
  await page.getByRole('button', { name: 'Закрыть', exact: true }).click();
  await page.waitForTimeout(200);

  // Settings dialog on top of the table.
  await page.getByRole('button', { name: 'Стол', exact: true }).click();
  await page.waitForSelector('[role="dialog"]');
  await layoutSnapshot(`table settings modal @${tag}`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  // New table dialog on the sessions page.
  await open('/', '.page-head');
  await page.getByRole('button', { name: 'Новый стол' }).click();
  await page.waitForSelector('[role="dialog"]');
  await layoutSnapshot(`new table modal @${tag}`);
  await page.getByRole('button', { name: 'Отмена' }).click();
  await page.waitForTimeout(200);
}

// --- Interactive smoke checks at the main phone width ---------------------

await page.setViewportSize({ width: 390, height: 844 });

// Homebrew compendium: create through the dialog, check the phone layout,
// then edit and delete it. This is the only server-side feature whose editor
// lives in a modal, so it also covers keyboard-free mobile form filling.
await open('/compendium', '.page-head');
const homebrewSection = page.locator('section.card', {
  has: page.locator('h2', { hasText: 'Домашние статьи' }),
});
const homebrewAdd = homebrewSection.getByRole('button', { name: '+ Своя статья' });
const homebrewCanEdit = (await homebrewAdd.count()) > 0;
check('homebrew: the DM sees the article editor', homebrewCanEdit);
if (homebrewCanEdit) {
  const homebrewTitle = `Своя тварь ${suffix}`;
  await homebrewAdd.click();
  await page.waitForSelector('[role="dialog"]');
  const homebrewDialog = page.getByRole('dialog');
  await homebrewDialog.getByLabel('Название', { exact: true }).fill(homebrewTitle);
  await homebrewDialog
    .getByLabel('Краткое описание')
    .fill(`${longWord}${longWord}`.slice(0, 120));
  await homebrewDialog
    .getByLabel('Текст статьи')
    .fill(`${longWord}${longWord}${longWord}`.slice(0, 500));
  await homebrewDialog.getByRole('button', { name: '+ Строка' }).click();
  await homebrewDialog.getByLabel('Метка характеристики 1').fill('КД');
  await homebrewDialog.getByLabel('Значение характеристики 1').fill('14');

  await layoutSnapshot('homebrew editor @390');
  await page.setViewportSize({ width: 320, height: 568 });
  await page.waitForTimeout(300);
  await layoutSnapshot('homebrew editor @320');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);

  await homebrewDialog.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await page.waitForTimeout(1200);
  const homebrewItem = homebrewSection
    .locator('.party-item')
    .filter({ hasText: homebrewTitle });
  check(
    'homebrew: a created article is listed immediately',
    (await homebrewItem.count()) > 0,
  );

  const homebrewRecords = await api('GET', '/api/compendium/custom');
  const createdRecord = (homebrewRecords.records ?? []).find(
    (record) => record.title === homebrewTitle,
  );
  check('homebrew: the article is stored on the server', Boolean(createdRecord));

  await homebrewItem.getByRole('button', { name: 'Изменить' }).click();
  await homebrewDialog.getByLabel('Краткое описание').fill('Обновлено');
  await homebrewDialog.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await page.waitForTimeout(1000);
  const editedRecords = await api('GET', '/api/compendium/custom');
  const editedRecord = (editedRecords.records ?? []).find(
    (record) => record.title === homebrewTitle,
  );
  check('homebrew: edits are stored on the server', editedRecord?.tagline === 'Обновлено');

  page.once('dialog', (dialog) => dialog.accept());
  await homebrewItem.getByRole('button', { name: '×' }).click();
  await page.waitForTimeout(1000);
  check('homebrew: an article can be deleted', (await homebrewItem.count()) === 0);
}

// Chat: a long unbroken word must wrap inside its bubble.
await open(`/session/${session.id}`, '.chat');
const message = `${longWord}${longWord}${longWord}`;
await page.getByLabel('Сообщение').fill(message);
await page.getByRole('button', { name: 'Отправить' }).click();
await page.waitForFunction(
  (text) => [...document.querySelectorAll('.msg__bubble')].some((node) => node.textContent?.includes(text)),
  message,
  { timeout: 10000 },
);
const chatWrapped = await page.evaluate((text) => {
  const bubble = [...document.querySelectorAll('.msg__bubble')].find((node) =>
    node.textContent?.includes(text),
  );
  if (!bubble) return false;
  return bubble.scrollWidth <= bubble.clientWidth + 2;
}, message);
check('chat: long unbroken message wraps inside the bubble', chatWrapped);

// Notes: save a long unbroken line, then confirm it round-trips without overflow.
await page.getByRole('tab', { name: 'Мастер' }).click();
await page.waitForSelector('textarea[aria-label="Заметки мастера"]');
const noteText = `${longWord}${longWord}${longWord}${longWord}`;
await page.getByLabel('Заметки мастера').fill(noteText);
await page.getByRole('button', { name: 'Сохранить' }).click();
await page.waitForTimeout(800);
const savedNote = await api('GET', `/api/sessions/${session.id}`).then(
  (data) => data.state?.notes ?? '',
);
check('notes: long text is saved without truncation', savedNote === noteText);
await layoutSnapshot('notes with long text @390');

// Inventory picker: open it, search, add the first compendium item.
await open(`/characters/${character.id}`, '.sheet');
const gear = page.locator('section.card', { has: page.locator('h2.card__title', { hasText: 'Снаряжение' }) });
await gear.getByRole('button', { name: 'Добавить' }).click();
await page.waitForSelector('[role="dialog"]');
await layoutSnapshot('inventory picker @390');
// The compendium index is parsed on the device; on a cold load it can take a
// moment. Wait for the spinner to disappear instead of sleeping for a fixed
// time. Keep it as a check: a stuck spinner used to leave the dialog empty.
const pickerLoaded = await page
  .waitForFunction(
    () => {
      const dialog = document.querySelector('[role="dialog"]');
      return Boolean(dialog) && !dialog.querySelector('.spinner');
    },
    null,
    { timeout: 20000 },
  )
  .then(() => true)
  .catch(() => false);
check('inventory picker: compendium loads', pickerLoaded);
const pickerSearch = page.locator('[role="dialog"] input').first();
await pickerSearch.fill('меч');
await page.waitForTimeout(700);
const pickerResults = page.locator('[role="dialog"] [role="listitem"]');
const resultCount = await pickerResults.count();
const pickerText = (await page.locator('[role="dialog"]').textContent().catch(() => '')) ?? '';
check(
  'inventory picker: search returns results',
  resultCount > 0,
  `${resultCount} rows | ${pickerText.replace(/\s+/g, ' ').slice(0, 120)}`,
);
if (resultCount > 0) {
  await pickerResults.first().click();
  await page.waitForTimeout(500);
}
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
const gearRows = await gear.locator('.list-editor > *').count();
check('inventory picker: an item can be added to the sheet', gearRows >= 3, `${gearRows} rows`);

if (gearRows >= 3) {
  await page.getByRole('button', { name: 'Сохранить', exact: true }).first().click();
  await page.waitForTimeout(1200);
  const savedCharacter = await api('GET', `/api/characters/${character.id}`);
  const savedInventory = savedCharacter.character?.sheet?.inventory;
  check(
    'sheet: the added item is persisted',
    Array.isArray(savedInventory) && savedInventory.length === 3,
    `${savedInventory?.length ?? 'no'} items`,
  );
} else {
  check('sheet: the added item is persisted', false, 'the picker did not add an item');
}

// NPC manager: a manual enemy with AC/HP/CR and a compendium weapon, then edit.
await open(`/session/${session.id}`, '.table-shell');
await page.getByRole('tab', { name: 'Мастер' }).click();
await page.waitForSelector('.npc-card, textarea[aria-label="Заметки мастера"]');
const npcSection = page.locator('section.card', {
  has: page.locator('h2.side-title', { hasText: 'НПС и противники' }),
});
await npcSection.getByRole('button', { name: '+ Свой противник' }).click();
await page.getByLabel('Имя своего противника').fill(`Противник ${longWord}`.slice(0, 100));
await page.getByLabel('Класс доспеха своего противника').fill('15');
await page.getByLabel('Хиты своего противника').fill('27');
await page.getByLabel('Опасность своего противника').fill('2');
await npcSection.getByRole('button', { name: '+ Оружие из компендиума' }).click();
await page.getByLabel('Поиск оружия в компендиуме').fill('меч');
await page.waitForTimeout(900);
const weaponChips = npcSection.locator('.chip');
const weaponCount = await weaponChips.count();
check('npc picker: compendium weapon search returns results', weaponCount > 0, `${weaponCount} chips`);
if (weaponCount > 0) {
  await weaponChips.first().click();
  await page.waitForTimeout(300);
}
await npcSection
  .locator('.npc-card')
  .last()
  .getByRole('button', { name: 'Добавить', exact: true })
  .click();
await page.waitForTimeout(1000);
const manualNpc = page.locator('.party-item').filter({ hasText: `Противник ${longWord}` }).first();
const manualCount = await manualNpc.count();
const manualText = manualCount ? await manualNpc.textContent() : '';
check(
  'npc manager: manual enemy is added with AC and HP',
  manualCount > 0 && /КД 15/.test(manualText ?? ''),
  (manualText ?? '').slice(0, 120),
);
await manualNpc.getByRole('button', { name: 'Изменить' }).click();
const editCard = page.locator('.npc-card').last();
await editCard.getByLabel('Класс доспеха').fill('17');
await editCard.getByRole('button', { name: 'Сохранить' }).click();
await page.waitForTimeout(900);
const editedNpc = page.locator('.party-item').filter({ hasText: `Противник ${longWord}` }).first();
const editedText = (await editedNpc.count()) ? await editedNpc.textContent() : '';
check(
  'npc manager: enemy AC can be edited',
  /КД 17/.test(editedText ?? ''),
  (editedText ?? '').slice(0, 120),
);

// Bestiary search result must be a real link, and adding it must keep the link.
await npcSection.getByLabel('Поиск противника в бестиарии').fill('гоблин');
await page.waitForTimeout(1200);
const bestiaryLink = npcSection.locator('.adv-search a').first();
const bestiaryHref = (await bestiaryLink.count())
  ? await bestiaryLink.getAttribute('href')
  : null;
check(
  'npc manager: bestiary results link to the record',
  Boolean(bestiaryHref && bestiaryHref.startsWith('/compendium/monsters/')),
  bestiaryHref ?? 'no link',
);
const bestiaryAdd = npcSection.locator('.adv-search').getByRole('button', { name: 'Добавить' }).first();
if (await bestiaryAdd.count()) {
  await bestiaryAdd.click();
  await page.waitForTimeout(900);
}
check(
  'npc manager: an added bestiary enemy keeps its record link',
  (await npcSection.locator('.party-item__name a[href^="/compendium/monsters/"]').count()) > 0,
);
await layoutSnapshot('notes with enemies @390');
await page.setViewportSize({ width: 320, height: 568 });
await page.waitForTimeout(300);
await layoutSnapshot('notes with enemies @320');
await page.setViewportSize({ width: 390, height: 844 });

// Adventure editor: the page must stay narrower than the phone with long text.
await open(`/adventures/${adventure.id}`, '.page-head');
const sceneText = await page.locator('textarea').evaluateAll((nodes) =>
  nodes.some((node) => node.value.includes('Оченьдлинноеслово')),
);
check('adventure editor: seeded long scene is rendered', sceneText);
await page.getByRole('button', { name: 'Опубликовать в стол' }).click();
await page.waitForSelector('[role="dialog"]');
await layoutSnapshot('publish dialog @390');
page.once('dialog', (dialog) => dialog.accept());
await page
  .getByRole('dialog')
  .getByRole('button', { name: 'Опубликовать', exact: true })
  .first()
  .click();
await page.waitForTimeout(1200);
const published = await api('GET', `/api/sessions/${session.id}`).then(
  (data) => data.state?.adventure?.title ?? '',
);
check('adventure publish: table state receives the adventure', published === adventure.title);
await page.keyboard.press('Escape');
await page.waitForTimeout(200);

await open(`/session/${session.id}`, '.table-shell');
await page.getByRole('tab', { name: 'Приключение' }).click();
await page.waitForTimeout(500);
await layoutSnapshot('published adventure @390');
await page.setViewportSize({ width: 320, height: 568 });
await page.waitForTimeout(300);
await layoutSnapshot('published adventure @320');
await page.setViewportSize({ width: 390, height: 844 });

// Local mode: the same screens without a server must not overflow either.
const localContext = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
  locale: 'ru-RU',
});
const localPage = await localContext.newPage();
localPage.on('pageerror', (error) => {
  consoleErrors.push({ page: localPage.url(), kind: 'pageerror', text: error.message });
});
localPage.on('console', (message) => {
  if (message.type() === 'error' && !/favicon|manifest/i.test(message.text())) {
    consoleErrors.push({ page: localPage.url(), kind: 'console', text: message.text() });
  }
});

async function localOpen(route) {
  await localPage.goto(`${BASE}${route}${route.includes('?') ? '&' : '?'}local=1`, {
    waitUntil: 'domcontentloaded',
  });
  await localPage.waitForTimeout(600);
}

async function localSnapshot(label) {
  const result = await localPage.evaluate(() => {
    const viewport = window.innerWidth;
    const doc = document.documentElement;
    const offenders = [];
    for (const element of document.querySelectorAll('body *')) {
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      if (element.classList.contains('sr-only')) continue;
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      if (rect.left >= -1 && rect.right <= viewport + 1) continue;
      let parent = element.parentElement;
      let scroller = false;
      while (parent && parent !== document.body) {
        const parentStyle = getComputedStyle(parent);
        if (parentStyle.overflowX === 'auto' || parentStyle.overflowX === 'scroll') {
          scroller = true;
          break;
        }
        parent = parent.parentElement;
      }
      if (scroller || style.position === 'fixed') continue;
      offenders.push({
        tag: element.tagName.toLowerCase(),
        classes: typeof element.className === 'string' ? element.className.slice(0, 80) : '',
        text: (element.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 50),
      });
      if (offenders.length >= 6) break;
    }
    return {
      viewport,
      scroll: Math.max(doc.scrollWidth, document.body.scrollWidth),
      offenders,
    };
  });
  check(
    `${label}: no sideways page overflow`,
    result.scroll <= result.viewport + 1,
    `scrollWidth ${result.scroll} > ${result.viewport}` +
      (result.offenders.length
        ? ` | ${result.offenders.map((item) => `${item.tag}.${item.classes} ${item.text}`).join(' ; ')}`
        : ''),
  );
}

for (const route of ['/', '/characters', '/characters/new', '/adventures', '/adventures/new', '/compendium']) {
  await localOpen(route);
  await localSnapshot(`local ${route} @390`);
}
await localContext.close();

// --- Error log summary ----------------------------------------------------

const uniqueErrors = [...new Map(consoleErrors.map((entry) => [entry.text, entry])).values()];
check(
  'client: no runtime or console errors',
  uniqueErrors.length === 0,
  uniqueErrors.map((entry) => `${entry.kind} ${entry.text.slice(0, 160)}`).join(' ; '),
);

await browser.close();

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) {
  console.log('\nFailures:');
  for (const failure of failures) console.log(`  - ${failure}`);
}
process.exit(failed ? 1 : 0);
