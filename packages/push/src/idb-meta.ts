import type { PushPlatform } from './types';

export interface PushDeviceMeta {
  deviceId: string;
  platform: PushPlatform;
  /** Non-secret VAPID application server public key for background SW `pushsubscriptionchange` re-subscribe. */
  vapidPublicKey?: string | undefined;
  /** Non-secret API origin (e.g. `"https://api.example.com"`) for background SW receipt/sync fallback. */
  apiOrigin?: string | undefined;
}

const DB_NAME = 'abeta_push_meta';
const STORE_NAME = 'meta';
const RECORD_KEY = 'device';

function normalizeOptionalNonEmpty(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function normalizePushApiOrigin(raw: unknown): string | undefined {
  const trimmed = normalizeOptionalNonEmpty(raw);
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined;
    }
    if (parsed.username || parsed.password) {
      return undefined;
    }
    return parsed.origin;
  } catch {
    return undefined;
  }
}

function resolveIndexedDB(explicit?: IDBFactory | null): IDBFactory | null {
  if (explicit !== undefined) return explicit;
  try {
    if (typeof globalThis !== 'undefined' && 'indexedDB' in globalThis && globalThis.indexedDB) {
      return globalThis.indexedDB;
    }
  } catch {
    // Restricted storage context.
  }
  return null;
}

function openPushMetaDb(idb: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    try {
      const req = idb.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Failed to open push IndexedDB.'));
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

function isValidPlatform(raw: unknown): raw is PushPlatform {
  return (
    raw === 'web_desktop' ||
    raw === 'web_android' ||
    raw === 'web_ios_pwa' ||
    raw === 'android' ||
    raw === 'ios' ||
    raw === 'desktop'
  );
}

/**
 * Persists the client's real `deviceId`, `platform`, and optional non-secret
 * `vapidPublicKey` / `apiOrigin` in IndexedDB so the Service Worker
 * (`push`, `notificationclick`, `pushsubscriptionchange`) can report authentic
 * device identity and fall back when no Window client is open.
 */
export async function persistPushDeviceMeta(
  meta: PushDeviceMeta,
  explicitIdb?: IDBFactory | null,
): Promise<void> {
  const idb = resolveIndexedDB(explicitIdb);
  if (!idb || !meta.deviceId.trim()) return;
  const vapidPublicKey = normalizeOptionalNonEmpty(meta.vapidPublicKey);
  const apiOrigin = normalizePushApiOrigin(meta.apiOrigin);
  const payload: PushDeviceMeta = {
    deviceId: meta.deviceId.trim(),
    platform: meta.platform,
    ...(vapidPublicKey ? { vapidPublicKey } : {}),
    ...(apiOrigin ? { apiOrigin } : {}),
  };
  let db: IDBDatabase | null = null;
  try {
    db = await openPushMetaDb(idb);
    await new Promise<void>((resolve, reject) => {
      if (!db) {
        resolve();
        return;
      }
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(payload, RECORD_KEY);
      req.onerror = () => reject(req.error ?? new Error('Failed to write push metadata.'));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Push metadata transaction failed.'));
      tx.onabort = () => reject(tx.error ?? new Error('Push metadata transaction aborted.'));
    });
  } catch {
    // Gracefully degrade when IndexedDB is blocked in private mode or Node/SSR.
  } finally {
    try {
      db?.close();
    } catch {
      // Ignore close error.
    }
  }
}

/**
 * Reads the persisted `deviceId`, `platform`, and optional non-secret `vapidPublicKey` /
 * `apiOrigin` from IndexedDB inside a Window or Service Worker context.
 * Returns `null` when unavailable or unpopulated.
 */
export async function readPushDeviceMeta(
  explicitIdb?: IDBFactory | null,
): Promise<PushDeviceMeta | null> {
  const idb = resolveIndexedDB(explicitIdb);
  if (!idb) return null;
  let db: IDBDatabase | null = null;
  try {
    db = await openPushMetaDb(idb);
    const raw = await new Promise<unknown>((resolve, reject) => {
      if (!db) {
        resolve(null);
        return;
      }
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(RECORD_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Failed to read push metadata.'));
    });
    if (!raw || typeof raw !== 'object') return null;
    const rec = raw as {
      deviceId?: unknown;
      platform?: unknown;
      vapidPublicKey?: unknown;
      apiOrigin?: unknown;
    };
    if (typeof rec.deviceId !== 'string' || !rec.deviceId.trim() || !isValidPlatform(rec.platform)) {
      return null;
    }
    const vapidPublicKey = normalizeOptionalNonEmpty(rec.vapidPublicKey);
    const apiOrigin = normalizePushApiOrigin(rec.apiOrigin);
    return {
      deviceId: rec.deviceId.trim(),
      platform: rec.platform,
      ...(vapidPublicKey ? { vapidPublicKey } : {}),
      ...(apiOrigin ? { apiOrigin } : {}),
    };
  } catch {
    return null;
  } finally {
    try {
      db?.close();
    } catch {
      // Ignore close error.
    }
  }
}

/**
 * Clears the persisted push device metadata record from IndexedDB (e.g. during logout).
 * Never throws in SSR, private mode, or restricted storage contexts.
 */
export async function clearPushDeviceMeta(explicitIdb?: IDBFactory | null): Promise<void> {
  const idb = resolveIndexedDB(explicitIdb);
  if (!idb) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openPushMetaDb(idb);
    if (!db.objectStoreNames.contains(STORE_NAME)) return;
    await new Promise<void>((resolve, reject) => {
      if (!db) {
        resolve();
        return;
      }
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(RECORD_KEY);
      req.onerror = () => reject(req.error ?? new Error('Failed to clear push metadata.'));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Push metadata clear transaction failed.'));
      tx.onabort = () => reject(tx.error ?? new Error('Push metadata clear transaction aborted.'));
    });
  } catch {
    // Gracefully degrade when IndexedDB is unavailable or blocked.
  } finally {
    try {
      db?.close();
    } catch {
      // Ignore close error.
    }
  }
}
