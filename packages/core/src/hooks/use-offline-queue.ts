"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  classifyThrownOfflineError,
  normalizeOfflineOutcome,
} from "../lib/offline-retry-queue";

export interface BaseQueuedMutation {
  id: string;
  timestamp?: number | undefined;
  retryCount?: number | undefined;
  dedupeKey?: string | undefined;
}

/**
 * Outcome returned by `syncHandler`:
 * - `true` | `'ok'` | `{ status: 'ok' }`: succeeded -> remove from queue.
 * - `'drop'` | `{ status: 'drop', reason? }`: non-retryable client failure (e.g. HTTP 4xx) -> drop immediately.
 * - `false` | `'retry'` | `{ status: 'retry', error? }`: transient/5xx failure -> increment `retryCount` up to `maxRetries`.
 */
export type SyncOutcome =
  | boolean
  | "ok"
  | "retry"
  | "drop"
  | { status: "ok" }
  | { status: "retry"; error?: string | undefined }
  | { status: "drop"; reason?: string | undefined };

export interface OfflineQueueFlushResult {
  successCount: number;
  failedCount: number;
  retriedCount: number;
  droppedCount: number;
}

export type OfflineQueueDropReason = "non_retryable" | "max_retries" | "max_items";

export interface UseOfflineQueueOptions<T extends BaseQueuedMutation> {
  dbName?: string | undefined;
  storeName?: string | undefined;
  syncHandler?: ((item: T) => Promise<SyncOutcome> | SyncOutcome) | undefined;
  maxRetries?: number | undefined;
  /** Bounded FIFO capacity; oldest queued mutations are evicted when exceeded. */
  maxItems?: number | undefined;
  /** Optional deduplication key extractor; matching queued entries are replaced in place. */
  dedupeKey?: ((item: T) => string | undefined) | undefined;
  autoSyncOnOnline?: boolean | undefined;
  /** Invoked when local persistence fails (e.g. `QuotaExceededError`). */
  onStorageError?: ((error: Error) => void) | undefined;
  /** Invoked when a queued mutation is evicted (4xx non-retryable, maxRetries, or maxItems). */
  onItemDropped?: ((item: T, reason: OfflineQueueDropReason, detail?: string) => void) | undefined;
}

export interface OfflineQueueState<T extends BaseQueuedMutation> {
  isOnline: boolean;
  pendingCount: number;
  isSyncing: boolean;
  queue: T[];
  /** Most recent storage error (such as `QuotaExceededError`), or `null` when persistence is healthy. */
  storageError: Error | null;
  enqueue: (item: Omit<T, "timestamp" | "retryCount"> & Partial<BaseQueuedMutation>) => Promise<void>;
  remove: (id: string) => Promise<void>;
  clear: () => Promise<void>;
  flushQueue: () => Promise<OfflineQueueFlushResult>;
  syncQueue?: (() => Promise<OfflineQueueFlushResult>) | undefined;
}

function isIndexedDBAvailable(): boolean {
  try {
    return typeof window !== "undefined" && "indexedDB" in window && window.indexedDB !== null;
  } catch {
    return false;
  }
}

function openDB(dbName: string, storeName: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDBAvailable()) {
      return reject(new Error("IndexedDB unavailable"));
    }
    try {
      const req = window.indexedDB.open(dbName, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(storeName)) {
          db.createObjectStore(storeName, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Failed to open IndexedDB"));
    } catch (err) {
      reject(err);
    }
  });
}

function getLocalFallback<T>(key: string): T[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function setLocalFallback<T>(key: string, items: T[]): { persisted: boolean; error?: Error | undefined } {
  try {
    if (typeof localStorage === "undefined") return { persisted: false };
    localStorage.setItem(key, JSON.stringify(items));
    return { persisted: true };
  } catch (err) {
    const error = err instanceof Error ? err : new Error(String(err));
    return { persisted: false, error };
  }
}

async function fetchItemsFromDB<T>(dbName: string, storeName: string): Promise<T[]> {
  const db = await openDB(dbName, storeName);
  try {
    return await new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => reject(req.error || new Error("Failed to read store"));
    });
  } finally {
    db.close();
  }
}

