"use client";

import * as React from "react";
import {
  flexRender,
  type Column,
  type ColumnSizingState,
  type Header,
  type Row,
  type Table as TanStackTable,
  type VisibilityState,
} from "@tanstack/react-table";
import { ChevronDown, ChevronUp, ChevronsUpDown } from "lucide-react";
import { cn } from "../lib/utils";
import { SheetCellActiveContext } from "./cell-active-context";
import { normalizeSelectionRange } from "./sheet-export";
import {
  getColumnAlignClass,
  resolveColumnWidth,
  resolveSheetGridMetrics,
  SheetEmptyRow,
  SheetErrorRow,
  SheetSkeletonRows,
  SheetTotalsFooter,
} from "./sheet-grid-states";
import {
  SELECT_COLUMN_ID,
  type DataSheetColumnMeta,
  type DataSheetError,
  type DataSheetRowTone,
  type ResolvedDataSheetLabels,
  type SheetCellCoord,
  type SheetDensity,
  type SheetSelectionRange,
} from "./types";
import { computeFilledColumnWidths, useSheetContainerWidth } from "./use-sheet-fill-width";

export interface SheetGridProps<TData> {
  table: TanStackTable<TData>;
  density: SheetDensity;
  enableColumnResizing: boolean;
  activeCell: SheetCellCoord | null;
  selectionRange?: SheetSelectionRange | null | undefined;
  isCellSelected?: ((coord: SheetCellCoord) => boolean) | undefined;
  onCellClick: (coord: SheetCellCoord, event: React.MouseEvent) => void;
  onCellKeyDown: (coord: SheetCellCoord, event: React.KeyboardEvent) => void;
  gridRef?: React.RefObject<HTMLTableElement | null> | undefined;
  caption?: string | undefined;
  maxHeightClassName: string;
  hasFilter: boolean;
  labels: ResolvedDataSheetLabels;
  /** Maps a row to a tone (full-row tint + opaque desktop pinned compositing + border-style cue + screen-reader text; never color alone). */
  getRowTone?: ((row: TData, index: number) => DataSheetRowTone | undefined) | undefined;
  /** Marks the grid `aria-busy` while rows are being appended. */
  busy?: boolean | undefined;
  /** Proportionally scales non-resized columns to fill wide container widths. */
  fillWidth?: boolean | undefined;
  /** Renders skeleton placeholder rows while initial data is loading. */
  loading?: boolean | undefined;
  /** Number of skeleton placeholder rows when `loading` is `true` (default: `5`). */
  skeletonRows?: number | undefined;
  /** Error message or node rendered inside the grid with `role="alert"`. */
  error?: DataSheetError | undefined;
  /** Optional retry callback rendered as a button alongside `error`. */
  onRetry?: (() => void) | undefined;
  /** Custom empty-state content rendered when `data` is empty and no search filter is active. */
  empty?: React.ReactNode | undefined;
  /** Additional class name (or per-row callback) applied to body `<tr>` elements. */
  rowClassName?: string | ((row: TData, index: number) => string | undefined) | undefined;
}

const TONE_BORDER_CLASS = new Map<DataSheetRowTone, string>([
  ["success", "border-s-4 border-s-success [border-inline-start-style:solid]"],
  ["warning", "border-s-4 border-s-warning [border-inline-start-style:dashed]"],
  ["danger", "border-s-4 border-s-destructive [border-inline-start-style:double]"],
  ["info", "border-s-4 border-s-info [border-inline-start-style:dotted]"],
  ["accent", "border-s-4 border-s-primary [border-inline-start-style:ridge]"],
]);

const TONE_ROW_CLASS = new Map<DataSheetRowTone, string>([
  [
    "success",
    "bg-success/5 hover:bg-success/10 [--sheet-tone:var(--color-success)] [--sheet-tone-a:5%] [--sheet-tone-h:10%]",
  ],
  [
    "warning",
    "bg-warning/10 hover:bg-warning/12 [--sheet-tone:var(--color-warning)] [--sheet-tone-a:10%] [--sheet-tone-h:12%]",
  ],
  [
    "danger",
    "bg-destructive/5 hover:bg-destructive/10 [--sheet-tone:var(--color-destructive)] [--sheet-tone-a:5%] [--sheet-tone-h:10%]",
  ],
  [
    "info",
    "bg-info/5 hover:bg-info/10 [--sheet-tone:var(--color-info)] [--sheet-tone-a:5%] [--sheet-tone-h:10%]",
  ],
  [
    "accent",
    "bg-primary/5 hover:bg-primary/10 [--sheet-tone:var(--color-primary)] [--sheet-tone-a:5%] [--sheet-tone-h:10%]",
  ],
]);

