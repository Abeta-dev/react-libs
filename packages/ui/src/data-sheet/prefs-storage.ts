import type { SheetDensity, SheetStorageAdapter } from "./types";

/** Current persisted preference schema version. */
export const SHEET_PREFS_VERSION = 1;

/** Minimum persisted column width in px accepted by DataSheet state sanitizers. */
export const MIN_SHEET_COLUMN_WIDTH = 40;

/** Maximum persisted column width in px accepted by DataSheet state sanitizers. */
export const MAX_SHEET_COLUMN_WIDTH = 2000;

/** Prototype-pollution keys stripped from all persisted preference maps and column IDs. */
export const SHEET_FORBIDDEN_KEYS: ReadonlySet<string> = new Set([
  "__proto__",
  "constructor",
  "prototype",
]);

/** Normalised persisted preferences (override-only). */
export interface SheetPrefs {
  sizing?: Record<string, number> | undefined;
  visibility?: Record<string, boolean> | undefined;
  density?: SheetDensity | undefined;
}

/** Discriminated parse result distinguishing missing, invalid, future, current, and legacy payloads. */
export type ParsedSheetPrefs =
  | { kind: "missing" }
  | { kind: "invalid" }
  | { kind: "future"; version: number }
  | { kind: "current"; version: number; prefs: SheetPrefs }
  | { kind: "unversioned"; prefs: SheetPrefs };

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function resolveSheetStorage(storage?: SheetStorageAdapter): SheetStorageAdapter | null {
  if (storage) return storage;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function sanitizeSheetSizing(raw: unknown): Record<string, number> {
  if (!isPlainRecord(raw)) return {};
  const out = new Map<string, number>();
  for (const [key, value] of Object.entries(raw)) {
    if (
      !SHEET_FORBIDDEN_KEYS.has(key) &&
      typeof value === "number" &&
      Number.isFinite(value) &&
      value >= MIN_SHEET_COLUMN_WIDTH &&
      value <= MAX_SHEET_COLUMN_WIDTH
    ) {
      out.set(key, Math.round(value));
    }
  }
  return Object.fromEntries(out);
}

export function sanitizeSheetVisibility(raw: unknown): Record<string, boolean> {
  if (!isPlainRecord(raw)) return {};
  const out = new Map<string, boolean>();
  for (const [key, value] of Object.entries(raw)) {
    if (!SHEET_FORBIDDEN_KEYS.has(key) && typeof value === "boolean") {
      out.set(key, value);
    }
  }
  return Object.fromEntries(out);
}

export function sanitizeSheetDensity(raw: unknown): SheetDensity | undefined {
  return raw === "compact" || raw === "comfortable" ? raw : undefined;
}

/** Pure: sanitise arbitrary data into {@link SheetPrefs} (drops forbidden keys, invalid types, and out-of-range widths). */
export function normalizeSheetPrefs(raw: unknown): SheetPrefs {
  if (!isPlainRecord(raw)) return {};
  const prefs: SheetPrefs = {};
  const sizing = sanitizeSheetSizing(raw.sizing);
  const visibility = sanitizeSheetVisibility(raw.visibility);
  const density = sanitizeSheetDensity(raw.density);
  if (Object.keys(sizing).length > 0) prefs.sizing = sizing;
  if (Object.keys(visibility).length > 0) prefs.visibility = visibility;
  if (density !== undefined) prefs.density = density;
  return prefs;
}

export function hasAnySheetPrefs(prefs: SheetPrefs): boolean {
  return (
    (prefs.sizing !== undefined && Object.keys(prefs.sizing).length > 0) ||
    (prefs.visibility !== undefined && Object.keys(prefs.visibility).length > 0) ||
    prefs.density !== undefined
  );
}

/** Pure: serialise prefs into the versioned storage envelope. */
export function serializeSheetPrefs(prefs: SheetPrefs): string {
  return JSON.stringify({ v: SHEET_PREFS_VERSION, ...normalizeSheetPrefs(prefs) });
}

/**
 * Pure: parses a stored preference payload into a discriminated result so callers can
 * preserve future schema versions (`v > SHEET_PREFS_VERSION`) and distinguish missing vs corrupted entries.
 */
export function parseSheetPrefsDetailed(raw: string | null): ParsedSheetPrefs {
  if (raw === null) return { kind: "missing" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { kind: "invalid" };
  }
  if (!isPlainRecord(parsed)) return { kind: "invalid" };
  if (Object.prototype.hasOwnProperty.call(parsed, "v") && parsed.v !== undefined) {
    if (typeof parsed.v !== "number" || !Number.isInteger(parsed.v) || parsed.v < 1) {
      return { kind: "invalid" };
    }
    if (parsed.v > SHEET_PREFS_VERSION) {
      return { kind: "future", version: parsed.v };
    }
    return { kind: "current", version: parsed.v, prefs: normalizeSheetPrefs(parsed) };
  }
  return { kind: "unversioned", prefs: normalizeSheetPrefs(parsed) };
}
