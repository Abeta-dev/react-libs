/**
 * @file date-normalizer.ts — Recursive immutable date normalizer with cycle & max-depth protection.
 *
 * Pure RSC/Node-safe module for normalizing decoded JSON/MessagePack/CBOR payloads
 * containing `Date` instances, ISO-8601 date-time strings, or opted-in epoch-ms
 * timestamp keys into consistent canonical ISO-8601 strings (or `Date` instances).
 */

export type NormalizedDateOutput = "iso" | "date";
export type CycleHandlingStrategy = "null" | "omit" | "throw";
export type InvalidDateValue = null | "" | undefined;

export interface NormalizeDecodedDatesOptions {
  /** Output format for normalized dates: `"iso"` (default, JSON/RSC-safe) or `"date"`. */
  output?: NormalizedDateOutput | undefined;
  /** Maximum object/array/Map nesting depth before recursion halts safely (default: `32`, clamped `1..128`). */
  maxDepth?: number | undefined;
  /** Maximum total node visits across the entire traversal to prevent exponential DAG amplification (default: `50_000`, clamped `1..1_000_000`). */
  maxNodes?: number | undefined;
  /** Parse strict ISO-8601 date-time strings (default: `true`). */
  parseIsoStrings?: boolean | undefined;
  /** Optional property keys whose finite numeric epoch-ms values should also be normalized as dates. */
  timestampKeys?: ReadonlyArray<string> | undefined;
  /** Behavior when a circular reference is encountered (default: `"null"`). Ignored when `preserveCycles` is `true`. */
  onCycle?: CycleHandlingStrategy | undefined;
  /**
   * When `true`, circular references in objects, arrays, and `Map` instances retain
   * cloned object identity using a `WeakMap` instead of collapsing via `onCycle`,
   * while leaving the original input untouched (default: `false`).
   */
  preserveCycles?: boolean | undefined;
  /**
   * Value emitted when an invalid `Date` instance (e.g. `new Date("invalid")`) or
   * out-of-range epoch timestamp is encountered. Defaults to `null` when omitted.
   */
  invalidDateValue?: InvalidDateValue;
}

const ISO_DATE_PREFIX_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;
const ISO_FRACTION_RE = /^\.\d{1,9}$/;
const ISO_OFFSET_RE = /^[+-]\d{2}:\d{2}$/;
const MAX_DATE_MS = 8_640_000_000_000_000;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const OMIT_SENTINEL = Symbol("omit");

interface ResolvedNormalizeConfig {
  output: NormalizedDateOutput;
  maxDepth: number;
  maxNodes: number;
  parseIsoStrings: boolean;
  timestampKeySet: ReadonlySet<string>;
  onCycle: CycleHandlingStrategy;
  preserveCycles: boolean;
  invalidDateValue: InvalidDateValue;
}

interface WalkState {
  ancestors: WeakSet<object>;
  inProgress: WeakMap<object, unknown>;
  memo: WeakMap<object, unknown>;
  visited: number;
}

