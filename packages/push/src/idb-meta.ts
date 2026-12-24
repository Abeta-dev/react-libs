import {
  ensureTrailingSlash,
  extractSafeHttpPathname,
  getSafeLocationBaseHref,
  hasPushControlChars,
  isPushPlatform,
  PUSH_SENTINEL_DEVICE_ID,
  PUSH_SENTINEL_ORIGIN,
  PUSH_URL_SCHEME_RE,
  stripTrailingSlashes,
} from './scope-url';
import type { PushPlatform } from './types';

export { hasPushControlChars };

export interface PushDeviceMeta {
  deviceId: string;
  platform: PushPlatform;
  /** Non-secret VAPID application server public key for background SW `pushsubscriptionchange` re-subscribe. */
  vapidPublicKey?: string | undefined;
  /** Non-secret API origin (e.g. `"https://api.example.com"`) for background SW receipt/sync fallback. */
  apiOrigin?: string | undefined;
  /**
   * Non-secret BFF API base URL preserving any subpath prefix (e.g.
   * `"https://app.example.com/api/admin"` or `"/api/admin"`). Takes precedence over
   * bare `apiOrigin` when resolving default background SW endpoints.
   */
  apiBaseUrl?: string | undefined;
}

const DB_NAME = 'abeta_push_meta';
const STORE_NAME = 'meta';
const LEGACY_RECORD_KEY = 'device';
const RECORD_KEY_PREFIX = 'device:';
const IDB_META_TIMEOUT_MS = 1_500;

const HTTP_HIERARCHICAL_PREFIX_RE = /^https?:\/\//i;
const IPV6_HOST_RE = /^\[[0-9a-f:.]+\]$/;
const HOST_LABEL_RE = /^[a-z0-9-]+$/i;
const DIGITS_ONLY_RE = /^\d+$/;

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]' || lower === '::1';
}

function findAuthorityEnd(value: string, start: number): number {
  for (let i = start; i < value.length; i += 1) {
    const ch = value.charCodeAt(i);
    if (ch === 47 || ch === 63 || ch === 35) {
      return i;
    }
  }
  return value.length;
}

function hasValidRawPort(portText: string): boolean {
  if (!portText || !DIGITS_ONLY_RE.test(portText)) return false;
  const portNum = Number(portText);
  return Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535;
}

function hasValidRawAuthority(authority: string): boolean {
  if (!authority || authority.includes('@')) return false;
  if (authority.startsWith('[')) {
    const closeBracket = authority.indexOf(']');
    if (closeBracket === -1) return false;
    const rest = authority.slice(closeBracket + 1);
    if (!rest) return true;
    return rest.startsWith(':') && hasValidRawPort(rest.slice(1));
  }
  const colonIdx = authority.indexOf(':');
  if (colonIdx === -1) return true;
  if (colonIdx === 0 || authority.indexOf(':', colonIdx + 1) !== -1) return false;
  return hasValidRawPort(authority.slice(colonIdx + 1));
}

function isValidPushHostname(hostname: string): boolean {
  if (!hostname || hostname.length > 253) return false;
  if (hostname.startsWith('[')) {
    return IPV6_HOST_RE.test(hostname);
  }
  if (hostname.startsWith('.') || hostname.endsWith('.') || hostname.includes('..')) {
    return false;
  }
  for (const label of hostname.split('.')) {
    if (
      !label ||
      label.length > 63 ||
      label.startsWith('-') ||
      label.endsWith('-') ||
      !HOST_LABEL_RE.test(label)
    ) {
      return false;
    }
  }
  return true;
}

function normalizeOptionalNonEmpty(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || hasPushControlChars(raw)) return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function validateSafePushHttpsUrl(raw: unknown): string | undefined {
  const trimmed = normalizeOptionalNonEmpty(raw);
  if (!trimmed || trimmed.includes('\\')) return undefined;
  const schemeMatch = HTTP_HIERARCHICAL_PREFIX_RE.exec(trimmed);
  if (!schemeMatch) return undefined;
  const start = schemeMatch[0].length;
  const authority = trimmed.slice(start, findAuthorityEnd(trimmed, start));
  if (!hasValidRawAuthority(authority)) return undefined;
  try {
    const parsed = new URL(trimmed);
    const allowedProtocol =
      parsed.protocol === 'https:' ||
      (parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname));
    if (
      !allowedProtocol ||
      parsed.username ||
      parsed.password ||
      parsed.port === '0' ||
      parsed.origin === 'null' ||
      !isValidPushHostname(parsed.hostname)
    ) {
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

export function normalizePushApiBaseUrl(raw: unknown): string | undefined {
  const trimmed = normalizeOptionalNonEmpty(raw);
  if (!trimmed || trimmed.includes('\\') || trimmed.includes('?') || trimmed.includes('#')) {
    return undefined;
  }
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) return undefined;
    const pathname = extractSafeHttpPathname(trimmed);
    if (!pathname) return undefined;
    const clean = stripTrailingSlashes(pathname);
    return clean.length > 0 ? clean : undefined;
  }
  const safeHref = validateSafePushHttpsUrl(trimmed);
  if (!safeHref) return undefined;
  try {
    const parsed = new URL(safeHref);
    if (parsed.search || parsed.hash || parsed.pathname.startsWith('//')) return undefined;
    const cleanPath = stripTrailingSlashes(parsed.pathname);
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return undefined;
  }
}

