export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface OfflineRetryEntry<T> {
  id: string;
  payload: T;
  dedupeKey?: string | undefined;
  createdAt: number;
  attempts: number;
  lastError?: string | undefined;
}

/**
 * Explicit outcome returned by a flush processor:
 * - `'ok'` / `true` / `{ status: 'ok' }`: succeeded — remove from queue.
 * - `'drop'` / `{ status: 'drop', reason? }`: non-retryable failure (e.g. HTTP 4xx) — remove immediately.
 * - `'retry'` / `false` / `{ status: 'retry', error? }`: transient failure (e.g. HTTP 5xx / network) — keep and increment `attempts` until `maxAttempts`.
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
  remaining: OfflineRetryEntry<T>[];
  persisted: boolean;
  error?: Error | undefined;
}

export interface OfflineRetryEnqueueMeta {
  id?: string | undefined;
  dedupeKey?: string | undefined;
}

export type OfflineRetryDecision = "ok" | "retry" | "drop";

export interface OfflineRetryQueueOptions<T> {
  storageKey: string;
  storage?: StorageLike | null | undefined;
  /** Bounded FIFO capacity (default: 100). Oldest entries are dropped when exceeded. */
  maxItems?: number | undefined;
  /** Maximum attempts for retryable failures before dropping (default: 5). */
  maxAttempts?: number | undefined;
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
  list: () => OfflineRetryEntry<T>[];
  enqueue: (payload: T, meta?: OfflineRetryEnqueueMeta) => OfflineRetryPersistResult<T>;
  remove: (id: string) => OfflineRetryPersistResult<T>;
  clear: () => OfflineRetryPersistResult<T>;
  flush: (
    processor: (entry: OfflineRetryEntry<T>) => Promise<OfflineRetryOutcome> | OfflineRetryOutcome
  ) => Promise<OfflineRetryFlushResult<T>>;
}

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
  if (status >= 200 && status < 300) {
    return "ok";
  }
  if (status === 0 || status === 408 || status === 429 || status >= 500) {
    return "retry";
  }
  if (status >= 400 && status < 500) {
    return "drop";
  }
  return "retry";
}

function normalizeError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err));
}

function extractNumericStatus(err: unknown): number | null {
  if (!err || typeof err !== "object") {
    return null;
  }
  const status = (err as { status?: unknown }).status;
  return typeof status === "number" && Number.isFinite(status) ? status : null;
}

/**
 * Normalizes any `OfflineRetryOutcome` / `SyncOutcome` union into a canonical decision + optional detail.
 */
export function normalizeOfflineOutcome(outcome: OfflineRetryOutcome): {
  status: OfflineRetryDecision;
  detail?: string | undefined;
} {
  if (outcome === true || outcome === "ok") {
    return { status: "ok" };
  }
  if (outcome === false || outcome === "retry") {
    return { status: "retry" };
  }
  if (outcome === "drop") {
    return { status: "drop" };
  }
  if (outcome.status === "ok") {
    return { status: "ok" };
  }
  if (outcome.status === "drop") {
    return { status: "drop", detail: outcome.reason };
  }
  return { status: "retry", detail: outcome.error };
}

/**
 * Classifies a thrown error from a sync handler / flush processor into `'retry'` or `'drop'`
 * by inspecting an optional numeric `.status` field against `classifyStatus`.
 */
export function classifyThrownOfflineError(
  err: unknown,
  classifyStatus: (status: number) => OfflineRetryDecision = classifyHttpRetryStatus
): { status: "retry" | "drop"; detail: string } {
  const detail = normalizeError(err).message;
  const httpStatus = extractNumericStatus(err);
  const decision = httpStatus !== null ? classifyStatus(httpStatus) : "retry";
  return {
    status: decision === "drop" ? "drop" : "retry",
    detail,
  };
}

function normalizePositiveInt(value: number | undefined, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(1, Math.floor(value));
}

