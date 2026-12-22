// Smoke test for the offline/APK server path: CORS allowlist, bearer auth,
// DM-only adventure redaction over HTTP and sockets, and socket dice rolls.
//
// Start the server on a throwaway database first, then run the test:
//   $env:DND_DB = "$env:TEMP\dnd-smoke.db"; $env:PORT = "3210"; npm start
//   npm --prefix web run smoke:offline
//
// Override the target with SMOKE_BASE (defaults to http://127.0.0.1:3210).
import { io } from 'socket.io-client';

const BASE = process.env.SMOKE_BASE || 'http://127.0.0.1:3210';
const APP_ORIGIN = 'http://appassets.androidplatform.net';
const EVIL_ORIGIN = 'https://evil.example';

let passed = 0;
let failed = 0;

function check(name, condition, extra = '') {
  if (condition) {
    passed += 1;
    console.log(`PASS ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL ${name}${extra ? ` :: ${extra}` : ''}`);
  }
}

async function call(path, { method = 'GET', token, body, origin = APP_ORIGIN, client = 'app' } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (client) headers['X-Client'] = client;
  if (origin) headers.Origin = origin;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { res, data };
}

function once(socket, event, ms = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`timeout waiting for ${event}`));
    }, ms);
    function handler(payload) {
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    }
    socket.on(event, handler);
  });
}

function connect(token) {
  return new Promise((resolve, reject) => {
    const socket = io(BASE, {
      transports: ['websocket'],
      auth: token ? { token } : undefined,
      reconnection: false,
      timeout: 5000,
    });
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error('socket connect timeout'));
    }, 6000);
    socket.on('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.on('connect_error', (error) => {
      clearTimeout(timer);
      socket.close();
      reject(error);
    });
  });
}

const emitAck = (socket, event, payload) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`ack timeout ${event}`)), 5000);
    socket.emit(event, payload, (answer) => {
      clearTimeout(timer);
      resolve(answer);
    });
  });

