"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  classifyThrownOfflineError,
  computeOfflineBackoffMs,
  normalizeOfflineOutcome,
} from "../lib/offline-retry-queue";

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

const DEFAULT_MAX_BACKOFF_MS = 30_000;
const DEFAULT_MAX_TOMBSTONES = 500;
const MAX_TIMER_DELAY_MS = 2_147_483_647;

function defaultNow(): number {
  return Date.now();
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
    if (!isIndexedDBAvailable()) return reject(new Error("IndexedDB unavailable"));
    try {
      const req = window.indexedDB.open(dbName, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName, { keyPath: "id" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Failed to open IndexedDB"));
    } catch (err) {
      reject(err);
    }
  });
}

async function withStoreTx<R>(
  dbName: string,
  storeName: string,
  mode: IDBTransactionMode,
  exec: (store: IDBObjectStore, setResult: (value: R) => void, fail: (err: unknown) => void) => void,
  initialResult: R
): Promise<R> {
  const db = await openDB(dbName, storeName);
  try {
    return await new Promise<R>((resolve, reject) => {
      let result = initialResult;
      const tx = db.transaction(storeName, mode);
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed"));
      tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
      exec(
        tx.objectStore(storeName),
        (value) => {
          result = value;
        },
        reject
      );
    });
  } finally {
    db.close();
  }
}

function fetchItemsFromDB<T>(dbName: string, storeName: string): Promise<T[]> {
  return withStoreTx<T[]>(
    dbName,
    storeName,
    "readonly",
    (store, setResult, fail) => {
      const req = store.getAll();
      req.onsuccess = () => setResult((req.result as T[]) || []);
      req.onerror = () => fail(req.error || new Error("Failed to read store"));
    },
    []
  );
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
    return { persisted: false, error: err instanceof Error ? err : new Error(String(err)) };
  }
}

function resolveHydratedStatus(
  status: OfflineQueueItemStatus | undefined,
  isSending: boolean
): OfflineQueueItemStatus {
  if (isSending) return "sending";
  return status === "failed" ? "failed" : "queued";
}

