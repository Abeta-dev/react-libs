/**
 * @file sign-out-state-wiper.ts — Deterministic browser & in-memory state wiper for sign-out.
 *
 * Pure RSC/Node-safe module (zero React, zero DOM assumptions). Deterministically wipes
 * allowlisted `localStorage` and `sessionStorage` keys/prefixes (with `preserveKeys` guards),
 * deletes specified IndexedDB databases with a bounded timeout so hung or blocked handles
 * never stall sign-out, clears matching Cache Storage prefixes, and runs in-memory reset hooks.
 */

import { readGlobalProp } from "./header-store-utils";
import type {
  CacheStorageLike,
  VersionCacheStorageLike,
} from "./version-cache-evictor";

export interface SignOutStorageWipeSpec {
  /** Exact storage keys to remove if present. */
  keys?: ReadonlyArray<string> | undefined;
  /** Storage key prefixes to remove (all keys matching any non-empty prefix). */
  prefixes?: ReadonlyArray<string> | undefined;
  /** Exact keys to preserve even if matched by `prefixes` or `keys` (e.g. reload-loop guards). */
  preserveKeys?: ReadonlyArray<string> | undefined;
}

export interface SignOutIDBRequestLike {
  onsuccess: ((this: never, event: never) => unknown) | null;
  onerror: ((this: never, event: never) => unknown) | null;
  onblocked?: ((this: never, event: never) => unknown) | null | undefined;
  readonly error?: unknown;
}

export interface SignOutIDBObjectStoreLike {
  clear(): SignOutIDBRequestLike;
}

export interface SignOutIDBTransactionLike {
  objectStore(name: string): SignOutIDBObjectStoreLike;
  oncomplete: ((this: never, event: never) => unknown) | null;
  onerror: ((this: never, event: never) => unknown) | null;
  onabort: ((this: never, event: never) => unknown) | null;
  readonly error?: unknown;
}

export interface SignOutIDBObjectStoreNamesLike {
  contains(name: string): boolean;
}

export interface SignOutIDBDatabaseLike {
  readonly objectStoreNames: SignOutIDBObjectStoreNamesLike;
  transaction(
    storeNames: string | string[],
    mode?: "readonly" | "readwrite"
  ): SignOutIDBTransactionLike;
  close(): void;
}

export interface SignOutIDBOpenRequestLike extends SignOutIDBRequestLike {
  readonly result: SignOutIDBDatabaseLike;
}

export interface SignOutIDBFactoryLike {
  deleteDatabase(name: string): SignOutIDBRequestLike;
  open?(name: string): SignOutIDBOpenRequestLike;
}

export type SignOutWipeCallback = () => void | Promise<void>;

export type SignOutIndexedDBStatus =
  | "deleted"
  | "cleared_open_stores"
  | "timed_out"
  | "blocked"
  | "error"
  | "unavailable";

export interface SignOutIndexedDBOutcome {
  name: string;
  status: SignOutIndexedDBStatus;
  /** Object stores cleared via `clearOpenStoresOnBlocked` fallback when deletion was blocked or timed out. */
  clearedStores?: string[] | undefined;
}

export type SignOutWipeStage =
  | "localStorage"
  | "sessionStorage"
  | "indexedDB"
  | "caches"
  | "onClear";

export interface SignOutWipeError {
  stage: SignOutWipeStage;
  target: string;
  message: string;
}

export interface SignOutWipeReport {
  /** `true` when every configured wipe stage finished cleanly without errors or timeouts. */
  completed: boolean;
  removedLocalStorageKeys: string[];
  removedSessionStorageKeys: string[];
  deletedCaches: string[];
  indexedDB: SignOutIndexedDBOutcome[];
  callbacksExecuted: number;
  errors: SignOutWipeError[];
}

