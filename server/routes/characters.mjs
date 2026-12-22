// Character sheets. Stored as JSON so the builder can evolve without migrations.
import { Router } from 'express';
import { requireAuth } from '../auth.mjs';
import { db, now, plain, plainAll } from '../db.mjs';
import { badRequest, cleanText, newId, wrap } from '../lib/util.mjs';

export const charactersRouter = Router();
charactersRouter.use(requireAuth);

function canEdit(character, userId) {
  if (!character) return false;
  if (character.owner_id === userId) return true;
  if (!character.session_id) return false;
  const member = db
    .prepare('SELECT role FROM members WHERE session_id = ? AND user_id = ?')
    .get(character.session_id, userId);
  return member?.role === 'dm';
}

/** Owners and DMs edit; any member of the table may read the sheet. */
function canView(character, userId) {
  if (canEdit(character, userId)) return true;
  if (!character.session_id) return false;
  return Boolean(
    db
      .prepare('SELECT 1 AS ok FROM members WHERE session_id = ? AND user_id = ?')
      .get(character.session_id, userId),
  );
}

function serialize(row, userId = row.owner_id) {
  const sheet = JSON.parse(row.sheet);
  return {
    id: row.id,
    name: row.name,
    ownerId: row.owner_id,
    sessionId: row.session_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    canEdit: canEdit(row, userId),
    sheet,
    summary: publicSummary(sheet),
  };
}

charactersRouter.get('/', (req, res) => {
  const sessionId = typeof req.query.session === 'string' ? req.query.session : null;

  // Own characters plus every sheet visible through a shared session.
  const rows = plainAll(
    sessionId
      ? db
          .prepare('SELECT * FROM characters WHERE session_id = ? ORDER BY created_at')
          .all(sessionId)
      : db
          .prepare('SELECT * FROM characters WHERE owner_id = ? ORDER BY updated_at DESC')
          .all(req.user.id),
  );

  if (sessionId) {
    const member = db
      .prepare('SELECT role FROM members WHERE session_id = ? AND user_id = ?')
      .get(sessionId, req.user.id);
    if (!member) return res.status(403).json({ error: 'Вы не участник этой сессии' });
  }

  res.json({
    characters: rows.map((row) => {
      const editable = canEdit(row, req.user.id);
      return {
        id: row.id,
        name: row.name,
        ownerId: row.owner_id,
        sessionId: row.session_id,
        updatedAt: row.updated_at,
        canEdit: editable,
        sheet: editable ? JSON.parse(row.sheet) : null,
        summary: publicSummary(JSON.parse(row.sheet)),
      };
    }),
  });
});

function publicSummary(sheet) {
  return {
    className: sheet?.className || '',
    level: sheet?.level || 1,
    species: sheet?.species || '',
    ac: sheet?.ac ?? null,
    hp: sheet?.hp ?? null,
    maxHp: sheet?.maxHp ?? null,
    // Portraits are small JPEG data URLs; the party and the combat tracker need
    // them for every member, not just the owner.
    portrait: typeof sheet?.portrait === 'string' ? sheet.portrait : undefined,
  };
}

