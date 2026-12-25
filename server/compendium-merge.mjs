// Reviewable merge proposals from a player's personal compendium to the DM's
// shared compendium. Diffs contain text, stats and damage fields only: images
// are never copied into personal_compendium and can never appear in a proposal.
import { createHash } from 'node:crypto';
import { db, now, plain, plainAll, transaction } from './db.mjs';
import { newId } from './lib/util.mjs';
import { loadCategory } from './compendium.mjs';
import { createCustomRecord, validateInput } from './custom-compendium.mjs';
import { getOverride, saveOverride } from './compendium-overrides.mjs';
import { textToHtml } from './custom-compendium.mjs';
import {
  listPersonalOverrides,
  listPersonalRecords,
  personalOverrideHash,
  personalRecordHash,
  removePersonalOverrideIfUnchanged,
  removePersonalRecordIfUnchanged,
} from './personal-compendium.mjs';

const sha = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function decodeEntities(text) {
  return String(text || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&amp;/gi, '&');
}

export function htmlToPlain(html) {
  return decodeEntities(
    String(html || '')
      .replace(/<\s*br\s*\/?>/gi, '\n')
      .replace(/<\/\s*(?:p|div|li|h[1-6]|tr)\s*>/gi, '\n')
      .replace(/<[^>]*>/g, ''),
  )
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\s+|\s+$/g, '');
}

function masterState(category, recordId) {
  const base = loadCategory(category).find((record) => record.id === recordId);
  if (!base) return null;
  const edit = getOverride(category, recordId);
  return {
    descriptionHtml: edit?.descriptionHtml || base.descriptionHtml || '',
    damageText: edit ? edit.damageText || '' : base.damageText || '',
    damageDice: edit ? edit.damageDice || '' : base.damageDice || '',
  };
}

const stateHash = (state) => sha([state.descriptionHtml, state.damageText, state.damageDice]);

/** Compute the current text-only difference between one user's layer and the DM's shared layer. */
export function computeMergeChanges(userId) {
  const changes = [];
  for (const record of listPersonalRecords(userId)) {
    const after = {
      category: record.category,
      title: record.title,
      titleEn: record.titleEn || '',
      tagline: record.tagline || '',
      params: (record.params || []).map((param) => ({ label: param.label || '', text: param.text || '' })),
      description: htmlToPlain(record.descriptionHtml),
    };
    const fields = [{ key: 'title', label: 'Название', before: null, after: after.title }];
    if (after.titleEn) fields.push({ key: 'titleEn', label: 'Английское название', before: null, after: after.titleEn });
    if (after.tagline) fields.push({ key: 'tagline', label: 'Краткое описание', before: null, after: after.tagline });
    if (after.params.length) {
      fields.push({
        key: 'params',
        label: 'Характеристики',
        before: null,
        after: after.params.map((param) => `${param.label ? `${param.label}: ` : ''}${param.text}`).join('\n'),
      });
    }
    if (after.description) fields.push({ key: 'description', label: 'Текст статьи', before: null, after: after.description });
    changes.push({
      id: newId(),
      kind: 'new',
      category: record.category,
      recordId: record.id,
      title: record.title,
      fields,
      proposed: after,
      afterHash: personalRecordHash(record),
      sourceHash: personalRecordHash(record),
      status: 'pending',
    });
  }

  for (const edit of listPersonalOverrides(userId)) {
    const before = masterState(edit.category, edit.recordId);
    if (!before) continue;
    const after = { ...before };
    const proposed = {};
    const fields = [];

    if (edit.descriptionHtml) {
      after.descriptionHtml = edit.descriptionHtml;
      if (after.descriptionHtml !== before.descriptionHtml) {
        proposed.description = htmlToPlain(after.descriptionHtml);
        fields.push({
          key: 'description',
          label: 'Текст описания',
          before: htmlToPlain(before.descriptionHtml),
          after: proposed.description,
        });
      }
    }
    if (edit.damageEdited) {
      after.damageText = edit.damageText || '';
      after.damageDice = edit.damageDice || '';
      if (after.damageText !== before.damageText) {
        proposed.damageText = after.damageText;
        fields.push({ key: 'damageText', label: 'Урон', before: before.damageText, after: after.damageText });
      }
      if (after.damageDice !== before.damageDice) {
        proposed.damageDice = after.damageDice;
        fields.push({ key: 'damageDice', label: 'Формула кубов', before: before.damageDice, after: after.damageDice });
      }
    }
    if (!fields.length) continue;
    const base = loadCategory(edit.category).find((record) => record.id === edit.recordId);
    changes.push({
      id: newId(),
      kind: 'edit',
      category: edit.category,
      recordId: edit.recordId,
      title: base?.title || '—',
      fields,
      proposed,
      beforeHash: stateHash(before),
      afterHash: stateHash(after),
      sourceHash: personalOverrideHash(edit),
      status: 'pending',
    });
  }
  return changes;
}