function hydrateEntry<T>(raw: unknown): OfflineRetryEntry<T> | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as {
    id?: unknown;
    payload?: unknown;
    createdAt?: unknown;
    attempts?: unknown;
    dedupeKey?: unknown;
    lastError?: unknown;
  };
  const id = Object.hasOwn(rec, "id") ? rec.id : undefined;
  const createdAt = Object.hasOwn(rec, "createdAt") ? rec.createdAt : undefined;
  const attempts = Object.hasOwn(rec, "attempts") ? rec.attempts : undefined;
  if (
    typeof id !== "string" ||
    id.length === 0 ||
    typeof createdAt !== "number" ||
    !Number.isFinite(createdAt) ||
    typeof attempts !== "number" ||
    !Number.isFinite(attempts) ||
    attempts < 0
  ) {
    return null;
  }
  const dedupeKey = Object.hasOwn(rec, "dedupeKey") ? rec.dedupeKey : undefined;
  const lastError = Object.hasOwn(rec, "lastError") ? rec.lastError : undefined;
  return {
    id,
    payload: (Object.hasOwn(rec, "payload") ? rec.payload : undefined) as T,
    createdAt,
    attempts: Math.floor(attempts),
    ...(typeof dedupeKey === "string" ? { dedupeKey } : {}),
    ...(typeof lastError === "string" ? { lastError } : {}),
  };
}

interface RetryQueueRuntimeState<T> {
  storageKey: string;
  explicitStorage: StorageLike | null | undefined;
  maxItems: number;
  maxAttempts: number;
  classifyStatus: (status: number) => OfflineRetryDecision;
  now: () => number;
  generateId: () => string;
  getDedupeKey: ((payload: T) => string | undefined) | undefined;
  onStorageError: ((error: Error) => void) | undefined;
  memoryEntries: OfflineRetryEntry<T>[];
  hasHydrated: boolean;
  clearEpoch: number;
  flushChain: Promise<void>;
}

