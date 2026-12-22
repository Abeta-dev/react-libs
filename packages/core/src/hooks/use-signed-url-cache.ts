"use client";

import * as React from "react";
import { extractErrorMessage } from "../lib/http";
import { safeHttpUrl } from "../lib/url";

export interface SignedUrlEntry {
  /** Resolved signed HTTP(S) URL. */
  url: string;
  /** Expiration timestamp in milliseconds since Unix epoch. */
  expiresAtMs: number;
}

export type SignedUrlBatchResolver = (
  ids: string[],
  signal: AbortSignal
) => Promise<Record<string, SignedUrlEntry | null | undefined>>;

export interface UseSignedUrlCacheOptions {
  /** Batch resolver invoked with deduplicated ID chunks and an unmount-linked AbortSignal. */
  resolveBatch: SignedUrlBatchResolver;
  /** Optional list of IDs to proactively resolve and refresh prior to expiration. */
  ids?: readonly string[] | undefined;
  /** Maximum IDs requested per `resolveBatch` call (default: `20`). */
  batchSize?: number | undefined;
  /** Pre-expiry refresh lead window in milliseconds (default: `60_000`). */
  refreshSkewMs?: number | undefined;
  /** Maximum cached entries retained via bounded LRU eviction (default: `200`). */
  maxEntries?: number | undefined;
  /** Enable or pause proactive resolution and pre-expiry refresh (default: `true`). */
  enabled?: boolean | undefined;
  /** Clock provider returning epoch milliseconds (default: `Date.now`). */
  now?: (() => number) | undefined;
  /** Optional callback invoked when a non-abort batch resolution error occurs. */
  onError?: ((error: Error, failedIds: string[]) => void) | undefined;
}

export interface SignedUrlInvalidateOptions {
  /** Whether to immediately re-request a fresh URL after evicting (default: `true`). */
  refetch?: boolean | undefined;
}

export interface UseSignedUrlCacheResult {
  /** Immutable snapshot map of cached signed entries keyed by ID. */
  entries: ReadonlyMap<string, SignedUrlEntry>;
  /** Returns the cached URL for `id` if present and not expired, otherwise `undefined`. */
  getUrl: (id: string) => string | undefined;
  /** Returns the cached entry for `id` if present and not expired, otherwise `undefined`. */
  getEntry: (id: string) => SignedUrlEntry | undefined;
  /** Imperatively resolves one or more IDs with chunking, coalescing, and pre-expiry checks. */
  ensure: (ids: readonly string[]) => Promise<void>;
  /** Evicts `id` (e.g. after a 403/media error) and optionally triggers immediate re-resolution. */
  invalidate: (id: string, options?: SignedUrlInvalidateOptions) => void;
  /** Evicts all cached entries and aborts active requests. */
  clear: () => void;
  /** `true` while one or more batch resolution requests are in flight. */
  isLoading: boolean;
}

interface StoredCacheRecord {
  entry: SignedUrlEntry;
  resolvedAtMs: number;
  refreshAtMs: number;
}

interface CacheInternals {
  records: Map<string, StoredCacheRecord>;
  inFlight: Map<string, Promise<void>>;
  generations: Map<string, number>;
  attemptedExpiry: Map<string, number>;
  activeRuns: Set<symbol>;
  epoch: number;
  mounted: boolean;
  controller: AbortController | null;
}

interface CacheRuntimeConfig {
  resolveBatch: SignedUrlBatchResolver;
  batchSize: number;
  refreshSkewMs: number;
  maxEntries: number;
  now: () => number;
  onError: ((error: Error, failedIds: string[]) => void) | undefined;
}

const DEFAULT_BATCH_SIZE = 20;
const DEFAULT_REFRESH_SKEW_MS = 60_000;
const DEFAULT_MAX_ENTRIES = 200;
const MAX_TIMEOUT_MS = 2_147_483_647;
const MIN_SHORT_TTL_REFRESH_MS = 250;

function toPositiveInt(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 1
    ? Math.floor(value)
    : fallback;
}

function toNonNegativeMs(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function isAbortedError(error: unknown, signal: AbortSignal): boolean {
  if (signal.aborted) return true;
  if (error instanceof Error && error.name === "AbortError") return true;
  return (
    typeof DOMException !== "undefined" &&
    error instanceof DOMException &&
    error.name === "AbortError"
  );
}

function dedupeIds(ids: readonly string[] | undefined): string[] {
  if (!ids || ids.length === 0) return [];
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const id of ids) {
    if (id && !seen.has(id)) {
      seen.add(id);
      unique.push(id);
    }
  }
  return unique;
}