function applyDedupeAndBound<T extends BaseQueuedMutation>(
  existing: T[],
  incoming: T,
  maxItems: number | undefined
): { next: T[]; evicted: T[]; replacedIds: string[] } {
  const replacedIds: string[] = [];
  const filtered: T[] = [];

  for (const item of existing) {
    const sameId = item.id === incoming.id;
    const sameDedupe =
      incoming.dedupeKey !== undefined &&
      item.dedupeKey !== undefined &&
      item.dedupeKey === incoming.dedupeKey;
    if (sameId || sameDedupe) {
      if (!sameId) replacedIds.push(item.id);
      continue;
    }
    filtered.push(item);
  }
  filtered.push(incoming);

  if (maxItems !== undefined && maxItems > 0 && filtered.length > maxItems) {
    const ordered = [...filtered].sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
    const evicted = ordered.slice(0, ordered.length - maxItems);
    const evictedIds = new Set(evicted.map((x) => x.id));
    return { next: filtered.filter((x) => !evictedIds.has(x.id)), evicted, replacedIds };
  }

  return { next: filtered, evicted: [], replacedIds };
}

function hasSupersededEntry<T extends BaseQueuedMutation>(
  existing: T[],
  candidate: T
): boolean {
  const candidateTs = candidate.timestamp ?? 0;
  return existing.some((item) => {
    if (item.id === candidate.id) {
      return (item.timestamp ?? 0) > candidateTs;
    }
    return (
      candidate.dedupeKey !== undefined &&
      item.dedupeKey !== undefined &&
      item.dedupeKey === candidate.dedupeKey
    );
  });
}

function isItemEvicted<T extends BaseQueuedMutation>(evicted: T[], itemId: string): boolean {
  return evicted.some((dropped) => dropped.id === itemId);
}

/**
 * Atomically reads existing records, deletes replaced/evicted IDs, and puts the new item
 * inside a single `readwrite` IndexedDB transaction on one DB connection.
 */
async function enqueueItemInDB<T extends BaseQueuedMutation>(
  dbName: string,
  storeName: string,
  fullItem: T,
  maxItems: number | undefined,
  preserveSuperseded: boolean = false
): Promise<{ items: T[]; evicted: T[] }> {
  const db = await openDB(dbName, storeName);
  try {
    return await new Promise<{ items: T[]; evicted: T[] }>((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      const getReq = store.getAll();
      let outcome: { items: T[]; evicted: T[] } = { items: [], evicted: [] };

      getReq.onsuccess = () => {
        const existing = (getReq.result as T[]) || [];
        if (preserveSuperseded && hasSupersededEntry(existing, fullItem)) {
          outcome = { items: existing, evicted: [] };
          return;
        }
        const { next, evicted, replacedIds } = applyDedupeAndBound(existing, fullItem, maxItems);
        outcome = { items: next, evicted };
        for (const id of replacedIds) store.delete(id);
        for (const dropped of evicted) store.delete(dropped.id);
        if (!isItemEvicted(evicted, fullItem.id)) {
          store.put(fullItem);
        }
      };
      getReq.onerror = () => reject(getReq.error || new Error("Failed to read store"));
      tx.oncomplete = () => resolve(outcome);
      tx.onerror = () => reject(tx.error || new Error("Failed to enqueue item in IndexedDB"));
      tx.onabort = () => reject(tx.error || new Error("IndexedDB enqueue transaction aborted"));
    });
  } finally {
    db.close();
  }
}