function normalizeHydratedList<T extends BaseQueuedMutation>(
  items: T[],
  inFlight: Map<string, number>
): T[] {
  return items.map((item) => {
    const isSending = inFlight.get(item.id) === (item.timestamp ?? 0);
    const nextStatus = resolveHydratedStatus(item.status, isSending);
    const attempts = item.attempts ?? item.retryCount ?? 0;
    if (item.status === nextStatus && item.attempts === attempts && item.retryCount === attempts) {
      return item;
    }
    return { ...item, status: nextStatus, attempts, retryCount: attempts };
  });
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
      item.scope === incoming.scope &&
      incoming.dedupeKey !== undefined &&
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

function hasSupersededEntry<T extends BaseQueuedMutation>(existing: T[], candidate: T): boolean {
  const candidateTs = candidate.timestamp ?? 0;
  return existing.some((item) =>
    item.id === candidate.id
      ? (item.timestamp ?? 0) > candidateTs
      : item.scope === candidate.scope &&
        candidate.dedupeKey !== undefined &&
        item.dedupeKey === candidate.dedupeKey
  );
}

function buildResetQueuedItem<T extends BaseQueuedMutation>(item: T): T {
  const next: T = { ...item, status: "queued", attempts: 0, retryCount: 0 };
  delete next.lastError;
  delete next.nextRetryAt;
  return next;
}

function buildSettledMutation<T extends BaseQueuedMutation>(
  item: T,
  status: "queued" | "failed",
  nextAttempts: number,
  detail: string | undefined,
  nextRetryAt: number | undefined
): T {
  const next: T = { ...item, status, attempts: nextAttempts, retryCount: nextAttempts };
  const resolvedError = detail ?? item.lastError;
  if (resolvedError !== undefined) next.lastError = resolvedError;
  else delete next.lastError;
  if (nextRetryAt !== undefined) next.nextRetryAt = nextRetryAt;
  else delete next.nextRetryAt;
  return next;
}

function enqueueItemInDB<T extends BaseQueuedMutation>(
  dbName: string,
  storeName: string,
  fullItem: T,
  maxItems: number | undefined,
  preserveSuperseded: boolean,
  isCancelled?: () => boolean
): Promise<{ items: T[]; evicted: T[] }> {
  return withStoreTx<{ items: T[]; evicted: T[] }>(
    dbName,
    storeName,
    "readwrite",
    (store, setResult, fail) => {
      const req = store.getAll();
      req.onsuccess = () => {
        const existing = (req.result as T[]) || [];
        if (isCancelled?.() || (preserveSuperseded && hasSupersededEntry(existing, fullItem))) {
          setResult({ items: existing, evicted: [] });
          return;
        }
        const { next, evicted, replacedIds } = applyDedupeAndBound(existing, fullItem, maxItems);
        setResult({ items: next, evicted });
        for (const id of replacedIds) store.delete(id);
        for (const dropped of evicted) store.delete(dropped.id);
        if (!evicted.some((d) => d.id === fullItem.id)) store.put(fullItem);
      };
      req.onerror = () => fail(req.error || new Error("Failed to read store"));
    },
    { items: [], evicted: [] }
  );
}

function removeItemFromDB<T extends BaseQueuedMutation>(
  dbName: string,
  storeName: string,
  id: string,
  expectedEnqueuedAt?: number,
  activeScope?: string
): Promise<boolean> {
  return withStoreTx<boolean>(
    dbName,
    storeName,
    "readwrite",
    (store, setResult, fail) => {
      const req = store.get(id);
      req.onsuccess = () => {
        const current = req.result as T | undefined;
        if (
          !current ||
          (activeScope !== undefined && current.scope !== activeScope) ||
          (expectedEnqueuedAt !== undefined && (current.timestamp ?? 0) > expectedEnqueuedAt)
        ) {
          return;
        }
        store.delete(id);
        setResult(true);
      };
      req.onerror = () => fail(req.error || new Error("IndexedDB read failed"));
    },
    false
  );
}

function clearScopeInDB<T extends BaseQueuedMutation>(
  dbName: string,
  storeName: string,
  targetScope: string
): Promise<T[]> {
  return withStoreTx<T[]>(
    dbName,
    storeName,
    "readwrite",
    (store, setResult, fail) => {
      const req = store.getAll();
      req.onsuccess = () => {
        const remaining: T[] = [];
        for (const record of (req.result as T[]) || []) {
          if (record.scope === targetScope) store.delete(record.id);
          else remaining.push(record);
        }
        setResult(remaining);
      };
      req.onerror = () => fail(req.error || new Error("Failed to read store"));
    },
    []
  );
}

function retryItemInDB<T extends BaseQueuedMutation>(
  dbName: string,
  storeName: string,
  id: string,
  activeScope: string | undefined
): Promise<{ updated: boolean; items: T[] }> {
  return withStoreTx<{ updated: boolean; items: T[] }>(
    dbName,
    storeName,
    "readwrite",
    (store, setResult, fail) => {
      const req = store.getAll();
      req.onsuccess = () => {
        let updated = false;
        const next = ((req.result as T[]) || []).map((rec) => {
          if (rec.id !== id || (activeScope !== undefined && rec.scope !== activeScope)) return rec;
          updated = true;
          const resetRec = buildResetQueuedItem(rec);
          store.put(resetRec);
          return resetRec;
        });
        setResult({ updated, items: next });
      };
      req.onerror = () => fail(req.error || new Error("Failed to read store"));
    },
    { updated: false, items: [] }
  );
}

function isOffline(): boolean {
  return typeof navigator !== "undefined" && !navigator.onLine;
}

function recordBoundedEpoch(
  map: Map<string, number>,
  key: string,
  epoch: number,
  maxSize: number
): void {
  if (map.has(key)) map.delete(key);
  map.set(key, epoch);
  while (map.size > maxSize) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

interface OfflineQueueStoreContext<T extends BaseQueuedMutation> {
  dbName: string;
  storeName: string;
  fallbackKey: string;
  safeMaxItems: number | undefined;
  safeMaxRetries: number;
  retainFailed: boolean;
  baseBackoffMs: number;
  maxBackoffMs: number;
  scope: string | undefined;
  maxTombstones: number;
  mountedRef: { readonly current: boolean };
  hasMutatedRef: { current: boolean };
  allQueueRef: { current: T[] };
  lastTimestampRef: { current: number };
  storageFallbackActiveRef: { current: boolean };
  mutationEpochRef: { current: number };
  clearEpochRef: { current: number };
  inFlightRef: { readonly current: Map<string, number> };
  tombstonesRef: { readonly current: Map<string, number> };
  scopeClearEpochsRef: { readonly current: Map<string, number> };
  nowRef: { readonly current: () => number };
  dedupeKeyRef: { readonly current: ((item: T) => string | undefined) | undefined };
  onStorageErrorRef: { readonly current: ((error: Error) => void) | undefined };
  onItemDroppedRef: {
    readonly current: ((item: T, reason: OfflineQueueDropReason, detail?: string) => void) | undefined;
  };
  onItemFailedRef: {
    readonly current: ((item: T, reason: OfflineQueueFailureReason, detail?: string) => void) | undefined;
  };
  setAllQueue: (next: T[]) => void;
  setStorageError: (err: Error | null) => void;
}

function isHookItemTombstoned<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  item: T,
  flightEpoch: number,
  flightClearEpoch: number
): boolean {
  if (ctx.clearEpochRef.current !== flightClearEpoch) return true;
  const idTomb = ctx.tombstonesRef.current.get(item.id);
  if (idTomb !== undefined && idTomb >= flightEpoch) return true;
  if (item.scope !== undefined) {
    const scopeTomb = ctx.scopeClearEpochsRef.current.get(item.scope);
    if (scopeTomb !== undefined && scopeTomb >= flightEpoch) return true;
  }
  return false;
}

function commitQueueItems<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  nextItems: T[]
): void {
  const normalized = normalizeHydratedList(nextItems, ctx.inFlightRef.current);
  ctx.allQueueRef.current = normalized;
  if (ctx.mountedRef.current) ctx.setAllQueue(normalized);
}

