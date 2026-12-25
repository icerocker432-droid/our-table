/*
 * Офлайн-кэш приложения.
 *
 * Оболочка (index.html, бандлы, иконки) кэшируется сразу, остальное — по мере
 * запросов: компендиум весит десятки мегабайт, тянуть его целиком при установке
 * незачем. Запросы к API и сокетам не кэшируются никогда.
 *
 * Работает только в защищённом контексте: https или localhost. По локальной
 * сети через http:// сервис-воркер браузер не зарегистрирует.
 */
const VERSION = 'dnd-table-v12';
const SHELL = `${VERSION}-shell`;
const RUNTIME = `${VERSION}-runtime`;

const SHELL_FILES = ['/', '/index.html', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];

/** Ссылки на собранные бандлы из index.html: имена с хешем, заранее их не знаем. */
async function shellAssets() {
  try {
    const response = await fetch('/index.html', { cache: 'no-store' });
    const html = await response.text();
    const found = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((match) => match[1]);
    return [...new Set(found)];
  } catch {
    return [];
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      // Один недоступный файл не должен ломать установку.
      await Promise.allSettled(SHELL_FILES.map((file) => cache.add(file)));
      const assets = await shellAssets();
      await Promise.allSettled(assets.map((file) => cache.add(file)));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => !key.startsWith(VERSION)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

const cacheable = (request, url) => {
  if (request.method !== 'GET') return false;
  if (url.origin !== self.location.origin) return false;
  // Сервер и сокеты всегда живые.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io/')) return false;
  return true;
};

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (!cacheable(event.request, url)) return;

  // Навигация: сначала сеть (чтобы обновления подхватывались), офлайн — кэш.
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          const copy = response.clone();
          caches.open(SHELL).then((cache) => cache.put('/index.html', copy));
          return response;
        })
        .catch(() => caches.match('/index.html').then((hit) => hit ?? caches.match('/'))),
    );
    return;
  }

  // Всё остальное: из кэша сразу, в фоне обновляем.
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const network = fetch(event.request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(RUNTIME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached ?? network;
    }),
  );
});
