/**
 * Single API surface for both modes.
 *
 * - Server mode talks to the self-hosted Node server over HTTP. The browser
 *   authenticates with an HttpOnly cookie; the app sends a bearer token.
 * - Local mode answers auth, characters and dice on the device and refuses
 *   rooms, which only exist on the server.
 *
 * Adventures and the compendium are always local so a DM can prepare offline
 * and the same content is available in the APK without a network.
 */
import { isApp } from './bridge';
import { translate } from './i18n-core';
import * as localAdventures from './local/adventures';
import * as localCharacters from './local/characters';
import * as localCompendium from './local/compendium';
import { rollFormula } from './local/dice';
import type { RollMode } from './local/dice';
import { LOCAL_USER, getToken, isLocalMode, serverBase, serverMissing, setToken } from './mode';
import type {
  Adventure,
  AdventureInput,
  CategoryInfo,
  Character,
  CharacterSheet,
  CompendiumRecord,
  CompendiumSummary,
  Member,
  Message,
  RollResult,
  SessionState,
  SessionSummary,
  User,
} from './types';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
    this.name = 'ApiError';
  }
}

/** No server configured or reachable; distinct from an HTTP error. */
export const OFFLINE_STATUS = 0;

function baseUrl(): string {
  return `${serverBase()}/api`;
}

function headersFor(body: boolean): Record<string, string> {
  const headers: Record<string, string> = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (isApp()) {
    headers['X-Client'] = 'app';
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (serverMissing()) {
    throw new ApiError(
      translate('Не указан адрес сервера. Откройте «Сервер» и введите адрес.'),
      OFFLINE_STATUS,
    );
  }

  let response: Response;
  try {
    response = await fetch(`${baseUrl()}${path}`, {
      credentials: isApp() ? 'omit' : 'same-origin',
      ...options,
      headers: {
        ...headersFor(Boolean(options.body)),
        ...options.headers,
      },
    });
  } catch {
    throw new ApiError(
      translate('Нет связи с сервером. Проверьте Wi-Fi и адрес сервера.'),
      OFFLINE_STATUS,
    );
  }

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      // A wrong address can answer with an HTML page or a captive-portal stub.
      throw new ApiError(
        translate('Сервер ответил не по API ({status}). Проверьте адрес сервера.', {
          status: response.status,
        }),
        response.status,
      );
    }
  }

  if (!response.ok) {
    // A stale app token should not wedge the UI: drop it so the login screen
    // can ask for credentials again.
    if (response.status === 401 && isApp()) setToken('');
    // Server messages are Russian; the dictionary translates the known ones.
    throw new ApiError(translate(data?.error || `Ошибка ${response.status}`), response.status);
  }
  return data as T;
}

const body = (value: unknown) => JSON.stringify(value);

/** Room features only exist on the server. Always called from an async path. */
async function serverRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (isLocalMode()) {
    throw new ApiError(
      translate('Столы работают только на сервере. Включите серверный режим в меню «Режим».'),
      OFFLINE_STATUS,
    );
  }
  return request<T>(path, options);
}

/** Keeps an app token returned by login/register/password change. */
function keepToken(data: { token?: string } | null): void {
  if (data?.token) setToken(data.token);
}

export interface CustomCompendiumInput {
  category: string;
  title: string;
  titleEn?: string;
  tagline?: string;
  description?: string;
  params?: Array<{ label: string; text: string }>;
}

export interface CompendiumOverride {
  category: string;
  recordId: string;
  descriptionHtml: string;
  image: string;
  damageText: string;
  damageDice: string;
  damageEdited?: boolean;
  personal?: boolean;
  updatedAt?: string;
}

export interface CompendiumOverrideInput {
  description?: string;
  image?: string;
  damageText?: string;
  damageDice?: string;
}

export interface CustomCompendiumData {
  records: CompendiumRecord[];
  overrides: CompendiumOverride[];
  canEdit: boolean;
  canPublish: boolean;
  scope: 'shared' | 'personal';
}

let customCompendiumCache: CustomCompendiumData | null = null;
let customCompendiumPending: Promise<CustomCompendiumData> | null = null;

/**
 * The scraped bundle is static, homebrew lives on the server. Fetch it once per
 * page load and merge it into the local index so categories, search, detail
 * pages and sheet pickers all see the same records.
 */