function readFallbackExisting<T extends BaseQueuedMutation>(ctx: OfflineQueueStoreContext<T>): T[] {
  return ctx.storageFallbackActiveRef.current
    ? [...ctx.allQueueRef.current]
    : getLocalFallback<T>(ctx.fallbackKey);
}

async function refreshQueueFromStorage<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>
): Promise<T[]> {
  try {
    const items = await fetchItemsFromDB<T>(ctx.dbName, ctx.storeName);
    ctx.storageFallbackActiveRef.current = false;
    commitQueueItems(ctx, items);
    return ctx.allQueueRef.current;
  } catch {
    commitQueueItems(ctx, readFallbackExisting(ctx));
    return ctx.allQueueRef.current;
  }
}

async function persistFallbackAndSync<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  next: T[]
): Promise<void> {
  const sanitized = next.map((x) => (x.status === "sending" ? { ...x, status: "queued" as const } : x));
  const result = setLocalFallback(ctx.fallbackKey, sanitized);
  if (result.error) {
    ctx.storageFallbackActiveRef.current = true;
    if (ctx.mountedRef.current) ctx.setStorageError(result.error);
    ctx.onStorageErrorRef.current?.(result.error);
    commitQueueItems(ctx, next);
  } else if (result.persisted) {
    ctx.storageFallbackActiveRef.current = false;
    if (ctx.mountedRef.current) ctx.setStorageError(null);
    await refreshQueueFromStorage(ctx);
  } else {
    commitQueueItems(ctx, next);
  }
}