export interface SignOutStateWiperOptions {
  /** Allowlisted keys and prefixes to wipe from `localStorage`. */
  localStorage?: SignOutStorageWipeSpec | undefined;
  /** Allowlisted keys and prefixes to wipe from `sessionStorage`. */
  sessionStorage?: SignOutStorageWipeSpec | undefined;
  /** Exact IndexedDB database names to delete on sign-out. */
  indexedDBDatabases?: ReadonlyArray<string> | undefined;
  /**
   * Optional per-database object store names to clear via a `'readwrite'` transaction when
   * `indexedDB.deleteDatabase(dbName)` is `"blocked"` or `"timed_out"`. Prevents stale data
   * from surviving sign-out when another open handle prevents full database deletion.
   */
  clearOpenStoresOnBlocked?: Readonly<Record<string, readonly string[]>> | undefined;
  /** Bounded timeout in ms per IndexedDB deletion so blocked/hung handles never stall sign-out (default: `1_500`). */
  indexedDBTimeoutMs?: number | undefined;
  /** Cache Storage name prefixes to clear on sign-out. */
  cachePrefixes?: ReadonlyArray<string> | undefined;
  /** Bounded timeout in ms for Cache Storage cleanup (default: `1_500`). */
  cacheTimeoutMs?: number | undefined;
  /** Optional in-memory reset callback(s) executed on every wipe. */
  onClear?: SignOutWipeCallback | ReadonlyArray<SignOutWipeCallback> | undefined;
  /** Injectable `localStorage` adapter (defaults to `globalThis.localStorage`). */
  localStorageAdapter?: VersionCacheStorageLike | null | undefined;
  /** Injectable `sessionStorage` adapter (defaults to `globalThis.sessionStorage`). */
  sessionStorageAdapter?: VersionCacheStorageLike | null | undefined;
  /** Injectable `indexedDB` factory (defaults to `globalThis.indexedDB`). */
  indexedDB?: SignOutIDBFactoryLike | null | undefined;
  /** Injectable Cache Storage adapter (defaults to `globalThis.caches`). */
  caches?: CacheStorageLike | null | undefined;
}

export interface SignOutStateWiper {
  /** Runs all configured storage, IndexedDB, Cache Storage, and callback wipes and resolves a structured report. */
  wipe: () => Promise<SignOutWipeReport>;
}

const DEFAULT_TIMEOUT_MS = 1_500;
const MAX_TIMEOUT_MS = 60_000;

function resolveTimeoutMs(raw: number | undefined): number {
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) {
    return Math.min(Math.floor(raw), MAX_TIMEOUT_MS);
  }
  return DEFAULT_TIMEOUT_MS;
}

function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err.length > 0) return err;
  return "Operation failed";
}

function snapshotKeys(storage: VersionCacheStorageLike): string[] {
  if (typeof storage.keys === "function") return [...storage.keys()];
  const out: string[] = [];
  if (typeof storage.length === "number" && typeof storage.key === "function") {
    const len = storage.length;
    for (let idx = 0; idx < len; idx += 1) {
      const key = storage.key(idx);
      if (typeof key === "string") out.push(key);
    }
  }
  return out;
}

function collectPrefixTargets(
  stage: "localStorage" | "sessionStorage",
  storage: VersionCacheStorageLike,
  prefixes: ReadonlyArray<string>,
  preserve: ReadonlySet<string>,
  targets: Set<string>,
  errors: SignOutWipeError[]
): void {
  if (prefixes.length === 0) return;
  try {
    for (const key of snapshotKeys(storage)) {
      if (!preserve.has(key) && prefixes.some((p) => key.startsWith(p))) {
        targets.add(key);
      }
    }
  } catch (err) {
    errors.push({ stage, target: "*", message: errorMessage(err) });
  }
}

function wipeStorage(
  stage: "localStorage" | "sessionStorage",
  storage: VersionCacheStorageLike | null,
  spec: SignOutStorageWipeSpec | undefined,
  errors: SignOutWipeError[]
): string[] {
  if (!storage || !spec) return [];
  const preserve = new Set(spec.preserveKeys ?? []);
  const prefixes = (spec.prefixes ?? []).filter((p) => p.length > 0);
  const explicitKeys = (spec.keys ?? []).filter((k) => k.length > 0 && !preserve.has(k));
  const targets = new Set<string>();

  collectPrefixTargets(stage, storage, prefixes, preserve, targets, errors);
  for (const key of explicitKeys) {
    try {
      if (storage.getItem(key) !== null) targets.add(key);
    } catch (err) {
      errors.push({ stage, target: key, message: errorMessage(err) });
    }
  }

  const removed: string[] = [];
  for (const key of Array.from(targets).sort()) {
    try {
      storage.removeItem(key);
      removed.push(key);
    } catch (err) {
      errors.push({ stage, target: key, message: errorMessage(err) });
    }
  }
  return removed;
}

