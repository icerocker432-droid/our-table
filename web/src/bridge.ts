/**
 * Access to the Android shell that wraps this client.
 *
 * The APK embeds the web app in a WebView and injects `window.AndroidBridge`.
 * The client only uses it for one thing: letting the player fix the server
 * address (or reload) without reinstalling the app. Everything else works the
 * same as in a normal browser.
 */
import { translate } from './i18n-core';

interface Bridge {
  isApp?: () => boolean;
  getServer?: () => string;
  changeServer?: () => void;
  reload?: () => void;
}

declare global {
  interface Window {
    AndroidBridge?: Bridge;
  }
}

const bridge = (): Bridge | null => {
  if (typeof window === 'undefined') return null;
  const value = window.AndroidBridge;
  return value && typeof value === 'object' ? value : null;
};

/** True when the page runs inside the Android app. */
export function isApp(): boolean {
  try {
    return bridge()?.isApp?.() === true;
  } catch {
    return false;
  }
}

/** Server address the shell is currently pointed at, without a trailing slash. */
export function appServer(): string {
  try {
    return bridge()?.getServer?.() ?? '';
  } catch {
    return '';
  }
}

/** Opens the native "server address" dialog. No-op outside the app. */
export function changeServer(): void {
  try {
    bridge()?.changeServer?.();
  } catch {
    // The shell is busy or gone; the user can still use the menu again.
  }
}

/** Reloads the embedded page. No-op outside the app. */
export function reloadApp(): void {
  try {
    bridge()?.reload?.();
  } catch {
    // Ignore: the shell always has a working back button.
  }
}

/** Short, human-friendly form of the server address ("192.168.1.10:3000"). */
export function serverLabel(): string {
  const raw = appServer();
  if (!raw) return translate('сервер');
  try {
    const url = new URL(raw);
    return url.host || raw;
  } catch {
    return raw.replace(/^https?:\/\//, '').replace(/\/+$/, '');
  }
}