const RANGE_BG_CLASS =
  "bg-[color-mix(in_oklab,var(--color-background),var(--color-primary)_10%)]";
const PINNED_RANGE_BG_CLASS =
  "sm:bg-[color-mix(in_oklab,var(--color-background),var(--color-primary)_10%)]";
const PINNED_TONE_BG_CLASS =
  "sm:bg-[color-mix(in_oklab,var(--color-background),var(--sheet-tone)_var(--sheet-tone-a))] sm:group-hover:bg-[color-mix(in_oklab,var(--color-background),var(--sheet-tone)_var(--sheet-tone-h))]";
const PINNED_SELECTED_TONE_BG_CLASS =
  "sm:bg-[color-mix(in_oklab,color-mix(in_oklab,var(--color-background),var(--sheet-tone)_var(--sheet-tone-a)),var(--color-primary)_5%)] sm:group-hover:bg-[color-mix(in_oklab,color-mix(in_oklab,var(--color-background),var(--sheet-tone)_var(--sheet-tone-h)),var(--color-primary)_5%)]";
const PINNED_SELECTED_BG_CLASS =
  "sm:bg-[color-mix(in_oklab,var(--color-background),var(--color-primary)_5%)] sm:group-hover:bg-[color-mix(in_oklab,var(--color-background),var(--color-primary)_10%)]";
const PINNED_DEFAULT_BG_CLASS =
  "sm:bg-background sm:group-hover:bg-[color-mix(in_oklab,var(--color-background),var(--color-muted)_40%)]";

function resolvePinnedBgClass(
  inRange: boolean,
  rowTone: DataSheetRowTone | undefined,
  isRowSelected: boolean
): string {
  if (inRange) return PINNED_RANGE_BG_CLASS;
  if (rowTone && isRowSelected) return PINNED_SELECTED_TONE_BG_CLASS;
  if (rowTone) return PINNED_TONE_BG_CLASS;
  if (isRowSelected) return PINNED_SELECTED_BG_CLASS;
  return PINNED_DEFAULT_BG_CLASS;
}

function resolveBodyRowClass(
  activeTone: DataSheetRowTone | undefined,
  isRowSelected: boolean
): string {
  if (activeTone) {
    return cn("group border-b border-border/70 transition-colors", TONE_ROW_CLASS.get(activeTone));
  }
  if (isRowSelected) {
    return "group border-b border-border/70 transition-colors bg-primary/5 hover:bg-primary/10";
  }
  return "group border-b border-border/70 transition-colors hover:bg-muted/40";
}

function resolveCellOverlayBg(
  inRange: boolean,
  rowTone: DataSheetRowTone | undefined,
  isRowSelected: boolean
): string | undefined {
  if (inRange) return RANGE_BG_CLASS;
  if (isRowSelected && rowTone) return "bg-primary/5";
  return undefined;
}

function computePinnedLeftOffsets<TData>(
  columns: ReadonlyArray<Column<TData, unknown>>,
  columnWidths: ReadonlyMap<string, number> | null
): Map<string, number> {
  const offsets = new Map<string, number>();
  let leftPx = 0;
  for (const col of columns) {
    const meta = col.columnDef.meta as DataSheetColumnMeta<TData> | undefined;
    if (meta?.pinned === "left") {
      offsets.set(col.id, leftPx);
      leftPx += resolveColumnWidth(col, columnWidths);
    }
  }
  return offsets;
}

function getHeaderAriaSort<TData>(
  header: Header<TData, unknown>
): "ascending" | "descending" | "none" | undefined {
  if (!header.column.getCanSort()) return undefined;
  const sorted = header.column.getIsSorted();
  if (sorted === "asc") return "ascending";
  if (sorted === "desc") return "descending";
  return "none";
}

