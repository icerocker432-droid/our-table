import { translate } from '../i18n-core';
/** Tiny JSON layer over localStorage used by the offline adapters. */

export function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeLocal<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    throw new Error(translate('Не удалось сохранить данные на устройстве: хранилище переполнено'));
  }
}

/** Deep copy that does not rely on structuredClone (older Android WebViews). */
export function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
