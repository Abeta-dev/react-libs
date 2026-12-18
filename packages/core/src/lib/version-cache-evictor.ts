/**
 * @file version-cache-evictor.ts — Build/version-gated SPA storage & Cache API eviction.
 *
 * Pure RSC/Node-safe module with injectable storage, Cache API, and Service Worker
 * adapters so consumers can deterministically test cache invalidation on deploy bumps.
 */

export interface VersionCacheStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  keys?: (() => string[]) | undefined;
  readonly length?: number | undefined;
  key?: ((index: number) => string | null) | undefined;
}

export interface CacheStorageLike {
  keys(): Promise<string[]>;
  delete(cacheName: string): Promise<boolean>;
}

export interface ServiceWorkerRegistrationLike {
  unregister(): Promise<boolean>;
}

export interface ServiceWorkerContainerLike {
  getRegistrations(): Promise<ReadonlyArray<ServiceWorkerRegistrationLike>>;
}

export interface VersionCacheEvictorOptions {
  /** Current deployed build or semantic version string. */
  appVersion: string;
  /** Storage key storing the last seen app version (default: `"abeta:app-version"`). */
  storageKey?: string | undefined;
  /** Cache Storage name prefixes to evict when `appVersion` changes. */
  cachePrefixes?: ReadonlyArray<string> | undefined;
  /** When `true` and `cachePrefixes` is empty, evicts all Cache API entries on version change (default: `false`). */
  clearAllCaches?: boolean | undefined;
  /** Storage key prefixes to evict from `storage` on version change (never deletes `storageKey` itself). */
  storageKeyPrefixes?: ReadonlyArray<string> | undefined;
  /** Evict matching caches even when no previous version was stored (default: `false`). */
  evictOnInitialInstall?: boolean | undefined;
  /** Unregister active Service Workers on version change (default: `false`). */
  unregisterServiceWorkers?: boolean | undefined;
  /** Injectable storage adapter (defaults to `globalThis.localStorage`). */
  storage?: VersionCacheStorageLike | null | undefined;
  /** Injectable Cache Storage adapter (defaults to `globalThis.caches`). */
  caches?: CacheStorageLike | null | undefined;
  /** Injectable Service Worker container (defaults to `globalThis.navigator?.serviceWorker`). */
  serviceWorker?: ServiceWorkerContainerLike | null | undefined;
  /** Optional hook invoked after a version-triggered eviction completes. */
  onEvicted?: ((result: VersionCacheEvictionResult) => void) | undefined;
}

export type VersionCacheEvictionReason =
  | "version_changed"
  | "initial_install"
  | "unchanged"
  | "unavailable";

export interface VersionCacheEvictionResult {
  evicted: boolean;
  previousVersion: string | null;
  currentVersion: string;
  deletedCaches: string[];
  deletedStorageKeys: string[];
  unregisteredWorkers: number;
  reason: VersionCacheEvictionReason;
}

export interface VersionCacheEvictor {
  checkAndEvict: () => Promise<VersionCacheEvictionResult>;
  evictNow: (nextVersion?: string) => Promise<VersionCacheEvictionResult>;
  getStoredVersion: () => string | null;
}

interface CacheEvictionOutcome {
  deleted: string[];
  failed: boolean;
}

interface StorageEvictionOutcome {
  deleted: string[];
  failed: boolean;
}

interface SwUnregisterOutcome {
  count: number;
  failed: boolean;
}

function getDefaultLocalStorage(): VersionCacheStorageLike | null {
  try {
    if (typeof globalThis !== "undefined" && "localStorage" in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Storage disabled or restricted.
  }
  return null;
}

function getDefaultCacheStorage(): CacheStorageLike | null {
  try {
    if (typeof globalThis !== "undefined" && "caches" in globalThis && globalThis.caches) {
      return globalThis.caches;
    }
  } catch {
    // Non-secure context or Node runtime.
  }
  return null;
}

function getDefaultServiceWorker(): ServiceWorkerContainerLike | null {
  try {
    if (
      typeof globalThis !== "undefined" &&
      "navigator" in globalThis &&
      globalThis.navigator &&
      "serviceWorker" in globalThis.navigator &&
      globalThis.navigator.serviceWorker
    ) {
      return globalThis.navigator.serviceWorker;
    }
  } catch {
    // Unavailable.
  }
  return null;
}

function listStorageKeys(storage: VersionCacheStorageLike): { keys: string[]; failed: boolean } {
  try {
    if (typeof storage.keys === "function") {
      return { keys: storage.keys(), failed: false };
    }
    if (typeof storage.length === "number" && typeof storage.key === "function") {
      const result: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i);
        if (typeof k === "string") {
          result.push(k);
        }
      }
      return { keys: result, failed: false };
    }
  } catch {
    return { keys: [], failed: true };
  }
  return { keys: [], failed: false };
}