function SheetSortIcon({ sorted }: { sorted: false | "asc" | "desc" }) {
  if (sorted === "asc") return <ChevronUp aria-hidden="true" className="h-3.5 w-3.5 text-primary" />;
  if (sorted === "desc") return <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-primary" />;
  return <ChevronsUpDown aria-hidden="true" className="h-3.5 w-3.5 opacity-40" />;
}

interface SheetHeaderRowProps<TData> {
  headers: Array<Header<TData, unknown>>;
  ariaRowIndex: number;
  pinnedOffsets: Map<string, number>;
  columnWidths: ReadonlyMap<string, number> | null;
  enableColumnResizing: boolean;
  cellPadClass: string;
  labels: ResolvedDataSheetLabels;
}

function SheetHeaderRow<TData>({
  headers,
  ariaRowIndex,
  pinnedOffsets,
  columnWidths,
  enableColumnResizing,
  cellPadClass,
  labels,
}: SheetHeaderRowProps<TData>) {
  return (
    <tr aria-rowindex={ariaRowIndex} className="border-b border-border bg-muted/95">
      {headers.map((header, colIndex) => {
        const meta = header.column.columnDef.meta as DataSheetColumnMeta<TData> | undefined;
        const pinnedLeft = pinnedOffsets.get(header.column.id);
        const canSort = header.column.getCanSort();
        const headerLabel =
          meta?.exportHeader ??
          (typeof header.column.columnDef.header === "string"
            ? header.column.columnDef.header
            : header.column.id);

        let headerContent: React.ReactNode = null;
        if (!header.isPlaceholder) {
          headerContent = canSort ? (
            <button
              type="button"
              onClick={header.column.getToggleSortingHandler()}
              className="inline-flex min-h-8 sm:min-h-6 items-center gap-1 font-semibold text-foreground/90 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded cursor-pointer"
            >
              <span>{flexRender(header.column.columnDef.header, header.getContext())}</span>
              <SheetSortIcon sorted={header.column.getIsSorted()} />
            </button>
          ) : (
            <span>{flexRender(header.column.columnDef.header, header.getContext())}</span>
          );
        }

        const headerStyle: React.CSSProperties & { "--sheet-pin"?: string } = {
          width: resolveColumnWidth(header.column, columnWidths),
          ...(pinnedLeft !== undefined ? { "--sheet-pin": `${pinnedLeft}px` } : {}),
        };

        return (
          <th
            key={header.id}
            scope="col"
            title={meta?.headerTitle}
            aria-colindex={colIndex + 1}
            aria-sort={getHeaderAriaSort(header)}
            data-pinned={pinnedLeft !== undefined ? "left" : undefined}
            style={headerStyle}
            className={cn(
              "relative select-none border-r border-border/60 last:border-r-0 font-semibold text-xs text-muted-foreground align-middle",
              cellPadClass,
              getColumnAlignClass(meta?.align),
              pinnedLeft !== undefined &&
                "sm:sticky sm:start-(--sheet-pin) sm:z-20 sm:bg-muted/95 sm:shadow-[1px_0_0_0] sm:shadow-border",
              meta?.headerClassName
            )}
          >
            {headerContent}
            {enableColumnResizing && header.column.getCanResize() ? (
              <button
                type="button"
                tabIndex={-1}
                aria-label={labels.resizeColumnAriaLabel(headerLabel)}
                onMouseDown={header.getResizeHandler()}
                onTouchStart={header.getResizeHandler()}
                onDoubleClick={() => header.column.resetSize()}
                className={cn(
                  "absolute end-0 top-0 h-full w-1.5 cursor-col-resize select-none touch-none bg-transparent hover:bg-primary/50",
                  header.column.getIsResizing() && "bg-primary"
                )}
              />
            ) : null}
          </th>
        );
      })}
    </tr>
  );
}