/**
 * Normalizes a Service Worker scope (e.g. `'/admin'`, `'/admin/'`, `'https://app.test/admin/'`,
 * `'./admin/'`, or `undefined`) into a canonical trailing-slash pathname (`'/'` or `'/admin/'`)
 * used to partition IndexedDB metadata keys per app scope.
 */
export function normalizePushMetaScopePath(scopePath?: string): string {
  if (typeof scopePath !== 'string' || hasPushControlChars(scopePath)) {
    return '/';
  }
  const trimmed = scopePath.trim();
  if (!trimmed || trimmed.includes('\\') || trimmed.startsWith('//')) {
    return '/';
  }
  if (trimmed.startsWith('/') || PUSH_URL_SCHEME_RE.test(trimmed)) {
    const pathname = extractSafeHttpPathname(trimmed);
    return pathname ? ensureTrailingSlash(pathname) : '/';
  }
  try {
    const parsed = new URL(trimmed, getSafeLocationBaseHref() ?? `${PUSH_SENTINEL_ORIGIN}/`);
    if (parsed.pathname.startsWith('/') && !parsed.pathname.startsWith('//')) {
      return ensureTrailingSlash(parsed.pathname);
    }
  } catch {
    // Fall back to root scope.
  }
  return '/';
}

export function getPushMetaRecordKey(scopePath?: string): string {
  return `${RECORD_KEY_PREFIX}${normalizePushMetaScopePath(scopePath)}`;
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

function parseStoredDeviceMeta(raw: unknown): PushDeviceMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as {
    deviceId?: unknown;
    platform?: unknown;
    vapidPublicKey?: unknown;
    apiOrigin?: unknown;
    apiBaseUrl?: unknown;
  };
  const deviceId = normalizeOptionalNonEmpty(rec.deviceId);
  if (!deviceId || deviceId === PUSH_SENTINEL_DEVICE_ID || !isPushPlatform(rec.platform)) {
    return null;
  }
  const vapidPublicKey = normalizeOptionalNonEmpty(rec.vapidPublicKey);
  const apiBaseUrl = normalizePushApiBaseUrl(rec.apiBaseUrl);
  const apiOrigin =
    normalizePushApiOrigin(rec.apiOrigin) ??
    (apiBaseUrl ? normalizePushApiOrigin(apiBaseUrl) : undefined);
  return {
    deviceId,
    platform: rec.platform,
    ...(vapidPublicKey ? { vapidPublicKey } : {}),
    ...(apiOrigin ? { apiOrigin } : {}),
    ...(apiBaseUrl ? { apiBaseUrl } : {}),
  };
}

/**
 * Persists the client's real `deviceId`, `platform`, and optional non-secret
 * `vapidPublicKey` / `apiOrigin` / `apiBaseUrl` in IndexedDB partitioned by
 * normalized `scopePath` (`device:${scopePath}`) so same-origin apps (e.g. `/`
 * and `/admin/`) never overwrite or wipe each other's metadata.
 */
