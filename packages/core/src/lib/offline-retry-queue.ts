import {
  DEFAULT_MAX_BACKOFF_MS,
  DEFAULT_MAX_TOMBSTONES,
  findEarliestPendingRetryAt,
  isEpochTombstoned,
  isPendingItemEligible,
  normalizeNonNegativeMs,
  normalizePositiveInt,
  recordBoundedEpoch,
} from "./offline-queue-helpers";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export type OfflineRetryStatus = "queued" | "sending" | "failed";

export interface OfflineRetryEntry<T> {
  id: string;
  payload: T;
  dedupeKey?: string | undefined;
  createdAt: number;
  attempts: number;
  status?: OfflineRetryStatus | undefined;
  lastError?: string | undefined;
  nextRetryAt?: number | undefined;
  scope?: string | undefined;
}

/**
 * Explicit outcome returned by a flush processor:
 * - `'ok'` / `true` / `{ status: 'ok' }`: succeeded — remove from queue.
 * - `'drop'` / `{ status: 'drop', reason? }`: non-retryable failure (e.g. HTTP 4xx) — remove immediately, or transition to `status: 'failed'` when `retainFailed: true`.
 * - `'retry'` / `false` / `{ status: 'retry', error? }`: transient failure (e.g. HTTP 5xx / network) — keep and increment `attempts` until `maxAttempts` (then remove, or transition to `status: 'failed'` when `retainFailed: true`).
 */
export type OfflineRetryOutcome =
  | "ok"
  | "retry"
  | "drop"
  | boolean
  | { status: "ok" }
  | { status: "retry"; error?: string | undefined }
  | { status: "drop"; reason?: string | undefined };

export interface OfflineRetryPersistResult<T> {
  entries: OfflineRetryEntry<T>[];
  persisted: boolean;
  error?: Error | undefined;
}

export interface OfflineRetryFlushResult<T> {
  succeeded: number;
  retried: number;
  dropped: number;
  /** Number of items transitioned to `status: 'failed'` (when `retainFailed: true`). */
  failed: number;
  /** Number of items skipped during this flush (already `'failed'`, not yet due by `nextRetryAt`, or outside `scope`). */
  skipped: number;
  remaining: OfflineRetryEntry<T>[];
  persisted: boolean;
  error?: Error | undefined;
}

export interface OfflineRetryEnqueueMeta {
  id?: string | undefined;
  dedupeKey?: string | undefined;
  scope?: string | undefined;
  nextRetryAt?: number | undefined;
}

export interface OfflineRetryFlushOptions {
  /** Optional scope filter override for this flush. Defaults to `options.scope` if configured. */
  scope?: string | undefined;
  /** When `true`, attempts backoff-waiting `'queued'` items immediately (still skips `'failed'` and `'sending'`). */
  ignoreBackoff?: boolean | undefined;
}

export type OfflineRetryDecision = "ok" | "retry" | "drop";

export interface OfflineRetryQueueOptions<T = unknown> {
  /** Storage key used for persistence (default: `"abeta_offline_retry_queue"`). */
  storageKey?: string | undefined;
  storage?: StorageLike | null | undefined;
  /** Bounded FIFO capacity (default: 100). Oldest entries are dropped when exceeded. */
  maxItems?: number | undefined;
  /** Maximum attempts for retryable failures before dropping or transitioning to `'failed'` (default: 5). */
  maxAttempts?: number | undefined;
  /** Alias for `maxAttempts` (used when `maxAttempts` is omitted). */
  maxRetries?: number | undefined;
  /** When `true`, exhausted/non-retryable failures transition to `status: 'failed'` instead of deleting (default: `false`). */
  retainFailed?: boolean | undefined;
  /** Base exponential backoff delay in ms (`nextRetryAt = now + min(maxBackoffMs, baseBackoffMs * 2^attempts)`). Default: `0`. */
  baseBackoffMs?: number | undefined;
  /** Maximum backoff delay in ms when `baseBackoffMs > 0` (default: `max(30_000, baseBackoffMs)`). */
  maxBackoffMs?: number | undefined;
  /** Optional default tenant/user/thread scope for multi-tenant isolation. */
  scope?: string | undefined;
  /** Maximum entries retained in the bounded in-flight discard tombstone guard (default: 500). */
  maxTombstones?: number | undefined;
  /** Optional deduplication key extractor for payloads. */
  getDedupeKey?: ((payload: T) => string | undefined) | undefined;
  /** Optional HTTP status classifier (defaults to `classifyHttpRetryStatus`). */
  classifyStatus?: ((status: number) => OfflineRetryDecision) | undefined;
  /** Deterministic clock override for testing. */
  now?: (() => number) | undefined;
  /** Deterministic ID generator override for testing. */
  generateId?: (() => string) | undefined;
  /** Optional callback invoked when storage write fails (e.g. `QuotaExceededError`). */
  onStorageError?: ((error: Error) => void) | undefined;
}

