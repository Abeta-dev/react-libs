/**
 * @file chunk-recovery.ts — Stale SPA chunk-load detection & throttled reload recovery.
 *
 * Pure RSC/Node-safe module (zero React, zero DOM assumptions). All browser
 * adapters (`storage`, `reload`, `now`, `sleep`) are injectable for deterministic
 * unit testing in Node environments.
 */

export interface ChunkRecoveryStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?: ((key: string) => void) | undefined;
}

export interface ChunkRecoveryOptions {
  /** Session storage key used to throttle hard reloads (default: `"abeta:chunk-recovery-ts"`). */
  storageKey?: string | undefined;
  /** Minimum interval in ms between automatic hard reloads (default: `30_000`). */
  cooldownMs?: number | undefined;
  /** Injectable storage adapter (defaults to `globalThis.sessionStorage` when available). */
  storage?: ChunkRecoveryStorageLike | null | undefined;
  /** Injectable reload trigger (defaults to `() => globalThis.location?.reload()`). */
  reload?: (() => void) | undefined;
  /** Injectable clock in epoch milliseconds (default: `Date.now`). */
  now?: (() => number) | undefined;
  /** Optional callback invoked right before triggering a hard reload. */
  onRecover?: ((error: unknown) => void) | undefined;
}

export type ChunkRecoveryReason =
  | "reloaded"
  | "not_chunk_error"
  | "throttled"
  | "unavailable";

export interface ChunkRecoveryResult {
  recovered: boolean;
  reason: ChunkRecoveryReason;
}

export interface ChunkEventTargetLike {
  addEventListener(type: string, listener: (event: unknown) => void): void;
  removeEventListener(type: string, listener: (event: unknown) => void): void;
}

export interface ChunkRecoveryHandler {
  isChunkLoadError: (error: unknown) => boolean;
  tryRecover: (error: unknown) => ChunkRecoveryResult;
  clearThrottle: () => void;
  attachWindowListeners: (target?: ChunkEventTargetLike | null) => () => void;
}

export interface ImportWithRetryOptions {
  /** Number of retry attempts after the initial failure (default: `2`, clamped to `0..5`). */
  retries?: number | undefined;
  /** Initial exponential backoff delay in ms (default: `250`). */
  baseDelayMs?: number | undefined;
  /** Upper bound for backoff delay in ms (default: `4_000`). */
  maxDelayMs?: number | undefined;
  /** Optional predicate overriding `isChunkLoadError` for retry decisions. */
  shouldRetry?: ((error: unknown, attempt: number) => boolean) | undefined;
  /** Optional recovery handler triggered once retries are exhausted on a chunk error. */
  recoveryHandler?: ChunkRecoveryHandler | undefined;
  /** Injectable async delay function for deterministic tests. */
  sleep?: ((ms: number) => Promise<void>) | undefined;
}

const CHUNK_ERROR_PATTERNS: ReadonlyArray<RegExp> = [
  /failed to fetch dynamically imported module/i,
  /importing a module script failed/i,
  /error loading dynamically imported module/i,
  /loading css chunk \S+ failed/i,
  /loading chunk \S+ failed/i,
  /unable to preload css/i,
  /chunkloaderror/i,
];

type SafeReadableKey = "payload" | "preventDefault" | "error" | "message" | "reason" | "name";

function readSafeProperty(obj: unknown, key: SafeReadableKey): unknown {
  if (!obj || typeof obj !== "object") {
    return undefined;
  }
  try {
    if (!(key in obj)) {
      return undefined;
    }
    const record = obj as Partial<Record<SafeReadableKey, unknown>>;
    switch (key) {
      case "payload":
        return record.payload;
      case "preventDefault":
        return record.preventDefault;
      case "error":
        return record.error;
      case "message":
        return record.message;
      case "reason":
        return record.reason;
      case "name":
        return record.name;
    }
  } catch {
    return undefined;
  }
}

function extractChunkErrorText(error: unknown, depth = 0): string {
  if (depth > 4 || error === null || error === undefined) {
    return "";
  }
  if (typeof error === "string") {
    return error;
  }
  if (error instanceof Error) {
    const parts = [error.name, error.message];
    const cause = (error as { cause?: unknown }).cause;
    if (cause !== undefined) {
      parts.push(extractChunkErrorText(cause, depth + 1));
    }
    return parts.filter(Boolean).join(" ");
  }
  if (typeof error === "object") {
    const nameVal = readSafeProperty(error, "name");
    const msgVal = readSafeProperty(error, "message");
    const reasonVal = readSafeProperty(error, "reason");
    const parts = [
      typeof nameVal === "string" ? nameVal : "",
      typeof msgVal === "string" ? msgVal : "",
      reasonVal !== undefined ? extractChunkErrorText(reasonVal, depth + 1) : "",
    ];
    return parts.filter(Boolean).join(" ");
  }
  return "";
}

/**
 * Returns `true` when `error` matches a stale/missing dynamic ES module or
 * bundler chunk load failure (Vite, Rollup, Webpack, Safari/Firefox module import).
 */
export function isChunkLoadError(error: unknown): boolean {
  const text = extractChunkErrorText(error);
  if (!text) {
    return false;
  }
  return CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(text));
}

function getDefaultSessionStorage(): ChunkRecoveryStorageLike | null {
  try {
    if (typeof globalThis !== "undefined" && "sessionStorage" in globalThis && globalThis.sessionStorage) {
      return globalThis.sessionStorage;
    }
  } catch {
    // Restricted storage context (e.g. sandboxed iframe or privacy mode).
  }
  return null;
}

