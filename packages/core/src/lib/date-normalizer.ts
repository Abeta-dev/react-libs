/**
 * @file date-normalizer.ts — Recursive immutable date normalizer with cycle & max-depth protection.
 *
 * Pure RSC/Node-safe module for normalizing decoded JSON/MessagePack/CBOR payloads
 * containing `Date` instances, ISO-8601 date-time strings, or opted-in epoch-ms
 * timestamp keys into consistent canonical ISO-8601 strings (or `Date` instances).
 */

export type NormalizedDateOutput = "iso" | "date";
export type CycleHandlingStrategy = "null" | "omit" | "throw";

export interface NormalizeDecodedDatesOptions {
  /** Output format for normalized dates: `"iso"` (default, JSON/RSC-safe) or `"date"`. */
  output?: NormalizedDateOutput | undefined;
  /** Maximum object/array nesting depth before recursion halts safely (default: `32`, clamped `1..128`). */
  maxDepth?: number | undefined;
  /** Maximum total node visits across the entire traversal to prevent exponential DAG amplification (default: `50_000`, clamped `1..1_000_000`). */
  maxNodes?: number | undefined;
  /** Parse strict ISO-8601 date-time strings (default: `true`). */
  parseIsoStrings?: boolean | undefined;
  /** Optional property keys whose finite numeric epoch-ms values should also be normalized as dates. */
  timestampKeys?: ReadonlyArray<string> | undefined;
  /** Behavior when a circular reference is encountered (default: `"null"`). */
  onCycle?: CycleHandlingStrategy | undefined;
}

const ISO_DATE_PREFIX_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;
const ISO_FRACTION_RE = /^\.\d{1,9}$/;
const ISO_OFFSET_RE = /^[+-]\d{2}:\d{2}$/;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const OMIT_SENTINEL = Symbol("omit");

interface ResolvedNormalizeConfig {
  output: NormalizedDateOutput;
  maxDepth: number;
  maxNodes: number;
  parseIsoStrings: boolean;
  timestampKeySet: ReadonlySet<string>;
  onCycle: CycleHandlingStrategy;
}

interface WalkState {
  ancestors: WeakSet<object>;
  visited: number;
}

function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 2: {
      const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
      return isLeap ? 29 : 28;
    }
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

function isValidCalendarDateTime(value: string): boolean {
  const year = Number.parseInt(value.slice(0, 4), 10);
  const month = Number.parseInt(value.slice(5, 7), 10);
  const day = Number.parseInt(value.slice(8, 10), 10);
  const hour = Number.parseInt(value.slice(11, 13), 10);
  const minute = Number.parseInt(value.slice(14, 16), 10);
  const second = Number.parseInt(value.slice(17, 19), 10);
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > daysInMonth(year, month)) return false;
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59 && second >= 0 && second <= 59;
}

function isValidIsoOffset(offset: string): boolean {
  if (!ISO_OFFSET_RE.test(offset)) return false;
  const offHour = Number.parseInt(offset.slice(1, 3), 10);
  const offMin = Number.parseInt(offset.slice(4, 6), 10);
  return offHour >= 0 && offHour <= 23 && offMin >= 0 && offMin <= 59;
}

function isStrictIsoDateTime(value: string): boolean {
  if (value.length < 20 || value.length > 35 || !ISO_DATE_PREFIX_RE.test(value)) {
    return false;
  }
  if (!isValidCalendarDateTime(value)) {
    return false;
  }
  const rest = value.slice(19);
  if (rest === "Z") return true;
  if (isValidIsoOffset(rest)) return true;
  if (!rest.startsWith(".")) return false;

  if (rest.endsWith("Z")) {
    return ISO_FRACTION_RE.test(rest.slice(0, -1));
  }
  if (rest.length > 6 && isValidIsoOffset(rest.slice(-6))) {
    return ISO_FRACTION_RE.test(rest.slice(0, -6));
  }
  return false;
}

function isDateInstance(value: unknown): value is Date {
  if (value instanceof Date) {
    return true;
  }
  return (
    typeof value === "object" &&
    value !== null &&
    Object.prototype.toString.call(value) === "[object Date]" &&
    typeof (value as { getTime?: unknown }).getTime === "function" &&
    typeof (value as { toISOString?: unknown }).toISOString === "function"
  );
}

function formatDateValue(date: Date, output: NormalizedDateOutput): string | Date | null {
  const ms = date.getTime();
  if (!Number.isFinite(ms)) {
    return null;
  }
  return output === "date" ? new Date(ms) : date.toISOString();
}

