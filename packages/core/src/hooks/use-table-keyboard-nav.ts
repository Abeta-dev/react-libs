"use client";

import * as React from "react";

export interface UseTableKeyboardNavOptions {
  /** Total number of navigable rows or items. */
  rowCount: number;
  /** Initial active index for uncontrolled mode (default: `0` when `rowCount > 0`, else `-1`). */
  initialIndex?: number | undefined;
  /** Controlled active index (optional). */
  activeIndex?: number | undefined;
  /** Invoked whenever the active row index changes. */
  onActiveIndexChange?: ((index: number) => void) | undefined;
  /** Invoked when the user presses `Enter` or `Space` on the active row. */
  onActivate?: ((index: number, event: React.KeyboardEvent) => void) | undefined;
  /** Wrap around from last row to first and vice versa (default: `false`). */
  loop?: boolean | undefined;
  /** Enable opt-in `j` (down) / `k` (up) shortcuts outside typing inputs (default: `false`). */
  enableVimKeys?: boolean | undefined;
  /** Disable all keyboard handling when `true` (default: `false`). */
  disabled?: boolean | undefined;
}

export interface TableKeyboardRowProps {
  tabIndex: number;
  "data-active-row": "true" | undefined;
  onKeyDown: (event: React.KeyboardEvent) => void;
  onFocus: () => void;
  ref: (node: HTMLElement | null) => void;
}

export interface UseTableKeyboardNavResult {
  activeIndex: number;
  setActiveIndex: (index: number) => void;
  focusRow: (index: number) => void;
  handleKeyDown: (event: React.KeyboardEvent) => void;
  getRowProps: (index: number) => TableKeyboardRowProps;
}

function clampRowIndex(index: number, rowCount: number): number {
  if (!Number.isFinite(rowCount) || rowCount <= 0) return -1;
  const safeCount = Math.floor(rowCount);
  if (safeCount <= 0) return -1;
  if (!Number.isFinite(index)) return 0;
  return Math.min(safeCount - 1, Math.max(0, Math.floor(index)));
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object" || !("tagName" in target)) {
    return false;
  }
  const el = target as HTMLElement;
  const tag = el.tagName?.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") {
    return true;
  }
  const ce = el.getAttribute?.("contenteditable");
  return Boolean(el.isContentEditable || ce === "" || ce === "true" || ce === "plaintext-only");
}

const NESTED_INTERACTIVE_SELECTOR = [
  "a[href]",
  "button",
  "input",
  "select",
  "textarea",
  "summary",
  "[contenteditable='']",
  "[contenteditable='true']",
  "[contenteditable='plaintext-only']",
  "[role='button']",
  "[role='link']",
  "[role='checkbox']",
  "[role='switch']",
  "[role='radio']",
  "[role='tab']",
  "[role='menuitem']",
  "[role='option']",
  "[role='textbox']",
  "[role='treeitem']",
  "[role='listbox']",
  "[role='slider']",
  "[role='spinbutton']",
  "[role='menu']",
  "[role='combobox']",
].join(", ");

function isNestedInteractiveElement(target: EventTarget | null, currentTarget: EventTarget | null): boolean {
  if (!target || target === currentTarget || typeof target !== "object" || !("closest" in target)) {
    return false;
  }
  const el = target as HTMLElement;
  const closestInteractive = el.closest(NESTED_INTERACTIVE_SELECTOR);
  return Boolean(closestInteractive && closestInteractive !== currentTarget);
}

function stepDown(current: number, rowCount: number, loop: boolean): number {
  if (current < 0) return 0;
  if (current + 1 < rowCount) return current + 1;
  return loop ? 0 : rowCount - 1;
}

function stepUp(current: number, rowCount: number, loop: boolean): number {
  if (current < 0) return rowCount - 1;
  if (current - 1 >= 0) return current - 1;
  return loop ? rowCount - 1 : 0;
}

