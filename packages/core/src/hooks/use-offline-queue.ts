"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  DEFAULT_MAX_BACKOFF_MS,
  DEFAULT_MAX_TOMBSTONES,
  findEarliestPendingRetryAt,
  MAX_TIMER_DELAY_MS,
  normalizeNonNegativeMs,
  normalizePositiveInt,
} from "../lib/offline-queue-helpers";
import {
  clearAllStore,
  clearScopeInStore,
  commitQueueItems,
  enqueueIntoStore,
  flushQueuedItems,
  isOffline,
  refreshQueueFromStorage,
  removeFromStore,
  retryItemInStore,
  type OfflineQueueStoreContext,
} from "./offline-queue-engine";
import {
  fetchItemsFromDB,
  getLocalFallback,
  type HookInFlightEntry,
} from "./offline-queue-storage";

export type OfflineQueueItemStatus = "queued" | "sending" | "failed";

export interface BaseQueuedMutation {
  id: string;
  timestamp?: number | undefined;
  retryCount?: number | undefined;
  attempts?: number | undefined;
  status?: OfflineQueueItemStatus | undefined;
  lastError?: string | undefined;
  nextRetryAt?: number | undefined;
  scope?: string | undefined;
  dedupeKey?: string | undefined;
}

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
  skippedCount?: number | undefined;
  retainedFailedCount?: number | undefined;
}

export type OfflineQueueDropReason = "non_retryable" | "max_retries" | "max_items";
export type OfflineQueueFailureReason = "non_retryable" | "max_retries";

export interface UseOfflineQueueOptions<T extends BaseQueuedMutation> {
  dbName?: string | undefined;
  storeName?: string | undefined;
  syncHandler?: ((item: T) => Promise<SyncOutcome> | SyncOutcome) | undefined;
  maxRetries?: number | undefined;
  maxItems?: number | undefined;
  dedupeKey?: ((item: T) => string | undefined) | undefined;
  autoSyncOnOnline?: boolean | undefined;
  retainFailed?: boolean | undefined;
  baseBackoffMs?: number | undefined;
  maxBackoffMs?: number | undefined;
  scope?: string | undefined;
  maxTombstones?: number | undefined;
  now?: (() => number) | undefined;
  onStorageError?: ((error: Error) => void) | undefined;
  onItemDropped?: ((item: T, reason: OfflineQueueDropReason, detail?: string) => void) | undefined;
  onItemFailed?: ((item: T, reason: OfflineQueueFailureReason, detail?: string) => void) | undefined;
}

export interface OfflineQueueState<T extends BaseQueuedMutation> {
  isOnline: boolean;
  pendingCount: number;
  failedCount: number;
  isSyncing: boolean;
  queue: T[];
  storageError: Error | null;
  enqueue: (item: Omit<T, "timestamp" | "retryCount"> & Partial<BaseQueuedMutation>) => Promise<void>;
  remove: (id: string) => Promise<void>;
  retryItem: (id: string) => Promise<boolean>;
  discardItem: (id: string) => Promise<void>;
  clear: () => Promise<void>;
  clearScope: (scope: string) => Promise<void>;
  clearAll: () => Promise<void>;
  flushQueue: () => Promise<OfflineQueueFlushResult>;
  syncQueue?: (() => Promise<OfflineQueueFlushResult>) | undefined;
}

const EMPTY_FLUSH_RESULT: OfflineQueueFlushResult = {
  successCount: 0,
  failedCount: 0,
  retriedCount: 0,
  droppedCount: 0,
  skippedCount: 0,
  retainedFailedCount: 0,
};

function defaultNow(): number {
  return Date.now();
}

function resolveQueueConfig<T extends BaseQueuedMutation>(options: UseOfflineQueueOptions<T>) {
  const dbName = options.dbName ?? "react_libs_offline";
  const storeName = options.storeName ?? "mutation_queue";
  const baseBackoffMs = normalizeNonNegativeMs(options.baseBackoffMs, 0);
  return {
    dbName,
    storeName,
    fallbackKey: `${dbName}_${storeName}_fallback`,
    safeMaxRetries: normalizePositiveInt(options.maxRetries, 5),
    safeMaxItems:
      options.maxItems !== undefined && Number.isFinite(options.maxItems) && options.maxItems > 0
        ? Math.floor(options.maxItems)
        : undefined,
    retainFailed: options.retainFailed ?? false,
    baseBackoffMs,
    maxBackoffMs: normalizeNonNegativeMs(
      options.maxBackoffMs,
      Math.max(DEFAULT_MAX_BACKOFF_MS, baseBackoffMs)
    ),
    maxTombstones: normalizePositiveInt(options.maxTombstones, DEFAULT_MAX_TOMBSTONES),
    scope: options.scope,
  };
}

