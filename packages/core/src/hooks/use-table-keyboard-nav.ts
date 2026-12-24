"use client";

import * as React from "react";

export interface UseTableKeyboardNavOptions {
  /** Total number of navigable rows or items. */
  rowCount: number;
  /**
   * Initial active index for uncontrolled mode (default: `0` when `rowCount > 0`, else `-1`).
   * Pass `-1` to start in an unengaged state (`activeIndex === -1`) until the first navigation key.
   */
  initialIndex?: number | undefined;
  /** Controlled active index (optional; `-1` represents an unengaged state). */
  activeIndex?: number | undefined;
  /** Invoked whenever the active row index changes. */
  onActiveIndexChange?: ((index: number) => void) | undefined;
  /** Invoked when the user presses `Enter` or `Space` on the active row. */
  onActivate?: ((index: number, event: React.KeyboardEvent) => void) | undefined;
  /**
   * Invoked when the user presses `Enter` while `activeIndex >= 0`, including in global
   * `window` shortcut mode (`listenOnWindow: true`) when focus is outside editable or interactive elements.
   */
  onSelect?: ((index: number, event: KeyboardEvent | React.KeyboardEvent) => void) | undefined;
  /** Wrap around from last row to first and vice versa (default: `false`). */
  loop?: boolean | undefined;
  /** Enable opt-in `j` (down) / `k` (up) shortcuts outside typing inputs (default: `false`). */
  enableVimKeys?: boolean | undefined;
  /** Disable all keyboard handling when `true` (default: `false`). */
  disabled?: boolean | undefined;
  /**
   * Attach a global `window` `keydown` shortcut listener for `j`/`k` row navigation,
   * `/` to focus `searchInputRef`, `Enter` to invoke `onSelect` when `activeIndex >= 0`
   * (skipped when `drawerOpen === true`, inside open dialogs or interactive controls, or on
   * `Shift+Enter` / key repeat), and `ArrowLeft`/`ArrowRight` stepping when `drawerOpen === true`.
   * Ignores events while focus is inside `<input>`, `<textarea>`, `<select>`, `[contenteditable]`,
   * or ARIA editable/slider/combobox controls.
   * Default: `false`.
   */
  listenOnWindow?: boolean | undefined;
  /** Optional search `<input>` ref focused when pressing `/` in global window shortcut mode. */
  searchInputRef?: React.RefObject<HTMLInputElement | null> | undefined;
  /** Enables `ArrowLeft` / `ArrowRight` stepping callbacks while a detail drawer is open (default: `false`). */
  drawerOpen?: boolean | undefined;
  /** Invoked on `ArrowLeft` when `listenOnWindow` and `drawerOpen` are both `true`. */
  onDrawerPrev?: (() => void) | undefined;
  /** Invoked on `ArrowRight` when `listenOnWindow` and `drawerOpen` are both `true`. */
  onDrawerNext?: (() => void) | undefined;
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
  if (index < 0) return -1;
  return Math.min(safeCount - 1, Math.floor(index));
}

function normalizeStoredIndex(index: number, rowCount: number): number {
  if (!Number.isFinite(index)) return 0;
  if (index < 0) return -1;
  if (!Number.isFinite(rowCount) || rowCount <= 0) return Math.floor(index);
  return Math.min(Math.floor(rowCount) - 1, Math.floor(index));
}

const ARIA_INPUT_WIDGET_SELECTOR =
  "[role='textbox'],[role='searchbox'],[role='combobox'],[role='spinbutton'],[role='slider']";

function isEditableContentAttr(value: string | null | undefined): boolean {
  return value === "" || value === "true" || value === "plaintext-only";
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
  if (el.isContentEditable || isEditableContentAttr(el.getAttribute?.("contenteditable"))) {
    return true;
  }
  const closestCe = el.closest?.("[contenteditable]");
  if (closestCe && isEditableContentAttr(closestCe.getAttribute("contenteditable"))) {
    return true;
  }
  return Boolean(el.closest?.(ARIA_INPUT_WIDGET_SELECTOR));
}

const NESTED_INTERACTIVE_SELECTOR =
  "a[href],area[href],button,input,select,textarea,summary,[contenteditable=''],[contenteditable='true'],[contenteditable='plaintext-only'],[role='button'],[role='link'],[role='checkbox'],[role='switch'],[role='radio'],[role='tab'],[role='menuitem'],[role='menuitemcheckbox'],[role='menuitemradio'],[role='option'],[role='treeitem'],[role='listbox'],[role='menu']," +
  ARIA_INPUT_WIDGET_SELECTOR;

