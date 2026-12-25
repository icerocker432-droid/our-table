export interface User {
  id: string;
  username: string;
  displayName: string;
  createdAt?: string;
}

export type SessionRole = 'dm' | 'player';

export interface SessionSummary {
  id: string;
  code: string;
  name: string;
  description: string;
  dmId: string;
  createdAt: string;
  updatedAt: string;
  memberCount: number;
  characterCount: number;
  role: SessionRole;
}

export interface Member {
  userId: string;
  role: SessionRole;
  joinedAt: string;
  username: string;
  displayName: string;
}

export type MessageKind = 'chat' | 'roll' | 'system';

export interface RollTerm {
  type: 'dice' | 'constant';
  sign: number;
  value?: number;
  count?: number;
  sides?: number;
  rolls?: number[];
  kept?: number[];
  keptIndexes?: number[];
  dropped?: number[];
  keep?: { type: string; n: number };
  subtotal: number;
}

export interface RollResult {
  formula: string;
  mode: 'normal' | 'advantage' | 'disadvantage';
  total: number;
  terms: RollTerm[];
  natural20: boolean;
  natural1: boolean;
  text: string;
}

export interface Message {
  id: string;
  userId: string | null;
  author: string;
  kind: MessageKind;
  text: string;
  meta: { roll?: RollResult; label?: string; dmOnly?: boolean } | null;
  createdAt: string;
}

export interface Combatant {
  id: string;
  name: string;
  initiative: number;
  hp: number;
  maxHp: number;
  ac: number | null;
  notes: string;
  kind: 'player' | 'npc' | 'monster';
  characterId?: string;
  conditions: string[];
  image?: string;
  /** DM-only: players see just the name and the portrait, the server sends nothing else. */
  hidden?: boolean;
}

export interface NpcWeapon {
  id: string;
  name: string;
  /** Printed damage, e.g. "1к8 + 2" or "1к6". */
  damage?: string;
  notes?: string;
}

export interface NpcEntry {
  id: string;
  name: string;
  description: string;
  ac: number | null;
  hp: number | null;
  cr: string;
  image?: string;
  slug?: string;
  weapons?: NpcWeapon[];
}

export interface CombatState {
  active: boolean;
  round: number;
  turnIndex: number;
  combatants: Combatant[];
}

/** One prepared scene of a home adventure. Encounters stay plain text. */
export interface AdventureScene {
  id: string;
  title: string;
  description: string;
  encounter: string;
}

/**
 * A DM's prepared adventure. Adventures live in local storage on the device
 * that wrote them and are copied into a table's state when published.
 */
