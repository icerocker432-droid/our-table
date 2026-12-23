// Sessions ("столы"), membership, invite codes, chat history and shared state.
import { Router } from 'express';
import { loadMembership, requireAuth } from '../auth.mjs';
import { db, getSessionState, now, plain, plainAll, saveSessionState, transaction } from '../db.mjs';
import { badRequest, cleanText, newId, newJoinCode, wrap } from '../lib/util.mjs';

export const sessionsRouter = Router();
sessionsRouter.use(requireAuth);

function serializeSession(row) {
  const counts = db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM members WHERE session_id = ?) AS members,
              (SELECT COUNT(*) FROM characters WHERE session_id = ?) AS characters`,
    )
    .get(row.id, row.id);
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    dmId: row.dm_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    memberCount: counts.members,
    characterCount: counts.characters,
  };
}

export function listMembers(sessionId) {
  return plainAll(
    db
      .prepare(
        `SELECT m.user_id, m.role, m.joined_at, u.username, u.display_name
         FROM members m JOIN users u ON u.id = m.user_id
         WHERE m.session_id = ?
         ORDER BY CASE m.role WHEN 'dm' THEN 0 ELSE 1 END, u.display_name COLLATE NOCASE`,
      )
      .all(sessionId),
  ).map((row) => ({
    userId: row.user_id,
    role: row.role,
    joinedAt: row.joined_at,
    username: row.username,
    displayName: row.display_name,
  }));
}

export function listCharacters(sessionId, viewerId, isDm) {
  const rows = plainAll(
    db
      .prepare('SELECT * FROM characters WHERE session_id = ? ORDER BY created_at')
      .all(sessionId),
  );
  return rows.map((row) => {
    const canEdit = isDm || row.owner_id === viewerId;
    const sheet = canEdit ? JSON.parse(row.sheet) : null;
    return {
      id: row.id,
      name: row.name,
      ownerId: row.owner_id,
      updatedAt: row.updated_at,
      canEdit,
      // Players see each other's public sheet data (class/level/AC/HP) but not notes.
      summary: publicSummary(JSON.parse(row.sheet)),
      sheet,
    };
  });
}

function publicSummary(sheet) {
  return {
    className: sheet?.className || '',
    level: sheet?.level || 1,
    species: sheet?.species || '',
    ac: sheet?.ac ?? null,
    hp: sheet?.hp ?? null,
    maxHp: sheet?.maxHp ?? null,
    portrait: typeof sheet?.portrait === 'string' ? sheet.portrait : undefined,
  };
}

sessionsRouter.get('/', (req, res) => {
  const rows = plainAll(
    db
      .prepare(
        `SELECT s.*, m.role FROM sessions s
         JOIN members m ON m.session_id = s.id
         WHERE m.user_id = ?
         ORDER BY s.updated_at DESC`,
      )
      .all(req.user.id),
  );
  res.json({
    sessions: rows.map((row) => ({ ...serializeSession(row), role: row.role })),
  });
});

sessionsRouter.post(
  '/',
  wrap(async (req, res) => {
    const name = cleanText(req.body?.name, { min: 1, max: 80 });
    const description = cleanText(req.body?.description ?? '', { min: 0, max: 600 });
    if (!name) return badRequest(res, 'Укажите название сессии');

    let code = newJoinCode();
    for (let attempt = 0; attempt < 10; attempt++) {
      const taken = db.prepare('SELECT 1 FROM sessions WHERE code = ?').get(code);
      if (!taken) break;
      code = newJoinCode();
    }

    const session = {
      id: newId(),
      code,
      name,
      description: description || '',
      dm_id: req.user.id,
      created_at: now(),
      updated_at: now(),
    };

    db.exec('BEGIN');
    try {
      db.prepare(
        `INSERT INTO sessions (id, code, name, description, dm_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        session.id,
        session.code,
        session.name,
        session.description,
        session.dm_id,
        session.created_at,
        session.updated_at,
      );
      db.prepare('INSERT INTO members (session_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(
        session.id,
        req.user.id,
        'dm',
        now(),
      );
      saveSessionState(session.id, {});
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }

    res.status(201).json({ session: { ...serializeSession(session), role: 'dm' } });
  }),
);

sessionsRouter.post(
  '/join',
  wrap(async (req, res) => {
    const raw = cleanText(req.body?.code, { min: 4, max: 12 });
    if (!raw) return badRequest(res, 'Введите код приглашения');
    const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');

    const session = plain(db.prepare('SELECT * FROM sessions WHERE code = ?').get(code));
    if (!session) return res.status(404).json({ error: 'Сессия с таким кодом не найдена' });

    const existing = db
      .prepare('SELECT role FROM members WHERE session_id = ? AND user_id = ?')
      .get(session.id, req.user.id);

    if (!existing) {
      db.prepare('INSERT INTO members (session_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(
        session.id,
        req.user.id,
        'player',
        now(),
      );
      db.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(now(), session.id);
    }

    res.json({
      session: {
        ...serializeSession(session),
        role: existing ? existing.role : 'player',
      },
    });
  }),
);

/**
 * DM notes, the NPC roster, the shops and the prepared adventure never leave
 * the server for players. Shops are special: players see a shop only while the
 * master keeps it open.
 */
