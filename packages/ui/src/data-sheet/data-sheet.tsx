"use client";

import * as React from "react";
import {
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
  type Column,
  type ColumnDef,
  type Row,
  type RowSelectionState,
  type SortingState,
  type Table as TanStackTable,
  type VisibilityState,
} from "@tanstack/react-table";
import { copyTextSafe } from "@abeta.dev/core/utils";
import { cn } from "../lib/utils";
import { compareSortValues } from "./columns-adapter";
import { sanitizeSheetVisibility, SHEET_FORBIDDEN_KEYS } from "./prefs-storage";
import {
  copySheetTsv,
  exportSheetCsv,
  formatSelectionTsv,
  normalizeSelectionRange,
  type SheetExportColumn,
} from "./sheet-export";
import { SheetGrid } from "./sheet-grid";
import { SheetLoadMoreFooter } from "./sheet-load-more";
import {
  buildSelectionColumn,
  resolveSelectionProps,
  SelectionContext,
  useControlledRowSelection,
  useShiftRowCheckboxHandler,
  type SelectionContextValue,
} from "./sheet-selection";
import { SheetToolbar } from "./sheet-toolbar";
import {
  resolveDataSheetLabels,
  SELECT_COLUMN_ID,
  type DataSheetColumnMeta,
  type DataSheetProps,
  type SheetCellCoord,
  type SheetSelectionRange,
} from "./types";
import { useSheetKeyboard } from "./use-sheet-keyboard";
import { useSheetLoadMore } from "./use-sheet-load-more";
import { useSheetState } from "./use-sheet-state";

export { resolveSelectionProps };

function findGridCell(
  tableEl: HTMLTableElement | null,
  coord: SheetCellCoord
): HTMLTableCellElement | null {
  if (!tableEl) return null;
  return tableEl.querySelector<HTMLTableCellElement>(
    `td[data-row="${coord.row}"][data-col="${coord.col}"]`
  );
}

function readRowCellValue<TData>(row: Row<TData>, col: Column<TData, unknown>): unknown {
  const meta = col.columnDef.meta as DataSheetColumnMeta<TData> | undefined;
  if (meta?.exportValue) {
    return meta.exportValue(row.original);
  }
  const value = row.getValue(col.id);
  if (value !== undefined) return value;
  if (
    !col.accessorFn &&
    "accessorKey" in col.columnDef &&
    row.original !== null &&
    typeof row.original === "object"
  ) {
    const desc = Object.getOwnPropertyDescriptor(row.original, col.id);
    if (desc !== undefined) return desc.value;
  }
  return undefined;
}

function collectColumnDefaultVisibility<TData>(
  defs: ReadonlyArray<ColumnDef<TData, unknown>>,
  out: Map<string, boolean>
): void {
  for (const def of defs) {
    if ("columns" in def && Array.isArray(def.columns)) {
      collectColumnDefaultVisibility(def.columns as ReadonlyArray<ColumnDef<TData, unknown>>, out);
      continue;
    }
    const meta = def.meta as DataSheetColumnMeta<TData> | undefined;
    if (meta?.defaultVisible === undefined) continue;
    const accessorKey =
      "accessorKey" in def && typeof def.accessorKey === "string"
        ? def.accessorKey.replace(/\./g, "_")
        : undefined;
    const id = def.id ?? accessorKey;
    if (!id || id === SELECT_COLUMN_ID || SHEET_FORBIDDEN_KEYS.has(id)) continue;
    out.set(id, meta.defaultVisible);
  }
}

function resolveMergedDefaultVisibility<TData>(
  columns: ReadonlyArray<ColumnDef<TData, unknown>>,
  explicitDefaultVisibility: VisibilityState | undefined
): VisibilityState {
  const merged = new Map<string, boolean>();
  collectColumnDefaultVisibility(columns, merged);
  for (const [k, v] of Object.entries(sanitizeSheetVisibility(explicitDefaultVisibility))) {
    merged.set(k, v);
  }
  return Object.fromEntries(merged);
}