interface SheetBodyRowProps<TData> {
  row: Row<TData>;
  rowIndex: number;
  ariaRowIndex: number;
  isRowSelected: boolean;
  isDefaultFocusableRow: boolean;
  activeCol: number;
  selectedMinCol: number;
  selectedMaxCol: number;
  pinnedOffsets: Map<string, number>;
  columnWidths: ReadonlyMap<string, number> | null;
  columnSizing: ColumnSizingState;
  columnVisibility: VisibilityState;
  cellPadClass: string;
  tone?: DataSheetRowTone | undefined;
  toneLabel?: string | undefined;
  rowClassName?: string | undefined;
  onCellClick: (coord: SheetCellCoord, event: React.MouseEvent) => void;
  onCellKeyDown: (coord: SheetCellCoord, event: React.KeyboardEvent) => void;
}

function resolveBodyCellClass(options: {
  cellPadClass: string;
  align: DataSheetColumnMeta["align"];
  borderTone: DataSheetRowTone | undefined;
  rowTone: DataSheetRowTone | undefined;
  inRange: boolean;
  pinnedLeft: number | undefined;
  isRowSelected: boolean;
  isActive: boolean;
  cellClassName?: string | undefined;
}): string {
  const {
    cellPadClass,
    align,
    borderTone,
    rowTone,
    inRange,
    pinnedLeft,
    isRowSelected,
    isActive,
    cellClassName,
  } = options;
  return cn(
    "border-r border-border/40 last:border-r-0 align-middle text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
    cellPadClass,
    getColumnAlignClass(align),
    borderTone && TONE_BORDER_CLASS.get(borderTone),
    resolveCellOverlayBg(inRange, rowTone, isRowSelected),
    pinnedLeft !== undefined &&
      "sm:sticky sm:start-(--sheet-pin) sm:z-10 sm:shadow-[1px_0_0_0] sm:shadow-border",
    pinnedLeft !== undefined && resolvePinnedBgClass(inRange, rowTone, isRowSelected),
    isActive && "ring-2 ring-inset ring-primary",
    cellClassName
  );
}

function SheetBodyRowInner<TData>({
  row,
  rowIndex,
  ariaRowIndex,
  isRowSelected,
  isDefaultFocusableRow,
  activeCol,
  selectedMinCol,
  selectedMaxCol,
  pinnedOffsets,
  columnWidths,
  cellPadClass,
  tone,
  toneLabel,
  rowClassName,
  onCellClick,
  onCellKeyDown,
}: SheetBodyRowProps<TData>) {
  const cells = row.getVisibleCells();
  const activeTone = tone && tone !== "neutral" ? tone : undefined;
  const firstDataIdx = cells.findIndex((c) => c.column.id !== SELECT_COLUMN_ID);
  const toneAnnounceCol = firstDataIdx >= 0 ? firstDataIdx : 0;

  return (
    <tr
      aria-rowindex={ariaRowIndex}
      aria-selected={isRowSelected ? true : undefined}
      data-state={isRowSelected ? "selected" : undefined}
      data-tone={activeTone}
      className={cn(resolveBodyRowClass(activeTone, isRowSelected), rowClassName)}
    >
      {cells.map((cell, colIndex) => {
        const coord: SheetCellCoord = { row: rowIndex, col: colIndex };
        const meta = cell.column.columnDef.meta as DataSheetColumnMeta<TData> | undefined;
        const pinnedLeft = pinnedOffsets.get(cell.column.id);
        const isActive = activeCol === colIndex;
        const isDefaultFocusable = isDefaultFocusableRow && colIndex === 0;
        const inRange = selectedMinCol !== -1 && colIndex >= selectedMinCol && colIndex <= selectedMaxCol;
        const borderTone = colIndex === 0 ? activeTone : undefined;
        const showToneText = colIndex === toneAnnounceCol && Boolean(activeTone) && Boolean(toneLabel);

        return (
          <td
            key={cell.id}
            role="gridcell"
            aria-colindex={colIndex + 1}
            tabIndex={isActive || isDefaultFocusable ? 0 : -1}
            aria-selected={inRange ? true : undefined}
            data-row={rowIndex}
            data-col={colIndex}
            data-pinned={pinnedLeft !== undefined ? "left" : undefined}
            data-editable={meta?.editable ? "true" : undefined}
            data-selected={inRange ? "true" : undefined}
            onClick={(event) => onCellClick(coord, event)}
            onKeyDown={(event) => onCellKeyDown(coord, event)}
            style={
              {
                width: resolveColumnWidth(cell.column, columnWidths),
                ...(pinnedLeft !== undefined ? { "--sheet-pin": `${pinnedLeft}px` } : {}),
              } as React.CSSProperties
            }
            className={resolveBodyCellClass({
              cellPadClass,
              align: meta?.align,
              borderTone,
              rowTone: activeTone,
              inRange,
              pinnedLeft,
              isRowSelected,
              isActive,
              cellClassName: meta?.className,
            })}
          >
            {showToneText ? <span className="sr-only">{toneLabel}: </span> : null}
            <SheetCellActiveContext.Provider value={isActive}>
              {flexRender(cell.column.columnDef.cell, cell.getContext())}
            </SheetCellActiveContext.Provider>
          </td>
        );
      })}
    </tr>
  );
}

