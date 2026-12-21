import {
  hasAnySheetPrefs,
  isPlainRecord,
  normalizeSheetPrefs,
  parseSheetPrefsDetailed,
  resolveSheetStorage,
  sanitizeSheetDensity,
  sanitizeSheetSizing,
  sanitizeSheetVisibility,
  serializeSheetPrefs,
  SHEET_PREFS_VERSION,
  type ParsedSheetPrefs,
  type SheetPrefs,
} from "./prefs-storage";
import type { SheetStorageAdapter } from "./types";

export {
  normalizeSheetPrefs,
  parseSheetPrefsDetailed,
  serializeSheetPrefs,
  SHEET_PREFS_VERSION,
  type ParsedSheetPrefs,
  type SheetPrefs,
};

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
  | "future"
  | "upgraded"
  | "migrated"
  | "none"
  | "invalid";

export interface MigrateLegacyPrefsResult {
  status: MigrateLegacyPrefsStatus;
  prefs: SheetPrefs | null;
}

const NATIVE_PREF_KEYS: ReadonlySet<string> = new Set(["sizing", "visibility", "density"]);

/**
 * Pure: reads a stored payload. Returns `null` for missing/unparsable data or a payload
 * written by a newer schema (`v` greater than {@link SHEET_PREFS_VERSION}).
 */
export function parseSheetPrefs(
  raw: string | null
): { prefs: SheetPrefs; versioned: boolean } | null {
  const detailed = parseSheetPrefsDetailed(raw);
  if (detailed.kind === "current") return { prefs: detailed.prefs, versioned: true };
  if (detailed.kind === "unversioned") return { prefs: detailed.prefs, versioned: false };
  return null;
}

function tryParseJson(raw: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
}

function isValidNativePrefField(key: string, value: unknown): boolean {
  if (key === "sizing") return isPlainRecord(value) && Object.keys(sanitizeSheetSizing(value)).length > 0;
  if (key === "visibility") {
    return isPlainRecord(value) && Object.keys(sanitizeSheetVisibility(value)).length > 0;
  }
  return key === "density" && sanitizeSheetDensity(value) !== undefined;
}

function isGenuineNativeUnversioned(raw: unknown): boolean {
  if (!isPlainRecord(raw)) return false;
  if (Object.prototype.hasOwnProperty.call(raw, "v")) return false;
  const entries = Object.entries(raw);
  if (entries.length === 0) return false;
  return entries.every(([key, value]) => NATIVE_PREF_KEYS.has(key) && isValidNativePrefField(key, value));
}

function writeSafely(storage: SheetStorageAdapter, key: string, prefs: SheetPrefs): boolean {
  try {
    storage.setItem(key, serializeSheetPrefs(prefs));
    return true;
  } catch {
    return false;
  }
}

function removeLegacyBestEffort(storage: SheetStorageAdapter, legacyKey: string): void {
  try {
    storage.removeItem?.(legacyKey);
  } catch {
    // Best-effort cleanup after destination key has already committed.
  }
}

function applyLegacyMigration(
  store: SheetStorageAdapter,
  key: string,
  legacyKey: string,
  sameKey: boolean,
  legacyRaw: unknown,
  adapter: LegacyPrefsAdapter
): MigrateLegacyPrefsResult {
  const converted = adapter.parse(legacyRaw);
  if (converted !== null) {
    const prefs = normalizeSheetPrefs(converted);
    if (!hasAnySheetPrefs(prefs)) return { status: "invalid", prefs: null };
    if (!writeSafely(store, key, prefs)) return { status: "invalid", prefs: null };
    if (!sameKey && adapter.removeLegacy !== false) removeLegacyBestEffort(store, legacyKey);
    return { status: "migrated", prefs };
  }

  if (sameKey && isGenuineNativeUnversioned(legacyRaw)) {
    const prefs = normalizeSheetPrefs(legacyRaw);
    if (!hasAnySheetPrefs(prefs)) return { status: "invalid", prefs: null };
    return writeSafely(store, key, prefs)
      ? { status: "upgraded", prefs }
      : { status: "invalid", prefs: null };
  }

  return { status: "invalid", prefs: null };
}

/**
 * One-time, idempotent migration of a consumer's legacy persisted preferences into the
 * versioned DataSheet storage format. Call before mounting `<DataSheet storageKey={key}>`.
 * SSR-safe: returns `unavailable` without touching `window` when no storage exists.
 *
 * - `current`  – already at the current schema version; nothing changed.
 * - `future`   – stored under a newer schema (`v > SHEET_PREFS_VERSION`); left untouched.
 * - `upgraded` – native unversioned payload re-stamped with a version.
 * - `migrated` – legacy payload converted through `adapter.parse`.
 * - `none`     – nothing stored; `invalid` – corrupted or unrecognised payload (left untouched).
 */
export function migrateLegacyPrefs(
  key: string,
  adapter: LegacyPrefsAdapter,
  storage?: SheetStorageAdapter
): MigrateLegacyPrefsResult {
  const store = resolveSheetStorage(storage);
  if (!store) return { status: "unavailable", prefs: null };
  try {
    const currentRaw = store.getItem(key);
    const current = parseSheetPrefsDetailed(currentRaw);
    if (current.kind === "future") return { status: "future", prefs: null };
    if (current.kind === "current") return { status: "current", prefs: current.prefs };

    const legacyKey = adapter.legacyKey ?? key;
    const sameKey = legacyKey === key;
    const legacyStr = sameKey ? currentRaw : store.getItem(legacyKey);
    if (legacyStr === null) return { status: "none", prefs: null };

    const parsed = tryParseJson(legacyStr);
    if (!parsed.ok) return { status: "invalid", prefs: null };

    return applyLegacyMigration(store, key, legacyKey, sameKey, parsed.value, adapter);
  } catch {
    return { status: "invalid", prefs: null };
  }
}
