// Registration, login, logout and the current-user endpoint.
import { Router } from 'express';
import { db, now, plain } from '../db.mjs';
import {
  clearAuthCookie,
  createToken,
  deleteToken,
  hashPassword,
  isAppClient,
  readToken,
  requireAuth,
  setAuthCookie,
  verifyPassword,
} from '../auth.mjs';
import { badRequest, cleanText, newId, wrap } from '../lib/util.mjs';

export const authRouter = Router();

const publicUser = (row) => ({
  id: row.id,
  username: row.username,
  displayName: row.display_name,
  createdAt: row.created_at,
});

authRouter.post(
  '/register',
  wrap(async (req, res) => {
    const username = cleanText(req.body?.username, { min: 3, max: 32 });
    const displayName = cleanText(req.body?.displayName, { min: 1, max: 40 }) || username;
    const password = req.body?.password;

    if (!username || !/^[A-Za-z0-9_.-]+$/.test(username)) {
      return badRequest(res, 'Логин: 3–32 символа, латиница, цифры, «_ . -»');
    }
    if (typeof password !== 'string' || password.length < 6) {
      return badRequest(res, 'Пароль должен содержать минимум 6 символов');
    }

    const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (exists) return res.status(409).json({ error: 'Такой логин уже занят' });

    const { salt, hash } = await hashPassword(password);
    const user = {
      id: newId(),
      username,
      display_name: displayName,
      pass_hash: hash,
      pass_salt: salt,
      created_at: now(),
    };

    db.prepare(
      `INSERT INTO users (id, username, display_name, pass_hash, pass_salt, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(user.id, user.username, user.display_name, user.pass_hash, user.pass_salt, user.created_at);

    const token = createToken(user.id);
    setAuthCookie(res, token);
    res.status(201).json({
      user: publicUser(user),
      ...(isAppClient(req) ? { token: token.token } : {}),
    });
  }),
);

authRouter.post(
  '/login',
  wrap(async (req, res) => {
    const username = cleanText(req.body?.username, { min: 1, max: 32 });
    const password = req.body?.password;
    if (!username || typeof password !== 'string') {
      return badRequest(res, 'Укажите логин и пароль');
    }

    const row = plain(db.prepare('SELECT * FROM users WHERE username = ?').get(username));
    if (!row) return res.status(401).json({ error: 'Неверный логин или пароль' });

    const ok = await verifyPassword(password, row.pass_salt, row.pass_hash);
    if (!ok) return res.status(401).json({ error: 'Неверный логин или пароль' });

    const token = createToken(row.id);
    setAuthCookie(res, token);
    res.json({
      user: publicUser(row),
      ...(isAppClient(req) ? { token: token.token } : {}),
    });
  }),
);

authRouter.post('/logout', (req, res) => {
  deleteToken(readToken(req));
  clearAuthCookie(res);
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

authRouter.patch(
  '/me',
  requireAuth,
  wrap(async (req, res) => {
    const displayName = cleanText(req.body?.displayName, { min: 1, max: 40 });
    const password = req.body?.password;

    if (!displayName && !password) return badRequest(res, 'Нечего сохранять');
    let appToken = '';
    if (displayName) {
      db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(displayName, req.user.id);
    }
    if (password) {
      if (typeof password !== 'string' || password.length < 6) {
        return badRequest(res, 'Пароль должен содержать минимум 6 символов');
      }
      const { salt, hash } = await hashPassword(password);
      db.prepare('UPDATE users SET pass_hash = ?, pass_salt = ? WHERE id = ?').run(
        hash,
        salt,
        req.user.id,
      );
      deleteToken(readToken(req));
      const token = createToken(req.user.id);
      setAuthCookie(res, token);
      appToken = token.token;
    }
    res.json({ ok: true, ...(isAppClient(req) && appToken ? { token: appToken } : {}) });
  }),
);