function computeNextIndex(
  key: string,
  current: number,
  rowCount: number,
  loop: boolean,
  enableVimKeys: boolean
): number | null {
  if (key === "ArrowDown" || (enableVimKeys && key === "j")) {
    return stepDown(current, rowCount, loop);
  }
  if (key === "ArrowUp" || (enableVimKeys && key === "k")) {
    return stepUp(current, rowCount, loop);
  }
  if (key === "Home") return 0;
  if (key === "End") return rowCount - 1;
  return null;
}

function isComposingKeyEvent(event: React.KeyboardEvent): boolean {
  const native = event.nativeEvent as { isComposing?: boolean } | undefined;
  return Boolean((event as unknown as { isComposing?: boolean }).isComposing || native?.isComposing);
}

function shouldIgnoreKeyEvent(event: React.KeyboardEvent, disabled: boolean, rowCount: number): boolean {
  return (
    disabled ||
    rowCount <= 0 ||
    event.defaultPrevented ||
    isComposingKeyEvent(event) ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    isEditableTarget(event.target)
  );
}

interface NavRuntimeState {
  activeIndex: number;
  disabled: boolean;
  enableVimKeys: boolean;
  loop: boolean;
  onActivate: ((index: number, event: React.KeyboardEvent) => void) | undefined;
  rowCount: number;
  focusRow: (index: number) => void;
  setActiveIndex: (index: number) => void;
}

function useStableRowHandlers(rowCount: number, stateRef: React.RefObject<NavRuntimeState>) {
  const rowNodeMapRef = React.useRef<Map<number, HTMLElement>>(new Map());
  const refCallbacksRef = React.useRef<Map<number, (node: HTMLElement | null) => void>>(new Map());
  const focusCallbacksRef = React.useRef<Map<number, () => void>>(new Map());

  React.useEffect(() => {
    const safeCount = Number.isFinite(rowCount) && rowCount > 0 ? Math.floor(rowCount) : 0;
    for (const key of rowNodeMapRef.current.keys()) {
      if (key >= safeCount) rowNodeMapRef.current.delete(key);
    }
    for (const key of refCallbacksRef.current.keys()) {
      if (key >= safeCount) refCallbacksRef.current.delete(key);
    }
    for (const key of focusCallbacksRef.current.keys()) {
      if (key >= safeCount) focusCallbacksRef.current.delete(key);
    }
  }, [rowCount]);

  const getRowRef = React.useCallback((index: number): ((node: HTMLElement | null) => void) => {
    let cb = refCallbacksRef.current.get(index);
    if (!cb) {
      cb = (node: HTMLElement | null) => {
        if (node) rowNodeMapRef.current.set(index, node);
        else rowNodeMapRef.current.delete(index);
      };
      refCallbacksRef.current.set(index, cb);
    }
    return cb;
  }, []);

  const getRowFocus = React.useCallback(
    (index: number): (() => void) => {
      let cb = focusCallbacksRef.current.get(index);
      if (!cb) {
        cb = () => {
          const cur = stateRef.current;
          if (!cur.disabled && index !== cur.activeIndex) {
            cur.setActiveIndex(index);
          }
        };
        focusCallbacksRef.current.set(index, cb);
      }
      return cb;
    },
    [stateRef]
  );

  return { rowNodeMapRef, getRowRef, getRowFocus };
}

function createKeyDownHandler(stateRef: React.RefObject<NavRuntimeState>) {
  return (event: React.KeyboardEvent) => {
    const cur = stateRef.current;
    if (shouldIgnoreKeyEvent(event, cur.disabled, cur.rowCount)) return;
    if (isNestedInteractiveElement(event.target, event.currentTarget)) return;
    const nextIndex = computeNextIndex(event.key, cur.activeIndex, cur.rowCount, cur.loop, cur.enableVimKeys);
    if (nextIndex !== null) {
      event.preventDefault();
      cur.focusRow(nextIndex);
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && cur.activeIndex >= 0 && cur.onActivate) {
      event.preventDefault();
      cur.onActivate(cur.activeIndex, event);
    }
  };
}