async function ensureCustomCompendium(force = false, strict = false): Promise<CustomCompendiumData> {
  const empty: CustomCompendiumData = {
    records: [],
    overrides: [],
    canEdit: false,
    canPublish: false,
    scope: 'shared',
  };
  if (isLocalMode()) {
    localCompendium.setCustomRecords([]);
    return empty;
  }
  if (!force && customCompendiumCache) return customCompendiumCache;
  if (!force && customCompendiumPending) return customCompendiumPending;

  customCompendiumPending = serverRequest<CustomCompendiumData>('/compendium/custom')
    .then((data) => {
      const safe: CustomCompendiumData = {
        records: Array.isArray(data.records) ? data.records : [],
        overrides: Array.isArray(data.overrides) ? data.overrides : [],
        canEdit: Boolean(data.canEdit),
        canPublish: Boolean(data.canPublish),
        scope: data.scope === 'personal' ? 'personal' : 'shared',
      };
      localCompendium.setCustomRecords(safe.records);
      localCompendium.setCompendiumOverrides(safe.overrides);
      customCompendiumCache = safe;
      return safe;
    })
    .catch((error) => {
      // Browsing the bundled compendium must still work when the server is
      // temporarily unreachable; only the authoring screen reports the error.
      customCompendiumCache = empty;
      localCompendium.setCustomRecords([]);
      localCompendium.setCompendiumOverrides([]);
      if (strict) throw error;
      return empty;
    })
    .finally(() => {
      customCompendiumPending = null;
    });

  return customCompendiumPending;
}