function sliceIntoBatches(ids: readonly string[], batchSize: number): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += batchSize) {
    chunks.push(ids.slice(i, i + batchSize));
  }
  return chunks;
}

function readValidEntry(
  batch: Record<string, SignedUrlEntry | null | undefined>,
  id: string
): SignedUrlEntry | null {
  if (!Object.hasOwn(batch, id)) return null;
  const raw = Object.getOwnPropertyDescriptor(batch, id)?.value;
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const rawUrl = Object.getOwnPropertyDescriptor(record, "url")?.value;
  const expiresAtMs = Object.getOwnPropertyDescriptor(record, "expiresAtMs")?.value;
  if (typeof rawUrl !== "string") return null;
  const safeUrl = safeHttpUrl(rawUrl);
  if (!safeUrl) return null;
  if (typeof expiresAtMs !== "number" || !Number.isFinite(expiresAtMs)) return null;
  return { url: safeUrl, expiresAtMs };
}

function computeRefreshAtMs(expiresAtMs: number, resolvedAtMs: number, skewMs: number): number {
  const leadTarget = expiresAtMs - skewMs;
  if (leadTarget > resolvedAtMs) return leadTarget;
  const remaining = expiresAtMs - resolvedAtMs;
  if (remaining <= 0) return expiresAtMs;
  return resolvedAtMs + Math.max(MIN_SHORT_TTL_REFRESH_MS, Math.floor(remaining / 2));
}

function getEffectiveRefreshAtMs(record: StoredCacheRecord, skewMs: number): number {
  const dynamicTarget = record.entry.expiresAtMs - skewMs;
  if (dynamicTarget > record.resolvedAtMs) return dynamicTarget;
  return record.refreshAtMs;
}

function snapshotEntries(records: Map<string, StoredCacheRecord>): ReadonlyMap<string, SignedUrlEntry> {
  const out = new Map<string, SignedUrlEntry>();
  for (const [id, rec] of records.entries()) {
    out.set(id, rec.entry);
  }
  return out;
}

function evictExcessRecords(internals: CacheInternals, maxEntries: number): boolean {
  let evicted = false;
  while (internals.records.size > maxEntries) {
    const oldest = internals.records.keys().next().value;
    if (oldest === undefined) break;
    internals.records.delete(oldest);
    internals.attemptedExpiry.delete(oldest);
    if (!internals.inFlight.has(oldest)) {
      internals.generations.delete(oldest);
    }
    evicted = true;
  }
  return evicted;
}

function writeLruRecord(
  internals: CacheInternals,
  id: string,
  entry: SignedUrlEntry,
  config: CacheRuntimeConfig
): void {
  const nowMs = config.now();
  if (internals.records.has(id)) {
    internals.records.delete(id);
  }
  internals.records.set(id, {
    entry,
    resolvedAtMs: nowMs,
    refreshAtMs: computeRefreshAtMs(entry.expiresAtMs, nowMs, config.refreshSkewMs),
  });
  internals.attemptedExpiry.delete(id);
  evictExcessRecords(internals, config.maxEntries);
}

function applyResolvedChunk(
  chunk: readonly string[],
  batch: Record<string, SignedUrlEntry | null | undefined>,
  capturedGenerations: Map<string, number>,
  internals: CacheInternals,
  config: CacheRuntimeConfig
): boolean {
  if (!batch || typeof batch !== "object") return false;
  let mutated = false;
  for (const id of chunk) {
    if ((internals.generations.get(id) ?? 0) !== (capturedGenerations.get(id) ?? 0)) {
      continue;
    }
    const entry = readValidEntry(batch, id);
    if (entry) {
      writeLruRecord(internals, id, entry, config);
      mutated = true;
    }
  }
  return mutated;
}

function getOrCreateController(internals: CacheInternals): AbortController | null {
  if (!internals.mounted) return null;
  if (!internals.controller || internals.controller.signal.aborted) {
    internals.controller = new AbortController();
  }
  return internals.controller;
}