export function publicSessionState(state, isDm) {
  if (isDm) return state;
  const shops = Array.isArray(state?.shops) ? state.shops : [];
  const combat = state?.combat ?? { active: false, round: 1, turnIndex: 0, combatants: [] };
  return {
    ...state,
    notes: '',
    npcs: [],
    adventure: null,
    shop: null,
    shops: shops.filter((shop) => shop && shop.open),
    // Hidden combatants leave only their name and portrait: the DM's numbers,
    // notes and conditions never reach the players at all.
    combat: {
      ...combat,
      combatants: (Array.isArray(combat.combatants) ? combat.combatants : []).map((entry) =>
        entry?.hidden
          ? {
              id: entry.id,
              name: entry.name,
              image: entry.image,
              initiative: entry.initiative,
              hp: 0,
              maxHp: 0,
              ac: null,
              notes: '',
              kind: 'monster',
              conditions: [],
              hidden: true,
            }
          : entry,
      ),
    },
  };
}

sessionsRouter.get('/:id', loadMembership, (req, res) => {
  res.json({
    session: { ...serializeSession(req.session), role: req.membership.role },
    members: listMembers(req.session.id),
    characters: listCharacters(req.session.id, req.user.id, req.isDm),
    state: publicSessionState(getSessionState(req.session.id), req.isDm),
    messages: listMessages(req.session.id, req.isDm),
  });
});

sessionsRouter.patch(
  '/:id',
  loadMembership,
  wrap(async (req, res) => {
    if (!req.isDm) return res.status(403).json({ error: 'Менять сессию может только мастер' });
    const name = cleanText(req.body?.name, { min: 1, max: 80 });
    const description = cleanText(req.body?.description ?? req.session.description, {
      min: 0,
      max: 600,
    });
    if (!name) return badRequest(res, 'Укажите название сессии');

    db.prepare('UPDATE sessions SET name = ?, description = ?, updated_at = ? WHERE id = ?').run(
      name,
      description || '',
      now(),
      req.session.id,
    );
    const updated = plain(db.prepare('SELECT * FROM sessions WHERE id = ?').get(req.session.id));
    res.json({ session: { ...serializeSession(updated), role: 'dm' } });
  }),
);

sessionsRouter.delete('/:id', loadMembership, (req, res) => {
  if (!req.isDm) return res.status(403).json({ error: 'Удалить сессию может только мастер' });
  // Characters belong to their players, not to the table. Detach them first so
  // an accidental table deletion never destroys a finished sheet.
  transaction(() => {
    db.prepare('UPDATE characters SET session_id = NULL WHERE session_id = ?').run(req.session.id);
    db.prepare('DELETE FROM sessions WHERE id = ?').run(req.session.id);
  });
  res.json({ ok: true });
});

sessionsRouter.post('/:id/leave', loadMembership, (req, res) => {
  if (req.isDm) {
    return res.status(400).json({
      error: 'Мастер не может покинуть сессию. Передайте роль или удалите сессию.',
    });
  }
  db.prepare('DELETE FROM members WHERE session_id = ? AND user_id = ?').run(
    req.session.id,
    req.user.id,
  );
  res.json({ ok: true });
});

sessionsRouter.delete('/:id/members/:userId', loadMembership, (req, res) => {
  if (!req.isDm) return res.status(403).json({ error: 'Удалять участников может только мастер' });
  if (req.params.userId === req.user.id) {
    return badRequest(res, 'Нельзя удалить самого себя');
  }
  db.prepare('DELETE FROM members WHERE session_id = ? AND user_id = ?').run(
    req.session.id,
    req.params.userId,
  );
  // Removing the membership row alone leaves the player's socket in the room:
  // they would keep receiving chat/state and could still write to the table.
  req.app.locals.disconnectSessionUser?.(req.session.id, req.params.userId);
  res.json({ ok: true, members: listMembers(req.session.id) });
});

function listMessages(sessionId, includeDmOnly = false, limit = 200) {
  const rows = plainAll(
    db
      .prepare(
        `SELECT m.id, m.user_id, m.kind, m.text, m.meta, m.created_at, u.display_name
         FROM messages m LEFT JOIN users u ON u.id = m.user_id
         WHERE m.session_id = ?
         ORDER BY m.created_at DESC LIMIT ?`,
      )
      .all(sessionId, limit),
  ).reverse();

  const messages = [];
  for (const row of rows) {
    const meta = row.meta ? JSON.parse(row.meta) : null;
    // Private DM rolls stay in the history for the master only. This filter is
    // applied in addition to the socket routing: reloading or opening
    // /messages directly must never reveal them to a player.
    if (meta?.dmOnly && !includeDmOnly) continue;
    messages.push({
      id: row.id,
      userId: row.user_id,
      author: row.display_name || 'Система',
      kind: row.kind,
      text: row.text,
      meta,
      createdAt: row.created_at,
    });
  }
  return messages;
}

sessionsRouter.get('/:id/messages', loadMembership, (req, res) => {
  res.json({ messages: listMessages(req.session.id, req.isDm) });
});

sessionsRouter.get('/:id/state', loadMembership, (req, res) => {
  res.json({ state: publicSessionState(getSessionState(req.session.id), req.isDm) });
});

sessionsRouter.put('/:id/state', loadMembership, (req, res) => {
  const state = req.body?.state;
  if (!state || typeof state !== 'object') return badRequest(res, 'Некорректное состояние');
  if (
    !req.isDm &&
    ('notes' in state || 'npcs' in state || 'adventure' in state || 'shop' in state || 'shops' in state)
  ) {
    return res.status(403).json({ error: 'Это может менять только мастер' });
  }
  const next = { ...getSessionState(req.session.id), ...state, updatedAt: now() };
  saveSessionState(req.session.id, next);
  db.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(now(), req.session.id);
  res.json({ state: publicSessionState(next, req.isDm) });
});