const SheetBodyRow = React.memo(SheetBodyRowInner) as typeof SheetBodyRowInner;

function resolveRowSelectedCols(
  rowIndex: number,
  colCount: number,
  normalizedRange: ReturnType<typeof normalizeSelectionRange> | null,
  isCellSelected: ((coord: SheetCellCoord) => boolean) | undefined
): [number, number] {
  if (normalizedRange) {
    return rowIndex >= normalizedRange.minRow && rowIndex <= normalizedRange.maxRow
      ? [normalizedRange.minCol, normalizedRange.maxCol]
      : [-1, -1];
  }
  if (!isCellSelected) return [-1, -1];
  let minCol = -1;
  let maxCol = -1;
  for (let colIdx = 0; colIdx < colCount; colIdx += 1) {
    if (isCellSelected({ row: rowIndex, col: colIdx })) {
      if (minCol === -1) minCol = colIdx;
      maxCol = colIdx;
    }
  }
  return [minCol, maxCol];
}

interface SheetBodySectionProps<TData> {
  rows: ReadonlyArray<Row<TData>>;
  visibleColumns: ReadonlyArray<Column<TData, unknown>>;
  headerRowCount: number;
  visibleColCount: number;
  hasActiveInGrid: boolean;
  activeCell: SheetCellCoord | null;
  normalizedRange: ReturnType<typeof normalizeSelectionRange> | null;
  isCellSelected: ((coord: SheetCellCoord) => boolean) | undefined;
  pinnedOffsets: Map<string, number>;
  columnWidths: ReadonlyMap<string, number> | null;
  columnSizing: ColumnSizingState;
  columnVisibility: VisibilityState;
  cellPadClass: string;
  hasFilter: boolean;
  loading: boolean;
  skeletonCount: number;
  hasError: boolean;
  error?: DataSheetError | undefined;
  onRetry?: (() => void) | undefined;
  empty?: React.ReactNode | undefined;
  labels: ResolvedDataSheetLabels;
  getRowTone?: ((row: TData, index: number) => DataSheetRowTone | undefined) | undefined;
  rowClassName?: string | ((row: TData, index: number) => string | undefined) | undefined;
  onCellClick: (coord: SheetCellCoord, event: React.MouseEvent) => void;
  onCellKeyDown: (coord: SheetCellCoord, event: React.KeyboardEvent) => void;
}

