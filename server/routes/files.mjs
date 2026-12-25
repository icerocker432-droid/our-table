// Private per-account documents. Rows are always scoped by req.user.id.
import { Router } from 'express';
import express from 'express';
import { db, now, plain, plainAll } from '../db.mjs';
import { requireAuth } from '../auth.mjs';
import { newId } from '../lib/util.mjs';

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_FILES_PER_USER = 60;
export const filesRouter = Router();
filesRouter.use(requireAuth);

const TEXT_EXTENSIONS = new Map([
  ['txt', 'text/plain; charset=utf-8'],
  ['text', 'text/plain; charset=utf-8'],
  ['md', 'text/markdown; charset=utf-8'],
  ['markdown', 'text/markdown; charset=utf-8'],
  ['rst', 'text/plain; charset=utf-8'],
  ['json', 'application/json; charset=utf-8'],
  ['jsonl', 'application/x-ndjson; charset=utf-8'],
  ['csv', 'text/csv; charset=utf-8'],
  ['tsv', 'text/tab-separated-values; charset=utf-8'],
  ['yaml', 'application/yaml; charset=utf-8'],
  ['yml', 'application/yaml; charset=utf-8'],
  ['xml', 'application/xml; charset=utf-8'],
  ['log', 'text/plain; charset=utf-8'],
  ['ini', 'text/plain; charset=utf-8'],
  ['toml', 'text/plain; charset=utf-8'],
  ['tex', 'text/plain; charset=utf-8'],
]);

function cleanName(input) {
  let name = String(input || 'file.txt').normalize('NFKC');
  name = name.split(/[\\/]/).pop() || 'file';
  name = name.replace(/[\u0000-\u001f\u007f]/g, '').replace(/[<>:"|?*]/g, '_').trim().replace(/[. ]+$/g, '');
  if (!name) name = 'file';
  if (name.length > 180) {
    const dot = name.lastIndexOf('.');
    const ext = dot > 0 ? name.slice(dot).slice(0, 16) : '';
    name = name.slice(0, 180 - ext.length) + ext;
  }
  return name;
}

function metadata(row) {
  return { id: row.id, name: row.name, mime: row.mime, size: row.size, createdAt: row.created_at };
}

filesRouter.get('/', (req, res) => {
  res.json({
    files: plainAll(
      db.prepare('SELECT id, name, mime, size, created_at FROM user_files WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id),
    ).map(metadata),
    limits: { maxBytes: MAX_FILE_BYTES, maxFiles: MAX_FILES_PER_USER },
  });
});

filesRouter.post(
  '/',
  express.raw({ type: 'application/octet-stream', limit: MAX_FILE_BYTES }),
  (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(400).json({ error: 'Файл пустой или не передан' });
    }
    const name = cleanName(req.query.name);
    const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
    let mime;
    if (ext === 'pdf') {
      if (req.body.subarray(0, 5).toString('ascii') !== '%PDF-') {
        return res.status(400).json({ error: 'Файл с расширением .pdf не является PDF' });
      }
      mime = 'application/pdf';
    } else if (TEXT_EXTENSIONS.has(ext)) {
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(req.body);
        if (text.includes('\u0000')) throw new Error('binary');
      } catch {
        return res.status(400).json({ error: 'Текстовый файл должен быть в кодировке UTF-8 без двоичных данных' });
      }
      mime = TEXT_EXTENSIONS.get(ext);
    } else {
      return res.status(415).json({ error: 'Поддерживаются PDF и текстовые файлы: TXT, MD, JSON, CSV, TSV, YAML, XML, LOG, INI, TOML, TEX' });
    }
    const count = Number(db.prepare('SELECT COUNT(*) AS count FROM user_files WHERE user_id = ?').get(req.user.id).count);
    if (count >= MAX_FILES_PER_USER) {
      return res.status(400).json({ error: `В личном хранилище уже ${MAX_FILES_PER_USER} файлов — удалите ненужные` });
    }
    const id = newId();
    db.prepare('INSERT INTO user_files (id, user_id, name, mime, size, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      id, req.user.id, name, mime, req.body.length, req.body, now(),
    );
    res.status(201).json({ file: { id, name, mime, size: req.body.length, createdAt: now() } });
  },
);

filesRouter.get('/:id/download', (req, res) => {
  const row = plain(db.prepare('SELECT * FROM user_files WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id));
  if (!row) return res.status(404).json({ error: 'Файл не найден' });
  const ascii = row.name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  res.setHeader('Content-Type', row.mime);
  res.setHeader('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(row.name)}`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Length', String(row.size));
  res.send(Buffer.from(row.data));
});

filesRouter.delete('/:id', (req, res) => {
  const result = db.prepare('DELETE FROM user_files WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  if (Number(result.changes) === 0) return res.status(404).json({ error: 'Файл не найден' });
  res.json({ ok: true });
});

filesRouter.use((error, _req, res, next) => {
  if (error?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Файл больше 25 МБ' });
  }
  if (error) return res.status(400).json({ error: 'Не удалось принять файл' });
  next();
});
