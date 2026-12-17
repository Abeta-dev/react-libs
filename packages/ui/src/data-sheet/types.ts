"use client";

import type * as React from "react";
import type {
  ColumnDef,
  ColumnSizingState,
  RowSelectionState,
  SortingState,
  VisibilityState,
} from "@tanstack/react-table";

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
  copyTsv?: string | undefined;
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
}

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
  copyTsv: "Copy TSV",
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
};

export function resolveDataSheetLabels(
  overrides?: DataSheetLabels
): ResolvedDataSheetLabels {
  if (!overrides) return DEFAULT_DATA_SHEET_LABELS;
  return {
    searchPlaceholder: overrides.searchPlaceholder ?? DEFAULT_DATA_SHEET_LABELS.searchPlaceholder,
    searchAriaLabel: overrides.searchAriaLabel ?? DEFAULT_DATA_SHEET_LABELS.searchAriaLabel,
    columnsButton: overrides.columnsButton ?? DEFAULT_DATA_SHEET_LABELS.columnsButton,
    resetLayout: overrides.resetLayout ?? DEFAULT_DATA_SHEET_LABELS.resetLayout,
    densityCompact: overrides.densityCompact ?? DEFAULT_DATA_SHEET_LABELS.densityCompact,
    densityComfortable: overrides.densityComfortable ?? DEFAULT_DATA_SHEET_LABELS.densityComfortable,
    densityToggleAriaLabel:
      overrides.densityToggleAriaLabel ?? DEFAULT_DATA_SHEET_LABELS.densityToggleAriaLabel,
    exportCsv: overrides.exportCsv ?? DEFAULT_DATA_SHEET_LABELS.exportCsv,
    copyTsv: overrides.copyTsv ?? DEFAULT_DATA_SHEET_LABELS.copyTsv,
    copiedTsv: overrides.copiedTsv ?? DEFAULT_DATA_SHEET_LABELS.copiedTsv,
    selectAllRows: overrides.selectAllRows ?? DEFAULT_DATA_SHEET_LABELS.selectAllRows,
    selectRow: overrides.selectRow ?? DEFAULT_DATA_SHEET_LABELS.selectRow,
    rowsSelected: overrides.rowsSelected ?? DEFAULT_DATA_SHEET_LABELS.rowsSelected,
    emptyTitle: overrides.emptyTitle ?? DEFAULT_DATA_SHEET_LABELS.emptyTitle,
    emptyDescription: overrides.emptyDescription ?? DEFAULT_DATA_SHEET_LABELS.emptyDescription,
    noMatchingRows: overrides.noMatchingRows ?? DEFAULT_DATA_SHEET_LABELS.noMatchingRows,
    totalsLabel: overrides.totalsLabel ?? DEFAULT_DATA_SHEET_LABELS.totalsLabel,
    resizeColumnAriaLabel:
      overrides.resizeColumnAriaLabel ?? DEFAULT_DATA_SHEET_LABELS.resizeColumnAriaLabel,
    gridAriaLabel: overrides.gridAriaLabel ?? DEFAULT_DATA_SHEET_LABELS.gridAriaLabel,
  };
}

export interface DataSheetColumnMeta<TData = unknown> {
  /** Pins column to the left on `sm:+` viewports (auto-unpinned on `< sm` mobile). */
  pinned?: "left" | undefined;
  /** Horizontal cell alignment (default: `"left"`). */
  align?: "left" | "right" | "center" | undefined;
  /** Marks cells in this column as inline-editable via keyboard `F2` / `Enter`. */
  editable?: boolean | undefined;
  /** Plain export value extractor used for CSV/TSV export & range copy. */
  exportValue?: ((row: TData) => unknown) | undefined;
  /** Header label fallback for CSV/TSV export & column visibility menu. */
  exportHeader?: string | undefined;
  /** Optional sticky totals footer cell renderer or static node. */
  footerValue?: React.ReactNode | ((rows: readonly TData[]) => React.ReactNode) | undefined;
}

export interface SheetPersistedState {
  columnSizing: ColumnSizingState;
  columnVisibility: VisibilityState;
  density: SheetDensity;
}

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
  /** Initial sorting state. */
  initialSorting?: SortingState | undefined;
  /** Show search filter input in toolbar (default: `true`). */
  enableSearch?: boolean | undefined;
  /** Show CSV/TSV export buttons in toolbar (default: `true`). */
  enableExport?: boolean | undefined;
  /** Default filename used when exporting CSV (default: `"sheet-export.csv"`). */
  exportFilename?: string | undefined;
  /** Enable column visibility menu in toolbar (default: `true`). */
  enableColumnVisibility?: boolean | undefined;
  /** Enable drag-to-resize column headers (default: `true`). */
  enableColumnResizing?: boolean | undefined;
  /** Enable row selection checkboxes and Spacebar toggling (default: `false`). */
  enableRowSelection?: boolean | undefined;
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