async function resolveSingleChunk(
  chunk: string[],
  controller: AbortController,
  capturedEpoch: number,
  capturedGens: Map<string, number>,
  internals: CacheInternals,
  configRef: React.RefObject<CacheRuntimeConfig>,
  setEntries: React.Dispatch<React.SetStateAction<ReadonlyMap<string, SignedUrlEntry>>>
): Promise<void> {
  try {
    const batch = await configRef.current.resolveBatch(chunk, controller.signal);
    if (controller.signal.aborted || internals.epoch !== capturedEpoch) return;
    if (applyResolvedChunk(chunk, batch, capturedGens, internals, configRef.current)) {
      setEntries(snapshotEntries(internals.records));
    }
  } catch (err: unknown) {
    if (isAbortedError(err, controller.signal) || internals.epoch !== capturedEpoch) return;
    const normalized = err instanceof Error ? err : new Error(extractErrorMessage(err));
    configRef.current.onError?.(normalized, chunk);
  }
}

function clearInFlightIds(
  ids: readonly string[],
  internals: CacheInternals,
  promise: Promise<void> | null
): void {
  if (!promise) return;
  for (const id of ids) {
    if (internals.inFlight.get(id) === promise) {
      internals.inFlight.delete(id);
    }
  }
}

async function resolveMissingChunks(
  missing: string[],
  controller: AbortController,
  internals: CacheInternals,
  configRef: React.RefObject<CacheRuntimeConfig>,
  setEntries: React.Dispatch<React.SetStateAction<ReadonlyMap<string, SignedUrlEntry>>>,
  setIsLoading: React.Dispatch<React.SetStateAction<boolean>>,
  promiseBox: { current: Promise<void> | null }
): Promise<void> {
  const capturedEpoch = internals.epoch;
  const capturedGens = new Map<string, number>();
  for (const id of missing) {
    capturedGens.set(id, internals.generations.get(id) ?? 0);
  }

  const runToken = Symbol("signed-url-run");
  internals.activeRuns.add(runToken);
  setIsLoading(true);
  try {
    const chunks = sliceIntoBatches(missing, configRef.current.batchSize);
    for (const chunk of chunks) {
      if (controller.signal.aborted || internals.epoch !== capturedEpoch) return;
      await resolveSingleChunk(chunk, controller, capturedEpoch, capturedGens, internals, configRef, setEntries);
      clearInFlightIds(chunk, internals, promiseBox.current);
    }
  } finally {
    clearInFlightIds(missing, internals, promiseBox.current);
    internals.activeRuns.delete(runToken);
    if (internals.mounted) setIsLoading(internals.activeRuns.size > 0);
  }
}

function computeNextRefreshPlan(
  targetIds: readonly string[],
  internals: CacheInternals,
  nowMs: number,
  skewMs: number
): { dueIds: string[]; nextDelayMs: number | null } {
  const dueIds: string[] = [];
  let nextDelayMs: number | null = null;

  for (const id of targetIds) {
    const record = internals.records.get(id);
    if (!record || record.entry.expiresAtMs <= nowMs) continue;
    if (internals.attemptedExpiry.get(id) === record.entry.expiresAtMs) continue;

    const refreshAtMs = getEffectiveRefreshAtMs(record, skewMs);
    if (refreshAtMs <= nowMs) {
      dueIds.push(id);
      continue;
    }
    const delay = Math.min(MAX_TIMEOUT_MS, Math.max(MIN_SHORT_TTL_REFRESH_MS, refreshAtMs - nowMs));
    if (nextDelayMs === null || delay < nextDelayMs) {
      nextDelayMs = delay;
    }
  }
  return { dueIds, nextDelayMs };
}

function triggerDueRefresh(
  dueIds: string[],
  internals: CacheInternals,
  ensure: (ids: readonly string[]) => Promise<void>
): void {
  for (const id of dueIds) {
    const record = internals.records.get(id);
    if (record) internals.attemptedExpiry.set(id, record.entry.expiresAtMs);
  }
  void ensure(dueIds);
}