async function main() {
  // --- CORS ---------------------------------------------------------------
  const preflight = await fetch(`${BASE}/api/sessions`, {
    method: 'OPTIONS',
    headers: {
      Origin: APP_ORIGIN,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization,content-type,x-client',
    },
  });
  check('preflight status 204', preflight.status === 204, String(preflight.status));
  check(
    'preflight reflects app origin',
    preflight.headers.get('access-control-allow-origin') === APP_ORIGIN,
    String(preflight.headers.get('access-control-allow-origin')),
  );
  check(
    'preflight allows bearer and x-client',
    /authorization/i.test(preflight.headers.get('access-control-allow-headers') || '') &&
      /x-client/i.test(preflight.headers.get('access-control-allow-headers') || ''),
    preflight.headers.get('access-control-allow-headers') || '',
  );

  const evil = await call('/api/health', { origin: EVIL_ORIGIN });
  check('health ok without app origin', evil.res.status === 200, String(evil.res.status));
  check(
    'unknown origin gets no CORS grant',
    evil.res.headers.get('access-control-allow-origin') === null,
    String(evil.res.headers.get('access-control-allow-origin')),
  );

  // --- auth ---------------------------------------------------------------
  const suffix = Date.now().toString(36);
  const dm = await call('/api/auth/register', {
    method: 'POST',
    body: { username: `dm_${suffix}`, password: 'secret123', displayName: 'Мастер' },
  });
  check('register dm 201', dm.res.status === 201, JSON.stringify(dm.data));
  check('register dm returns token for app', typeof dm.data?.token === 'string' && dm.data.token.length > 20);
  check(
    'register response carries CORS origin',
    dm.res.headers.get('access-control-allow-origin') === APP_ORIGIN,
  );

  const player = await call('/api/auth/register', {
    method: 'POST',
    body: { username: `pl_${suffix}`, password: 'secret123', displayName: 'Игрок' },
  });
  check('register player 201', player.res.status === 201, JSON.stringify(player.data));

  const dmToken = dm.data.token;
  const playerToken = player.data.token;

  const me = await call('/api/auth/me', { token: dmToken });
  check('bearer /me works', me.res.status === 200 && me.data?.user?.displayName === 'Мастер');

  const anon = await call('/api/auth/me', { token: '' });
  check('anonymous /me 401', anon.res.status === 401, String(anon.res.status));

  const browserLogin = await call('/api/auth/login', {
    method: 'POST',
    client: null,
    body: { username: `dm_${suffix}`, password: 'secret123' },
  });
  check('browser login has no token field', browserLogin.res.status === 200 && !browserLogin.data?.token);
  check(
    'browser login sets cookie',
    /dnd_token=/.test(browserLogin.res.headers.get('set-cookie') || ''),
  );

  // --- rooms and the adventure -------------------------------------------
  const created = await call('/api/sessions', {
    method: 'POST',
    token: dmToken,
    body: { name: 'Тестовый стол', description: 'смоук' },
  });
  check('create session 201', created.res.status === 201, JSON.stringify(created.data));
  const sessionId = created.data?.session?.id;
  const code = created.data?.session?.code;
  check('session has code', typeof code === 'string' && code.length >= 4);

  const joined = await call('/api/sessions/join', {
    method: 'POST',
    token: playerToken,
    body: { code },
  });
  check('player joins by code', joined.res.status === 200 && joined.data?.session?.role === 'player');

  // --- custom compendium --------------------------------------------------
  const customBody = {
    category: 'monsters',
    title: `Смоук-гоблин ${suffix}`,
    titleEn: 'Smoke goblin',
    tagline: 'Проверка домашних статей',
    description: 'Первый абзац.\n\nВторой абзац.',
    params: [{ label: 'КД', text: '13' }],
  };
  const custom = await call('/api/compendium/custom', {
    method: 'POST',
    token: dmToken,
    body: customBody,
  });
  check(
    'dm creates a custom compendium record',
    custom.res.status === 201 && custom.data?.record?.custom === true,
    JSON.stringify(custom.data),
  );
  const customId = custom.data?.record?.id;

  const customList = await call('/api/compendium/custom', { token: playerToken });
  check(
    'player reads custom records read-only',
    customList.res.status === 200 &&
      customList.data?.canEdit === false &&
      customList.data?.records?.some((record) => record.id === customId),
    JSON.stringify(customList.data),
  );

  const playerCustom = await call('/api/compendium/custom', {
    method: 'POST',
    token: playerToken,
    body: { ...customBody, title: 'Взлом' },
  });
  check('player cannot create custom records', playerCustom.res.status === 403, String(playerCustom.res.status));

  const customEdit = await call(`/api/compendium/custom/${customId}`, {
    method: 'PUT',
    token: dmToken,
    body: { ...customBody, title: `${customBody.title} (изм.)` },
  });
  check(
    'dm updates a custom record',
    customEdit.res.status === 200 && customEdit.data?.record?.title === `${customBody.title} (изм.)`,
    JSON.stringify(customEdit.data),
  );

  const customDelete = await call(`/api/compendium/custom/${customId}`, {
    method: 'DELETE',
    token: dmToken,
  });
  check('dm deletes a custom record', customDelete.res.status === 200, JSON.stringify(customDelete.data));

  const adventure = {
    id: 'adv-smoke',
    title: 'Проклятие смоук-теста',
    summary: 'Проверка видимости',
    levelRange: '1–3',
    scenes: [{ id: 's1', title: 'Вход', description: 'Тёмный коридор', encounter: '' }],
    npcs: [],
    rewards: '',
    notes: 'секрет мастера',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  const dmState = await call(`/api/sessions/${sessionId}/state`, {
    method: 'PUT',
    token: dmToken,
    body: { state: { adventure, notes: 'секрет мастера', npcs: [{ id: 'n1', name: 'Трактирщик' }], combat: { round: 1 } } },
  });
  check('dm writes adventure', dmState.res.status === 200 && dmState.data?.state?.adventure?.title === adventure.title, JSON.stringify(dmState.data));

  const playerView = await call(`/api/sessions/${sessionId}`, { token: playerToken });
  check('player state hides adventure', playerView.data?.state?.adventure === null, JSON.stringify(playerView.data?.state?.adventure));
  check('player state hides notes', playerView.data?.state?.notes === '');
  check('player state hides npcs', Array.isArray(playerView.data?.state?.npcs) && playerView.data.state.npcs.length === 0);
  check('player still sees combat', playerView.data?.state?.combat?.round === 1);

  const playerHack = await call(`/api/sessions/${sessionId}/state`, {
    method: 'PUT',
    token: playerToken,
    body: { state: { adventure: { title: 'взлом' } } },
  });
  check('player cannot write adventure', playerHack.res.status === 403, String(playerHack.res.status));

  const playerCombat = await call(`/api/sessions/${sessionId}/state`, {
    method: 'PUT',
    token: playerToken,
    body: { state: { combat: { round: 2 } } },
  });
  check('player can write combat', playerCombat.res.status === 200, JSON.stringify(playerCombat.data));
  check('player combat response is redacted', playerCombat.data?.state?.adventure === null);

  const dmAfter = await call(`/api/sessions/${sessionId}/state`, { token: dmToken });
  check('dm keeps adventure after player write', dmAfter.data?.state?.adventure?.title === adventure.title);
  check('dm sees updated combat', dmAfter.data?.state?.combat?.round === 2);

  // --- realtime -----------------------------------------------------------
  const badSocket = await connect('not-a-token').then(
    () => null,
    (error) => error,
  );
  check('socket rejects bad token', badSocket instanceof Error, String(badSocket));

  const dmSocket = await connect(dmToken);
  const playerSocket = await connect(playerToken);
  try {
    const playerJoin = await emitAck(playerSocket, 'session:join', { sessionId });
    check('player socket joins', playerJoin?.ok === true, JSON.stringify(playerJoin));

    const dmJoin = await emitAck(dmSocket, 'session:join', { sessionId });
    check('dm socket joins with role dm', dmJoin?.ok === true && dmJoin?.role === 'dm', JSON.stringify(dmJoin));

    const playerState = once(playerSocket, 'state');
    const dmStateEvent = once(dmSocket, 'state');
    const patch = await emitAck(dmSocket, 'state:update', {
      sessionId,
      patch: { adventure: { ...adventure, title: 'Сокетное приключение' } },
    });
    check('dm socket updates adventure', patch?.ok === true, JSON.stringify(patch));

    const [playerEvent, dmEvent] = await Promise.all([playerState, dmStateEvent]);
    check('player socket event hides adventure', playerEvent?.state?.adventure === null, JSON.stringify(playerEvent?.state?.adventure));
    check('dm socket event carries adventure', dmEvent?.state?.adventure?.title === 'Сокетное приключение', JSON.stringify(dmEvent?.state?.adventure?.title));

    const hack = await emitAck(playerSocket, 'state:update', {
      sessionId,
      patch: { adventure: { title: 'взлом по сокету' } },
    });
    check('player socket cannot write adventure', typeof hack?.error === 'string', JSON.stringify(hack));

    const combat = await emitAck(playerSocket, 'state:update', {
      sessionId,
      patch: { combat: { round: 3 } },
    });
    check('player socket can update combat', combat?.ok === true, JSON.stringify(combat));
    check('player socket combat response redacted', combat?.state?.adventure === null);

    const roll = await emitAck(playerSocket, 'dice:roll', { sessionId, formula: '2d6+1', label: 'тест' });
    check(
      'socket dice roll works',
      roll?.ok === true &&
        typeof roll?.roll?.total === 'number' &&
        typeof roll?.roll?.text === 'string' &&
        Array.isArray(roll?.roll?.terms),
      JSON.stringify(roll?.error || roll?.roll),
    );

    // --- kicking must revoke live access --------------------------------
    const character = await call('/api/characters', {
      method: 'POST',
      token: playerToken,
      body: { name: 'Смоук-герой', sessionId, sheet: { className: 'Воин', level: 1 } },
    });
    check(
      'player creates character in session',
      character.res.status === 201 && character.data?.character?.sessionId === sessionId,
      JSON.stringify(character.data),
    );
    const characterId = character.data?.character?.id;

    const kickedEvent = once(playerSocket, 'session:kicked');
    const kick = await call(`/api/sessions/${sessionId}/members/${player.data.user.id}`, {
      method: 'DELETE',
      token: dmToken,
    });
    const kickedPayload = await kickedEvent.catch(() => null);
    check('dm kicks player', kick.res.status === 200, JSON.stringify(kick.data));
    check(
      'kicked socket gets session:kicked',
      kickedPayload?.sessionId === sessionId,
      JSON.stringify(kickedPayload),
    );

    const ghost = await connect(playerToken);
    try {
      const rejoin = await emitAck(ghost, 'session:join', { sessionId });
      check('kicked player cannot rejoin', typeof rejoin?.error === 'string', JSON.stringify(rejoin));

      const ghostChat = await emitAck(ghost, 'chat:send', { sessionId, text: 'я всё ещё тут?' });
      check('kicked player cannot chat', typeof ghostChat?.error === 'string', JSON.stringify(ghostChat));

      const ghostRoll = await emitAck(ghost, 'dice:roll', { sessionId, formula: '1d20' });
      check('kicked player cannot roll', typeof ghostRoll?.error === 'string', JSON.stringify(ghostRoll));
    } finally {
      ghost.close();
    }

    // --- deleting a table keeps its characters --------------------------
    const removed = await call(`/api/sessions/${sessionId}`, {
      method: 'DELETE',
      token: dmToken,
    });
    check('dm deletes session', removed.res.status === 200, JSON.stringify(removed.data));

    const kept = await call(`/api/characters/${characterId}`, { token: playerToken });
    check(
      'character survives session deletion',
      kept.res.status === 200,
      String(kept.res.status),
    );
    check(
      'character is detached from the deleted session',
      kept.data?.character?.sessionId === null,
      JSON.stringify(kept.data?.character?.sessionId),
    );
  } finally {
    dmSocket.close();
    playerSocket.close();
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
}

main().catch((error) => {
  console.error('SMOKE CRASH', error);
  process.exitCode = 1;
});