function isPlainObject(value: object): boolean {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function normalizePrimitive(
  value: unknown,
  key: string | undefined,
  cfg: ResolvedNormalizeConfig
): unknown {
  if (typeof value === "string" && cfg.parseIsoStrings && isStrictIsoDateTime(value)) {
    const parsedMs = Date.parse(value);
    if (Number.isFinite(parsedMs)) {
      return formatDateValue(new Date(parsedMs), cfg.output);
    }
  }
  if (
    typeof value === "number" &&
    key !== undefined &&
    cfg.timestampKeySet.has(key) &&
    Number.isFinite(value)
  ) {
    return formatDateValue(new Date(value), cfg.output);
  }
  return value;
}

function handleCycle(strategy: CycleHandlingStrategy): unknown {
  if (strategy === "throw") {
    throw new TypeError("Circular reference detected in normalizeDecodedDates");
  }
  return strategy === "omit" ? OMIT_SENTINEL : null;
}

function normalizeArray(
  items: unknown[],
  depth: number,
  state: WalkState,
  cfg: ResolvedNormalizeConfig
): unknown[] {
  state.ancestors.add(items);
  try {
    const nextArr: unknown[] = [];
    for (const item of items) {
      const normalized = walkNormalize(item, undefined, depth + 1, state, cfg);
      if (normalized !== OMIT_SENTINEL) {
        nextArr.push(normalized);
      }
    }
    return nextArr;
  } finally {
    state.ancestors.delete(items);
  }
}

function normalizePlainObject(
  record: object,
  depth: number,
  state: WalkState,
  cfg: ResolvedNormalizeConfig
): Record<string, unknown> {
  state.ancestors.add(record);
  try {
    const nextObj: Record<string, unknown> = {};
    for (const [entryKey, entryValue] of Object.entries(record)) {
      if (FORBIDDEN_KEYS.has(entryKey)) continue;
      const normalized = walkNormalize(entryValue, entryKey, depth + 1, state, cfg);
      if (normalized !== OMIT_SENTINEL) {
        Object.defineProperty(nextObj, entryKey, {
          value: normalized,
          writable: true,
          enumerable: true,
          configurable: true,
        });
      }
    }
    return nextObj;
  } finally {
    state.ancestors.delete(record);
  }
}

function walkNormalize(
  value: unknown,
  key: string | undefined,
  depth: number,
  state: WalkState,
  cfg: ResolvedNormalizeConfig
): unknown {
  if (state.visited >= cfg.maxNodes) {
    return value;
  }
  state.visited += 1;

  if (isDateInstance(value)) {
    return formatDateValue(value, cfg.output);
  }
  if (value === null || typeof value !== "object") {
    return normalizePrimitive(value, key, cfg);
  }
  if (state.ancestors.has(value)) {
    return handleCycle(cfg.onCycle);
  }
  if (depth >= cfg.maxDepth) {
    return value;
  }
  if (Array.isArray(value)) {
    return normalizeArray(value, depth, state, cfg);
  }
  return isPlainObject(value) ? normalizePlainObject(value, depth, state, cfg) : value;
}

/**
 * Recursively and immutably normalizes `Date` instances, strict ISO-8601 date-time
 * strings, and optional epoch-ms timestamp keys across nested objects and arrays.
 *
 * Immune to prototype pollution, circular references, invalid `Date` values,
 * calendar-date rollover, deep-nesting stack-overflow DoS (`maxDepth`), and
 * shared-reference diamond-DAG amplification (`maxNodes`).
 */
export function normalizeDecodedDates<T = unknown>(
  value: T,
  options?: NormalizeDecodedDatesOptions
): unknown {
  const rawMaxDepth = options?.maxDepth ?? 32;
  const maxDepth = Math.min(128, Math.max(1, Math.floor(rawMaxDepth)));
  const rawMaxNodes = options?.maxNodes ?? 50_000;
  const maxNodes = Math.min(1_000_000, Math.max(1, Math.floor(rawMaxNodes)));
  const cfg: ResolvedNormalizeConfig = {
    output: options?.output ?? "iso",
    maxDepth,
    maxNodes,
    parseIsoStrings: options?.parseIsoStrings ?? true,
    timestampKeySet: new Set(options?.timestampKeys ?? []),
    onCycle: options?.onCycle ?? "null",
  };

  const state: WalkState = { ancestors: new WeakSet<object>(), visited: 0 };
  const result = walkNormalize(value, undefined, 0, state, cfg);
  return result === OMIT_SENTINEL ? null : result;
}
