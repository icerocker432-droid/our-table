// Realtime layer: presence, chat, dice rolls, shared state and character sync.
import { userFromToken, parseCookies } from './auth.mjs';
import { db, getSessionState, now, plain, saveSessionState } from './db.mjs';
import { rollFormula } from './lib/dice.mjs';
import { newId } from './lib/util.mjs';
import { publicSessionState } from './routes/sessions.mjs';
import {
  createOrRefreshProposal,
  decideCompendiumChange,
  getMergeOffer,
  listPendingProposals,
} from './compendium-merge.mjs';

const room = (sessionId) => `session:${sessionId}`;

/** @type {Map<string, Map<string, { userId: string, name: string, role: string }>>} */
const presence = new Map();

const publicPresence = (members) =>
  [...members.values()].filter(
    (entry, index, list) => list.findIndex((other) => other.userId === entry.userId) === index,
  );

function addPresence(sessionId, socketId, user, role) {
  if (!presence.has(sessionId)) presence.set(sessionId, new Map());
  presence.get(sessionId).set(socketId, { userId: user.id, name: user.display_name, role });
  return publicPresence(presence.get(sessionId));
}

function removePresence(sessionId, socketId) {
  const members = presence.get(sessionId);
  if (!members) return [];
  members.delete(socketId);
  if (!members.size) presence.delete(sessionId);
  return publicPresence(members);
}

/**
 * Drops every socket a kicked player still has in a session room. The route
 * also deletes the membership row; this closes live access immediately instead
 * of waiting for the player to reload.
 */
export function disconnectSessionUser(io, sessionId, userId) {
  const members = presence.get(sessionId);
  if (!members) return;

  const targets = [...members.entries()].filter(([, entry]) => entry.userId === userId);
  for (const [socketId] of targets) {
    const target = io.sockets.sockets.get(socketId);
    if (!target) continue;
    target.leave(room(sessionId));
    target.emit('session:kicked', { sessionId });
    target.disconnect(true);
  }
}

/**
 * Players get a redacted copy (no DM notes / NPC roster); each DM socket then
 * receives the full state so the table stays in sync without leaking secrets.
 */
function emitState(io, sessionId, state, by) {
  const dmSockets = [...(presence.get(sessionId) ?? [])].filter(
    ([, entry]) => entry.role === 'dm',
  );

  // DM sockets are skipped in the room broadcast: receiving the redacted copy
  // first would make the master's own notes and adventure blink away until the
  // full state arrived.
  const players = dmSockets.length
    ? io.to(room(sessionId)).except(dmSockets.map(([socketId]) => socketId))
    : io.to(room(sessionId));
  players.emit('state', { sessionId, state: publicSessionState(state, false), by });

  for (const [socketId] of dmSockets) {
    io.to(socketId).emit('state', { sessionId, state, by });
  }
}

function membership(sessionId, userId) {
  return plain(
    db
      .prepare(
        `SELECT m.role, s.name FROM members m JOIN sessions s ON s.id = m.session_id
         WHERE m.session_id = ? AND m.user_id = ?`,
      )
      .get(sessionId, userId),
  );
}