function matchesAnyPrefix(value: string, prefixes: ReadonlyArray<string>): boolean {
  return prefixes.some((prefix) => prefix.length > 0 && value.startsWith(prefix));
}

async function performCacheEviction(
  cacheStorage: CacheStorageLike | null,
  cachePrefixes: ReadonlyArray<string>,
  clearAllCaches: boolean
): Promise<CacheEvictionOutcome> {
  if (!cacheStorage) return { deleted: [], failed: false };
  const shouldMatchAll = clearAllCaches && cachePrefixes.length === 0;
  if (!shouldMatchAll && cachePrefixes.length === 0) return { deleted: [], failed: false };

  let names: string[];
  try {
    names = await cacheStorage.keys();
  } catch {
    return { deleted: [], failed: true };
  }

  const deleted: string[] = [];
  let failed = false;
  for (const name of names) {
    if (!shouldMatchAll && !matchesAnyPrefix(name, cachePrefixes)) continue;
    try {
      const ok = await cacheStorage.delete(name);
      if (ok) {
        deleted.push(name);
      } else {
        failed = true;
      }
    } catch {
      failed = true;
    }
  }
  return { deleted, failed };
}

function performStorageEviction(
  storage: VersionCacheStorageLike | null,
  storageKey: string,
  prefixes: ReadonlyArray<string>
): StorageEvictionOutcome {
  if (!storage || prefixes.length === 0) return { deleted: [], failed: false };
  const listed = listStorageKeys(storage);
  const deleted: string[] = [];
  let failed = listed.failed;
  for (const key of listed.keys) {
    if (key === storageKey || !matchesAnyPrefix(key, prefixes)) continue;
    try {
      storage.removeItem(key);
      deleted.push(key);
    } catch {
      failed = true;
    }
  }
  return { deleted, failed };
}

async function unregisterWorkers(
  sw: ServiceWorkerContainerLike | null,
  enabled: boolean
): Promise<SwUnregisterOutcome> {
  if (!sw || !enabled) return { count: 0, failed: false };
  let regs: ReadonlyArray<ServiceWorkerRegistrationLike>;
  try {
    regs = await sw.getRegistrations();
  } catch {
    return { count: 0, failed: true };
  }

  let count = 0;
  let failed = false;
  for (const reg of regs) {
    try {
      const ok = await reg.unregister();
      if (ok) count += 1;
      else failed = true;
    } catch {
      failed = true;
    }
  }
  return { count, failed };
}

function makeNoopEvictionResult(
  previousVersion: string | null,
  currentVersion: string,
  reason: VersionCacheEvictionReason
): VersionCacheEvictionResult {
  return {
    evicted: false,
    previousVersion,
    currentVersion,
    deletedCaches: [],
    deletedStorageKeys: [],
    unregisteredWorkers: 0,
    reason,
  };
}

function readStoredVersionSafe(
  storage: VersionCacheStorageLike | null,
  key: string
): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function persistVersionSafe(
  storage: VersionCacheStorageLike | null,
  key: string,
  version: string
): void {
  if (!storage) return;
  try {
    storage.setItem(key, version);
  } catch {
    // Ignore quota/private-mode storage write failures.
  }
}

