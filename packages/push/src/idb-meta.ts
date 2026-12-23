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
const IDB_META_TIMEOUT_MS = 1_500;

export function hasPushControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]' || lower === '::1';
}

function normalizeOptionalNonEmpty(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || hasPushControlChars(raw)) return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function validateSafePushHttpsUrl(raw: unknown): string | undefined {
  const trimmed = normalizeOptionalNonEmpty(raw);
  if (!trimmed || trimmed.includes('\\')) return undefined;
  try {
    const parsed = new URL(trimmed);
    const allowedProtocol =
      parsed.protocol === 'https:' ||
      (parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname));
    if (!allowedProtocol || parsed.username || parsed.password || parsed.origin === 'null') {
      return undefined;
    }
    return parsed.href;
  } catch {
    return undefined;
  }
}

export function normalizePushApiOrigin(raw: unknown): string | undefined {
  const safeHref = validateSafePushHttpsUrl(raw);
  if (!safeHref) return undefined;
  try {
    const origin = new URL(safeHref).origin;
    return origin && origin !== 'null' ? origin : undefined;
  } catch {
    return undefined;
  }
}

function safeClosePushDb(db: IDBDatabase | null | undefined): void {
  if (!db) return;
  try {
    db.close();
  } catch {
    // Ignore close errors.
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

function openPushMetaDb(idb: IDBFactory, timeoutMs: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let req: IDBOpenDBRequest | null = null;
    const finish = (cb: () => void, isLateGuard: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (req && isLateGuard) {
        const pending = req;
        pending.onerror = null;
        pending.onblocked = null;
        pending.onsuccess = () => safeClosePushDb(pending.result);
      }
      cb();
    };
    const timer = setTimeout(
      () => finish(() => reject(new Error('Push IndexedDB open timed out.')), true),
      timeoutMs,
    );
    try {
      req = idb.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req?.result;
        if (db && !db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => {
        if (settled) {
          safeClosePushDb(req?.result);
          return;
        }
        finish(() => resolve(req!.result), false);
      };
      req.onerror = () =>
        finish(() => reject(req?.error ?? new Error('Failed to open push IndexedDB.')), false);
      req.onblocked = () =>
        finish(() => reject(new Error('Push IndexedDB open was blocked.')), true);
    } catch (err) {
      finish(() => reject(err instanceof Error ? err : new Error(String(err))), true);
    }
  });
}

function runBoundedIdbTx<T>(
  timeoutMs: number,
  executor: (resolve: (value: T) => void, reject: (err: Error) => void) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const finish = (cb: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cb();
    };
    const timer = setTimeout(
      () => finish(() => reject(new Error('Push IndexedDB transaction timed out.'))),
      timeoutMs,
    );
    try {
      executor(
        (value) => finish(() => resolve(value)),
        (err) => finish(() => reject(err)),
      );
    } catch (err) {
      finish(() => reject(err instanceof Error ? err : new Error(String(err))));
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
  const deadline = Date.now() + IDB_META_TIMEOUT_MS;
  let db: IDBDatabase | null = null;
  try {
    db = await openPushMetaDb(idb, IDB_META_TIMEOUT_MS);
    const activeDb = db;
    await runBoundedIdbTx<void>(Math.max(0, deadline - Date.now()), (resolve, reject) => {
      const tx = activeDb.transaction(STORE_NAME, 'readwrite');
      const req = tx.objectStore(STORE_NAME).put(payload, RECORD_KEY);
      req.onerror = () => reject(req.error ?? new Error('Failed to write push metadata.'));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Push metadata transaction failed.'));
      tx.onabort = () => reject(tx.error ?? new Error('Push metadata transaction aborted.'));
    });
  } catch {
    // Gracefully degrade when IndexedDB is blocked in private mode or Node/SSR.
  } finally {
    safeClosePushDb(db);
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
  const deadline = Date.now() + IDB_META_TIMEOUT_MS;
  let db: IDBDatabase | null = null;
  try {
    db = await openPushMetaDb(idb, IDB_META_TIMEOUT_MS);
    const activeDb = db;
    const raw = await runBoundedIdbTx<unknown>(
      Math.max(0, deadline - Date.now()),
      (resolve, reject) => {
        const tx = activeDb.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(RECORD_KEY);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('Failed to read push metadata.'));
        tx.onerror = () => reject(tx.error ?? new Error('Push metadata read transaction failed.'));
        tx.onabort = () => reject(tx.error ?? new Error('Push metadata read transaction aborted.'));
      },
    );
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
    safeClosePushDb(db);
  }
}

/**
 * Clears the persisted push device metadata record from IndexedDB (e.g. during logout).
 * Never throws in SSR, private mode, or restricted storage contexts.
 */
export async function clearPushDeviceMeta(explicitIdb?: IDBFactory | null): Promise<void> {
  const idb = resolveIndexedDB(explicitIdb);
  if (!idb) return;
  const deadline = Date.now() + IDB_META_TIMEOUT_MS;
  let db: IDBDatabase | null = null;
  try {
    db = await openPushMetaDb(idb, IDB_META_TIMEOUT_MS);
    if (!db.objectStoreNames.contains(STORE_NAME)) return;
    const activeDb = db;
    await runBoundedIdbTx<void>(Math.max(0, deadline - Date.now()), (resolve, reject) => {
      const tx = activeDb.transaction(STORE_NAME, 'readwrite');
      const req = tx.objectStore(STORE_NAME).delete(RECORD_KEY);
      req.onerror = () => reject(req.error ?? new Error('Failed to clear push metadata.'));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Push metadata clear transaction failed.'));
      tx.onabort = () => reject(tx.error ?? new Error('Push metadata clear transaction aborted.'));
    });
  } catch {
    // Gracefully degrade when IndexedDB is unavailable or blocked.
  } finally {
    safeClosePushDb(db);
  }
}
