/**
 * Language state and translation helpers without React.
 *
 * Kept separate from `i18n.tsx` so plain modules (API errors, local mode,
 * compendium labels) and Node tests can import it without pulling in JSX.
 *
 * The Russian string itself is the dictionary key: `translate('Столы')` looks
 * up `i18n.en.ts` and falls back to the Russian text when there is no entry.
 */
import { EN } from './i18n-en';

export type Lang = 'ru' | 'en';

export type Params = Record<string, string | number>;

export type TFunction = (template: string, params?: Params) => string;

const LANG_KEY = 'dnd.lang';

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of [...listeners]) listener();
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function readStored(): Lang {
  try {
    const stored = window.localStorage.getItem(LANG_KEY);
    if (stored === 'en' || stored === 'ru') return stored;
  } catch {
    // Storage can be unavailable; the default is Russian.
  }
  return 'ru';
}

function forcedFromUrl(): Lang | null {
  try {
    const raw = new URLSearchParams(window.location.search).get('lang');
    if (raw === 'en' || raw === 'ru') return raw;
  } catch {
    // No URL API — keep the stored language.
  }
  return null;
}

/** Removes `?lang=…` once it has been applied so reloads keep the choice. */
function stripUrlLang(): void {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('lang')) return;
    url.searchParams.delete('lang');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // Nothing to clean up.
  }
}

function applyDocumentLang(lang: Lang): void {
  try {
    document.documentElement.lang = lang;
  } catch {
    // No document (unlikely in this client).
  }
}

const forced = forcedFromUrl();
let current: Lang = forced ?? readStored();
if (forced) {
  try {
    window.localStorage.setItem(LANG_KEY, forced);
  } catch {
    // Ignore storage failures.
  }
}
stripUrlLang();
applyDocumentLang(current);

export function getLang(): Lang {
  return current;
}

export function setLang(lang: Lang): void {
  if (lang === current) return;
  current = lang;
  try {
    window.localStorage.setItem(LANG_KEY, lang);
  } catch {
    // The in-memory choice still works for this page.
  }
  applyDocumentLang(lang);
  notify();
}

function format(text: string, params?: Params): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, key) => (key in params ? String(params[key]) : match));
}

/**
 * English needs "1 member / 2 members". A dictionary value may hold two forms
 * separated by `|`: the first is used for exactly one, the second otherwise.
 * Russian values have no `|` and are returned unchanged.
 */
function pickForm(text: string, params?: Params): string {
  if (!text.includes('|')) return text;
  const forms = text.split('|');
  const count = params?.n;
  return count === 1 ? forms[0] : forms[forms.length - 1];
}

export function translate(template: string, params?: Params): string {
  const base = current === 'en' ? EN[template] ?? template : template;
  return format(pickForm(base, params), params);
}

/** True when the given Russian string has an English translation. */
export function hasTranslation(template: string): boolean {
  return Object.prototype.hasOwnProperty.call(EN, template);
}