function normalizeSortValueColumn<TData>(
  def: ColumnDef<TData, unknown>
): ColumnDef<TData, unknown> {
  if ("columns" in def && Array.isArray(def.columns)) {
    return {
      ...def,
      columns: (def.columns as ReadonlyArray<ColumnDef<TData, unknown>>).map(
        normalizeSortValueColumn
      ),
    };
  }
  const meta = def.meta as DataSheetColumnMeta<TData> | undefined;
  const sortFn = meta?.sortValue;
  if (!sortFn || ("sortingFn" in def && def.sortingFn !== undefined)) {
    return def;
  }
  const hasAccessor =
    ("accessorKey" in def && def.accessorKey !== undefined) ||
    ("accessorFn" in def && def.accessorFn !== undefined);
  return {
    ...def,
    enableSorting: def.enableSorting ?? true,
    sortDescFirst: def.sortDescFirst ?? false,
    sortingFn: (rowA, rowB) => compareSortValues(sortFn(rowA.original), sortFn(rowB.original)),
    ...(hasAccessor ? {} : { accessorFn: () => undefined }),
  };
}

function toExportColumns<TData>(
  columns: ReadonlyArray<Column<TData, unknown>>
): SheetExportColumn<Row<TData>>[] {
  return columns
    .filter((col) => {
      if (col.id === SELECT_COLUMN_ID) return false;
      const meta = col.columnDef.meta as DataSheetColumnMeta<TData> | undefined;
      return meta?.excludeFromExport !== true;
    })
    .map((col) => {
      const meta = col.columnDef.meta as DataSheetColumnMeta<TData> | undefined;
      const header =
        meta?.exportHeader ??
        (typeof col.columnDef.header === "string" ? col.columnDef.header : col.id);
      const rawFooterExport = meta?.footerExport;
      let footerExport: SheetExportColumn<Row<TData>>["footerExport"];
      if (typeof rawFooterExport === "function") {
        footerExport = (exportRows: readonly Row<TData>[]) =>
          rawFooterExport(exportRows.map((r) => r.original));
      } else if (rawFooterExport !== undefined) {
        footerExport = rawFooterExport;
      }
      return {
        id: col.id,
        header,
        getValue: (row: Row<TData>) => readRowCellValue(row, col),
        ...(footerExport !== undefined ? { footerExport } : {}),
      };
    });
}

function buildSelectedRangeTsv<TData>(
  rows: ReadonlyArray<Row<TData>>,
  visibleColumns: ReadonlyArray<Column<TData, unknown>>,
  range: SheetSelectionRange
): string | null {
  const { minRow, maxRow, minCol, maxCol } = normalizeSelectionRange(range);
  const selectedCols = visibleColumns.slice(minCol, maxCol + 1).filter((col) => {
    if (col.id === SELECT_COLUMN_ID) return false;
    const meta = col.columnDef.meta as DataSheetColumnMeta<TData> | undefined;
    return meta?.excludeFromExport !== true;
  });
  if (selectedCols.length === 0) return null;

  const slicedRows = rows.slice(minRow, maxRow + 1);
  if (slicedRows.length === 0) return null;

  const matrix = slicedRows.map((r) => selectedCols.map((col) => readRowCellValue(r, col)));
  return formatSelectionTsv(matrix, {
    anchor: { row: 0, col: 0 },
    focus: { row: matrix.length - 1, col: selectedCols.length - 1 },
  });
}

function useTransientCopiedFlag(): [boolean, () => void] {
  const [copiedFeedback, setCopiedFeedback] = React.useState(false);
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const flash = React.useCallback(() => {
    setCopiedFeedback(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopiedFeedback(false), 1800);
  }, []);

  return [copiedFeedback, flash];
}

interface UseSheetIoOptions<TData> {
  rows: ReadonlyArray<Row<TData>>;
  exportRows: ReadonlyArray<Row<TData>>;
  visibleColumns: ReadonlyArray<Column<TData, unknown>>;
  exportFilename: string;
  readOnly: boolean;
  gridRef: React.RefObject<HTMLTableElement | null>;
  flashCopied: () => void;
  onCopyTsv?: ((tsv: string) => void) | undefined;
  onExportCsv?: ((csv: string) => void) | undefined;
}

