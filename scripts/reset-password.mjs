/**
 * Сбрасывает пароль пользователя в базе приложения.
 *
 * Пароли хранятся как scrypt-хеш с солью (см. server/auth.mjs), поэтому
 * восстановить старый нельзя — только задать новый.
 *
 *   node scripts/reset-password.mjs <логин> <новый-пароль> [путь-к-базе]
 */import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import path from 'node:path';

const KEY_LEN = 64;

const [username, password, dbPath] = process.argv.slice(2);
if (!username || !password) {
  console.error('использование: node scripts/reset-password.mjs <логин> <пароль> [база]');
  process.exit(1);
}

const file = dbPath ?? path.resolve('data/app.db');
const hash = crypto.randomBytes(16).toString('hex');
const key = await new Promise((resolve, reject) => {
  crypto.scrypt(password, hash, KEY_LEN, (error, derived) =>
    error ? reject(error) : resolve(derived.toString('hex')),
  );
});

const db = new DatabaseSync(file);
const row = db.prepare('SELECT id, username, display_name FROM users WHERE username = ?').get(username);
if (!row) {
  console.error('пользователь не найден:', username);
  db.close();
  process.exit(1);
}

db.prepare('UPDATE users SET pass_hash = ?, pass_salt = ? WHERE id = ?').run(key, hash, row.id);
// Все выданные токены сбрасываем: старые сессии не должны остаться.
db.prepare('DELETE FROM tokens WHERE user_id = ?').run(row.id);
db.close();

console.log(`пароль обновлён: ${row.username} (${row.display_name})`);
