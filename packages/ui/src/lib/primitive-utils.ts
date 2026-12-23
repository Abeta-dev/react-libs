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
 * In controlled mode, `valueRef` strictly reflects the committed `prop` so a
 * parent rejecting a state change never locks up subsequent `onChange` calls.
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
          valueRef.current = nextValue;
          setUncontrolledProp(nextValue);
        }
        onChangeRef.current?.(nextValue);
      }
    },
    [isControlled]
  );

  return [value, setValue];
}

export interface RovingScopeMatch {
  attr: string;
  value: string;
}

export interface RovingFocusOptions {
  selector: string;
  orientation?: "horizontal" | "vertical" | undefined;
  dir?: "ltr" | "rtl" | undefined;
  loop?: boolean | undefined;
  /**
   * Whether to skip elements with `aria-disabled="true"`. Defaults to `true`.
   * Set to `false` for Accordion triggers where an open non-collapsible header
   * carries `aria-disabled="true"` yet must remain keyboard-reachable.
   */
  skipAriaDisabled?: boolean | undefined;
  /** Restricts matching elements to those whose attribute equals `value` (isolates nested widgets without CSS selector interpolation). */
  scope?: RovingScopeMatch | undefined;
}

/**
 * Returns true if an element or any ancestor is hidden or inert and therefore
 * must be skipped by roving keyboard focus.
 */
export function isElementHiddenOrInert(el: HTMLElement): boolean {
  return (
    el.hidden ||
    el.hasAttribute("hidden") ||
    el.hasAttribute("inert") ||
    el.getAttribute("aria-hidden") === "true" ||
    el.closest("[hidden], [inert]") !== null
  );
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
 * Computes and focuses the next enabled, visible element inside a roving focus
 * group. Returns the newly focused element, or `null` if the key is not handled.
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

  const skipAriaDisabled = options.skipAriaDisabled !== false;
  const scope = options.scope;
  const items = Array.from(
    container.querySelectorAll<HTMLElement>(options.selector)
  ).filter((el) => {
    if (scope && el.getAttribute(scope.attr) !== scope.value) {
      return false;
    }
    if (el.hasAttribute("disabled") || el.hasAttribute("data-disabled")) {
      return false;
    }
    if (skipAriaDisabled && el.getAttribute("aria-disabled") === "true") {
      return false;
    }
    return !isElementHiddenOrInert(el);
  });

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
 * Tracks the DOM-ordered list of enabled, visible item values (`data-roving-value`)
 * inside a roving focus container so disabling or unmounting the active/first item
 * immediately promotes the next enabled item to `tabIndex={0}` without traps.
 */
export function useEnabledRovingValues(
  containerRef: React.RefObject<HTMLElement | null>,
  selector: string,
  scopeAttr?: string | undefined,
  scopeValue?: string | undefined
): {
  enabledValues: readonly string[];
  syncEnabledValues: () => void;
} {
  const [enabledValues, setEnabledValues] = React.useState<readonly string[]>(
    []
  );
  const [syncTick, setSyncTick] = React.useState(0);

  const syncEnabledValues = React.useCallback(() => {
    setSyncTick((tick) => tick + 1);
  }, []);

  useIsoLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const next = Array.from(container.querySelectorAll<HTMLElement>(selector))
      .filter((el) => {
        if (
          scopeAttr !== undefined &&
          scopeValue !== undefined &&
          el.getAttribute(scopeAttr) !== scopeValue
        ) {
          return false;
        }
        return (
          !el.hasAttribute("disabled") &&
          !el.hasAttribute("data-disabled") &&
          el.getAttribute("aria-disabled") !== "true" &&
          !isElementHiddenOrInert(el)
        );
      })
      .map((el) => el.getAttribute("data-roving-value"))
      .filter((v): v is string => v !== null);

    setEnabledValues((prev) => {
      if (
        prev.length === next.length &&
        prev.every((item, idx) => item === next.at(idx))
      ) {
        return prev;
      }
      return next;
    });
  }, [containerRef, selector, scopeAttr, scopeValue, syncTick]);

  return { enabledValues, syncEnabledValues };
}

/**
 * Resolves the `<form>` associated with a control via either an explicit HTML
 * `form` attribute ID or nearest `<form>` ancestor.
 */
export function resolveAssociatedForm(
  element: HTMLElement | null,
  formAttr?: string | undefined
): HTMLFormElement | null {
  if (formAttr && typeof document !== "undefined") {
    const target = document.getElementById(formAttr);
    if (target && target.tagName === "FORM") {
      return target as HTMLFormElement;
    }
  }
  return element?.closest("form") ?? null;
}

/**
 * Listens for native associated `<form>` reset events so uncontrolled form
 * controls restore their initial default value.
 */
export function useFormReset(
  elementRef: React.RefObject<HTMLElement | null>,
  enabled: boolean,
  onReset: () => void,
  formAttr?: string | undefined
): void {
  const onResetRef = React.useRef(onReset);
  useIsoLayoutEffect(() => {
    onResetRef.current = onReset;
  }, [onReset]);

  React.useEffect(() => {
    if (!enabled) return undefined;
    const form = resolveAssociatedForm(elementRef.current, formAttr);
    if (!form) return undefined;
    const handleReset = () => {
      onResetRef.current();
    };
    form.addEventListener("reset", handleReset);
    return () => {
      form.removeEventListener("reset", handleReset);
    };
  }, [elementRef, enabled, formAttr]);
}