export async function persistPushDeviceMeta(
  meta: PushDeviceMeta,
  explicitIdb?: IDBFactory | null,
  scopePath?: string,
): Promise<void> {
  const idb = resolveIndexedDB(explicitIdb);
  const deviceId = normalizeOptionalNonEmpty(meta.deviceId);
  if (!idb || !deviceId || deviceId === PUSH_SENTINEL_DEVICE_ID) return;
  const recordKey = getPushMetaRecordKey(scopePath);
  const vapidPublicKey = normalizeOptionalNonEmpty(meta.vapidPublicKey);
  const apiBaseUrl = normalizePushApiBaseUrl(meta.apiBaseUrl);
  const apiOrigin =
    normalizePushApiOrigin(meta.apiOrigin) ??
    (apiBaseUrl ? normalizePushApiOrigin(apiBaseUrl) : undefined);
  const payload: PushDeviceMeta = {
    deviceId,
    platform: meta.platform,
    ...(vapidPublicKey ? { vapidPublicKey } : {}),
    ...(apiOrigin ? { apiOrigin } : {}),
    ...(apiBaseUrl ? { apiBaseUrl } : {}),
  };
  const deadline = Date.now() + IDB_META_TIMEOUT_MS;
  let db: IDBDatabase | null = null;
  try {
    db = await openPushMetaDb(idb, IDB_META_TIMEOUT_MS);
    const activeDb = db;
    await runBoundedIdbTx<void>(Math.max(0, deadline - Date.now()), (resolve, reject) => {
      const tx = activeDb.transaction(STORE_NAME, 'readwrite');
      const req = tx.objectStore(STORE_NAME).put(payload, recordKey);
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
 * `apiOrigin` / `apiBaseUrl` from IndexedDB for `scopePath` (`device:${scopePath}`),
 * falling back to the legacy `'device'` key ONLY when `scopePath === '/'`.
 * Returns `null` when unavailable or unpopulated.
 */
export async function readPushDeviceMeta(
  explicitIdb?: IDBFactory | null,
  scopePath?: string,
): Promise<PushDeviceMeta | null> {
  const idb = resolveIndexedDB(explicitIdb);
  if (!idb) return null;
  const normalizedScope = normalizePushMetaScopePath(scopePath);
  const primaryKey = `${RECORD_KEY_PREFIX}${normalizedScope}`;
  const deadline = Date.now() + IDB_META_TIMEOUT_MS;
  let db: IDBDatabase | null = null;
  try {
    db = await openPushMetaDb(idb, IDB_META_TIMEOUT_MS);
    const activeDb = db;
    const raw = await runBoundedIdbTx<unknown>(
      Math.max(0, deadline - Date.now()),
      (resolve, reject) => {
        const tx = activeDb.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(primaryKey);
        req.onsuccess = () => {
          if (req.result !== undefined || normalizedScope !== '/') {
            resolve(req.result);
            return;
          }
          const legacyReq = store.get(LEGACY_RECORD_KEY);
          legacyReq.onsuccess = () => resolve(legacyReq.result);
          legacyReq.onerror = () =>
            reject(legacyReq.error ?? new Error('Failed to read legacy push metadata.'));
        };
        req.onerror = () => reject(req.error ?? new Error('Failed to read push metadata.'));
        tx.onerror = () => reject(tx.error ?? new Error('Push metadata read transaction failed.'));
        tx.onabort = () => reject(tx.error ?? new Error('Push metadata read transaction aborted.'));
      },
    );
    return parseStoredDeviceMeta(raw);
  } catch {
    return null;
  } finally {
    safeClosePushDb(db);
  }
}

/**
 * Clears the persisted push device metadata record for `scopePath` (`device:${scopePath}`)
 * from IndexedDB (and the legacy `'device'` record ONLY when `scopePath === '/'`).
 * Never touches sibling scopes and never throws in SSR, private mode, or restricted contexts.
 */
export async function clearPushDeviceMeta(
  explicitIdb?: IDBFactory | null,
  scopePath?: string,
): Promise<void> {
  const idb = resolveIndexedDB(explicitIdb);
  if (!idb) return;
  const normalizedScope = normalizePushMetaScopePath(scopePath);
  const primaryKey = `${RECORD_KEY_PREFIX}${normalizedScope}`;
  const deadline = Date.now() + IDB_META_TIMEOUT_MS;
  let db: IDBDatabase | null = null;
  try {
    db = await openPushMetaDb(idb, IDB_META_TIMEOUT_MS);
    if (!db.objectStoreNames.contains(STORE_NAME)) return;
    const activeDb = db;
    await runBoundedIdbTx<void>(Math.max(0, deadline - Date.now()), (resolve, reject) => {
      const tx = activeDb.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(primaryKey);
      req.onerror = () => reject(req.error ?? new Error('Failed to clear push metadata.'));
      if (normalizedScope === '/') {
        const legacyReq = store.delete(LEGACY_RECORD_KEY);
        legacyReq.onerror = () =>
          reject(legacyReq.error ?? new Error('Failed to clear legacy push metadata.'));
      }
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
