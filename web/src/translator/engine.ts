/**
 * Our Table "Толмач": original phonemic language flavours and original cipher scripts.
 * Nothing here is copied from Tentaculus or the linked tracker translator.
 */
import { pick, rngFromSeed, type Rng } from '../generators/engine';

export type InputLang = 'ru' | 'en';
export type TargetKind = 'sound' | 'script' | 'english' | 'thief';

export interface TranslatorTarget {
  key: string;
  label: string;
  kind: TargetKind;
  group: 'Обычные языки' | 'Оригинальные письмена' | 'Особые';
  note: string;
}

const RU: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', и: 'i', й: 'y',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
  х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  і: 'i', ї: 'yi', є: 'ye', ґ: 'g',
};

/** Approximate sound-preserving romanisation used only as input to fictional dialects. */
export function latinise(text: string, input: InputLang): string {
  if (input === 'en') return text.toLowerCase();
  return [...text.toLowerCase()].map((char) => RU[char] ?? char).join('');
}

interface Voice {
  onsets: string[];
  vowels: string[];
  codas: string[];
  glottal?: boolean;
}

/**
 * Fifteen original tabletop vernaculars. A voice does not merely substitute
 * Latin letters: it rebuilds every source word from its own syllable inventory,
 * so the result sounds and reads as a different language. These inventories are
 * original Our Table writing and are not derived from the linked translator.
 */
const VOICES: Record<string, Voice> = {
  infernal: {
    onsets: ['kh', 'gh', 'zhr', 'thr', 'kr', 'v', 'z', 'dr', 'q', 'gg', 'ch'],
    vowels: ['a', 'e', 'o', 'u', 'aa', 'ae'], codas: ['kh', 'r', 'z', 'th', 'k', 'dr', ''], glottal: true,
  },
  abyssal: {
    onsets: ['prr', 'grr', 'kr', 'zr', 'vr', 'drr', 'thr', 'brr', 'rr', 'hr'],
    vowels: ['u', 'ue', 'uu', 'o', 'ae', 'uo'], codas: ['rr', 'h', 'gr', 'r', 'v', 'zh', ''],
  },
  dwarvish: {
    onsets: ['b', 'd', 'g', 'k', 'm', 'n', 'r', 't', 'z', 'br', 'gr', 'dr', 'tr', 'hr'],
    vowels: ['a', 'u', 'o', 'â', 'û', 'au'], codas: ['k', 'r', 'rr', 'm', 'n', 'd', 'rk', 'rm', ''],
  },
  giant: {
    onsets: ['b', 'g', 'r', 'l', 'm', 'n', 'v', 'dr', 'gr', 'thr', 'orr'],
    vowels: ['o', 'a', 'u', 'aa', 'ou', 'au'], codas: ['r', 'm', 'n', 'rr', 'l', 'rd', 'm', ''],
  },
  gnomish: {
    onsets: ['p', 'b', 't', 'd', 'k', 'g', 'v', 'z', 'm', 'n', 'l', 's', 'fi', 'zi', 'ri'],
    vowels: ['i', 'ie', 'ii', 'ia', 'io', 'iu'], codas: ['k', 'v', 'n', 'l', 'y', 's', 't', ''],
  },
  goblin: {
    onsets: ['k', 'p', 't', 'z', 'g', 'rk', 'sk', 'kr', 'zv', 'tk'],
    vowels: ['a', 'e', 'i', 'oo'], codas: ['k', 'kr', 'kb', 'zv', 'rv', 'g', 'tk', ''],
  },
  orc: {
    onsets: ['g', 'k', 'd', 'z', 'b', 't', 'gr', 'dr', 'zg', 'gg', 'mug'],
    vowels: ['u', 'o', 'ug', 'uo', 'uu'], codas: ['g', 'k', 'gr', 'gb', 'gv', 'z', ''],
  },
  primordial: {
    onsets: ['pr', 'br', 'kr', 'tr', 'gr', 'dr', 'zr', 'vr', 'mr', 'thr'],
    vowels: ['u', 'um', 'ur', 'oo', 'ua', 'uo'], codas: ['m', 'rr', 'r', 'n', 'v', 'sh', ''],
  },
  elvish: {
    onsets: ['ph', 'gh', 'th', 'l', 'r', 'sh', 'n', 's', 'v', 'lh', 'fael'],
    vowels: ['e', 'ae', 'i', 'ie', 'a', 'o', 'ei'], codas: ['r', 'l', 'lh', 'th', 's', 'n', ''],
  },
  sylvan: {
    onsets: ['th', 'sh', 'kh', 'lh', 'r', 'l', 'n', 's', 'h', 'gh', 'sil'],
    vowels: ['i', 'ie', 'ia', 'ii', 'eo'], codas: ['r', 'th', 'l', 's', 'n', 'h', ''],
  },
  undercommon: {
    onsets: ['ph', 'gh', 'dh', 'th', 'z', 'v', 'r', 'l', 'n', 'bh'],
    vowels: ['a', 'ae', 'ao', 'o', 'au'], codas: ['h', 'r', 'th', 'bh', 'l', 'gh', ''],
  },
  draconic: {
    onsets: ['zarr', 'gar', 'kar', 'tar', 'zar', 'sar', 'dra', 'rra', 'gra', 'thra', 'skarr'],
    vowels: ['a', 'ai', 'ae', 'au'], codas: ['rr', 'sr', 'dr', 'sg', 'sv', 'tr', 'sh', ''],
  },
  celestial: {
    onsets: ['p', 'g', 'k', 't', 'z', 'l', 'r', 's', 'v', 'th', 'n', 'ael'],
    vowels: ['ae', 'a', 'e', 'o', 'ai', 'ei', 'io'], codas: ['l', 'r', 'el', 'ael', 'ol', 'ph', ''],
  },
  deep: {
    onsets: ['pl', 'gr', 'kl', 'tl', 'zu', 'thl', 'gl', 'dr', 'vl', 'bl', 'ur'],
    vowels: ['u', 'uu', 'ue', 'uo', 'o', 'ua'], codas: ['rr', 'hr', 'gl', 'hb', 'vl', 'thl', ''],
  },
  druidic: {
    onsets: ['pal', 'gal', 'kal', 'tal', 'zal', 'lal', 'ral', 'sal', 'val', 'thal'],
    vowels: ['a', 'ae', 'oa', 'au', 'ei'], codas: ['l', 'lr', 'lk', 'lb', 'lv', 'ln', ''],
  },
  north: {
    onsets: ['al', 'ar', 'ber', 'dar', 'ein', 'ey', 'hal', 'ing', 'mor', 'sig', 'sven', 'tor', 'val', 'ys', 'grim', 'hild', 'rag', 'sten'],
    vowels: ['a', 'i', 'e', 'o', 'u', 'ei', 'au', 'y'], codas: ['n', 'r', 'l', 'd', 'm', 'th', 'k', ''],
  },
  south: {
    onsets: ['az', 'jah', 'kas', 'mir', 'nar', 'rei', 'sal', 'zar', 'dja', 'sha', 'il', 'fa', 'tam', 'sur', 'hal', 'nis'],
    vowels: ['a', 'i', 'e', 'u', 'ia', 'ai', 'ua'], codas: ['r', 'n', 'd', 'm', 'l', 's', ''],
  },
  halfling: {
    onsets: ['bri', 'dob', 'fen', 'flo', 'hob', 'lin', 'mal', 'mer', 'pip', 'ros', 'sam', 'til', 'wen', 'yol', 'bel', 'tob'],
    vowels: ['a', 'e', 'i', 'o', 'u', 'ia', 'io', 'ie'], codas: ['n', 'm', 'l', 'r', 't', 'y', ''],
  },
  tabaxi: {
    onsets: ['mr', 'mur', 'pur', 'ta', 'tik', 'sar', 'sh', 'nya', 'lin', 'kha', 'rra', 'zar', 'mia', 'sir', 'ru', 'tib'],
    vowels: ['a', 'i', 'e', 'o', 'y', 'ia', 'au', 'ua'], codas: ['rr', 'r', 'n', 's', 'l', ''],
  },
};