export interface OfflineRetryQueue<T> {
  list: (scope?: string) => OfflineRetryEntry<T>[];
  listAll: () => OfflineRetryEntry<T>[];
  enqueue: (payload: T, meta?: OfflineRetryEnqueueMeta) => OfflineRetryPersistResult<T>;
  remove: (id: string) => OfflineRetryPersistResult<T>;
  discardItem: (id: string) => OfflineRetryPersistResult<T>;
  retryItem: (id: string) => OfflineRetryPersistResult<T>;
  clear: () => OfflineRetryPersistResult<T>;
  clearScope: (scope: string) => OfflineRetryPersistResult<T>;
  clearAll: () => OfflineRetryPersistResult<T>;
  getNextRetryAt: (scope?: string) => number | null;
  flush: (
    processor: (entry: OfflineRetryEntry<T>) => Promise<OfflineRetryOutcome> | OfflineRetryOutcome,
    flushOptions?: OfflineRetryFlushOptions
  ) => Promise<OfflineRetryFlushResult<T>>;
}

const MAX_BACKOFF_EXPONENT = 53;
const DEFAULT_STORAGE_KEY = "abeta_offline_retry_queue";

let fallbackEntrySequence = 0;

function defaultGenerateId(timestamp: number): string {
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  fallbackEntrySequence += 1;
  return `retry_${timestamp}_${fallbackEntrySequence}`;
}

/**
 * Standard HTTP status retry classification:
 * - 2xx -> `'ok'`
 * - 408 (Request Timeout), 429 (Too Many Requests), 5xx, 0 (offline/network) -> `'retry'`
 * - Other 4xx client errors (400, 401, 403, 404, 409, 422, etc.) -> `'drop'`
 */
export function classifyHttpRetryStatus(status: number): OfflineRetryDecision {
  if (status >= 200 && status < 300) return "ok";
  if (status === 0 || status === 408 || status === 429 || status >= 500) return "retry";
  if (status >= 400 && status < 500) return "drop";
  return "retry";
}

/**
 * Computes capped exponential backoff in milliseconds:
 * `min(maxBackoffMs, baseBackoffMs * 2^attempts)`, clamped to finite safe integers.
 */
export function computeOfflineBackoffMs(
  attempts: number,
  baseBackoffMs: number,
  maxBackoffMs: number
): number {
  if (!Number.isFinite(baseBackoffMs) || baseBackoffMs <= 0) return 0;
  const safeAttempts = Number.isFinite(attempts) ? Math.max(0, Math.floor(attempts)) : 0;
  const safeMax =
    Number.isFinite(maxBackoffMs) && maxBackoffMs >= 0 ? maxBackoffMs : Number.MAX_SAFE_INTEGER;
  const raw = baseBackoffMs * Math.pow(2, Math.min(safeAttempts, MAX_BACKOFF_EXPONENT));
  const finiteRaw = Number.isFinite(raw) ? raw : Number.MAX_SAFE_INTEGER;
  return Math.min(safeMax, finiteRaw);
}

function normalizeError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err));
}

function extractNumericStatus(err: unknown): number | null {
  if (!err || typeof err !== "object") return null;
  const status = (err as { status?: unknown }).status;
  return typeof status === "number" && Number.isFinite(status) ? status : null;
}

export function normalizeOfflineOutcome(outcome: OfflineRetryOutcome): {
  status: OfflineRetryDecision;
  detail?: string | undefined;
} {
  if (outcome === true || outcome === "ok") return { status: "ok" };
  if (outcome === false || outcome === "retry") return { status: "retry" };
  if (outcome === "drop") return { status: "drop" };
  if (outcome.status === "ok") return { status: "ok" };
  if (outcome.status === "drop") return { status: "drop", detail: outcome.reason };
  return { status: "retry", detail: outcome.error };
}