async function removeItemFromDB<T extends BaseQueuedMutation>(
  dbName: string,
  storeName: string,
  id: string,
  expectedEnqueuedAt?: number
): Promise<boolean> {
  const db = await openDB(dbName, storeName);
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      let deleted = false;
      if (expectedEnqueuedAt === undefined) {
        const req = store.delete(id);
        req.onsuccess = () => {
          deleted = true;
        };
        req.onerror = () => reject(req.error || new Error("IndexedDB delete failed"));
      } else {
        const getReq = store.get(id);
        getReq.onsuccess = () => {
          const current = getReq.result as T | undefined;
          if (!current) {
            deleted = false;
            return;
          }
          if ((current.timestamp ?? 0) <= expectedEnqueuedAt) {
            store.delete(id);
            deleted = true;
          }
        };
        getReq.onerror = () => reject(getReq.error || new Error("IndexedDB read failed"));
      }
      tx.oncomplete = () => resolve(deleted);
      tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed"));
      tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
    });
  } finally {
    db.close();
  }
}

async function runSimpleWriteInDB(
  dbName: string,
  storeName: string,
  mutate: (store: IDBObjectStore) => IDBRequest
): Promise<void> {
  const db = await openDB(dbName, storeName);
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      const req = mutate(tx.objectStore(storeName));
      req.onerror = () => reject(req.error || new Error("IndexedDB write failed"));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed"));
      tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
    });
  } finally {
    db.close();
  }
}

function isOffline(): boolean {
  return typeof navigator !== "undefined" && !navigator.onLine;
}

interface OfflineQueueStoreContext<T extends BaseQueuedMutation> {
  dbName: string;
  storeName: string;
  fallbackKey: string;
  safeMaxItems: number | undefined;
  safeMaxRetries: number;
  mountedRef: { readonly current: boolean };
  hasMutatedRef: { current: boolean };
  queueRef: { current: T[] };
  lastTimestampRef: { current: number };
  storageFallbackActiveRef: { current: boolean };
  dedupeKeyRef: { readonly current: ((item: T) => string | undefined) | undefined };
  onStorageErrorRef: { readonly current: ((error: Error) => void) | undefined };
  onItemDroppedRef: {
    readonly current: ((item: T, reason: OfflineQueueDropReason, detail?: string) => void) | undefined;
  };
  setQueue: (next: T[]) => void;
  setStorageError: (err: Error | null) => void;
}

function commitQueueItems<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  nextItems: T[]
): void {
  ctx.queueRef.current = nextItems;
  if (ctx.mountedRef.current) ctx.setQueue(nextItems);
}

function reportFallbackPersist<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  result: { persisted: boolean; error?: Error | undefined }
): void {
  if (result.error) {
    ctx.storageFallbackActiveRef.current = true;
    if (ctx.mountedRef.current) ctx.setStorageError(result.error);
    ctx.onStorageErrorRef.current?.(result.error);
  } else if (result.persisted) {
    ctx.storageFallbackActiveRef.current = false;
    if (ctx.mountedRef.current) ctx.setStorageError(null);
  }
}

async function refreshQueueFromStorage<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>
): Promise<T[]> {
  try {
    const items = await fetchItemsFromDB<T>(ctx.dbName, ctx.storeName);
    ctx.storageFallbackActiveRef.current = false;
    commitQueueItems(ctx, items);
    return items;
  } catch {
    const fallback = ctx.storageFallbackActiveRef.current
      ? [...ctx.queueRef.current]
      : getLocalFallback<T>(ctx.fallbackKey);
    commitQueueItems(ctx, fallback);
    return fallback;
  }
}

async function persistFallbackAndSync<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  next: T[]
): Promise<void> {
  const result = setLocalFallback(ctx.fallbackKey, next);
  reportFallbackPersist(ctx, result);
  if (result.persisted) {
    await refreshQueueFromStorage(ctx);
  } else {
    commitQueueItems(ctx, next);
  }
}