interface WalkOutcome {
  value: unknown;
  pure: boolean;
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

/**
 * Unspoofable cross-realm `Date` detection using ECMAScript's `[[DateValue]]`
 * internal slot check (`Date.prototype.getTime.call`). Returns `null` when
 * `value` is NOT a genuine `Date` (rejecting `{ [Symbol.toStringTag]: "Date" }`),
 * or a `number` (possibly `NaN` for invalid `Date` instances) when it is genuine.
 */
function readGenuineDateMs(value: unknown): number | null {
  if (value === null || typeof value !== "object") {
    return null;
  }
  if (!(value instanceof Date) && Object.prototype.toString.call(value) !== "[object Date]") {
    return null;
  }
  try {
    const ms = Date.prototype.getTime.call(value);
    return typeof ms === "number" ? ms : Number.NaN;
  } catch {
    return null;
  }
}

/**
 * Unspoofable cross-realm `Map` detection using ECMAScript's `[[MapData]]`
 * internal slot check (`Map.prototype.entries.call`). Returns `null` when
 * `value` is NOT a genuine `Map`.
 */
function readGenuineMapEntries(value: object): IterableIterator<[unknown, unknown]> | null {
  if (!(value instanceof Map) && Object.prototype.toString.call(value) !== "[object Map]") {
    return null;
  }
  try {
    return Map.prototype.entries.call(value) as IterableIterator<[unknown, unknown]>;
  } catch {
    return null;
  }
}

function formatDateMs(
  ms: number,
  output: NormalizedDateOutput,
  invalidDateValue: InvalidDateValue
): string | Date | null | undefined {
  if (!Number.isFinite(ms) || Math.abs(ms) > MAX_DATE_MS) {
    return invalidDateValue;
  }
  const canonical = new Date(ms);
  return output === "date" ? canonical : canonical.toISOString();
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
      return formatDateMs(parsedMs, cfg.output, cfg.invalidDateValue);
    }
  }
  if (
    typeof value === "number" &&
    key !== undefined &&
    cfg.timestampKeySet.has(key) &&
    Number.isFinite(value)
  ) {
    return formatDateMs(value, cfg.output, cfg.invalidDateValue);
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
): WalkOutcome {
  const nextArr: unknown[] = [];
  state.ancestors.add(items);
  if (cfg.preserveCycles) {
    state.inProgress.set(items, nextArr);
  }
  let pure = true;
  try {
    for (const item of items) {
      const child = walkNormalize(item, undefined, depth + 1, state, cfg);
      if (!child.pure) pure = false;
      if (child.value !== OMIT_SENTINEL) {
        nextArr.push(child.value);
      }
    }
    if (pure) {
      state.memo.set(items, nextArr);
    }
    return { value: nextArr, pure };
  } finally {
    state.inProgress.delete(items);
    state.ancestors.delete(items);
  }
}

function normalizePlainObject(
  record: object,
  depth: number,
  state: WalkState,
  cfg: ResolvedNormalizeConfig
): WalkOutcome {
  const nextObj: Record<string, unknown> = {};
  state.ancestors.add(record);
  if (cfg.preserveCycles) {
    state.inProgress.set(record, nextObj);
  }
  let pure = true;
  try {
    for (const [entryKey, entryValue] of Object.entries(record)) {
      if (FORBIDDEN_KEYS.has(entryKey)) continue;
      const child = walkNormalize(entryValue, entryKey, depth + 1, state, cfg);
      if (!child.pure) pure = false;
      if (child.value !== OMIT_SENTINEL) {
        Object.defineProperty(nextObj, entryKey, {
          value: child.value,
          writable: true,
          enumerable: true,
          configurable: true,
        });
      }
    }
    if (pure) {
      state.memo.set(record, nextObj);
    }
    return { value: nextObj, pure };
  } finally {
    state.inProgress.delete(record);
    state.ancestors.delete(record);
  }
}

function normalizeMap(
  mapObj: object,
  entries: IterableIterator<[unknown, unknown]>,
  depth: number,
  state: WalkState,
  cfg: ResolvedNormalizeConfig
): WalkOutcome {
  const nextMap = new Map<unknown, unknown>();
  state.ancestors.add(mapObj);
  if (cfg.preserveCycles) {
    state.inProgress.set(mapObj, nextMap);
  }
  let pure = true;
  try {
    for (const [entryKey, entryValue] of entries) {
      const normalizedKey = walkNormalize(entryKey, undefined, depth + 1, state, cfg);
      if (!normalizedKey.pure) pure = false;
      const keyName = typeof entryKey === "string" ? entryKey : undefined;
      const normalizedVal = walkNormalize(entryValue, keyName, depth + 1, state, cfg);
      if (!normalizedVal.pure) pure = false;
      if (normalizedKey.value !== OMIT_SENTINEL && normalizedVal.value !== OMIT_SENTINEL) {
        nextMap.set(normalizedKey.value, normalizedVal.value);
      }
    }
    if (pure) {
      state.memo.set(mapObj, nextMap);
    }
    return { value: nextMap, pure };
  } finally {
    state.inProgress.delete(mapObj);
    state.ancestors.delete(mapObj);
  }
}