const VOICE_NAME_ENDINGS: Record<string, { male: string[]; female: string[] }> = {
  infernal: { male: ['zar', 'rak', 'thar', 'on', 'ax'], female: ['ra', 'zha', 'thra', 'na', 'ea'] },
  abyssal: { male: ['gor', 'thr', 'ok', 'zh'], female: ['ra', 'tha', 'ua', 'ys'] },
  dwarvish: { male: ['dur', 'grim', 'rak', 'din', 'rin'], female: ['a', 'dis', 'hild', 'ra', 'wyn'] },
  giant: { male: ['or', 'ur', 'arr', 'on'], female: ['a', 'ia', 'una', 'ara'] },
  gnomish: { male: ['ik', 'in', 'y', 'o', 'et'], female: ['i', 'ia', 'y', 'elle', 'ina'] },
  goblin: { male: ['k', 'g', 'z', 'sk', 'it'], female: ['a', 'i', 'ka', 'zi', 'sha'] },
  orc: { male: ['ug', 'og', 'ak', 'r', 'zug'], female: ['a', 'ga', 'ura', 'ka', 'sha'] },
  primordial: { male: ['um', 'ur', 'orr', 'en', 'os'], female: ['a', 'ua', 'ia', 'une', 'essa'] },
  elvish: { male: ['ion', 'ir', 'ael', 'or', 'il'], female: ['iel', 'wen', 'eth', 'ia', 'riel'] },
  sylvan: { male: ['il', 'ir', 'an', 'eth', 'or'], female: ['ia', 'iel', 'is', 'ae', 'ys'] },
  undercommon: { male: ['th', 'z', 'n', 'or', 'ul'], female: ['a', 'ith', 'une', 'yh', 'ara'] },
  draconic: { male: ['ar', 'or', 'ax', 'us', 'oth'], female: ['a', 'is', 'ys', 'ra', 'essa'] },
  celestial: { male: ['el', 'on', 'iel', 'ar', 'ael'], female: ['a', 'iel', 'is', 'ae', 'ina'] },
  deep: { male: ['ul', 'ur', 'og', 'th', 'un'], female: ['a', 'ua', 'i', 'ys', 'eth'] },
  druidic: { male: ['al', 'or', 'an', 'el', 'ur'], female: ['a', 'ia', 'ae', 'el', 'wen'] },
  north: { male: ['ar', 'en', 'ik', 'ulf', 'gar'], female: ['a', 'id', 'yn', 'hild', 'run'] },
  south: { male: ['an', 'ir', 'ad', 'im', 'zar'], female: ['a', 'ra', 'iya', 'ina', 'at'] },
  halfling: { male: ['o', 'in', 'y', 'er', 'bo'], female: ['a', 'i', 'ie', 'etta', 'ynn'] },
  tabaxi: { male: ['r', 'rr', 'k', 'z', 'n'], female: ['a', 'i', 'ra', 'sha', 'ny'] },
};

