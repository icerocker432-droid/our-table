/**
 * Operating mode of the client.
 *
 * - `local`  — no server at all: characters, adventures and dice live in the
 *              browser/app storage, the compendium comes from bundled JSON.
 * - `server` — the same UI talks to the self-hosted Node server over HTTP and
 *              Socket.IO (rooms, party, shared combat).
 *
 * The Android app defaults to local so a player can build a character and a
 * DM can prepare an adventure before anyone is on the same Wi-Fi. A normal
 * browser defaults to server because that is where the server lives.
 */
import { useSyncExternalStore } from 'react';
import { appServer, isApp } from './bridge';
import type { User } from './types';

export type Mode = 'local' | 'server';

const MODE_KEY = 'dnd.mode';
const TOKEN_KEY = 'dnd.token';

/** Pseudo-user that stands in for an account while the client is offline. */
export const LOCAL_USER: User = {
  id: 'local',
  username: 'local',
  displayName: 'Локальный герой',
};

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function readStorage(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function writeStorage(key: string, value: string): void {
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    // Storage can be unavailable (private mode / disabled WebView storage).
    // The in-memory state still works for the current page.
  }
}

function forcedFromUrl(): Mode | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('local');
    if (raw === '1') return 'local';
    if (raw === '0') return 'server';
  } catch {
    // No URL API — keep the default.
  }
  return null;
}

/** Removes `?local=…` once it has been applied so reloads keep the choice. */
function stripUrlMode(): void {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('local')) return;
    url.searchParams.delete('local');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // Nothing to clean up.
  }
}

function defaultMode(): Mode {
  const stored = readStorage(MODE_KEY);
  if (stored === 'local' || stored === 'server') return stored;
  return isApp() ? 'local' : 'server';
}

const forced = forcedFromUrl();
if (forced) writeStorage(MODE_KEY, forced);
let currentMode: Mode = forced ?? defaultMode();
stripUrlMode();

export function getMode(): Mode {
  return currentMode;
}

export function isLocalMode(): boolean {
  return currentMode === 'local';
}

export function setMode(mode: Mode): void {
  if (mode === currentMode) return;
  currentMode = mode;
  writeStorage(MODE_KEY, mode);
  notify();
}

export function useMode(): Mode {
  return useSyncExternalStore(subscribe, getMode, getMode);
}

/**
 * Base URL of the table server without a trailing slash.
 * An empty string means "same origin" (the browser client).
 */
export function serverBase(): string {
  if (!isApp()) return '';
  try {
    return appServer().trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

/** True when the app is in server mode but no address has been configured. */
export function serverMissing(): boolean {
  return isApp() && !isLocalMode() && !serverBase();
}

let cachedToken: string | null = null;

/** Bearer token used by the app; browsers authenticate with a cookie. */
export function getToken(): string {
  if (cachedToken === null) cachedToken = readStorage(TOKEN_KEY);
  return cachedToken;
}

export function setToken(token: string): void {
  cachedToken = token;
  writeStorage(TOKEN_KEY, token);
}
