/**
 * @file clock-skew.ts — HTTP `Date` response header server-vs-client clock skew tracker.
 *
 * Pure RSC/Node-safe module using exponential moving average (EMA) smoothing,
 * strict RFC 9110 / ISO-8601 date validation, and outlier clamping to maintain
 * an accurate estimate of `serverTimeMs - localTimeMs`.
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
  /**
   * Optional jitter deadband in milliseconds (default: `0`).
   * When positive, smoothed offsets with `Math.abs(offset) <= deadbandMs` are reported as `0`
   * so routine network latency/jitter does not trigger spurious clock adjustments.
   */
  deadbandMs?: number | undefined;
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
  /** Parses an HTTP `Date` header (RFC 9110 IMF-fixdate / RFC 850 / asctime / ISO-8601) and updates the smoothed clock offset. */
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

const SHORT_DAYS = new Set(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
const LONG_DAYS = new Set([
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
]);

const MONTH_INDEX: Record<string, number> = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
};

function parseExactDigits(raw: string, length: number): number | null {
  if (raw.length !== length) return null;
  for (let i = 0; i < length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code < 48 || code > 57) return null;
  }
  return Number.parseInt(raw, 10);
}

function parseMonthIndex(raw: string): number | null {
  const desc = Object.getOwnPropertyDescriptor(MONTH_INDEX, raw);
  return typeof desc?.value === "number" ? desc.value : null;
}

function parseHms(raw: string): readonly [number, number, number] | null {
  if (raw.length !== 8 || raw[2] !== ":" || raw[5] !== ":") return null;
  const hour = parseExactDigits(raw.slice(0, 2), 2);
  const minute = parseExactDigits(raw.slice(3, 5), 2);
  const second = parseExactDigits(raw.slice(6, 8), 2);
  if (hour === null || minute === null || second === null) return null;
  return [hour, minute, second];
}

function buildValidUtcMs(
  year: number,
  monthZeroBased: number,
  day: number,
  hms: readonly [number, number, number]
): number | null {
  const [hour, minute, second] = hms;
  if (hour > 23 || minute > 59 || second > 59 || day < 1 || day > 31) return null;
  const ms = Date.UTC(year, monthZeroBased, day, hour, minute, second);
  const check = new Date(ms);
  const validCalendar =
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === monthZeroBased &&
    check.getUTCDate() === day;
  return validCalendar ? ms : null;
}

function parseImfFixdate(trimmed: string): number | null {
  if (trimmed.length !== 29 || !trimmed.endsWith(" GMT") || trimmed.slice(3, 5) !== ", ") return null;
  if (!SHORT_DAYS.has(trimmed.slice(0, 3))) return null;
  const parts = trimmed.split(" ");
  if (parts.length !== 6) return null;
  const day = parseExactDigits(parts[1] ?? "", 2);
  const month = parseMonthIndex(parts[2] ?? "");
  const year = parseExactDigits(parts[3] ?? "", 4);
  const hms = parseHms(parts[4] ?? "");
  if (day === null || month === null || year === null || !hms) return null;
  return buildValidUtcMs(year, month, day, hms);
}

function parseRfc850Date(trimmed: string): number | null {
  if (!trimmed.endsWith(" GMT")) return null;
  const parts = trimmed.split(" ");
  if (parts.length !== 4) return null;
  const dayToken = parts[0] ?? "";
  if (!dayToken.endsWith(",") || !LONG_DAYS.has(dayToken.slice(0, -1))) return null;
  const dmy = (parts[1] ?? "").split("-");
  if (dmy.length !== 3) return null;
  const day = parseExactDigits(dmy[0] ?? "", 2);
  const month = parseMonthIndex(dmy[1] ?? "");
  const yy = parseExactDigits(dmy[2] ?? "", 2);
  const hms = parseHms(parts[2] ?? "");
  if (day === null || month === null || yy === null || !hms) return null;
  const year = yy >= 70 ? 1900 + yy : 2000 + yy;
  return buildValidUtcMs(year, month, day, hms);
}

function parseAsctimeDate(trimmed: string): number | null {
  if (trimmed.length !== 24 || !SHORT_DAYS.has(trimmed.slice(0, 3))) return null;
  if (trimmed[3] !== " " || trimmed[7] !== " " || trimmed[10] !== " " || trimmed[19] !== " ") return null;
  const month = parseMonthIndex(trimmed.slice(4, 7));
  const daySlice = trimmed.slice(8, 10);
  const day = daySlice[0] === " " ? parseExactDigits(daySlice.slice(1), 1) : parseExactDigits(daySlice, 2);
  const hms = parseHms(trimmed.slice(11, 19));
  const year = parseExactDigits(trimmed.slice(20, 24), 4);
  if (month === null || day === null || !hms || year === null) return null;
  return buildValidUtcMs(year, month, day, hms);
}

