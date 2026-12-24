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

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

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
  const originalsCache = new WeakMap<readonly Row<TData>[], TData[]>();
  const resolveOriginals = (exportRows: readonly Row<TData>[]): TData[] => {
    const cached = originalsCache.get(exportRows);
    if (cached) return cached;
    const mapped = exportRows.map((r) => r.original);
    originalsCache.set(exportRows, mapped);
    return mapped;
  };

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
          rawFooterExport(resolveOriginals(exportRows));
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

function resolveOrderedSelectedRows<TData>(
  displayRows: ReadonlyArray<Row<TData>>,
  selectedCoreRows: ReadonlyArray<Row<TData>>
): Row<TData>[] {
  if (selectedCoreRows.length === 0) return [];
  const visibleSelected = displayRows.filter((row) => row.getIsSelected());
  if (visibleSelected.length === selectedCoreRows.length) {
    return visibleSelected;
  }
  const seenIds = new Set(visibleSelected.map((row) => row.id));
  const offFilterSelected = selectedCoreRows.filter((row) => !seenIds.has(row.id));
  return [...visibleSelected, ...offFilterSelected];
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

function useSheetSelectionBridge<TData>(
  table: TanStackTable<TData>,
  labels: ReturnType<typeof resolveDataSheetLabels>,
  setSelection: (updater: RowSelectionState | ((prev: RowSelectionState) => RowSelectionState)) => void
): {
  onRowCheckboxChange: (rowId: string, canSelect: boolean, checked: boolean, shiftKey: boolean) => void;
  selectionContextValue: SelectionContextValue;
} {
  const tableRef = React.useRef<TanStackTable<TData> | null>(table);
  useIsomorphicLayoutEffect(() => {
    tableRef.current = table;
  }, [table]);

  const onRowCheckboxChange = useShiftRowCheckboxHandler(tableRef, setSelection);
  const selectionContextValue = React.useMemo<SelectionContextValue>(
    () => ({
      selectAllRows: labels.selectAllRows,
      selectRow: labels.selectRow,
      onRowCheckboxChange,
    }),
    [labels.selectAllRows, labels.selectRow, onRowCheckboxChange]
  );

  return { onRowCheckboxChange, selectionContextValue };
}

function useSheetKeyboardBridge<TData>(options: {
  rows: ReadonlyArray<Row<TData>>;
  colCount: number;
  selectionEnabled: boolean;
  onRowCheckboxChange: (rowId: string, canSelect: boolean, checked: boolean, shiftKey: boolean) => void;
  onStartEdit: (coord: SheetCellCoord) => void;
  onCopyRange: (range: SheetSelectionRange) => void;
  gridRef: React.RefObject<HTMLTableElement | null>;
  canAutoLoadMore: boolean;
  triggerLoadMore: () => void;
}) {
  const {
    rows,
    colCount,
    selectionEnabled,
    onRowCheckboxChange,
    onStartEdit,
    onCopyRange,
    gridRef,
    canAutoLoadMore,
    triggerLoadMore,
  } = options;
  const handleFocusCell = React.useCallback(
    (coord: SheetCellCoord) => {
      findGridCell(gridRef.current, coord)?.focus();
    },
    [gridRef]
  );

  return useSheetKeyboard({
    rowCount: rows.length,
    colCount,
    onStartEdit,
    onToggleRowSelection: selectionEnabled
      ? (rowIdx, shiftKey) => {
          const target = rows.at(rowIdx);
          if (!target) return;
          onRowCheckboxChange(
            target.id,
            target.getCanSelect(),
            !target.getIsSelected(),
            Boolean(shiftKey)
          );
        }
      : undefined,
    onCopyRange,
    onFocusCell: handleFocusCell,
    onReachEnd: canAutoLoadMore ? triggerLoadMore : undefined,
  });
}

function useDataSheetController<TData>(props: DataSheetProps<TData>) {
  const sel = resolveSelectionProps(props);
  const labels = React.useMemo(() => resolveDataSheetLabels(props.labels), [props.labels]);
  const mergedDefaultVisibility = React.useMemo(
    () => resolveMergedDefaultVisibility(props.columns, props.defaultVisibility),
    [props.columns, props.defaultVisibility]
  );
  const sheetState = useSheetState({
    storageKey: props.storageKey,
    storageAdapter: props.storageAdapter,
    defaultDensity: props.defaultDensity ?? "comfortable",
    defaultVisibility: mergedDefaultVisibility,
  });
  const [sorting, setSorting] = React.useState<SortingState>(props.initialSorting ?? []);
  const [globalFilter, setGlobalFilter] = React.useState("");
  const [selectionState, setSelection] = useControlledRowSelection(sel.value, sel.onChange);
  const [copiedFeedback, flashCopied] = useTransientCopiedFlag();
  const gridRef = React.useRef<HTMLTableElement | null>(null);

  const table = useSheetTableInstance({
    data: props.data,
    columns: props.columns,
    getRowId: props.getRowId,
    enableColumnResizing: props.enableColumnResizing ?? true,
    enableRowSelection: sel.enabled,
    isRowSelectable: props.isRowSelectable,
    sorting,
    setSorting,
    globalFilter,
    setGlobalFilter,
    sheetState,
    selectionState,
    setSelection,
  });
  const { onRowCheckboxChange, selectionContextValue } = useSheetSelectionBridge(
    table,
    labels,
    setSelection
  );
  const rows = table.getRowModel().rows;
  const selectedRowModels = resolveOrderedSelectedRows(rows, table.getSelectedRowModel().rows);
  const exportRows = selectedRowModels.length > 0 ? selectedRowModels : rows;
  const visibleColumns = table.getVisibleLeafColumns();
  const io = useSheetIoHandlers({
    rows,
    exportRows,
    visibleColumns,
    exportFilename: props.exportFilename ?? "sheet-export.csv",
    readOnly: props.readOnly ?? false,
    gridRef,
    flashCopied,
    onCopyTsv: props.onCopyTsv,
    onExportCsv: props.onExportCsv,
  });
  const loadState = useSheetLoadMore({
    loadMore: props.loadMore,
    hasMore: props.hasMore,
    isLoadingMore: props.isLoadingMore,
    loadedCount: props.data.length,
    labels,
    onLoadMoreError: props.onLoadMoreError,
  });
  const hasFilter = globalFilter.trim().length > 0;
  const keyboard = useSheetKeyboardBridge({
    rows,
    colCount: visibleColumns.length,
    selectionEnabled: sel.enabled,
    onRowCheckboxChange,
    onStartEdit: io.handleStartEdit,
    onCopyRange: io.handleCopyRange,
    gridRef,
    canAutoLoadMore: !hasFilter && loadState.canLoadMore,
    triggerLoadMore: loadState.trigger,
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

function hasTopErrorState(loading: boolean, error: DataSheetProps<unknown>["error"]): boolean {
  return (
    !loading &&
    error !== undefined &&
    error !== null &&
    error !== false &&
    (typeof error !== "string" || error.trim().length > 0)
  );
}

/**
 * Interactive Excel-like data sheet powered by optional `@tanstack/react-table` v8.
 *
 * Supports frozen left columns (auto-unpinned `< sm`), override-only persisted column
 * resizing & visibility (`defaultVisibility` / `SheetColumn.defaultVisible`), optional
 * proportional `fillWidth` container scaling, density toggle (`compact` | `comfortable`),
 * sticky totals footer, keyboard grid navigation (`Arrow*`, `Home`/`End`, `F2`/`Enter`,
 * `Space`/`Shift+Space`, `Ctrl/Cmd+C`), `Shift+Click` range & checkbox selection, async
 * `loading` / `error` / `empty` states, IME-safe inline cell editing, and CWE-1236-safe TSV/CSV export.
 */
export function DataSheet<TData>(props: DataSheetProps<TData>) {
  const {
    readOnly = false,
    enableSearch = true,
    enableExport = true,
    enableCopy,
    enableDensityToggle = true,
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
  const showFooterIdle = !loading && !hasTopErrorState(loading, error);

  return (
    <div
      data-slot="data-sheet"
      data-readonly={readOnly ? "true" : "false"}
      className={cn(
        "rounded-lg border border-border bg-card shadow-xs [&>[data-slot=sheet-grid-scroll]:last-child]:rounded-b-lg",
        className
      )}
    >
      <SheetToolbar
        globalFilter={ctrl.globalFilter}
        onGlobalFilterChange={ctrl.setGlobalFilter}
        enableSearch={enableSearch}
        enableDensityToggle={enableDensityToggle}
        density={ctrl.sheetState.density}
        onDensityChange={ctrl.sheetState.setDensity}
        enableColumnVisibility={enableColumnVisibility}
        toggleableColumns={toggleableColumns}
        hasLayoutOverrides={ctrl.sheetState.hasOverrides}
        onResetLayout={ctrl.sheetState.resetLayout}
        enableExport={enableExport}
        enableCopy={enableCopy ?? enableExport}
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
          hasMore={hasMore && showFooterIdle}
          showAllLoaded={ctrl.loadState.hasAppended && !hasMore && showFooterIdle}
          errorMessage={ctrl.loadState.errorMessage}
          announcement={ctrl.loadState.announcement}
          onLoadMore={ctrl.loadState.trigger}
          labels={ctrl.labels}
        />
      ) : null}
    </div>
  );
}
