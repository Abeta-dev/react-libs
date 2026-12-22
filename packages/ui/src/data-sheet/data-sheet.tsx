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
} from "@tanstack/react-table";
import { copyTextSafe } from "@abeta.dev/core/utils";
import { cn } from "../lib/utils";
import { SheetCheckbox } from "./sheet-checkbox";
import {
  copySheetTsv,
  exportSheetCsv,
  formatSelectionTsv,
  normalizeSelectionRange,
  type SheetExportColumn,
} from "./sheet-export";
import { SheetGrid } from "./sheet-grid";
import { SheetLoadMoreFooter } from "./sheet-load-more";
import { SheetToolbar } from "./sheet-toolbar";
import {
  DEFAULT_DATA_SHEET_LABELS,
  resolveDataSheetLabels,
  SELECT_COLUMN_ID,
  type DataSheetColumnMeta,
  type DataSheetProps,
  type DataSheetSelection,
  type ResolvedDataSheetLabels,
  type SheetCellCoord,
  type SheetSelectionRange,
} from "./types";
import { useSheetKeyboard } from "./use-sheet-keyboard";
import { useSheetLoadMore } from "./use-sheet-load-more";
import { useSheetState } from "./use-sheet-state";

type SelectionCheckboxLabels = Pick<ResolvedDataSheetLabels, "selectAllRows" | "selectRow">;

const SelectionLabelsContext = React.createContext<SelectionCheckboxLabels>({
  selectAllRows: DEFAULT_DATA_SHEET_LABELS.selectAllRows,
  selectRow: DEFAULT_DATA_SHEET_LABELS.selectRow,
});

function SelectionHeaderCheckbox<TData>({ table }: { table: TanStackTable<TData> }) {
  const { selectAllRows } = React.useContext(SelectionLabelsContext);
  return (
    <SheetCheckbox
      checked={table.getIsAllRowsSelected()}
      indeterminate={table.getIsSomeRowsSelected()}
      onCheckedChange={(checked) => table.toggleAllRowsSelected(checked)}
      ariaLabel={selectAllRows}
    />
  );
}

function SelectionRowCheckbox<TData>({ row }: { row: Row<TData> }) {
  const { selectRow } = React.useContext(SelectionLabelsContext);
  return (
    <SheetCheckbox
      checked={row.getIsSelected()}
      indeterminate={row.getIsSomeSelected()}
      onCheckedChange={(checked) => row.toggleSelected(checked)}
      ariaLabel={selectRow(row.index)}
    />
  );
}

function buildSelectionColumn<TData>(): ColumnDef<TData, unknown> {
  return {
    id: SELECT_COLUMN_ID,
    size: 48,
    minSize: 44,
    maxSize: 56,
    enableSorting: false,
    enableHiding: false,
    enableResizing: false,
    meta: { pinned: "left", align: "center" } satisfies DataSheetColumnMeta<TData>,
    header: ({ table }) => <SelectionHeaderCheckbox table={table} />,
    cell: ({ row }) => <SelectionRowCheckbox row={row} />,
  };
}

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

function toExportColumns<TData>(
  columns: ReadonlyArray<Column<TData, unknown>>
): SheetExportColumn<Row<TData>>[] {
  return columns
    .filter((col) => col.id !== SELECT_COLUMN_ID)
    .map((col) => {
      const meta = col.columnDef.meta as DataSheetColumnMeta<TData> | undefined;
      const header =
        meta?.exportHeader ??
        (typeof col.columnDef.header === "string" ? col.columnDef.header : col.id);
      return {
        id: col.id,
        header,
        getValue: (row: Row<TData>) => readRowCellValue(row, col),
      };
    });
}

function buildSelectedRangeTsv<TData>(
  rows: ReadonlyArray<Row<TData>>,
  visibleColumns: ReadonlyArray<Column<TData, unknown>>,
  range: SheetSelectionRange
): string | null {
  const { minRow, maxRow, minCol, maxCol } = normalizeSelectionRange(range);
  const selectedCols = visibleColumns
    .slice(minCol, maxCol + 1)
    .filter((col) => col.id !== SELECT_COLUMN_ID);
  if (selectedCols.length === 0) return null;

  const slicedRows = rows.slice(minRow, maxRow + 1);
  if (slicedRows.length === 0) return null;

  const matrix = slicedRows.map((r) => selectedCols.map((col) => readRowCellValue(r, col)));
  return formatSelectionTsv(matrix, {
    anchor: { row: 0, col: 0 },
    focus: { row: matrix.length - 1, col: selectedCols.length - 1 },
  });
}

/** Pure: resolves the `selection` shorthand against the explicit legacy props (explicit wins). */
export function resolveSelectionProps(
  props: Pick<DataSheetProps<unknown>, "selection" | "enableRowSelection" | "rowSelection" | "onRowSelectionChange">
): {
  enabled: boolean;
  value: RowSelectionState | undefined;
  onChange: ((next: RowSelectionState) => void) | undefined;
} {
  const shorthand: DataSheetSelection | null | undefined = props.selection;
  const obj = typeof shorthand === "object" && shorthand !== null ? shorthand : undefined;
  return {
    enabled: props.enableRowSelection ?? (shorthand === true || obj !== undefined),
    value: props.rowSelection ?? obj?.value,
    onChange: props.onRowSelectionChange ?? obj?.onChange,
  };
}

