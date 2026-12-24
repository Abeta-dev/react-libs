"use client";

import type * as React from "react";
import type {
  ColumnDef,
  ColumnSizingState,
  RowSelectionState,
  SortingState,
  VisibilityState,
} from "@tanstack/react-table";

/** Internal column identifier reserved for the row-selection checkbox column. */
export const SELECT_COLUMN_ID = "__sheet_select__";

export type SheetDensity = "compact" | "comfortable";

export interface SheetStorageAdapter {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem?: ((key: string) => void) | undefined;
}

export interface SheetCellCoord {
  row: number;
  col: number;
}

export interface SheetSelectionRange {
  anchor: SheetCellCoord;
  focus: SheetCellCoord;
}

export interface DataSheetLabels {
  searchPlaceholder?: string | undefined;
  searchAriaLabel?: string | undefined;
  columnsButton?: string | undefined;
  resetLayout?: string | undefined;
  densityCompact?: string | undefined;
  densityComfortable?: string | undefined;
  densityToggleAriaLabel?: string | undefined;
  exportCsv?: string | undefined;
  /** Label for the Export CSV button when rows are selected (default: `(n) => "Export CSV (n)"`). */
  exportCsvSelected?: ((count: number) => string) | undefined;
  copyTsv?: string | undefined;
  /** Label for the Copy TSV button when rows are selected (default: `(n) => "Copy TSV (n)"`). */
  copyTsvSelected?: ((count: number) => string) | undefined;
  copiedTsv?: string | undefined;
  selectAllRows?: string | undefined;
  selectRow?: ((rowIndex: number) => string) | undefined;
  rowsSelected?: ((count: number) => string) | undefined;
  emptyTitle?: string | undefined;
  emptyDescription?: string | undefined;
  noMatchingRows?: string | undefined;
  totalsLabel?: string | undefined;
  resizeColumnAriaLabel?: ((columnLabel: string) => string) | undefined;
  gridAriaLabel?: string | undefined;
  /** Label of the "load more" button (default: `"Load more rows"`). */
  loadMore?: string | undefined;
  /** Busy status text announced while appending rows (default: `"Loading more rows…"`). */
  loadingMore?: string | undefined;
  /** Polite announcement after appended rows arrive. */
  rowsLoaded?: ((count: number) => string) | undefined;
  /** Status text shown when `hasMore` is `false` after at least one append. */
  allRowsLoaded?: string | undefined;
  /** Polite status text announced and displayed when `loadMore` throws or rejects. */
  loadMoreError?: string | undefined;
  /** Screen-reader text for a row tone (non-color cue). Return `""` for neutral. */
  rowTone?: ((tone: DataSheetRowTone) => string) | undefined;
  /** Screen-reader status text announced while `loading` is `true` (default: `"Loading rows…"`). */
  loading?: string | undefined;
  /** Label for the retry action rendered when `error` and `onRetry` are provided (default: `"Retry"`). */
  retry?: string | undefined;
}

/** Comparable primitive returned by column `sortValue` extractors. */
export type SheetSortValue = string | number | null | undefined;

/** Error value accepted by `DataSheetProps.error` and `SheetGridProps.error`. */
export type DataSheetError = string | React.ReactNode;

/** Semantic row tone. Always paired with a non-color cue (border style + screen-reader text). */
export type DataSheetRowTone = "neutral" | "success" | "warning" | "danger" | "info" | "accent";

const DEFAULT_ROW_TONE_LABELS: ReadonlyMap<DataSheetRowTone, string> = new Map<
  DataSheetRowTone,
  string
>([
  ["success", "Success"],
  ["warning", "Warning"],
  ["danger", "Error"],
  ["info", "Information"],
  ["accent", "Highlighted"],
]);

export type ResolvedDataSheetLabels = {
  [K in keyof DataSheetLabels]-?: NonNullable<DataSheetLabels[K]>;
};

export const DEFAULT_DATA_SHEET_LABELS: ResolvedDataSheetLabels = {
  searchPlaceholder: "Filter rows...",
  searchAriaLabel: "Filter rows",
  columnsButton: "Columns",
  resetLayout: "Reset layout",
  densityCompact: "Compact",
  densityComfortable: "Comfortable",
  densityToggleAriaLabel: "Toggle row density",
  exportCsv: "Export CSV",
  exportCsvSelected: (count: number) => `Export CSV (${count})`,
  copyTsv: "Copy TSV",
  copyTsvSelected: (count: number) => `Copy TSV (${count})`,
  copiedTsv: "Copied",
  selectAllRows: "Select all rows",
  selectRow: (rowIndex: number) => `Select row ${rowIndex + 1}`,
  rowsSelected: (count: number) => `${count} selected`,
  emptyTitle: "No rows yet",
  emptyDescription: "There are no records to display in this sheet.",
  noMatchingRows: "No rows match your current filter.",
  totalsLabel: "Total",
  resizeColumnAriaLabel: (columnLabel: string) => `Resize ${columnLabel} column`,
  gridAriaLabel: "Interactive data sheet",
  loadMore: "Load more rows",
  loadingMore: "Loading more rows\u2026",
  rowsLoaded: (count: number) => `${count} more ${count === 1 ? "row" : "rows"} loaded`,
  allRowsLoaded: "All rows loaded",
  loadMoreError: "Failed to load more rows. Try again.",
  rowTone: (tone: DataSheetRowTone) => DEFAULT_ROW_TONE_LABELS.get(tone) ?? "",
  loading: "Loading rows\u2026",
  retry: "Retry",
};

