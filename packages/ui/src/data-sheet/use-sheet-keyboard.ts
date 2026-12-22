"use client";

import * as React from "react";
import { normalizeSelectionRange } from "./sheet-export";
import type { SheetCellCoord, SheetSelectionRange } from "./types";

export interface UseSheetKeyboardOptions {
  rowCount: number;
  colCount: number;
  /** Invoked when the user presses `F2` or `Enter` on an active cell. */
  onStartEdit?: ((coord: SheetCellCoord) => void) | undefined;
  /** Invoked when the user presses `Space` or `Shift+Space` on an active cell. */
  onToggleRowSelection?: ((rowIndex: number, shiftKey?: boolean) => void) | undefined;
  /** Invoked when the user presses `Ctrl+C` or `Cmd+C` with an active cell or range. */
  onCopyRange?: ((range: SheetSelectionRange) => void) | undefined;
  /** Optional cell DOM focus callback invoked after keyboard navigation moves focus. */
  onFocusCell?: ((coord: SheetCellCoord) => void) | undefined;
  /** Invoked when the user tries to move past the last row (ArrowDown, PageDown, Ctrl/Cmd+End). */
  onReachEnd?: (() => void) | undefined;
}

export interface UseSheetKeyboardResult {
  activeCell: SheetCellCoord | null;
  selectionRange: SheetSelectionRange | null;
  setActiveCell: (coord: SheetCellCoord | null) => void;
  clearSelection: () => void;
  handleCellClick: (coord: SheetCellCoord, event: React.MouseEvent) => void;
  handleCellKeyDown: (coord: SheetCellCoord, event: React.KeyboardEvent) => void;
  isCellSelected: (coord: SheetCellCoord) => boolean;
}

function clampCoord(coord: SheetCellCoord, rowCount: number, colCount: number): SheetCellCoord {
  return {
    row: Math.max(0, Math.min(Math.max(0, rowCount - 1), coord.row)),
    col: Math.max(0, Math.min(Math.max(0, colCount - 1), coord.col)),
  };
}

function clampRange(
  range: SheetSelectionRange | null,
  rowCount: number,
  colCount: number
): SheetSelectionRange | null {
  if (!range || rowCount === 0 || colCount === 0) return null;
  return {
    anchor: clampCoord(range.anchor, rowCount, colCount),
    focus: clampCoord(range.focus, rowCount, colCount),
  };
}

function isEditingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function isInteractiveDescendant(event: React.KeyboardEvent): boolean {
  const target = event.target;
  if (!(target instanceof HTMLElement) || target === event.currentTarget) {
    return false;
  }
  return Boolean(target.closest('button, a[href], [role="button"], [role="link"], summary'));
}

function isRtlTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
    const computedDir = window.getComputedStyle(target).direction;
    if (computedDir === "rtl") return true;
    if (computedDir === "ltr") return false;
  }
  const dirHost = target.closest("[dir]");
  return dirHost?.getAttribute("dir")?.toLowerCase() === "rtl";
}

const PAGE_STEP_ROWS = 10;

/** True when the key press asks to move beyond the final row (drives append-on-demand loading). */
function isEndRequest(coord: SheetCellCoord, event: React.KeyboardEvent, rowCount: number): boolean {
  if (event.shiftKey || event.altKey) return false;
  if (coord.row !== rowCount - 1) return false;
  if (event.key === "ArrowDown" || event.key === "PageDown") return true;
  return event.key === "End" && (event.ctrlKey || event.metaKey);
}

function computeNextCoord(
  coord: SheetCellCoord,
  event: React.KeyboardEvent,
  rowCount: number,
  colCount: number
): SheetCellCoord | null {
  const maxRow = Math.max(0, rowCount - 1);
  const maxCol = Math.max(0, colCount - 1);
  const ctrlOrMeta = event.ctrlKey || event.metaKey;
  const rtl = isRtlTarget(event.currentTarget ?? event.target);

  switch (event.key) {
    case "ArrowUp":
      return clampCoord({ row: coord.row - 1, col: coord.col }, rowCount, colCount);
    case "ArrowDown":
      return clampCoord({ row: coord.row + 1, col: coord.col }, rowCount, colCount);
    case "PageUp":
      return clampCoord({ row: coord.row - PAGE_STEP_ROWS, col: coord.col }, rowCount, colCount);
    case "PageDown":
      return clampCoord({ row: coord.row + PAGE_STEP_ROWS, col: coord.col }, rowCount, colCount);
    case "ArrowLeft":
      return clampCoord({ row: coord.row, col: coord.col + (rtl ? 1 : -1) }, rowCount, colCount);
    case "ArrowRight":
      return clampCoord({ row: coord.row, col: coord.col + (rtl ? -1 : 1) }, rowCount, colCount);
    case "Home":
      return ctrlOrMeta ? { row: 0, col: 0 } : { row: coord.row, col: 0 };
    case "End":
      return ctrlOrMeta ? { row: maxRow, col: maxCol } : { row: coord.row, col: maxCol };
    default:
      return null;
  }
}