function safeCloseDatabase(db: SignOutIDBDatabaseLike | null | undefined): void {
  if (!db) return;
  try {
    db.close();
  } catch {
    // Ignore close errors on mocked or already-closed IDB handles.
  }
}

function detachIdbRequest(req: SignOutIDBRequestLike | null): void {
  if (!req) return;
  try {
    req.onsuccess = null;
    req.onerror = null;
    req.onblocked = null;
  } catch {
    // Ignore handler-detachment failures on read-only mock requests.
  }
}

function detachIdbTransaction(tx: SignOutIDBTransactionLike | null): void {
  if (!tx) return;
  try {
    tx.oncomplete = null;
    tx.onerror = null;
    tx.onabort = null;
  } catch {
    // Ignore handler-detachment failures on read-only mock transactions.
  }
}

function resolveFallbackStores(
  map: ReadonlyMap<string, ReadonlyArray<string>>,
  name: string
): ReadonlyArray<string> | undefined {
  const stores = map.get(name);
  return stores && stores.length > 0 ? stores : undefined;
}

function clearOpenStoresInDatabase(
  db: SignOutIDBDatabaseLike,
  storeNames: ReadonlyArray<string>,
  onSuccess: (cleared: string[]) => void,
  onFailure: (err: unknown) => void,
  setActiveTx: (tx: SignOutIDBTransactionLike | null) => void
): void {
  const matching = storeNames.filter((storeName) => {
    try {
      return db.objectStoreNames.contains(storeName);
    } catch {
      return false;
    }
  });
  if (matching.length === 0) {
    onSuccess([]);
    return;
  }
  const tx = db.transaction(matching, "readwrite");
  setActiveTx(tx);
  tx.oncomplete = () => onSuccess(matching);
  tx.onerror = () => onFailure(tx.error ?? new Error("IndexedDB clear transaction failed"));
  tx.onabort = () => onFailure(tx.error ?? new Error("IndexedDB clear transaction aborted"));
  for (const storeName of matching) {
    tx.objectStore(storeName).clear();
  }
}

function clearOpenStoresFallback(
  idb: SignOutIDBFactoryLike,
  name: string,
  originalStatus: "blocked" | "timed_out",
  storeNames: ReadonlyArray<string>,
  timeoutMs: number,
  errors: SignOutWipeError[]
): Promise<SignOutIndexedDBOutcome> {
  if (typeof idb.open !== "function") {
    return Promise.resolve({ name, status: originalStatus });
  }
  const openFn = idb.open.bind(idb);
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let openReq: SignOutIDBOpenRequestLike | null = null;
    let openedDb: SignOutIDBDatabaseLike | null = null;
    let activeTx: SignOutIDBTransactionLike | null = null;

    const cleanupHandles = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      detachIdbTransaction(activeTx);
      activeTx = null;
      safeCloseDatabase(openedDb);
      openedDb = null;
    };

    const finishSuccess = (clearedStores: string[]) => {
      if (settled) return;
      settled = true;
      detachIdbRequest(openReq);
      openReq = null;
      cleanupHandles();
      resolve({ name, status: "cleared_open_stores", clearedStores });
    };

    const finishFailure = (err: unknown) => {
      if (settled) return;
      settled = true;
      const pendingReq = openReq;
      openReq = null;
      if (pendingReq) {
        detachIdbRequest(pendingReq);
        try {
          pendingReq.onsuccess = () => safeCloseDatabase(pendingReq.result);
        } catch {
          // Ignore handler reassignment failure on read-only mock requests.
        }
      }
      cleanupHandles();
      errors.push({ stage: "indexedDB", target: name, message: errorMessage(err) });
      resolve({ name, status: originalStatus });
    };

    timer = setTimeout(
      () => finishFailure(new Error("IndexedDB fallback store clear timed out")),
      timeoutMs
    );

    try {
      openReq = openFn(name);
      openReq.onerror = () => finishFailure(openReq?.error ?? new Error("Failed to open IndexedDB"));
      openReq.onblocked = () => finishFailure(new Error("IndexedDB open fallback was blocked"));
      openReq.onsuccess = () => {
        const db = openReq?.result;
        if (settled) {
          safeCloseDatabase(db);
          return;
        }
        if (!db) {
          finishFailure(new Error("IndexedDB open returned empty database handle"));
          return;
        }
        openedDb = db;
        try {
          clearOpenStoresInDatabase(
            db,
            storeNames,
            finishSuccess,
            finishFailure,
            (tx) => {
              activeTx = tx;
            }
          );
        } catch (err) {
          finishFailure(err);
        }
      };
    } catch (err) {
      finishFailure(err);
    }
  });
}