export function resolveDataSheetLabels(
  overrides?: DataSheetLabels
): ResolvedDataSheetLabels {
  if (!overrides) return DEFAULT_DATA_SHEET_LABELS;
  const merged = new Map<string, unknown>(Object.entries(DEFAULT_DATA_SHEET_LABELS));
  for (const [key, val] of Object.entries(overrides)) {
    if (val !== undefined && merged.has(key)) {
      merged.set(key, val);
    }
  }
  return Object.fromEntries(merged) as ResolvedDataSheetLabels;
}

export interface DataSheetColumnMeta<TData = unknown> {
  /** Pins column to the left on `sm:+` viewports (auto-unpinned on `< sm` mobile). */
  pinned?: "left" | undefined;
  /** Horizontal cell alignment (default: `"left"`). */
  align?: "left" | "right" | "center" | undefined;
  /**
   * Metadata hint marking cells in this column as inline-editable (`data-editable="true"`).
   * Pair with `Editable*Cell` in the cell renderer to enable keyboard `F2` / `Enter` editing;
   * set `false` to explicitly block `F2` / `Enter` edit triggers on that column.
   */
  editable?: boolean | undefined;
  /** Plain export value extractor used for CSV/TSV export & range copy. */
  exportValue?: ((row: TData) => unknown) | undefined;
  /** Header label fallback for CSV/TSV export & column visibility menu. */
  exportHeader?: string | undefined;
  /** Optional sticky totals footer cell renderer or static node. */
  footerValue?: React.ReactNode | ((rows: readonly TData[]) => React.ReactNode) | undefined;
  /** Initial visibility on first load when no persisted user override exists (default: `true`). */
  defaultVisible?: boolean | undefined;
  /** Exclude this column from CSV/TSV exports and range copies (default: `false`). */
  excludeFromExport?: boolean | undefined;
  /** Plain summary footer value emitted at the bottom of exported CSV/TSV when defined. */
  footerExport?: string | ((rows: readonly TData[]) => string) | undefined;
  /** Custom comparable value extractor used for sorting this column. */
  sortValue?: ((row: TData) => SheetSortValue) | undefined;
  /** Native tooltip (`title`) shown on the column header cell. */
  headerTitle?: string | undefined;
  /** Additional class names applied to body cells (`<td>`) in this column. */
  className?: string | undefined;
  /** Additional class names applied to the header cell (`<th>`) in this column. */
  headerClassName?: string | undefined;
}

export interface SheetPersistedState {
  columnSizing: ColumnSizingState;
  columnVisibility: VisibilityState;
  density: SheetDensity;
}

/** Row-selection shorthand accepted by `DataSheetProps.selection`. */
export type DataSheetSelection =
  | boolean
  | {
      /** Controlled selection state. */
      value?: RowSelectionState | undefined;
      /** Fired when selection changes. */
      onChange?: ((next: RowSelectionState) => void) | undefined;
    };