const fingerprint = (change) => `${change.kind}:${change.category}:${change.recordId}:${change.afterHash}`;

function history(sessionId, authorId) {
  return plainAll(
    db
      .prepare('SELECT * FROM compendium_merge_proposals WHERE session_id = ? AND author_id = ? ORDER BY created_at ASC')
      .all(sessionId, authorId),
  );
}

function historySets(sessionId, authorId) {
  const pending = new Set();
  const resolved = new Set();
  const any = new Set();
  for (const row of history(sessionId, authorId)) {
    let changes;
    try {
      changes = JSON.parse(row.changes);
    } catch {
      continue;
    }
    for (const change of Array.isArray(changes) ? changes : []) {
      if (change.status === 'superseded' || change.status === 'conflict') continue;
      const key = fingerprint(change);
      any.add(key);
      if (change.status === 'pending') pending.add(key);
      if (change.status === 'approved' || change.status === 'rejected') resolved.add(key);
    }
  }
  return { pending, resolved, any };
}

/** Offer shown to a player only when there is at least one fresh, undecided change. */
export function getMergeOffer(sessionId, userId) {
  const member = plain(
    db.prepare('SELECT role FROM members WHERE session_id = ? AND user_id = ?').get(sessionId, userId),
  );
  if (!member || member.role !== 'player') return { needsMerge: false, newCount: 0, editCount: 0 };
  const changes = computeMergeChanges(userId);
  const sets = historySets(sessionId, userId);
  const fresh = changes.filter((change) => !sets.any.has(fingerprint(change)));
  return {
    needsMerge: fresh.length > 0,
    newCount: fresh.filter((change) => change.kind === 'new').length,
    editCount: fresh.filter((change) => change.kind === 'edit').length,
    pendingCount: changes.filter((change) => sets.pending.has(fingerprint(change))).length,
  };
}

function serializeProposal(row) {
  let changes = [];
  try {
    changes = JSON.parse(row.changes);
  } catch {
    changes = [];
  }
  return {
    id: row.id,
    sessionId: row.session_id,
    authorId: row.author_id,
    authorName: row.author_name,
    status: row.status,
    changes: Array.isArray(changes) ? changes : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    resolvedAt: row.resolved_at || null,
  };
}

export function listPendingProposals(sessionId) {
  return plainAll(
    db
      .prepare("SELECT * FROM compendium_merge_proposals WHERE session_id = ? AND status = 'pending' ORDER BY created_at ASC")
      .all(sessionId),
  ).map(serializeProposal);
}

function getProposalRow(id) {
  return plain(db.prepare('SELECT * FROM compendium_merge_proposals WHERE id = ?').get(id));
}

/**
 * Send every unresolved personal change as a fresh snapshot. A previous pending
 * snapshot from this player is closed so the DM never sees duplicate cards.
 * Rejected changes stay suppressed until the player edits that record again.
 */
export function createOrRefreshProposal(sessionId, userId) {
  const member = plain(
    db.prepare('SELECT role FROM members WHERE session_id = ? AND user_id = ?').get(sessionId, userId),
  );
  if (!member) return { error: 'Вы не участник этой сессии' };
  if (member.role !== 'player') return { error: 'Мастер публикует изменения напрямую' };
  const all = computeMergeChanges(userId);
  const sets = historySets(sessionId, userId);
  const outstanding = all.filter((change) => !sets.resolved.has(fingerprint(change)));
  if (!outstanding.length) {
    return { created: false, newCount: 0, editCount: 0 };
  }
  const author = plain(db.prepare('SELECT display_name FROM users WHERE id = ?').get(userId));
  const id = newId();
  const stamp = now();
  transaction(() => {
    for (const row of history(sessionId, userId)) {
      if (row.status !== 'pending') continue;
      let old;
      try {
        old = JSON.parse(row.changes);
      } catch {
        old = [];
      }
      let hadDecision = false;
      for (const change of old) {
        if (change.status === 'approved' || change.status === 'rejected') hadDecision = true;
        if (change.status === 'pending') change.status = 'superseded';
      }
      db.prepare('UPDATE compendium_merge_proposals SET changes = ?, status = ?, updated_at = ? WHERE id = ?').run(
        JSON.stringify(old),
        hadDecision ? 'completed' : 'superseded',
        stamp,
        row.id,
      );
    }
    db.prepare(
      `INSERT INTO compendium_merge_proposals
         (id, session_id, author_id, author_name, changes, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`,
    ).run(id, sessionId, userId, author?.display_name || 'Игрок', JSON.stringify(outstanding), stamp, stamp);
  });
  return {
    created: true,
    proposal: serializeProposal(getProposalRow(id)),
    newCount: outstanding.filter((change) => change.kind === 'new').length,
    editCount: outstanding.filter((change) => change.kind === 'edit').length,
  };
}