function getDefaultReload(): (() => void) | null {
  try {
    if (
      typeof globalThis !== "undefined" &&
      "location" in globalThis &&
      globalThis.location &&
      typeof globalThis.location.reload === "function"
    ) {
      return () => globalThis.location.reload();
    }
  } catch {
    // Non-browser runtime.
  }
  return null;
}

function readTimestamp(storage: ChunkRecoveryStorageLike | null, key: string): number | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeTimestamp(storage: ChunkRecoveryStorageLike | null, key: string, ts: number): void {
  if (!storage) return;
  try {
    storage.setItem(key, String(ts));
  } catch {
    // Ignore quota or privacy-mode storage errors; in-memory fallback still guards loops.
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function attachRecoveryEvents(
  target: ChunkEventTargetLike,
  tryRecover: (error: unknown) => ChunkRecoveryResult
): () => void {
  const onPreloadError = (event: unknown) => {
    const payload = readSafeProperty(event, "payload") ?? event;
    const result = tryRecover(payload);
    if (result.recovered) {
      const prevent = readSafeProperty(event, "preventDefault");
      if (typeof prevent === "function") {
        (prevent as () => void).call(event);
      }
    }
  };

  const onError = (event: unknown) => {
    const err = readSafeProperty(event, "error") ?? readSafeProperty(event, "message") ?? event;
    tryRecover(err);
  };

  const onRejection = (event: unknown) => {
    tryRecover(readSafeProperty(event, "reason") ?? event);
  };

  target.addEventListener("vite:preloadError", onPreloadError);
  target.addEventListener("error", onError);
  target.addEventListener("unhandledrejection", onRejection);

  return () => {
    target.removeEventListener("vite:preloadError", onPreloadError);
    target.removeEventListener("error", onError);
    target.removeEventListener("unhandledrejection", onRejection);
  };
}

function resolveEventTarget(target?: ChunkEventTargetLike | null): ChunkEventTargetLike | null {
  if (target !== undefined) {
    return target;
  }
  if (typeof window !== "undefined") {
    return window as unknown as ChunkEventTargetLike;
  }
  return null;
}

/**
 * Creates a throttled SPA chunk-recovery handler that triggers at most one hard
 * reload per `cooldownMs` window (backed by injectable `sessionStorage` + an
 * in-memory fallback guard for privacy-restricted browsers).
 */
export function createChunkRecoveryHandler(
  options?: ChunkRecoveryOptions
): ChunkRecoveryHandler {
  const storageKey = options?.storageKey ?? "abeta:chunk-recovery-ts";
  const cooldownMs = Math.max(0, options?.cooldownMs ?? 30_000);
  const now = options?.now ?? Date.now;
  let lastAttemptMs: number | null = null;

  const resolveStorage = (): ChunkRecoveryStorageLike | null =>
    options?.storage !== undefined ? options.storage : getDefaultSessionStorage();

  const resolveReload = (): (() => void) | null =>
    options?.reload ?? getDefaultReload();

  const tryRecover = (error: unknown): ChunkRecoveryResult => {
    if (!isChunkLoadError(error)) {
      return { recovered: false, reason: "not_chunk_error" };
    }
    const currentMs = now();
    const storage = resolveStorage();
    const persistedMs = readTimestamp(storage, storageKey);
    const previousMs =
      lastAttemptMs !== null && persistedMs !== null
        ? Math.max(lastAttemptMs, persistedMs)
        : (lastAttemptMs ?? persistedMs);

    if (previousMs !== null && currentMs >= previousMs && currentMs - previousMs < cooldownMs) {
      return { recovered: false, reason: "throttled" };
    }
    const triggerReload = resolveReload();
    if (!triggerReload) {
      return { recovered: false, reason: "unavailable" };
    }
    lastAttemptMs = currentMs;
    writeTimestamp(storage, storageKey, currentMs);
    options?.onRecover?.(error);
    triggerReload();
    return { recovered: true, reason: "reloaded" };
  };

  const clearThrottle = (): void => {
    lastAttemptMs = null;
    try {
      resolveStorage()?.removeItem?.(storageKey);
    } catch {
      // Ignore restricted storage environments.
    }
  };

  const attachWindowListeners = (target?: ChunkEventTargetLike | null): (() => void) => {
    const resolved = resolveEventTarget(target);
    return resolved ? attachRecoveryEvents(resolved, tryRecover) : () => {};
  };

  return { isChunkLoadError, tryRecover, clearThrottle, attachWindowListeners };
}

/**
 * Retries a dynamic module importer with bounded exponential backoff on chunk-load
 * errors and optionally invokes a `ChunkRecoveryHandler` once retries are exhausted.
 */
export async function importWithRetry<T>(
  importer: () => Promise<T>,
  options?: ImportWithRetryOptions
): Promise<T> {
  const retries = Math.min(5, Math.max(0, Math.floor(options?.retries ?? 2)));
  const baseDelayMs = Math.max(0, options?.baseDelayMs ?? 250);
  const maxDelayMs = Math.max(baseDelayMs, options?.maxDelayMs ?? 4_000);
  const sleep = options?.sleep ?? defaultSleep;
  const shouldRetry = options?.shouldRetry ?? ((err: unknown) => isChunkLoadError(err));

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await importer();
    } catch (error) {
      lastError = error;
      if (attempt < retries && shouldRetry(error, attempt)) {
        const delayMs = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
        if (delayMs > 0) {
          await sleep(delayMs);
        }
        continue;
      }
      if (isChunkLoadError(error) && options?.recoveryHandler) {
        options.recoveryHandler.tryRecover(error);
      }
      throw error;
    }
  }

  throw lastError;
}
