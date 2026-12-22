/**
 * @file live-cache-invalidator.ts — Live HTTP cache-epoch & deploy-version invalidator.
 *
 * Pure RSC/Node-safe module (zero React, zero DOM assumptions). Strictly parses
 * `g:<uint>:u:<uint>` cache-epoch headers (wire-compatible with `go-libs/cacheepoch`),
 * tracks monotonic global & user epochs, composes cleanly with `createVersionCacheEvictor`,
 * and optionally polls a deploy version endpoint on `visibilitychange` with deadband
 * throttling and offline/error resilience.
 */

import type {
  VersionCacheEvictor,
  VersionCacheStorageLike,
} from "./version-cache-evictor";

export interface CacheEpoch {
  /** Monotonic global cache epoch counter (`>= 0`). */
  global: number;
  /** Monotonic per-user cache epoch counter (`>= 0`). */
  user: number;
}

export type LiveCacheInvalidationReason =
  | "global_epoch"
  | "user_epoch"
  | "deploy_version";

export interface LiveCacheEpochInvalidationEvent {
  reason: "global_epoch" | "user_epoch";
  previous: CacheEpoch;
  next: CacheEpoch;
}

export interface LiveCacheDeployInvalidationEvent {
  reason: "deploy_version";
  previous: string | null;
  next: string;
}

export type LiveCacheInvalidationEvent =
  | LiveCacheEpochInvalidationEvent
  | LiveCacheDeployInvalidationEvent;

export interface LiveCacheResponseLike {
  readonly headers: {
    get(name: string): string | null;
  };
}

export interface LiveCacheVisibilityDocumentLike {
  readonly visibilityState?: string | undefined;
  readonly hidden?: boolean | undefined;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
}

export interface LiveCacheFetchResponseLike {
  readonly ok: boolean;
  json(): Promise<unknown>;
}

export type LiveCacheFetchLike = (
  input: string,
  init?: { cache?: "no-store" }
) => Promise<LiveCacheFetchResponseLike>;

export interface LiveCacheDeployPollOptions {
  /** When `true`, immediately triggers one deploy version check on start (default: `false`). */
  immediate?: boolean | undefined;
}

export interface LiveCacheCheckDeployOptions {
  /** When `true`, bypasses `minCheckIntervalMs` deadband throttling for this check (default: `false`). */
  force?: boolean | undefined;
}

export interface LiveCacheInvalidatorOptions {
  /** HTTP response header name read by `observeResponse` (default: `"X-Cache-Epoch"`). */
  headerName?: string | undefined;
  /** Optional initial epoch baseline; observing a higher epoch triggers invalidation immediately. */
  initialEpoch?: Partial<CacheEpoch> | undefined;
  /** Optional storage adapter for persisting last-seen global & user epochs across reloads. */
  storage?: VersionCacheStorageLike | null | undefined;
  /** Storage key for persisted global epoch (default: `"abeta:cache-epoch:global"`). */
  globalEpochStorageKey?: string | undefined;
  /** Storage key for persisted user epoch (default: `"abeta:cache-epoch:user"`). */
  userEpochStorageKey?: string | undefined;
  /** Optional `VersionCacheEvictor` composed automatically on every invalidation. */
  evictor?: Pick<VersionCacheEvictor, "evictNow"> | null | undefined;
  /** Invoked whenever global epoch, user epoch, or remote deploy version advances. */
  onInvalidate?: ((event: LiveCacheInvalidationEvent) => void | Promise<void>) | undefined;
  /** Deploy version manifest URL for `startDeployPoll` / `checkDeployVersion` (default: `"/version.json"`). */
  versionUrl?: string | undefined;
  /** Current client build/deploy version; differing remote versions trigger `"deploy_version"`. */
  currentVersion?: string | undefined;
  /** Remote version strings to ignore (e.g. `["dev"]`; default: none). */
  ignoreVersions?: ReadonlyArray<string> | undefined;
  /** Custom extractor turning parsed JSON from `versionUrl` into a version string or `null`. */
  parseVersionPayload?: ((payload: unknown) => string | null) | undefined;
  /** Minimum interval in ms between deploy checks (deadband; default: `60_000`). */
  minCheckIntervalMs?: number | undefined;
  /** Optional background polling interval in ms while polling is active (default: `0`, disabled). */
  pollIntervalMs?: number | undefined;
  /** Injectable fetch implementation (defaults to `globalThis.fetch` when available). */
  fetch?: LiveCacheFetchLike | null | undefined;
  /** Injectable document target for `visibilitychange` (defaults to `globalThis.document`). */
  document?: LiveCacheVisibilityDocumentLike | null | undefined;
  /** Injectable online predicate (defaults to `globalThis.navigator?.onLine !== false`). */
  isOnline?: (() => boolean) | undefined;
  /** Injectable clock in epoch ms (default: `Date.now`). */
  now?: (() => number) | undefined;
}