function useOfflineQueueCallbackRefs<T extends BaseQueuedMutation>(options: UseOfflineQueueOptions<T>) {
  const syncHandlerRef = useRef(options.syncHandler);
  const nowRef = useRef(options.now ?? defaultNow);
  const dedupeKeyRef = useRef(options.dedupeKey);
  const onStorageErrorRef = useRef(options.onStorageError);
  const onItemDroppedRef = useRef(options.onItemDropped);
  const onItemFailedRef = useRef(options.onItemFailed);

  useEffect(() => {
    syncHandlerRef.current = options.syncHandler;
    nowRef.current = options.now ?? defaultNow;
    dedupeKeyRef.current = options.dedupeKey;
    onStorageErrorRef.current = options.onStorageError;
    onItemDroppedRef.current = options.onItemDropped;
    onItemFailedRef.current = options.onItemFailed;
  }, [
    options.syncHandler,
    options.now,
    options.dedupeKey,
    options.onStorageError,
    options.onItemDropped,
    options.onItemFailed,
  ]);

  return { syncHandlerRef, nowRef, dedupeKeyRef, onStorageErrorRef, onItemDroppedRef, onItemFailedRef };
}

function useOfflineQueueStateRefs<T extends BaseQueuedMutation>() {
  const mountedRef = useRef(true);
  const hasMutatedRef = useRef(false);
  const allQueueRef = useRef<T[]>([]);
  const lastTimestampRef = useRef(0);
  const storageFallbackActiveRef = useRef(false);
  const mutationEpochRef = useRef(0);
  const clearEpochRef = useRef(0);
  const inFlightRef = useRef<Map<string, HookInFlightEntry>>(new Map());
  const tombstonesRef = useRef<Map<string, number>>(new Map());
  const scopeClearEpochsRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  return {
    mountedRef,
    hasMutatedRef,
    allQueueRef,
    lastTimestampRef,
    storageFallbackActiveRef,
    mutationEpochRef,
    clearEpochRef,
    inFlightRef,
    tombstonesRef,
    scopeClearEpochsRef,
  };
}