function resolveMutationTimestamp<T extends BaseQueuedMutation>(
  explicitTimestamp: number | undefined,
  existingSameId: T | undefined,
  lastTimestampRef: { current: number },
  preserveSuperseded: boolean
): number {
  if (explicitTimestamp !== undefined) {
    if (!preserveSuperseded && explicitTimestamp > lastTimestampRef.current) {
      lastTimestampRef.current = explicitTimestamp;
    }
    return explicitTimestamp;
  }
  const now = Date.now();
  if (preserveSuperseded) return now;
  const floor = Math.max(lastTimestampRef.current, existingSameId?.timestamp ?? 0);
  const next = now > floor ? now : floor + 1;
  lastTimestampRef.current = next;
  return next;
}

async function enqueueIntoStore<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  item: Omit<T, "timestamp" | "retryCount"> & Partial<BaseQueuedMutation>,
  preserveSuperseded: boolean = false
): Promise<void> {
  ctx.hasMutatedRef.current = true;
  const existingSameId = ctx.queueRef.current.find((x) => x.id === item.id);
  const resolvedTimestamp = resolveMutationTimestamp(
    item.timestamp,
    existingSameId,
    ctx.lastTimestampRef,
    preserveSuperseded
  );
  const candidate = {
    ...item,
    timestamp: resolvedTimestamp,
    retryCount: item.retryCount || 0,
  } as T;
  const resolvedDedupeKey = candidate.dedupeKey ?? ctx.dedupeKeyRef.current?.(candidate);
  const fullItem: T =
    resolvedDedupeKey !== undefined
      ? ({ ...candidate, dedupeKey: resolvedDedupeKey } as T)
      : candidate;

  try {
    const { items, evicted } = await enqueueItemInDB(
      ctx.dbName,
      ctx.storeName,
      fullItem,
      ctx.safeMaxItems,
      preserveSuperseded
    );
    for (const dropped of evicted) ctx.onItemDroppedRef.current?.(dropped, "max_items");
    ctx.storageFallbackActiveRef.current = false;
    if (ctx.mountedRef.current) ctx.setStorageError(null);
    commitQueueItems(ctx, items);
  } catch {
    const existing = ctx.storageFallbackActiveRef.current
      ? [...ctx.queueRef.current]
      : getLocalFallback<T>(ctx.fallbackKey);
    if (preserveSuperseded && hasSupersededEntry(existing, fullItem)) {
      commitQueueItems(ctx, existing);
      return;
    }
    const { next, evicted } = applyDedupeAndBound(existing, fullItem, ctx.safeMaxItems);
    for (const dropped of evicted) ctx.onItemDroppedRef.current?.(dropped, "max_items");
    await persistFallbackAndSync(ctx, next);
  }
}

async function removeFromStore<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  id: string,
  expectedEnqueuedAt?: number
): Promise<boolean> {
  ctx.hasMutatedRef.current = true;
  try {
    const removed = await removeItemFromDB<T>(ctx.dbName, ctx.storeName, id, expectedEnqueuedAt);
    ctx.storageFallbackActiveRef.current = false;
    if (ctx.mountedRef.current) ctx.setStorageError(null);
    await refreshQueueFromStorage(ctx);
    return removed;
  } catch {
    const existing = ctx.storageFallbackActiveRef.current
      ? [...ctx.queueRef.current]
      : getLocalFallback<T>(ctx.fallbackKey);
    const next = existing.filter((x) => {
      if (x.id !== id) return true;
      if (expectedEnqueuedAt === undefined) return false;
      return (x.timestamp ?? 0) > expectedEnqueuedAt;
    });
    const removed = next.length !== existing.length;
    await persistFallbackAndSync(ctx, next);
    return removed;
  }
}

async function clearStore<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>
): Promise<void> {
  ctx.hasMutatedRef.current = true;
  try {
    await runSimpleWriteInDB(ctx.dbName, ctx.storeName, (store) => store.clear());
    ctx.storageFallbackActiveRef.current = false;
    if (ctx.mountedRef.current) ctx.setStorageError(null);
    await refreshQueueFromStorage(ctx);
  } catch {
    await persistFallbackAndSync(ctx, []);
  }
}