function usePreExpiryRefreshEffect(
  enabled: boolean,
  entries: ReadonlyMap<string, SignedUrlEntry>,
  hasExplicitIds: boolean,
  normalizedIds: readonly string[],
  safeSkewMs: number,
  internalsRef: React.RefObject<CacheInternals>,
  configRef: React.RefObject<CacheRuntimeConfig>,
  ensure: (ids: readonly string[]) => Promise<void>
): void {
  React.useEffect(() => {
    if (!enabled || entries.size === 0) return;
    const internals = internalsRef.current;
    const targetIds = hasExplicitIds ? normalizedIds : Array.from(internals.records.keys());
    if (targetIds.length === 0) return;

    let cancelled = false;
    let timer: ReturnType<typeof globalThis.setTimeout> | null = null;

    const evaluateAndSchedule = (skewMs: number) => {
      if (cancelled) return;
      const plan = computeNextRefreshPlan(targetIds, internals, configRef.current.now(), skewMs);
      if (plan.dueIds.length > 0) {
        triggerDueRefresh(plan.dueIds, internals, ensure);
      }
      if (plan.nextDelayMs !== null) {
        timer = globalThis.setTimeout(() => {
          timer = null;
          evaluateAndSchedule(configRef.current.refreshSkewMs);
        }, plan.nextDelayMs);
      }
    };

    evaluateAndSchedule(safeSkewMs);

    return () => {
      cancelled = true;
      if (timer !== null) globalThis.clearTimeout(timer);
    };
  }, [enabled, entries, hasExplicitIds, normalizedIds, safeSkewMs, internalsRef, configRef, ensure]);
}

function collectResolutionTargets(
  unique: readonly string[],
  internals: CacheInternals,
  nowMs: number,
  skewMs: number
): { existingPromises: Set<Promise<void>>; missing: string[] } {
  const existingPromises = new Set<Promise<void>>();
  const missing: string[] = [];

  for (const id of unique) {
    const record = internals.records.get(id);
    if (record && getEffectiveRefreshAtMs(record, skewMs) > nowMs && record.entry.expiresAtMs > nowMs) {
      continue;
    }
    const inflight = internals.inFlight.get(id);
    if (inflight) {
      existingPromises.add(inflight);
      continue;
    }
    missing.push(id);
  }
  return { existingPromises, missing };
}

function useCacheActions(
  internalsRef: React.RefObject<CacheInternals>,
  configRef: React.RefObject<CacheRuntimeConfig>,
  setEntries: React.Dispatch<React.SetStateAction<ReadonlyMap<string, SignedUrlEntry>>>,
  setIsLoading: React.Dispatch<React.SetStateAction<boolean>>
) {
  const ensure = React.useCallback(async (requestedIds: readonly string[]): Promise<void> => {
    const internals = internalsRef.current;
    const unique = dedupeIds(requestedIds);
    if (unique.length === 0 || !internals.mounted) return;

    const { existingPromises, missing } = collectResolutionTargets(
      unique,
      internals,
      configRef.current.now(),
      configRef.current.refreshSkewMs
    );

    if (missing.length > 0) {
      const controller = getOrCreateController(internals);
      if (controller) {
        const promiseBox: { current: Promise<void> | null } = { current: null };
        const runPromise = resolveMissingChunks(
          missing,
          controller,
          internals,
          configRef,
          setEntries,
          setIsLoading,
          promiseBox
        );
        promiseBox.current = runPromise;
        for (const id of missing) internals.inFlight.set(id, runPromise);
        existingPromises.add(runPromise);
      }
    }

    if (existingPromises.size > 0) await Promise.all(existingPromises);
  }, [internalsRef, configRef, setEntries, setIsLoading]);

  const invalidate = React.useCallback(
    (id: string, invalidateOptions?: SignedUrlInvalidateOptions): void => {
      if (!id) return;
      const internals = internalsRef.current;
      internals.generations.set(id, (internals.generations.get(id) ?? 0) + 1);
      internals.inFlight.delete(id);
      internals.attemptedExpiry.delete(id);
      if (internals.records.delete(id)) {
        setEntries(snapshotEntries(internals.records));
      }
      if (invalidateOptions?.refetch !== false && internals.mounted) {
        void ensure([id]);
      }
    },
    [ensure, internalsRef, setEntries]
  );

  const clear = React.useCallback((): void => {
    const internals = internalsRef.current;
    internals.epoch += 1;
    internals.controller?.abort();
    internals.controller = internals.mounted ? new AbortController() : null;
    internals.records.clear();
    internals.inFlight.clear();
    internals.generations.clear();
    internals.attemptedExpiry.clear();
    internals.activeRuns.clear();
    setIsLoading(false);
    setEntries(new Map());
  }, [internalsRef, setEntries, setIsLoading]);

  return { ensure, invalidate, clear };
}