export function classifyThrownOfflineError(
  err: unknown,
  classifyStatus: (status: number) => OfflineRetryDecision = classifyHttpRetryStatus
): { status: "retry" | "drop"; detail: string } {
  const detail = normalizeError(err).message;
  const httpStatus = extractNumericStatus(err);
  const decision = httpStatus !== null ? classifyStatus(httpStatus) : "retry";
  return { status: decision === "drop" ? "drop" : "retry", detail };
}

function readOwn(rec: object, key: string): unknown {
  return Object.getOwnPropertyDescriptor(rec, key)?.value;
}

function isValidHeader(id: unknown, createdAt: unknown, attempts: unknown): boolean {
  return (
    typeof id === "string" &&
    id.length > 0 &&
    typeof createdAt === "number" &&
    Number.isFinite(createdAt) &&
    typeof attempts === "number" &&
    Number.isFinite(attempts) &&
    attempts >= 0
  );
}

function hydrateEntry<T>(raw: unknown): OfflineRetryEntry<T> | null {
  if (!raw || typeof raw !== "object") return null;
  const id = readOwn(raw, "id");
  const createdAt = readOwn(raw, "createdAt");
  const attempts = readOwn(raw, "attempts");
  if (!isValidHeader(id, createdAt, attempts)) return null;

  const rawStatus = readOwn(raw, "status");
  const status: OfflineRetryStatus = rawStatus === "failed" ? "failed" : "queued";
  const dedupeKey = readOwn(raw, "dedupeKey");
  const lastError = readOwn(raw, "lastError");
  const nextRetryAt = readOwn(raw, "nextRetryAt");
  const scope = readOwn(raw, "scope");

  return {
    id: id as string,
    payload: readOwn(raw, "payload") as T,
    createdAt: createdAt as number,
    attempts: Math.floor(attempts as number),
    status,
    ...(typeof dedupeKey === "string" ? { dedupeKey } : {}),
    ...(typeof lastError === "string" ? { lastError } : {}),
    ...(typeof nextRetryAt === "number" && Number.isFinite(nextRetryAt) ? { nextRetryAt } : {}),
    ...(typeof scope === "string" ? { scope } : {}),
  };
}

interface InFlightRecord {
  createdAt: number;
  scope: string | undefined;
}

interface RetryQueueRuntimeState<T> {
  storageKey: string;
  explicitStorage: StorageLike | null | undefined;
  maxItems: number;
  maxAttempts: number;
  retainFailed: boolean;
  baseBackoffMs: number;
  maxBackoffMs: number;
  defaultScope: string | undefined;
  maxTombstones: number;
  classifyStatus: (status: number) => OfflineRetryDecision;
  now: () => number;
  generateId: () => string;
  getDedupeKey: ((payload: T) => string | undefined) | undefined;
  onStorageError: ((error: Error) => void) | undefined;
  memoryEntries: OfflineRetryEntry<T>[];
  lastWriteFailed: boolean;
  clearEpoch: number;
  mutationEpoch: number;
  inFlightEntries: Map<string, InFlightRecord>;
  tombstones: Map<string, number>;
  scopeClearEpochs: Map<string, number>;
  flushChain: Promise<void>;
}

function isEntryTombstoned<T>(
  state: RetryQueueRuntimeState<T>,
  entry: OfflineRetryEntry<T>,
  flightEpoch: number,
  flightClearEpoch: number
): boolean {
  return isEpochTombstoned({
    clearEpoch: state.clearEpoch,
    flightClearEpoch,
    tombstones: state.tombstones,
    scopeClearEpochs: state.scopeClearEpochs,
    id: entry.id,
    scope: entry.scope,
    flightEpoch,
  });
}

function overlayInFlight<T>(
  entries: OfflineRetryEntry<T>[],
  inFlight: Map<string, InFlightRecord>
): OfflineRetryEntry<T>[] {
  if (inFlight.size === 0) return [...entries];
  return entries.map((e) =>
    inFlight.get(e.id)?.createdAt === e.createdAt ? { ...e, status: "sending" as const } : e
  );
}

function filterByScope<T>(
  entries: OfflineRetryEntry<T>[],
  scope: string | undefined
): OfflineRetryEntry<T>[] {
  return scope === undefined ? entries : entries.filter((e) => e.scope === scope);
}

function resolveQueueStorage(explicit: StorageLike | null | undefined): StorageLike | null {
  if (explicit !== undefined) return explicit;
  try {
    const candidate = globalThis.localStorage;
    return candidate && typeof candidate.getItem === "function" && typeof candidate.setItem === "function"
      ? candidate
      : null;
  } catch {
    return null;
  }
}

