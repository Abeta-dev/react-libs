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
  createSheetColumns,
  defineSheetColumn,
  compareSortValues,
  type SheetColumn,
} from "./columns-adapter";
export {
  migrateLegacyPrefs,
  normalizeSheetPrefs,
  parseSheetPrefs,
  parseSheetPrefsDetailed,
  serializeSheetPrefs,
  SHEET_PREFS_VERSION,
  type LegacyPrefsAdapter,
  type MigrateLegacyPrefsResult,
  type MigrateLegacyPrefsStatus,
  type ParsedSheetPrefs,
  type SheetPrefs,
} from "./prefs-migration";
export { SheetLoadMoreFooter, type SheetLoadMoreFooterProps } from "./sheet-load-more";
export {
  useSheetLoadMore,
  type SheetLoadMoreStatus,
  type UseSheetLoadMoreOptions,
  type UseSheetLoadMoreResult,
} from "./use-sheet-load-more";
export {
  computeFilledColumnWidths,
  useSheetContainerWidth,
  type FillWidthColumnInput,
} from "./use-sheet-fill-width";
export { resolveSelectionProps } from "./data-sheet";
export {
  EditableTextCell,
  EditableMoneyCell,
  EditableDateCell,
  EditableUrlCell,
  EditableMediaUrlCell,
  EditableCodeCell,
  type EditableCommitMode,
  type EditableTextCellProps,
  type EditableMoneyCellProps,
  type EditableDateCellProps,
  type EditableUrlCellProps,
  type EditableMediaUrlCellProps,
  type EditableCodeCellProps,
} from "./editable-cells";
export {
  DEFAULT_DATA_SHEET_LABELS,
  type DataSheetColumnMeta,
  type DataSheetError,
  type DataSheetLabels,
  type DataSheetProps,
  type DataSheetRowTone,
  type DataSheetSelection,
  type ResolvedDataSheetLabels,
  type SheetCellCoord,
  type SheetDensity,
  type SheetPersistedState,
  type SheetSelectionRange,
  type SheetSortValue,
  type SheetStorageAdapter,
} from "./types";