function resolveQueueStorage(explicit: StorageLike | null | undefined): StorageLike | null {
  if (explicit !== undefined) return explicit;
  try {
    return typeof globalThis.localStorage !== "undefined" ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

function readQueueEntries<T>(state: RetryQueueRuntimeState<T>): OfflineRetryEntry<T>[] {
  const storage = resolveQueueStorage(state.explicitStorage);
  if (!storage) return [...state.memoryEntries];
  try {
    const raw = storage.getItem(state.storageKey);
    if (raw === null) {
      if (!state.hasHydrated) {
        state.hasHydrated = true;
        state.memoryEntries = [];
      }
      return [...state.memoryEntries];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      state.memoryEntries = [];
      state.hasHydrated = true;
      return [];
    }
    const hydrated: OfflineRetryEntry<T>[] = [];
    for (const item of parsed) {
      const entry = hydrateEntry<T>(item);
      if (entry) hydrated.push(entry);
    }
    state.memoryEntries = hydrated;
    state.hasHydrated = true;
    return [...state.memoryEntries];
  } catch {
    return [...state.memoryEntries];
  }
}

function writeQueueEntries<T>(
  state: RetryQueueRuntimeState<T>,
  nextEntries: OfflineRetryEntry<T>[]
): OfflineRetryPersistResult<T> {
  const bounded =
    nextEntries.length > state.maxItems
      ? nextEntries.slice(nextEntries.length - state.maxItems)
      : [...nextEntries];

  state.memoryEntries = bounded;
  state.hasHydrated = true;

  const storage = resolveQueueStorage(state.explicitStorage);
  if (!storage) {
    return { entries: [...bounded], persisted: false };
  }

  try {
    storage.setItem(state.storageKey, JSON.stringify(bounded));
    return { entries: [...bounded], persisted: true };
  } catch (err) {
    const error = normalizeError(err);
    state.onStorageError?.(error);
    return { entries: [...bounded], persisted: false, error };
  }
}

function clearQueueEntries<T>(state: RetryQueueRuntimeState<T>): OfflineRetryPersistResult<T> {
  state.clearEpoch += 1;
  state.memoryEntries = [];
  state.hasHydrated = true;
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

function reconcileFlushedEntries<T>(
  liveEntries: OfflineRetryEntry<T>[],
  snapshotCreatedAt: Map<string, number>,
  retriedById: Map<string, OfflineRetryEntry<T>>
): OfflineRetryEntry<T>[] {
  const reconciled: OfflineRetryEntry<T>[] = [];
  for (const live of liveEntries) {
    const snapTime = snapshotCreatedAt.get(live.id);
    if (snapTime === undefined || live.createdAt !== snapTime) {
      reconciled.push(live);
      continue;
    }
    const updated = retriedById.get(live.id);
    if (updated) reconciled.push(updated);
  }
  return reconciled;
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

function applyRetryDecision<T>(
  entry: OfflineRetryEntry<T>,
  detail: string | undefined,
  maxAttempts: number,
  retriedById: Map<string, OfflineRetryEntry<T>>
): "retried" | "dropped" {
  const nextAttempts = entry.attempts + 1;
  if (nextAttempts >= maxAttempts) {
    return "dropped";
  }
  retriedById.set(entry.id, {
    ...entry,
    attempts: nextAttempts,
    ...(detail !== undefined ? { lastError: detail } : {}),
  });
  return "retried";
}

async function runSingleQueueFlush<T>(
  state: RetryQueueRuntimeState<T>,
  processor: (entry: OfflineRetryEntry<T>) => Promise<OfflineRetryOutcome> | OfflineRetryOutcome
): Promise<OfflineRetryFlushResult<T>> {
  const startClearEpoch = state.clearEpoch;
  const snapshot = readQueueEntries(state);
  const snapshotCreatedAt = new Map(snapshot.map((item) => [item.id, item.createdAt]));

  let succeeded = 0;
  let retried = 0;
  let dropped = 0;
  const retriedById = new Map<string, OfflineRetryEntry<T>>();

  for (const entry of snapshot) {
    if (state.clearEpoch !== startClearEpoch) break;
    const normalized = await evaluateQueueEntry(entry, processor, state.classifyStatus);

    if (normalized.status === "ok") {
      succeeded += 1;
    } else if (normalized.status === "drop") {
      dropped += 1;
    } else if (applyRetryDecision(entry, normalized.detail, state.maxAttempts, retriedById) === "dropped") {
      dropped += 1;
    } else {
      retried += 1;
    }
  }

  if (state.clearEpoch !== startClearEpoch) {
    return { succeeded, retried, dropped, remaining: readQueueEntries(state), persisted: true };
  }

  const reconciled = reconcileFlushedEntries(readQueueEntries(state), snapshotCreatedAt, retriedById);
  const persistResult = writeQueueEntries(state, reconciled);
  return {
    succeeded,
    retried,
    dropped,
    remaining: persistResult.entries,
    persisted: persistResult.persisted,
    ...(persistResult.error !== undefined ? { error: persistResult.error } : {}),
  };
}

/**
 * Creates a pure, headless, bounded-FIFO offline retry queue with injectable storage,
 * deduplication, safe `QuotaExceededError` handling, and explicit `'retry'` vs `'drop'`
 * (5xx vs 4xx) failure separation.
 */
export function createOfflineRetryQueue<T>(
  options: OfflineRetryQueueOptions<T>
): OfflineRetryQueue<T> {
  const now = options.now ?? (() => Date.now());
  const state: RetryQueueRuntimeState<T> = {
    storageKey: options.storageKey,
    explicitStorage: options.storage,
    maxItems: normalizePositiveInt(options.maxItems, 100),
    maxAttempts: normalizePositiveInt(options.maxAttempts, 5),
    classifyStatus: options.classifyStatus ?? classifyHttpRetryStatus,
    now,
    generateId: options.generateId ?? (() => defaultGenerateId(now())),
    getDedupeKey: options.getDedupeKey,
    onStorageError: options.onStorageError,
    memoryEntries: [],
    hasHydrated: false,
    clearEpoch: 0,
    flushChain: Promise.resolve(),
  };

  const enqueue = (payload: T, meta?: OfflineRetryEnqueueMeta): OfflineRetryPersistResult<T> => {
    const current = readQueueEntries(state);
    const dedupeKey = meta?.dedupeKey ?? state.getDedupeKey?.(payload);
    const id = meta?.id ?? state.generateId();
    const entry: OfflineRetryEntry<T> = {
      id,
      payload,
      createdAt: state.now(),
      attempts: 0,
      ...(dedupeKey !== undefined ? { dedupeKey } : {}),
    };
    const filtered = current.filter(
      (existing) =>
        existing.id !== id && (dedupeKey === undefined || existing.dedupeKey !== dedupeKey)
    );
    filtered.push(entry);
    return writeQueueEntries(state, filtered);
  };

  const flush = (
    processor: (entry: OfflineRetryEntry<T>) => Promise<OfflineRetryOutcome> | OfflineRetryOutcome
  ): Promise<OfflineRetryFlushResult<T>> => {
    const run = state.flushChain.then(() => runSingleQueueFlush(state, processor));
    state.flushChain = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  };

  return {
    list: () => readQueueEntries(state),
    enqueue,
    remove: (id: string) => writeQueueEntries(state, readQueueEntries(state).filter((e) => e.id !== id)),
    clear: () => clearQueueEntries(state),
    flush,
  };
}