function useControlledRowSelection(
  controlledSelection: RowSelectionState | undefined,
  onRowSelectionChange: ((next: RowSelectionState) => void) | undefined
): [RowSelectionState, (updater: RowSelectionState | ((prev: RowSelectionState) => RowSelectionState)) => void] {
  const [internalSelection, setInternalSelection] = React.useState<RowSelectionState>({});
  const selectionState = controlledSelection ?? internalSelection;
  const setSelection = React.useCallback(
    (updater: RowSelectionState | ((prev: RowSelectionState) => RowSelectionState)) => {
      const next = typeof updater === "function" ? updater(selectionState) : updater;
      if (controlledSelection === undefined) setInternalSelection(next);
      onRowSelectionChange?.(next);
    },
    [controlledSelection, onRowSelectionChange, selectionState]
  );
  return [selectionState, setSelection];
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
    void copySheetTsv(rows, exportCols).then(({ tsv, copied }) => {
      if (copied) {
        flashCopied();
        onCopyTsv?.(tsv);
      }
    });
  }, [exportCols, flashCopied, onCopyTsv, rows]);

  const handleExportCsv = React.useCallback(() => {
    const { csv } = exportSheetCsv(exportFilename, rows, exportCols);
    onExportCsv?.(csv);
  }, [exportCols, exportFilename, onExportCsv, rows]);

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
  sorting: SortingState;
  setSorting: React.Dispatch<React.SetStateAction<SortingState>>;
  globalFilter: string;
  setGlobalFilter: React.Dispatch<React.SetStateAction<string>>;
  sheetState: ReturnType<typeof useSheetState>;
  selectionState: RowSelectionState;
  setSelection: (updater: RowSelectionState | ((prev: RowSelectionState) => RowSelectionState)) => void;
}) {
  const effectiveColumns = React.useMemo<ColumnDef<TData, unknown>[]>(
    () => (options.enableRowSelection ? [buildSelectionColumn<TData>(), ...options.columns] : options.columns),
    [options.columns, options.enableRowSelection]
  );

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
    enableRowSelection: options.enableRowSelection,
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
    initialSorting = [],
    exportFilename = "sheet-export.csv",
    enableColumnResizing = true,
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
  const selectionLabels = React.useMemo<SelectionCheckboxLabels>(
    () => ({ selectAllRows: labels.selectAllRows, selectRow: labels.selectRow }),
    [labels.selectAllRows, labels.selectRow]
  );
  const sheetState = useSheetState({ storageKey, storageAdapter, defaultDensity });
  const [sorting, setSorting] = React.useState<SortingState>(initialSorting);
  const [globalFilter, setGlobalFilter] = React.useState("");
  const [selectionState, setSelection] = useControlledRowSelection(sel.value, sel.onChange);
  const [copiedFeedback, flashCopied] = useTransientCopiedFlag();
  const gridRef = React.useRef<HTMLTableElement | null>(null);

  const table = useSheetTableInstance({
    data,
    columns,
    getRowId,
    enableColumnResizing,
    enableRowSelection: sel.enabled,
    sorting,
    setSorting,
    globalFilter,
    setGlobalFilter,
    sheetState,
    selectionState,
    setSelection,
  });

  const rows = table.getRowModel().rows;
  const visibleColumns = table.getVisibleLeafColumns();
  const io = useSheetIoHandlers({
    rows,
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
    onToggleRowSelection: sel.enabled ? (rowIdx) => rows.at(rowIdx)?.toggleSelected() : undefined,
    onCopyRange: io.handleCopyRange,
    onFocusCell: handleFocusCell,
    onReachEnd: !hasFilter && loadState.canLoadMore ? loadState.trigger : undefined,
  });

  return { labels, selectionLabels, sheetState, globalFilter, setGlobalFilter, hasFilter, copiedFeedback, gridRef, table, io, keyboard, loadState };
}

/**
 * Interactive Excel-like data sheet powered by optional `@tanstack/react-table` v8.
 *
 * Supports frozen left columns (auto-unpinned `< sm`), override-only persisted column
 * resizing & visibility, density toggle (`compact` | `comfortable`), sticky totals footer,
 * keyboard grid navigation (`Arrow*`, `Home`/`End`, `F2`/`Enter`, `Space`, `Ctrl/Cmd+C`),
 * `Shift+Click` range selection, IME-safe inline cell editing, and CWE-1236-safe TSV/CSV export.
 */
export function DataSheet<TData>(props: DataSheetProps<TData>) {
  const {
    readOnly = false,
    enableSearch = true,
    enableExport = true,
    enableColumnVisibility = true,
    enableColumnResizing = true,
    bulkActions,
    toolbarEnd,
    caption,
    maxHeightClassName = "max-h-[70vh]",
    className,
    getRowTone,
    hasMore = false,
    loadMore,
  } = props;

  const ctrl = useDataSheetController(props);
  const selectedRows = ctrl.table.getSelectedRowModel().rows.map((r) => r.original);
  const toggleableColumns = ctrl.table
    .getAllLeafColumns()
    .filter((c) => c.getCanHide() && c.id !== SELECT_COLUMN_ID);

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
        toolbarEnd={toolbarEnd}
        labels={ctrl.labels}
      />
      <SelectionLabelsContext.Provider value={ctrl.selectionLabels}>
        <SheetGrid
          table={ctrl.table}
          density={ctrl.sheetState.density}
          enableColumnResizing={enableColumnResizing}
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
      </SelectionLabelsContext.Provider>
      {loadMore ? (
        <SheetLoadMoreFooter
          busy={ctrl.loadState.busy}
          hasMore={hasMore}
          showAllLoaded={ctrl.loadState.hasAppended && !hasMore}
          errorMessage={ctrl.loadState.errorMessage}
          announcement={ctrl.loadState.announcement}
          onLoadMore={ctrl.loadState.trigger}
          labels={ctrl.labels}
        />
      ) : null}
    </div>
  );
}
