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
   * When `true` (default), skips triggering a hard reload while offline
   * (`navigator.onLine === false`) and returns `{ recovered: false, reason: "offline" }`.
   */
  checkOnline?: boolean | undefined;
  /** Injectable online-status predicate evaluated when `checkOnline` is `true`. */
  isOnline?: (() => boolean) | undefined;
  /**
   * When `true` (default), `attachWindowListeners()` listens for browser `"online"`
   * events and retries recovery automatically if a chunk failure was deferred while offline.
   */
  recoverOnOnline?: boolean | undefined;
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
   * triggers a page reload (`recovered === true`), keeping React Suspense fallbacks mounted.
   */
  hangOnReload?: boolean | undefined;
  /** Injectable async delay function for deterministic tests. */
  sleep?: ((ms: number) => Promise<void>) | undefined;
}

const DEFAULT_KEY = "abeta:chunk-recovery-ts";
const WN_PREFIX = "__abeta_chunk_recovery__:";
const MAX_FALLBACK_ENTRIES = 32;
const MAX_SETTIMEOUT_MS = 2_147_483_647;

const CHUNK_ERR_RE =
  /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|failed to load module script|not a valid javascript mime type|blocked because of a disallowed mime type|loading (?:css )?chunk \S+ failed|unable to preload css|chunkloaderror/i;

type ReadableKey = "payload" | "preventDefault" | "error" | "message" | "reason" | "name" | "cause";

function readProp(obj: unknown, key: ReadableKey): unknown {
  if (!obj || typeof obj !== "object") return undefined;
  try {
    return key in obj ? Reflect.get(obj, key) : undefined;
  } catch {
    return undefined;
  }
}

