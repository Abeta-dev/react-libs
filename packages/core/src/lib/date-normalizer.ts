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
  parseIsoStrings: boolean;
  timestampKeySet: ReadonlySet<string>;
  onCycle: CycleHandlingStrategy;
}

function isStrictIsoDateTime(value: string): boolean {
  if (value.length < 20 || value.length > 35 || !ISO_DATE_PREFIX_RE.test(value)) {
    return false;
  }
  const rest = value.slice(19);
  if (rest === "Z") return true;
  if (ISO_OFFSET_RE.test(rest)) return true;
  if (!rest.startsWith(".")) return false;

  if (rest.endsWith("Z")) {
    return ISO_FRACTION_RE.test(rest.slice(0, -1));
  }
  if (rest.length > 6 && ISO_OFFSET_RE.test(rest.slice(-6))) {
    return ISO_FRACTION_RE.test(rest.slice(0, -6));
  }
  return false;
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
  ancestors: WeakSet<object>,
  cfg: ResolvedNormalizeConfig
): unknown[] {
  ancestors.add(items);
  try {
    const nextArr: unknown[] = [];
    for (const item of items) {
      const normalized = walkNormalize(item, undefined, depth + 1, ancestors, cfg);
      if (normalized !== OMIT_SENTINEL) {
        nextArr.push(normalized);
      }
    }
    return nextArr;
  } finally {
    ancestors.delete(items);
  }
}

function normalizePlainObject(
  record: object,
  depth: number,
  ancestors: WeakSet<object>,
  cfg: ResolvedNormalizeConfig
): Record<string, unknown> {
  ancestors.add(record);
  try {
    const nextObj: Record<string, unknown> = {};
    for (const [entryKey, entryValue] of Object.entries(record)) {
      if (FORBIDDEN_KEYS.has(entryKey)) continue;
      const normalized = walkNormalize(entryValue, entryKey, depth + 1, ancestors, cfg);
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
    ancestors.delete(record);
  }
}

function walkNormalize(
  value: unknown,
  key: string | undefined,
  depth: number,
  ancestors: WeakSet<object>,
  cfg: ResolvedNormalizeConfig
): unknown {
  if (value instanceof Date) {
    return formatDateValue(value, cfg.output);
  }
  if (value === null || typeof value !== "object") {
    return normalizePrimitive(value, key, cfg);
  }
  if (ancestors.has(value)) {
    return handleCycle(cfg.onCycle);
  }
  if (depth >= cfg.maxDepth) {
    return value;
  }
  if (Array.isArray(value)) {
    return normalizeArray(value, depth, ancestors, cfg);
  }
  return isPlainObject(value) ? normalizePlainObject(value, depth, ancestors, cfg) : value;
}

/**
 * Recursively and immutably normalizes `Date` instances, strict ISO-8601 date-time
 * strings, and optional epoch-ms timestamp keys across nested objects and arrays.
 *
 * Immune to prototype pollution, circular references, invalid `Date` values, and
 * deep-nesting stack-overflow DoS attacks via configurable `maxDepth`.
 */
export function normalizeDecodedDates<T = unknown>(
  value: T,
  options?: NormalizeDecodedDatesOptions
): unknown {
  const rawMaxDepth = options?.maxDepth ?? 32;
  const maxDepth = Math.min(128, Math.max(1, Math.floor(rawMaxDepth)));
  const cfg: ResolvedNormalizeConfig = {
    output: options?.output ?? "iso",
    maxDepth,
    parseIsoStrings: options?.parseIsoStrings ?? true,
    timestampKeySet: new Set(options?.timestampKeys ?? []),
    onCycle: options?.onCycle ?? "null",
  };

  const result = walkNormalize(value, undefined, 0, new WeakSet<object>(), cfg);
  return result === OMIT_SENTINEL ? null : result;
}