async function deleteSingleDatabase(
  idb: SignOutIDBFactoryLike | null,
  name: string,
  timeoutMs: number,
  fallbackStoreMap: ReadonlyMap<string, ReadonlyArray<string>>,
  errors: SignOutWipeError[]
): Promise<SignOutIndexedDBOutcome> {
  if (!idb) return { name, status: "unavailable" };
  const initialOutcome = await new Promise<SignOutIndexedDBOutcome>((resolve) => {
    let settled = false;
    let wasBlocked = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let req: SignOutIDBRequestLike | null = null;

    const finish = (status: SignOutIndexedDBStatus, err?: unknown) => {
      if (settled) return;
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      detachIdbRequest(req);
      req = null;
      if (status === "error") {
        errors.push({ stage: "indexedDB", target: name, message: errorMessage(err) });
      }
      resolve({ name, status });
    };

    timer = setTimeout(() => finish(wasBlocked ? "blocked" : "timed_out"), timeoutMs);
    try {
      req = idb.deleteDatabase(name);
      req.onsuccess = () => finish("deleted");
      req.onerror = () => finish("error", req?.error);
      req.onblocked = () => {
        wasBlocked = true;
      };
    } catch (err) {
      finish("error", err);
    }
  });

  if (initialOutcome.status === "blocked" || initialOutcome.status === "timed_out") {
    const fallbackStores = resolveFallbackStores(fallbackStoreMap, name);
    if (fallbackStores) {
      return clearOpenStoresFallback(
        idb,
        name,
        initialOutcome.status,
        fallbackStores,
        timeoutMs,
        errors
      );
    }
  }
  return initialOutcome;
}

