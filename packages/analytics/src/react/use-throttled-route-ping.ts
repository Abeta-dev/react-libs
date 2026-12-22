'use client';

import * as React from "react";

export type RoutePingThrottleScope = "global" | "per-route";

export interface UseThrottledRoutePingOptions {
  /** Current route pathname (e.g. from a router's `pathname`). Query strings & hash fragments are stripped before pinging. */
  pathname: string;
  /** Sync or async callback invoked with the sanitized active pathname when a ping fires. */
  onPing: (pathname: string) => void | Promise<void>;
  /** Enables or disables route pinging and browser listeners (default: `true`). */
  enabled?: boolean | undefined;
  /** Minimum interval in milliseconds between pings (default: `60_000`, 60 seconds). */
  throttleMs?: number | undefined;
  /**
   * Optional debounce delay in milliseconds before firing a route-change ping so rapid
   * intermediate navigations settle first (default: `0`, fires on effect commit).
   */
  debounceMs?: number | undefined;
  /**
   * Whether throttling is tracked `"global"` across all routes or `"per-route"` independently
   * for each distinct pathname (default: `"global"`).
   */
  throttleScope?: RoutePingThrottleScope | undefined;
  /** Fire a throttled ping when the tab transitions to visible via `visibilitychange` (default: `false`). */
  pingOnVisible?: boolean | undefined;
  /** Fire a throttled ping when `window` receives `focus` while visible (default: `false`). */
  pingOnFocus?: boolean | undefined;
  /** Optional error callback invoked if `onPing` throws synchronously or rejects asynchronously. */
  onError?: ((error: unknown) => void) | undefined;
  /** Injectable clock returning epoch milliseconds (default: `Date.now`). */
  now?: (() => number) | undefined;
}

interface ThrottleState {
  lastGlobalAt: number | null;
  perRouteAt: Map<string, number>;
}

const DEFAULT_THROTTLE_MS = 60_000;
const MAX_TIMER_DELAY_MS = 2_147_483_647;
const MAX_TRACKED_ROUTES = 200;

function resolveThrottleMs(throttleMs: number | undefined): number {
  if (throttleMs !== undefined && Number.isFinite(throttleMs) && throttleMs >= 0) {
    return throttleMs;
  }
  return DEFAULT_THROTTLE_MS;
}

function resolveDebounceMs(debounceMs: number | undefined): number {
  if (debounceMs !== undefined && Number.isFinite(debounceMs) && debounceMs > 0) {
    return Math.min(debounceMs, MAX_TIMER_DELAY_MS);
  }
  return 0;
}

function stripAsciiControls(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += value.charAt(i);
    }
  }
  return out;
}

/**
 * Strips query parameters (`?...`), URL hash fragments (`#...`), absolute origins/credentials,
 * and ASCII control characters so tokens or PII in URLs never leak into route pings.
 */
function sanitizeRoutePathname(raw: string): string {
  if (typeof raw !== "string") {
    return "";
  }
  const cleaned = stripAsciiControls(raw).trim();
  if (cleaned.length === 0) {
    return "";
  }
  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(cleaned)) {
    try {
      return new URL(cleaned).pathname;
    } catch {
      return "";
    }
  }
  const queryIdx = cleaned.indexOf("?");
  const hashIdx = cleaned.indexOf("#");
  let cutIdx = cleaned.length;
  if (queryIdx !== -1 && queryIdx < cutIdx) cutIdx = queryIdx;
  if (hashIdx !== -1 && hashIdx < cutIdx) cutIdx = hashIdx;
  return cleaned.slice(0, cutIdx).trim();
}

function isDocumentHidden(): boolean {
  try {
    if (typeof document === "undefined") {
      return false;
    }
    return document.visibilityState === "hidden" || document.hidden === true;
  } catch {
    return false;
  }
}

function readSafeNow(clock: (() => number) | undefined): number {
  if (!clock) {
    return Date.now();
  }
  try {
    const value = clock();
    return Number.isFinite(value) ? value : Date.now();
  } catch {
    return Date.now();
  }
}

function pruneRouteTimestamps(
  map: Map<string, number>,
  throttleMs: number,
  currentNow: number
): void {
  if (map.size <= MAX_TRACKED_ROUTES) {
    return;
  }
  for (const [route, ts] of map.entries()) {
    if (currentNow - ts >= throttleMs) {
      map.delete(route);
    }
  }
  while (map.size > MAX_TRACKED_ROUTES) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    map.delete(oldest);
  }
}

function reportPingError(onError: ((error: unknown) => void) | undefined, error: unknown): void {
  if (!onError) {
    return;
  }
  try {
    onError(error);
  } catch {
    // Isolate error-reporter failures so telemetry never disrupts UI rendering.
  }
}

function invokePingSafely(
  onPing: (pathname: string) => void | Promise<void>,
  onError: ((error: unknown) => void) | undefined,
  pathname: string
): void {
  try {
    const result = onPing(pathname);
    if (result && typeof (result as PromiseLike<void>).then === "function") {
      (result as PromiseLike<void>).then(undefined, (err: unknown) => {
        reportPingError(onError, err);
      });
    }
  } catch (err) {
    reportPingError(onError, err);
  }
}

