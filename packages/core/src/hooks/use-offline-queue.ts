"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { classifyHttpRetryStatus } from "../lib/offline-retry-queue";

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
    if (typeof localStorage === "undefined") {
      return { persisted: false };
    }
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
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => reject(req.error || new Error("Failed to read store"));
    });
  } finally {
    db.close();
  }
}

function isOffline(): boolean {
  return typeof navigator !== "undefined" && !navigator.onLine;
}

function normalizeSyncOutcome(outcome: SyncOutcome): {
  decision: "ok" | "retry" | "drop";
  detail?: string | undefined;
} {
  if (outcome === true || outcome === "ok") {
    return { decision: "ok" };
  }
  if (outcome === false || outcome === "retry") {
    return { decision: "retry" };
  }
  if (outcome === "drop") {
    return { decision: "drop" };
  }
  if (outcome.status === "ok") {
    return { decision: "ok" };
  }
  if (outcome.status === "drop") {
    return { decision: "drop", detail: outcome.reason };
  }
  return { decision: "retry", detail: outcome.error };
}

function classifyThrownSyncError(err: unknown): {
  decision: "retry" | "drop";
  detail: string;
} {
  const detail = err instanceof Error ? err.message : String(err);
  if (err && typeof err === "object") {
    const status = new Map(Object.entries(err as Record<string, unknown>)).get("status");
    if (typeof status === "number" && Number.isFinite(status)) {
      const classified = classifyHttpRetryStatus(status);
      return {
        decision: classified === "drop" ? "drop" : "retry",
        detail,
      };
    }
  }
  return { decision: "retry", detail };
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
      if (!sameId) {
        replacedIds.push(item.id);
      }
      continue;
    }
    filtered.push(item);
  }

  filtered.push(incoming);

  const evicted: T[] = [];
  if (maxItems !== undefined && maxItems > 0 && filtered.length > maxItems) {
    const ordered = [...filtered].sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
    const overflowCount = ordered.length - maxItems;
    evicted.push(...ordered.slice(0, overflowCount));
    const evictedIds = new Set(evicted.map((x) => x.id));
    return {
      next: filtered.filter((x) => !evictedIds.has(x.id)),
      evicted,
      replacedIds,
    };
  }

  return { next: filtered, evicted, replacedIds };
}

async function deleteIdsFromDB(db: IDBDatabase, storeName: string, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    for (const id of ids) {
      store.delete(id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("Failed to delete items from IndexedDB"));
  });
}

async function handleRetryFailure<T extends BaseQueuedMutation>(
  item: T,
  maxRetries: number,
  remove: (id: string) => Promise<void>,
  enqueue: (item: T) => Promise<void>,
  onDropped?: (item: T, reason: OfflineQueueDropReason, detail?: string) => void,
  detail?: string
): Promise<"retried" | "dropped"> {
  const nextRetryCount = (item.retryCount || 0) + 1;
  const updatedItem: T = { ...item, retryCount: nextRetryCount };
  try {
    if (nextRetryCount >= maxRetries) {
      await remove(item.id);
      onDropped?.(updatedItem, "max_retries", detail);
      return "dropped";
    }
    await enqueue(updatedItem);
    return "retried";
  } catch {
    return "retried";
  }
}

