/**
 * React bindings for the two-language interface (Russian default, English).
 *
 * All state and the `translate()` helper live in `i18n.core.ts`; this module
 * only adds hooks that re-render a component when the language changes.
 */
import { useCallback, useSyncExternalStore } from 'react';
import { getLang, subscribe, translate } from './i18n-core';
import type { Lang, TFunction } from './i18n-core';

export * from './i18n-core';

/** Re-renders the component when the language changes. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribe, getLang, getLang);
}

/** `t('Столы')` → «Столы» or «Tables»; also re-renders on language change. */
export function useT(): TFunction {
  const lang = useLang();
  return useCallback<TFunction>(
    (template, params) => {
      void lang;
      return translate(template, params);
    },
    [lang],
  );
}
