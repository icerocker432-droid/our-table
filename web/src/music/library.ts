/**
 * Библиотека треков: встроенные из `web/public/music` плюс свои, добавленные
 * в приложении. Свои лежат в IndexedDB — на телефоне в APK это работает так же,
 * как в браузере, и ничего не нужно пересобирать.
 */
import type { MusicTrack } from './player';

const DB_NAME = 'our-table-music';
const DB_STORE = 'tracks';
const DB_VERSION = 1;

export interface StoredTrack extends MusicTrack {
  blob: Blob;
  addedAt: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DB_STORE)) {
        db.createObjectStore(DB_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Не удалось открыть хранилище'));
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Ошибка хранилища'));
  });
}

export async function loadStoredTracks(): Promise<StoredTrack[]> {
  if (!('indexedDB' in window)) return [];
  try {
    const db = await openDb();
    const store = db.transaction(DB_STORE, 'readonly').objectStore(DB_STORE);
    const all = await requestToPromise(store.getAll() as IDBRequest<StoredTrack[]>);
    db.close();
    return all.sort((a, b) => a.addedAt - b.addedAt);
  } catch {
    return [];
  }
}

export async function saveStoredTrack(track: StoredTrack): Promise<void> {
  const db = await openDb();
  const store = db.transaction(DB_STORE, 'readwrite').objectStore(DB_STORE);
  await requestToPromise(store.put(track));
  db.close();
}

export async function deleteStoredTrack(id: string): Promise<void> {
  const db = await openDb();
  const store = db.transaction(DB_STORE, 'readwrite').objectStore(DB_STORE);
  await requestToPromise(store.delete(id));
  db.close();
}

interface Manifest {
  tracks: Array<{
    id: string;
    title: string;
    file?: string;
    layers?: Array<{ key: string; title: string; file: string }>;
    once?: boolean;
    overlay?: boolean;
  }>;
}

/** Встроенные треки: список в `web/public/music/index.json`. */
export async function loadBundledTracks(): Promise<MusicTrack[]> {
  try {
    const response = await fetch('/music/index.json', { cache: 'no-cache' });
    if (!response.ok) return [];
    const manifest = (await response.json()) as Manifest;
    return manifest.tracks.map((track) => ({ ...track }));
  } catch {
    return [];
  }
}

export function makeTitle(fileName: string): string {
  const base = fileName.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim();
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : 'Мой трек';
}
