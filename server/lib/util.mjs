// Small shared helpers for the API layer.
import crypto from 'node:crypto';

export const newId = () => crypto.randomUUID();

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Human-friendly invite code (no 0/O/1/I to avoid dictation mistakes). */
export function newJoinCode(length = 6) {
  const bytes = crypto.randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i++) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return code;
}

export function badRequest(res, message) {
  return res.status(400).json({ error: message });
}

/** Trims and length-checks a string field; returns null when invalid. */
export function cleanText(value, { min = 0, max = 200, field = 'Поле' } = {}) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text.length < min || text.length > max) return null;
  return text;
}

/** Wraps async route handlers so rejections reach the error middleware. */
export const wrap = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);
