// Application entry point: HTTP API + Socket.IO + built React client.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { Server as SocketServer } from 'socket.io';

import { attachUser } from './auth.mjs';
import { ROOT } from './db.mjs';
import { rateLimit } from './lib/rate-limit.mjs';
import { authRouter } from './routes/auth.mjs';
import { charactersRouter } from './routes/characters.mjs';
import { compendiumRouter, primeCompendium } from './routes/compendium.mjs';
import { diceRouter } from './routes/dice.mjs';
import { sessionsRouter } from './routes/sessions.mjs';
import { filesRouter } from './routes/files.mjs';
import { attachSocket, disconnectSessionUser } from './socket.mjs';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const WEB_DIST = path.join(ROOT, 'web', 'dist');

// Windows consoles default to a legacy code page, which turns the Russian
// startup banner into mojibake. Switch to UTF-8 when a console is attached.
if (process.platform === 'win32' && process.stdout.isTTY) {
  spawnSync('chcp.com', ['65001'], { stdio: 'ignore' });
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);

app.use(express.json({ limit: '1mb' }));

// The APK serves its bundle from a virtual origin and therefore talks to this
// server cross-origin. Only that origin is reflected: the browser client is
// same-origin and needs no CORS at all.
const APP_ORIGINS = [
  'http://appassets.androidplatform.net',
  'https://appassets.androidplatform.net',
];

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && APP_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Client');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});

app.use(attachUser);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, uptime: Math.round(process.uptime()), version: '1.10.0' });
});

app.use('/api/auth', rateLimit({ windowMs: 60_000, max: 20 }), authRouter);
app.use('/api/sessions', sessionsRouter);
app.use('/api/characters', charactersRouter);
app.use('/api/compendium', compendiumRouter);
app.use('/api/dice', diceRouter);
app.use('/api/files', filesRouter);

app.use('/api', (_req, res) => res.status(404).json({ error: 'Метод не найден' }));

// Static client. Missing build is reported instead of crashing the API.
const hasClient = fs.existsSync(path.join(WEB_DIST, 'index.html'));
if (hasClient) {
  app.use(
    express.static(WEB_DIST, {
      index: false,
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
        else if (/\.[0-9a-f]{8,}\./.test(path.basename(filePath))) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    }),
  );

  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(WEB_DIST, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res
      .status(503)
      .type('html')
      .send(
        `<!doctype html><html lang="ru"><meta charset="utf-8">
         <title>Our Table</title>
         <body style="font-family:system-ui;padding:2rem;line-height:1.6">
         <h1>Клиент ещё не собран</h1>
         <p>Выполните <code>npm run build</code> в папке проекта и перезапустите сервер.</p>
         <p>API доступен по адресу <a href="/api/health">/api/health</a>.</p></body></html>`,
      );
  });
}

// eslint-disable-next-line no-unused-vars -- Express identifies error handlers by arity.
app.use((error, req, res, _next) => {
  process.stderr.write(`[error] ${req.method} ${req.originalUrl}: ${error.stack || error}\n`);
  if (res.headersSent) return;
  res.status(500).json({ error: 'Внутренняя ошибка сервера' });
});

const server = http.createServer(app);
const io = new SocketServer(server, {
  cors: { origin: APP_ORIGINS, credentials: true },
  maxHttpBufferSize: 512 * 1024,
});
attachSocket(io);
app.locals.disconnectSessionUser = (sessionId, userId) =>
  disconnectSessionUser(io, sessionId, userId);

primeCompendium();

server.listen(PORT, HOST, () => {
  const addresses = Object.values(os.networkInterfaces())
    .flat()
    .filter((entry) => entry && entry.family === 'IPv4' && !entry.internal)
    .map((entry) => entry.address);

  process.stdout.write(`\n  Our Table запущен\n`);
  process.stdout.write(`  ├ локально:  http://localhost:${PORT}\n`);
  for (const address of addresses) {
    process.stdout.write(`  ├ в сети:    http://${address}:${PORT}\n`);
  }
  process.stdout.write(`  └ клиент:    ${hasClient ? 'собран' : 'НЕ СОБРАН (npm run build)'}\n\n`);
});

function shutdown(signal) {
  process.stdout.write(`\n${signal}: остановка сервера…\n`);
  io.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
