/**
 * Our Table "Толмач": original phonemic language flavours and original cipher scripts.
 * Nothing here is copied from Tentaculus or the linked tracker translator.
 */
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

type Rule = [string, string];
const SOUND_RULES: Record<string, Rule[]> = {
  infernal: [['shch', 'x'], ['zh', 'j'], ['kh', 'ch'], ['th', 'z'], ['ph', 'f'], ['k', 'q'], ['s', 'zz'], ['r', 'rr'], ['v', "v'"], ['x', 'ks']],
  abyssal: [['shch', 'shkh'], ['zh', 'j'], ['kh', 'hh'], ['th', 'th'], ['a', 'aa'], ['o', 'u'], ['k', 'kk'], ['r', "r'"], ['s', 'z'], ['g', 'gh']],
  dwarvish: [['shch', 'skh'], ['zh', 'dr'], ['kh', 'kh'], ['th', 'd'], ['w', 'v'], ['a', 'â'], ['o', 'ô'], ['u', 'û'], ['r', 'rr'], ['k', 'k'], ['s', 'z']],
  giant: [['shch', 'sh'], ['zh', 'zh'], ['kh', 'kh'], ['th', 'thr'], ['a', 'aa'], ['e', 'ei'], ['o', 'ou'], ['u', 'uu'], ['r', 'rr'], ['k', 'kk'], ['d', 'dd']],
  gnomish: [['shch', 'sh'], ['zh', 'zh'], ['kh', 'kh'], ['th', 't'], ['a', 'ae'], ['e', 'i'], ['o', 'o'], ['u', 'yu'], ['r', 'r'], ['k', 'k'], ['s', 's'], ['z', 'ts']],
  goblin: [['shch', 'sh'], ['zh', 'zh'], ['kh', 'kh'], ['th', 't'], ['a', 'a'], ['e', 'i'], ['o', 'u'], ['r', 'gh'], ['s', 'z'], ['k', 'g'], ['d', 't']],
  orc: [['shch', 'sh'], ['zh', 'zh'], ['kh', 'kh'], ['th', 't'], ['a', 'a'], ['e', 'a'], ['o', 'u'], ['r', 'r'], ['h', "'"], ['k', 'k'], ['g', 'g'], ['s', 'sh'], ['w', 'v']],
  primordial: [['shch', 'shsh'], ['zh', 'zh'], ['kh', 'kh'], ['th', 'th'], ['a', 'â'], ['e', 'ê'], ['i', 'î'], ['o', 'ô'], ['u', 'û'], ['s', 'sh'], ['r', 'r'], ['k', 'k']],
  elvish: [['shch', 'sh'], ['zh', 'zh'], ['kh', 'kh'], ['th', 'th'], ['a', 'ae'], ['e', 'ë'], ['i', 'i'], ['o', 'o'], ['r', 'ri'], ['l', 'li'], ['k', 'c'], ['b', 'v'], ['w', 'v'], ['s', 's']],
  sylvan: [['shch', 'sh'], ['zh', 'zh'], ['kh', 'kh'], ['th', 'th'], ['a', 'ao'], ['e', 'e'], ['o', 'oe'], ['u', 'u'], ['l', 'll'], ['s', 'ss'], ['k', 'c'], ['b', 'bb'], ['d', 'dd'], ['r', 'r']],
  undercommon: [['shch', 'sh'], ['zh', 'zh'], ['kh', 'kh'], ['th', 'th'], ['a', "a'"], ['e', "e'"], ['o', "o'"], ['u', "u'"], ['s', 'ss'], ['g', 'gh'], ['l', 'll'], ['r', 'r'], ['k', 'k']],
  draconic: [['shch', 'sh'], ['zh', 'zh'], ['kh', 'kh'], ['th', 'z'], ['a', 'ah'], ['e', 'eh'], ['i', 'ih'], ['o', 'oh'], ['u', 'uh'], ['s', 'ss'], ['r', 'rr'], ['g', 'gh'], ['k', 'k']],
  celestial: [['shch', 'shch'], ['zh', 'zh'], ['kh', 'kh'], ['th', 'th'], ['a', 'á'], ['e', 'é'], ['i', 'í'], ['o', 'ó'], ['u', 'ú'], ['s', 'sh'], ['r', 'r'], ['l', 'l'], ['k', 'c']],
};

function ruleReplace(text: string, [from, to]: Rule): string {
  return text.split(from).join(to);
}