async function processSingleItem<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  item: T,
  activeHandler: (queued: T) => Promise<SyncOutcome> | SyncOutcome
): Promise<"ok" | "retried" | "dropped"> {
  let outcome: { status: "ok" | "retry" | "drop"; detail?: string | undefined };
  try {
    outcome = normalizeOfflineOutcome(await activeHandler(item));
  } catch (err) {
    outcome = classifyThrownOfflineError(err);
  }

  const expectedEnqueuedAt = item.timestamp ?? 0;

  if (outcome.status === "ok") {
    await removeFromStore(ctx, item.id, expectedEnqueuedAt);
    return "ok";
  }
  if (outcome.status === "drop") {
    const removed = await removeFromStore(ctx, item.id, expectedEnqueuedAt);
    if (removed) {
      ctx.onItemDroppedRef.current?.(item, "non_retryable", outcome.detail);
    }
    return "dropped";
  }

  const nextRetryCount = (item.retryCount || 0) + 1;
  const updatedItem: T = { ...item, retryCount: nextRetryCount };
  try {
    if (nextRetryCount >= ctx.safeMaxRetries) {
      const removed = await removeFromStore(ctx, item.id, expectedEnqueuedAt);
      if (removed) {
        ctx.onItemDroppedRef.current?.(updatedItem, "max_retries", outcome.detail);
      }
      return "dropped";
    }
    await enqueueIntoStore(ctx, updatedItem, true);
    return "retried";
  } catch {
    return "retried";
  }
}

async function flushQueuedItems<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  activeHandler: (queued: T) => Promise<SyncOutcome> | SyncOutcome
): Promise<OfflineQueueFlushResult> {
  const currentItems = await refreshQueueFromStorage(ctx);
  let successCount = 0;
  let failedCount = 0;
  let retriedCount = 0;
  let droppedCount = 0;

  for (const item of currentItems) {
    const result = await processSingleItem(ctx, item, activeHandler);
    if (result === "ok") {
      successCount += 1;
    } else if (result === "dropped") {
      droppedCount += 1;
      failedCount += 1;
    } else {
      retriedCount += 1;
      failedCount += 1;
    }
  }
  return { successCount, failedCount, retriedCount, droppedCount };
}

function useInitialQueueHydration<T extends BaseQueuedMutation>(
  dbName: string,
  storeName: string,
  fallbackKey: string,
  getCtx: () => OfflineQueueStoreContext<T>,
  hasMutatedRef: { readonly current: boolean }
): void {
  useEffect(() => {
    let active = true;
    const ctx = getCtx();
    fetchItemsFromDB<T>(dbName, storeName)
      .then((items) => {
        if (active && !hasMutatedRef.current) commitQueueItems(ctx, items);
      })
      .catch(() => {
        if (active && !hasMutatedRef.current) {
          commitQueueItems(ctx, getLocalFallback<T>(fallbackKey));
        }
      });
    return () => {
      active = false;
    };
  }, [dbName, storeName, fallbackKey, getCtx, hasMutatedRef]);
}