function storeMessage({ sessionId, userId, kind, text, meta }) {
  const message = {
    id: newId(),
    sessionId,
    userId,
    kind,
    text: String(text).slice(0, 4000),
    meta: meta ? JSON.stringify(meta) : null,
    createdAt: now(),
  };

  db.prepare(
    `INSERT INTO messages (id, session_id, user_id, kind, text, meta, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(message.id, sessionId, userId, kind, message.text, message.meta, message.createdAt);

  const author = plain(db.prepare('SELECT display_name FROM users WHERE id = ?').get(userId));
  return {
    id: message.id,
    userId,
    author: author?.display_name || 'Система',
    kind,
    text: message.text,
    meta: meta || null,
    createdAt: message.createdAt,
  };
}

export function attachSocket(io) {
  io.use((socket, next) => {
    const bearer = socket.handshake.auth?.token;
    const token =
      (typeof bearer === 'string' && bearer) ||
      parseCookies(socket.handshake.headers.cookie || '').dnd_token;
    const user = userFromToken(token);
    if (!user) return next(new Error('unauthorized'));
    socket.data.user = user;
    next();
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    /** @type {Set<string>} */
    const joined = new Set();

    /**
     * A socket keeps its per-connection `joined` set until it leaves, so a
     * membership row must be re-checked before every write. A kicked player is
     * removed from the room and told why.
     */
    const activeMembership = (sessionId) => {
      if (!sessionId || !joined.has(sessionId)) return null;
      const member = membership(sessionId, user.id);
      if (member) return member;
      joined.delete(sessionId);
      socket.leave(room(sessionId));
      const online = removePresence(sessionId, socket.id);
      io.to(room(sessionId)).emit('presence', { sessionId, online });
      return null;
    };

    socket.emit('ready', { user: { id: user.id, displayName: user.display_name } });

    socket.on('session:join', ({ sessionId } = {}, ack) => {
      const member = membership(sessionId, user.id);
      if (!member) return ack?.({ error: 'Вы не участник этой сессии' });

      joined.add(sessionId);
      socket.join(room(sessionId));
      const online = addPresence(sessionId, socket.id, user, member.role);

      io.to(room(sessionId)).emit('presence', { sessionId, online });
      ack?.({
        ok: true,
        role: member.role,
        state: publicSessionState(getSessionState(sessionId), member.role === 'dm'),
      });
      // Connecting to a table is the trigger for a compendium merge offer.
      // Only the player receives the offer; only DM sockets receive proposals.
      if (member.role === 'dm') {
        for (const proposal of listPendingProposals(sessionId)) {
          socket.emit('compendium:proposal', { sessionId, proposal });
        }
      } else {
        const offer = getMergeOffer(sessionId, user.id);
        if (offer.needsMerge || offer.pendingCount) socket.emit('compendium:offer', { sessionId, ...offer });
      }
    });

    socket.on('session:leave', ({ sessionId } = {}) => {
      if (!sessionId) return;
      joined.delete(sessionId);
      socket.leave(room(sessionId));
      const online = removePresence(sessionId, socket.id);
      io.to(room(sessionId)).emit('presence', { sessionId, online });
    });

    socket.on('chat:send', ({ sessionId, text } = {}, ack) => {
      if (!activeMembership(sessionId)) return ack?.({ error: 'Вы не участник этой сессии' });
      const clean = typeof text === 'string' ? text.trim() : '';
      if (!clean) return ack?.({ error: 'Пустое сообщение' });

      const message = storeMessage({ sessionId, userId: user.id, kind: 'chat', text: clean });
      io.to(room(sessionId)).emit('message', message);
      ack?.({ ok: true, message });
    });

    socket.on('compendium:propose', ({ sessionId } = {}, ack) => {
      const member = activeMembership(sessionId);
      if (!member) return ack?.({ error: 'Вы не участник этой сессии' });
      const result = createOrRefreshProposal(sessionId, user.id);
      if (result.error) return ack?.({ error: result.error });
      if (result.created) {
        for (const [socketId, entry] of presence.get(sessionId) ?? []) {
          if (entry.role === 'dm') {
            io.to(socketId).emit('compendium:proposal', { sessionId, proposal: result.proposal });
          }
        }
      }
      ack?.({
        ok: true,
        created: Boolean(result.created),
        newCount: result.newCount || 0,
        editCount: result.editCount || 0,
      });
    });

    socket.on('compendium:decide', ({ sessionId, proposalId, changeId, decision } = {}, ack) => {
      const member = activeMembership(sessionId);
      if (!member || member.role !== 'dm') {
        return ack?.({ error: 'Одобрять слияние компендиума может только мастер этого стола' });
      }
      const result = decideCompendiumChange({
        sessionId,
        proposalId,
        changeId,
        decision,
        masterId: user.id,
      });
      if (result.error) return ack?.({ error: result.error });

      // Every open DM tab gets the updated queue; the author gets the decision.
      for (const [socketId, entry] of presence.get(sessionId) ?? []) {
        if (entry.role === 'dm') {
          io.to(socketId).emit('compendium:proposal', { sessionId, proposal: result.proposal });
        }
        if (entry.userId === result.proposal.authorId) {
          io.to(socketId).emit('compendium:merge-result', {
            sessionId,
            proposal: result.proposal,
            change: result.change,
            applied: result.applied,
            conflict: result.conflict || null,
          });
        }
      }
      if (result.applied) {
        io.to(room(sessionId)).emit('compendium:changed', {
          sessionId,
          by: user.display_name,
        });
      }
      ack?.({
        ok: true,
        proposal: result.proposal,
        change: result.change,
        applied: result.applied,
        conflict: result.conflict || null,
      });
    });

    socket.on('dice:roll', ({ sessionId, formula, mode = 'normal', label = '', hidden = false } = {}, ack) => {
      const member = activeMembership(sessionId);
      if (!member) return ack?.({ error: 'Вы не участник этой сессии' });
      try {
        const roll = rollFormula(String(formula || '').slice(0, 80), { mode });
        // Only a DM can make a roll private to the master's side of the table.
        // For players the flag is ignored, never trusted as a way to write hidden data.
        const dmOnly = member.role === 'dm' && hidden === true;
        const message = storeMessage({
          sessionId,
          userId: user.id,
          kind: 'roll',
          text: label ? `${label}: ${roll.text}` : roll.text,
          meta: { roll, label, ...(dmOnly ? { dmOnly: true } : {}) },
        });
        if (dmOnly) {
          // Do not put a private roll in the public Socket.IO room at all: a
          // player never receives its result, even transiently. Every open DM
          // socket of this session gets it, so the master's tabs stay in sync.
          for (const [socketId, entry] of presence.get(sessionId) ?? []) {
            if (entry.role === 'dm') io.to(socketId).emit('message', message);
          }
        } else {
          io.to(room(sessionId)).emit('message', message);
        }
        ack?.({ ok: true, roll, message });
      } catch (error) {
        ack?.({ error: error.message });
      }
    });

    socket.on('state:update', ({ sessionId, patch } = {}, ack) => {
      const member = activeMembership(sessionId);
      if (!member) return ack?.({ error: 'Вы не участник этой сессии' });
      if (!patch || typeof patch !== 'object') return ack?.({ error: 'Некорректные данные' });

      const dmOnly = ['npcs', 'notes', 'adventure', 'shop', 'shops'];
      for (const key of dmOnly) {
        if (key in patch && member.role !== 'dm') {
          return ack?.({ error: 'Это может менять только мастер' });
        }
      }

      const next = { ...getSessionState(sessionId), ...patch, updatedAt: now() };
      saveSessionState(sessionId, next);
      db.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(now(), sessionId);

      emitState(io, sessionId, next, user.display_name);
      ack?.({ ok: true, state: publicSessionState(next, member.role === 'dm') });
    });

    socket.on('character:update', ({ characterId, sheet, name } = {}, ack) => {
      const row = plain(db.prepare('SELECT * FROM characters WHERE id = ?').get(characterId));
      if (!row) return ack?.({ error: 'Персонаж не найден' });
      if (!sheet || typeof sheet !== 'object') return ack?.({ error: 'Некорректный лист' });

      const isOwner = row.owner_id === user.id;
      const isDm =
        row.session_id && membership(row.session_id, user.id)?.role === 'dm';
      if (!isOwner && !isDm) return ack?.({ error: 'Нет доступа к персонажу' });

      const nextName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 60) : row.name;
      db.prepare('UPDATE characters SET name = ?, sheet = ?, updated_at = ? WHERE id = ?').run(
        nextName,
        JSON.stringify(sheet),
        now(),
        characterId,
      );

      if (row.session_id) {
        socket.to(room(row.session_id)).emit('character:updated', {
          characterId,
          name: nextName,
          sheet,
          by: user.display_name,
        });
      }
      ack?.({ ok: true });
    });

    socket.on('disconnect', () => {
      for (const sessionId of joined) {
        const online = removePresence(sessionId, socket.id);
        io.to(room(sessionId)).emit('presence', { sessionId, online });
      }
    });
  });
}
