"use client";

import { useState, useCallback, useEffect, useRef } from "react";

type ReadStoredResult<T> = { found: true; value: T } | { found: false };

function readFromStorage<T>(key: string): ReadStoredResult<T> {
  if (typeof window === "undefined") return { found: false };
  try {
    const item = window.localStorage.getItem(key);
    if (item === null) return { found: false };
    return { found: true, value: JSON.parse(item) as T };
  } catch {
    return { found: false };
  }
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
  useEffect(() => {
    initialValueRef.current = initialValue;
  }, [initialValue]);

  const readValue = useCallback((): T => {
    const result = readFromStorage<T>(key);
    return result.found ? result.value : initialValueRef.current;
  }, [key]);

  // Deterministic initial state: identical on SSR and initial client hydration pass.
  const [storedValue, setStoredValue] = useState<T>(initialValue);
  const storedValueRef = useRef<T>(storedValue);

  useEffect(() => {
    storedValueRef.current = storedValue;
  }, [storedValue]);

  const setValue = useCallback(
    (value: T | ((prev: T) => T)) => {
      try {
        const current = typeof window === "undefined" ? storedValueRef.current : readValue();
        const newValue =
          typeof value === "function" ? (value as (prev: T) => T)(current) : value;

        setStoredValue(newValue);
        storedValueRef.current = newValue;

        if (typeof window !== "undefined") {
          try {
            window.localStorage.setItem(key, JSON.stringify(newValue));
            window.dispatchEvent(new Event("local-storage"));
          } catch (err) {
            console.warn(`useLocalStorage: could not persist "${key}"`, err);
          }
        }
      } catch (err) {
        console.warn(`useLocalStorage: could not set "${key}"`, err);
      }
    },
    [key, readValue]
  );

  // Hydrate persisted value post-mount and sync across tabs & within-window events.
  useEffect(() => {
    if (typeof window === "undefined") return;

    const initialResult = readFromStorage<T>(key);
    if (initialResult.found) {
      setStoredValue(initialResult.value);
      storedValueRef.current = initialResult.value;
    } else if (!Object.is(storedValueRef.current, initialValueRef.current)) {
      setStoredValue(initialValueRef.current);
      storedValueRef.current = initialValueRef.current;
    }

    const handleStorage = (e: StorageEvent) => {
      if (e.key === key || e.key === null) {
        const next = readValue();
        setStoredValue(next);
        storedValueRef.current = next;
      }
    };
    const handleLocalStorage = () => {
      const next = readValue();
      setStoredValue(next);
      storedValueRef.current = next;
    };

    window.addEventListener("storage", handleStorage);
    window.addEventListener("local-storage", handleLocalStorage);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("local-storage", handleLocalStorage);
    };
  }, [key, readValue]);

  return [storedValue, setValue] as const;
}
