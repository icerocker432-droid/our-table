/**
 * Small IndexedDB store for locally uploaded PNG dice skins.
 * Files never leave the device and are not part of the room state.
 */
const DB_NAME = 'ourtable-dice-textures';
const STORE = 'skins';
export const PNG_SKIN_MAX_BYTES = 4 * 1024 * 1024;

function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB open failed'));
  });
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openStore();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = action(tx.objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Texture store error'));
      tx.onerror = () => reject(tx.error || new Error('Texture store transaction failed'));
    });
  } finally {
    db.close();
  }
}

export function isPngFile(file: File): boolean {
  return (
    file.type === 'image/png' ||
    (!file.type && file.name.toLowerCase().endsWith('.png')) ||
    file.name.toLowerCase().endsWith('.png')
  );
}

export async function getCustomDiceTexture(sides: number): Promise<Blob | null> {
  try {
    const value = await run<Blob | undefined>('readonly', (store) => store.get(sides));
    return value instanceof Blob ? value : null;
  } catch {
    return null;
  }
}

export async function saveCustomDiceTexture(sides: number, file: File): Promise<void> {
  if (!isPngFile(file)) throw new Error('Подойдёт только PNG-файл');
  if (file.size > PNG_SKIN_MAX_BYTES) throw new Error('PNG-файл больше 4 МБ');
  await run('readwrite', (store) => store.put(file.slice(0, file.size, 'image/png'), sides));
}

export async function removeCustomDiceTexture(sides: number): Promise<void> {
  await run('readwrite', (store) => store.delete(sides));
}

export async function getCustomDiceTextureMap(): Promise<Record<number, Blob>> {
  try {
    const keys = await run<IDBValidKey[]>('readonly', (store) => store.getAllKeys());
    const values = await run<Blob[]>('readonly', (store) => store.getAll());
    return Object.fromEntries(keys.map((key, i) => [Number(key), values[i]]).filter(([, value]) => value instanceof Blob));
  } catch {
    return {};
  }
}