export interface Adventure {
  id: string;
  title: string;
  summary: string;
  levelRange: string;
  scenes: AdventureScene[];
  npcs: NpcEntry[];
  rewards: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdventureInput {
  title: string;
  summary?: string;
  levelRange?: string;
  scenes?: AdventureScene[];
  npcs?: NpcEntry[];
  rewards?: string;
  notes?: string;
}

/** One line of the DM's shop. Prices are in gold pieces. */
export interface ShopItem {
  id: string;
  name: string;
  price: number;
  /** How many are in stock; 0 means "unlimited / not tracked". */
  qty: number;
  note: string;
  /** Compendium record the item came from, if any. */
  slug?: string;
  category?: string;
}

/** A table shop the DM curates and can show to or hide from the players. */
export interface Shop {
  id: string;
  title: string;
  open: boolean;
  items: ShopItem[];
}

/** Shape of the old single-shop state; migrated into `shops` on load. */
export interface ShopState {
  open: boolean;
  title: string;
  items: ShopItem[];
}

/** Что мастер включил в фоне: игроки видят сцену и могут подключиться. */
export interface SessionMusic {
  trackId: string;
  title: string;
  playing: boolean;
}

export interface SessionState {
  groups: string[];
  npcs: NpcEntry[];
  combat: CombatState;
  adventure: Adventure | null;
  shops?: Shop[];
  music?: SessionMusic | null;
  /** Legacy single shop from tables created before multiple shops. */
  shop?: ShopState | null;
  notes: string;
  updatedAt: string | null;
}

export type AbilityKey = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';

export type AbilityScores = Record<AbilityKey, number>;

export const SKILLS: Array<{ key: string; label: string; ability: AbilityKey }> = [
  { key: 'acrobatics', label: 'Акробатика', ability: 'dex' },
  { key: 'animalHandling', label: 'Уход за животными', ability: 'wis' },
  { key: 'arcana', label: 'Магия', ability: 'int' },
  { key: 'athletics', label: 'Атлетика', ability: 'str' },
  { key: 'deception', label: 'Обман', ability: 'cha' },
  { key: 'history', label: 'История', ability: 'int' },
  { key: 'insight', label: 'Проницательность', ability: 'wis' },
  { key: 'intimidation', label: 'Запугивание', ability: 'cha' },
  { key: 'investigation', label: 'Расследование', ability: 'int' },
  { key: 'medicine', label: 'Медицина', ability: 'wis' },
  { key: 'nature', label: 'Природа', ability: 'int' },
  { key: 'perception', label: 'Внимательность', ability: 'wis' },
  { key: 'performance', label: 'Выступление', ability: 'cha' },
  { key: 'persuasion', label: 'Убеждение', ability: 'cha' },
  { key: 'religion', label: 'Религия', ability: 'int' },
  { key: 'sleightOfHand', label: 'Ловкость рук', ability: 'dex' },
  { key: 'stealth', label: 'Скрытность', ability: 'dex' },
  { key: 'survival', label: 'Выживание', ability: 'wis' },
];

export const ABILITY_LABELS: Record<AbilityKey, string> = {
  str: 'Сила',
  dex: 'Ловкость',
  con: 'Телосложение',
  int: 'Интеллект',
  wis: 'Мудрость',
  cha: 'Харизма',
};

export interface InventoryItem {
  id: string;
  name: string;
  qty: number;
  weight: number;
  /** Price in gold pieces; silver and copper are stored as fractions. */
  price: number;
  /** Weapon proficiency for the attack roll; true when the item was added. */
  proficient?: boolean;
  /** Optional notes about the item. */
  notes?: string;
}

export interface SpellEntry {
  id: string;
  name: string;
  level: number;
  prepared: boolean;
  notes: string;
  url?: string;
}

/** Prepared and spent slots for one spell level. */
export interface SpellSlot {
  max: number;
  used: number;
}

export interface DeathSaves {
  success: number;
  failure: number;
}

export interface FeatureEntry {
  id: string;
  name: string;
  text: string;
}

/** One extra class taken through multiclassing. */
export interface MulticlassEntry {
  name: string;
  ref: string;
  level: number;
  subclass: string;
}

export interface CharacterSheet {
  species: string;
  speciesRef: string;
  className: string;
  classRef: string;
  subclass: string;
  /** Extra classes from multiclassing; `level` holds the total character level. */
  multiclass?: MulticlassEntry[];
  level: number;
  background: string;
  backgroundRef: string;
  alignment: string;
  abilities: AbilityScores;
  saveProf: Record<AbilityKey, boolean>;
  skillProf: Record<string, number>;
  ac: number;
  initiativeBonus: number;
  speed: number;
  proficiencyBonus: number;
  hp: number;
  maxHp: number;
  tempHp: number;
  hitDice: string;
  /** Casting ability override; empty means derive it from the class name. */
  spellAbility: AbilityKey | '';
  spellSlots: Record<string, SpellSlot>;
  conditions: string[];
  deathSaves: DeathSaves;
  inventory: InventoryItem[];
  spells: SpellEntry[];
  features: FeatureEntry[];
  coins: { cp: number; sp: number; ep: number; gp: number; pp: number };
  notes: string;
  traits?: string;
  /** Portrait as a small JPEG data URL (see portrait.ts). */
  portrait?: string;
}

export interface Character {
  id: string;
  name: string;
  ownerId: string;
  sessionId: string | null;
  createdAt?: string;
  updatedAt: string;
  canEdit: boolean;
  sheet: CharacterSheet | null;
  summary: {
    className: string;
    level: number;
    species: string;
    ac: number | null;
    hp: number | null;
    maxHp: number | null;
    /** Small JPEG data URL chosen by the player; shown on cards and in combat. */
    portrait?: string;
  };
}

export interface CompendiumSummary {
  id: string;
  slug: string;
  category: string;
  title: string;
  titleEn: string;
  url: string;
  sourceUrl?: string;
  sources: Array<{ code: string; name: string }>;
  image: string;
  params: Array<{ label: string; text: string }>;
  /** Original editorial text revision. */
  editorial?: string;
  /** Factual damage line and the dice expression used for quick rolls. */
  damageText?: string;
  damageDice?: string;
  /** True only when the DM explicitly edited damage/dice; plain text edits keep auto modifiers. */
  damageEdited?: boolean;
  /** DM overrides currently layered over this record (returned by the client bundle). */
  override?: Record<string, any>;
  tagline?: string;
  meta?: Record<string, unknown>;
  score?: number;
  /** DM-authored homebrew record from `/api/compendium/custom`. */
  custom?: boolean;
  /** Private player-authored draft awaiting a DM-approved merge. */
  personal?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CompendiumMergeField {
  key: string;
  label: string;
  before: string | null;
  after: string;
}

export interface CompendiumMergeChange {
  id: string;
  kind: 'new' | 'edit';
  category: string;
  recordId: string;
  title: string;
  fields: CompendiumMergeField[];
  status: 'pending' | 'approved' | 'rejected' | 'conflict' | 'superseded';
  error?: string;
  decidedAt?: string;
}

export interface CompendiumMergeProposal {
  id: string;
  sessionId: string;
  authorId: string;
  authorName: string;
  status: 'pending' | 'completed' | 'superseded';
  changes: CompendiumMergeChange[];
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string | null;
}

export interface UserFile {
  id: string;
  name: string;
  mime: string;
  size: number;
  createdAt: string;
}

export interface UserFilesData {
  files: UserFile[];
  limits: { maxBytes: number; maxFiles: number };
}

export interface CompendiumRecord extends CompendiumSummary {
  descriptionHtml: string;
  /** Machine translation attached by the offline bundle build, if any. */
  descriptionEn?: string;
  higherLevelsEn?: string;
  /** Translated stat lines (type, rarity, price, properties…). */
  paramsEn?: Array<{ label: string; text: string; html?: string; className?: string }>;
  /** Portrait source fetched from an open source (bestiary only). */
  imageCredit?: { author: string; license: string; source: string };
  /** Translated sub-objects rendered on the record card. */
  monsterEn?: Record<string, any>;
  itemEn?: Record<string, any>;
  spellEn?: Record<string, any>;
  featuresEn?: Array<{ name: string; nameEn?: string; kind?: string; html: string }>;
  features?: Array<{ name: string; nameEn: string; kind: string; html: string }>;
  spell?: Record<string, any>;
  monster?: Record<string, any>;
  item?: Record<string, any>;
  classInfo?: Record<string, any>;
  sections?: Array<{ title: string; introHtml?: string; features?: Array<{ name: string; html: string }> }>;
  [key: string]: unknown;
}

export interface CategoryInfo {
  key: string;
  label: string;
  icon: string;
  count: number;
}

export function abilityMod(score: number): number {
  return Math.floor((score - 10) / 2);
}

export function formatMod(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

export function emptySheet(): CharacterSheet {
  return {
    species: '',
    speciesRef: '',
    className: '',
    classRef: '',
    subclass: '',
    level: 1,
    background: '',
    backgroundRef: '',
    alignment: '',
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    saveProf: { str: false, dex: false, con: false, int: false, wis: false, cha: false },
    skillProf: {},
    ac: 10,
    initiativeBonus: 0,
    speed: 30,
    proficiencyBonus: 2,
    hp: 8,
    maxHp: 8,
    tempHp: 0,
    hitDice: '1d8',
    spellAbility: '',
    spellSlots: {},
    conditions: [],
    deathSaves: { success: 0, failure: 0 },
    inventory: [],
    spells: [],
    features: [],
    coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    notes: '',
  };
}