export const api = {
  me: (): Promise<User> =>
    isLocalMode() ? Promise.resolve(LOCAL_USER) : request<{ user: User }>('/auth/me').then((data) => data.user),
  login: (username: string, password: string): Promise<User> => {
    if (isLocalMode()) return Promise.resolve(LOCAL_USER);
    return request<{ user: User; token?: string }>('/auth/login', {
      method: 'POST',
      body: body({ username, password }),
    }).then((data) => {
      keepToken(data);
      return data.user;
    });
  },
  register: (username: string, password: string, displayName: string): Promise<User> => {
    if (isLocalMode()) return Promise.resolve(LOCAL_USER);
    return request<{ user: User; token?: string }>('/auth/register', {
      method: 'POST',
      body: body({ username, password, displayName }),
    }).then((data) => {
      keepToken(data);
      return data.user;
    });
  },
  logout: (): Promise<{ ok: true }> => {
    if (isLocalMode()) {
      setToken('');
      return Promise.resolve({ ok: true });
    }
    return request<{ ok: true }>('/auth/logout', { method: 'POST' }).finally(() => setToken(''));
  },
  updateProfile: (payload: { displayName?: string; password?: string }): Promise<{ ok: true }> => {
    if (isLocalMode()) throw new ApiError(translate('Локальному герою профиль не нужен'), OFFLINE_STATUS);
    return request<{ ok: true; token?: string }>('/auth/me', {
      method: 'PATCH',
      body: body(payload),
    }).then((data) => {
      keepToken(data);
      return data;
    });
  },

  sessions: (): Promise<SessionSummary[]> =>
    serverRequest<{ sessions: SessionSummary[] }>('/sessions').then((data) => data.sessions),
  createSession: (name: string, description: string): Promise<SessionSummary> =>
    serverRequest<{ session: SessionSummary }>('/sessions', {
      method: 'POST',
      body: body({ name, description }),
    }).then((data) => data.session),
  joinSession: (code: string): Promise<SessionSummary> =>
    serverRequest<{ session: SessionSummary }>('/sessions/join', {
      method: 'POST',
      body: body({ code }),
    }).then((data) => data.session),
  session: (id: string) =>
    serverRequest<{
      session: SessionSummary;
      members: Member[];
      characters: Character[];
      state: SessionState;
      messages: Message[];
    }>(`/sessions/${id}`),
  updateSession: (id: string, payload: { name: string; description: string }): Promise<SessionSummary> =>
    serverRequest<{ session: SessionSummary }>(`/sessions/${id}`, {
      method: 'PATCH',
      body: body(payload),
    }).then((data) => data.session),
  deleteSession: (id: string): Promise<{ ok: true }> =>
    serverRequest<{ ok: true }>(`/sessions/${id}`, { method: 'DELETE' }),
  leaveSession: (id: string): Promise<{ ok: true }> =>
    serverRequest<{ ok: true }>(`/sessions/${id}/leave`, { method: 'POST' }),
  kickMember: (id: string, userId: string): Promise<{ ok: true; members: Member[] }> =>
    serverRequest<{ ok: true; members: Member[] }>(`/sessions/${id}/members/${userId}`, {
      method: 'DELETE',
    }),
  messages: (id: string): Promise<Message[]> =>
    serverRequest<{ messages: Message[] }>(`/sessions/${id}/messages`).then((data) => data.messages),
  saveState: (id: string, state: Partial<SessionState>): Promise<SessionState> =>
    serverRequest<{ state: SessionState }>(`/sessions/${id}/state`, {
      method: 'PUT',
      body: body({ state }),
    }).then((data) => data.state),

  characters: (sessionId?: string): Promise<Character[]> => {
    if (isLocalMode()) {
      const all = localCharacters.listCharacters();
      return Promise.resolve(sessionId ? all.filter((item) => item.sessionId === sessionId) : all);
    }
    return request<{ characters: Character[] }>(
      `/characters${sessionId ? `?session=${encodeURIComponent(sessionId)}` : ''}`,
    ).then((data) => data.characters);
  },
  character: (id: string): Promise<Character & { sheet: CharacterSheet }> => {
    if (isLocalMode()) {
      try {
        return Promise.resolve(localCharacters.getCharacter(id));
      } catch (caught) {
        return Promise.reject(new ApiError((caught as Error).message, 404));
      }
    }
    return request<{ character: Character & { sheet: CharacterSheet } }>(`/characters/${id}`).then(
      (data) => data.character,
    );
  },
  createCharacter: (payload: {
    name: string;
    sessionId?: string | null;
    sheet?: Partial<CharacterSheet>;
  }): Promise<Character> => {
    if (isLocalMode()) {
      try {
        return Promise.resolve(localCharacters.createCharacter(payload));
      } catch (caught) {
        return Promise.reject(new ApiError((caught as Error).message, 400));
      }
    }
    return request<{ character: Character }>('/characters', {
      method: 'POST',
      body: body(payload),
    }).then((data) => data.character);
  },
  saveCharacter: (
    id: string,
    payload: { name: string; sheet: CharacterSheet; sessionId?: string | null },
  ): Promise<Character> => {
    if (isLocalMode()) {
      try {
        return Promise.resolve(localCharacters.saveCharacter(id, payload));
      } catch (caught) {
        return Promise.reject(new ApiError((caught as Error).message, 400));
      }
    }
    return request<{ character: Character }>(`/characters/${id}`, {
      method: 'PUT',
      body: body(payload),
    }).then((data) => data.character);
  },
  /** DM only: hand the sheet over to another player of the same table. */
  assignCharacterOwner: (id: string, ownerId: string): Promise<Character> =>
    serverRequest<{ character: Character }>(`/characters/${id}/owner`, {
      method: 'PATCH',
      body: body({ ownerId }),
    }).then((data) => data.character),  deleteCharacter: (id: string): Promise<{ ok: true }> => {
    if (isLocalMode()) {
      try {
        localCharacters.deleteCharacter(id);
        return Promise.resolve({ ok: true as const });
      } catch (caught) {
        return Promise.reject(new ApiError((caught as Error).message, 404));
      }
    }
    return request<{ ok: true }>(`/characters/${id}`, { method: 'DELETE' });
  },
  duplicateCharacter: (id: string): Promise<Character> => {
    if (isLocalMode()) {
      try {
        return Promise.resolve(localCharacters.duplicateCharacter(id));
      } catch (caught) {
        return Promise.reject(new ApiError((caught as Error).message, 404));
      }
    }
    return request<{ character: Character }>(`/characters/${id}/duplicate`, { method: 'POST' }).then(
      (data) => data.character,
    );
  },

  // Adventures are written on the device in every mode and published into a
  // room's state when the table is ready.
  adventures: (): Promise<Adventure[]> => Promise.resolve(localAdventures.listAdventures()),
  adventure: (id: string): Promise<Adventure> => {
    try {
      return Promise.resolve(localAdventures.getAdventure(id));
    } catch (caught) {
      return Promise.reject(new ApiError((caught as Error).message, 404));
    }
  },
  createAdventure: (input: AdventureInput): Promise<Adventure> => {
    try {
      return Promise.resolve(localAdventures.createAdventure(input));
    } catch (caught) {
      return Promise.reject(new ApiError((caught as Error).message, 400));
    }
  },
  saveAdventure: (id: string, input: AdventureInput): Promise<Adventure> => {
    try {
      return Promise.resolve(localAdventures.saveAdventure(id, input));
    } catch (caught) {
      return Promise.reject(new ApiError((caught as Error).message, 400));
    }
  },
  deleteAdventure: (id: string): Promise<{ ok: true }> => {
    try {
      localAdventures.deleteAdventure(id);
      return Promise.resolve({ ok: true as const });
    } catch (caught) {
      return Promise.reject(new ApiError((caught as Error).message, 404));
    }
  },
  duplicateAdventure: (id: string): Promise<Adventure> => {
    try {
      return Promise.resolve(localAdventures.duplicateAdventure(id));
    } catch (caught) {
      return Promise.reject(new ApiError((caught as Error).message, 404));
    }
  },
  /** Detached copy prepared for `state.adventure`. */
  adventureSnapshot: (id: string): Adventure => localAdventures.adventureSnapshot(id),

  // The scraped compendium is bundled, while DM homebrew is merged in from the
  // server. Both modes then read the same local index.
  categories: async (): Promise<{ categories: CategoryInfo[]; generatedAt: string | null; total: number }> => {
    await ensureCustomCompendium();
    return localCompendium.categories();
  },
  compendium: async (category: string, params: Record<string, string | number | undefined>) => {
    await ensureCustomCompendium();
    return localCompendium.list(category, params);
  },
  record: async (category: string, slug: string): Promise<CompendiumRecord> => {
    await ensureCustomCompendium();
    return localCompendium.record(category, slug);
  },
  facets: (category: string): Promise<Record<string, string[]>> => localCompendium.facets(category),
  search: async (query: string, limit = 40): Promise<{
    query: string;
    total: number;
    results: CompendiumSummary[];
  }> => {
    await ensureCustomCompendium();
    return localCompendium.search(query, limit);
  },

  customCompendium: (force = true): Promise<CustomCompendiumData> =>
    ensureCustomCompendium(force, true),
  createCustomRecord: (payload: CustomCompendiumInput): Promise<CompendiumRecord> =>
    serverRequest<{ record: CompendiumRecord }>('/compendium/custom', {
      method: 'POST',
      body: body(payload),
    }).then(async (data) => {
      await ensureCustomCompendium(true);
      return data.record;
    }),
  updateCustomRecord: (id: string, payload: CustomCompendiumInput): Promise<CompendiumRecord> =>
    serverRequest<{ record: CompendiumRecord }>(`/compendium/custom/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: body(payload),
    }).then(async (data) => {
      await ensureCustomCompendium(true);
      return data.record;
    }),
  deleteCustomRecord: (id: string): Promise<{ ok: true }> =>
    serverRequest<{ ok: true }>(`/compendium/custom/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }).then(async (data) => {
      await ensureCustomCompendium(true);
      return data;
    }),
  saveCompendiumOverride: (
    category: string,
    recordId: string,
    payload: CompendiumOverrideInput,
  ): Promise<CompendiumRecord> =>
    serverRequest<{ override: CompendiumOverride | null }>(
      `/compendium/overrides/${encodeURIComponent(category)}/${encodeURIComponent(recordId)}`,
      { method: 'PUT', body: body(payload) },
    ).then(async (data) => {
      await ensureCustomCompendium(true);
      if (!data.override) return localCompendium.record(category, recordId);
      return localCompendium.record(category, recordId);
    }),
  deleteCompendiumOverride: (category: string, recordId: string): Promise<CompendiumRecord> =>
    serverRequest<{ ok: true }>(
      `/compendium/overrides/${encodeURIComponent(category)}/${encodeURIComponent(recordId)}`,
      { method: 'DELETE' },
    ).then(async () => {
      await ensureCustomCompendium(true);
      return localCompendium.record(category, recordId);
    }),

  files: (): Promise<import('./types').UserFilesData> => request('/files'),
  uploadFile: async (blob: Blob, name: string): Promise<import('./types').UserFile> => {
    if (serverMissing()) throw new ApiError(translate('Не указан адрес сервера.'), OFFLINE_STATUS);
    let response: Response;
    try {
      response = await fetch(`${baseUrl()}/files?name=${encodeURIComponent(name)}`, {
        method: 'POST',
        credentials: isApp() ? 'omit' : 'same-origin',
        headers: { ...headersFor(false), 'Content-Type': 'application/octet-stream' },
        body: blob,
      });
    } catch {
      throw new ApiError(translate('Нет связи с сервером. Проверьте Wi-Fi и адрес сервера.'), OFFLINE_STATUS);
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new ApiError(data?.error || `Не удалось загрузить файл (${response.status})`, response.status);
    return data.file;
  },
  downloadFile: async (id: string): Promise<Blob> => {
    if (serverMissing()) throw new ApiError(translate('Не указан адрес сервера.'), OFFLINE_STATUS);
    let response: Response;
    try {
      response = await fetch(`${baseUrl()}/files/${encodeURIComponent(id)}/download`, {
        credentials: isApp() ? 'omit' : 'same-origin',
        headers: headersFor(false),
      });
    } catch {
      throw new ApiError(translate('Нет связи с сервером. Проверьте Wi-Fi и адрес сервера.'), OFFLINE_STATUS);
    }
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new ApiError(data?.error || `Не удалось скачать файл (${response.status})`, response.status);
    }
    return response.blob();
  },
  deleteFile: (id: string): Promise<{ ok: true }> =>
    request(`/files/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  roll: (formula: string, mode: RollMode = 'normal'): Promise<RollResult> => {
    if (isLocalMode()) {
      try {
        return Promise.resolve(rollFormula(formula, { mode }));
      } catch (caught) {
        return Promise.reject(new ApiError((caught as Error).message, 400));
      }
    }
    return request<{ roll: RollResult }>('/dice/roll', {
      method: 'POST',
      body: body({ formula, mode }),
    }).then((data) => data.roll);
  },
};
