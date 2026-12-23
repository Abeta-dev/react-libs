"use client";

import * as React from "react";

/**
 * SSR-safe `useLayoutEffect` that falls back to `useEffect` in non-DOM
 * environments to avoid React SSR warnings.
 */
export const useIsoLayoutEffect: typeof React.useEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export interface UseControllableStateParams<T> {
  prop?: T | undefined;
  defaultProp: T;
  onChange?: ((state: T) => void) | undefined;
}

/**
 * Controlled / uncontrolled state helper matching Radix `useControllableState`.
 */
export function useControllableState<T>({
  prop,
  defaultProp,
  onChange,
}: UseControllableStateParams<T>): [T, (next: T | ((prev: T) => T)) => void] {
  const [uncontrolledProp, setUncontrolledProp] = React.useState<T>(defaultProp);
  const isControlled = prop !== undefined;
  const value = isControlled ? prop : uncontrolledProp;

  const onChangeRef = React.useRef(onChange);
  useIsoLayoutEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const valueRef = React.useRef(value);
  useIsoLayoutEffect(() => {
    valueRef.current = value;
  }, [value]);

  const setValue = React.useCallback(
    (nextValueOrUpdater: T | ((prev: T) => T)) => {
      const current = valueRef.current;
      const nextValue =
        typeof nextValueOrUpdater === "function"
          ? (nextValueOrUpdater as (prev: T) => T)(current)
          : nextValueOrUpdater;

      if (!Object.is(nextValue, current)) {
        if (!isControlled) {
          setUncontrolledProp(nextValue);
        }
        valueRef.current = nextValue;
        onChangeRef.current?.(nextValue);
      }
    },
    [isControlled]
  );

  return [value, setValue];
}

export interface RovingFocusOptions {
  selector: string;
  orientation?: "horizontal" | "vertical" | undefined;
  dir?: "ltr" | "rtl" | undefined;
  loop?: boolean | undefined;
}

function resolveDelta(
  key: string,
  orientation: "horizontal" | "vertical" | undefined,
  dir: "ltr" | "rtl" | undefined
): "first" | "last" | "prev" | "next" | null {
  if (key === "Home") return "first";
  if (key === "End") return "last";

  const isRtl = dir === "rtl";
  const allowHorizontal = orientation === undefined || orientation === "horizontal";
  const allowVertical = orientation === undefined || orientation === "vertical";

  if (allowHorizontal && key === "ArrowRight") return isRtl ? "prev" : "next";
  if (allowHorizontal && key === "ArrowLeft") return isRtl ? "next" : "prev";
  if (allowVertical && key === "ArrowDown") return "next";
  if (allowVertical && key === "ArrowUp") return "prev";
  return null;
}

function computeNextRovingIndex(
  direction: "first" | "last" | "prev" | "next",
  currentIndex: number,
  length: number,
  loop: boolean
): number {
  if (direction === "first") return 0;
  if (direction === "last") return length - 1;
  if (direction === "next") {
    if (currentIndex < 0) return 0;
    if (currentIndex + 1 < length) return currentIndex + 1;
    return loop ? 0 : currentIndex;
  }
  if (currentIndex <= 0) {
    return loop ? length - 1 : 0;
  }
  return currentIndex - 1;
}

/**
 * Computes and focuses the next enabled element inside a roving focus group.
 * Returns the newly focused element, or `null` if the key is not handled.
 */
export function moveRovingFocus(
  container: HTMLElement | null,
  current: HTMLElement,
  key: string,
  options: RovingFocusOptions
): HTMLElement | null {
  if (!container) return null;
  const direction = resolveDelta(key, options.orientation, options.dir);
  if (!direction) return null;

  const items = Array.from(
    container.querySelectorAll<HTMLElement>(options.selector)
  ).filter(
    (el) =>
      !el.hasAttribute("disabled") && el.getAttribute("aria-disabled") !== "true"
  );

  if (items.length === 0) return null;

  const currentIndex = items.indexOf(current);
  const nextIndex = computeNextRovingIndex(
    direction,
    currentIndex,
    items.length,
    options.loop !== false
  );

  const target = items.at(nextIndex) ?? null;
  if (target) {
    target.focus();
  }
  return target;
}

/**
 * Listens for native ancestor `<form>` reset events so uncontrolled form
 * controls restore their initial default value.
 */
export function useFormReset(
  elementRef: React.RefObject<HTMLElement | null>,
  enabled: boolean,
  onReset: () => void
): void {
  const onResetRef = React.useRef(onReset);
  useIsoLayoutEffect(() => {
    onResetRef.current = onReset;
  }, [onReset]);

  React.useEffect(() => {
    if (!enabled) return undefined;
    const form = elementRef.current?.closest("form");
    if (!form) return undefined;
    const handleReset = () => {
      onResetRef.current();
    };
    form.addEventListener("reset", handleReset);
    return () => {
      form.removeEventListener("reset", handleReset);
    };
  }, [elementRef, enabled]);
}

/**
 * Tracks whether a custom form button sits inside a `<form>` element
 * (client-side only, SSR-hydration-safe).
 */
export function useHasFormAncestor(
  elementRef: React.RefObject<HTMLElement | null>,
  explicitName?: string | undefined
): boolean {
  const [hasForm, setHasForm] = React.useState(false);

  React.useEffect(() => {
    if (explicitName !== undefined) return;
    setHasForm(Boolean(elementRef.current?.closest("form")));
  }, [elementRef, explicitName]);

  return explicitName !== undefined || hasForm;
}

export const VISUALLY_HIDDEN_INPUT_STYLE: React.CSSProperties = {
  position: "absolute",
  pointerEvents: "none",
  opacity: 0,
  margin: 0,
  width: 0,
  height: 0,
};