function readQueueEntries<T>(state: RetryQueueRuntimeState<T>): OfflineRetryEntry<T>[] {
  const storage = resolveQueueStorage(state.explicitStorage);
  if (!storage) return overlayInFlight(state.memoryEntries, state.inFlightEntries);
  try {
    const raw = storage.getItem(state.storageKey);
    if (raw === null) {
      if (!state.lastWriteFailed) {
        state.memoryEntries = [];
      }
      return overlayInFlight(state.memoryEntries, state.inFlightEntries);
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      state.memoryEntries = [];
      return [];
    }
    const hydrated: OfflineRetryEntry<T>[] = [];
    for (const item of parsed) {
      const entry = hydrateEntry<T>(item);
      if (entry) hydrated.push(entry);
    }
    state.memoryEntries = hydrated;
    return overlayInFlight(state.memoryEntries, state.inFlightEntries);
  } catch {
    return overlayInFlight(state.memoryEntries, state.inFlightEntries);
  }
}

function writeQueueEntries<T>(
  state: RetryQueueRuntimeState<T>,
  nextEntries: OfflineRetryEntry<T>[],
  resultScope?: string | undefined
): OfflineRetryPersistResult<T> {
  const sanitized = nextEntries.map((e) =>
    e.status === "sending" ? { ...e, status: "queued" as const } : e
  );
  const bounded =
    sanitized.length > state.maxItems ? sanitized.slice(sanitized.length - state.maxItems) : sanitized;
  state.memoryEntries = bounded;

  const visible = filterByScope(overlayInFlight(bounded, state.inFlightEntries), resultScope);
  const storage = resolveQueueStorage(state.explicitStorage);
  if (!storage) return { entries: visible, persisted: false };

  try {
    storage.setItem(state.storageKey, JSON.stringify(bounded));
    state.lastWriteFailed = false;
    return { entries: visible, persisted: true };
  } catch (err) {
    state.lastWriteFailed = true;
    const error = normalizeError(err);
    state.onStorageError?.(error);
    return { entries: visible, persisted: false, error };
  }
}

function clearAllQueueEntries<T>(state: RetryQueueRuntimeState<T>): OfflineRetryPersistResult<T> {
  state.mutationEpoch += 1;
  state.clearEpoch += 1;
  state.memoryEntries = [];
  state.lastWriteFailed = false;
  const storage = resolveQueueStorage(state.explicitStorage);
  if (!storage) return { entries: [], persisted: false };
  try {
    if (typeof storage.removeItem === "function") {
      storage.removeItem(state.storageKey);
    } else {
      storage.setItem(state.storageKey, "[]");
    }
    return { entries: [], persisted: true };
  } catch (err) {
    const error = normalizeError(err);
    state.onStorageError?.(error);
    return { entries: [], persisted: false, error };
  }
}

function clearScopeQueueEntries<T>(
  state: RetryQueueRuntimeState<T>,
  targetScope: string
): OfflineRetryPersistResult<T> {
  state.mutationEpoch += 1;
  recordBoundedEpoch(state.scopeClearEpochs, targetScope, state.mutationEpoch, state.maxTombstones);
  const remaining: OfflineRetryEntry<T>[] = [];
  for (const entry of readQueueEntries(state)) {
    if (entry.scope === targetScope) {
      recordBoundedEpoch(state.tombstones, entry.id, state.mutationEpoch, state.maxTombstones);
    } else {
      remaining.push(entry);
    }
  }
  return writeQueueEntries(state, remaining, state.defaultScope);
}

function discardEntryById<T>(
  state: RetryQueueRuntimeState<T>,
  id: string
): OfflineRetryPersistResult<T> {
  const remaining: OfflineRetryEntry<T>[] = [];
  let matched = false;
  for (const entry of readQueueEntries(state)) {
    const inScope = state.defaultScope === undefined || entry.scope === state.defaultScope;
    if (entry.id === id && inScope) {
      matched = true;
      continue;
    }
    remaining.push(entry);
  }
  const inFlight = state.inFlightEntries.get(id);
  const inFlightInScope =
    inFlight !== undefined &&
    (state.defaultScope === undefined || inFlight.scope === state.defaultScope);
  if (matched || state.defaultScope === undefined || inFlightInScope) {
    state.mutationEpoch += 1;
    recordBoundedEpoch(state.tombstones, id, state.mutationEpoch, state.maxTombstones);
  }
  if (!matched) {
    return {
      entries: filterByScope(overlayInFlight(remaining, state.inFlightEntries), state.defaultScope),
      persisted: resolveQueueStorage(state.explicitStorage) !== null,
    };
  }
  return writeQueueEntries(state, remaining, state.defaultScope);
}