function parseIsoTimezoneSuffix(tail: string): boolean {
  let idx = 0;
  if (tail[0] === ".") {
    idx = 1;
    let fracDigits = 0;
    while (idx < tail.length) {
      const code = tail.charCodeAt(idx);
      if (code < 48 || code > 57) break;
      fracDigits += 1;
      idx += 1;
    }
    if (fracDigits < 1 || fracDigits > 9) return false;
  }
  const tz = tail.slice(idx);
  if (tz === "Z") return true;
  if (tz.length !== 6 || (tz[0] !== "+" && tz[0] !== "-") || tz[3] !== ":") return false;
  const offH = parseExactDigits(tz.slice(1, 3), 2);
  const offM = parseExactDigits(tz.slice(4, 6), 2);
  return offH !== null && offM !== null && offH <= 23 && offM <= 59;
}

function parseStrictIsoDate(trimmed: string): number | null {
  if (trimmed[4] !== "-" || trimmed[7] !== "-" || trimmed[10] !== "T") return null;
  const year = parseExactDigits(trimmed.slice(0, 4), 4);
  const monthOne = parseExactDigits(trimmed.slice(5, 7), 2);
  const day = parseExactDigits(trimmed.slice(8, 10), 2);
  const hms = parseHms(trimmed.slice(11, 19));
  if (year === null || monthOne === null || monthOne < 1 || monthOne > 12 || day === null || !hms) {
    return null;
  }
  if (!parseIsoTimezoneSuffix(trimmed.slice(19))) return null;
  if (buildValidUtcMs(year, monthOne - 1, day, hms) === null) return null;
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/** @internal Strict RFC 9110 / RFC 850 / asctime / ISO-8601 HTTP date parser shared across core modules. */
export function parseStrictHttpDate(trimmed: string): number | null {
  if (trimmed.length < 20 || trimmed.length > 40) return null;
  return (
    parseImfFixdate(trimmed) ??
    parseRfc850Date(trimmed) ??
    parseAsctimeDate(trimmed) ??
    parseStrictIsoDate(trimmed)
  );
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

interface ResolvedClockTrackerConfig {
  alpha: number;
  maxAbsOffsetMs: number;
  maxStepDeltaMs: number | null;
  deadbandMs: number;
  now: () => number;
}

function resolveClockTrackerConfig(
  options: ServerClockOffsetOptions | undefined
): ResolvedClockTrackerConfig {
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
  const deadbandMs =
    typeof options?.deadbandMs === "number" && Number.isFinite(options.deadbandMs)
      ? Math.max(0, options.deadbandMs)
      : 0;
  return {
    alpha,
    maxAbsOffsetMs,
    maxStepDeltaMs,
    deadbandMs,
    now: options?.now ?? Date.now,
  };
}

/**
 * Creates a server-vs-client clock offset tracker fed by HTTP `Date` response headers
 * with strict RFC 9110 / ISO-8601 parsing, EMA smoothing, and outlier clamping.
 */
export function createServerClockOffsetTracker(
  options?: ServerClockOffsetOptions
): ServerClockOffsetTracker {
  const { alpha, maxAbsOffsetMs, maxStepDeltaMs, deadbandMs, now } =
    resolveClockTrackerConfig(options);

  let smoothedOffsetMs = 0;
  let sampleCount = 0;
  let lastUpdatedAtMs: number | null = null;
  let lastServerDateMs: number | null = null;

  const getEffectiveOffsetMs = (): number => {
    if (smoothedOffsetMs === 0) return 0;
    if (deadbandMs > 0 && Math.abs(smoothedOffsetMs) <= deadbandMs) return 0;
    return smoothedOffsetMs;
  };

  const updateFromServerTimestamp = (serverMs: number, localNowMs?: number): number | null => {
    const localMs =
      typeof localNowMs === "number" && Number.isFinite(localNowMs) ? localNowMs : now();
    if (!Number.isFinite(serverMs) || !Number.isFinite(localMs)) {
      return null;
    }
    const rawOffset = serverMs - localMs;
    if (!Number.isFinite(rawOffset)) {
      return null;
    }
    smoothedOffsetMs = computeSmoothedOffset(
      smoothedOffsetMs,
      sampleCount,
      rawOffset,
      alpha,
      maxAbsOffsetMs,
      maxStepDeltaMs
    );
    sampleCount += 1;
    lastUpdatedAtMs = localMs;
    lastServerDateMs = serverMs;
    return getEffectiveOffsetMs();
  };

  const updateFromHttpDate = (
    dateHeader: string | null | undefined,
    localNowMs?: number
  ): number | null => {
    const trimmed = typeof dateHeader === "string" ? dateHeader.trim() : "";
    if (!trimmed) return null;
    const parsedMs = parseStrictHttpDate(trimmed);
    return parsedMs !== null ? updateFromServerTimestamp(parsedMs, localNowMs) : null;
  };

  return {
    updateFromHttpDate,
    updateFromServerTimestamp,
    getOffsetMs: getEffectiveOffsetMs,
    serverNowMs: (localNowMs?: number) =>
      (typeof localNowMs === "number" && Number.isFinite(localNowMs) ? localNowMs : now()) +
      getEffectiveOffsetMs(),
    getSnapshot: () => ({
      offsetMs: getEffectiveOffsetMs(),
      sampleCount,
      lastUpdatedAtMs,
      lastServerDateMs,
    }),
    reset: () => {
      smoothedOffsetMs = 0;
      sampleCount = 0;
      lastUpdatedAtMs = null;
      lastServerDateMs = null;
    },
  };
}
