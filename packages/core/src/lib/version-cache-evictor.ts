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

function listStorageKeys(storage: VersionCacheStorageLike): string[] {
  try {
    if (typeof storage.keys === "function") {
      return storage.keys();
    }
    if (typeof storage.length === "number" && typeof storage.key === "function") {
      const result: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i);
        if (typeof k === "string") {
          result.push(k);
        }
      }
      return result;
    }
  } catch {
    // Ignore restricted enumeration errors.
  }
  return [];
}

function matchesAnyPrefix(value: string, prefixes: ReadonlyArray<string>): boolean {
  return prefixes.some((prefix) => prefix.length > 0 && value.startsWith(prefix));
}

async function performCacheEviction(
  cacheStorage: CacheStorageLike | null,
  cachePrefixes: ReadonlyArray<string>,
  clearAllCaches: boolean
): Promise<string[]> {
  if (!cacheStorage) return [];
  const shouldMatchAll = clearAllCaches && cachePrefixes.length === 0;
  if (!shouldMatchAll && cachePrefixes.length === 0) return [];

  const deleted: string[] = [];
  try {
    const names = await cacheStorage.keys();
    for (const name of names) {
      if (shouldMatchAll || matchesAnyPrefix(name, cachePrefixes)) {
        const ok = await cacheStorage.delete(name);
        if (ok) {
          deleted.push(name);
        }
      }
    }
  } catch {
    // Swallow Cache API failures in restricted browser modes.
  }
  return deleted;
}

function performStorageEviction(
  storage: VersionCacheStorageLike | null,
  storageKey: string,
  prefixes: ReadonlyArray<string>
): string[] {
  if (!storage || prefixes.length === 0) return [];
  const deleted: string[] = [];
  for (const key of listStorageKeys(storage)) {
    if (key === storageKey) continue;
    if (matchesAnyPrefix(key, prefixes)) {
      try {
        storage.removeItem(key);
        deleted.push(key);
      } catch {
        // Ignore single-key removal failure.
      }
    }
  }
  return deleted;
}

async function unregisterWorkers(
  sw: ServiceWorkerContainerLike | null,
  enabled: boolean
): Promise<number> {
  if (!sw || !enabled) return 0;
  let count = 0;
  try {
    const regs = await sw.getRegistrations();
    for (const reg of regs) {
      const ok = await reg.unregister();
      if (ok) count += 1;
    }
  } catch {
    // Ignore SW errors.
  }
  return count;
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

  let inFlight: Promise<VersionCacheEvictionResult> | null = null;
  const runExclusive = (
    task: () => Promise<VersionCacheEvictionResult>
  ): Promise<VersionCacheEvictionResult> => {
    if (inFlight) return inFlight;
    const promise = task().finally(() => {
      if (inFlight === promise) inFlight = null;
    });
    inFlight = promise;
    return promise;
  };

  const performEviction = async (nextVersion?: string): Promise<VersionCacheEvictionResult> => {
    const targetVersion = (nextVersion ?? options.appVersion).trim();
    const storage = resolveStorage();
    const previousVersion = readStoredVersionSafe(storage, storageKey);
    const deletedCaches = await performCacheEviction(resolveCaches(), cachePrefixes, clearAllCaches);
    const deletedStorageKeys = performStorageEviction(storage, storageKey, storageKeyPrefixes);
    const unregisteredWorkers = await unregisterWorkers(resolveSw(), shouldUnregisterSw);

    if (targetVersion) {
      persistVersionSafe(storage, storageKey, targetVersion);
    }

    const result: VersionCacheEvictionResult = {
      evicted: true,
      previousVersion,
      currentVersion: targetVersion,
      deletedCaches,
      deletedStorageKeys,
      unregisteredWorkers,
      reason: previousVersion === null ? "initial_install" : "version_changed",
    };
    options.onEvicted?.(result);
    return result;
  };

  const evictNow = (nextVersion?: string): Promise<VersionCacheEvictionResult> =>
    runExclusive(() => performEviction(nextVersion));

  const checkAndEvict = (): Promise<VersionCacheEvictionResult> =>
    runExclusive(async () => {
      const targetVersion = options.appVersion.trim();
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

  return { checkAndEvict, evictNow, getStoredVersion };
}