/** Poetic meanings of names in each language, shown in the application language. */
const VOICE_NAME_MEANINGS: Record<string, [string, string][]> = {
  infernal: [['Пламя договора', 'Flame of the Pact'], ['Тень греха', 'Shadow of Sin'], ['Голос бездны', 'Voice of the Abyss'], ['Уголь клятвы', 'Ember of the Oath'], ['Корона пепла', 'Crown of Ash'], ['Шёпот рогов', 'Whisper of Horns']],
  abyssal: [['Бездна зовёт', 'The Abyss Calls'], ['Холод бездны', 'Abyssal Cold'], ['Песнь утопленных', 'Song of the Drowned'], ['Голод глубины', 'Hunger of the Deep'], ['Разлом миров', 'Rift Between Worlds'], ['Тьма под волнами', 'Darkness Beneath the Waves']],
  dwarvish: [['Камень клятвы', 'Stone of the Oath'], ['Молот предков', 'Hammer of Ancestors'], ['Золото глубин', 'Gold of the Depths'], ['Нерушимая дружба', 'Unbroken Friendship'], ['Уголь горна', 'Forge Ember'], ['Корень горы', 'Root of the Mountain']],
  giant: [['Гроза холмов', 'Storm of the Hills'], ['Голос грома', 'Voice of Thunder'], ['Сила великанов', 'Strength of Giants'], ['Каменный шаг', 'Stone Step'], ['Ветер вершин', 'Wind of the Peaks'], ['Сердце лавины', 'Heart of the Avalanche']],
  gnomish: [['Искра мысли', 'Spark of Thought'], ['Маленькое чудо', 'Little Wonder'], ['Шестерёнка судьбы', 'Gear of Fate'], ['Смех искр', 'Laughter of Sparks'], ['Тайна механизма', 'Secret of the Mechanism'], ['Быстрый ум', 'Quick Wit']],
  goblin: [['Острый зуб', 'Sharp Tooth'], ['Хохот в ночи', 'Laughter in the Night'], ['Хитрый план', 'Cunning Plan'], ['Блеск находки', 'Glitter of a Find'], ['Тень под мостом', 'Shadow Under the Bridge'], ['Звон монеты', 'Ring of a Coin']],
  orc: [['Сила стаи', 'Strength of the Pack'], ['Клык войны', 'Fang of War'], ['Гром барабанов', 'Thunder of Drums'], ['Кровь героев', 'Blood of Heroes'], ['Крепкое плечо', 'Steadfast Shoulder'], ['Пламя битвы', 'Flame of Battle']],
  primordial: [['Дыхание моря', 'Breath of the Sea'], ['Гнев вулкана', 'Wrath of the Volcano'], ['Песнь ветра', 'Song of the Wind'], ['Камень земли', 'Stone of the Earth'], ['Искра небес', 'Spark of the Heavens'], ['Волна перемен', 'Wave of Change']],
  elvish: [['Звезда рассвета', 'Star of Dawn'], ['Шёпот листьев', 'Whisper of Leaves'], ['Свет луны', 'Moonlight'], ['Песня ручья', 'Song of the Brook'], ['Тихий ветер', 'Gentle Wind'], ['Серебряный сон', 'Silver Dream']],
  sylvan: [['Танец листвы', 'Dance of the Leaves'], ['Тропа оленя', 'Path of the Stag'], ['Роса на мху', 'Dew on Moss'], ['Песня чащи', 'Song of the Thicket'], ['Лесной огонёк', 'Forest Spark'], ['Дитя ручья', 'Child of the Stream']],
  undercommon: [['Тень подземелья', 'Shadow of the Dungeon'], ['Шёпот сталактитов', 'Whisper of Stalactites'], ['Свет грибов', 'Glow of Mushrooms'], ['Тайный ход', 'Secret Passage'], ['Эхо пещер', 'Echo of Caves'], ['Холод камня', 'Cold of Stone']],
  draconic: [['Пламя дракона', 'Dragon’s Flame'], ['Гроза в небесах', 'Storm in the Skies'], ['Коготь судьбы', 'Claw of Fate'], ['Клятва огня', 'Oath of Fire'], ['Золотая чешуя', 'Golden Scale'], ['Гром крыльев', 'Thunder of Wings']],
  celestial: [['Свет зари', 'Light of Dawn'], ['Крыло надежды', 'Wing of Hope'], ['Звезда хранителя', 'Star of the Guardian'], ['Песнь небес', 'Song of the Heavens'], ['Луч милосердия', 'Ray of Mercy'], ['Светлый обет', 'Bright Vow']],
  deep: [['Зов глубин', 'Call of the Depths'], ['Холод безмолвия', 'Cold of Silence'], ['Тень на дне', 'Shadow on the Seafloor'], ['Древняя тайна', 'Ancient Secret'], ['Волна забвения', 'Wave of Oblivion'], ['Шёпот течений', 'Whisper of Currents']],
  druidic: [['Круг жизни', 'Circle of Life'], ['Шёпот корней', 'Whisper of Roots'], ['Сила дуба', 'Strength of the Oak'], ['Роса рассвета', 'Dawn Dew'], ['Тропа зверя', 'Path of the Beast'], ['Дыхание леса', 'Breath of the Forest']],
  north: [['Северный ветер', 'Northern Wind'], ['Снежная клятва', 'Snowbound Oath'], ['Свет полярной звезды', 'Light of the North Star'], ['Крепкий лёд', 'Solid Ice'], ['Волчий след', 'Wolf Track'], ['Зимний рассвет', 'Winter Dawn']],
  south: [['Южное солнце', 'Southern Sun'], ['Золотой песок', 'Golden Sand'], ['Песня оазиса', 'Song of the Oasis'], ['Пряность базара', 'Bazaar Spice'], ['Тёплый ветер', 'Warm Wind'], ['Звёздная ночь', 'Starry Night']],
  halfling: [['Тёплый очаг', 'Warm Hearth'], ['Добрый урожай', 'Good Harvest'], ['Круглая дверь', 'Round Door'], ['Сладкий пирог', 'Sweet Pie'], ['Уютный вечер', 'Cosy Evening'], ['Смех в саду', 'Laughter in the Garden']],
  tabaxi: [['Шёлковый шаг', 'Silken Step'], ['Ночная охота', 'Night Hunt'], ['Звонкая песня', 'Clear Song'], ['Гибкая тень', 'Graceful Shadow'], ['Яркая лента', 'Bright Ribbon'], ['Тихие когти', 'Quiet Claws']],
};