/**
 * Keeps a visually hidden native `<input type="checkbox|radio">` synchronized
 * with React state across both initial `defaultChecked` and native `<form>.reset()`
 * (including when the control is already at `defaultChecked={true}` or controlled).
 */
export function useHiddenInputSync(
  inputRef: React.RefObject<HTMLInputElement | null>,
  {
    active,
    checked,
    defaultChecked,
    indeterminate = false,
    formAttr,
  }: {
    active: boolean;
    checked: boolean;
    defaultChecked: boolean;
    indeterminate?: boolean | undefined;
    formAttr?: string | undefined;
  }
): void {
  const stateRef = React.useRef({ checked, defaultChecked, indeterminate });
  useIsoLayoutEffect(() => {
    stateRef.current = { checked, defaultChecked, indeterminate };
    if (!active) return;
    const input = inputRef.current;
    if (!input) return;
    input.defaultChecked = defaultChecked;
    input.checked = checked;
    input.indeterminate = indeterminate;
  }, [inputRef, active, checked, defaultChecked, indeterminate]);

  React.useEffect(() => {
    if (!active) return undefined;
    const input = inputRef.current;
    if (!input) return undefined;
    const form = resolveAssociatedForm(input, formAttr);
    if (!form) return undefined;

    const handleReset = () => {
      queueMicrotask(() => {
        const el = inputRef.current;
        if (!el) return;
        el.defaultChecked = stateRef.current.defaultChecked;
        el.checked = stateRef.current.checked;
        el.indeterminate = stateRef.current.indeterminate;
      });
    };
    form.addEventListener("reset", handleReset);
    return () => {
      form.removeEventListener("reset", handleReset);
    };
  }, [inputRef, active, formAttr]);
}

/**
 * Tracks whether a custom form button sits inside or targets a `<form>` element
 * (client-side only, SSR-hydration-safe).
 */
export function useHasFormAncestor(
  elementRef: React.RefObject<HTMLElement | null>,
  explicitName?: string | undefined,
  formAttr?: string | undefined
): boolean {
  const [hasForm, setHasForm] = React.useState(false);

  React.useEffect(() => {
    if (explicitName !== undefined || formAttr !== undefined) return;
    setHasForm(Boolean(resolveAssociatedForm(elementRef.current, formAttr)));
  }, [elementRef, explicitName, formAttr]);

  return explicitName !== undefined || formAttr !== undefined || hasForm;
}

export const VISUALLY_HIDDEN_INPUT_STYLE: React.CSSProperties = {
  position: "absolute",
  pointerEvents: "none",
  opacity: 0,
  margin: 0,
  width: 0,
  height: 0,
};

/**
 * Toggles membership of `itemValue` inside an immutable selection array.
 */
export function toggleSelectionValue(
  prev: readonly string[],
  itemValue: string
): string[] {
  return prev.includes(itemValue)
    ? prev.filter((v) => v !== itemValue)
    : [...prev, itemValue];
}

export interface UseSingleOrMultipleStateParams {
  type: "single" | "multiple";
  value?: string | string[] | undefined;
  defaultValue?: string | string[] | undefined;
  onValueChange?:
    | ((value: string) => void)
    | ((value: string[]) => void)
    | undefined;
}

/**
 * Shared single/multiple string selection state adapter used by both
 * `Accordion` and `ToggleGroup`, normalizing single values to a 0/1-element
 * array while dispatching the exact typed callback signature.
 */
export function useSingleOrMultipleState({
  type,
  value: valueProp,
  defaultValue,
  onValueChange,
}: UseSingleOrMultipleStateParams): [
  string[],
  (next: string[] | ((prev: string[]) => string[])) => void,
] {
  const normalizedProp = React.useMemo<string[] | undefined>(() => {
    if (valueProp === undefined) return undefined;
    if (type === "single") {
      return typeof valueProp === "string" && valueProp !== ""
        ? [valueProp]
        : [];
    }
    return Array.isArray(valueProp) ? valueProp : [];
  }, [type, valueProp]);

  const normalizedDefault = React.useMemo<string[]>(() => {
    if (type === "single") {
      return typeof defaultValue === "string" && defaultValue !== ""
        ? [defaultValue]
        : [];
    }
    return Array.isArray(defaultValue) ? defaultValue : [];
  }, [type, defaultValue]);

  const handleArrayChange = React.useCallback(
    (next: string[]) => {
      if (!onValueChange) return;
      if (type === "single") {
        (onValueChange as (val: string) => void)(next.at(0) ?? "");
      } else {
        (onValueChange as (val: string[]) => void)(next);
      }
    },
    [type, onValueChange]
  );

  return useControllableState<string[]>({
    prop: normalizedProp,
    defaultProp: normalizedDefault,
    onChange: handleArrayChange,
  });
}