const INTERACTIVE_ENTER_SELECTOR =
  "a[href],area[href],button,summary,[role='button'],[role='link'],[role='tab'],[role='menuitem'],[role='menuitemcheckbox'],[role='menuitemradio'],[role='option'],[role='checkbox'],[role='switch'],[role='radio'],[role='treeitem'],[role='listbox'],[role='menu']";

const DIALOG_OVERLAY_SELECTOR = "dialog[open],[role='dialog'],[role='alertdialog']";

function isInteractiveEnterTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object" || !("closest" in target)) {
    return false;
  }
  return Boolean((target as HTMLElement).closest(INTERACTIVE_ENTER_SELECTOR));
}

function isInsideDialogOverlay(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object" || !("closest" in target)) {
    return false;
  }
  return Boolean((target as HTMLElement).closest(DIALOG_OVERLAY_SELECTOR));
}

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
  drawerOpen: boolean;
  enableVimKeys: boolean;
  windowVimKeys: boolean;
  loop: boolean;
  onActivate: ((index: number, event: React.KeyboardEvent) => void) | undefined;
  onSelect: ((index: number, event: KeyboardEvent | React.KeyboardEvent) => void) | undefined;
  onDrawerNext: (() => void) | undefined;
  onDrawerPrev: (() => void) | undefined;
  rowCount: number;
  searchInputRef: React.RefObject<HTMLInputElement | null> | undefined;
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
    if (event.key === "Enter" && cur.activeIndex >= 0 && (cur.onActivate || cur.onSelect)) {
      event.preventDefault();
      cur.onActivate?.(cur.activeIndex, event);
      cur.onSelect?.(cur.activeIndex, event);
      return;
    }
    if (event.key === " " && cur.activeIndex >= 0 && cur.onActivate) {
      event.preventDefault();
      cur.onActivate(cur.activeIndex, event);
    }
  };
}

function shouldIgnoreWindowKeyEvent(event: KeyboardEvent, disabled: boolean): boolean {
  if (
    disabled ||
    event.defaultPrevented ||
    event.isComposing ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    isEditableTarget(event.target)
  ) {
    return true;
  }
  return typeof document !== "undefined" && isEditableTarget(document.activeElement);
}

function handleWindowDrawerKey(event: KeyboardEvent, cur: NavRuntimeState): boolean {
  if (!cur.drawerOpen) return false;
  if (event.key === "ArrowLeft" && cur.onDrawerPrev) {
    event.preventDefault();
    cur.onDrawerPrev();
    return true;
  }
  if (event.key === "ArrowRight" && cur.onDrawerNext) {
    event.preventDefault();
    cur.onDrawerNext();
    return true;
  }
  return false;
}

function handleWindowEnterKey(event: KeyboardEvent, cur: NavRuntimeState): void {
  if (cur.drawerOpen || event.shiftKey || event.repeat) return;
  const canSelect =
    cur.rowCount > 0 &&
    cur.activeIndex >= 0 &&
    cur.activeIndex < cur.rowCount &&
    Boolean(cur.onSelect);
  if (!canSelect || isInteractiveEnterTarget(event.target) || isInsideDialogOverlay(event.target)) {
    return;
  }
  if (
    typeof document !== "undefined" &&
    (isInteractiveEnterTarget(document.activeElement) ||
      isInsideDialogOverlay(document.activeElement))
  ) {
    return;
  }
  event.preventDefault();
  cur.onSelect?.(cur.activeIndex, event);
}

function handleWindowKeyDown(event: KeyboardEvent, cur: NavRuntimeState): void {
  if (shouldIgnoreWindowKeyEvent(event, cur.disabled)) return;

  if (event.key === "/") {
    const searchEl = cur.searchInputRef?.current;
    if (searchEl && typeof searchEl.focus === "function") {
      event.preventDefault();
      searchEl.focus();
    }
    return;
  }

  if (handleWindowDrawerKey(event, cur)) return;

  if (event.key === "Enter") {
    handleWindowEnterKey(event, cur);
    return;
  }

  if (!cur.windowVimKeys || cur.rowCount <= 0) return;
  if (event.key === "j") {
    event.preventDefault();
    cur.focusRow(stepDown(cur.activeIndex, cur.rowCount, cur.loop));
  } else if (event.key === "k") {
    event.preventDefault();
    cur.focusRow(stepUp(cur.activeIndex, cur.rowCount, cur.loop));
  }
}