export interface LiveCacheInvalidator {
  /** Parses and observes a raw `g:<uint>:u:<uint>` epoch header value. */
  observeHeader: (raw: string | null | undefined) => LiveCacheEpochInvalidationEvent | null;
  /** Reads `headerName` from an HTTP response-like object and delegates to `observeHeader`. */
  observeResponse: (response: LiveCacheResponseLike | null | undefined) => LiveCacheEpochInvalidationEvent | null;
  /** Advances tracked epoch baseline without triggering invalidation (e.g. after a local admin flush). */
  seedEpoch: (epoch: Partial<CacheEpoch>) => void;
  /** Returns the current tracked global/user epoch snapshot, or `null` until both are known. */
  getLastEpoch: () => CacheEpoch | null;
  /** Returns the current tracked deploy build version, or `null` if not seeded/observed. */
  getCurrentDeployVersion: () => string | null;
  /** Performs one deadband-throttled deploy version check against `versionUrl`. */
  checkDeployVersion: (options?: LiveCacheCheckDeployOptions) => Promise<LiveCacheDeployInvalidationEvent | null>;
  /** Attaches `visibilitychange` (and optional periodic interval) deploy version polling. */
  startDeployPoll: (options?: LiveCacheDeployPollOptions) => void;
  /** Detaches deploy poll listeners and clears any active interval timer cleanly. */
  stop: () => void;
  /** Clears tracked user epoch (e.g. on sign-out) while preserving the global epoch baseline. */
  resetUserEpoch: () => void;
  /** Resets tracked epochs and deploy check deadband state. */
  reset: () => void;
  /** Permanently stops polling and detaches all listeners cleanly. */
  dispose: () => void;
}

interface ResolvedConfig {
  headerName: string;
  storage: VersionCacheStorageLike | null;
  globalKey: string;
  userKey: string;
  evictor: Pick<VersionCacheEvictor, "evictNow"> | null;
  onInvalidate: ((event: LiveCacheInvalidationEvent) => void | Promise<void>) | undefined;
  versionUrl: string | null;
  initialDeployVersion: string | null;
  ignoreSet: Set<string>;
  extractVersion: (payload: unknown) => string | null;
  minCheckIntervalMs: number;
  pollIntervalMs: number;
  customFetch: LiveCacheFetchLike | null | undefined;
  customDoc: LiveCacheVisibilityDocumentLike | null | undefined;
  isOnline: (() => boolean) | undefined;
  clock: () => number;
}

interface InvalidatorState {
  lastGlobal: number | null;
  lastUser: number | null;
  currentDeployVersion: string | null;
  lastCheckAtMs: number | null;
  inFlightCheck: Promise<LiveCacheDeployInvalidationEvent | null> | null;
  activeDoc: LiveCacheVisibilityDocumentLike | null;
  visibilityListener: (() => void) | null;
  pollTimer: ReturnType<typeof setInterval> | null;
  disposed: boolean;
}

const DEFAULT_HEADER_NAME = "X-Cache-Epoch";
const DEFAULT_GLOBAL_KEY = "abeta:cache-epoch:global";
const DEFAULT_USER_KEY = "abeta:cache-epoch:user";
const DEFAULT_VERSION_URL = "/version.json";
const DEFAULT_MIN_CHECK_INTERVAL_MS = 60_000;
const MAX_EPOCH_HEADER_LENGTH = 64;
const MAX_VERSION_LENGTH = 128;
const CACHE_EPOCH_RE = /^g:(\d+):u:(\d+)$/;
const DEFAULT_VERSION_KEYS = ["version", "sha", "buildId", "label"] as const;

function hasForbiddenControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code === 0x7f || (code < 0x20 && code !== 0x09)) {
      return true;
    }
  }
  return false;
}

/**
 * Strictly parses a `g:<uint>:u:<uint>` cache-epoch header value
 * (wire-compatible with `go-libs/cacheepoch`).
 */