function useFocusRowCallback(
  safeRowCount: number,
  isControlled: boolean,
  stateRef: React.MutableRefObject<NavRuntimeState>,
  rowNodeMapRef: React.MutableRefObject<Map<number, HTMLElement>>,
  setActiveIndex: (next: number) => void
): (index: number) => void {
  return React.useCallback(
    (index: number) => {
      const clamped = clampRowIndex(index, safeRowCount);
      if (clamped < 0) return;
      const prevActiveIndex = stateRef.current.activeIndex;
      stateRef.current.activeIndex = clamped;
      try {
        setActiveIndex(clamped);
        rowNodeMapRef.current.get(clamped)?.focus?.();
      } finally {
        if (isControlled) {
          stateRef.current.activeIndex = prevActiveIndex;
        }
      }
    },
    [isControlled, rowNodeMapRef, safeRowCount, setActiveIndex, stateRef]
  );
}

/**
 * Roving-tabindex keyboard navigation hook (`ArrowUp`, `ArrowDown`, `Home`, `End`,
 * `Enter`, `Space`, plus optional `j`/`k` Vim bindings) for non-DataSheet tables and lists.
 */
export function useTableKeyboardNav(
  options: UseTableKeyboardNavOptions
): UseTableKeyboardNavResult {
  const {
    rowCount,
    initialIndex = 0,
    activeIndex: controlledIndex,
    onActiveIndexChange,
    onActivate,
    loop = false,
    enableVimKeys = false,
    disabled = false,
  } = options;

  const safeRowCount = Number.isFinite(rowCount) && rowCount > 0 ? Math.floor(rowCount) : 0;
  const isControlled = controlledIndex !== undefined;
  const [uncontrolledIndex, setUncontrolledIndex] = React.useState<number>(() =>
    clampRowIndex(initialIndex, safeRowCount)
  );
  const activeIndex = clampRowIndex(isControlled ? controlledIndex : uncontrolledIndex, safeRowCount);

  React.useEffect(() => {
    if (!isControlled) setUncontrolledIndex((prev) => clampRowIndex(prev, safeRowCount));
  }, [isControlled, safeRowCount]);

  const setActiveIndex = React.useCallback(
    (next: number) => {
      const clamped = clampRowIndex(next, safeRowCount);
      if (!isControlled) setUncontrolledIndex(clamped);
      onActiveIndexChange?.(clamped);
    },
    [isControlled, onActiveIndexChange, safeRowCount]
  );

  const stateRef = React.useRef<NavRuntimeState>({
    activeIndex,
    disabled,
    enableVimKeys,
    loop,
    onActivate,
    rowCount: safeRowCount,
    focusRow: () => {},
    setActiveIndex,
  });

  const { rowNodeMapRef, getRowRef, getRowFocus } = useStableRowHandlers(safeRowCount, stateRef);
  const focusRow = useFocusRowCallback(safeRowCount, isControlled, stateRef, rowNodeMapRef, setActiveIndex);

  React.useEffect(() => {
    stateRef.current = { activeIndex, disabled, enableVimKeys, loop, onActivate, rowCount: safeRowCount, focusRow, setActiveIndex };
  }, [activeIndex, disabled, enableVimKeys, focusRow, loop, onActivate, safeRowCount, setActiveIndex]);

  const handleKeyDown = React.useMemo(() => createKeyDownHandler(stateRef), []);

  const getRowProps = React.useCallback(
    (index: number): TableKeyboardRowProps => ({
      tabIndex: !disabled && index === activeIndex ? 0 : -1,
      "data-active-row": index === activeIndex ? "true" : undefined,
      onKeyDown: handleKeyDown,
      onFocus: getRowFocus(index),
      ref: getRowRef(index),
    }),
    [activeIndex, disabled, getRowFocus, getRowRef, handleKeyDown]
  );

  return { activeIndex, setActiveIndex, focusRow, handleKeyDown, getRowProps };
}
