/** Per-device dice display preferences. Nothing here is sent to the server. */
export interface DicePreferences {
  /** Mount the Three.js tray in chat. When false the renderer chunk is never imported. */
  show3d: boolean;
  /** DM setting: whether rolls authored by the DM are broadcast to players. */
  dmRollsVisible: boolean;
}

const KEY = 'ourtable.dice.preferences.v1';

const DEFAULTS: DicePreferences = { show3d: true, dmRollsVisible: true };

export function loadDicePreferences(): DicePreferences {
  try {
    if (typeof window === 'undefined') return { ...DEFAULTS };
    const parsed = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as Partial<DicePreferences>;
    return {
      show3d: typeof parsed.show3d === 'boolean' ? parsed.show3d : DEFAULTS.show3d,
      dmRollsVisible:
        typeof parsed.dmRollsVisible === 'boolean' ? parsed.dmRollsVisible : DEFAULTS.dmRollsVisible,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveDicePreferences(preferences: DicePreferences): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(KEY, JSON.stringify(preferences));
  } catch {
    // Private mode/storage quota must not break rolling.
  }
}