function resolveMutationTimestamp<T extends BaseQueuedMutation>(
  explicitTimestamp: number | undefined,
  existingSameId: T | undefined,
  lastTimestampRef: { current: number },
  preserveSuperseded: boolean,
  now: () => number
): number {
  if (explicitTimestamp !== undefined) {
    if (!preserveSuperseded && explicitTimestamp > lastTimestampRef.current) {
      lastTimestampRef.current = explicitTimestamp;
    }
    return explicitTimestamp;
  }
  const currentNow = now();
  if (preserveSuperseded) return currentNow;
  const floor = Math.max(lastTimestampRef.current, existingSameId?.timestamp ?? 0);
  const next = currentNow > floor ? currentNow : floor + 1;
  lastTimestampRef.current = next;
  return next;
}

function buildEnqueuedMutation<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  item: Omit<T, "timestamp" | "retryCount"> & Partial<BaseQueuedMutation>,
  preserveSuperseded: boolean
): T {
  const existingSameId = ctx.allQueueRef.current.find((x) => x.id === item.id);
  const resolvedTimestamp = resolveMutationTimestamp(
    item.timestamp,
    existingSameId,
    ctx.lastTimestampRef,
    preserveSuperseded,
    ctx.nowRef.current
  );
  const initialAttempts = item.attempts ?? item.retryCount ?? 0;
  const resolvedScope = item.scope ?? ctx.scope;
  const candidate = {
    ...item,
    timestamp: resolvedTimestamp,
    retryCount: initialAttempts,
    attempts: initialAttempts,
    status: item.status ?? ("queued" as const),
    ...(resolvedScope !== undefined ? { scope: resolvedScope } : {}),
  } as T;
  const resolvedDedupeKey = candidate.dedupeKey ?? ctx.dedupeKeyRef.current?.(candidate);
  return resolvedDedupeKey !== undefined ? ({ ...candidate, dedupeKey: resolvedDedupeKey } as T) : candidate;
}

