"use client";

import * as React from "react";
import type {
  ColumnSizingState,
  Updater,
  VisibilityState,
} from "@tanstack/react-table";
import type { SheetDensity, SheetStorageAdapter } from "./types";

export interface UseSheetStateOptions {
  /** Optional persistence key (when omitted, state stays in memory only). */
  storageKey?: string | undefined;
  /** Injectable storage adapter (defaults to SSR-safe `window.localStorage`). */
  storageAdapter?: SheetStorageAdapter | undefined;
  /** Initial row density when nothing is persisted (default: `"comfortable"`). */
  defaultDensity?: SheetDensity | undefined;
  /** Optional default column visibility map used to prune default entries when persisting overrides. */
  defaultVisibility?: VisibilityState | undefined;
}

export interface UseSheetStateResult {
  columnSizing: ColumnSizingState;
  setColumnSizing: React.Dispatch<React.SetStateAction<ColumnSizingState>>;
  onColumnSizingChange: (updater: Updater<ColumnSizingState>) => void;
  columnVisibility: VisibilityState;
  setColumnVisibility: React.Dispatch<React.SetStateAction<VisibilityState>>;
  onColumnVisibilityChange: (updater: Updater<VisibilityState>) => void;
  density: SheetDensity;
  setDensity: (density: SheetDensity) => void;
  resetLayout: () => void;
  hasOverrides: boolean;
}

interface StoredSheetOverrides {
  sizing?: Record<string, number> | undefined;
  visibility?: Record<string, boolean> | undefined;
  density?: SheetDensity | undefined;
}

interface HydratedToken {
  key: string | undefined;
  adapter: SheetStorageAdapter | undefined;
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function resolveStorage(adapter?: SheetStorageAdapter): SheetStorageAdapter | null {
  if (adapter) return adapter;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function sanitizeSizingMap(raw: unknown): ColumnSizingState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result = new Map<string, number>();
  for (const [k, v] of Object.entries(raw)) {
    if (!FORBIDDEN_KEYS.has(k) && typeof v === "number" && Number.isFinite(v) && v >= 40 && v <= 2000) {
      result.set(k, Math.round(v));
    }
  }
  return Object.fromEntries(result);
}

function sanitizeVisibilityMap(raw: unknown): VisibilityState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result = new Map<string, boolean>();
  for (const [k, v] of Object.entries(raw)) {
    if (!FORBIDDEN_KEYS.has(k) && typeof v === "boolean") {
      result.set(k, v);
    }
  }
  return Object.fromEntries(result);
}