function extractErrorText(error: unknown, depth = 0, visited = new Set<object>()): string {
  if (depth > 4 || error === null || error === undefined) return "";
  if (typeof error === "string") return error;
  if (typeof error !== "object" || visited.has(error)) return "";
  visited.add(error);

  const name = readProp(error, "name");
  const msg = readProp(error, "message");
  const cause = readProp(error, "cause");
  const reason = readProp(error, "reason");
  return [
    typeof name === "string" ? name : "",
    typeof msg === "string" ? msg : "",
    cause !== undefined ? extractErrorText(cause, depth + 1, visited) : "",
    reason !== undefined ? extractErrorText(reason, depth + 1, visited) : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * Returns `true` when `error` matches a stale/missing dynamic ES module,
 * SPA HTML-fallback MIME mismatch, or bundler chunk load failure.
 */
export function isChunkLoadError(error: unknown): boolean {
  const text = extractErrorText(error);
  return text.length > 0 && CHUNK_ERR_RE.test(text);
}

function getDefaultStorage(): ChunkRecoveryStorageLike | null {
  try {
    return typeof globalThis !== "undefined" ? (globalThis.sessionStorage ?? null) : null;
  } catch {
    return null;
  }
}

function getDefaultReload(): (() => void) | null {
  try {
    const loc = typeof globalThis !== "undefined" ? globalThis.location : undefined;
    return loc && typeof loc.reload === "function" ? () => loc.reload() : null;
  } catch {
    return null;
  }
}

function readTimestamp(storage: ChunkRecoveryStorageLike | null, key: string): number | null {
  if (!storage) return null;
  try {
    const trimmed = storage.getItem(key)?.trim();
    if (!trimmed || !/^\d+$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeTimestamp(storage: ChunkRecoveryStorageLike | null, key: string, ts: number): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, String(ts));
    return true;
  } catch {
    return false;
  }
}

function setBounded(map: Map<string, number>, key: string, value: number): void {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= MAX_FALLBACK_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

function readWinNameMap(): Map<string, number> | null {
  let raw: string;
  try {
    if (typeof window === "undefined" || typeof window.name !== "string") return null;
    raw = window.name;
  } catch {
    return null;
  }
  if (raw === "") return new Map();
  if (!raw.startsWith(WN_PREFIX)) return null;
  const out = new Map<string, number>();
  try {
    const parsed: unknown = JSON.parse(raw.slice(WN_PREFIX.length));
    if (Array.isArray(parsed)) {
      for (const e of parsed) {
        if (Array.isArray(e) && typeof e[0] === "string" && Number.isSafeInteger(e[1]) && (e[1] as number) >= 0) {
          setBounded(out, e[0], e[1] as number);
        }
      }
    }
  } catch {
    // Corrupt prefixed payload; reset cleanly on next write.
  }
  return out;
}

function writeWinName(key: string, ts: number | null): boolean {
  const map = readWinNameMap();
  if (!map) return false;
  if (ts === null) {
    if (!map.delete(key)) return true;
  } else {
    setBounded(map, key, ts);
  }
  try {
    window.name = map.size === 0 ? "" : WN_PREFIX + JSON.stringify(Array.from(map.entries()));
    return ts === null || window.name.startsWith(WN_PREFIX);
  } catch {
    return false;
  }
}

function isRuntimeOnline(checkOnline: boolean, isOnline?: () => boolean): boolean {
  if (!checkOnline) return true;
  try {
    if (isOnline) return isOnline() !== false;
    return typeof navigator === "undefined" || navigator?.onLine !== false;
  } catch {
    return true;
  }
}

function readClockMs(nowFn: () => number): number {
  try {
    const raw = nowFn();
    if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) return Math.floor(raw);
  } catch {
    // Fall back to Date.now().
  }
  return Date.now();
}

function resolveFiniteNonNegative(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : fallback;
}

function withinCooldown(prev: number | null, nowMs: number, cooldownMs: number): boolean {
  return prev !== null && Math.abs(nowMs - prev) < cooldownMs;
}

function preventDefaultSafe(event: unknown): void {
  const fn = readProp(event, "preventDefault");
  if (typeof fn === "function") {
    try {
      (fn as () => void).call(event);
    } catch {
      // Ignore host event errors.
    }
  }
}

interface RecoveryCtx {
  key: string;
  cooldownMs: number;
  now: () => number;
  checkOnline: boolean;
  isOnline: (() => boolean) | undefined;
  onRecover: ((error: unknown) => void) | undefined;
  defaultReload: boolean;
  useWinName: boolean;
  getStorage: () => ChunkRecoveryStorageLike | null;
  getReload: () => (() => void) | null;
  mem: Map<string, number>;
  active: boolean;
  pending: unknown;
  hasPending: boolean;
}

function rollbackWrite(
  ctx: RecoveryCtx,
  storage: ChunkRecoveryStorageLike | null,
  prevMem: number | null,
  prevStore: number | null,
  prevWn: number | null,
  wroteStore: boolean,
  wroteWn: boolean
): void {
  if (prevMem === null) ctx.mem.delete(ctx.key);
  else setBounded(ctx.mem, ctx.key, prevMem);

  if (wroteStore && storage) {
    try {
      if (prevStore === null) storage.removeItem?.(ctx.key);
      else storage.setItem(ctx.key, String(prevStore));
    } catch {
      // Ignore rollback failures.
    }
  }
  if (wroteWn) writeWinName(ctx.key, prevWn);
}

function runRecovery(ctx: RecoveryCtx, error: unknown, beforeReload?: () => void): ChunkRecoveryResult {
  if (!isChunkLoadError(error)) return { recovered: false, reason: "not_chunk_error" };
  if (ctx.active) return { recovered: false, reason: "throttled" };
  if (!isRuntimeOnline(ctx.checkOnline, ctx.isOnline)) {
    ctx.pending = error;
    ctx.hasPending = true;
    return { recovered: false, reason: "offline" };
  }

  const nowMs = readClockMs(ctx.now);
  const storage = ctx.getStorage();
  const prevStore = readTimestamp(storage, ctx.key);
  const prevMem = ctx.mem.get(ctx.key) ?? null;
  const prevWn = ctx.useWinName ? (readWinNameMap()?.get(ctx.key) ?? null) : null;
  if (
    withinCooldown(prevMem, nowMs, ctx.cooldownMs) ||
    withinCooldown(prevStore, nowMs, ctx.cooldownMs) ||
    withinCooldown(prevWn, nowMs, ctx.cooldownMs)
  ) {
    return { recovered: false, reason: "throttled" };
  }

  const reload = ctx.getReload();
  if (!reload) return { recovered: false, reason: "unavailable" };

  const wroteStore = writeTimestamp(storage, ctx.key, nowMs);
  const wroteWn = !wroteStore && ctx.useWinName ? writeWinName(ctx.key, nowMs) : false;
  if (!wroteStore && !wroteWn && ctx.defaultReload) {
    return { recovered: false, reason: "unavailable" };
  }

  setBounded(ctx.mem, ctx.key, nowMs);
  ctx.pending = null;
  ctx.hasPending = false;
  ctx.active = true;
  try {
    beforeReload?.();
    try {
      ctx.onRecover?.(error);
    } catch {
      // Never allow an observational onRecover hook to block reload.
    }
    try {
      reload();
    } catch {
      rollbackWrite(ctx, storage, prevMem, prevStore, prevWn, wroteStore, wroteWn);
      return { recovered: false, reason: "unavailable" };
    }
    return { recovered: true, reason: "reloaded" };
  } finally {
    ctx.active = false;
  }
}

function attachEvents(
  target: ChunkEventTargetLike,
  recover: (error: unknown, beforeReload?: () => void) => ChunkRecoveryResult,
  onOnline?: () => void
): () => void {
  const pairs: Array<[string, (e: unknown) => void]> = [
    ["vite:preloadError", (e) => recover(readProp(e, "payload") ?? e, () => preventDefaultSafe(e))],
    ["error", (e) => recover(readProp(e, "error") ?? readProp(e, "message") ?? e, () => preventDefaultSafe(e))],
    ["unhandledrejection", (e) => recover(readProp(e, "reason") ?? e, () => preventDefaultSafe(e))],
  ];
  if (onOnline) pairs.push(["online", onOnline]);
  for (const [t, fn] of pairs) target.addEventListener(t, fn);
  return () => {
    for (const [t, fn] of pairs) target.removeEventListener(t, fn);
  };
}

/**
 * Creates a throttled SPA chunk-recovery handler that triggers at most one hard
 * reload per `cooldownMs` window (backed by injectable `sessionStorage`, bounded
 * non-clobbering cross-reload `window.name` persistence when browser storage fails
 * prior to a default `location.reload()`, a bounded in-memory fallback map,
 * re-entrancy protection, clock-skew guards, and an offline guard with optional
 * `"online"` auto-recovery).
 */
export function createChunkRecoveryHandler(options?: ChunkRecoveryOptions): ChunkRecoveryHandler {
  const defaultReload = options?.reload === undefined;
  const ctx: RecoveryCtx = {
    key: (typeof options?.storageKey === "string" ? options.storageKey.trim() : "") || DEFAULT_KEY,
    cooldownMs: resolveFiniteNonNegative(options?.cooldownMs, 30_000),
    now: options?.now ?? Date.now,
    checkOnline: options?.checkOnline ?? true,
    isOnline: options?.isOnline,
    onRecover: options?.onRecover,
    defaultReload,
    useWinName: options?.storage === undefined || defaultReload,
    getStorage: () => (options?.storage !== undefined ? options.storage : getDefaultStorage()),
    getReload: () => options?.reload ?? getDefaultReload(),
    mem: new Map<string, number>(),
    active: false,
    pending: null,
    hasPending: false,
  };

  const recover = (error: unknown, beforeReload?: () => void) => runRecovery(ctx, error, beforeReload);

  const clearThrottle = (): void => {
    ctx.mem.delete(ctx.key);
    ctx.pending = null;
    ctx.hasPending = false;
    if (ctx.useWinName) writeWinName(ctx.key, null);
    try {
      ctx.getStorage()?.removeItem?.(ctx.key);
    } catch {
      // Ignore restricted storage environments.
    }
  };

  const onOnline = (): void => {
    if (!ctx.hasPending) return;
    const deferred = ctx.pending;
    ctx.pending = null;
    ctx.hasPending = false;
    recover(deferred);
  };

  const attachWindowListeners = (target?: ChunkEventTargetLike | null): (() => void) => {
    let resolved = target;
    if (resolved === undefined) {
      resolved = typeof window !== "undefined" ? (window as unknown as ChunkEventTargetLike) : null;
    }
    if (!resolved) return () => {};
    const onlineCb = options?.recoverOnOnline === false ? undefined : onOnline;
    return attachEvents(resolved, recover, onlineCb);
  };

  return { isChunkLoadError, tryRecover: (err) => recover(err), clearThrottle, attachWindowListeners };
}

function defaultSleep(ms: number): Promise<void> {
  const safeMs = Math.min(MAX_SETTIMEOUT_MS, Math.max(0, Math.floor(ms)));
  return new Promise((resolve) => {
    setTimeout(resolve, safeMs);
  });
}

function resolveRetryCount(raw: number | undefined): number {
  return typeof raw === "number" && Number.isFinite(raw) ? Math.min(5, Math.max(0, Math.floor(raw))) : 2;
}

/**
 * Retries a dynamic module importer with bounded exponential backoff on chunk-load
 * errors and optionally invokes a `ChunkRecoveryHandler` once retries are exhausted.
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
      const handler = options?.recoveryHandler;
      if (handler && handler.isChunkLoadError(error) && handler.tryRecover(error).recovered && hangOnReload) {
        return new Promise<T>(() => {});
      }
      throw error;
    }
  }

  throw lastError;
}
