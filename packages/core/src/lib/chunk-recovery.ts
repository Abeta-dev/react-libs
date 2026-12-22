/**
 * @file chunk-recovery.ts — Stale SPA chunk-load detection & throttled reload recovery.
 *
 * Pure RSC/Node-safe module (zero React, zero DOM assumptions). All browser
 * adapters (`storage`, `reload`, `now`, `isOnline`, `sleep`) are injectable for
 * deterministic unit testing in Node environments.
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
  /**
   * When `true` (default), skips triggering a hard reload while the browser reports
   * offline (`navigator.onLine === false`) and returns `{ recovered: false, reason: "offline" }`
   * so an active SPA is not replaced with a browser offline error page.
   */
  checkOnline?: boolean | undefined;
  /**
   * Injectable online-status predicate evaluated when `checkOnline` is `true`
   * (defaults to checking `navigator.onLine !== false` when available).
   */
  isOnline?: (() => boolean) | undefined;
  /** Optional callback invoked right before triggering a hard reload. */
  onRecover?: ((error: unknown) => void) | undefined;
}

export type ChunkRecoveryReason =
  | "reloaded"
  | "not_chunk_error"
  | "offline"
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
  /**
   * When `true` (default), returns a pending promise if `recoveryHandler.tryRecover(error)`
   * triggers a page reload (`recovered === true`), keeping React Suspense fallbacks mounted
   * instead of flashing an error boundary before browser navigation takes over.
   * Set to `false` to rethrow the error immediately after triggering reload.
   */
  hangOnReload?: boolean | undefined;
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

type SafeReadableKey = "payload" | "preventDefault" | "error" | "message" | "reason" | "name" | "cause";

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
      case "cause":
        return record.cause;
    }
  } catch {
    return undefined;
  }
}