export function useOfflineQueue<T extends BaseQueuedMutation>(
  options: UseOfflineQueueOptions<T> = {}
): OfflineQueueState<T> {
  const {
    dbName = "react_libs_offline",
    storeName = "mutation_queue",
    syncHandler,
    maxRetries = 5,
    maxItems,
    dedupeKey,
    autoSyncOnOnline = true,
    onStorageError,
    onItemDropped,
  } = options;

  const safeMaxRetries = Number.isFinite(maxRetries) ? Math.max(1, Math.floor(maxRetries)) : 5;
  const safeMaxItems =
    maxItems !== undefined && Number.isFinite(maxItems) && maxItems > 0
      ? Math.floor(maxItems)
      : undefined;

  const fallbackKey = `${dbName}_${storeName}_fallback`;

  // Deterministic SSR/hydration-safe default; real navigator.onLine syncs post-mount in useEffect.
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [queue, setQueue] = useState<T[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [storageError, setStorageError] = useState<Error | null>(null);

  const isSyncingRef = useRef(false);
  const mountedRef = useRef(true);
  const hasMutatedRef = useRef(false);
  const queueRef = useRef<T[]>([]);
  const storageFallbackActiveRef = useRef(false);
  const syncHandlerRef = useRef(syncHandler);
  syncHandlerRef.current = syncHandler;
  const dedupeKeyRef = useRef(dedupeKey);
  dedupeKeyRef.current = dedupeKey;
  const onStorageErrorRef = useRef(onStorageError);
  onStorageErrorRef.current = onStorageError;
  const onItemDroppedRef = useRef(onItemDropped);
  onItemDroppedRef.current = onItemDropped;

  const updateQueueState = useCallback((nextItems: T[]) => {
    queueRef.current = nextItems;
    if (mountedRef.current) {
      setQueue(nextItems);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const reportStorageResult = useCallback((result: { persisted: boolean; error?: Error | undefined }) => {
    if (result.error) {
      storageFallbackActiveRef.current = true;
      if (mountedRef.current) setStorageError(result.error);
      onStorageErrorRef.current?.(result.error);
    } else if (result.persisted) {
      storageFallbackActiveRef.current = false;
      if (mountedRef.current) setStorageError(null);
    }
  }, []);

  const refreshQueue = useCallback(async () => {
    try {
      const items = await fetchItemsFromDB<T>(dbName, storeName);
      storageFallbackActiveRef.current = false;
      updateQueueState(items);
    } catch {
      if (storageFallbackActiveRef.current) {
        updateQueueState([...queueRef.current]);
      } else {
        updateQueueState(getLocalFallback<T>(fallbackKey));
      }
    }
  }, [dbName, storeName, fallbackKey, updateQueueState]);

  useEffect(() => {
    let active = true;
    fetchItemsFromDB<T>(dbName, storeName)
      .then((items) => {
        if (active && !hasMutatedRef.current) updateQueueState(items);
      })
      .catch(() => {
        if (active && !hasMutatedRef.current) updateQueueState(getLocalFallback<T>(fallbackKey));
      });

    return () => {
      active = false;
    };
  }, [dbName, storeName, fallbackKey, updateQueueState]);

  const enqueue = useCallback(
    async (item: Omit<T, "timestamp" | "retryCount"> & Partial<BaseQueuedMutation>) => {
      hasMutatedRef.current = true;
      const candidate: T = {
        ...item,
        timestamp: item.timestamp || Date.now(),
        retryCount: item.retryCount || 0,
      } as T;

      const resolvedDedupeKey = candidate.dedupeKey ?? dedupeKeyRef.current?.(candidate);
      const fullItem: T =
        resolvedDedupeKey !== undefined
          ? ({ ...candidate, dedupeKey: resolvedDedupeKey } as T)
          : candidate;

      try {
        const db = await openDB(dbName, storeName);
        try {
          const existing = await fetchItemsFromDB<T>(dbName, storeName);
          const { evicted, replacedIds } = applyDedupeAndBound(existing, fullItem, safeMaxItems);
          await deleteIdsFromDB(db, storeName, [...replacedIds, ...evicted.map((x) => x.id)]);

          await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(storeName, "readwrite");
            const store = tx.objectStore(storeName);
            const req = store.put(fullItem);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
          });

          for (const dropped of evicted) {
            onItemDroppedRef.current?.(dropped, "max_items");
          }
          storageFallbackActiveRef.current = false;
          if (mountedRef.current) setStorageError(null);
        } finally {
          db.close();
        }
        await refreshQueue();
      } catch {
        const existing = storageFallbackActiveRef.current
          ? [...queueRef.current]
          : getLocalFallback<T>(fallbackKey);
        const { next, evicted } = applyDedupeAndBound(existing, fullItem, safeMaxItems);
        const result = setLocalFallback(fallbackKey, next);
        reportStorageResult(result);
        for (const dropped of evicted) {
          onItemDroppedRef.current?.(dropped, "max_items");
        }
        if (result.persisted) {
          await refreshQueue();
        } else {
          updateQueueState(next);
        }
      }
    },
    [dbName, storeName, fallbackKey, safeMaxItems, refreshQueue, reportStorageResult, updateQueueState]
  );

  const remove = useCallback(
    async (id: string) => {
      hasMutatedRef.current = true;
      try {
        const db = await openDB(dbName, storeName);
        try {
          await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(storeName, "readwrite");
            const store = tx.objectStore(storeName);
            const req = store.delete(id);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
          });
          storageFallbackActiveRef.current = false;
          if (mountedRef.current) setStorageError(null);
        } finally {
          db.close();
        }
        await refreshQueue();
      } catch {
        const existing = storageFallbackActiveRef.current
          ? [...queueRef.current]
          : getLocalFallback<T>(fallbackKey);
        const next = existing.filter((x) => x.id !== id);
        const result = setLocalFallback(fallbackKey, next);
        reportStorageResult(result);
        if (result.persisted) {
          await refreshQueue();
        } else {
          updateQueueState(next);
        }
      }
    },
    [dbName, storeName, fallbackKey, refreshQueue, reportStorageResult, updateQueueState]
  );

  const clear = useCallback(async () => {
    hasMutatedRef.current = true;
    try {
      const db = await openDB(dbName, storeName);
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(storeName, "readwrite");
          const store = tx.objectStore(storeName);
          const req = store.clear();
          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error);
        });
        storageFallbackActiveRef.current = false;
        if (mountedRef.current) setStorageError(null);
      } finally {
        db.close();
      }
      await refreshQueue();
    } catch {
      const result = setLocalFallback(fallbackKey, []);
      reportStorageResult(result);
      if (result.persisted) {
        await refreshQueue();
      } else {
        updateQueueState([]);
      }
    }
  }, [dbName, storeName, fallbackKey, refreshQueue, reportStorageResult, updateQueueState]);

  const loadItemsForFlush = useCallback(async (): Promise<T[]> => {
    try {
      return await fetchItemsFromDB<T>(dbName, storeName);
    } catch {
      return storageFallbackActiveRef.current
        ? [...queueRef.current]
        : getLocalFallback<T>(fallbackKey);
    }
  }, [dbName, storeName, fallbackKey]);

  const processSingleQueuedItem = useCallback(
    async (
      item: T,
      activeHandler: (queued: T) => Promise<SyncOutcome> | SyncOutcome
    ): Promise<"ok" | "retried" | "dropped"> => {
      let normalized: { decision: "ok" | "retry" | "drop"; detail?: string | undefined };
      try {
        normalized = normalizeSyncOutcome(await activeHandler(item));
      } catch (err) {
        normalized = classifyThrownSyncError(err);
      }

      if (normalized.decision === "ok") {
        await remove(item.id);
        return "ok";
      }
      if (normalized.decision === "drop") {
        await remove(item.id);
        onItemDroppedRef.current?.(item, "non_retryable", normalized.detail);
        return "dropped";
      }
      return handleRetryFailure(
        item,
        safeMaxRetries,
        remove,
        enqueue,
        onItemDroppedRef.current,
        normalized.detail
      );
    },
    [safeMaxRetries, remove, enqueue]
  );

  const flushQueue = useCallback(async (): Promise<OfflineQueueFlushResult> => {
    const activeHandler = syncHandlerRef.current;
    if (!activeHandler || isSyncingRef.current || isOffline()) {
      return { successCount: 0, failedCount: 0, retriedCount: 0, droppedCount: 0 };
    }

    isSyncingRef.current = true;
    if (mountedRef.current) setIsSyncing(true);

    let successCount = 0;
    let failedCount = 0;
    let retriedCount = 0;
    let droppedCount = 0;

    try {
      const currentItems = await loadItemsForFlush();

      for (const item of currentItems) {
        const outcome = await processSingleQueuedItem(item, activeHandler);
        if (outcome === "ok") {
          successCount += 1;
        } else if (outcome === "dropped") {
          droppedCount += 1;
          failedCount += 1;
        } else {
          retriedCount += 1;
          failedCount += 1;
        }
      }
    } finally {
      isSyncingRef.current = false;
      if (mountedRef.current) setIsSyncing(false);
      await refreshQueue();
    }

    return { successCount, failedCount, retriedCount, droppedCount };
  }, [loadItemsForFlush, processSingleQueuedItem, refreshQueue]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    if (typeof navigator !== "undefined") {
      setIsOnline(navigator.onLine);
    }

    const handleOnline = () => {
      setIsOnline(true);
      if (autoSyncOnOnline) {
        void flushQueue();
      }
    };

    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [autoSyncOnOnline, flushQueue]);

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
