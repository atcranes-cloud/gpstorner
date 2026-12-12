import { createStore, get, set, del, clear, type UseStore } from 'idb-keyval';

/**
 * Local-only persistence (IndexedDB). Nothing here is ever sent to a server.
 * Falls back to memory when IndexedDB is unavailable (private mode in some browsers).
 */
export interface KV {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  del(key: string): Promise<void>;
  clear(): Promise<void>;
  readonly persistent: boolean;
}

export function createKV(db = 'gpstorner', storeName = 'kv'): KV {
  let store: UseStore | null = null;
  try {
    if (typeof indexedDB !== 'undefined') store = createStore(db, storeName);
  } catch { store = null; }
  if (!store) return memoryKV();
  const s = store;
  return {
    persistent: true,
    get: <T>(k: string) => get<T>(k, s),
    set: (k, v) => set(k, v, s),
    del: (k) => del(k, s),
    clear: () => clear(s),
  };
}

export function memoryKV(): KV {
  const m = new Map<string, unknown>();
  return {
    persistent: false,
    get: async <T>(k: string) => m.get(k) as T | undefined,
    set: async (k, v) => void m.set(k, structuredClone(v)),
    del: async (k) => void m.delete(k),
    clear: async () => m.clear(),
  };
}

export const KEYS = { places: 'places', routes: 'routes', history: 'history', schedules: 'schedules', scheduleLog: 'scheduleLog', settings: 'settings', searchHistory: 'searchHistory', devices: 'devices' } as const;
