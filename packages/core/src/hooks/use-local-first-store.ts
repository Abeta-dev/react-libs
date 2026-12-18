"use client";

import * as React from "react";

export interface LocalFirstStoreOptions<T> {
  key: string;
  initialValue: T;
  version?: number;
  onMigrate?: (oldData: unknown, oldVersion: number) => T;
}

export interface LocalFirstStoreResult<T> {
  data: T;
  setData: (updater: T | ((prev: T) => T)) => void;
  resetData: () => void;
  exportJson: (fileName?: string) => void;
  importJson: (file: File) => Promise<boolean>;
  isHydrated: boolean;
}

const EXPORT_BLOB_REVOKE_DELAY_MS = 1000;

function readInitialLocalFirstValue<T>(
  key: string,
  version: number,
  onMigrate?: (oldData: unknown, oldVersion: number) => T
): { found: true; value: T } | { found: false } {
  const raw = window.localStorage.getItem(key);
  if (!raw) return { found: false };
  const parsed: unknown = JSON.parse(raw);
  if (parsed && typeof parsed === "object" && "_v" in parsed && "_data" in parsed) {
    const record = parsed as { _v: number; _data: unknown };
    if (record._v !== version && onMigrate) {
      const migrated = onMigrate(record._data, record._v);
      window.localStorage.setItem(key, JSON.stringify({ _v: version, _data: migrated }));
      return { found: true, value: migrated };
    }
    return { found: true, value: record._data as T };
  }
  return { found: true, value: parsed as T };
}

function parseStorageEventPayload<T>(raw: string): T {
  const parsed: unknown = JSON.parse(raw);
  if (parsed && typeof parsed === "object" && "_data" in parsed) {
    return (parsed as { _data: T })._data;
  }
  return parsed as T;
}

function persistAndBroadcast<T>(key: string, version: number, eventName: string, next: T): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify({ _v: version, _data: next }));
    window.dispatchEvent(new CustomEvent(eventName, { detail: next }));
  } catch (e) {
    console.error(`[useLocalFirstStore] Failed to persist key "${key}":`, e);
  }
}

function triggerJsonDownload<T>(key: string, version: number, data: T, fileName?: string): void {
  if (typeof window === "undefined") return;
  const safeName = (fileName || `${key}-backup.json`).replace(/[^a-zA-Z0-9._-]/g, "_");
  const json = JSON.stringify({ key, version, exportedAt: new Date().toISOString(), data }, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = safeName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), EXPORT_BLOB_REVOKE_DELAY_MS);
}

function attachLocalFirstListeners<T>(
  key: string,
  eventName: string,
  initialValueRef: { readonly current: T },
  applyExternalValue: (next: T) => void
): () => void {
  const handleStorage = (e: StorageEvent) => {
    if (e.key !== key) return;
    if (!e.newValue) {
      applyExternalValue(initialValueRef.current);
      return;
    }
    try {
      applyExternalValue(parseStorageEventPayload<T>(e.newValue));
    } catch {
      // ignore parsing error
    }
  };

  const handleCustomEvent = (e: Event) => {
    const customEvent = e as CustomEvent<T>;
    if (customEvent.detail !== undefined) {
      applyExternalValue(customEvent.detail);
    }
  };

  window.addEventListener("storage", handleStorage);
  window.addEventListener(eventName, handleCustomEvent);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(eventName, handleCustomEvent);
  };
}

async function parseImportedStoreFile<T>(file: File, key: string): Promise<{ ok: true; value: T } | { ok: false }> {
  try {
    const parsed: unknown = JSON.parse(await file.text());
    if (parsed && typeof parsed === "object") {
      const value = "data" in parsed ? (parsed as { data: T }).data : (parsed as T);
      return { ok: true, value };
    }
    return { ok: false };
  } catch (e) {
    console.error(`[useLocalFirstStore] Import failed for "${key}":`, e);
    return { ok: false };
  }
}

/**
 * useLocalFirstStore
 *
 * Generic, isomorphic, event-driven reactive state hook for local-first
 * and offline-first React applications. Synchronizes instantly across
 * components in the same tab and across browser tabs via storage events.
 */
export function useLocalFirstStore<T>({
  key,
  initialValue,
  version = 1,
  onMigrate,
}: LocalFirstStoreOptions<T>): LocalFirstStoreResult<T> {
  const [data, setDataInternal] = React.useState<T>(initialValue);
  const [isHydrated, setIsHydrated] = React.useState(false);

  const dataRef = React.useRef<T>(data);
  const initialValueRef = React.useRef<T>(initialValue);
  const onMigrateRef = React.useRef(onMigrate);
  const eventName = `local-store-change:${key}`;

  React.useEffect(() => {
    dataRef.current = data;
    initialValueRef.current = initialValue;
    onMigrateRef.current = onMigrate;
  }, [data, initialValue, onMigrate]);

  const applyValue = React.useCallback((next: T) => {
    dataRef.current = next;
    setDataInternal(next);
  }, []);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const result = readInitialLocalFirstValue<T>(key, version, onMigrateRef.current);
      if (result.found) {
        applyValue(result.value);
      } else {
        applyValue(initialValueRef.current);
      }
    } catch (e) {
      console.warn(`[useLocalFirstStore] Failed to read key "${key}":`, e);
      applyValue(initialValueRef.current);
    } finally {
      setIsHydrated(true);
    }
  }, [key, version, applyValue]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    return attachLocalFirstListeners(key, eventName, initialValueRef, applyValue);
  }, [key, eventName, applyValue]);

  const setData = React.useCallback(
    (updater: T | ((prev: T) => T)) => {
      const next =
        typeof updater === "function" ? (updater as (prev: T) => T)(dataRef.current) : updater;
      applyValue(next);
      persistAndBroadcast(key, version, eventName, next);
    },
    [key, version, eventName, applyValue]
  );

  const resetData = React.useCallback(() => setData(initialValueRef.current), [setData]);
  const exportJson = React.useCallback(
    (fileName?: string) => triggerJsonDownload(key, version, dataRef.current, fileName),
    [key, version]
  );
  const importJson = React.useCallback(
    async (file: File): Promise<boolean> => {
      const res = await parseImportedStoreFile<T>(file, key);
      if (!res.ok) return false;
      setData(res.value);
      return true;
    },
    [key, setData]
  );

  return { data, setData, resetData, exportJson, importJson, isHydrated };
}
