import type { SheetDensity, SheetStorageAdapter } from "./types";

/** Current persisted preference schema version. */
export const SHEET_PREFS_VERSION = 1;

/** Normalised persisted preferences (override-only). */
export interface SheetPrefs {
  sizing?: Record<string, number> | undefined;
  visibility?: Record<string, boolean> | undefined;
  density?: SheetDensity | undefined;
}

/**
 * Strategy describing how to read a consumer's legacy preference shape.
 */
export interface LegacyPrefsAdapter {
  /** Storage key holding the legacy payload (default: the same key as the new payload). */
  legacyKey?: string | undefined;
  /** Convert the parsed legacy JSON to normalised prefs, or `null` if the shape is unrecognised. */
  parse: (raw: unknown) => SheetPrefs | null;
  /** Remove the legacy entry after a successful migration when it lives under another key (default: `true`). */
  removeLegacy?: boolean | undefined;
}

export type MigrateLegacyPrefsStatus =
  | "unavailable"
  | "current"
  | "upgraded"
  | "migrated"
  | "none"
  | "invalid";

export interface MigrateLegacyPrefsResult {
  status: MigrateLegacyPrefsStatus;
  prefs: SheetPrefs | null;
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function pickNumbers(raw: unknown): Record<string, number> | undefined {
  if (!isRecord(raw)) return undefined;
  const out = new Map<string, number>();
  for (const [k, v] of Object.entries(raw)) {
    if (!FORBIDDEN_KEYS.has(k) && typeof v === "number" && Number.isFinite(v)) out.set(k, v);
  }
  return out.size > 0 ? Object.fromEntries(out) : undefined;
}

function pickBooleans(raw: unknown): Record<string, boolean> | undefined {
  if (!isRecord(raw)) return undefined;
  const out = new Map<string, boolean>();
  for (const [k, v] of Object.entries(raw)) {
    if (!FORBIDDEN_KEYS.has(k) && typeof v === "boolean") out.set(k, v);
  }
  return out.size > 0 ? Object.fromEntries(out) : undefined;
}

/** Pure: sanitise arbitrary data into {@link SheetPrefs} (drops forbidden keys / wrong types). */
export function normalizeSheetPrefs(raw: unknown): SheetPrefs {
  if (!isRecord(raw)) return {};
  const prefs: SheetPrefs = {};
  const sizing = pickNumbers(raw.sizing);
  const visibility = pickBooleans(raw.visibility);
  if (sizing) prefs.sizing = sizing;
  if (visibility) prefs.visibility = visibility;
  if (raw.density === "compact" || raw.density === "comfortable") prefs.density = raw.density;
  return prefs;
}

/** Pure: serialise prefs into the versioned storage envelope. */
export function serializeSheetPrefs(prefs: SheetPrefs): string {
  return JSON.stringify({ v: SHEET_PREFS_VERSION, ...normalizeSheetPrefs(prefs) });
}

/**
 * Pure: reads a stored payload. Returns `null` for unparsable data or a payload written by a
 * newer schema (`v` greater than {@link SHEET_PREFS_VERSION}).
 */
export function parseSheetPrefs(
  raw: string | null
): { prefs: SheetPrefs; versioned: boolean } | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  if (parsed.v !== undefined) {
    if (typeof parsed.v !== "number" || parsed.v > SHEET_PREFS_VERSION || parsed.v < 1) return null;
    return { prefs: normalizeSheetPrefs(parsed), versioned: true };
  }
  return { prefs: normalizeSheetPrefs(parsed), versioned: false };
}

function hasNativeOverrideKeys(raw: unknown): boolean {
  return isRecord(raw) && ("sizing" in raw || "visibility" in raw);
}

function resolveStorage(storage?: SheetStorageAdapter): SheetStorageAdapter | null {
  if (storage) return storage;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function safeParse(raw: string | null): unknown {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function writeSafely(storage: SheetStorageAdapter, key: string, prefs: SheetPrefs): boolean {
  try {
    storage.setItem(key, serializeSheetPrefs(prefs));
    return true;
  } catch {
    return false;
  }
}

/**
 * One-time, idempotent migration of a consumer's legacy persisted preferences into the
 * versioned DataSheet storage format. Call before mounting `<DataSheet storageKey={key}>`.
 * SSR-safe: returns `unavailable` without touching `window` when no storage exists.
 *
 * - `current`  – already versioned; nothing changed.
 * - `upgraded` – native unversioned payload re-stamped with a version.
 * - `migrated` – legacy payload converted through `adapter.parse`.
 * - `none`     – nothing stored; `invalid` – unrecognised legacy shape (left untouched).
 */
export function migrateLegacyPrefs(
  key: string,
  adapter: LegacyPrefsAdapter,
  storage?: SheetStorageAdapter
): MigrateLegacyPrefsResult {
  const store = resolveStorage(storage);
  if (!store) return { status: "unavailable", prefs: null };
  try {
    const current = parseSheetPrefs(store.getItem(key));
    if (current?.versioned) return { status: "current", prefs: current.prefs };

    const legacyKey = adapter.legacyKey ?? key;
    const legacyRaw = safeParse(store.getItem(legacyKey));
    if (legacyRaw === undefined) return { status: "none", prefs: null };

    const upgradeNative = (): MigrateLegacyPrefsResult => {
      const prefs = normalizeSheetPrefs(legacyRaw);
      return writeSafely(store, key, prefs) ? { status: "upgraded", prefs } : { status: "invalid", prefs: null };
    };
    const sameKey = legacyKey === key;
    if (sameKey && hasNativeOverrideKeys(legacyRaw)) return upgradeNative();

    const converted = adapter.parse(legacyRaw);
    if (!converted) {
      const densityOnly = sameKey && isRecord(legacyRaw) && "density" in legacyRaw;
      return densityOnly ? upgradeNative() : { status: "invalid", prefs: null };
    }
    const prefs = normalizeSheetPrefs(converted);
    if (!writeSafely(store, key, prefs)) return { status: "invalid", prefs: null };
    if (legacyKey !== key && adapter.removeLegacy !== false) store.removeItem?.(legacyKey);
    return { status: "migrated", prefs };
  } catch {
    return { status: "invalid", prefs: null };
  }
}