export interface DataSheetProps<TData> {
  /** TanStack Table v8 column definitions (supports `meta` typed as `DataSheetColumnMeta<TData>`). */
  columns: ColumnDef<TData, unknown>[];
  /** Row records rendered by the sheet. */
  data: TData[];
  /** Stable unique row identifier extractor (defaults to row index). */
  getRowId?: ((originalRow: TData, index: number) => string) | undefined;
  /** Disables inline editing affordances across the sheet (default: `false`). */
  readOnly?: boolean | undefined;
  /** Optional persistence key for override-only column sizing, visibility, and density. */
  storageKey?: string | undefined;
  /** Injectable storage backend for persistence (defaults to SSR-safe `window.localStorage`). */
  storageAdapter?: SheetStorageAdapter | undefined;
  /** Initial row density when no persisted preference exists (default: `"comfortable"`). */
  defaultDensity?: SheetDensity | undefined;
  /** Initial column visibility overrides when no persisted preference exists (merged over `SheetColumn.defaultVisible`). */
  defaultVisibility?: VisibilityState | undefined;
  /** Proportionally scales non-resized columns to fill wide container widths via SSR-safe `ResizeObserver` (default: `false`). */
  fillWidth?: boolean | undefined;
  /** Initial sorting state. */
  initialSorting?: SortingState | undefined;
  /** Show search filter input in toolbar (default: `true`). */
  enableSearch?: boolean | undefined;
  /** Show CSV export button in toolbar (also default for `enableCopy` when omitted). Default: `true`. */
  enableExport?: boolean | undefined;
  /** Show Copy TSV button in toolbar (defaults to `enableExport` for backward compatibility). */
  enableCopy?: boolean | undefined;
  /** Show row density toggle button in toolbar (default: `true`). */
  enableDensityToggle?: boolean | undefined;
  /** Default filename used when exporting CSV (default: `"sheet-export.csv"`). */
  exportFilename?: string | undefined;
  /** Enable column visibility menu in toolbar (default: `true`). */
  enableColumnVisibility?: boolean | undefined;
  /** Enable drag-to-resize column headers (default: `true`). */
  enableColumnResizing?: boolean | undefined;
  /** Enable row selection checkboxes and Spacebar toggling (default: `false`). */
  enableRowSelection?: boolean | undefined;
  /**
   * Shorthand for `enableRowSelection` + `rowSelection` + `onRowSelectionChange`.
   * `true` enables uncontrolled selection; an object makes it controlled.
   * Explicit legacy props win over the shorthand when both are provided.
   */
  selection?: DataSheetSelection | undefined;
  /** Predicate controlling which rows can be selected (disables checkbox & excludes from Select-All and Shift+Click range selection). */
  isRowSelectable?: ((row: TData) => boolean) | undefined;
  /** Displays accessible skeleton rows inside the grid while initial data is loading (default: `false`). */
  loading?: boolean | undefined;
  /** Number of skeleton rows rendered while `loading` is `true` (default: `5`). */
  skeletonRows?: number | undefined;
  /** Error message or node displayed inside the grid (`role="alert"`) when loading fails. */
  error?: DataSheetError | undefined;
  /** Optional retry handler rendered as an accessible button alongside `error`. */
  onRetry?: (() => void) | undefined;
  /** Custom empty-state content rendered when `data` is empty (and no search filter is active). */
  empty?: React.ReactNode | undefined;
  /** Optional extra controls rendered on the left side of the toolbar. */
  toolbarLeft?: React.ReactNode | undefined;
  /** Additional class name (or per-row callback) applied to body `<tr>` rows. */
  rowClassName?: string | ((row: TData, index: number) => string | undefined) | undefined;
  /** Append rows on demand. Invoked by the button, or by ArrowDown/PageDown/Ctrl+End on the last row (when unfiltered). */
  loadMore?: (() => void | Promise<unknown>) | undefined;
  /** Whether more rows can be loaded (default: `false`; the visual footer hides when idle with no more rows while keeping the live region mounted). */
  hasMore?: boolean | undefined;
  /** Externally controlled loading flag; when omitted it is derived from the `loadMore` promise. */
  isLoadingMore?: boolean | undefined;
  /** Optional callback invoked when `loadMore` throws synchronously or rejects asynchronously. */
  onLoadMoreError?: ((error: unknown) => void) | undefined;
  /**
   * Maps a row to a tone (`index` is the zero-based visible display row index in the sorted/filtered grid).
   * Tints the full row (with opaque composited backgrounds on desktop pinned cells), pairs a
   * left border-style cue on cell 0, and adds screen-reader text on the first data cell — never color alone.
   */
  getRowTone?: ((row: TData, index: number) => DataSheetRowTone | undefined) | undefined;
  /** Controlled row selection state. */
  rowSelection?: RowSelectionState | undefined;
  /** Callback fired when row selection changes. */
  onRowSelectionChange?: ((next: RowSelectionState) => void) | undefined;
  /** Optional custom bulk action controls rendered in the toolbar when rows are selected. */
  bulkActions?: ((selectedRows: TData[]) => React.ReactNode) | undefined;
  /** Optional extra controls rendered on the right side of the toolbar. */
  toolbarEnd?: React.ReactNode | undefined;
  /** Optional caption describing the sheet for assistive technology. */
  caption?: string | undefined;
  /** Localized labels overriding default English strings. */
  labels?: DataSheetLabels | undefined;
  /** Callback fired when a user copies a cell or range via `Ctrl/Cmd+C` or toolbar Copy TSV. */
  onCopyTsv?: ((tsv: string) => void) | undefined;
  /** Callback fired when a user triggers CSV export. */
  onExportCsv?: ((csv: string) => void) | undefined;
  /** Maximum scrollable height class for the grid container (default: `"max-h-[70vh]"`). */
  maxHeightClassName?: string | undefined;
  /** Additional classes applied to the outer container. */
  className?: string | undefined;
}