function useSheetIoHandlers<TData>({
  rows,
  exportRows,
  visibleColumns,
  exportFilename,
  readOnly,
  gridRef,
  flashCopied,
  onCopyTsv,
  onExportCsv,
}: UseSheetIoOptions<TData>) {
  const exportCols = React.useMemo(() => toExportColumns(visibleColumns), [visibleColumns]);

  const handleCopyRange = React.useCallback(
    (range: SheetSelectionRange) => {
      const tsv = buildSelectedRangeTsv(rows, visibleColumns, range);
      if (tsv === null) return;
      void copyTextSafe(tsv).then((copied) => {
        if (copied) {
          flashCopied();
          onCopyTsv?.(tsv);
        }
      });
    },
    [flashCopied, onCopyTsv, rows, visibleColumns]
  );

  const handleCopyAllTsv = React.useCallback(() => {
    void copySheetTsv(exportRows, exportCols).then(({ tsv, copied }) => {
      if (copied) {
        flashCopied();
        onCopyTsv?.(tsv);
      }
    });
  }, [exportCols, exportRows, flashCopied, onCopyTsv]);

  const handleExportCsv = React.useCallback(() => {
    const { csv } = exportSheetCsv(exportFilename, exportRows, exportCols);
    onExportCsv?.(csv);
  }, [exportCols, exportFilename, exportRows, onExportCsv]);

  const handleStartEdit = React.useCallback(
    (coord: SheetCellCoord) => {
      if (readOnly) return;
      const col = visibleColumns.at(coord.col);
      const meta = col?.columnDef.meta as DataSheetColumnMeta<TData> | undefined;
      if (meta?.editable === false) return;
      findGridCell(gridRef.current, coord)
        ?.querySelector<HTMLButtonElement>('[data-sheet-edit-trigger="true"]')
        ?.click();
    },
    [gridRef, readOnly, visibleColumns]
  );

  return { handleCopyRange, handleCopyAllTsv, handleExportCsv, handleStartEdit };
}

function useSheetTableInstance<TData>(options: {
  data: TData[];
  columns: ColumnDef<TData, unknown>[];
  getRowId: DataSheetProps<TData>["getRowId"];
  enableColumnResizing: boolean;
  enableRowSelection: boolean;
  isRowSelectable: DataSheetProps<TData>["isRowSelectable"];
  sorting: SortingState;
  setSorting: React.Dispatch<React.SetStateAction<SortingState>>;
  globalFilter: string;
  setGlobalFilter: React.Dispatch<React.SetStateAction<string>>;
  sheetState: ReturnType<typeof useSheetState>;
  selectionState: RowSelectionState;
  setSelection: (updater: RowSelectionState | ((prev: RowSelectionState) => RowSelectionState)) => void;
}) {
  const effectiveColumns = React.useMemo<ColumnDef<TData, unknown>[]>(() => {
    const normalized = options.columns.map(normalizeSortValueColumn);
    return options.enableRowSelection ? [buildSelectionColumn<TData>(), ...normalized] : normalized;
  }, [options.columns, options.enableRowSelection]);

  const rowSelectionPredicate = React.useMemo<boolean | ((row: Row<TData>) => boolean)>(() => {
    if (!options.enableRowSelection) return false;
    const isSelectable = options.isRowSelectable;
    if (!isSelectable) return true;
    return (row: Row<TData>) => isSelectable(row.original);
  }, [options.enableRowSelection, options.isRowSelectable]);

  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Table v8 hook intentionally returns mutable table methods
  return useReactTable({
    data: options.data,
    columns: effectiveColumns,
    ...(options.getRowId ? { getRowId: options.getRowId } : {}),
    state: {
      sorting: options.sorting,
      globalFilter: options.globalFilter,
      columnSizing: options.sheetState.columnSizing,
      columnVisibility: options.sheetState.columnVisibility,
      rowSelection: options.selectionState,
    },
    columnResizeMode: "onChange",
    enableColumnResizing: options.enableColumnResizing,
    enableRowSelection: rowSelectionPredicate,
    onSortingChange: options.setSorting,
    onGlobalFilterChange: options.setGlobalFilter,
    onColumnSizingChange: options.sheetState.onColumnSizingChange,
    onColumnVisibilityChange: options.sheetState.onColumnVisibilityChange,
    onRowSelectionChange: options.setSelection,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });
}