async function enqueueIntoStore<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  item: Omit<T, "timestamp" | "retryCount"> & Partial<BaseQueuedMutation>,
  preserveSuperseded: boolean = false,
  isCancelled?: () => boolean
): Promise<void> {
  if (isCancelled?.()) return;
  ctx.hasMutatedRef.current = true;
  if (!preserveSuperseded) ctx.mutationEpochRef.current += 1;
  const fullItem = buildEnqueuedMutation(ctx, item, preserveSuperseded);

  try {
    const { items, evicted } = await enqueueItemInDB(
      ctx.dbName,
      ctx.storeName,
      fullItem,
      ctx.safeMaxItems,
      preserveSuperseded,
      isCancelled
    );
    for (const dropped of evicted) ctx.onItemDroppedRef.current?.(dropped, "max_items");
    ctx.storageFallbackActiveRef.current = false;
    if (ctx.mountedRef.current) ctx.setStorageError(null);
    if (!isCancelled?.()) commitQueueItems(ctx, items);
  } catch {
    const existing = readFallbackExisting(ctx);
    if (isCancelled?.() || (preserveSuperseded && hasSupersededEntry(existing, fullItem))) {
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
  expectedEnqueuedAt?: number,
  recordTombstone: boolean = false,
  scopeFilter?: string
): Promise<boolean> {
  ctx.hasMutatedRef.current = true;
  if (recordTombstone) {
    ctx.mutationEpochRef.current += 1;
    recordBoundedEpoch(ctx.tombstonesRef.current, id, ctx.mutationEpochRef.current, ctx.maxTombstones);
  }
  try {
    const removed = await removeItemFromDB<T>(ctx.dbName, ctx.storeName, id, expectedEnqueuedAt, scopeFilter);
    ctx.storageFallbackActiveRef.current = false;
    if (ctx.mountedRef.current) ctx.setStorageError(null);
    await refreshQueueFromStorage(ctx);
    return removed;
  } catch {
    const existing = readFallbackExisting(ctx);
    const next = existing.filter((x) => {
      if (x.id !== id) return true;
      if (scopeFilter !== undefined && x.scope !== scopeFilter) return true;
      return expectedEnqueuedAt !== undefined && (x.timestamp ?? 0) > expectedEnqueuedAt;
    });
    await persistFallbackAndSync(ctx, next);
    return next.length !== existing.length;
  }
}

async function retryItemInStore<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  id: string
): Promise<boolean> {
  if (ctx.inFlightRef.current.has(id)) return false;
  ctx.hasMutatedRef.current = true;
  try {
    const { updated, items } = await retryItemInDB<T>(ctx.dbName, ctx.storeName, id, ctx.scope);
    if (updated) ctx.mutationEpochRef.current += 1;
    ctx.storageFallbackActiveRef.current = false;
    if (ctx.mountedRef.current) ctx.setStorageError(null);
    commitQueueItems(ctx, items);
    return updated;
  } catch {
    const existing = readFallbackExisting(ctx);
    let updated = false;
    const next = existing.map((item) => {
      if (item.id !== id || (ctx.scope !== undefined && item.scope !== ctx.scope)) return item;
      updated = true;
      return buildResetQueuedItem(item);
    });
    if (!updated) return false;
    ctx.mutationEpochRef.current += 1;
    await persistFallbackAndSync(ctx, next);
    return true;
  }
}

async function clearScopeInStore<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  targetScope: string
): Promise<void> {
  ctx.hasMutatedRef.current = true;
  ctx.mutationEpochRef.current += 1;
  const epoch = ctx.mutationEpochRef.current;
  recordBoundedEpoch(ctx.scopeClearEpochsRef.current, targetScope, epoch, ctx.maxTombstones);
  for (const item of ctx.allQueueRef.current) {
    if (item.scope === targetScope) {
      recordBoundedEpoch(ctx.tombstonesRef.current, item.id, epoch, ctx.maxTombstones);
    }
  }
  try {
    const remaining = await clearScopeInDB<T>(ctx.dbName, ctx.storeName, targetScope);
    ctx.storageFallbackActiveRef.current = false;
    if (ctx.mountedRef.current) ctx.setStorageError(null);
    commitQueueItems(ctx, remaining);
  } catch {
    await persistFallbackAndSync(ctx, readFallbackExisting(ctx).filter((x) => x.scope !== targetScope));
  }
}

async function clearAllStore<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>
): Promise<void> {
  ctx.hasMutatedRef.current = true;
  ctx.mutationEpochRef.current += 1;
  ctx.clearEpochRef.current += 1;
  try {
    await withStoreTx<void>(
      ctx.dbName,
      ctx.storeName,
      "readwrite",
      (store, _setResult, fail) => {
        const req = store.clear();
        req.onerror = () => fail(req.error || new Error("IndexedDB clear failed"));
      },
      undefined
    );
    ctx.storageFallbackActiveRef.current = false;
    if (ctx.mountedRef.current) ctx.setStorageError(null);
    await refreshQueueFromStorage(ctx);
  } catch {
    await persistFallbackAndSync(ctx, []);
  }
}

type SingleProcessOutcome = "ok" | "retried" | "dropped" | "failed" | "discarded";

async function settleTerminalFailure<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  item: T,
  nextAttempts: number,
  reason: OfflineQueueFailureReason,
  detail: string | undefined,
  expectedEnqueuedAt: number,
  isCancelled: () => boolean
): Promise<"dropped" | "failed" | "discarded"> {
  if (isCancelled()) return "discarded";
  if (ctx.retainFailed) {
    const failedItem = buildSettledMutation(item, "failed", nextAttempts, detail, undefined);
    await enqueueIntoStore(ctx, failedItem, true, isCancelled);
    if (isCancelled()) return "discarded";
    ctx.onItemFailedRef.current?.(failedItem, reason, detail);
    return "failed";
  }
  const removed = await removeFromStore(ctx, item.id, expectedEnqueuedAt, false);
  if (removed && !isCancelled()) {
    const reported =
      reason === "max_retries" ? buildSettledMutation(item, "queued", nextAttempts, detail, undefined) : item;
    ctx.onItemDroppedRef.current?.(reported, reason, detail);
  }
  return "dropped";
}