function capitaliseSentences(text: string): string {
  return text.replace(/(^|[.!?—]\s+|\n+)([a-zà-ÿâêîôû'])/g, (_m, lead: string, char: string) => lead + char.toUpperCase());
}

/**
 * Translate letters to a readable, invented pronunciation flavour. It deliberately
 * does not pretend to be a real grammar or natural-language translation.
 */
export function translateSound(text: string, target: string, inputLang: InputLang): string {
  const rules = SOUND_RULES[target];
  if (!rules) return text;
  const latin = latinise(text, inputLang);
  let output = latin;
  for (const rule of rules) output = ruleReplace(output, rule);
  // A few language-specific word-endings make the short samples more distinctive.
  const ending: Record<string, string> = { elvish: 'iel', sylvan: 'ath', draconic: 'ss', celestial: 'ah', dwarves: 'dur', dwarvish: 'dur', giant: 'ur', goblin: 'ik', orc: 'ug', undercommon: 'th', infernal: 'z', abyssal: 'th' };
  if (ending[target]) output = output.replace(/([a-zà-ÿâêîôû']+)([.!?,;:]?)(?=\s|$)/g, (m, word: string, punct: string) => (word.length > 3 ? word + ending[target] + punct : m));
  return capitaliseSentences(output);
}

interface ScriptDef { map: Record<string, string>; note: string; }
const A = 'abcdefghijklmnopqrstuvwxyz';
const ZIP = (glyphs: string[]): Record<string, string> => Object.fromEntries([...A].map((char, i) => [char, glyphs[i]]));
const SCRIPTS: Record<string, ScriptDef> = {
  'dwarvish-runes': { map: ZIP('ᚨᛒᚲᛞᛖᚠᚷᚺᛁᛃᚲᛚᛗᚾᛟᛈᛩᚱᛊᛏᚢᚡᚹᛪᛃᛎᚦ'.split('')), note: 'Северные руны — оригинальный шифр Our Table.' },
  'elvish-script': { map: ZIP('αβγδεζηθικλμνξοπρστυφχψωϟϡϙ'.split('')), note: 'Плавная вязь — оригинальный буквенный шифр, не письменность эльфов из PHB.' },
  'draconic-script': { map: ZIP([...'АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЩЭЮЯ'].map((c) => c)), note: 'Угловатые печати — оригинальный шифр на основе кириллицы.' },
  'infernal-script': { map: ZIP([...'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩϘϚ'].map((c) => c)), note: 'Печати договора — оригинальный греческий шифр Our Table.' },
  'celestial-script': { map: ZIP('ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘqʀsᴛᴜᴠᴡxʏᴢ'.split('')), note: 'Небесные литеры — оригинальный малый капитель.' },
};

const SCRIPT_DIALECT: Record<string, string> = {
  'dwarvish-runes': 'dwarvish',
  'elvish-script': 'elvish',
  'draconic-script': 'draconic',
  'infernal-script': 'infernal',
  'celestial-script': 'celestial',
};

/** The reading of the runes in the selected dialect, written in Latin letters. */
export function scriptReading(target: string, inputLang: InputLang, text: string): string {
  const dialect = SCRIPT_DIALECT[target];
  return dialect ? translateSound(text, dialect, inputLang) : text;
}

export function scriptGlyphs(target: string, inputLang: InputLang, text: string): string {
  const def = SCRIPTS[target];
  if (!def) return text;
  // Runes spell the dialect's pronunciation. Diacritics in the reading are kept
  // only in the transcription below; each rune maps to its base Latin letter.
  const reading = scriptReading(target, inputLang, text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return [...reading].map((char) => def.map[char] ?? char).join('');
}

/**
 * Readable Latin transcription shown under an original script. For English
 * input it preserves the original spelling; for Russian it romanises the sound.
 */
export function transcribe(text: string, inputLang: InputLang, target?: string): string {
  if (!text.trim()) return '';
  if (target && SCRIPT_DIALECT[target]) return scriptReading(target, inputLang, text);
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
  ...([['infernal', 'Инфернальный'], ['abyssal', 'Бездна'], ['dwarvish', 'Дварфийский'], ['giant', 'Великаний'], ['gnomish', 'Гномий'], ['goblin', 'Гоблинский'], ['orc', 'Орочий'], ['primordial', 'Первичный'], ['elvish', 'Эльфийский'], ['sylvan', 'Сильван'], ['undercommon', 'Подземный'], ['draconic', 'Драконий'], ['celestial', 'Небесный']] as [string, string][]).map(([key, label]) => ({ key, label, kind: 'sound' as const, group: 'Обычные языки' as const, note: 'Фонетическая стилизация произношения. Это игровой диалект, а не естественный язык и не перевод смысла.' })),
  ...Object.entries(SCRIPTS).map(([key, def]) => ({ key, label: ({ 'dwarvish-runes': 'Дварфийские руны', 'elvish-script': 'Эльфийская вязь', 'draconic-script': 'Драконьи знаки', 'infernal-script': 'Инфернальные печати', 'celestial-script': 'Небесные литеры' } as Record<string, string>)[key], kind: 'script' as const, group: 'Оригинальные письмена' as const, note: def.note })),
  { key: 'thief', label: 'Воровской жаргон', kind: 'thief', group: 'Особые', note: 'Оригинальный код жестов Our Table. Нажимайте на знаки, чтобы вставить их в текст; знакомые слова также заменяются при переводе.' },
];

export function translate(text: string, targetKey: string, inputLang: InputLang): string {
  const target = TRANSLATOR_TARGETS.find((item) => item.key === targetKey) ?? TRANSLATOR_TARGETS[0];
  if (!text.trim()) return '';
  if (target.kind === 'english') return translateEnglish(text, inputLang);
  if (target.kind === 'thief') return translateThief(text);
  if (target.kind === 'script') return scriptGlyphs(target.key, inputLang, text);
  return translateSound(text, target.key, inputLang);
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
