"use client";

import * as React from "react";
import type {
  ColumnSizingState,
  Updater,
  VisibilityState,
} from "@tanstack/react-table";
import { parseSheetPrefs, SHEET_PREFS_VERSION } from "./prefs-migration";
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
    const parsed = parseSheetPrefs(storage.getItem(key));
    return parsed ? parsed.prefs : null;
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
  const payload: StoredSheetOverrides & { v?: number } = { v: SHEET_PREFS_VERSION };
  if (Object.keys(columnSizing).length > 0) payload.sizing = columnSizing;
  if (Object.keys(visOverrides).length > 0) payload.visibility = visOverrides;
  if (density !== defaultDensity) payload.density = density;

  try {
    if (Object.keys(payload).length === 1) {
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

interface SheetPersistenceArgs {
  storageKey: string | undefined;
  storageAdapter: SheetStorageAdapter | undefined;
  defaultDensity: SheetDensity;
  defaultVisibility: VisibilityState;
  columnSizing: ColumnSizingState;
  columnVisibility: VisibilityState;
  density: SheetDensity;
  setColumnSizingState: React.Dispatch<React.SetStateAction<ColumnSizingState>>;
  setColumnVisibilityState: React.Dispatch<React.SetStateAction<VisibilityState>>;
  setDensityState: React.Dispatch<React.SetStateAction<SheetDensity>>;
  hasUserMutatedRef: React.MutableRefObject<boolean>;
}

function useSheetStatePersistence({
  storageKey,
  storageAdapter,
  defaultDensity,
  defaultVisibility,
  columnSizing,
  columnVisibility,
  density,
  setColumnSizingState,
  setColumnVisibilityState,
  setDensityState,
  hasUserMutatedRef,
}: SheetPersistenceArgs): () => void {
  const storageAdapterRef = React.useRef<SheetStorageAdapter | undefined>(storageAdapter);
  const defaultDensityRef = React.useRef<SheetDensity>(defaultDensity);
  const defaultVisibilityRef = React.useRef<VisibilityState>(defaultVisibility);
  const hydratedKeyRef = React.useRef<string | undefined>(undefined);

  React.useEffect(() => {
    storageAdapterRef.current = storageAdapter;
    defaultDensityRef.current = defaultDensity;
    defaultVisibilityRef.current = defaultVisibility;
  }, [storageAdapter, defaultDensity, defaultVisibility]);

  React.useEffect(() => {
    if (!storageKey) {
      hydratedKeyRef.current = undefined;
      hasUserMutatedRef.current = false;
      return;
    }
    const stored = readStoredOverrides(resolveStorage(storageAdapterRef.current), storageKey);
    const next = resolveHydratedState(stored, defaultVisibilityRef.current, defaultDensityRef.current);
    hasUserMutatedRef.current = false;
    hydratedKeyRef.current = storageKey;
    setColumnSizingState(next.sizing);
    setColumnVisibilityState(next.visibility);
    setDensityState(next.density);
  }, [storageKey, hasUserMutatedRef, setColumnSizingState, setColumnVisibilityState, setDensityState]);

  React.useEffect(() => {
    if (!storageKey || hydratedKeyRef.current !== storageKey || !hasUserMutatedRef.current) {
      return;
    }
    writeStoredOverrides(
      resolveStorage(storageAdapterRef.current),
      storageKey,
      columnSizing,
      columnVisibility,
      defaultVisibility,
      density,
      defaultDensity
    );
  }, [columnSizing, columnVisibility, density, defaultDensity, defaultVisibility, hasUserMutatedRef, storageKey]);

  return React.useCallback(() => {
    try {
      if (storageKey) resolveStorage(storageAdapterRef.current)?.removeItem?.(storageKey);
    } catch {
      // Ignore storage errors
    }
  }, [storageKey]);
}

/**
 * Manages override-only column sizing, column visibility, and row density state
 * with SSR-hydration-safe persistence via an injectable `storageAdapter`.
 */
export function useSheetState(options?: UseSheetStateOptions): UseSheetStateResult {
  const storageKey = options?.storageKey;
  const defaultDensity = options?.defaultDensity ?? "comfortable";
  const defaultVisKey = serializeVisibility(options?.defaultVisibility);
  const defaultVisibility = React.useMemo<VisibilityState>(
    () => sanitizeVisibilityMap(options?.defaultVisibility),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stabilized via canonical defaultVisKey
    [defaultVisKey]
  );

  const [columnSizing, setColumnSizingState] = React.useState<ColumnSizingState>({});
  const [columnVisibility, setColumnVisibilityState] = React.useState<VisibilityState>(defaultVisibility);
  const [density, setDensityState] = React.useState<SheetDensity>(defaultDensity);
  const hasUserMutatedRef = React.useRef(false);

  const clearPersisted = useSheetStatePersistence({
    storageKey,
    storageAdapter: options?.storageAdapter,
    defaultDensity,
    defaultVisibility,
    columnSizing,
    columnVisibility,
    density,
    setColumnSizingState,
    setColumnVisibilityState,
    setDensityState,
    hasUserMutatedRef,
  });

  const setColumnSizing = React.useCallback<React.Dispatch<React.SetStateAction<ColumnSizingState>>>((u) => {
    hasUserMutatedRef.current = true;
    setColumnSizingState(u);
  }, []);
  const setColumnVisibility = React.useCallback<React.Dispatch<React.SetStateAction<VisibilityState>>>((u) => {
    hasUserMutatedRef.current = true;
    setColumnVisibilityState(u);
  }, []);
  const setDensity = React.useCallback((nextDensity: SheetDensity) => {
    hasUserMutatedRef.current = true;
    setDensityState(nextDensity);
  }, []);

  const onColumnSizingChange = React.useCallback(
    (updater: Updater<ColumnSizingState>) => setColumnSizing((p) => (typeof updater === "function" ? updater(p) : updater)),
    [setColumnSizing]
  );
  const onColumnVisibilityChange = React.useCallback(
    (updater: Updater<VisibilityState>) => setColumnVisibility((p) => (typeof updater === "function" ? updater(p) : updater)),
    [setColumnVisibility]
  );

  const resetLayout = React.useCallback(() => {
    hasUserMutatedRef.current = false;
    setColumnSizingState({});
    setColumnVisibilityState(defaultVisibility);
    setDensityState(defaultDensity);
    clearPersisted();
  }, [clearPersisted, defaultDensity, defaultVisibility]);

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
    setDensity,
    resetLayout,
    hasOverrides,
  };
}
