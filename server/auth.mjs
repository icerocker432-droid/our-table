// Local accounts: scrypt password hashing + opaque cookie tokens.
// No third-party auth provider, everything stays on this machine.
import crypto from 'node:crypto';
import { db, now, plain } from './db.mjs';

const TOKEN_COOKIE = 'dnd_token';
const TOKEN_TTL_DAYS = 30;
const KEY_LEN = 64;

const scrypt = (password, salt) =>
  new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, KEY_LEN, (error, key) =>
      error ? reject(error) : resolve(key.toString('hex')),
    );
  });

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt, hash: await scrypt(password, salt) };
}

export async function verifyPassword(password, salt, expectedHash) {
  const actual = Buffer.from(await scrypt(password, salt), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export const tokenHash = (token) => crypto.createHash('sha256').update(token).digest('hex');

export function createToken(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + TOKEN_TTL_DAYS * 86_400_000).toISOString();
  db.prepare('INSERT INTO tokens (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    tokenHash(token),
    userId,
    now(),
    expires,
  );
  return { token, expires };
}

export function deleteToken(token) {
  if (!token) return;
  db.prepare('DELETE FROM tokens WHERE token_hash = ?').run(tokenHash(token));
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    if (!name) continue;
    out[name] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return out;
}

/**
 * Tokens arrive either as a browser cookie (same-origin web client) or as a
 * bearer header (the APK talks to the PC across origins, where cookies are
 * unreliable). The bearer form wins so an app request never depends on a
 * stale cookie left behind by an earlier login.
 */
export function readToken(req) {
  const header = req.headers?.authorization || '';
  if (header.startsWith('Bearer ')) {
    const bearer = header.slice(7).trim();
    if (bearer) return bearer;
  }
  return parseCookies(req.headers?.cookie)[TOKEN_COOKIE] || '';
}

export function userFromToken(token) {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.display_name, u.created_at, t.expires_at
       FROM tokens t JOIN users u ON u.id = t.user_id
       WHERE t.token_hash = ?`,
    )
    .get(tokenHash(token));
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    deleteToken(token);
    return null;
  }
  const { expires_at: _ignored, ...user } = plain(row);
  return user;
}

export function setAuthCookie(res, { token, expires }) {
  const maxAge = Math.floor((new Date(expires).getTime() - Date.now()) / 1000);
  res.append(
    'Set-Cookie',
    `${TOKEN_COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}`,
  );
}

export function clearAuthCookie(res) {
  res.append('Set-Cookie', `${TOKEN_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
}

/** True when the request comes from the Android shell rather than a browser. */
export const isAppClient = (req) => req.headers?.['x-client'] === 'app';

/** Populates `req.user` when a valid token is present. Never rejects on its own. */
export function attachUser(req, _res, next) {
  req.user = userFromToken(readToken(req));
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход в аккаунт' });
  next();
}

/** Loads the session row and the caller's membership; 404/403 otherwise. */
export function loadMembership(req, res, next) {
  const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(req.params.id);
  if (!session) return res.status(404).json({ error: 'Сессия не найдена' });

  const member = db
    .prepare('SELECT * FROM members WHERE session_id = ? AND user_id = ?')
    .get(session.id, req.user.id);

  if (!member) return res.status(403).json({ error: 'Вы не участник этой сессии' });

  req.session = plain(session);
  req.membership = plain(member);
  req.isDm = member.role === 'dm';
  next();
}
