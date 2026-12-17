/**
 * @file clock-skew.ts — HTTP `Date` response header server-vs-client clock skew tracker.
 *
 * Pure RSC/Node-safe module using exponential moving average (EMA) smoothing and
 * outlier clamping to maintain an accurate estimate of `serverTimeMs - localTimeMs`.
 */

export interface ServerClockOffsetOptions {
  /**
   * Exponential moving average smoothing factor in `(0, 1]` applied after the first sample.
   * Lower values smooth jitter more aggressively; `1` uses each latest sample directly.
   * Default: `0.3`.
   */
  smoothingFactor?: number | undefined;
  /**
   * Maximum absolute server-vs-client offset accepted in milliseconds (outlier clamp).
   * Default: `86_400_000` (24 hours).
   */
  maxAbsOffsetMs?: number | undefined;
  /**
   * Optional maximum per-update delta in milliseconds allowed relative to the current
   * tracked offset once initialized (protects against single stale cached responses).
   */
  maxStepDeltaMs?: number | undefined;
  /** Injectable local clock in epoch milliseconds (default: `Date.now`). */
  now?: (() => number) | undefined;
}

export interface ServerClockOffsetSnapshot {
  /** Estimated `serverTimeMs - localTimeMs` in integer milliseconds. */
  offsetMs: number;
  /** Total valid server time samples incorporated since creation or last `reset()`. */
  sampleCount: number;
  /** Local timestamp (epoch ms) of the last accepted sample, or `null` before first sample. */
  lastUpdatedAtMs: number | null;
  /** Parsed server timestamp (epoch ms) of the last accepted sample, or `null`. */
  lastServerDateMs: number | null;
}

export interface ServerClockOffsetTracker {
  /** Parses an HTTP `Date` header (RFC 7231 / RFC 9110) and updates the smoothed clock offset. */
  updateFromHttpDate: (dateHeader: string | null | undefined, localNowMs?: number) => number | null;
  /** Updates the smoothed clock offset directly from a server epoch-ms timestamp. */
  updateFromServerTimestamp: (serverMs: number, localNowMs?: number) => number | null;
  /** Returns the current estimated `serverTimeMs - localTimeMs` offset in ms (`0` before first sample). */
  getOffsetMs: () => number;
  /** Returns the estimated current server time in epoch milliseconds. */
  serverNowMs: (localNowMs?: number) => number;
  /** Returns an immutable snapshot of tracker state. */
  getSnapshot: () => ServerClockOffsetSnapshot;
  /** Resets tracked offset and sample history. */
  reset: () => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function computeSmoothedOffset(
  currentOffsetMs: number,
  sampleCount: number,
  rawOffset: number,
  alpha: number,
  maxAbsOffsetMs: number,
  maxStepDeltaMs: number | null
): number {
  const clamped = clamp(rawOffset, -maxAbsOffsetMs, maxAbsOffsetMs);
  if (sampleCount === 0) {
    return Math.round(clamped);
  }
  const boundedSample =
    maxStepDeltaMs !== null
      ? clamp(clamped, currentOffsetMs - maxStepDeltaMs, currentOffsetMs + maxStepDeltaMs)
      : clamped;
  const smoothed = currentOffsetMs + alpha * (boundedSample - currentOffsetMs);
  return Math.round(clamp(smoothed, -maxAbsOffsetMs, maxAbsOffsetMs));
}

/**
 * Creates a server-vs-client clock offset tracker fed by HTTP `Date` response headers
 * with EMA smoothing and outlier clamping.
 */
export function createServerClockOffsetTracker(
  options?: ServerClockOffsetOptions
): ServerClockOffsetTracker {
  const rawAlpha = options?.smoothingFactor ?? 0.3;
  const alpha = Number.isFinite(rawAlpha) ? clamp(rawAlpha, 0.01, 1) : 0.3;
  const maxAbsOffsetMs = Math.max(
    0,
    Number.isFinite(options?.maxAbsOffsetMs) ? (options?.maxAbsOffsetMs as number) : 86_400_000
  );
  const maxStepDeltaMs =
    typeof options?.maxStepDeltaMs === "number" && Number.isFinite(options.maxStepDeltaMs)
      ? Math.max(0, options.maxStepDeltaMs)
      : null;
  const now = options?.now ?? Date.now;

  let offsetMs = 0;
  let sampleCount = 0;
  let lastUpdatedAtMs: number | null = null;
  let lastServerDateMs: number | null = null;

  const updateFromServerTimestamp = (serverMs: number, localNowMs?: number): number | null => {
    const localMs =
      typeof localNowMs === "number" && Number.isFinite(localNowMs) ? localNowMs : now();
    if (!Number.isFinite(serverMs) || !Number.isFinite(localMs)) {
      return null;
    }
    offsetMs = computeSmoothedOffset(
      offsetMs,
      sampleCount,
      serverMs - localMs,
      alpha,
      maxAbsOffsetMs,
      maxStepDeltaMs
    );
    sampleCount += 1;
    lastUpdatedAtMs = localMs;
    lastServerDateMs = serverMs;
    return offsetMs;
  };

  const updateFromHttpDate = (
    dateHeader: string | null | undefined,
    localNowMs?: number
  ): number | null => {
    const trimmed = typeof dateHeader === "string" ? dateHeader.trim() : "";
    if (!trimmed) return null;
    const parsedMs = Date.parse(trimmed);
    return Number.isFinite(parsedMs) ? updateFromServerTimestamp(parsedMs, localNowMs) : null;
  };

  return {
    updateFromHttpDate,
    updateFromServerTimestamp,
    getOffsetMs: () => offsetMs,
    serverNowMs: (localNowMs?: number) =>
      (typeof localNowMs === "number" && Number.isFinite(localNowMs) ? localNowMs : now()) + offsetMs,
    getSnapshot: () => ({ offsetMs, sampleCount, lastUpdatedAtMs, lastServerDateMs }),
    reset: () => {
      offsetMs = 0;
      sampleCount = 0;
      lastUpdatedAtMs = null;
      lastServerDateMs = null;
    },
  };
}