function walkNormalize(
  value: unknown,
  key: string | undefined,
  depth: number,
  state: WalkState,
  cfg: ResolvedNormalizeConfig
): WalkOutcome {
  if (value === null || typeof value !== "object") {
    return { value: normalizePrimitive(value, key, cfg), pure: true };
  }

  const genuineDateMs = readGenuineDateMs(value);
  if (genuineDateMs !== null) {
    return { value: formatDateMs(genuineDateMs, cfg.output, cfg.invalidDateValue), pure: true };
  }

  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    return { value, pure: true };
  }

  if (state.ancestors.has(value)) {
    if (cfg.preserveCycles && state.inProgress.has(value)) {
      return { value: state.inProgress.get(value), pure: false };
    }
    return { value: handleCycle(cfg.onCycle), pure: false };
  }

  if (state.memo.has(value)) {
    return { value: state.memo.get(value), pure: true };
  }

  if (state.visited >= cfg.maxNodes || depth >= cfg.maxDepth) {
    // Fail closed: never return live uncloned/potentially cyclic or unstripped object references.
    return { value: null, pure: false };
  }
  state.visited += 1;

  if (Array.isArray(value)) {
    return normalizeArray(value, depth, state, cfg);
  }
  const mapEntries = readGenuineMapEntries(value);
  if (mapEntries !== null) {
    return normalizeMap(value, mapEntries, depth, state, cfg);
  }
  return isPlainObject(value)
    ? normalizePlainObject(value, depth, state, cfg)
    : { value, pure: true };
}

function resolveBoundedInt(raw: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.floor(raw)));
}

function resolveInvalidDateValue(options: NormalizeDecodedDatesOptions | undefined): InvalidDateValue {
  if (!options || !Object.prototype.hasOwnProperty.call(options, "invalidDateValue")) {
    return null;
  }
  const raw = options.invalidDateValue;
  return raw === null || raw === "" || raw === undefined ? raw : null;
}

/**
 * Recursively and immutably normalizes `Date` instances, strict ISO-8601 date-time
 * strings, and optional epoch-ms timestamp keys across nested objects, arrays, and `Map` instances
 * while preserving binary buffers (`ArrayBuffer` / typed arrays) untouched.
 *
 * Immune to prototype pollution, circular references, invalid `Date` values,
 * `Symbol.toStringTag` spoofing, calendar-date rollover, deep-nesting stack-overflow
 * DoS (`maxDepth`), and shared-reference diamond-DAG amplification (`WeakMap` memo + `maxNodes`).
 */
export function normalizeDecodedDates<T = unknown>(
  value: T,
  options?: NormalizeDecodedDatesOptions
): unknown {
  const cfg: ResolvedNormalizeConfig = {
    output: options?.output ?? "iso",
    maxDepth: resolveBoundedInt(options?.maxDepth, 32, 1, 128),
    maxNodes: resolveBoundedInt(options?.maxNodes, 50_000, 1, 1_000_000),
    parseIsoStrings: options?.parseIsoStrings ?? true,
    timestampKeySet: new Set(options?.timestampKeys ?? []),
    onCycle: options?.onCycle ?? "null",
    preserveCycles: options?.preserveCycles === true,
    invalidDateValue: resolveInvalidDateValue(options),
  };

  const state: WalkState = {
    ancestors: new WeakSet<object>(),
    inProgress: new WeakMap<object, unknown>(),
    memo: new WeakMap<object, unknown>(),
    visited: 0,
  };
  const outcome = walkNormalize(value, undefined, 0, state, cfg);
  return outcome.value === OMIT_SENTINEL ? null : outcome.value;
}
