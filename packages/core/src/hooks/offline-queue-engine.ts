import {
  isEpochTombstoned,
  isPendingItemEligible,
  recordBoundedEpoch,
} from "../lib/offline-queue-helpers";
import {
  classifyThrownOfflineError,
  computeOfflineBackoffMs,
  normalizeOfflineOutcome,
} from "../lib/offline-retry-queue";
import {
  applyDedupeAndBound,
  applySettledUpdateInMemory,
  buildResetQueuedItem,
  buildSettledMutation,
  clearScopeInDB,
  enqueueItemInDB,
  fetchItemsFromDB,
  getLocalFallback,
  normalizeHydratedList,
  removeItemFromDB,
  retryItemInDB,
  setLocalFallback,
  updateSettledItemInDB,
  withStoreTx,
  type HookInFlightEntry,
} from "./offline-queue-storage";
import type {
  BaseQueuedMutation,
  OfflineQueueDropReason,
  OfflineQueueFailureReason,
  OfflineQueueFlushResult,
  SyncOutcome,
} from "./offline-queue-types";

export interface OfflineQueueStoreContext<T extends BaseQueuedMutation> {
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
  inFlightRef: { readonly current: Map<string, HookInFlightEntry> };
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

export function isOffline(): boolean {
  return typeof navigator !== "undefined" && !navigator.onLine;
}

function isHookItemTombstoned<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  item: T,
  flightEpoch: number,
  flightClearEpoch: number
): boolean {
  return isEpochTombstoned({
    clearEpoch: ctx.clearEpochRef.current,
    flightClearEpoch,
    tombstones: ctx.tombstonesRef.current,
    scopeClearEpochs: ctx.scopeClearEpochsRef.current,
    id: item.id,
    scope: item.scope,
    flightEpoch,
  });
}

export function commitQueueItems<T extends BaseQueuedMutation>(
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

export async function refreshQueueFromStorage<T extends BaseQueuedMutation>(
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
  now: () => number
): number {
  if (explicitTimestamp !== undefined) {
    if (explicitTimestamp > lastTimestampRef.current) {
      lastTimestampRef.current = explicitTimestamp;
    }
    return explicitTimestamp;
  }
  const currentNow = now();
  const floor = Math.max(lastTimestampRef.current, existingSameId?.timestamp ?? 0);
  const next = currentNow > floor ? currentNow : floor + 1;
  lastTimestampRef.current = next;
  return next;
}

function buildEnqueuedMutation<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  item: Omit<T, "timestamp" | "retryCount"> & Partial<BaseQueuedMutation>
): T {
  const existingSameId = ctx.allQueueRef.current.find((x) => x.id === item.id);
  const resolvedTimestamp = resolveMutationTimestamp(
    item.timestamp,
    existingSameId,
    ctx.lastTimestampRef,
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

export async function enqueueIntoStore<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  item: Omit<T, "timestamp" | "retryCount"> & Partial<BaseQueuedMutation>
): Promise<void> {
  ctx.hasMutatedRef.current = true;
  ctx.mutationEpochRef.current += 1;
  const fullItem = buildEnqueuedMutation(ctx, item);

  try {
    const { items, evicted } = await enqueueItemInDB(
      ctx.dbName,
      ctx.storeName,
      fullItem,
      ctx.safeMaxItems
    );
    for (const dropped of evicted) ctx.onItemDroppedRef.current?.(dropped, "max_items");
    ctx.storageFallbackActiveRef.current = false;
    if (ctx.mountedRef.current) ctx.setStorageError(null);
    commitQueueItems(ctx, items);
  } catch {
    const existing = readFallbackExisting(ctx);
    const { next, evicted } = applyDedupeAndBound(existing, fullItem, ctx.safeMaxItems);
    for (const dropped of evicted) ctx.onItemDroppedRef.current?.(dropped, "max_items");
    await persistFallbackAndSync(ctx, next);
  }
}

async function settleItemInStore<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  settledItem: T,
  isCancelled: () => boolean
): Promise<boolean> {
  if (isCancelled()) return false;
  ctx.hasMutatedRef.current = true;

  try {
    const { updated, items } = await updateSettledItemInDB(
      ctx.dbName,
      ctx.storeName,
      settledItem,
      isCancelled
    );
    ctx.storageFallbackActiveRef.current = false;
    if (ctx.mountedRef.current) ctx.setStorageError(null);
    if (!isCancelled()) commitQueueItems(ctx, items);
    return updated && !isCancelled();
  } catch {
    const existing = readFallbackExisting(ctx);
    if (isCancelled()) return false;
    const { updated, items } = applySettledUpdateInMemory(existing, settledItem);
    if (!updated) {
      commitQueueItems(ctx, existing);
      return false;
    }
    await persistFallbackAndSync(ctx, items);
    return !isCancelled();
  }
}

