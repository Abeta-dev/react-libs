"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  createDebouncedCallback,
  type DebouncedCallback,
  type DebouncerOptions,
} from "../lib/debounce";

export type UseDebounceOptions = DebouncerOptions;

/**
 * Delays updating a value until after a specified delay (default: 400ms).
 * Pass `{ immediateEmpty: true }` to reset immediately without waiting when `value === ""`.
 */
export function useDebounce<T>(
  value: T,
  delay = 400,
  options?: UseDebounceOptions
): T {
  const immediateEmpty = Boolean(options?.immediateEmpty);
  const safeDelay = Number.isFinite(delay) && delay > 0 ? delay : 0;
  const [debouncedValue, setDebouncedValue] = useState<T>(value);

  useEffect(() => {
    if ((immediateEmpty && value === "") || safeDelay === 0) {
      setDebouncedValue(value);
      return;
    }
    const timer = setTimeout(() => setDebouncedValue(value), safeDelay);
    return () => clearTimeout(timer);
  }, [value, safeDelay, immediateEmpty]);

  if (immediateEmpty && value === "") {
    return value;
  }

  return debouncedValue;
}

/**
 * Returns a stable debounced callback wrapper that always invokes the latest
 * `callback` closure, cancels pending timers on unmount, and exposes `.cancel()`,
 * `.flush()`, and `.isPending()`.
 */
export function useDebouncedCallback<TArgs extends readonly unknown[]>(
  callback: (...args: TArgs) => void,
  delay = 400
): DebouncedCallback<TArgs> {
  const callbackRef = useRef(callback);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  const debounced = useMemo(
    () =>
      createDebouncedCallback<TArgs>((...args) => {
        callbackRef.current(...args);
      }, delay),
    [delay]
  );

  useEffect(() => {
    return () => {
      debounced.cancel();
    };
  }, [debounced]);

  return debounced;
}