async function processSingleItem<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  item: T,
  activeHandler: (queued: T) => Promise<SyncOutcome> | SyncOutcome
): Promise<SingleProcessOutcome> {
  const expectedEnqueuedAt = item.timestamp ?? 0;
  const flightEpoch = ctx.mutationEpochRef.current;
  const flightClearEpoch = ctx.clearEpochRef.current;
  const isCancelled = () => isHookItemTombstoned(ctx, item, flightEpoch, flightClearEpoch);

  ctx.inFlightRef.current.set(item.id, expectedEnqueuedAt);
  commitQueueItems(ctx, ctx.allQueueRef.current);

  let outcome: { status: "ok" | "retry" | "drop"; detail?: string | undefined };
  try {
    outcome = normalizeOfflineOutcome(await activeHandler({ ...item, status: "sending" }));
  } catch (err) {
    outcome = classifyThrownOfflineError(err);
  } finally {
    ctx.inFlightRef.current.delete(item.id);
  }

  if (isCancelled()) return "discarded";
  if (outcome.status === "ok") {
    await removeFromStore(ctx, item.id, expectedEnqueuedAt, false);
    return "ok";
  }

  const prevAttempts = item.attempts ?? item.retryCount ?? 0;
  const nextAttempts = prevAttempts + 1;
  if (outcome.status === "drop" || nextAttempts >= ctx.safeMaxRetries) {
    const reason: OfflineQueueFailureReason = outcome.status === "drop" ? "non_retryable" : "max_retries";
    return settleTerminalFailure(ctx, item, nextAttempts, reason, outcome.detail, expectedEnqueuedAt, isCancelled);
  }

  const delayMs = computeOfflineBackoffMs(prevAttempts, ctx.baseBackoffMs, ctx.maxBackoffMs);
  const nextRetryAt = delayMs > 0 ? ctx.nowRef.current() + delayMs : undefined;
  const updated = buildSettledMutation(item, "queued", nextAttempts, outcome.detail, nextRetryAt);
  try {
    await enqueueIntoStore(ctx, updated, true, isCancelled);
    return isCancelled() ? "discarded" : "retried";
  } catch {
    return "retried";
  }
}

function isHookItemEligible<T extends BaseQueuedMutation>(
  item: T,
  scope: string | undefined,
  currentNow: number
): boolean {
  if (scope !== undefined && item.scope !== scope) return false;
  if (item.status === "failed" || item.status === "sending") return false;
  return item.nextRetryAt === undefined || item.nextRetryAt <= currentNow;
}

async function flushQueuedItems<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  activeHandler: (queued: T) => Promise<SyncOutcome> | SyncOutcome
): Promise<OfflineQueueFlushResult> {
  const startClearEpoch = ctx.clearEpochRef.current;
  const startMutationEpoch = ctx.mutationEpochRef.current;
  const currentItems = await refreshQueueFromStorage(ctx);

  let successCount = 0;
  let failedCount = 0;
  let retriedCount = 0;
  let droppedCount = 0;
  let skippedCount = 0;
  let retainedFailedCount = 0;

  for (const item of currentItems) {
    if (ctx.clearEpochRef.current !== startClearEpoch) break;
    if (
      isHookItemTombstoned(ctx, item, startMutationEpoch, startClearEpoch) ||
      !isHookItemEligible(item, ctx.scope, ctx.nowRef.current())
    ) {
      skippedCount += 1;
      continue;
    }
    const result = await processSingleItem(ctx, item, activeHandler);
    if (result === "ok") successCount += 1;
    else if (result === "dropped") {
      droppedCount += 1;
      failedCount += 1;
    } else if (result === "failed") {
      retainedFailedCount += 1;
      failedCount += 1;
    } else if (result === "retried") {
      retriedCount += 1;
      failedCount += 1;
    }
  }
  return { successCount, failedCount, retriedCount, droppedCount, skippedCount, retainedFailedCount };
}