function retryEntryById<T>(
  state: RetryQueueRuntimeState<T>,
  id: string
): OfflineRetryPersistResult<T> {
  const live = readQueueEntries(state);
  const inFlight = state.inFlightEntries.get(id);
  if (
    inFlight !== undefined &&
    (state.defaultScope === undefined || inFlight.scope === state.defaultScope)
  ) {
    return {
      entries: filterByScope(live, state.defaultScope),
      persisted: resolveQueueStorage(state.explicitStorage) !== null,
    };
  }
  let changed = false;
  const updated = live.map((entry) => {
    const inScope = state.defaultScope === undefined || entry.scope === state.defaultScope;
    if (entry.id !== id || !inScope || entry.status === "sending") return entry;
    changed = true;
    const resetEntry: OfflineRetryEntry<T> = { ...entry, attempts: 0, status: "queued" };
    delete resetEntry.lastError;
    delete resetEntry.nextRetryAt;
    return resetEntry;
  });
  if (!changed) {
    return {
      entries: filterByScope(live, state.defaultScope),
      persisted: resolveQueueStorage(state.explicitStorage) !== null,
    };
  }
  state.mutationEpoch += 1;
  return writeQueueEntries(state, updated, state.defaultScope);
}

function enqueueQueueEntry<T>(
  state: RetryQueueRuntimeState<T>,
  payload: T,
  meta?: OfflineRetryEnqueueMeta
): OfflineRetryPersistResult<T> {
  state.mutationEpoch += 1;
  const current = readQueueEntries(state);
  const dedupeKey = meta?.dedupeKey ?? state.getDedupeKey?.(payload);
  const scope = meta?.scope ?? state.defaultScope;
  const id = meta?.id ?? state.generateId();
  const existingSameId = current.find((item) => item.id === id);
  const rawNow = state.now();
  const createdAt =
    existingSameId && existingSameId.createdAt >= rawNow ? existingSameId.createdAt + 1 : rawNow;
  const entry: OfflineRetryEntry<T> = {
    id,
    payload,
    createdAt,
    attempts: 0,
    status: "queued",
    ...(dedupeKey !== undefined ? { dedupeKey } : {}),
    ...(scope !== undefined ? { scope } : {}),
    ...(typeof meta?.nextRetryAt === "number" && Number.isFinite(meta.nextRetryAt)
      ? { nextRetryAt: meta.nextRetryAt }
      : {}),
  };
  const filtered = current.filter(
    (existing) =>
      existing.id !== id &&
      (dedupeKey === undefined || existing.dedupeKey !== dedupeKey || existing.scope !== scope)
  );
  filtered.push(entry);
  return writeQueueEntries(state, filtered, state.defaultScope);
}

function applySingleSettlement<T>(
  liveEntries: OfflineRetryEntry<T>[],
  original: OfflineRetryEntry<T>,
  replacement: OfflineRetryEntry<T> | null
): OfflineRetryEntry<T>[] {
  const supersededByDedupe =
    replacement !== null &&
    original.dedupeKey !== undefined &&
    liveEntries.some(
      (o) => o.id !== original.id && o.dedupeKey === original.dedupeKey && o.scope === original.scope
    );
  const next: OfflineRetryEntry<T>[] = [];
  for (const live of liveEntries) {
    if (live.id !== original.id || live.createdAt !== original.createdAt) {
      next.push(live);
      continue;
    }
    if (replacement !== null && !supersededByDedupe) next.push(replacement);
  }
  return next;
}

async function evaluateQueueEntry<T>(
  entry: OfflineRetryEntry<T>,
  processor: (item: OfflineRetryEntry<T>) => Promise<OfflineRetryOutcome> | OfflineRetryOutcome,
  classifyStatus: (status: number) => OfflineRetryDecision
): Promise<{ status: OfflineRetryDecision; detail?: string | undefined }> {
  try {
    return normalizeOfflineOutcome(await processor(entry));
  } catch (err) {
    return classifyThrownOfflineError(err, classifyStatus);
  }
}

