"use client";

import * as React from "react";
import {
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
  type Column,
  type ColumnDef,
  type RowSelectionState,
  type SortingState,
} from "@tanstack/react-table";
import { copyTextSafe } from "@abeta.dev/core/utils";
import { cn } from "../lib/utils";
import { SheetCheckbox } from "./sheet-checkbox";
import {
  copySheetTsv,
  exportSheetCsv,
  formatSelectionTsv,
  type SheetExportColumn,
} from "./sheet-export";
import { SheetGrid } from "./sheet-grid";
import { SheetToolbar } from "./sheet-toolbar";
import {
  resolveDataSheetLabels,
  type DataSheetColumnMeta,
  type DataSheetProps,
  type ResolvedDataSheetLabels,
  type SheetCellCoord,
  type SheetSelectionRange,
} from "./types";
import { useSheetKeyboard } from "./use-sheet-keyboard";
import { useSheetState } from "./use-sheet-state";

const SELECT_COLUMN_ID = "__sheet_select__";

function buildSelectionColumn<TData>(
  labels: ResolvedDataSheetLabels
): ColumnDef<TData, unknown> {
  return {
    id: SELECT_COLUMN_ID,
    size: 48,
    minSize: 44,
    maxSize: 56,
    enableSorting: false,
    enableHiding: false,
    enableResizing: false,
    meta: { pinned: "left", align: "center" } satisfies DataSheetColumnMeta<TData>,
    header: ({ table }) => (
      <SheetCheckbox
        checked={table.getIsAllRowsSelected()}
        indeterminate={table.getIsSomeRowsSelected()}
        onCheckedChange={(checked) => table.toggleAllRowsSelected(checked)}
        ariaLabel={labels.selectAllRows}
      />
    ),
    cell: ({ row }) => (
      <SheetCheckbox
        checked={row.getIsSelected()}
        indeterminate={row.getIsSomeSelected()}
        onCheckedChange={(checked) => row.toggleSelected(checked)}
        ariaLabel={labels.selectRow(row.index)}
      />
    ),
  };
}

function readRowValue<TData>(row: TData, columnId: string): unknown {
  if (row !== null && typeof row === "object") {
    const desc = Object.getOwnPropertyDescriptor(row, columnId);
    if (desc !== undefined) return desc.value;
  }
  return undefined;
}

function toExportColumns<TData>(
  columns: ReadonlyArray<Column<TData, unknown>>
): SheetExportColumn<TData>[] {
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
        getValue: (row: TData) =>
          meta?.exportValue ? meta.exportValue(row) : readRowValue(row, col.id),
      };
    });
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

/**
 * Interactive Excel-like data sheet powered by optional `@tanstack/react-table` v8.
 *
 * Supports frozen left columns (auto-unpinned `< sm`), override-only persisted column
 * resizing & visibility, density toggle (`compact` | `comfortable`), sticky totals footer,
 * keyboard grid navigation (`Arrow*`, `Home`/`End`, `F2`/`Enter`, `Space`, `Ctrl/Cmd+C`),
 * `Shift+Click` range selection, IME-safe inline cell editing, and CWE-1236-safe TSV/CSV export.
 */