function useFocusRowCallback(
  safeRowCount: number,
  isControlled: boolean,
  stateRef: React.RefObject<NavRuntimeState>,
  rowNodeMapRef: React.RefObject<Map<number, HTMLElement>>,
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

function useWindowKeyboardShortcuts(
  listenOnWindow: boolean,
  disabled: boolean,
  stateRef: React.RefObject<NavRuntimeState>
): void {
  React.useEffect(() => {
    if (!listenOnWindow || disabled || typeof window === "undefined") {
      return;
    }
    const onWindowKeyDown = (event: KeyboardEvent) => {
      handleWindowKeyDown(event, stateRef.current);
    };
    window.addEventListener("keydown", onWindowKeyDown);
    return () => {
      window.removeEventListener("keydown", onWindowKeyDown);
    };
  }, [disabled, listenOnWindow, stateRef]);
}

function useSyncedNavStateRef(
  stateRef: React.RefObject<NavRuntimeState>,
  next: NavRuntimeState
): void {
  React.useEffect(() => {
    stateRef.current = next;
  });
}

function useNavActiveIndexState(
  safeRowCount: number,
  initialIndex: number,
  controlledIndex: number | undefined,
  onActiveIndexChange: ((index: number) => void) | undefined
) {
  const isControlled = controlledIndex !== undefined;
  const [uncontrolledIndex, setUncontrolledIndex] = React.useState<number>(() =>
    normalizeStoredIndex(initialIndex, safeRowCount)
  );
  const activeIndex = clampRowIndex(isControlled ? controlledIndex : uncontrolledIndex, safeRowCount);

  React.useEffect(() => {
    if (!isControlled) {
      setUncontrolledIndex((prev) => normalizeStoredIndex(prev, safeRowCount));
    }
  }, [isControlled, safeRowCount]);

  const setActiveIndex = React.useCallback(
    (next: number) => {
      const clamped = clampRowIndex(next, safeRowCount);
      if (!isControlled) setUncontrolledIndex(clamped);
      onActiveIndexChange?.(clamped);
    },
    [isControlled, onActiveIndexChange, safeRowCount]
  );

  return { isControlled, activeIndex, setActiveIndex };
}

/**
 * Roving-tabindex keyboard navigation hook (`ArrowUp`, `ArrowDown`, `Home`, `End`,
 * `Enter`, `Space`, optional `j`/`k` Vim bindings, plus optional global window shortcut mode
 * with `/` search focus and `ArrowLeft`/`ArrowRight` drawer stepping) for non-DataSheet tables and lists.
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
    onSelect,
    loop = false,
    enableVimKeys = false,
    disabled = false,
    listenOnWindow = false,
    searchInputRef,
    drawerOpen = false,
    onDrawerPrev,
    onDrawerNext,
  } = options;
  const windowVimKeys = options.enableVimKeys ?? true;
  const safeRowCount = Number.isFinite(rowCount) && rowCount > 0 ? Math.floor(rowCount) : 0;
  const { isControlled, activeIndex, setActiveIndex } = useNavActiveIndexState(
    safeRowCount,
    initialIndex,
    controlledIndex,
    onActiveIndexChange
  );

  const stateRef = React.useRef<NavRuntimeState>({
    activeIndex, disabled, drawerOpen, enableVimKeys, windowVimKeys, loop,
    onActivate, onSelect, onDrawerNext, onDrawerPrev, rowCount: safeRowCount,
    searchInputRef, focusRow: () => {}, setActiveIndex,
  });

  const { rowNodeMapRef, getRowRef, getRowFocus } = useStableRowHandlers(safeRowCount, stateRef);
  const focusRow = useFocusRowCallback(safeRowCount, isControlled, stateRef, rowNodeMapRef, setActiveIndex);

  useSyncedNavStateRef(stateRef, {
    activeIndex, disabled, drawerOpen, enableVimKeys, windowVimKeys, loop,
    onActivate, onSelect, onDrawerNext, onDrawerPrev, rowCount: safeRowCount,
    searchInputRef, focusRow, setActiveIndex,
  });
  useWindowKeyboardShortcuts(listenOnWindow, disabled, stateRef);

  const handleKeyDown = React.useMemo(() => createKeyDownHandler(stateRef), []);
  const getRowProps = React.useCallback(
    (index: number): TableKeyboardRowProps => ({
      tabIndex:
        !disabled &&
        (index === activeIndex || (activeIndex < 0 && safeRowCount > 0 && index === 0))
          ? 0
          : -1,
      "data-active-row": index === activeIndex ? "true" : undefined,
      onKeyDown: handleKeyDown,
      onFocus: getRowFocus(index),
      ref: getRowRef(index),
    }),
    [activeIndex, disabled, getRowFocus, getRowRef, handleKeyDown, safeRowCount]
  );

  return { activeIndex, setActiveIndex, focusRow, handleKeyDown, getRowProps };
}