function serializeVisibility(vis: VisibilityState | undefined): string {
  if (!vis) return "";
  return Object.entries(vis)
    .filter(([k]) => !FORBIDDEN_KEYS.has(k))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}:${v ? "1" : "0"}`)
    .join("|");
}

function buildVisibilityOverrides(
  current: VisibilityState,
  defaults: VisibilityState
): VisibilityState {
  const defaultMap = new Map<string, boolean>(Object.entries(defaults));
  const diff = new Map<string, boolean>();
  for (const [k, v] of Object.entries(current)) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    const base = defaultMap.get(k) ?? true;
    if (v !== base) {
      diff.set(k, v);
    }
  }
  return Object.fromEntries(diff);
}

function readStoredOverrides(
  storage: SheetStorageAdapter | null,
  key: string | undefined
): StoredSheetOverrides | null {
  if (!storage || !key) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSheetOverrides;
    if (!parsed || typeof parsed !== "object") return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeStoredOverrides(
  storage: SheetStorageAdapter | null,
  storageKey: string | undefined,
  columnSizing: ColumnSizingState,
  columnVisibility: VisibilityState,
  defaultVisibility: VisibilityState,
  density: SheetDensity,
  defaultDensity: SheetDensity
): void {
  if (!storage || !storageKey) return;
  const visOverrides = buildVisibilityOverrides(columnVisibility, defaultVisibility);
  const payload: StoredSheetOverrides = {};
  if (Object.keys(columnSizing).length > 0) payload.sizing = columnSizing;
  if (Object.keys(visOverrides).length > 0) payload.visibility = visOverrides;
  if (density !== defaultDensity) payload.density = density;

  try {
    if (Object.keys(payload).length === 0) {
      storage.removeItem?.(storageKey);
    } else {
      storage.setItem(storageKey, JSON.stringify(payload));
    }
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function resolveHydratedState(
  stored: StoredSheetOverrides | null,
  defaultVisibility: VisibilityState,
  defaultDensity: SheetDensity
): { sizing: ColumnSizingState; visibility: VisibilityState; density: SheetDensity } {
  if (!stored) {
    return { sizing: {}, visibility: defaultVisibility, density: defaultDensity };
  }
  const density =
    stored.density === "compact" || stored.density === "comfortable"
      ? stored.density
      : defaultDensity;
  return {
    sizing: sanitizeSizingMap(stored.sizing),
    visibility: { ...defaultVisibility, ...sanitizeVisibilityMap(stored.visibility) },
    density,
  };
}

/**
 * Manages override-only column sizing, column visibility, and row density state
 * with SSR-hydration-safe persistence via an injectable `storageAdapter`.
 */
export function useSheetState(options?: UseSheetStateOptions): UseSheetStateResult {
  const storageKey = options?.storageKey;
  const storageAdapter = options?.storageAdapter;
  const defaultDensity = options?.defaultDensity ?? "comfortable";
  const defaultVisKey = serializeVisibility(options?.defaultVisibility);
  const defaultVisibility = React.useMemo<VisibilityState>(
    () => sanitizeVisibilityMap(options?.defaultVisibility),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stabilized via canonical defaultVisKey
    [defaultVisKey]
  );

  const [columnSizing, setColumnSizing] = React.useState<ColumnSizingState>({});
  const [columnVisibility, setColumnVisibility] = React.useState<VisibilityState>(defaultVisibility);
  const [density, setDensityState] = React.useState<SheetDensity>(defaultDensity);
  const [hydratedToken, setHydratedToken] = React.useState<HydratedToken | null>(null);

  React.useEffect(() => {
    const stored = readStoredOverrides(resolveStorage(storageAdapter), storageKey);
    const next = resolveHydratedState(stored, defaultVisibility, defaultDensity);
    setColumnSizing(next.sizing);
    setColumnVisibility(next.visibility);
    setDensityState(next.density);
    setHydratedToken({ key: storageKey, adapter: storageAdapter });
  }, [storageAdapter, storageKey, defaultDensity, defaultVisibility]);

  React.useEffect(() => {
    const isHydrated =
      Boolean(storageKey) &&
      hydratedToken?.key === storageKey &&
      hydratedToken?.adapter === storageAdapter;
    if (!isHydrated) return;
    writeStoredOverrides(
      resolveStorage(storageAdapter),
      storageKey,
      columnSizing,
      columnVisibility,
      defaultVisibility,
      density,
      defaultDensity
    );
  }, [hydratedToken, columnSizing, columnVisibility, density, defaultDensity, defaultVisibility, storageAdapter, storageKey]);

  const onColumnSizingChange = React.useCallback((updater: Updater<ColumnSizingState>) => {
    setColumnSizing((prev) => (typeof updater === "function" ? updater(prev) : updater));
  }, []);
  const onColumnVisibilityChange = React.useCallback((updater: Updater<VisibilityState>) => {
    setColumnVisibility((prev) => (typeof updater === "function" ? updater(prev) : updater));
  }, []);

  const resetLayout = React.useCallback(() => {
    setColumnSizing({});
    setColumnVisibility(defaultVisibility);
    setDensityState(defaultDensity);
    try {
      if (storageKey) resolveStorage(storageAdapter)?.removeItem?.(storageKey);
    } catch {
      // Ignore storage errors
    }
  }, [defaultDensity, defaultVisibility, storageAdapter, storageKey]);

  const visDiffCount = Object.keys(buildVisibilityOverrides(columnVisibility, defaultVisibility)).length;
  const hasOverrides = Object.keys(columnSizing).length > 0 || visDiffCount > 0 || density !== defaultDensity;

  return {
    columnSizing,
    setColumnSizing,
    onColumnSizingChange,
    columnVisibility,
    setColumnVisibility,
    onColumnVisibilityChange,
    density,
    setDensity: setDensityState,
    resetLayout,
    hasOverrides,
  };
}