export function DataSheet<TData>({
  columns,
  data,
  getRowId,
  readOnly = false,
  storageKey,
  storageAdapter,
  defaultDensity = "comfortable",
  initialSorting = [],
  enableSearch = true,
  enableExport = true,
  exportFilename = "sheet-export.csv",
  enableColumnVisibility = true,
  enableColumnResizing = true,
  enableRowSelection = false,
  rowSelection: controlledSelection,
  onRowSelectionChange,
  bulkActions,
  toolbarEnd,
  caption,
  labels: labelOverrides,
  onCopyTsv,
  onExportCsv,
  maxHeightClassName = "max-h-[70vh]",
  className,
}: DataSheetProps<TData>) {
  const labels = React.useMemo(
    () => resolveDataSheetLabels(labelOverrides),
    [labelOverrides]
  );
  const sheetState = useSheetState({ storageKey, storageAdapter, defaultDensity });
  const [sorting, setSorting] = React.useState<SortingState>(initialSorting);
  const [globalFilter, setGlobalFilter] = React.useState("");
  const [selectionState, setSelection] = useControlledRowSelection(controlledSelection, onRowSelectionChange);
  const [copiedFeedback, flashCopied] = useTransientCopiedFlag();
  const cellRefs = React.useRef<Map<string, HTMLTableCellElement>>(new Map());

  const effectiveColumns = React.useMemo<ColumnDef<TData, unknown>[]>(
    () => (enableRowSelection ? [buildSelectionColumn<TData>(labels), ...columns] : columns),
    [columns, enableRowSelection, labels]
  );

  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Table v8 hook intentionally returns mutable table methods
  const table = useReactTable({
    data,
    columns: effectiveColumns,
    ...(getRowId ? { getRowId } : {}),
    state: {
      sorting,
      globalFilter,
      columnSizing: sheetState.columnSizing,
      columnVisibility: sheetState.columnVisibility,
      rowSelection: selectionState,
    },
    columnResizeMode: "onChange",
    enableColumnResizing,
    enableRowSelection,
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnSizingChange: sheetState.onColumnSizingChange,
    onColumnVisibilityChange: sheetState.onColumnVisibilityChange,
    onRowSelectionChange: setSelection,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });

  const rows = table.getRowModel().rows;
  const visibleColumns = table.getVisibleLeafColumns();

  const handleCopyRange = React.useCallback(
    (range: SheetSelectionRange) => {
      const matrix = rows.map((r) =>
        visibleColumns.map((col) => {
          const meta = col.columnDef.meta as DataSheetColumnMeta<TData> | undefined;
          return meta?.exportValue ? meta.exportValue(r.original) : readRowValue(r.original, col.id);
        })
      );
      const tsv = formatSelectionTsv(matrix, range);
      void copyTextSafe(tsv).then(() => flashCopied());
      onCopyTsv?.(tsv);
    },
    [flashCopied, onCopyTsv, rows, visibleColumns]
  );

  const handleStartEdit = React.useCallback(
    (coord: SheetCellCoord) => {
      if (readOnly) return;
      cellRefs.current.get(`${coord.row}:${coord.col}`)?.querySelector<HTMLButtonElement>('[data-sheet-edit-trigger="true"]')?.click();
    },
    [readOnly]
  );

  const keyboard = useSheetKeyboard({
    rowCount: rows.length,
    colCount: visibleColumns.length,
    onStartEdit: handleStartEdit,
    onToggleRowSelection: enableRowSelection ? (rowIdx) => rows.at(rowIdx)?.toggleSelected() : undefined,
    onCopyRange: handleCopyRange,
    onFocusCell: (coord) => cellRefs.current.get(`${coord.row}:${coord.col}`)?.focus(),
  });

  const exportCols = toExportColumns(visibleColumns);
  const selectedRows = table.getSelectedRowModel().rows.map((r) => r.original);
  const toggleableColumns = table.getAllLeafColumns().filter((c) => c.getCanHide() && c.id !== SELECT_COLUMN_ID);

  return (
    <div
      data-slot="data-sheet"
      data-readonly={readOnly ? "true" : "false"}
      className={cn("overflow-hidden rounded-lg border border-border bg-card shadow-xs", className)}
    >
      <SheetToolbar
        globalFilter={globalFilter}
        onGlobalFilterChange={setGlobalFilter}
        enableSearch={enableSearch}
        density={sheetState.density}
        onDensityChange={sheetState.setDensity}
        enableColumnVisibility={enableColumnVisibility}
        toggleableColumns={toggleableColumns}
        hasLayoutOverrides={sheetState.hasOverrides}
        onResetLayout={sheetState.resetLayout}
        enableExport={enableExport}
        onCopyTsv={() => {
          void copySheetTsv(rows.map((r) => r.original), exportCols).then(({ tsv }) => {
            flashCopied();
            onCopyTsv?.(tsv);
          });
        }}
        onExportCsv={() => {
          const { csv } = exportSheetCsv(exportFilename, rows.map((r) => r.original), exportCols);
          onExportCsv?.(csv);
        }}
        copiedFeedback={copiedFeedback}
        selectedCount={selectedRows.length}
        bulkActionsNode={bulkActions ? bulkActions(selectedRows) : null}
        toolbarEnd={toolbarEnd}
        labels={labels}
      />
      <SheetGrid
        table={table}
        density={sheetState.density}
        enableColumnResizing={enableColumnResizing}
        activeCell={keyboard.activeCell}
        isCellSelected={keyboard.isCellSelected}
        onCellClick={keyboard.handleCellClick}
        onCellKeyDown={keyboard.handleCellKeyDown}
        cellRefs={cellRefs}
        caption={caption}
        maxHeightClassName={maxHeightClassName}
        hasFilter={globalFilter.trim().length > 0}
        labels={labels}
      />
    </div>
  );
}