function normalizePositiveOption(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(1, Math.floor(value)) : fallback;
}

function normalizeNonNegativeOption(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : fallback;
}

function useOfflineQueueContext<T extends BaseQueuedMutation>(
  options: UseOfflineQueueOptions<T>,
  setAllQueue: (next: T[]) => void,
  setStorageError: (err: Error | null) => void
) {
  const dbName = options.dbName ?? "react_libs_offline";
  const storeName = options.storeName ?? "mutation_queue";
  const fallbackKey = `${dbName}_${storeName}_fallback`;
  const safeMaxRetries = normalizePositiveOption(options.maxRetries, 5);
  const safeMaxItems =
    options.maxItems !== undefined && Number.isFinite(options.maxItems) && options.maxItems > 0
      ? Math.floor(options.maxItems)
      : undefined;
  const retainFailed = options.retainFailed ?? false;
  const baseBackoffMs = normalizeNonNegativeOption(options.baseBackoffMs, 0);
  const maxBackoffMs = normalizeNonNegativeOption(
    options.maxBackoffMs,
    Math.max(DEFAULT_MAX_BACKOFF_MS, baseBackoffMs)
  );
  const maxTombstones = normalizePositiveOption(options.maxTombstones, DEFAULT_MAX_TOMBSTONES);
  const scope = options.scope;

  const mountedRef = useRef(true);
  const hasMutatedRef = useRef(false);
  const allQueueRef = useRef<T[]>([]);
  const lastTimestampRef = useRef(0);
  const storageFallbackActiveRef = useRef(false);
  const mutationEpochRef = useRef(0);
  const clearEpochRef = useRef(0);
  const inFlightRef = useRef<Map<string, number>>(new Map());
  const tombstonesRef = useRef<Map<string, number>>(new Map());
  const scopeClearEpochsRef = useRef<Map<string, number>>(new Map());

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
      retainFailed,
      baseBackoffMs,
      maxBackoffMs,
      scope,
      maxTombstones,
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
      nowRef,
      dedupeKeyRef,
      onStorageErrorRef,
      onItemDroppedRef,
      onItemFailedRef,
      setAllQueue,
      setStorageError,
    }),
    [
      dbName,
      storeName,
      fallbackKey,
      safeMaxItems,
      safeMaxRetries,
      retainFailed,
      baseBackoffMs,
      maxBackoffMs,
      scope,
      maxTombstones,
      setAllQueue,
      setStorageError,
    ]
  );

  useEffect(() => {
    let active = true;
    const ctx = getCtx();
    fetchItemsFromDB<T>(dbName, storeName)
      .then((items) => {
        if (active && !hasMutatedRef.current) commitQueueItems(ctx, items);
      })
      .catch(() => {
        if (active && !hasMutatedRef.current) commitQueueItems(ctx, getLocalFallback<T>(fallbackKey));
      });
    return () => {
      active = false;
    };
  }, [dbName, storeName, fallbackKey, getCtx]);

  return { getCtx, mountedRef, syncHandlerRef, nowRef };
}

function useOnlineAutoSync(
  autoSyncOnOnline: boolean,
  flushQueue: () => Promise<OfflineQueueFlushResult>
): boolean {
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

function findEarliestNextRetryAt<T extends BaseQueuedMutation>(items: T[]): number | null {
  let earliest: number | null = null;
  for (const item of items) {
    if (item.status === "failed" || item.status === "sending") continue;
    if (typeof item.nextRetryAt === "number" && Number.isFinite(item.nextRetryAt)) {
      if (earliest === null || item.nextRetryAt < earliest) earliest = item.nextRetryAt;
    }
  }
  return earliest;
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
      return {
        successCount: 0,
        failedCount: 0,
        retriedCount: 0,
        droppedCount: 0,
        skippedCount: 0,
        retainedFailedCount: 0,
      };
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
  const earliestNextRetryAt = useMemo(() => findEarliestNextRetryAt(queue), [queue]);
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