function SheetBodySection<TData>({
  rows,
  visibleColumns,
  headerRowCount,
  visibleColCount,
  hasActiveInGrid,
  activeCell,
  normalizedRange,
  isCellSelected,
  pinnedOffsets,
  columnWidths,
  columnSizing,
  columnVisibility,
  cellPadClass,
  hasFilter,
  loading,
  skeletonCount,
  hasError,
  error,
  onRetry,
  empty,
  labels,
  getRowTone,
  rowClassName,
  onCellClick,
  onCellKeyDown,
}: SheetBodySectionProps<TData>) {
  const safeColSpan = Math.max(1, visibleColCount);

  if (loading) {
    return (
      <tbody>
        <SheetSkeletonRows
          count={skeletonCount}
          headerRowCount={headerRowCount}
          visibleColumns={visibleColumns}
          pinnedOffsets={pinnedOffsets}
          columnWidths={columnWidths}
          cellPadClass={cellPadClass}
        />
      </tbody>
    );
  }

  if (hasError && error !== undefined) {
    return (
      <tbody>
        <SheetErrorRow
          ariaRowIndex={headerRowCount + 1}
          colSpan={safeColSpan}
          error={error}
          onRetry={onRetry}
          labels={labels}
        />
      </tbody>
    );
  }

  return (
    <tbody>
      {rows.length === 0 ? (
        <SheetEmptyRow
          ariaRowIndex={headerRowCount + 1}
          colSpan={safeColSpan}
          hasFilter={hasFilter}
          empty={empty}
          labels={labels}
        />
      ) : (
        rows.map((row, rowIndex) => {
          const [selectedMinCol, selectedMaxCol] = resolveRowSelectedCols(
            rowIndex,
            visibleColCount,
            normalizedRange,
            isCellSelected
          );
          const rawTone = getRowTone?.(row.original, rowIndex);
          const activeTone = rawTone && rawTone !== "neutral" ? rawTone : undefined;
          const resolvedRowClass =
            typeof rowClassName === "function" ? rowClassName(row.original, rowIndex) : rowClassName;
          return (
            <SheetBodyRow
              key={row.id}
              tone={activeTone}
              toneLabel={activeTone ? labels.rowTone(activeTone) : undefined}
              rowClassName={resolvedRowClass}
              row={row}
              rowIndex={rowIndex}
              ariaRowIndex={headerRowCount + rowIndex + 1}
              isRowSelected={row.getIsSelected()}
              isDefaultFocusableRow={!hasActiveInGrid && rowIndex === 0}
              activeCol={activeCell?.row === rowIndex ? activeCell.col : -1}
              selectedMinCol={selectedMinCol}
              selectedMaxCol={selectedMaxCol}
              pinnedOffsets={pinnedOffsets}
              columnWidths={columnWidths}
              columnSizing={columnSizing}
              columnVisibility={columnVisibility}
              cellPadClass={cellPadClass}
              onCellClick={onCellClick}
              onCellKeyDown={onCellKeyDown}
            />
          );
        })
      )}
    </tbody>
  );
}