function useDataSheetController<TData>(props: DataSheetProps<TData>) {
  const {
    columns,
    data,
    getRowId,
    readOnly = false,
    storageKey,
    storageAdapter,
    defaultDensity = "comfortable",
    defaultVisibility,
    initialSorting = [],
    exportFilename = "sheet-export.csv",
    enableColumnResizing = true,
    isRowSelectable,
    labels: labelOverrides,
    onCopyTsv,
    onExportCsv,
    loadMore,
    hasMore,
    isLoadingMore,
    onLoadMoreError,
  } = props;
  const sel = resolveSelectionProps(props);

  const labels = React.useMemo(() => resolveDataSheetLabels(labelOverrides), [labelOverrides]);
  const mergedDefaultVisibility = React.useMemo(
    () => resolveMergedDefaultVisibility(columns, defaultVisibility),
    [columns, defaultVisibility]
  );
  const sheetState = useSheetState({
    storageKey,
    storageAdapter,
    defaultDensity,
    defaultVisibility: mergedDefaultVisibility,
  });
  const [sorting, setSorting] = React.useState<SortingState>(initialSorting);
  const [globalFilter, setGlobalFilter] = React.useState("");
  const [selectionState, setSelection] = useControlledRowSelection(sel.value, sel.onChange);
  const [copiedFeedback, flashCopied] = useTransientCopiedFlag();
  const gridRef = React.useRef<HTMLTableElement | null>(null);
  const tableRef = React.useRef<TanStackTable<TData> | null>(null);

  const table = useSheetTableInstance({
    data,
    columns,
    getRowId,
    enableColumnResizing,
    enableRowSelection: sel.enabled,
    isRowSelectable,
    sorting,
    setSorting,
    globalFilter,
    setGlobalFilter,
    sheetState,
    selectionState,
    setSelection,
  });
  tableRef.current = table;

  const onRowCheckboxChange = useShiftRowCheckboxHandler(tableRef, setSelection);
  const selectionContextValue = React.useMemo<SelectionContextValue>(
    () => ({
      selectAllRows: labels.selectAllRows,
      selectRow: labels.selectRow,
      onRowCheckboxChange,
    }),
    [labels.selectAllRows, labels.selectRow, onRowCheckboxChange]
  );

  const rows = table.getRowModel().rows;
  const selectedRowModels = table.getSelectedRowModel().rows;
  const exportRows = selectedRowModels.length > 0 ? selectedRowModels : rows;
  const visibleColumns = table.getVisibleLeafColumns();
  const io = useSheetIoHandlers({
    rows,
    exportRows,
    visibleColumns,
    exportFilename,
    readOnly,
    gridRef,
    flashCopied,
    onCopyTsv,
    onExportCsv,
  });

  const handleFocusCell = React.useCallback((coord: SheetCellCoord) => {
    findGridCell(gridRef.current, coord)?.focus();
  }, []);

  const loadState = useSheetLoadMore({
    loadMore,
    hasMore,
    isLoadingMore,
    loadedCount: data.length,
    labels,
    onLoadMoreError,
  });

  const hasFilter = globalFilter.trim().length > 0;
  const keyboard = useSheetKeyboard({
    rowCount: rows.length,
    colCount: visibleColumns.length,
    onStartEdit: io.handleStartEdit,
    onToggleRowSelection: sel.enabled
      ? (rowIdx) => {
          const target = rows.at(rowIdx);
          if (target?.getCanSelect()) target.toggleSelected();
        }
      : undefined,
    onCopyRange: io.handleCopyRange,
    onFocusCell: handleFocusCell,
    onReachEnd: !hasFilter && loadState.canLoadMore ? loadState.trigger : undefined,
  });

  return {
    labels,
    selectionContextValue,
    sheetState,
    globalFilter,
    setGlobalFilter,
    hasFilter,
    copiedFeedback,
    gridRef,
    table,
    selectedRowModels,
    io,
    keyboard,
    loadState,
  };
}