/** The same name always returns the same meaning; language only selects RU or EN. */
export function nameMeaning(name: string, voice: string, lang: 'ru' | 'en'): string {
  const meanings = VOICE_NAME_MEANINGS[voice];
  if (!meanings) return '';
  let hash = 2166136261;
  for (const char of `${voice}|${name}`) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return meanings[(hash >>> 0) % meanings.length][lang === 'en' ? 1 : 0];
}

function voiceHash(word: string, voice: string): number {
  let hash = 2166136261;
  for (const char of `${voice}|${word}`) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function voiceWord(word: string, voice: string, rng: Rng): string {
  const source = [...word].filter((char) => /\p{L}/u.test(char)).length;
  const syllables = Math.max(1, Math.min(4, Math.round(source / 3)));
  let result = '';
  let previous = '';
  for (let index = 0; index < syllables; index += 1) {
    let syllable = '';
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const data = VOICES[voice];
      let coda = pick(data.codas, rng);
      // Closed final syllables are more common than open middle ones.
      if (index === syllables - 1 && coda === '' && rng() < 0.65) coda = pick(data.codas.slice(0, -1), rng);
      syllable = pick(data.onsets, rng) + pick(data.vowels, rng) + coda;
      if (syllable !== previous) break;
    }
    previous = syllable;
    result += syllable;
    if (VOICES[voice].glottal && index < syllables - 1 && rng() < 0.28) result += "'";
  }
  return result;
}

/**
 * Translate each source word into a word of the chosen original vernacular.
 * The result is deterministic for a word and language; punctuation and whitespace
 * keep their positions. It is a sound/script flavour, not a claim of real D&D
 * language grammar or a semantic translation.
 */
