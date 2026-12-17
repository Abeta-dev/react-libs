"use client";

/**
 * @module @abeta.dev/ui/data-sheet
 *
 * Interactive Excel-like data sheet grid, hooks, TSV/CSV export helpers, and IME-safe
 * editable cell kit backed by optional peer `@tanstack/react-table` (`>=8.20.0 <9.0.0`).
 * Strictly isolated from `@abeta.dev/ui` root so consumers without `@tanstack/react-table`
 * never fail builds or ship spreadsheet runtime bytes.
 */

export { DataSheet } from "./data-sheet";
export { SheetGrid, type SheetGridProps } from "./sheet-grid";
export { SheetToolbar, type SheetToolbarProps } from "./sheet-toolbar";
export { SheetCheckbox, type SheetCheckboxProps } from "./sheet-checkbox";
export {
  useSheetState,
  type UseSheetStateOptions,
  type UseSheetStateResult,
} from "./use-sheet-state";
export {
  useSheetKeyboard,
  isCellInRange,
  type UseSheetKeyboardOptions,
  type UseSheetKeyboardResult,
} from "./use-sheet-keyboard";
export {
  extractSheetMatrix,
  exportSheetCsv,
  copySheetTsv,
  normalizeSelectionRange,
  formatSelectionTsv,
  type SheetExportColumn,
} from "./sheet-export";
export {
  EditableTextCell,
  EditableMoneyCell,
  EditableDateCell,
  EditableUrlCell,
  EditableCodeCell,
  type EditableTextCellProps,
  type EditableMoneyCellProps,
  type EditableDateCellProps,
  type EditableUrlCellProps,
  type EditableCodeCellProps,
} from "./editable-cells";
export {
  DEFAULT_DATA_SHEET_LABELS,
  type DataSheetColumnMeta,
  type DataSheetLabels,
  type DataSheetProps,
  type ResolvedDataSheetLabels,
  type SheetCellCoord,
  type SheetDensity,
  type SheetPersistedState,
  type SheetSelectionRange,
  type SheetStorageAdapter,
} from "./types";
