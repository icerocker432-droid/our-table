import { getLang, translate } from './i18n-core';

/**
 * Name of a compendium record in the current language. The scraped data keeps
 * the English name in `titleEn`, so English mode shows that instead of the
 * Russian translation.
 */
export function recordTitle(record: { title?: string; titleEn?: string }): string {
  if (getLang() === 'en' && record.titleEn) return record.titleEn;
  return record.title ?? '';
}

/** Secondary name shown under the main one — the English one in Russian mode. */
export function recordAltTitle(record: { title?: string; titleEn?: string }): string {
  if (getLang() === 'en') return '';
  return record.titleEn ?? '';
}

const FEET = /(\d+)\s*фут(?:ов|ах|ях|а|ы|е|)?/g;
const MINUTES = /(\d+)\s*мин(?:уты|ута|ут)?/g;
const HOURS = /(\d+)\s*час(?:ов|а)?/g;
const DAYS = /(\d+)\s*д(?:ень|ня|ней)/g;

/**
 * Light normalisation for the most common stat values ("60 футов", "1
 * действие"). Long prose stays as it is — translating descriptions is a
 * separate job.
 */
export function translateParamValue(value: string): string {
  if (!value || getLang() !== 'en') return value;
  let text = value;

  // Spell components: "В, С, М" → "V, S, M".
  if (/^[вс мВСМvsmVSMcC,\s]+$/.test(text) && /[ВСМ]/i.test(text)) {
    return text
      .replace(/[Вв]/g, 'V')
      .replace(/[Сс]/g, 'S')
      .replace(/[Мм]/g, 'M');
  }

  text = text
    .replace(FEET, (_match, n: string) => `${n} ft`)
    .replace(MINUTES, (_match, n: string) => `${n} min`)
    .replace(HOURS, (_match, n: string) => `${n} h`)
    .replace(DAYS, (_match, n: string) => `${n} d`);

  // Word-by-word replacement only makes sense for short stat values; a long
  // sentence would turn into half-English, so prose is left untouched.
  if (text.length <= 40) {
    const phrases: Array<[RegExp, string]> = [
      [/бонусное действие/gi, 'bonus action'],
      [/реакция/gi, 'reaction'],
      [/действие/gi, 'action'],
      [/Мгновенная/gi, 'Instantaneous'],
      [/Концентрация/gi, 'Concentration'],
      [/на себя/gi, 'Self'],
      [/касание/gi, 'Touch'],
      [/вплоть до/gi, 'up to'],
      [/требуется настройка/gi, 'requires attunement'],
    ];
    for (const [pattern, replacement] of phrases) text = text.replace(pattern, replacement);
    // Short values ("Воплощение", "Огонь", "Средний") are dictionary entries.
    return translate(text);
  }
  return text;
}

export const CATEGORY_LABELS: Record<string, string> = {
  spells: 'Заклинания',
  monsters: 'Бестиарий',
  items: 'Магические предметы',
  equipment: 'Снаряжение',
  feats: 'Черты',
  backgrounds: 'Предыстории',
  species: 'Виды',
  classes: 'Классы',
  glossary: 'Глоссарий',
};

export const CATEGORY_ICONS: Record<string, string> = {
  spells: '✨',
  monsters: '🐉',
  items: '🔮',
  equipment: '🛡️',
  feats: '🎯',
  backgrounds: '📜',
  species: '🧬',
  classes: '⚔️',
  glossary: '📖',
};

export const FACET_LABELS: Record<string, string> = {
  level: 'Уровень',
  school: 'Школа',
  class: 'Класс',
  tags: 'Теги',
  size: 'Размер',
  type: 'Тип',
  cr: 'Опасность',
  rarity: 'Редкость',
};

export const SCHOOL_LABELS: Record<string, string> = {
  evocation: 'Воплощение',
  abjuration: 'Ограждение',
  divination: 'Прорицание',
  enchantment: 'Очарование',
  conjuration: 'Призыв',
  illusion: 'Иллюзия',
  necromancy: 'Некромантия',
  transmutation: 'Преобразование',
};

/** Turns raw facet values into readable labels (levels, schools, CR). */
export function facetValueLabel(key: string, value: string): string {
  if (key === 'level') {
    const level = Number(value);
    if (Number.isFinite(level)) {
      return level === 0 ? translate('Заговор') : translate('{n} ур.', { n: level });
    }
  }
  if (key === 'cr') {
    const cr = Number(value);
    if (value !== '' && Number.isFinite(cr)) return translate('ОП {cr}', { cr });
  }
  if (key === 'school') return translate(SCHOOL_LABELS[value.toLowerCase()] ?? value);
  return translate(value);
}

/** Source badge text: «Также находится в …» → «Also in …». */
export function translateSourceName(name: string): string {
  if (getLang() !== 'en') return name;
  return name.replace(/^Также находится в /i, 'Also in ');
}