export function translateSound(text: string, target: string, inputLang: InputLang): string {
  if (!VOICES[target]) return text;
  return text.replace(/\p{L}+(?:['’]\p{L}+)*/gu, (word) => {
    const normalised = inputLang === 'ru' ? word.toLocaleLowerCase('ru-RU') : word.toLowerCase();
    return voiceWord(normalised, target, rngFromSeed(voiceHash(normalised, target)));
  });
}

/**
 * A personal name built from the same syllable inventory as a Tolmatch voice.
 * Two or three syllables plus a gendered ending keep names short and name-like.
 */
export function generateVoiceName(voice: string, gender: 'male' | 'female', rng: Rng): string {
  const data = VOICES[voice];
  const endings = VOICE_NAME_ENDINGS[voice];
  if (!data || !endings) return '';
  let candidate = '';
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const syllables = attempt === 0 && rng() < 0.12 ? 3 : 2;
    let base = '';
    for (let index = 0; index < syllables; index += 1) {
      base += pick(data.onsets, rng) + pick(data.vowels, rng);
      if (index < syllables - 1 && rng() < 0.16) base += pick(data.codas.slice(0, -1), rng);
    }
    candidate = `${base}${pick(endings[gender], rng)}`.replace(/'+/g, "'");
    // Keep names short enough to read aloud at the table. Long syllable
    // combinations are retried instead of producing unpronounceable strings.
    if (candidate.length <= 14) break;
  }
  return candidate.charAt(0).toUpperCase() + candidate.slice(1);
}

export function generateVoiceNames(voice: string, gender: 'male' | 'female', count: number, rng: Rng): string[] {
  const names: string[] = [];
  for (let attempt = 0; attempt < count * 30 && names.length < count; attempt += 1) {
    const name = generateVoiceName(voice, gender, rng);
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

interface ScriptDef { map: Record<string, string>; note: string; }
const A = 'abcdefghijklmnopqrstuvwxyz';
const ZIP = (glyphs: string[]): Record<string, string> => Object.fromEntries([...A].map((char, i) => [char, glyphs[i]]));
const SCRIPTS: Record<string, ScriptDef> = {
  'dwarvish-runes': { map: ZIP('ᚨᛒᚲᛞᛖᚠᚷᚺᛁᛃᚲᛚᛗᚾᛟᛈᛩᚱᛊᛏᚢᚡᚹᛪᛃᛎᚦ'.split('')), note: 'Северные руны — оригинальный шифр Our Table.' },
  'elvish-script': { map: ZIP('αβγδεζηθικλμνξοπρστυφχψωϟϡϙ'.split('')), note: 'Плавная вязь — оригинальный буквенный шифр, не письменность эльфов из PHB.' },
  'draconic-script': { map: ZIP(Array.from({ length: 26 }, (_, index) => String.fromCodePoint(0x12010 + index * 2))), note: 'Клинописные печати — оригинальный шифр Our Table на основе клинописи.' },
  'infernal-script': { map: ZIP([...'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩϘϚ'].map((c) => c)), note: 'Печати договора — оригинальный греческий шифр Our Table.' },
  'celestial-script': { map: ZIP(Array.from({ length: 26 }, (_, index) => String.fromCodePoint(0x10840 + index))), note: 'Небесные литеры — оригинальный шифр на основе имперско-арамейского письма.' },
};

const SCRIPT_DIALECT: Record<string, string> = {
  'dwarvish-runes': 'dwarvish',
  'elvish-script': 'elvish',
  'draconic-script': 'draconic',
  'infernal-script': 'infernal',
  'celestial-script': 'celestial',
};

const DIALECT_SCRIPT: Record<string, string> = {
  infernal: 'infernal-script', abyssal: 'infernal-script',
  dwarvish: 'dwarvish-runes', giant: 'dwarvish-runes', gnomish: 'dwarvish-runes',
  goblin: 'dwarvish-runes', orc: 'dwarvish-runes', primordial: 'dwarvish-runes',
  elvish: 'elvish-script', sylvan: 'elvish-script', undercommon: 'elvish-script',
  draconic: 'draconic-script', celestial: 'celestial-script',
  deep: 'infernal-script', druidic: 'elvish-script',
};

/** The reading of the runes in the selected dialect, written in Latin letters. */
export function scriptReading(target: string, inputLang: InputLang, text: string): string {
  const dialect = SCRIPT_DIALECT[target];
  return dialect ? translateSound(text, dialect, inputLang) : text;
}

function encodeReading(script: string, reading: string): string {
  const def = SCRIPTS[script];
  if (!def) return reading;
  const base = reading
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return [...base].map((char) => def.map[char] ?? char).join('');
}

export function scriptGlyphs(target: string, inputLang: InputLang, text: string): string {
  if (!SCRIPTS[target]) return text;
  // Runes spell the dialect's pronunciation. Diacritics in the reading are kept
  // only in the transcription below; each rune maps to its base Latin letter.
  return encodeReading(target, scriptReading(target, inputLang, text));
}

/** A fictional vernacular is written in the script shared by its language family. */
export function dialectGlyphs(target: string, inputLang: InputLang, text: string): string {
  const script = DIALECT_SCRIPT[target];
  if (!script) return translateSound(text, target, inputLang);
  return encodeReading(script, translateSound(text, target, inputLang));
}

/**
 * Reading shown under fictional script. Ordinary voices return the words of
 * their own constructed language; explicit script targets use that script's voice.
 */
export function transcribe(text: string, inputLang: InputLang, target?: string): string {
  if (!text.trim()) return '';
  if (target && SCRIPT_DIALECT[target]) return scriptReading(target, inputLang, text);
  if (target && VOICES[target]) return translateSound(text, target, inputLang);
  if (inputLang === 'en') return text;
  return latinise(text, 'ru').replace(/(^|[.!?]\s+|\n)([a-z])/g, (_match, lead: string, char: string) => lead + char.toUpperCase());
}

// A practical, original RU→EN phrasebook for the table. Unknown words are left intact.
const PHRASES: [string, string][] = [
  ['как тебя зовут', 'What is your name?'], ['меня зовут', 'My name is'], ['добро пожаловать', 'Welcome'],
  ['что происходит', 'What is happening?'], ['дай мне', 'Give me'], ['сколько это стоит', 'How much does it cost?'],
  ['где находится', 'Where is'], ['я не понимаю', 'I do not understand'], ['повтори пожалуйста', 'Please repeat'],
  ['будь осторожен', 'Be careful'], ['берегись', 'Watch out!'], ['я атакую', 'I attack'], ['я использую', 'I use'],
  ['брось инициативу', 'Roll initiative'], ['бросай кубик', 'Roll the dice'], ['нанеси урон', 'Deal damage'],
  ['брось спасбросок', 'Roll a saving throw'], ['проверка характеристики', 'Ability check'], ['доброе утро', 'Good morning'],
  ['добрый вечер', 'Good evening'], ['доброй ночи', 'Good night'], ['спасибо', 'Thank you'], ['пожалуйста', 'Please'],
  ['извини', 'Sorry'], ['до свидания', 'Goodbye'], ['увидимся позже', 'See you later'], ['я голоден', 'I am hungry'],
  ['мне нужна помощь', 'I need help'], ['у меня есть план', 'I have a plan'], ['я иду первым', 'I go first'],
];
const EN: Record<string, string> = {
  'привет': 'hello', 'здравствуй': 'hello', 'здравствуйте': 'hello', 'герой': 'hero', 'герои': 'heroes', 'героя': 'hero',
  'друг': 'friend', 'друзья': 'friends', 'друга': 'friend', 'мастер': 'game master', 'мастера': 'game master', 'игрок': 'player',
  'игрока': 'player', 'игроки': 'players', 'стол': 'table', 'за': 'at', 'столом': 'table', 'карта': 'map', 'карты': 'map',
  'мир': 'world', 'земля': 'land', 'король': 'king', 'королева': 'queen', 'лорд': 'lord', 'леди': 'lady',
  'рыцарь': 'knight', 'рыцаря': 'knight', 'воин': 'warrior', 'маг': 'mage', 'волшебник': 'wizard', 'волшебника': 'wizard',
  'жрец': 'cleric', 'плут': 'rogue', 'бард': 'bard', 'следопыт': 'ranger', 'паладин': 'paladin', 'варвар': 'barbarian', 'монах': 'monk', 'друид': 'druid', 'чародей': 'sorcerer', 'колдун': 'warlock',
  'персонаж': 'character', 'персонажа': 'character', 'команда': 'party', 'отряд': 'party', 'приключение': 'adventure', 'приключения': 'adventure', 'кампания': 'campaign', 'игра': 'game', 'игры': 'game', 'история': 'story', 'правила': 'rules',
  'монстр': 'monster', 'монстра': 'monster', 'монстры': 'monsters', 'чудовище': 'monster', 'дракон': 'dragon', 'дракона': 'dragon', 'гоблин': 'goblin', 'гоблина': 'goblin', 'орк': 'orc', 'орка': 'orc', 'скелет': 'skeleton', 'зомби': 'zombie', 'тролль': 'troll', 'дикий': 'wild', 'великан': 'giant', 'волк': 'wolf', 'волки': 'wolves', 'паук': 'spider', 'призрак': 'ghost', 'вампир': 'vampire',
  'оружие': 'weapon', 'меч': 'sword', 'меча': 'sword', 'мечом': 'sword', 'клинок': 'blade', 'топор': 'axe', 'топором': 'axe', 'лук': 'bow', 'стрела': 'arrow', 'кинжал': 'dagger', 'посох': 'staff', 'щит': 'shield', 'броня': 'armor', 'доспехи': 'armor', 'доспех': 'armor', 'шлем': 'helmet', 'плащ': 'cloak', 'зелье': 'potion', 'зелья': 'potion', 'свиток': 'scroll', 'свитка': 'scroll', 'книга': 'book', 'книги': 'book', 'ключ': 'key', 'ключа': 'key', 'сундук': 'chest', 'сундука': 'chest', 'сокровище': 'treasure', 'золото': 'gold', 'монеты': 'coins', 'монета': 'coin',
  'дом': 'house', 'доме': 'house', 'башня': 'tower', 'башни': 'tower', 'замок': 'castle', 'замка': 'castle', 'деревня': 'village', 'деревни': 'village', 'город': 'city', 'города': 'city', 'лес': 'forest', 'лесу': 'forest', 'гора': 'mountain', 'горы': 'mountain', 'река': 'river', 'реки': 'river', 'море': 'sea', 'дорога': 'road', 'дороги': 'road', 'мост': 'bridge', 'моста': 'bridge', 'пещера': 'cave', 'пещеры': 'cave', 'подземелье': 'dungeon', 'храм': 'temple', 'таверна': 'tavern', 'таверне': 'tavern', 'комната': 'room', 'комнаты': 'room', 'дверь': 'door', 'двери': 'door', 'огонь': 'fire', 'свет': 'light', 'тьма': 'darkness', 'ночь': 'night', 'день': 'day',
  'я': 'I', 'ты': 'you', 'вы': 'you', 'мы': 'we', 'они': 'they', 'он': 'he', 'она': 'she', 'это': 'this', 'тот': 'that', 'тебя': 'you', 'тебе': 'you', 'меня': 'me', 'мне': 'me', 'нас': 'us', 'вас': 'you', 'его': 'his', 'её': 'her', 'мой': 'my', 'моя': 'my', 'моё': 'my', 'наш': 'our', 'ваш': 'your', 'их': 'their',
  'и': 'and', 'или': 'or', 'но': 'but', 'не': 'not', 'нет': 'no', 'да': 'yes', 'ли': '?', 'в': 'in', 'во': 'in', 'на': 'on', 'с': 'with', 'со': 'with', 'к': 'to', 'по': 'along', 'из': 'from', 'от': 'from', 'для': 'for', 'о': 'about', 'об': 'about', 'у': 'at', 'под': 'under', 'над': 'above', 'через': 'through', 'после': 'after', 'до': 'before',
  'как': 'how', 'что': 'what', 'кто': 'who', 'где': 'where', 'когда': 'when', 'почему': 'why', 'зачем': 'why', 'какой': 'which', 'сколько': 'how many', 'зовут': 'called', 'есть': 'is', 'быть': 'be', 'дела': 'doing', 'делаешь': 'doing', 'идёт': 'is going', 'идти': 'go', 'идём': 'we go', 'иду': 'I go', 'бежим': 'we run', 'бежать': 'run', 'смотри': 'look', 'слушай': 'listen', 'говори': 'speak', 'скажи': 'say', 'помоги': 'help', 'помочь': 'help', 'дай': 'give', 'дайте': 'give', 'возьми': 'take', 'брось': 'roll', 'бросай': 'roll', 'атакую': 'attack', 'атакует': 'attacks', 'атаковать': 'attack', 'использую': 'use', 'использует': 'uses', 'использовать': 'use', 'выпью': 'drink', 'лечу': 'heal', 'лечит': 'heals', 'открываю': 'open', 'открыть': 'open', 'ищу': 'search', 'найду': 'find', 'убить': 'kill', 'победить': 'defeat', 'спасти': 'save', 'вижу': 'I see', 'слышу': 'I hear', 'знаю': 'I know', 'хочу': 'want', 'могу': 'can', 'должен': 'must', 'пошли': 'let us go',
  'большой': 'big', 'маленький': 'small', 'старый': 'old', 'новый': 'new', 'тёмный': 'dark', 'светлый': 'bright', 'опасный': 'dangerous', 'опасно': 'danger', 'безопасно': 'safe', 'скрытый': 'hidden', 'тайный': 'secret', 'волшебный': 'magical', 'магический': 'magical', 'сильный': 'strong', 'слабый': 'weak', 'быстрый': 'fast', 'мёртвый': 'dead', 'живой': 'alive', 'добрый': 'good', 'злой': 'evil', 'хорошо': 'good', 'плохо': 'bad', 'здесь': 'here', 'там': 'there', 'сейчас': 'now', 'скоро': 'soon', 'вместе': 'together', 'снова': 'again', 'очень': 'very', 'один': 'one', 'два': 'two', 'три': 'three', 'четыре': 'four', 'пять': 'five', 'шесть': 'six', 'семь': 'seven', 'восемь': 'eight', 'девять': 'nine', 'десять': 'ten',
  'тайна': 'secret', 'опасность': 'danger', 'помощь': 'help', 'помощи': 'help', 'план': 'plan', 'плана': 'plan', 'ловушка': 'trap', 'ловушку': 'trap', 'задача': 'quest', 'цель': 'goal', 'враг': 'enemy', 'врага': 'enemy', 'враги': 'enemies', 'победа': 'victory', 'смерть': 'death', 'жизнь': 'life', 'судьба': 'fate', 'магия': 'magic', 'заклинание': 'spell', 'заклинания': 'spell', 'урон': 'damage', 'здоровье': 'health', 'сила': 'strength', 'ловкость': 'dexterity', 'мудрость': 'wisdom', 'интеллект': 'intelligence', 'харизма': 'charisma', 'телосложение': 'constitution', 'инициатива': 'initiative',
  'хорошего': 'good', 'пути': 'road', 'удачи': 'luck', 'счастливого': 'happy', 'путешествия': 'journey', 'утро': 'morning', 'вечер': 'evening', 'доброе': 'good', 'ночи': 'night', 'пожалуйста': 'please', 'спасибо': 'thank you', 'извини': 'sorry', 'извините': 'sorry', 'свидания': 'goodbye', 'позже': 'later', 'увидимся': 'see you', 'дел': 'business',
};
const STEMS = ['ами', 'ями', 'ого', 'ему', 'ому', 'его', 'ому', 'ую', 'юю', 'ою', 'ею', 'ых', 'их', 'ым', 'им', 'ом', 'ем', 'ах', 'ях', 'ам', 'ям', 'ов', 'ев', 'ой', 'ей', 'а', 'я', 'у', 'ю', 'е', 'ы', 'и', 'о', 'ь'];
function lookupEnglish(word: string): string | undefined {
  const lower = word.toLowerCase();
  if (EN[lower]) return EN[lower];
  if (lower.startsWith('не') && lower.length > 3) {
    const rest = lookupEnglish(lower.slice(2));
    if (rest) return 'not ' + rest;
  }
  for (const ending of STEMS) {
    if (lower.endsWith(ending) && lower.length - ending.length >= 2) {
      const found = EN[lower.slice(0, -ending.length)];
      if (found) return found;
    }
  }
  return undefined;
}

/** Practical dictionary translation; unknown words are intentionally preserved. */
export function translateEnglish(text: string, inputLang: InputLang): string {
  if (inputLang === 'en') return text;
  let result = text.toLocaleLowerCase('ru-RU');
  const sorted = [...PHRASES].sort((a, b) => b[0].length - a[0].length);
  for (const [ru, en] of sorted) {
    result = result.replace(new RegExp(ru.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ` ${en} `);
  }
  let replaceCapital = false;
  result = result.replace(/[А-Яа-яЁё]+(?:-[А-Яа-яЁё]+)?/g, (word) => {
    const translated = lookupEnglish(word);
    if (!translated) return word;
    if (replaceCapital) return translated[0].toUpperCase() + translated.slice(1);
    return translated;
  });
  result = result.replace(/\s+([,.!?;:])/g, '$1').replace(/\s{2,}/g, ' ').replace(/\?{2,}/g, '?').replace(/!{2,}/g, '!').trim();
  return result.replace(/(^|[.!?]\s+|\n)([a-z])/g, (_m, lead: string, char: string) => lead + char.toUpperCase());
}

export const THIEF_SIGNS: { sign: string; meaning: string; words: string[] }[] = [
  { sign: '⌂', meaning: 'здесь безопасно', words: ['укрытие', 'safehouse', 'safe', 'дом', 'home'] },
  { sign: '◈', meaning: 'есть работа', words: ['работа', 'work', 'job', 'задание'] },
  { sign: '⚑', meaning: 'опасность рядом', words: ['опасность', 'danger', 'опасно', 'стража'] },
  { sign: '☍', meaning: 'встретимся тут', words: ['встреча', 'meet', 'встретимся'] },
  { sign: '↯', meaning: 'уходи немедленно', words: ['уходи', 'беги', 'run', 'leave'] },
  { sign: '◇', meaning: 'нужна помощь', words: ['помощь', 'help', 'помоги'] },
  { sign: '◉', meaning: 'слежу за тобой', words: ['слежу', 'watch', 'наблюдаю'] },
  { sign: '✦', meaning: 'есть добыча', words: ['добыча', 'loot', 'сокровище', 'золото'] },
  { sign: '⌘', meaning: 'путь свободен', words: ['путь', 'дорога', 'свободно', 'clear'] },
  { sign: '✕', meaning: 'сюда нельзя', words: ['нельзя', 'запрещено', 'no', 'стоп'] },
];
export function translateThief(text: string): string {
  let result = text;
  for (const item of THIEF_SIGNS) {
    for (const word of item.words) result = result.replace(new RegExp(word, 'gi'), item.sign);
  }
  // If symbols were inserted with the palette, spacing is tidy but wording stays as typed.
  return result.split(/\s+/).map((token) => token).join(' ');
}

export const TRANSLATOR_TARGETS: TranslatorTarget[] = [
  { key: 'english', label: 'Английский (словарь стола)', kind: 'english', group: 'Особые', note: 'Практический русско-английский словарь игровых слов и фраз. Неизвестные слова сохраняются как есть.' },
  ...([['infernal', 'Инфернальный'], ['abyssal', 'Бездна'], ['dwarvish', 'Дварфийский'], ['giant', 'Великаний'], ['gnomish', 'Гномий'], ['goblin', 'Гоблинский'], ['orc', 'Орочий'], ['primordial', 'Первичный'], ['elvish', 'Эльфийский'], ['sylvan', 'Сильван'], ['undercommon', 'Подземный'], ['draconic', 'Драконий'], ['celestial', 'Небесный'], ['deep', 'Глубинная речь'], ['druidic', 'Друидический']] as [string, string][]).map(([key, label]) => ({ key, label, kind: 'sound' as const, group: 'Обычные языки' as const, note: 'Собственный вымышленный говор: каждое слово строится из слогов этого языка. Это художественная стилизация, а не грамматика D&D и не перевод смысла.' })),
  ...Object.entries(SCRIPTS).map(([key, def]) => ({ key, label: ({ 'dwarvish-runes': 'Дварфийские руны', 'elvish-script': 'Эльфийская вязь', 'draconic-script': 'Драконьи знаки', 'infernal-script': 'Инфернальные печати', 'celestial-script': 'Небесные литеры' } as Record<string, string>)[key], kind: 'script' as const, group: 'Оригинальные письмена' as const, note: def.note })),
  { key: 'thief', label: 'Воровской жаргон', kind: 'thief', group: 'Особые', note: 'Оригинальный код жестов Our Table. Нажимайте на знаки, чтобы вставить их в текст; знакомые слова также заменяются при переводе.' },
];

export function translate(text: string, targetKey: string, inputLang: InputLang): string {
  const target = TRANSLATOR_TARGETS.find((item) => item.key === targetKey) ?? TRANSLATOR_TARGETS[0];
  if (!text.trim()) return '';
  if (target.kind === 'english') return translateEnglish(text, inputLang);
  if (target.kind === 'thief') return translateThief(text);
  if (target.kind === 'script') return scriptGlyphs(target.key, inputLang, text);
  return dialectGlyphs(target.key, inputLang, text);
}

export function translatorText(target: TranslatorTarget, text: string, inputLang: InputLang, transcription?: string): string {
  return [
    `# Толмач Our Table`,
    `Исходный язык: ${inputLang === 'ru' ? 'Русский' : 'English'}`,
    `Направление: ${target.label}`,
    '',
    text,
    ...(transcription ? ['', '## English transcription', transcription] : []),
    '',
    target.note,
  ].join('\n');
}