function extractChunkErrorText(
  error: unknown,
  depth = 0,
  visited: Set<object> = new Set<object>()
): string {
  if (depth > 4 || error === null || error === undefined) {
    return "";
  }
  if (typeof error === "string") {
    return error;
  }
  if (typeof error !== "object") {
    return "";
  }
  if (visited.has(error)) {
    return "";
  }
  visited.add(error);

  const nameVal = readSafeProperty(error, "name");
  const msgVal = readSafeProperty(error, "message");
  const causeVal = readSafeProperty(error, "cause");
  const reasonVal = readSafeProperty(error, "reason");
  const parts = [
    typeof nameVal === "string" ? nameVal : "",
    typeof msgVal === "string" ? msgVal : "",
    causeVal !== undefined ? extractChunkErrorText(causeVal, depth + 1, visited) : "",
    reasonVal !== undefined ? extractChunkErrorText(reasonVal, depth + 1, visited) : "",
  ];
  return parts.filter(Boolean).join(" ");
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
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function getDefaultIsOnline(): boolean {
  try {
    if (typeof navigator !== "undefined" && navigator && typeof navigator.onLine === "boolean") {
      return navigator.onLine;
    }
  } catch {
    // Restricted runtime or hostile navigator getter; assume online so recovery is not blocked.
  }
  return true;
}

function isRuntimeOnline(checkOnline: boolean, isOnline?: () => boolean): boolean {
  if (!checkOnline) {
    return true;
  }
  if (isOnline) {
    try {
      return isOnline() !== false;
    } catch {
      return true;
    }
  }
  return getDefaultIsOnline();
}

function writeTimestamp(storage: ChunkRecoveryStorageLike | null, key: string, ts: number): void {
  if (!storage) return;
  try {
    storage.setItem(key, String(ts));
  } catch {
    // Restricted storage context (e.g. privacy mode, sandboxed iframe, or quota exceeded).
    // The per-handler in-memory fallback map still enforces the cooldown guard.
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function callPreventDefaultSafe(event: unknown): void {
  const prevent = readSafeProperty(event, "preventDefault");
  if (typeof prevent === "function") {
    try {
      (prevent as () => void).call(event);
    } catch {
      // Ignore host event errors.
    }
  }
}

function attachRecoveryEvents(
  target: ChunkEventTargetLike,
  recoverWithHook: (error: unknown, beforeReload?: () => void) => ChunkRecoveryResult
): () => void {
  const onPreloadError = (event: unknown) => {
    const payload = readSafeProperty(event, "payload") ?? event;
    recoverWithHook(payload, () => callPreventDefaultSafe(event));
  };

  const onError = (event: unknown) => {
    const err = readSafeProperty(event, "error") ?? readSafeProperty(event, "message") ?? event;
    recoverWithHook(err, () => callPreventDefaultSafe(event));
  };

  const onRejection = (event: unknown) => {
    recoverWithHook(readSafeProperty(event, "reason") ?? event, () => callPreventDefaultSafe(event));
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

function isWithinCooldown(previousMs: number | null, currentMs: number, cooldownMs: number): boolean {
  return previousMs !== null && Math.abs(currentMs - previousMs) < cooldownMs;
}

function resolveFiniteNonNegative(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : fallback;
}

/**
 * Creates a throttled SPA chunk-recovery handler that triggers at most one hard
 * reload per `cooldownMs` window (backed by injectable `sessionStorage` with a
 * per-handler in-memory timestamp fallback map for privacy-restricted browsers,
 * storage quota errors, and clock skew, plus a `navigator.onLine` offline guard).
 */
export function createChunkRecoveryHandler(
  options?: ChunkRecoveryOptions
): ChunkRecoveryHandler {
  const storageKey = options?.storageKey ?? "abeta:chunk-recovery-ts";
  const cooldownMs = resolveFiniteNonNegative(options?.cooldownMs, 30_000);
  const now = options?.now ?? Date.now;
  const checkOnline = options?.checkOnline ?? true;
  const fallbackTimestamps = new Map<string, number>();

  const resolveStorage = (): ChunkRecoveryStorageLike | null =>
    options?.storage !== undefined ? options.storage : getDefaultSessionStorage();

  const resolveReload = (): (() => void) | null =>
    options?.reload ?? getDefaultReload();

  const recoverInternal = (error: unknown, beforeReload?: () => void): ChunkRecoveryResult => {
    if (!isChunkLoadError(error)) {
      return { recovered: false, reason: "not_chunk_error" };
    }
    if (!isRuntimeOnline(checkOnline, options?.isOnline)) {
      return { recovered: false, reason: "offline" };
    }
    const rawNow = now();
    const currentMs = typeof rawNow === "number" && Number.isFinite(rawNow) ? rawNow : Date.now();
    const storage = resolveStorage();
    const persistedMs = readTimestamp(storage, storageKey);
    const fallbackMs = fallbackTimestamps.get(storageKey) ?? null;

    if (
      isWithinCooldown(fallbackMs, currentMs, cooldownMs) ||
      isWithinCooldown(persistedMs, currentMs, cooldownMs)
    ) {
      return { recovered: false, reason: "throttled" };
    }
    const triggerReload = resolveReload();
    if (!triggerReload) {
      return { recovered: false, reason: "unavailable" };
    }
    writeTimestamp(storage, storageKey, currentMs);
    fallbackTimestamps.set(storageKey, currentMs);
    beforeReload?.();
    try {
      options?.onRecover?.(error);
    } catch {
      // Never allow an observational onRecover hook to block recovery reload.
    }
    triggerReload();
    return { recovered: true, reason: "reloaded" };
  };

  const tryRecover = (error: unknown): ChunkRecoveryResult => recoverInternal(error);

  const clearThrottle = (): void => {
    fallbackTimestamps.delete(storageKey);
    try {
      resolveStorage()?.removeItem?.(storageKey);
    } catch {
      // Ignore restricted storage environments.
    }
  };

  const attachWindowListeners = (target?: ChunkEventTargetLike | null): (() => void) => {
    const resolved = resolveEventTarget(target);
    return resolved ? attachRecoveryEvents(resolved, recoverInternal) : () => {};
  };

  return { isChunkLoadError, tryRecover, clearThrottle, attachWindowListeners };
}

function resolveRetryCount(rawRetries: number | undefined): number {
  if (typeof rawRetries !== "number" || !Number.isFinite(rawRetries)) return 2;
  return Math.min(5, Math.max(0, Math.floor(rawRetries)));
}

function createPendingReloadPromise<T>(): Promise<T> {
  return new Promise<T>(() => {
    // Intentionally never settles while browser navigation reloads the document.
  });
}

function triggerRecoveryAndShouldHang(
  error: unknown,
  recoveryHandler: ChunkRecoveryHandler | undefined,
  hangOnReload: boolean
): boolean {
  if (!recoveryHandler || !isChunkLoadError(error)) {
    return false;
  }
  return recoveryHandler.tryRecover(error).recovered && hangOnReload;
}

/**
 * Retries a dynamic module importer with bounded exponential backoff on chunk-load
 * errors and optionally invokes a `ChunkRecoveryHandler` once retries are exhausted.
 * When `recoveryHandler.tryRecover(error)` triggers a reload and `hangOnReload` is
 * enabled (default `true`), returns a pending promise to avoid flashing an error
 * boundary before browser navigation unloads the page.
 */
export async function importWithRetry<T>(
  importer: () => Promise<T>,
  options?: ImportWithRetryOptions
): Promise<T> {
  const retries = resolveRetryCount(options?.retries);
  const baseDelayMs = resolveFiniteNonNegative(options?.baseDelayMs, 250);
  const maxDelayMs = Math.max(baseDelayMs, resolveFiniteNonNegative(options?.maxDelayMs, 4_000));
  const sleep = options?.sleep ?? defaultSleep;
  const shouldRetry = options?.shouldRetry ?? ((err: unknown) => isChunkLoadError(err));
  const hangOnReload = options?.hangOnReload ?? true;

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await importer();
    } catch (error) {
      lastError = error;
      if (attempt < retries && shouldRetry(error, attempt)) {
        const delayMs = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
        if (delayMs > 0) await sleep(delayMs);
        continue;
      }
      if (triggerRecoveryAndShouldHang(error, options?.recoveryHandler, hangOnReload)) {
        return createPendingReloadPromise<T>();
      }
      throw error;
    }
  }

  throw lastError;
}