async function wipeMatchingCaches(
  cacheStorage: CacheStorageLike | null,
  prefixes: ReadonlyArray<string>,
  timeoutMs: number,
  errors: SignOutWipeError[]
): Promise<string[]> {
  const activePrefixes = prefixes.filter((p) => p.length > 0);
  if (!cacheStorage || activePrefixes.length === 0) return [];

  let timer: ReturnType<typeof setTimeout> | null = null;
  let timedOut = false;
  const deleted: string[] = [];

  const clearWork = async (): Promise<string[]> => {
    let names: string[];
    try {
      names = await cacheStorage.keys();
    } catch (err) {
      if (!timedOut) {
        errors.push({ stage: "caches", target: "*", message: errorMessage(err) });
      }
      return [...deleted];
    }
    const matched = names.filter((n) => activePrefixes.some((p) => n.startsWith(p))).sort();
    for (const name of matched) {
      if (timedOut) break;
      try {
        const ok = await cacheStorage.delete(name);
        if (!timedOut && ok) deleted.push(name);
      } catch (err) {
        if (!timedOut) {
          errors.push({ stage: "caches", target: name, message: errorMessage(err) });
        }
      }
    }
    return [...deleted];
  };

  try {
    const workPromise = clearWork().catch(() => [...deleted]);
    const timeoutPromise = new Promise<string[]>((resolve) => {
      timer = setTimeout(() => {
        timedOut = true;
        errors.push({ stage: "caches", target: "*", message: "Cache wipe timed out" });
        resolve([...deleted]);
      }, timeoutMs);
    });
    return await Promise.race([workPromise, timeoutPromise]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

async function runClearCallbacks(
  callbacks: ReadonlyArray<SignOutWipeCallback>,
  errors: SignOutWipeError[]
): Promise<number> {
  let executed = 0;
  for (let i = 0; i < callbacks.length; i += 1) {
    const fn = callbacks.at(i);
    if (!fn) continue;
    try {
      await fn();
      executed += 1;
    } catch (err) {
      errors.push({ stage: "onClear", target: `callback[${i}]`, message: errorMessage(err) });
    }
  }
  return executed;
}

function buildFallbackStoreMap(
  raw: Readonly<Record<string, readonly string[]>> | undefined
): ReadonlyMap<string, ReadonlyArray<string>> {
  const map = new Map<string, ReadonlyArray<string>>();
  if (!raw) return map;
  for (const [dbName, stores] of Object.entries(raw)) {
    const trimmedDb = dbName.trim();
    if (!trimmedDb || !Array.isArray(stores)) continue;
    const cleanedStores = Array.from(
      new Set(stores.map((s) => (typeof s === "string" ? s.trim() : "")).filter(Boolean))
    );
    if (cleanedStores.length > 0) {
      map.set(trimmedDb, cleanedStores);
    }
  }
  return map;
}

async function executeWipeRun(
  options: SignOutStateWiperOptions,
  dbNames: ReadonlyArray<string>,
  fallbackStoreMap: ReadonlyMap<string, ReadonlyArray<string>>,
  callbacks: ReadonlyArray<SignOutWipeCallback>,
  idbTimeoutMs: number,
  cacheTimeoutMs: number
): Promise<SignOutWipeReport> {
  const errors: SignOutWipeError[] = [];
  const localAdapter =
    options.localStorageAdapter !== undefined
      ? options.localStorageAdapter
      : readGlobalProp<VersionCacheStorageLike>("localStorage");
  const sessionAdapter =
    options.sessionStorageAdapter !== undefined
      ? options.sessionStorageAdapter
      : readGlobalProp<VersionCacheStorageLike>("sessionStorage");
  const idbAdapter =
    options.indexedDB !== undefined
      ? options.indexedDB
      : readGlobalProp<SignOutIDBFactoryLike>("indexedDB");
  const cacheAdapter =
    options.caches !== undefined
      ? options.caches
      : readGlobalProp<CacheStorageLike>("caches");

  const removedLocalStorageKeys = wipeStorage("localStorage", localAdapter, options.localStorage, errors);
  const removedSessionStorageKeys = wipeStorage("sessionStorage", sessionAdapter, options.sessionStorage, errors);

  const [indexedDB, deletedCaches, callbacksExecuted] = await Promise.all([
    Promise.all(
      dbNames.map((name) =>
        deleteSingleDatabase(idbAdapter, name, idbTimeoutMs, fallbackStoreMap, errors)
      )
    ),
    wipeMatchingCaches(cacheAdapter, options.cachePrefixes ?? [], cacheTimeoutMs, errors),
    runClearCallbacks(callbacks, errors),
  ]);

  const idbClean = indexedDB.every(
    (entry) =>
      entry.status === "deleted" ||
      entry.status === "cleared_open_stores" ||
      entry.status === "unavailable"
  );

  return {
    completed: errors.length === 0 && idbClean,
    removedLocalStorageKeys,
    removedSessionStorageKeys,
    deletedCaches,
    indexedDB,
    callbacksExecuted,
    errors,
  };
}

/**
 * Creates a deterministic sign-out state wiper that clears allowlisted `localStorage`
 * and `sessionStorage` entries, deletes specified IndexedDB databases with a bounded
 * timeout (optionally falling back to clearing open object stores when blocked),
 * removes matching Cache Storage entries, and invokes in-memory reset hooks.
 */
export function createSignOutStateWiper(
  options: SignOutStateWiperOptions = {}
): SignOutStateWiper {
  const idbTimeoutMs = resolveTimeoutMs(options.indexedDBTimeoutMs);
  const cacheTimeoutMs = resolveTimeoutMs(options.cacheTimeoutMs);
  const dbNames = Array.from(
    new Set((options.indexedDBDatabases ?? []).map((n) => n.trim()).filter(Boolean))
  );
  const fallbackStoreMap = buildFallbackStoreMap(options.clearOpenStoresOnBlocked);
  const callbacks: ReadonlyArray<SignOutWipeCallback> =
    typeof options.onClear === "function" ? [options.onClear] : [...(options.onClear ?? [])];

  let activeWipe: Promise<SignOutWipeReport> | null = null;

  return {
    wipe: () => {
      if (activeWipe) return activeWipe;
      const promise = executeWipeRun(
        options,
        dbNames,
        fallbackStoreMap,
        callbacks,
        idbTimeoutMs,
        cacheTimeoutMs
      ).finally(() => {
        if (activeWipe === promise) activeWipe = null;
      });
      activeWipe = promise;
      return promise;
    },
  };
}
