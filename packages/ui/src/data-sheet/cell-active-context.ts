"use client";

import * as React from "react";

/**
 * Tracks whether the enclosing `<td>` gridcell inside `SheetGrid` is the currently active cell.
 * `null` indicates standalone rendering outside a `DataSheet` grid, preserving normal tabbability.
 */
export const SheetCellActiveContext = React.createContext<boolean | null>(null);

/**
 * Resolves WAI-ARIA roving `tabIndex` for interactive controls rendered inside `DataSheet` gridcells:
 * - Explicit `tabIndex` wins.
 * - Standalone controls (outside `SheetGrid`) remain naturally tabbable (`undefined`).
 * - Inside `SheetGrid`, only the active cell's controls receive `tabIndex={0}`; all inactive cells use `-1`.
 */
export function useSheetCellTabIndex(explicitTabIndex?: number): number | undefined {
  const isActive = React.useContext(SheetCellActiveContext);
  if (explicitTabIndex !== undefined) return explicitTabIndex;
  if (isActive === null) return undefined;
  return isActive ? 0 : -1;
}