function useOfflineQueueContext<T extends BaseQueuedMutation>(
  options: UseOfflineQueueOptions<T>,
  setQueue: (next: T[]) => void,
  setStorageError: (err: Error | null) => void
) {
  const dbName = options.dbName ?? "react_libs_offline";
  const storeName = options.storeName ?? "mutation_queue";
  const fallbackKey = `${dbName}_${storeName}_fallback`;
  const safeMaxRetries =
    options.maxRetries !== undefined && Number.isFinite(options.maxRetries)
      ? Math.max(1, Math.floor(options.maxRetries))
      : 5;
  const safeMaxItems =
    options.maxItems !== undefined && Number.isFinite(options.maxItems) && options.maxItems > 0
      ? Math.floor(options.maxItems)
      : undefined;

  const mountedRef = useRef(true);
  const hasMutatedRef = useRef(false);
  const queueRef = useRef<T[]>([]);
  const lastTimestampRef = useRef(0);
  const storageFallbackActiveRef = useRef(false);
  const syncHandlerRef = useRef(options.syncHandler);
  const dedupeKeyRef = useRef(options.dedupeKey);
  const onStorageErrorRef = useRef(options.onStorageError);
  const onItemDroppedRef = useRef(options.onItemDropped);

  useEffect(() => {
    syncHandlerRef.current = options.syncHandler;
    dedupeKeyRef.current = options.dedupeKey;
    onStorageErrorRef.current = options.onStorageError;
    onItemDroppedRef.current = options.onItemDropped;
  }, [options.syncHandler, options.dedupeKey, options.onStorageError, options.onItemDropped]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const getCtx = useCallback(
    (): OfflineQueueStoreContext<T> => ({
      dbName,
      storeName,
      fallbackKey,
      safeMaxItems,
      safeMaxRetries,
      mountedRef,
      hasMutatedRef,
      queueRef,
      lastTimestampRef,
      storageFallbackActiveRef,
      dedupeKeyRef,
      onStorageErrorRef,
      onItemDroppedRef,
      setQueue,
      setStorageError,
    }),
    [dbName, storeName, fallbackKey, safeMaxItems, safeMaxRetries, setQueue, setStorageError]
  );

  useInitialQueueHydration(dbName, storeName, fallbackKey, getCtx, hasMutatedRef);

  return { getCtx, mountedRef, syncHandlerRef };
}

function useOnlineAutoSync(autoSyncOnOnline: boolean, flushQueue: () => Promise<OfflineQueueFlushResult>): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(true);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (typeof navigator !== "undefined") setIsOnline(navigator.onLine);
    const handleOnline = () => {
      setIsOnline(true);
      if (autoSyncOnOnline) void flushQueue();
    };
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [autoSyncOnOnline, flushQueue]);

  return isOnline;
}

export function useOfflineQueue<T extends BaseQueuedMutation>(
  options: UseOfflineQueueOptions<T> = {}
): OfflineQueueState<T> {
  const [queue, setQueue] = useState<T[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [storageError, setStorageError] = useState<Error | null>(null);
  const isSyncingRef = useRef(false);

  const { getCtx, mountedRef, syncHandlerRef } = useOfflineQueueContext(
    options,
    setQueue,
    setStorageError
  );

  const enqueue = useCallback(
    (item: Omit<T, "timestamp" | "retryCount"> & Partial<BaseQueuedMutation>) =>
      enqueueIntoStore(getCtx(), item),
    [getCtx]
  );
  const remove = useCallback(
    async (id: string) => {
      await removeFromStore(getCtx(), id);
    },
    [getCtx]
  );
  const clear = useCallback(() => clearStore(getCtx()), [getCtx]);

  const flushQueue = useCallback(async (): Promise<OfflineQueueFlushResult> => {
    const activeHandler = syncHandlerRef.current;
    if (!activeHandler || isSyncingRef.current || isOffline()) {
      return { successCount: 0, failedCount: 0, retriedCount: 0, droppedCount: 0 };
    }
    const ctx = getCtx();
    isSyncingRef.current = true;
    if (mountedRef.current) setIsSyncing(true);
    try {
      return await flushQueuedItems(ctx, activeHandler);
    } finally {
      isSyncingRef.current = false;
      if (mountedRef.current) setIsSyncing(false);
      await refreshQueueFromStorage(ctx);
    }
  }, [getCtx, mountedRef, syncHandlerRef]);

  const isOnline = useOnlineAutoSync(options.autoSyncOnOnline ?? true, flushQueue);

  return {
    isOnline,
    pendingCount: queue.length,
    isSyncing,
    queue,
    storageError,
    enqueue,
    remove,
    clear,
    flushQueue,
    syncQueue: flushQueue,
  };
}