function saveChanges(row, changes) {
  const stamp = now();
  const remaining = changes.some((change) => change.status === 'pending');
  db.prepare(
    'UPDATE compendium_merge_proposals SET changes = ?, status = ?, updated_at = ?, resolved_at = ? WHERE id = ?',
  ).run(JSON.stringify(changes), remaining ? 'pending' : 'completed', stamp, remaining ? null : stamp, row.id);
  return serializeProposal(getProposalRow(row.id));
}

/** Apply (or reject) one change. Applied edits/new records become shared immediately. */
export function decideCompendiumChange({ sessionId, proposalId, changeId, decision, masterId }) {
  const row = getProposalRow(proposalId);
  if (!row || row.session_id !== sessionId) return { error: 'Предложение не найдено' };
  if (row.status !== 'pending') return { error: 'Предложение уже закрыто' };
  if (decision !== 'approved' && decision !== 'rejected') return { error: 'Неизвестное решение' };
  let changes;
  try {
    changes = JSON.parse(row.changes);
  } catch {
    return { error: 'Повреждённое предложение' };
  }
  const change = Array.isArray(changes) ? changes.find((entry) => entry.id === changeId) : null;
  if (!change) return { error: 'Изменение не найдено' };
  if (change.status !== 'pending') return { error: 'Это изменение уже обработано' };

  if (decision === 'rejected') {
    change.status = 'rejected';
    change.decidedAt = now();
    change.decidedBy = masterId;
    return { ok: true, proposal: saveChanges(row, changes), change, applied: false };
  }

  if (change.kind === 'new') {
    const checked = validateInput(change.proposed);
    if (checked.error) return { error: checked.error };
    transaction(() => {
      createCustomRecord(masterId, checked.values);
      removePersonalRecordIfUnchanged(row.author_id, change.recordId, change.sourceHash);
      change.status = 'approved';
      change.decidedAt = now();
      change.decidedBy = masterId;
      saveChanges(row, changes);
    });
    return { ok: true, proposal: serializeProposal(getProposalRow(row.id)), change, applied: true };
  }

  if (change.kind === 'edit') {
    const current = masterState(change.category, change.recordId);
    if (!current || stateHash(current) !== change.beforeHash) {
      change.status = 'conflict';
      change.error = 'Запись уже изменилась у мастера — отклонено для повторной отправки';
      change.decidedAt = now();
      return { ok: true, proposal: saveChanges(row, changes), change, applied: false, conflict: change.error };
    }
    const existing = getOverride(change.category, change.recordId);
    const next = {
      descriptionHtml:
        change.proposed.description !== undefined ? textToHtml(change.proposed.description) : current.descriptionHtml,
      image: existing?.image || '',
      damageText: change.proposed.damageText !== undefined ? change.proposed.damageText : current.damageText,
      damageDice: change.proposed.damageDice !== undefined ? change.proposed.damageDice : current.damageDice,
      damageEdited:
        Boolean(existing?.damageEdited) ||
        change.proposed.damageText !== undefined ||
        change.proposed.damageDice !== undefined,
    };
    transaction(() => {
      saveOverride(masterId, change.category, change.recordId, next);
      removePersonalOverrideIfUnchanged(row.author_id, change.category, change.recordId, change.sourceHash);
      change.status = 'approved';
      change.decidedAt = now();
      change.decidedBy = masterId;
      saveChanges(row, changes);
    });
    return { ok: true, proposal: serializeProposal(getProposalRow(row.id)), change, applied: true };
  }

  return { error: 'Неизвестный тип изменения' };
}