export function parseCacheEpochHeader(
  raw: string | null | undefined
): CacheEpoch | null {
  if (typeof raw !== "string" || hasForbiddenControlChars(raw)) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_EPOCH_HEADER_LENGTH) {
    return null;
  }
  const match = CACHE_EPOCH_RE.exec(trimmed);
  if (!match?.[1] || !match[2]) {
    return null;
  }
  const globalEpoch = Number(match[1]);
  const userEpoch = Number(match[2]);
  if (!Number.isSafeInteger(globalEpoch) || !Number.isSafeInteger(userEpoch)) {
    return null;
  }
  return { global: globalEpoch, user: userEpoch };
}

function isValidEpochUint(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function parseStoredUint(storage: VersionCacheStorageLike | null, key: string): number | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key)?.trim() ?? "";
    if (!/^\d+$/.test(raw)) return null;
    const parsed = Number(raw);
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredUint(storage: VersionCacheStorageLike | null, key: string, value: number): void {
  if (!storage) return;
  try {
    storage.setItem(key, String(value));
  } catch {
    // Ignore restricted/quota storage write failures.
  }
}

function removeStoredKey(storage: VersionCacheStorageLike | null, key: string): void {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore storage removal errors.
  }
}

function normalizeVersionString(raw: unknown): string | null {
  if (typeof raw !== "string" || hasForbiddenControlChars(raw)) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_VERSION_LENGTH) return null;
  return trimmed;
}

function defaultExtractVersion(payload: unknown): string | null {
  if (typeof payload === "string") return normalizeVersionString(payload);
  if (!payload || typeof payload !== "object") return null;
  for (const field of DEFAULT_VERSION_KEYS) {
    const desc = Object.getOwnPropertyDescriptor(payload, field);
    const parsed = normalizeVersionString(desc?.value);
    if (parsed !== null) return parsed;
  }
  return null;
}

function sanitizeVersionUrl(raw: string | undefined): string | null {
  const candidate = (raw ?? DEFAULT_VERSION_URL).trim();
  if (!candidate || hasForbiddenControlChars(candidate)) return null;
  if (candidate.startsWith("/") && !candidate.startsWith("//")) return candidate;
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? candidate : null;
  } catch {
    return null;
  }
}

function resolveDefaultDocument(): LiveCacheVisibilityDocumentLike | null {
  try {
    if (typeof globalThis !== "undefined" && "document" in globalThis && globalThis.document) {
      return globalThis.document as unknown as LiveCacheVisibilityDocumentLike;
    }
  } catch {
    // SSR or restricted host.
  }
  return null;
}

function resolveDefaultFetch(): LiveCacheFetchLike | null {
  try {
    if (typeof globalThis !== "undefined" && typeof globalThis.fetch === "function") {
      return globalThis.fetch.bind(globalThis) as unknown as LiveCacheFetchLike;
    }
  } catch {
    // Unavailable.
  }
  return null;
}

function readOnlineStatus(custom?: () => boolean): boolean {
  if (custom) {
    try {
      return Boolean(custom());
    } catch {
      return true;
    }
  }
  try {
    if (typeof globalThis !== "undefined" && "navigator" in globalThis && globalThis.navigator) {
      return globalThis.navigator.onLine !== false;
    }
  } catch {
    // Fail open when navigator.onLine is restricted.
  }
  return true;
}

function safeNow(clock: () => number): number {
  try {
    const value = clock();
    return Number.isFinite(value) ? value : Date.now();
  } catch {
    return Date.now();
  }
}

function notifySafely(
  callback: ((event: LiveCacheInvalidationEvent) => void | Promise<void>) | undefined,
  event: LiveCacheInvalidationEvent
): void {
  if (!callback) return;
  try {
    void Promise.resolve(callback(event)).catch(() => undefined);
  } catch {
    // Isolate callback exceptions from response/polling paths.
  }
}

function readInitialEpoch(
  initial: number | undefined,
  storage: VersionCacheStorageLike | null,
  storageKey: string
): number | null {
  const stored = parseStoredUint(storage, storageKey);
  if (isValidEpochUint(initial)) {
    return stored !== null ? Math.max(initial, stored) : initial;
  }
  return stored;
}