function shouldThrottleAndRecord(
  state: ThrottleState,
  pathname: string,
  throttleMs: number,
  scope: RoutePingThrottleScope,
  currentNow: number
): boolean {
  const lastAt = scope === "per-route" ? (state.perRouteAt.get(pathname) ?? null) : state.lastGlobalAt;
  if (lastAt !== null) {
    const elapsed = currentNow - lastAt;
    if (elapsed >= 0 && elapsed < throttleMs) {
      return true;
    }
  }
  state.lastGlobalAt = currentNow;
  if (scope === "per-route") {
    // Delete before re-inserting so Map iteration order reflects true LRU recency.
    state.perRouteAt.delete(pathname);
    state.perRouteAt.set(pathname, currentNow);
    pruneRouteTimestamps(state.perRouteAt, throttleMs, currentNow);
  }
  return false;
}

function attachResumeListeners(
  pingOnVisible: boolean,
  pingOnFocus: boolean,
  onResume: () => void
): (() => void) | undefined {
  let visibilityAttached = false;
  let focusAttached = false;

  if (pingOnVisible && typeof document !== "undefined" && typeof document.addEventListener === "function") {
    try {
      document.addEventListener("visibilitychange", onResume);
      visibilityAttached = true;
    } catch {
      // Ignore restricted host listener failures.
    }
  }
  if (pingOnFocus && typeof window !== "undefined" && typeof window.addEventListener === "function") {
    try {
      window.addEventListener("focus", onResume);
      focusAttached = true;
    } catch {
      // Ignore restricted host listener failures.
    }
  }

  if (!visibilityAttached && !focusAttached) {
    return undefined;
  }
  return () => {
    if (visibilityAttached) {
      try {
        document.removeEventListener("visibilitychange", onResume);
      } catch {
        // Ignore teardown failures.
      }
    }
    if (focusAttached) {
      try {
        window.removeEventListener("focus", onResume);
      } catch {
        // Ignore teardown failures.
      }
    }
  };
}

interface LatestPingConfig {
  onPing: (pathname: string) => void | Promise<void>;
  onError: ((error: unknown) => void) | undefined;
  now: (() => number) | undefined;
  pathname: string;
  throttleMs: number;
  throttleScope: RoutePingThrottleScope;
}

function executePingIfEligible(
  config: LatestPingConfig,
  throttleState: ThrottleState,
  targetPath: string
): void {
  const sanitizedPath = sanitizeRoutePathname(targetPath);
  if (sanitizedPath.length === 0 || isDocumentHidden()) {
    return;
  }
  const currentNow = readSafeNow(config.now);
  if (
    shouldThrottleAndRecord(
      throttleState,
      sanitizedPath,
      config.throttleMs,
      config.throttleScope,
      currentNow
    )
  ) {
    return;
  }
  invokePingSafely(config.onPing, config.onError, sanitizedPath);
}

/**
 * Fires a throttled route activity callback (`onPing(pathname)`) at most once per
 * `throttleMs` (default 60s) when `enabled` is true, on `pathname` changes and optionally
 * on `visibilitychange` (`visible`) or `focus` events, stripping query/hash segments to
 * prevent PII/token leakage, ignoring hidden tabs, and cleaning up all timers and listeners on unmount.
 */
export function useThrottledRoutePing(options: UseThrottledRoutePingOptions): void {
  const {
    pathname,
    onPing,
    enabled = true,
    throttleMs,
    debounceMs,
    throttleScope = "global",
    pingOnVisible = false,
    pingOnFocus = false,
    onError,
    now,
  } = options;

  const resolvedThrottleMs = resolveThrottleMs(throttleMs);
  const resolvedDebounceMs = resolveDebounceMs(debounceMs);
  const latestRef = React.useRef<LatestPingConfig>({
    onPing,
    onError,
    now,
    pathname,
    throttleMs: resolvedThrottleMs,
    throttleScope,
  });
  const throttleStateRef = React.useRef<ThrottleState>({
    lastGlobalAt: null,
    perRouteAt: new Map<string, number>(),
  });

  // Synchronize latest callbacks/config inside useEffect (React 19 concurrent render safe).
  React.useEffect(() => {
    latestRef.current = {
      onPing,
      onError,
      now,
      pathname,
      throttleMs: resolvedThrottleMs,
      throttleScope,
    };
  }, [onPing, onError, now, pathname, resolvedThrottleMs, throttleScope]);

  React.useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    if (resolvedDebounceMs === 0) {
      executePingIfEligible(latestRef.current, throttleStateRef.current, pathname);
      return undefined;
    }
    const timerId = setTimeout(() => {
      executePingIfEligible(latestRef.current, throttleStateRef.current, pathname);
    }, resolvedDebounceMs);
    return () => clearTimeout(timerId);
  }, [enabled, pathname, resolvedDebounceMs]);

  React.useEffect(() => {
    if (!enabled || (!pingOnVisible && !pingOnFocus)) {
      return undefined;
    }
    return attachResumeListeners(pingOnVisible, pingOnFocus, () => {
      executePingIfEligible(latestRef.current, throttleStateRef.current, latestRef.current.pathname);
    });
  }, [enabled, pingOnVisible, pingOnFocus]);
}
