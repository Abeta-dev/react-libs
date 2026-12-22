/**
 * @file api-version-store.ts — Headless backend API version observer store.
 *
 * Pure RSC/Node-safe module tracking `X-App-Version` / `X-API-Version` response
 * headers, detecting version changes and client-vs-server mismatches, and notifying
 * subscribers cleanly (compatible with React's `useSyncExternalStore`).
 */

export interface ApiVersionResponseLike {
  readonly headers: {
    get(name: string): string | null;
  };
}

export interface ApiVersionMismatchEvent {
  /** Newly observed backend version string. */
  observed: string;
  /** Previously observed version string, or `null` if this was the first observation. */
  previous: string | null;
  /** Client-configured expected version, or `null` when none was configured. */
  expected: string | null;
  /** Why mismatch fired: differs from `expectedVersion` or changed across responses. */
  reason: "expected_mismatch" | "version_changed";
}

export interface ApiVersionSnapshot {
  version: string | null;
  previousVersion: string | null;
  expectedVersion: string | null;
  mismatched: boolean;
  observedCount: number;
}

export type ApiVersionListener = (
  version: string | null,
  previous: string | null
) => void;

export interface ApiVersionStoreOptions {
  /** Optional initial version value before any response header is observed. */
  initialVersion?: string | null | undefined;
  /** Optional expected backend version; any differing observed version triggers `onMismatch`. */
  expectedVersion?: string | null | undefined;
  /** Response headers checked in priority order by `observeResponse` (default: `["X-App-Version", "X-API-Version"]`). */
  headerNames?: ReadonlyArray<string> | undefined;
  /** Maximum accepted header value length (default: `128`). */
  maxLength?: number | undefined;
  /** Optional callback invoked whenever the tracked version changes. */
  onChange?: ((next: string | null, previous: string | null) => void) | undefined;
  /** Optional callback invoked on expected-version mismatch or mid-session backend version change. */
  onMismatch?: ((event: ApiVersionMismatchEvent) => void) | undefined;
}

export interface ApiVersionStore {
  /** Records a raw backend version header value; returns `true` when tracked version changed. */
  observeHeader: (raw: string | null | undefined) => boolean;
  /** Extracts the first non-empty configured version header from an HTTP response. */
  observeResponse: (response: ApiVersionResponseLike | null | undefined) => boolean;
  /** Returns the latest observed backend version string, or `null`. */
  getVersion: () => string | null;
  /** Returns `true` when the latest observed version mismatches `expectedVersion` or drifted mid-session. */
  hasMismatch: () => boolean;
  /** Returns an immutable snapshot of store state. */
  getSnapshot: () => ApiVersionSnapshot;
  /** Subscribes to version updates (compatible with `useSyncExternalStore`). */
  subscribe: (listener: ApiVersionListener) => () => void;
  /** Resets tracked version state back to `initialVersion` (or `null`). */
  reset: () => void;
}

interface VersionStoreState {
  version: string | null;
  previousVersion: string | null;
  observedCount: number;
  drifted: boolean;
}

const DEFAULT_HEADER_NAMES: ReadonlyArray<string> = [
  "X-App-Version",
  "X-API-Version",
];
const DEFAULT_MAX_LENGTH = 128;

function hasAsciiControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function sanitizeVersionHeader(raw: string | null | undefined, maxLength: number): string | null {
  if (typeof raw !== "string" || hasAsciiControlChar(raw)) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) return null;
  return trimmed;
}

function normalizeHeaderNames(names: ReadonlyArray<string> | undefined): ReadonlyArray<string> {
  if (!names || names.length === 0) return DEFAULT_HEADER_NAMES;
  const filtered = names.map((n) => n.trim()).filter(Boolean);
  return filtered.length > 0 ? filtered : DEFAULT_HEADER_NAMES;
}

function notifyAll(
  listeners: ReadonlySet<ApiVersionListener>,
  next: string | null,
  previous: string | null
): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener(next, previous);
    } catch {
      // Isolate subscriber errors so remaining subscribers still receive updates.
    }
  }
}

function callSafely<T extends unknown[]>(
  fn: ((...args: T) => void) | undefined,
  ...args: T
): void {
  if (!fn) return;
  try {
    fn(...args);
  } catch {
    // Isolate observer errors from HTTP response pipelines.
  }
}

function isMismatched(state: VersionStoreState, expectedVersion: string | null): boolean {
  if (state.version === null) return false;
  if (expectedVersion !== null && state.version !== expectedVersion) return true;
  return state.drifted;
}

function recordObservedVersion(
  state: VersionStoreState,
  listeners: ReadonlySet<ApiVersionListener>,
  next: string,
  expectedVersion: string | null,
  options: ApiVersionStoreOptions
): boolean {
  state.observedCount += 1;
  if (next === state.version) return false;

  const prev = state.version;
  state.previousVersion = prev;
  state.version = next;
  const isExpectedMismatch = expectedVersion !== null && next !== expectedVersion;
  const isVersionChanged = prev !== null;
  if (isVersionChanged) {
    state.drifted = true;
  }

  callSafely(options.onChange, next, prev);
  if (isExpectedMismatch || isVersionChanged) {
    callSafely(options.onMismatch, {
      observed: next,
      previous: prev,
      expected: expectedVersion,
      reason: isExpectedMismatch ? "expected_mismatch" : "version_changed",
    });
  }
  notifyAll(listeners, next, prev);
  return true;
}

/**
 * Creates a pure, SSR-safe backend API version store tracking `X-App-Version` /
 * `X-API-Version` response headers and notifying subscribers on version changes
 * or expected-version mismatches.
 */
export function createApiVersionStore(
  options: ApiVersionStoreOptions = {}
): ApiVersionStore {
  const rawMax = options.maxLength;
  const maxLength =
    typeof rawMax === "number" && Number.isFinite(rawMax) && rawMax >= 1
      ? Math.floor(rawMax)
      : DEFAULT_MAX_LENGTH;
  const headerNames = normalizeHeaderNames(options.headerNames);
  const initialVersion = sanitizeVersionHeader(options.initialVersion, maxLength);
  const expectedVersion = sanitizeVersionHeader(options.expectedVersion, maxLength);

  const state: VersionStoreState = {
    version: initialVersion,
    previousVersion: null,
    observedCount: 0,
    drifted: false,
  };
  const listeners = new Set<ApiVersionListener>();

  const observeHeader = (raw: string | null | undefined): boolean => {
    const next = sanitizeVersionHeader(raw, maxLength);
    if (next === null) return false;
    return recordObservedVersion(state, listeners, next, expectedVersion, options);
  };

  return {
    observeHeader,
    observeResponse: (response) => {
      if (!response) return false;
      for (const name of headerNames) {
        try {
          const value = response.headers.get(name);
          if (sanitizeVersionHeader(value, maxLength) !== null) {
            return observeHeader(value);
          }
        } catch {
          return false;
        }
      }
      return false;
    },
    getVersion: () => state.version,
    hasMismatch: () => isMismatched(state, expectedVersion),
    getSnapshot: () => ({
      version: state.version,
      previousVersion: state.previousVersion,
      expectedVersion,
      mismatched: isMismatched(state, expectedVersion),
      observedCount: state.observedCount,
    }),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    reset: () => {
      const prev = state.version;
      state.version = initialVersion;
      state.previousVersion = null;
      state.observedCount = 0;
      state.drifted = false;
      if (prev !== state.version) {
        callSafely(options.onChange, state.version, prev);
        notifyAll(listeners, state.version, prev);
      }
    },
  };
}
