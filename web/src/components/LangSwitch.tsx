import { setLang, useLang, useT } from '../i18n';

/**
 * Compact RU/EN switch. The active language is highlighted, the inactive one
 * is still a button, so a tap is all it takes to change the interface language.
 */
export function LangSwitch({ className }: { className?: string }) {
  const lang = useLang();
  const t = useT();

  return (
    <div
      className={`lang-switch${className ? ` ${className}` : ''}`}
      role="group"
      aria-label={t('Язык интерфейса')}
    >
      <button
        type="button"
        aria-pressed={lang === 'ru'}
        className={lang === 'ru' ? 'is-active' : ''}
        title={t('Переключить на русский')}
        onClick={() => setLang('ru')}
      >
        RU
      </button>
      <button
        type="button"
        aria-pressed={lang === 'en'}
        className={lang === 'en' ? 'is-active' : ''}
        title={t('Переключить на английский')}
        onClick={() => setLang('en')}
      >
        EN
      </button>
    </div>
  );
}