/**
 * Interactive Excel-like data sheet powered by optional `@tanstack/react-table` v8.
 *
 * Supports frozen left columns (auto-unpinned `< sm`), override-only persisted column
 * resizing & visibility (`defaultVisibility` / `SheetColumn.defaultVisible`), optional
 * proportional `fillWidth` container scaling, density toggle (`compact` | `comfortable`),
 * sticky totals footer, keyboard grid navigation (`Arrow*`, `Home`/`End`, `F2`/`Enter`,
 * `Space`, `Ctrl/Cmd+C`), `Shift+Click` range & checkbox selection, async `loading` /
 * `error` / `empty` states, IME-safe inline cell editing, and CWE-1236-safe TSV/CSV export.
 */
export function DataSheet<TData>(props: DataSheetProps<TData>) {
  const {
    readOnly = false,
    enableSearch = true,
    enableExport = true,
    enableColumnVisibility = true,
    enableColumnResizing = true,
    fillWidth = false,
    loading = false,
    skeletonRows,
    error,
    onRetry,
    empty,
    bulkActions,
    toolbarLeft,
    toolbarEnd,
    rowClassName,
    caption,
    maxHeightClassName = "max-h-[70vh]",
    className,
    getRowTone,
    hasMore = false,
    loadMore,
  } = props;

  const ctrl = useDataSheetController(props);
  const selectedRows = ctrl.selectedRowModels.map((r) => r.original);
  const toggleableColumns = ctrl.table
    .getAllLeafColumns()
    .filter((c) => c.getCanHide() && c.id !== SELECT_COLUMN_ID);
  const hasTopError =
    !loading &&
    error !== undefined &&
    error !== null &&
    error !== false &&
    (typeof error !== "string" || error.trim().length > 0);

  return (
    <div
      data-slot="data-sheet"
      data-readonly={readOnly ? "true" : "false"}
      className={cn("overflow-hidden rounded-lg border border-border bg-card shadow-xs", className)}
    >
      <SheetToolbar
        globalFilter={ctrl.globalFilter}
        onGlobalFilterChange={ctrl.setGlobalFilter}
        enableSearch={enableSearch}
        density={ctrl.sheetState.density}
        onDensityChange={ctrl.sheetState.setDensity}
        enableColumnVisibility={enableColumnVisibility}
        toggleableColumns={toggleableColumns}
        hasLayoutOverrides={ctrl.sheetState.hasOverrides}
        onResetLayout={ctrl.sheetState.resetLayout}
        enableExport={enableExport}
        onCopyTsv={ctrl.io.handleCopyAllTsv}
        onExportCsv={ctrl.io.handleExportCsv}
        copiedFeedback={ctrl.copiedFeedback}
        selectedCount={selectedRows.length}
        bulkActionsNode={bulkActions ? bulkActions(selectedRows) : null}
        toolbarLeft={toolbarLeft}
        toolbarEnd={toolbarEnd}
        labels={ctrl.labels}
      />
      <SelectionContext.Provider value={ctrl.selectionContextValue}>
        <SheetGrid
          table={ctrl.table}
          density={ctrl.sheetState.density}
          enableColumnResizing={enableColumnResizing}
          fillWidth={fillWidth}
          loading={loading}
          skeletonRows={skeletonRows}
          error={error}
          onRetry={onRetry}
          empty={empty}
          rowClassName={rowClassName}
          activeCell={ctrl.keyboard.activeCell}
          selectionRange={ctrl.keyboard.selectionRange}
          onCellClick={ctrl.keyboard.handleCellClick}
          onCellKeyDown={ctrl.keyboard.handleCellKeyDown}
          gridRef={ctrl.gridRef}
          caption={caption}
          maxHeightClassName={maxHeightClassName}
          hasFilter={ctrl.hasFilter}
          labels={ctrl.labels}
          getRowTone={getRowTone}
          busy={ctrl.loadState.busy}
        />
      </SelectionContext.Provider>
      <span role="status" aria-live="polite" className="sr-only">
        {loading ? ctrl.labels.loading : ""}
      </span>
      {loadMore ? (
        <SheetLoadMoreFooter
          busy={ctrl.loadState.busy}
          hasMore={hasMore && !loading && !hasTopError}
          showAllLoaded={ctrl.loadState.hasAppended && !hasMore && !loading && !hasTopError}
          errorMessage={ctrl.loadState.errorMessage}
          announcement={ctrl.loadState.announcement}
          onLoadMore={ctrl.loadState.trigger}
          labels={ctrl.labels}
        />
      ) : null}
    </div>
  );
}