function createOperationQueue() {
  let activeKey: string | null = null;
  let activePromise: Promise<VersionCacheEvictionResult> | null = null;
  let queuedKey: string | null = null;
  let queuedPromise: Promise<VersionCacheEvictionResult> | null = null;
  let tail: Promise<unknown> = Promise.resolve();

  return (
    opKey: string,
    task: () => Promise<VersionCacheEvictionResult>
  ): Promise<VersionCacheEvictionResult> => {
    if (queuedPromise === null && activeKey === opKey && activePromise !== null) {
      return activePromise;
    }
    if (queuedPromise !== null && queuedKey === opKey) {
      return queuedPromise;
    }

    const waitFor = tail;
    const isIdle = activePromise === null;
    const opPromise = waitFor
      .catch(() => undefined)
      .then(() => {
        activeKey = opKey;
        activePromise = opPromise;
        if (queuedPromise === opPromise) {
          queuedKey = null;
          queuedPromise = null;
        }
        return task();
      })
      .finally(() => {
        if (activePromise === opPromise) {
          activeKey = null;
          activePromise = null;
        }
        if (queuedPromise === opPromise) {
          queuedKey = null;
          queuedPromise = null;
        }
      });

    tail = opPromise;
    if (isIdle) {
      activeKey = opKey;
      activePromise = opPromise;
    } else {
      queuedKey = opKey;
      queuedPromise = opPromise;
    }
    return opPromise;
  };
}

/**
 * Creates a version-gated cache evictor that compares a persisted build/version key
 * against `appVersion` and clears consumer-specified Cache Storage prefixes, storage
 * key prefixes, and (optionally) Service Workers when a new version is detected.
 */
export function createVersionCacheEvictor(
  options: VersionCacheEvictorOptions
): VersionCacheEvictor {
  const storageKey = options.storageKey ?? "abeta:app-version";
  const cachePrefixes = options.cachePrefixes ?? [];
  const storageKeyPrefixes = options.storageKeyPrefixes ?? [];
  const clearAllCaches = Boolean(options.clearAllCaches);
  const evictOnInitialInstall = Boolean(options.evictOnInitialInstall);
  const shouldUnregisterSw = Boolean(options.unregisterServiceWorkers);

  const resolveStorage = (): VersionCacheStorageLike | null =>
    options.storage !== undefined ? options.storage : getDefaultLocalStorage();
  const resolveCaches = (): CacheStorageLike | null =>
    options.caches !== undefined ? options.caches : getDefaultCacheStorage();
  const resolveSw = (): ServiceWorkerContainerLike | null =>
    options.serviceWorker !== undefined ? options.serviceWorker : getDefaultServiceWorker();

  const getStoredVersion = (): string | null =>
    readStoredVersionSafe(resolveStorage(), storageKey);

  const enqueueOp = createOperationQueue();

  const performEviction = async (nextVersion?: string): Promise<VersionCacheEvictionResult> => {
    const targetVersion = (nextVersion ?? options.appVersion).trim();
    const storage = resolveStorage();
    const previousVersion = readStoredVersionSafe(storage, storageKey);
    const cacheRes = await performCacheEviction(resolveCaches(), cachePrefixes, clearAllCaches);
    const storageRes = performStorageEviction(storage, storageKey, storageKeyPrefixes);
    const swRes = await unregisterWorkers(resolveSw(), shouldUnregisterSw);

    if (targetVersion && !cacheRes.failed && !storageRes.failed && !swRes.failed) {
      persistVersionSafe(storage, storageKey, targetVersion);
    }

    const result: VersionCacheEvictionResult = {
      evicted: true,
      previousVersion,
      currentVersion: targetVersion,
      deletedCaches: cacheRes.deleted,
      deletedStorageKeys: storageRes.deleted,
      unregisteredWorkers: swRes.count,
      reason: previousVersion === null ? "initial_install" : "version_changed",
    };
    options.onEvicted?.(result);
    return result;
  };

  const evictNow = (nextVersion?: string): Promise<VersionCacheEvictionResult> => {
    const targetVersion = (nextVersion ?? options.appVersion).trim();
    return enqueueOp(`evict:${targetVersion}`, () => performEviction(nextVersion));
  };

  const checkAndEvict = (): Promise<VersionCacheEvictionResult> => {
    const targetVersion = options.appVersion.trim();
    return enqueueOp(`check:${targetVersion}`, async () => {
      const storage = resolveStorage();
      if (!targetVersion || !storage) {
        return makeNoopEvictionResult(null, targetVersion, "unavailable");
      }
      const previousVersion = readStoredVersionSafe(storage, storageKey);
      if (previousVersion === targetVersion) {
        return makeNoopEvictionResult(previousVersion, targetVersion, "unchanged");
      }
      if (previousVersion === null && !evictOnInitialInstall) {
        persistVersionSafe(storage, storageKey, targetVersion);
        return makeNoopEvictionResult(null, targetVersion, "initial_install");
      }
      return performEviction(targetVersion);
    });
  };

  return { checkAndEvict, evictNow, getStoredVersion };
}