function shouldRecordDiscardTombstone<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  id: string,
  scopeFilter: string | undefined
): boolean {
  if (scopeFilter === undefined) return true;
  const inFlight = ctx.inFlightRef.current.get(id);
  if (inFlight && inFlight.scope === scopeFilter) return true;
  return ctx.allQueueRef.current.some((item) => item.id === id && item.scope === scopeFilter);
}

export async function removeFromStore<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  id: string,
  expectedEnqueuedAt?: number,
  recordTombstone: boolean = false,
  scopeFilter?: string
): Promise<boolean> {
  ctx.hasMutatedRef.current = true;
  let tombstoned = false;
  const markTombstone = () => {
    if (!recordTombstone || tombstoned) return;
    tombstoned = true;
    ctx.mutationEpochRef.current += 1;
    recordBoundedEpoch(ctx.tombstonesRef.current, id, ctx.mutationEpochRef.current, ctx.maxTombstones);
  };
  if (recordTombstone && shouldRecordDiscardTombstone(ctx, id, scopeFilter)) {
    markTombstone();
  }
  try {
    const removed = await removeItemFromDB<T>(ctx.dbName, ctx.storeName, id, expectedEnqueuedAt, scopeFilter);
    if (removed) markTombstone();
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
    const removed = next.length !== existing.length;
    if (removed) markTombstone();
    await persistFallbackAndSync(ctx, next);
    return removed;
  }
}

export async function retryItemInStore<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  id: string
): Promise<boolean> {
  const isInFlightInScope = () => {
    const entry = ctx.inFlightRef.current.get(id);
    return entry !== undefined && (ctx.scope === undefined || entry.scope === ctx.scope);
  };
  if (isInFlightInScope()) return false;
  ctx.hasMutatedRef.current = true;
  try {
    const { updated, items } = await retryItemInDB<T>(
      ctx.dbName,
      ctx.storeName,
      id,
      ctx.scope,
      isInFlightInScope
    );
    if (updated) ctx.mutationEpochRef.current += 1;
    ctx.storageFallbackActiveRef.current = false;
    if (ctx.mountedRef.current) ctx.setStorageError(null);
    commitQueueItems(ctx, items);
    return updated;
  } catch {
    const existing = readFallbackExisting(ctx);
    let updated = false;
    const next = existing.map((item) => {
      if (
        item.id !== id ||
        item.status === "sending" ||
        (ctx.scope !== undefined && item.scope !== ctx.scope)
      ) {
        return item;
      }
      updated = true;
      return buildResetQueuedItem(item);
    });
    if (!updated) return false;
    ctx.mutationEpochRef.current += 1;
    await persistFallbackAndSync(ctx, next);
    return true;
  }
}

export async function clearScopeInStore<T extends BaseQueuedMutation>(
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

export async function clearAllStore<T extends BaseQueuedMutation>(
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
    const persisted = await settleItemInStore(ctx, failedItem, isCancelled);
    if (!persisted || isCancelled()) return "discarded";
    ctx.onItemFailedRef.current?.(failedItem, reason, detail);
    return "failed";
  }
  const removed = await removeFromStore(ctx, item.id, expectedEnqueuedAt, false);
  if (removed && !isCancelled()) {
    const reported =
      reason === "max_retries" ? buildSettledMutation(item, "queued", nextAttempts, detail, undefined) : item;
    ctx.onItemDroppedRef.current?.(reported, reason, detail);
  }
  return removed ? "dropped" : "discarded";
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

  ctx.inFlightRef.current.set(item.id, { timestamp: expectedEnqueuedAt, scope: item.scope });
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
    const saved = await settleItemInStore(ctx, updated, isCancelled);
    return !saved || isCancelled() ? "discarded" : "retried";
  } catch {
    return "retried";
  }
}

export async function flushQueuedItems<T extends BaseQueuedMutation>(
  ctx: OfflineQueueStoreContext<T>,
  activeHandler: (queued: T) => Promise<SyncOutcome> | SyncOutcome
): Promise<OfflineQueueFlushResult> {
  const startClearEpoch = ctx.clearEpochRef.current;
  const startMutationEpoch = ctx.mutationEpochRef.current;
  const snapshot = await refreshQueueFromStorage(ctx);

  let successCount = 0;
  let failedCount = 0;
  let retriedCount = 0;
  let droppedCount = 0;
  let skippedCount = 0;
  let retainedFailedCount = 0;

  for (const snapshotItem of snapshot) {
    if (ctx.clearEpochRef.current !== startClearEpoch) break;
    const liveItem = ctx.allQueueRef.current.find(
      (candidate) =>
        candidate.id === snapshotItem.id &&
        (candidate.timestamp ?? 0) === (snapshotItem.timestamp ?? 0)
    );
    if (!liveItem) continue;
    if (
      isHookItemTombstoned(ctx, liveItem, startMutationEpoch, startClearEpoch) ||
      !isPendingItemEligible(liveItem, ctx.scope, false, ctx.nowRef.current())
    ) {
      skippedCount += 1;
      continue;
    }
    const result = await processSingleItem(ctx, liveItem, activeHandler);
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