function resolveConfig(options: LiveCacheInvalidatorOptions): ResolvedConfig {
  const minMs = options.minCheckIntervalMs;
  const pollMs = options.pollIntervalMs;
  return {
    headerName: options.headerName?.trim() || DEFAULT_HEADER_NAME,
    storage: options.storage ?? null,
    globalKey: options.globalEpochStorageKey?.trim() || DEFAULT_GLOBAL_KEY,
    userKey: options.userEpochStorageKey?.trim() || DEFAULT_USER_KEY,
    evictor: options.evictor ?? null,
    onInvalidate: options.onInvalidate,
    versionUrl: sanitizeVersionUrl(options.versionUrl),
    initialDeployVersion: normalizeVersionString(options.currentVersion),
    ignoreSet: new Set((options.ignoreVersions ?? []).map((v) => v.trim()).filter(Boolean)),
    extractVersion: options.parseVersionPayload ?? defaultExtractVersion,
    minCheckIntervalMs:
      typeof minMs === "number" && Number.isFinite(minMs) && minMs >= 0
        ? minMs
        : DEFAULT_MIN_CHECK_INTERVAL_MS,
    pollIntervalMs:
      typeof pollMs === "number" && Number.isFinite(pollMs) && pollMs > 0 ? pollMs : 0,
    customFetch: options.fetch,
    customDoc: options.document,
    isOnline: options.isOnline,
    clock: options.now ?? Date.now,
  };
}

function applyEpochHeader(
  cfg: ResolvedConfig,
  state: InvalidatorState,
  raw: string | null | undefined
): LiveCacheEpochInvalidationEvent | null {
  if (state.disposed) return null;
  const parsed = parseCacheEpochHeader(raw);
  if (!parsed) return null;

  const prevGlobal = state.lastGlobal;
  const prevUser = state.lastUser;
  const globalAdvanced = prevGlobal !== null && parsed.global > prevGlobal;
  const userAdvanced = prevUser !== null && parsed.user > prevUser;

  const nextGlobal = prevGlobal === null ? parsed.global : Math.max(prevGlobal, parsed.global);
  const nextUser = prevUser === null ? parsed.user : Math.max(prevUser, parsed.user);
  state.lastGlobal = nextGlobal;
  state.lastUser = nextUser;
  writeStoredUint(cfg.storage, cfg.globalKey, nextGlobal);
  writeStoredUint(cfg.storage, cfg.userKey, nextUser);

  if (!globalAdvanced && !userAdvanced) return null;

  const event: LiveCacheEpochInvalidationEvent = {
    reason: globalAdvanced ? "global_epoch" : "user_epoch",
    previous: { global: prevGlobal ?? nextGlobal, user: prevUser ?? nextUser },
    next: { global: nextGlobal, user: nextUser },
  };
  if (cfg.evictor) {
    void cfg.evictor.evictNow().catch(() => undefined);
  }
  notifySafely(cfg.onInvalidate, event);
  return event;
}

async function fetchDeployVersionChange(
  cfg: ResolvedConfig,
  state: InvalidatorState
): Promise<LiveCacheDeployInvalidationEvent | null> {
  const fetchFn = cfg.customFetch !== undefined ? cfg.customFetch : resolveDefaultFetch();
  if (!fetchFn || !cfg.versionUrl) return null;
  try {
    const response = await fetchFn(cfg.versionUrl, { cache: "no-store" });
    if (!response.ok) return null;
    const payload = await response.json();
    const remoteVersion = normalizeVersionString(cfg.extractVersion(payload));
    if (!remoteVersion || cfg.ignoreSet.has(remoteVersion)) return null;
    if (state.currentDeployVersion === null) {
      state.currentDeployVersion = remoteVersion;
      return null;
    }
    if (remoteVersion === state.currentDeployVersion) return null;

    const event: LiveCacheDeployInvalidationEvent = {
      reason: "deploy_version",
      previous: state.currentDeployVersion,
      next: remoteVersion,
    };
    state.currentDeployVersion = remoteVersion;
    if (cfg.evictor) {
      await cfg.evictor.evictNow(remoteVersion).catch(() => undefined);
    }
    notifySafely(cfg.onInvalidate, event);
    return event;
  } catch {
    return null;
  }
}

function stopPollListeners(state: InvalidatorState): void {
  if (state.activeDoc && state.visibilityListener) {
    try {
      state.activeDoc.removeEventListener("visibilitychange", state.visibilityListener);
    } catch {
      // Ignore teardown failures on custom targets.
    }
  }
  state.activeDoc = null;
  state.visibilityListener = null;
  if (state.pollTimer !== null) {
    clearInterval(state.pollTimer);
    state.pollTimer = null;
  }
}