/**
 * Returns `true` if `coord` lies inside the inclusive rectangle defined by `range`.
 */
export function isCellInRange(
  coord: SheetCellCoord,
  range: SheetSelectionRange | null
): boolean {
  if (!range) return false;
  const { minRow, maxRow, minCol, maxCol } = normalizeSelectionRange(range);
  return (
    coord.row >= minRow &&
    coord.row <= maxRow &&
    coord.col >= minCol &&
    coord.col <= maxCol
  );
}

function handleSpecialKeys(
  coord: SheetCellCoord,
  event: React.KeyboardEvent,
  selectionRange: SheetSelectionRange | null,
  callbacks: Pick<UseSheetKeyboardOptions, "onCopyRange" | "onStartEdit" | "onToggleRowSelection">,
  resetRange: (next: SheetSelectionRange) => void
): boolean {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c") {
    const nativeSelection =
      typeof window !== "undefined" ? window.getSelection()?.toString() : "";
    if (nativeSelection && nativeSelection.length > 0) {
      return false;
    }
    event.preventDefault();
    callbacks.onCopyRange?.(selectionRange ?? { anchor: coord, focus: coord });
    return true;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    resetRange({ anchor: coord, focus: coord });
    return true;
  }
  if (event.key === "F2") {
    event.preventDefault();
    callbacks.onStartEdit?.(coord);
    return true;
  }
  if (event.key === "Enter") {
    if (isInteractiveDescendant(event)) return false;
    event.preventDefault();
    callbacks.onStartEdit?.(coord);
    return true;
  }
  if (event.key === " ") {
    if (isInteractiveDescendant(event)) return false;
    event.preventDefault();
    callbacks.onToggleRowSelection?.(coord.row, event.shiftKey);
    return true;
  }
  return false;
}

function nextRangeAfterMove(
  prev: SheetSelectionRange | null,
  from: SheetCellCoord,
  to: SheetCellCoord,
  extend: boolean,
  rowCount: number,
  colCount: number
): SheetSelectionRange {
  if (!extend) return { anchor: to, focus: to };
  const clampedPrev = clampRange(prev, rowCount, colCount);
  return { anchor: clampedPrev?.anchor ?? from, focus: to };
}

type SheetKeyboardCallbacks = Pick<
  UseSheetKeyboardOptions,
  "onStartEdit" | "onToggleRowSelection" | "onCopyRange" | "onFocusCell" | "onReachEnd"
>;

function useSyncedKeyboardRefs(
  activeCell: SheetCellCoord | null,
  selectionRange: SheetSelectionRange | null,
  onStartEdit: SheetKeyboardCallbacks["onStartEdit"],
  onToggleRowSelection: SheetKeyboardCallbacks["onToggleRowSelection"],
  onCopyRange: SheetKeyboardCallbacks["onCopyRange"],
  onFocusCell: SheetKeyboardCallbacks["onFocusCell"],
  onReachEnd: SheetKeyboardCallbacks["onReachEnd"]
) {
  const activeCellRef = React.useRef<SheetCellCoord | null>(null);
  const selectionRangeRef = React.useRef<SheetSelectionRange | null>(null);
  const callbacksRef = React.useRef<SheetKeyboardCallbacks>({
    onStartEdit,
    onToggleRowSelection,
    onCopyRange,
    onFocusCell,
    onReachEnd,
  });

  React.useEffect(() => {
    activeCellRef.current = activeCell;
    selectionRangeRef.current = selectionRange;
  }, [activeCell, selectionRange]);

  React.useEffect(() => {
    callbacksRef.current = { onStartEdit, onToggleRowSelection, onCopyRange, onFocusCell, onReachEnd };
  }, [onStartEdit, onToggleRowSelection, onCopyRange, onFocusCell, onReachEnd]);

  return { activeCellRef, selectionRangeRef, callbacksRef };
}

function applyGridKeyDown(
  coord: SheetCellCoord,
  event: React.KeyboardEvent,
  rowCount: number,
  colCount: number,
  activeCellRef: React.MutableRefObject<SheetCellCoord | null>,
  selectionRangeRef: React.MutableRefObject<SheetSelectionRange | null>,
  callbacksRef: React.MutableRefObject<SheetKeyboardCallbacks>,
  setActiveCellState: React.Dispatch<React.SetStateAction<SheetCellCoord | null>>,
  setSelectionRange: React.Dispatch<React.SetStateAction<SheetSelectionRange | null>>
): void {
  if (rowCount === 0 || colCount === 0 || isEditingTarget(event.target)) return;
  const clamped = clampCoord(coord, rowCount, colCount);
  const curRange = clampRange(selectionRangeRef.current, rowCount, colCount);
  const resetRange = (next: SheetSelectionRange) => {
    selectionRangeRef.current = next;
    setSelectionRange(next);
  };
  if (handleSpecialKeys(clamped, event, curRange, callbacksRef.current, resetRange)) return;
  const nextCoord = computeNextCoord(clamped, event, rowCount, colCount);
  if (isEndRequest(clamped, event, rowCount)) callbacksRef.current.onReachEnd?.();
  if (!nextCoord) return;
  event.preventDefault();
  const nextRange = nextRangeAfterMove(curRange, clamped, nextCoord, event.shiftKey, rowCount, colCount);
  activeCellRef.current = nextCoord;
  selectionRangeRef.current = nextRange;
  setActiveCellState(nextCoord);
  setSelectionRange(nextRange);
  callbacksRef.current.onFocusCell?.(nextCoord);
}