function buildSettledEntry<T>(
  entry: OfflineRetryEntry<T>,
  status: "queued" | "failed",
  attempts: number,
  detail: string | undefined,
  nextRetryAt: number | undefined
): OfflineRetryEntry<T> {
  const next: OfflineRetryEntry<T> = { ...entry, attempts, status };
  const lastError = detail ?? entry.lastError;
  if (lastError !== undefined) next.lastError = lastError;
  else delete next.lastError;
  if (nextRetryAt !== undefined) next.nextRetryAt = nextRetryAt;
  else delete next.nextRetryAt;
  return next;
}

interface EntrySettlement<T> {
  kind: "succeeded" | "retried" | "dropped" | "failed";
  replacement: OfflineRetryEntry<T> | null;
}

function resolveSettlement<T>(
  state: RetryQueueRuntimeState<T>,
  entry: OfflineRetryEntry<T>,
  normalized: { status: OfflineRetryDecision; detail?: string | undefined }
): EntrySettlement<T> {
  if (normalized.status === "ok") return { kind: "succeeded", replacement: null };
  const nextAttempts = entry.attempts + 1;
  const isTerminal = normalized.status === "drop" || nextAttempts >= state.maxAttempts;
  if (isTerminal) {
    return state.retainFailed
      ? {
          kind: "failed",
          replacement: buildSettledEntry(entry, "failed", nextAttempts, normalized.detail, undefined),
        }
      : { kind: "dropped", replacement: null };
  }
  const delayMs = computeOfflineBackoffMs(entry.attempts, state.baseBackoffMs, state.maxBackoffMs);
  const nextRetryAt = delayMs > 0 ? state.now() + delayMs : undefined;
  return {
    kind: "retried",
    replacement: buildSettledEntry(entry, "queued", nextAttempts, normalized.detail, nextRetryAt),
  };
}

interface FlushCounters {
  succeeded: number;
  retried: number;
  dropped: number;
  failed: number;
  skipped: number;
}

async function processSnapshotEntry<T>(
  state: RetryQueueRuntimeState<T>,
  entry: OfflineRetryEntry<T>,
  processor: (item: OfflineRetryEntry<T>) => Promise<OfflineRetryOutcome> | OfflineRetryOutcome,
  effectiveScope: string | undefined,
  counters: FlushCounters
): Promise<OfflineRetryPersistResult<T> | null> {
  const flightEpoch = state.mutationEpoch;
  const flightClearEpoch = state.clearEpoch;
  state.inFlightEntries.set(entry.id, { createdAt: entry.createdAt, scope: entry.scope });

  let normalized: { status: OfflineRetryDecision; detail?: string | undefined };
  try {
    normalized = await evaluateQueueEntry({ ...entry, status: "sending" }, processor, state.classifyStatus);
  } finally {
    state.inFlightEntries.delete(entry.id);
  }

  if (isEntryTombstoned(state, entry, flightEpoch, flightClearEpoch)) return null;

  const settlement = resolveSettlement(state, entry, normalized);
  if (settlement.kind === "succeeded") counters.succeeded += 1;
  else if (settlement.kind === "retried") counters.retried += 1;
  else if (settlement.kind === "failed") counters.failed += 1;
  else counters.dropped += 1;

  const reconciled = applySingleSettlement(readQueueEntries(state), entry, settlement.replacement);
  return writeQueueEntries(state, reconciled, effectiveScope);
}

async function runSingleQueueFlush<T>(
  state: RetryQueueRuntimeState<T>,
  processor: (entry: OfflineRetryEntry<T>) => Promise<OfflineRetryOutcome> | OfflineRetryOutcome,
  flushOptions?: OfflineRetryFlushOptions
): Promise<OfflineRetryFlushResult<T>> {
  const startClearEpoch = state.clearEpoch;
  const effectiveScope = flushOptions?.scope ?? state.defaultScope;
  const ignoreBackoff = flushOptions?.ignoreBackoff ?? false;
  const snapshot = readQueueEntries(state);
  const counters: FlushCounters = { succeeded: 0, retried: 0, dropped: 0, failed: 0, skipped: 0 };
  let lastPersist: OfflineRetryPersistResult<T> | null = null;

  for (const snapshotEntry of snapshot) {
    if (state.clearEpoch !== startClearEpoch) break;
    const liveEntry = readQueueEntries(state).find(
      (item) => item.id === snapshotEntry.id && item.createdAt === snapshotEntry.createdAt
    );
    if (!liveEntry) continue;
    if (!isPendingItemEligible(liveEntry, effectiveScope, ignoreBackoff, state.now())) {
      counters.skipped += 1;
      continue;
    }
    const persisted = await processSnapshotEntry(state, liveEntry, processor, effectiveScope, counters);
    if (persisted !== null) lastPersist = persisted;
  }

  return {
    ...counters,
    remaining: filterByScope(readQueueEntries(state), effectiveScope),
    persisted: lastPersist ? lastPersist.persisted : true,
    ...(lastPersist?.error !== undefined ? { error: lastPersist.error } : {}),
  };
}