charactersRouter.post(
  '/',
  wrap(async (req, res) => {
    const name = cleanText(req.body?.name, { min: 1, max: 60 });
    if (!name) return badRequest(res, 'Укажите имя персонажа');

    const sheet = req.body?.sheet && typeof req.body.sheet === 'object' ? req.body.sheet : {};
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : null;

    if (sessionId) {
      const member = db
        .prepare('SELECT role FROM members WHERE session_id = ? AND user_id = ?')
        .get(sessionId, req.user.id);
      if (!member) return res.status(403).json({ error: 'Вы не участник этой сессии' });
    }

    const row = {
      id: newId(),
      session_id: sessionId,
      owner_id: req.user.id,
      name,
      sheet: JSON.stringify(sheet),
      created_at: now(),
      updated_at: now(),
    };

    db.prepare(
      `INSERT INTO characters (id, session_id, owner_id, name, sheet, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(row.id, row.session_id, row.owner_id, row.name, row.sheet, row.created_at, row.updated_at);

    res.status(201).json({ character: serialize(row, req.user.id) });
  }),
);

function loadRow(req, res) {
  const row = plain(db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id));
  if (!row) {
    res.status(404).json({ error: 'Персонаж не найден' });
    return null;
  }
  return row;
}

function loadCharacter(req, res, next) {
  const row = loadRow(req, res);
  if (!row) return;
  if (!canEdit(row, req.user.id)) {
    return res.status(403).json({ error: 'Нет доступа к этому персонажу' });
  }
  req.character = row;
  next();
}

/** Table members may open a fellow player's sheet in read-only mode. */
function loadViewable(req, res, next) {
  const row = loadRow(req, res);
  if (!row) return;
  if (!canView(row, req.user.id)) {
    return res.status(403).json({ error: 'Нет доступа к этому персонажу' });
  }
  req.character = row;
  next();
}

charactersRouter.get('/:id', loadViewable, (req, res) => {
  res.json({ character: serialize(req.character, req.user.id) });
});

charactersRouter.put(
  '/:id',
  loadCharacter,
  wrap(async (req, res) => {
    const name = cleanText(req.body?.name ?? req.character.name, { min: 1, max: 60 });
    if (!name) return badRequest(res, 'Укажите имя персонажа');

    const sheet = req.body?.sheet;
    if (!sheet || typeof sheet !== 'object') return badRequest(res, 'Некорректный лист персонажа');

    // Only the owner may move a sheet between tables; the DM may edit it in place.
    let sessionId = req.character.session_id;
    if ('sessionId' in (req.body ?? {})) {
      if (req.character.owner_id !== req.user.id) {
        return res.status(403).json({ error: 'Привязывать персонажа к столу может только владелец' });
      }
      const requested = req.body.sessionId;
      if (requested === null || requested === '') {
        sessionId = null;
      } else if (typeof requested === 'string') {
        const member = db
          .prepare('SELECT role FROM members WHERE session_id = ? AND user_id = ?')
          .get(requested, req.user.id);
        if (!member) return res.status(403).json({ error: 'Вы не участник этой сессии' });
        sessionId = requested;
      } else {
        return badRequest(res, 'Некорректный стол');
      }
    }

    db.prepare(
      'UPDATE characters SET name = ?, sheet = ?, session_id = ?, updated_at = ? WHERE id = ?',
    ).run(name, JSON.stringify(sheet), sessionId, now(), req.character.id);

    for (const touched of new Set([req.character.session_id, sessionId])) {
      if (touched) {
        db.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(now(), touched);
      }
    }

    res.json({
      character: serialize({
        ...req.character,
        name,
        sheet: JSON.stringify(sheet),
        session_id: sessionId,
        updated_at: now(),
      }, req.user.id),
    });
  }),
);

/**
 * The DM hands a sheet over to another player of the same table: the character
 * keeps its stats, only the owner changes (and with it who may edit the sheet).
 */
charactersRouter.patch(
  '/:id/owner',
  wrap(async (req, res) => {
    const row = plain(db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id));
    if (!row) return res.status(404).json({ error: 'Персонаж не найден' });
    if (!row.session_id) return badRequest(res, 'Персонаж не привязан к столу');

    const dm = db
      .prepare('SELECT role FROM members WHERE session_id = ? AND user_id = ?')
      .get(row.session_id, req.user.id);
    if (dm?.role !== 'dm') {
      return res.status(403).json({ error: 'Привязывать персонажа к игроку может только Мастер' });
    }

    const ownerId = String(req.body?.ownerId ?? '');
    const member = db
      .prepare('SELECT 1 AS ok FROM members WHERE session_id = ? AND user_id = ?')
      .get(row.session_id, ownerId);
    if (!member) return badRequest(res, 'Этот игрок не за столом');

    db.prepare('UPDATE characters SET owner_id = ?, updated_at = ? WHERE id = ?').run(ownerId, now(), row.id);
    db.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(now(), row.session_id);

    const updated = plain(db.prepare('SELECT * FROM characters WHERE id = ?').get(row.id));
    res.json({ character: serialize(updated, req.user.id) });
  }),
);
charactersRouter.delete('/:id', loadCharacter, (req, res) => {
  db.prepare('DELETE FROM characters WHERE id = ?').run(req.character.id);
  res.json({ ok: true });
});

charactersRouter.post('/:id/duplicate', loadCharacter, (req, res) => {
  const copy = {
    id: newId(),
    session_id: req.character.session_id,
    owner_id: req.user.id,
    name: `${req.character.name} (копия)`,
    sheet: req.character.sheet,
    created_at: now(),
    updated_at: now(),
  };
  db.prepare(
    `INSERT INTO characters (id, session_id, owner_id, name, sheet, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(copy.id, copy.session_id, copy.owner_id, copy.name, copy.sheet, copy.created_at, copy.updated_at);
  res.status(201).json({ character: serialize(copy, req.user.id) });
});