function applyGridClick(
  coord: SheetCellCoord,
  shiftKey: boolean,
  rowCount: number,
  colCount: number,
  activeCellRef: React.MutableRefObject<SheetCellCoord | null>,
  selectionRangeRef: React.MutableRefObject<SheetSelectionRange | null>,
  setActiveCellState: React.Dispatch<React.SetStateAction<SheetCellCoord | null>>,
  setSelectionRange: React.Dispatch<React.SetStateAction<SheetSelectionRange | null>>
): void {
  if (rowCount === 0 || colCount === 0) return;
  const clamped = clampCoord(coord, rowCount, colCount);
  const prev = activeCellRef.current ? clampCoord(activeCellRef.current, rowCount, colCount) : null;
  const nextRange = nextRangeAfterMove(
    selectionRangeRef.current,
    prev ?? clamped,
    clamped,
    Boolean(shiftKey && prev),
    rowCount,
    colCount
  );
  activeCellRef.current = clamped;
  selectionRangeRef.current = nextRange;
  setActiveCellState(clamped);
  setSelectionRange(nextRange);
}

/**
 * Excel-style keyboard navigation (`Arrow*`, `Shift+Arrow*`, `Home`, `End`, `F2`, `Enter`,
 * `Space`, `Escape`, `Ctrl/Cmd+C`) and `Shift+Click` rectangular cell range selection hook.
 */
export function useSheetKeyboard({
  rowCount,
  colCount,
  onStartEdit,
  onToggleRowSelection,
  onCopyRange,
  onFocusCell,
  onReachEnd,
}: UseSheetKeyboardOptions): UseSheetKeyboardResult {
  const [rawActiveCell, setActiveCellState] = React.useState<SheetCellCoord | null>(null);
  const [rawSelectionRange, setSelectionRange] = React.useState<SheetSelectionRange | null>(null);

  const activeCell = React.useMemo(
    () => (rawActiveCell && rowCount > 0 && colCount > 0 ? clampCoord(rawActiveCell, rowCount, colCount) : null),
    [rawActiveCell, rowCount, colCount]
  );
  const selectionRange = React.useMemo(
    () => clampRange(rawSelectionRange, rowCount, colCount),
    [rawSelectionRange, rowCount, colCount]
  );

  const { activeCellRef, selectionRangeRef, callbacksRef } = useSyncedKeyboardRefs(
    activeCell,
    selectionRange,
    onStartEdit,
    onToggleRowSelection,
    onCopyRange,
    onFocusCell,
    onReachEnd
  );

  const setActiveCell = React.useCallback(
    (coord: SheetCellCoord | null) => {
      const next = coord && rowCount > 0 && colCount > 0 ? clampCoord(coord, rowCount, colCount) : null;
      const nextRange = next ? { anchor: next, focus: next } : null;
      activeCellRef.current = next;
      selectionRangeRef.current = nextRange;
      setActiveCellState(next);
      setSelectionRange(nextRange);
    },
    [activeCellRef, selectionRangeRef, rowCount, colCount]
  );

  const clearSelection = React.useCallback(() => {
    selectionRangeRef.current = null;
    setSelectionRange(null);
  }, [selectionRangeRef]);

  const handleCellClick = React.useCallback(
    (coord: SheetCellCoord, event: React.MouseEvent) =>
      applyGridClick(coord, event.shiftKey, rowCount, colCount, activeCellRef, selectionRangeRef, setActiveCellState, setSelectionRange),
    [activeCellRef, selectionRangeRef, rowCount, colCount]
  );

  const handleCellKeyDown = React.useCallback(
    (coord: SheetCellCoord, event: React.KeyboardEvent) =>
      applyGridKeyDown(coord, event, rowCount, colCount, activeCellRef, selectionRangeRef, callbacksRef, setActiveCellState, setSelectionRange),
    [activeCellRef, callbacksRef, selectionRangeRef, rowCount, colCount]
  );

  const isCellSelected = React.useCallback(
    (coord: SheetCellCoord) => isCellInRange(coord, selectionRange),
    [selectionRange]
  );

  return { activeCell, selectionRange, setActiveCell, clearSelection, handleCellClick, handleCellKeyDown, isCellSelected };
}
