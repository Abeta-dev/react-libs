"use client";

import * as React from "react";
import { normalizeSelectionRange } from "./sheet-export";
import type { SheetCellCoord, SheetSelectionRange } from "./types";

export interface UseSheetKeyboardOptions {
  rowCount: number;
  colCount: number;
  /** Invoked when the user presses `F2` or `Enter` on an active cell. */
  onStartEdit?: ((coord: SheetCellCoord) => void) | undefined;
  /** Invoked when the user presses `Space` on an active cell. */
  onToggleRowSelection?: ((rowIndex: number) => void) | undefined;
  /** Invoked when the user presses `Ctrl+C` or `Cmd+C` with an active cell or range. */
  onCopyRange?: ((range: SheetSelectionRange) => void) | undefined;
  /** Optional cell DOM focus callback invoked after keyboard navigation moves focus. */
  onFocusCell?: ((coord: SheetCellCoord) => void) | undefined;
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

function computeNextCoord(
  coord: SheetCellCoord,
  event: React.KeyboardEvent,
  rowCount: number,
  colCount: number
): SheetCellCoord | null {
  const maxRow = Math.max(0, rowCount - 1);
  const maxCol = Math.max(0, colCount - 1);
  const ctrlOrMeta = event.ctrlKey || event.metaKey;

  switch (event.key) {
    case "ArrowUp":
      return clampCoord({ row: coord.row - 1, col: coord.col }, rowCount, colCount);
    case "ArrowDown":
      return clampCoord({ row: coord.row + 1, col: coord.col }, rowCount, colCount);
    case "ArrowLeft":
      return clampCoord({ row: coord.row, col: coord.col - 1 }, rowCount, colCount);
    case "ArrowRight":
      return clampCoord({ row: coord.row, col: coord.col + 1 }, rowCount, colCount);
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
    callbacks.onToggleRowSelection?.(coord.row);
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

  const setActiveCell = React.useCallback(
    (coord: SheetCellCoord | null) => {
      if (!coord || rowCount === 0 || colCount === 0) {
        setActiveCellState(null);
        setSelectionRange(null);
        return;
      }
      const next = clampCoord(coord, rowCount, colCount);
      setActiveCellState(next);
      setSelectionRange({ anchor: next, focus: next });
    },
    [rowCount, colCount]
  );

  const clearSelection = React.useCallback(() => setSelectionRange(null), []);

  const handleCellClick = React.useCallback(
    (coord: SheetCellCoord, event: React.MouseEvent) => {
      if (rowCount === 0 || colCount === 0) return;
      const clamped = clampCoord(coord, rowCount, colCount);
      setActiveCellState(clamped);
      setSelectionRange((prev) =>
        nextRangeAfterMove(prev, activeCell ?? clamped, clamped, Boolean(event.shiftKey && activeCell), rowCount, colCount)
      );
    },
    [activeCell, rowCount, colCount]
  );

  const handleCellKeyDown = React.useCallback(
    (coord: SheetCellCoord, event: React.KeyboardEvent) => {
      if (rowCount === 0 || colCount === 0 || isEditingTarget(event.target)) return;
      const clamped = clampCoord(coord, rowCount, colCount);
      if (handleSpecialKeys(clamped, event, selectionRange, { onCopyRange, onStartEdit, onToggleRowSelection }, setSelectionRange)) {
        return;
      }
      const nextCoord = computeNextCoord(clamped, event, rowCount, colCount);
      if (!nextCoord) return;
      event.preventDefault();
      setActiveCellState(nextCoord);
      setSelectionRange((prev) => nextRangeAfterMove(prev, clamped, nextCoord, event.shiftKey, rowCount, colCount));
      onFocusCell?.(nextCoord);
    },
    [rowCount, colCount, selectionRange, onCopyRange, onStartEdit, onToggleRowSelection, onFocusCell]
  );

  const isCellSelected = React.useCallback(
    (coord: SheetCellCoord) => isCellInRange(coord, selectionRange),
    [selectionRange]
  );

  return { activeCell, selectionRange, setActiveCell, clearSelection, handleCellClick, handleCellKeyDown, isCellSelected };
}