function attachPollListeners(
  cfg: ResolvedConfig,
  state: InvalidatorState,
  triggerCheck: () => void,
  immediate: boolean
): void {
  if (state.disposed) return;
  if (!state.visibilityListener) {
    const doc = cfg.customDoc !== undefined ? cfg.customDoc : resolveDefaultDocument();
    if (doc) {
      const listener = () => {
        const visible =
          typeof doc.visibilityState === "string"
            ? doc.visibilityState === "visible"
            : doc.hidden !== true;
        if (visible) triggerCheck();
      };
      doc.addEventListener("visibilitychange", listener);
      state.activeDoc = doc;
      state.visibilityListener = listener;
    }
  }
  if (cfg.pollIntervalMs > 0 && state.pollTimer === null) {
    state.pollTimer = setInterval(triggerCheck, cfg.pollIntervalMs);
  }
  if (immediate) triggerCheck();
}

/**
 * Creates a live cache-epoch and deploy-version invalidator that observes HTTP
 * `g:<uint>:u:<uint>` epoch headers, composes cleanly with `createVersionCacheEvictor`,
 * and optionally polls `/version.json` on `visibilitychange` with deadband throttling.
 */
export function createLiveCacheInvalidator(
  options: LiveCacheInvalidatorOptions = {}
): LiveCacheInvalidator {
  const cfg = resolveConfig(options);
  const state: InvalidatorState = {
    lastGlobal: readInitialEpoch(options.initialEpoch?.global, cfg.storage, cfg.globalKey),
    lastUser: readInitialEpoch(options.initialEpoch?.user, cfg.storage, cfg.userKey),
    currentDeployVersion: cfg.initialDeployVersion,
    lastCheckAtMs: null,
    inFlightCheck: null,
    activeDoc: null,
    visibilityListener: null,
    pollTimer: null,
    disposed: false,
  };

  const checkDeployVersion = (
    checkOptions?: LiveCacheCheckDeployOptions
  ): Promise<LiveCacheDeployInvalidationEvent | null> => {
    if (state.disposed || !readOnlineStatus(cfg.isOnline)) return Promise.resolve(null);
    if (state.inFlightCheck) return state.inFlightCheck;
    const nowMs = safeNow(cfg.clock);
    const inDeadband =
      !checkOptions?.force &&
      state.lastCheckAtMs !== null &&
      Math.abs(nowMs - state.lastCheckAtMs) < cfg.minCheckIntervalMs;
    if (inDeadband) return Promise.resolve(null);
    state.lastCheckAtMs = nowMs;
    const promise = fetchDeployVersionChange(cfg, state).finally(() => {
      if (state.inFlightCheck === promise) state.inFlightCheck = null;
    });
    state.inFlightCheck = promise;
    return promise;
  };

  return {
    observeHeader: (raw) => applyEpochHeader(cfg, state, raw),
    observeResponse: (response) => {
      if (!response) return null;
      try {
        return applyEpochHeader(cfg, state, response.headers.get(cfg.headerName));
      } catch {
        return null;
      }
    },
    seedEpoch: (epoch) => {
      if (isValidEpochUint(epoch.global)) {
        state.lastGlobal = epoch.global;
        writeStoredUint(cfg.storage, cfg.globalKey, epoch.global);
      }
      if (isValidEpochUint(epoch.user)) {
        state.lastUser = epoch.user;
        writeStoredUint(cfg.storage, cfg.userKey, epoch.user);
      }
    },
    getLastEpoch: () =>
      state.lastGlobal !== null && state.lastUser !== null
        ? { global: state.lastGlobal, user: state.lastUser }
        : null,
    getCurrentDeployVersion: () => state.currentDeployVersion,
    checkDeployVersion,
    startDeployPoll: (pollOptions) =>
      attachPollListeners(cfg, state, () => void checkDeployVersion(), Boolean(pollOptions?.immediate)),
    stop: () => stopPollListeners(state),
    resetUserEpoch: () => {
      state.lastUser = null;
      removeStoredKey(cfg.storage, cfg.userKey);
    },
    reset: () => {
      state.lastGlobal = null;
      state.lastUser = null;
      state.lastCheckAtMs = null;
      state.currentDeployVersion = cfg.initialDeployVersion;
      removeStoredKey(cfg.storage, cfg.globalKey);
      removeStoredKey(cfg.storage, cfg.userKey);
    },
    dispose: () => {
      state.disposed = true;
      stopPollListeners(state);
    },
  };
}