function useSignedUrlLifecycle(
  config: CacheRuntimeConfig,
  setEntries: React.Dispatch<React.SetStateAction<ReadonlyMap<string, SignedUrlEntry>>>
) {
  const internalsRef = React.useRef<CacheInternals>({
    records: new Map(),
    inFlight: new Map(),
    generations: new Map(),
    attemptedExpiry: new Map(),
    activeRuns: new Set(),
    epoch: 0,
    mounted: false,
    controller: null,
  });

  const configRef = React.useRef<CacheRuntimeConfig>(config);

  React.useEffect(() => {
    configRef.current = config;
  }, [config]);

  React.useEffect(() => {
    const internals = internalsRef.current;
    internals.mounted = true;
    const ctrl = new AbortController();
    internals.controller = ctrl;
    return () => {
      internals.mounted = false;
      internals.epoch += 1;
      internals.controller?.abort();
      ctrl.abort();
      internals.controller = null;
      internals.inFlight.clear();
      internals.activeRuns.clear();
    };
  }, []);

  React.useEffect(() => {
    if (evictExcessRecords(internalsRef.current, config.maxEntries)) {
      setEntries(snapshotEntries(internalsRef.current.records));
    }
  }, [config.maxEntries, setEntries]);

  return { internalsRef, configRef };
}

/**
 * Chunked batch resolver and pre-expiry LRU cache for signed media URLs.
 *
 * Supports fail-closed `safeHttpUrl` validation, bounded LRU eviction (`maxEntries`),
 * concurrent request coalescing, proactive pre-expiry refresh (`refreshSkewMs`) with
 * 32-bit timer rescheduling, single-ID invalidation on 403/load errors, and clean
 * `AbortController` cancellation on unmount.
 */
export function useSignedUrlCache(options: UseSignedUrlCacheOptions): UseSignedUrlCacheResult {
  const { resolveBatch, ids, batchSize, refreshSkewMs, maxEntries, enabled = true, now = Date.now, onError } = options;

  const safeBatchSize = toPositiveInt(batchSize, DEFAULT_BATCH_SIZE);
  const safeSkewMs = toNonNegativeMs(refreshSkewMs, DEFAULT_REFRESH_SKEW_MS);
  const safeMaxEntries = toPositiveInt(maxEntries, DEFAULT_MAX_ENTRIES);

  const [entries, setEntries] = React.useState<ReadonlyMap<string, SignedUrlEntry>>(() => new Map());
  const [isLoading, setIsLoading] = React.useState(false);

  const runtimeConfig = React.useMemo<CacheRuntimeConfig>(
    () => ({ resolveBatch, batchSize: safeBatchSize, refreshSkewMs: safeSkewMs, maxEntries: safeMaxEntries, now, onError }),
    [resolveBatch, safeBatchSize, safeSkewMs, safeMaxEntries, now, onError]
  );

  const { internalsRef, configRef } = useSignedUrlLifecycle(runtimeConfig, setEntries);
  const { ensure, invalidate, clear } = useCacheActions(internalsRef, configRef, setEntries, setIsLoading);

  const idsKey = ids && ids.length > 0 ? JSON.stringify(dedupeIds(ids)) : "";
  const stableIds = React.useMemo<string[]>(
    () => (idsKey ? (JSON.parse(idsKey) as string[]) : []),
    [idsKey]
  );

  React.useEffect(() => {
    if (enabled && stableIds.length > 0) void ensure(stableIds);
  }, [enabled, stableIds, ensure]);

  usePreExpiryRefreshEffect(enabled, entries, ids !== undefined, stableIds, safeSkewMs, internalsRef, configRef, ensure);

  const getEntry = React.useCallback(
    (id: string): SignedUrlEntry | undefined => {
      if (!id || entries.size === 0) return undefined;
      const entry = entries.get(id);
      return entry && entry.expiresAtMs > now() ? entry : undefined;
    },
    [entries, now]
  );

  const getUrl = React.useCallback((id: string): string | undefined => getEntry(id)?.url, [getEntry]);

  return { entries, getUrl, getEntry, ensure, invalidate, clear, isLoading };
}
