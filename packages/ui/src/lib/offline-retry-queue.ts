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
  const status = new Map(Object.entries(err as Record<string, unknown>)).get("status");
  return typeof status === "number" && Number.isFinite(status) ? status : null;
}

function normalizeOutcome(outcome: OfflineRetryOutcome): {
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

function normalizePositiveInt(value: number | undefined, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(1, Math.floor(value));
}

function hydrateEntry<T>(raw: unknown): OfflineRetryEntry<T> | null {
  if (!raw || typeof raw !== "object") return null;
  const entries = new Map(Object.entries(raw as Record<string, unknown>));
  const id = entries.get("id");
  const createdAt = entries.get("createdAt");
  const attempts = entries.get("attempts");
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
  const dedupeKey = entries.get("dedupeKey");
  const lastError = entries.get("lastError");
  return {
    id,
    payload: entries.get("payload") as T,
    createdAt,
    attempts: Math.floor(attempts),
    ...(typeof dedupeKey === "string" ? { dedupeKey } : {}),
    ...(typeof lastError === "string" ? { lastError } : {}),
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
  const maxItems = normalizePositiveInt(options.maxItems, 100);
  const maxAttempts = normalizePositiveInt(options.maxAttempts, 5);
  const classifyStatus = options.classifyStatus ?? classifyHttpRetryStatus;
  const now = options.now ?? (() => Date.now());
  const generateId = options.generateId ?? (() => defaultGenerateId(now()));

  const resolveStorage = (): StorageLike | null => {
    if (options.storage !== undefined) {
      return options.storage;
    }
    try {
      return typeof globalThis.localStorage !== "undefined" ? globalThis.localStorage : null;
    } catch {
      return null;
    }
  };

  let memoryEntries: OfflineRetryEntry<T>[] = [];
  let hasHydrated = false;
  let clearEpoch = 0;
  let flushChain: Promise<void> = Promise.resolve();

  const readEntries = (): OfflineRetryEntry<T>[] => {
    const storage = resolveStorage();
    if (!storage) {
      return [...memoryEntries];
    }
    try {
      const raw = storage.getItem(options.storageKey);
      if (raw === null) {
        if (!hasHydrated) {
          hasHydrated = true;
          memoryEntries = [];
        }
        return [...memoryEntries];
      }
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        memoryEntries = [];
        hasHydrated = true;
        return [];
      }
      const hydrated: OfflineRetryEntry<T>[] = [];
      for (const item of parsed) {
        const entry = hydrateEntry<T>(item);
        if (entry) hydrated.push(entry);
      }
      memoryEntries = hydrated;
      hasHydrated = true;
      return [...memoryEntries];
    } catch {
      return [...memoryEntries];
    }
  };

  const writeEntries = (nextEntries: OfflineRetryEntry<T>[]): OfflineRetryPersistResult<T> => {
    const bounded =
      nextEntries.length > maxItems
        ? nextEntries.slice(nextEntries.length - maxItems)
        : [...nextEntries];

    memoryEntries = bounded;
    hasHydrated = true;

    const storage = resolveStorage();
    if (!storage) {
      return { entries: [...bounded], persisted: false };
    }

    try {
      storage.setItem(options.storageKey, JSON.stringify(bounded));
      return { entries: [...bounded], persisted: true };
    } catch (err) {
      const error = normalizeError(err);
      options.onStorageError?.(error);
      return { entries: [...bounded], persisted: false, error };
    }
  };

  const list = (): OfflineRetryEntry<T>[] => readEntries();

  const enqueue = (
    payload: T,
    meta?: OfflineRetryEnqueueMeta
  ): OfflineRetryPersistResult<T> => {
    const current = readEntries();
    const dedupeKey = meta?.dedupeKey ?? options.getDedupeKey?.(payload);
    const id = meta?.id ?? generateId();
    const entry: OfflineRetryEntry<T> = {
      id,
      payload,
      createdAt: now(),
      attempts: 0,
      ...(dedupeKey !== undefined ? { dedupeKey } : {}),
    };

    const filtered = current.filter((existing) => {
      if (existing.id === id) return false;
      if (dedupeKey !== undefined && existing.dedupeKey === dedupeKey) return false;
      return true;
    });
    filtered.push(entry);

    return writeEntries(filtered);
  };

  const remove = (id: string): OfflineRetryPersistResult<T> => {
    const current = readEntries();
    return writeEntries(current.filter((entry) => entry.id !== id));
  };

  const clear = (): OfflineRetryPersistResult<T> => {
    clearEpoch += 1;
    memoryEntries = [];
    hasHydrated = true;
    const storage = resolveStorage();
    if (!storage) {
      return { entries: [], persisted: false };
    }
    try {
      if (typeof storage.removeItem === "function") {
        storage.removeItem(options.storageKey);
      } else {
        storage.setItem(options.storageKey, "[]");
      }
      return { entries: [], persisted: true };
    } catch (err) {
      const error = normalizeError(err);
      options.onStorageError?.(error);
      return { entries: [], persisted: false, error };
    }
  };

  const evaluateEntry = async (
    entry: OfflineRetryEntry<T>,
    processor: (item: OfflineRetryEntry<T>) => Promise<OfflineRetryOutcome> | OfflineRetryOutcome
  ): Promise<{ status: OfflineRetryDecision; detail?: string | undefined }> => {
    try {
      const outcome = await processor(entry);
      return normalizeOutcome(outcome);
    } catch (err) {
      const httpStatus = extractNumericStatus(err);
      const decision = httpStatus !== null ? classifyStatus(httpStatus) : "retry";
      return {
        status: decision === "ok" ? "retry" : decision,
        detail: normalizeError(err).message,
      };
    }
  };

  const reconcileFlushedEntries = (
    liveEntries: OfflineRetryEntry<T>[],
    snapshotCreatedAt: Map<string, number>,
    retriedById: Map<string, OfflineRetryEntry<T>>
  ): OfflineRetryEntry<T>[] => {
    const reconciled: OfflineRetryEntry<T>[] = [];
    for (const live of liveEntries) {
      const snapTime = snapshotCreatedAt.get(live.id);
      if (snapTime === undefined || live.createdAt !== snapTime) {
        // Newly enqueued or replaced while flush was in-flight -> preserve intact.
        reconciled.push(live);
        continue;
      }
      const updated = retriedById.get(live.id);
      if (updated) {
        reconciled.push(updated);
      }
    }
    return reconciled;
  };

  const applyRetryDecision = (
    entry: OfflineRetryEntry<T>,
    detail: string | undefined,
    retriedById: Map<string, OfflineRetryEntry<T>>
  ): "retried" | "dropped" => {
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
  };

  const runSingleFlush = async (
    processor: (entry: OfflineRetryEntry<T>) => Promise<OfflineRetryOutcome> | OfflineRetryOutcome
  ): Promise<OfflineRetryFlushResult<T>> => {
    const startClearEpoch = clearEpoch;
    const snapshot = readEntries();
    const snapshotCreatedAt = new Map(snapshot.map((item) => [item.id, item.createdAt]));

    let succeeded = 0;
    let retried = 0;
    let dropped = 0;
    const retriedById = new Map<string, OfflineRetryEntry<T>>();

    for (const entry of snapshot) {
      if (clearEpoch !== startClearEpoch) {
        break;
      }
      const normalized = await evaluateEntry(entry, processor);

      if (normalized.status === "ok") {
        succeeded += 1;
      } else if (normalized.status === "drop") {
        dropped += 1;
      } else if (applyRetryDecision(entry, normalized.detail, retriedById) === "dropped") {
        dropped += 1;
      } else {
        retried += 1;
      }
    }

    // If clear() occurred while flushing, do not resurrect cleared items.
    if (clearEpoch !== startClearEpoch) {
      return {
        succeeded,
        retried,
        dropped,
        remaining: readEntries(),
        persisted: true,
      };
    }

    const reconciled = reconcileFlushedEntries(readEntries(), snapshotCreatedAt, retriedById);
    const persistResult = writeEntries(reconciled);
    return {
      succeeded,
      retried,
      dropped,
      remaining: persistResult.entries,
      persisted: persistResult.persisted,
      ...(persistResult.error !== undefined ? { error: persistResult.error } : {}),
    };
  };

  const flush = (
    processor: (entry: OfflineRetryEntry<T>) => Promise<OfflineRetryOutcome> | OfflineRetryOutcome
  ): Promise<OfflineRetryFlushResult<T>> => {
    const run = flushChain.then(() => runSingleFlush(processor));
    flushChain = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  };

  return { list, enqueue, remove, clear, flush };
}