function useSheetGridLayout<TData>(
  table: TanStackTable<TData>,
  fillWidth: boolean,
  selectionRange: SheetSelectionRange | null | undefined
) {
  const { columnSizing, columnVisibility } = table.getState();
  const visibleColumns = table.getVisibleLeafColumns();
  const { containerRef, containerWidth } = useSheetContainerWidth(fillWidth);

  const columnWidths = React.useMemo(() => {
    if (!fillWidth || containerWidth <= 0) return null;
    const inputs = visibleColumns.map((col) => ({
      id: col.id,
      baseSize: col.getSize(),
      minSize: col.columnDef.minSize ?? 40,
      maxSize: col.columnDef.maxSize,
      locked:
        col.id === SELECT_COLUMN_ID ||
        col.columnDef.enableResizing === false ||
        Object.prototype.hasOwnProperty.call(columnSizing, col.id),
    }));
    return computeFilledColumnWidths(inputs, containerWidth);
  }, [fillWidth, containerWidth, visibleColumns, columnSizing]);

  const pinnedOffsets = React.useMemo(
    () => computePinnedLeftOffsets(visibleColumns, columnWidths),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- columnSizing mutates column.getSize()
    [visibleColumns, columnSizing, columnWidths]
  );

  const tableMinWidth = React.useMemo(() => {
    if (!columnWidths) return table.getTotalSize();
    return visibleColumns.reduce((sum, col) => sum + resolveColumnWidth(col, columnWidths), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- columnSizing mutates table.getTotalSize()
  }, [columnWidths, visibleColumns, table, columnSizing]);

  const rows = table.getRowModel().rows;
  const originalRows = React.useMemo(() => rows.map((r) => r.original), [rows]);
  const normalizedRange = React.useMemo(
    () => (selectionRange ? normalizeSelectionRange(selectionRange) : null),
    [selectionRange]
  );

  return {
    containerRef,
    columnSizing,
    columnVisibility,
    visibleColumns,
    columnWidths,
    pinnedOffsets,
    tableMinWidth,
    headerGroups: table.getHeaderGroups(),
    rows,
    originalRows,
    normalizedRange,
  };
}

/**
 * Sticky-header, mobile-safe frozen-column Excel-like `<table role="grid">` renderer.
 */
export function SheetGrid<TData>(props: SheetGridProps<TData>) {
  const fillWidth = props.fillWidth ?? false;
  const loading = props.loading ?? false;
  const layout = useSheetGridLayout(props.table, fillWidth, props.selectionRange);
  const cellPadClass = props.density === "compact" ? "px-2 py-1" : "px-3 py-2";
  const metrics = resolveSheetGridMetrics({
    headerCount: layout.headerGroups.length,
    rows: layout.rows,
    visibleColumns: layout.visibleColumns,
    activeCell: props.activeCell,
    loading,
    skeletonRows: props.skeletonRows ?? 5,
    error: props.error,
  });
  const tableStyle: React.CSSProperties =
    layout.columnWidths !== null
      ? { width: layout.tableMinWidth, minWidth: layout.tableMinWidth }
      : { minWidth: layout.tableMinWidth };

  return (
    <div
      ref={layout.containerRef}
      data-slot="sheet-grid-scroll"
      data-density={props.density}
      data-fill-width={fillWidth ? "true" : undefined}
      className={cn("isolate w-full overflow-auto bg-background", props.maxHeightClassName)}
    >
      <table
        ref={props.gridRef}
        role="grid"
        aria-label={props.caption ?? props.labels.gridAriaLabel}
        aria-multiselectable="true"
        aria-busy={props.busy || loading ? true : undefined}
        aria-rowcount={metrics.totalAriaRows}
        aria-colcount={layout.visibleColumns.length}
        style={tableStyle}
        className={cn("border-collapse table-fixed", layout.columnWidths === null && "w-full")}
      >
        {props.caption ? <caption className="sr-only">{props.caption}</caption> : null}
        <thead className="sticky top-0 z-20">
          {layout.headerGroups.map((headerGroup, groupIndex) => (
            <SheetHeaderRow
              key={headerGroup.id}
              headers={headerGroup.headers}
              ariaRowIndex={groupIndex + 1}
              pinnedOffsets={layout.pinnedOffsets}
              columnWidths={layout.columnWidths}
              enableColumnResizing={props.enableColumnResizing}
              cellPadClass={cellPadClass}
              labels={props.labels}
            />
          ))}
        </thead>
        <SheetBodySection
          rows={layout.rows}
          visibleColumns={layout.visibleColumns}
          headerRowCount={layout.headerGroups.length}
          visibleColCount={layout.visibleColumns.length}
          hasActiveInGrid={metrics.hasActiveInGrid}
          activeCell={props.activeCell}
          normalizedRange={layout.normalizedRange}
          isCellSelected={props.isCellSelected}
          pinnedOffsets={layout.pinnedOffsets}
          columnWidths={layout.columnWidths}
          columnSizing={layout.columnSizing}
          columnVisibility={layout.columnVisibility}
          cellPadClass={cellPadClass}
          hasFilter={props.hasFilter}
          loading={loading}
          skeletonCount={metrics.skeletonCount}
          hasError={metrics.hasError}
          error={props.error}
          onRetry={props.onRetry}
          empty={props.empty}
          labels={props.labels}
          getRowTone={props.getRowTone}
          rowClassName={props.rowClassName}
          onCellClick={props.onCellClick}
          onCellKeyDown={props.onCellKeyDown}
        />
        {metrics.showFooter ? (
          <SheetTotalsFooter
            visibleColumns={layout.visibleColumns}
            originalRows={layout.originalRows}
            pinnedOffsets={layout.pinnedOffsets}
            columnWidths={layout.columnWidths}
            cellPadClass={cellPadClass}
            ariaRowIndex={layout.headerGroups.length + layout.rows.length + 1}
            totalsLabel={props.labels.totalsLabel}
          />
        ) : null}
      </table>
    </div>
  );
}