function createInitialRetryQueueState<T>(
  options: OfflineRetryQueueOptions<T> = {}
): RetryQueueRuntimeState<T> {
  const opts = options ?? {};
  const storageKey =
    typeof opts.storageKey === "string" && opts.storageKey.trim().length > 0
      ? opts.storageKey
      : DEFAULT_STORAGE_KEY;
  const now = opts.now ?? (() => Date.now());
  const baseBackoffMs = normalizeNonNegativeMs(opts.baseBackoffMs, 0);
  const maxBackoffMs = normalizeNonNegativeMs(
    opts.maxBackoffMs,
    Math.max(DEFAULT_MAX_BACKOFF_MS, baseBackoffMs)
  );
  return {
    storageKey,
    explicitStorage: opts.storage,
    maxItems: normalizePositiveInt(opts.maxItems, 100),
    maxAttempts: normalizePositiveInt(opts.maxAttempts ?? opts.maxRetries, 5),
    retainFailed: opts.retainFailed ?? false,
    baseBackoffMs,
    maxBackoffMs,
    defaultScope: opts.scope,
    maxTombstones: normalizePositiveInt(opts.maxTombstones, DEFAULT_MAX_TOMBSTONES),
    classifyStatus: opts.classifyStatus ?? classifyHttpRetryStatus,
    now,
    generateId: opts.generateId ?? (() => defaultGenerateId(now())),
    getDedupeKey: opts.getDedupeKey,
    onStorageError: opts.onStorageError,
    memoryEntries: [],
    lastWriteFailed: false,
    clearEpoch: 0,
    mutationEpoch: 0,
    inFlightEntries: new Map<string, InFlightRecord>(),
    tombstones: new Map<string, number>(),
    scopeClearEpochs: new Map<string, number>(),
    flushChain: Promise.resolve(),
  };
}

/**
 * Creates a pure, headless, bounded-FIFO offline retry queue with injectable storage,
 * deduplication, safe `QuotaExceededError` handling, `'retry'` vs `'drop'` separation,
 * inspectable `queued | sending | failed` FSM, exponential backoff (`nextRetryAt`),
 * in-flight discard tombstones, and multi-scope isolation.
 */
export function createOfflineRetryQueue<T = unknown>(
  options: OfflineRetryQueueOptions<T> = {}
): OfflineRetryQueue<T> {
  const state = createInitialRetryQueueState(options);

  const flush = (
    processor: (entry: OfflineRetryEntry<T>) => Promise<OfflineRetryOutcome> | OfflineRetryOutcome,
    flushOptions?: OfflineRetryFlushOptions
  ): Promise<OfflineRetryFlushResult<T>> => {
    const run = state.flushChain.then(() => runSingleQueueFlush(state, processor, flushOptions));
    state.flushChain = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  };

  return {
    list: (scope?: string) => filterByScope(readQueueEntries(state), scope ?? state.defaultScope),
    listAll: () => readQueueEntries(state),
    enqueue: (payload: T, meta?: OfflineRetryEnqueueMeta) => enqueueQueueEntry(state, payload, meta),
    remove: (id: string) => discardEntryById(state, id),
    discardItem: (id: string) => discardEntryById(state, id),
    retryItem: (id: string) => retryEntryById(state, id),
    clear: () =>
      state.defaultScope !== undefined
        ? clearScopeQueueEntries(state, state.defaultScope)
        : clearAllQueueEntries(state),
    clearScope: (scope: string) => clearScopeQueueEntries(state, scope),
    clearAll: () => clearAllQueueEntries(state),
    getNextRetryAt: (scope?: string) =>
      findEarliestPendingRetryAt(filterByScope(readQueueEntries(state), scope ?? state.defaultScope)),
    flush,
  };
}