function useOfflineQueueContext<T extends BaseQueuedMutation>(
  options: UseOfflineQueueOptions<T>,
  setAllQueue: (next: T[]) => void,
  setStorageError: (err: Error | null) => void
) {
  const cfg = resolveQueueConfig(options);
  const stateRefs = useOfflineQueueStateRefs<T>();
  const cbRefs = useOfflineQueueCallbackRefs(options);

  const getCtx = useCallback(
    (): OfflineQueueStoreContext<T> => ({
      ...cfg,
      ...stateRefs,
      nowRef: cbRefs.nowRef,
      dedupeKeyRef: cbRefs.dedupeKeyRef,
      onStorageErrorRef: cbRefs.onStorageErrorRef,
      onItemDroppedRef: cbRefs.onItemDroppedRef,
      onItemFailedRef: cbRefs.onItemFailedRef,
      setAllQueue,
      setStorageError,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- decomposed primitive cfg fields prevent redundant ctx churn
    [
      cfg.dbName,
      cfg.storeName,
      cfg.fallbackKey,
      cfg.safeMaxItems,
      cfg.safeMaxRetries,
      cfg.retainFailed,
      cfg.baseBackoffMs,
      cfg.maxBackoffMs,
      cfg.scope,
      cfg.maxTombstones,
      stateRefs.mountedRef,
      cbRefs.nowRef,
      setAllQueue,
      setStorageError,
    ]
  );

  const getCtxRef = useRef(getCtx);
  useEffect(() => {
    getCtxRef.current = getCtx;
  }, [getCtx]);

  useEffect(() => {
    let active = true;
    stateRefs.hasMutatedRef.current = false;
    const ctx = getCtxRef.current();
    fetchItemsFromDB<T>(cfg.dbName, cfg.storeName)
      .then((items) => {
        if (active && !stateRefs.hasMutatedRef.current) commitQueueItems(ctx, items);
      })
      .catch(() => {
        if (active && !stateRefs.hasMutatedRef.current) {
          commitQueueItems(ctx, getLocalFallback<T>(cfg.fallbackKey));
        }
      });
    return () => {
      active = false;
    };
  }, [cfg.dbName, cfg.storeName, cfg.fallbackKey, stateRefs.hasMutatedRef]);

  return {
    getCtx,
    mountedRef: stateRefs.mountedRef,
    syncHandlerRef: cbRefs.syncHandlerRef,
    nowRef: cbRefs.nowRef,
  };
}

function useOnlineAutoSync(
  autoSyncOnOnline: boolean,
  flushQueue: () => Promise<OfflineQueueFlushResult>
): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const flushRef = useRef(flushQueue);

  useEffect(() => {
    flushRef.current = flushQueue;
  }, [flushQueue]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (typeof navigator !== "undefined") setIsOnline(navigator.onLine);
    const handleOnline = () => {
      setIsOnline(true);
      if (autoSyncOnOnline) void flushRef.current();
    };
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [autoSyncOnOnline]);

  return isOnline;
}

export function useOfflineQueue<T extends BaseQueuedMutation>(
  options: UseOfflineQueueOptions<T> = {}
): OfflineQueueState<T> {
  const [allQueue, setAllQueue] = useState<T[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [storageError, setStorageError] = useState<Error | null>(null);
  const isSyncingRef = useRef(false);

  const { getCtx, mountedRef, syncHandlerRef, nowRef } = useOfflineQueueContext(
    options,
    setAllQueue,
    setStorageError
  );

  const scope = options.scope;
  const queue = useMemo(
    () => (scope !== undefined ? allQueue.filter((item) => item.scope === scope) : allQueue),
    [allQueue, scope]
  );

  const { pendingCount, failedCount } = useMemo(() => {
    let failed = 0;
    for (const item of queue) if (item.status === "failed") failed += 1;
    return { pendingCount: queue.length - failed, failedCount: failed };
  }, [queue]);

  const enqueue = useCallback(
    (item: Omit<T, "timestamp" | "retryCount"> & Partial<BaseQueuedMutation>) =>
      enqueueIntoStore(getCtx(), item),
    [getCtx]
  );

  const discardItem = useCallback(
    async (id: string) => {
      const ctx = getCtx();
      await removeFromStore(ctx, id, undefined, true, ctx.scope);
    },
    [getCtx]
  );

  const retryItem = useCallback((id: string) => retryItemInStore(getCtx(), id), [getCtx]);
  const clearScope = useCallback((s: string) => clearScopeInStore(getCtx(), s), [getCtx]);
  const clearAll = useCallback(() => clearAllStore(getCtx()), [getCtx]);
  const clear = useCallback(() => {
    const ctx = getCtx();
    return ctx.scope !== undefined ? clearScopeInStore(ctx, ctx.scope) : clearAllStore(ctx);
  }, [getCtx]);

  const flushQueue = useCallback(async (): Promise<OfflineQueueFlushResult> => {
    const activeHandler = syncHandlerRef.current;
    if (!activeHandler || isSyncingRef.current || isOffline()) {
      return { ...EMPTY_FLUSH_RESULT };
    }
    const ctx = getCtx();
    isSyncingRef.current = true;
    if (mountedRef.current) setIsSyncing(true);
    try {
      return await flushQueuedItems(ctx, activeHandler);
    } finally {
      try {
        await refreshQueueFromStorage(ctx);
      } finally {
        isSyncingRef.current = false;
        if (mountedRef.current) setIsSyncing(false);
      }
    }
  }, [getCtx, mountedRef, syncHandlerRef]);

  const isOnline = useOnlineAutoSync(options.autoSyncOnOnline ?? true, flushQueue);
  const earliestNextRetryAt = useMemo(() => findEarliestPendingRetryAt(queue), [queue]);
  const hasSyncHandler = options.syncHandler !== undefined;

  useEffect(() => {
    if (earliestNextRetryAt === null || !isOnline || isSyncing || !hasSyncHandler) return;
    const delayMs = Math.min(Math.max(0, earliestNextRetryAt - nowRef.current()), MAX_TIMER_DELAY_MS);
    const timerId = setTimeout(() => {
      void flushQueue();
    }, delayMs);
    return () => clearTimeout(timerId);
  }, [earliestNextRetryAt, isOnline, isSyncing, hasSyncHandler, flushQueue, nowRef]);

  return {
    isOnline,
    pendingCount,
    failedCount,
    isSyncing,
    queue,
    storageError,
    enqueue,
    remove: discardItem,
    retryItem,
    discardItem,
    clear,
    clearScope,
    clearAll,
    flushQueue,
    syncQueue: flushQueue,
  };
}
