"use client";

import { useState, useCallback, useEffect, useRef } from "react";

type ReadStoredResult<T> =
  | { found: true; raw: string; value: T }
  | { found: false; raw: null };

function readFromStorage<T>(key: string): ReadStoredResult<T> {
  if (typeof window === "undefined") return { found: false, raw: null };
  try {
    const item = window.localStorage.getItem(key);
    if (item === null) return { found: false, raw: null };
    return { found: true, raw: item, value: JSON.parse(item) as T };
  } catch {
    return { found: false, raw: null };
  }
}

function resolveCurrentStoredValue<T>(key: string, storedFallback: T, initialFallback: T): T {
  if (typeof window === "undefined") return storedFallback;
  const result = readFromStorage<T>(key);
  return result.found ? result.value : initialFallback;
}

function isMatchingLocalStorageEvent(e: Event, key: string): boolean {
  if (e instanceof CustomEvent && e.detail && typeof e.detail === "object") {
    const eventKey = (e.detail as { key?: unknown }).key;
    if (typeof eventKey === "string") {
      return eventKey === key;
    }
  }
  return true;
}

/**
 * useLocalStorage — SSR-hydration-safe typed localStorage state that syncs across tabs.
 *
 * Always renders `initialValue` during SSR and the first client hydration pass so
 * React 18/19 `hydrateRoot` produces zero hydration mismatches, then syncs the persisted
 * `localStorage` entry in `useEffect` and stays subscribed to cross-tab `storage` events.
 *
 * @param key - localStorage key
 * @param initialValue - default value used during SSR and when key is absent
 *
 * @example
 * const [theme, setTheme] = useLocalStorage("theme", "light")
 */
export function useLocalStorage<T>(key: string, initialValue: T) {
  const initialValueRef = useRef<T>(initialValue);
  const [storedValue, setStoredValue] = useState<T>(initialValue);
  const storedValueRef = useRef<T>(storedValue);
  const lastRawRef = useRef<string | null>(null);

  useEffect(() => {
    initialValueRef.current = initialValue;
    storedValueRef.current = storedValue;
  }, [initialValue, storedValue]);

  const setValue = useCallback(
    (value: T | ((prev: T) => T)) => {
      try {
        const current = resolveCurrentStoredValue(key, storedValueRef.current, initialValueRef.current);
        const newValue =
          typeof value === "function" ? (value as (prev: T) => T)(current) : value;
        const serialized = JSON.stringify(newValue);

        storedValueRef.current = newValue;
        lastRawRef.current = serialized;
        setStoredValue(newValue);

        if (typeof window !== "undefined") {
          try {
            window.localStorage.setItem(key, serialized);
            window.dispatchEvent(new CustomEvent("local-storage", { detail: { key } }));
          } catch (err) {
            console.warn(`useLocalStorage: could not persist "${key}"`, err);
          }
        }
      } catch (err) {
        console.warn(`useLocalStorage: could not set "${key}"`, err);
      }
    },
    [key]
  );

  // Hydrate persisted value post-mount and sync across tabs & within-window events.
  useEffect(() => {
    if (typeof window === "undefined") return;

    const applyRead = (result: ReadStoredResult<T>) => {
      lastRawRef.current = result.raw;
      const next = result.found ? result.value : initialValueRef.current;
      storedValueRef.current = next;
      setStoredValue(next);
    };

    const initialResult = readFromStorage<T>(key);
    lastRawRef.current = initialResult.raw;
    if (initialResult.found || !Object.is(storedValueRef.current, initialValueRef.current)) {
      applyRead(initialResult);
    }

    const syncIfChanged = () => {
      const result = readFromStorage<T>(key);
      if (result.raw !== lastRawRef.current) applyRead(result);
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === key || e.key === null) syncIfChanged();
    };
    const handleLocalStorage = (e: Event) => {
      if (isMatchingLocalStorageEvent(e, key)) syncIfChanged();
    };

    window.addEventListener("storage", handleStorage);
    window.addEventListener("local-storage", handleLocalStorage);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("local-storage", handleLocalStorage);
    };
  }, [key]);

  return [storedValue, setValue] as const;
}
