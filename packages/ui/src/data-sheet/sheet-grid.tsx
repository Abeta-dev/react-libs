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
  SELECT_COLUMN_ID,
  type DataSheetColumnMeta,
  type DataSheetRowTone,
  type ResolvedDataSheetLabels,
  type SheetCellCoord,
  type SheetDensity,
  type SheetSelectionRange,
} from "./types";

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
}

const TONE_BORDER_CLASS = new Map<DataSheetRowTone, string>([
  ["success", "border-s-4 border-s-success [border-inline-start-style:solid]"],
  ["warning", "border-s-4 border-s-warning [border-inline-start-style:dashed]"],
  ["danger", "border-s-4 border-s-destructive [border-inline-start-style:double]"],
  ["info", "border-s-4 border-s-info [border-inline-start-style:dotted]"],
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

function getColumnAlignClass(align: DataSheetColumnMeta["align"]): string {
  if (align === "right") return "text-right";
  if (align === "center") return "text-center";
  return "text-left";
}

function computePinnedLeftOffsets<TData>(
  columns: ReadonlyArray<Column<TData, unknown>>
): Map<string, number> {
  const offsets = new Map<string, number>();
  let leftPx = 0;
  for (const col of columns) {
    const meta = col.columnDef.meta as DataSheetColumnMeta<TData> | undefined;
    if (meta?.pinned === "left") {
      offsets.set(col.id, leftPx);
      leftPx += col.getSize();
    }
  }
  return offsets;
}

function getHeaderAriaSort<TData>(header: Header<TData, unknown>): "ascending" | "descending" | "none" | undefined {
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
  enableColumnResizing: boolean;
  cellPadClass: string;
  labels: ResolvedDataSheetLabels;
}

function SheetHeaderRow<TData>({
  headers,
  ariaRowIndex,
  pinnedOffsets,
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

        return (
          <th
            key={header.id}
            scope="col"
            aria-colindex={colIndex + 1}
            aria-sort={getHeaderAriaSort(header)}
            data-pinned={pinnedLeft !== undefined ? "left" : undefined}
            style={{
              width: header.getSize(),
              insetInlineStart: pinnedLeft !== undefined ? `${pinnedLeft}px` : undefined,
            }}
            className={cn(
              "relative select-none border-r border-border/60 last:border-r-0 font-semibold text-xs text-muted-foreground align-middle",
              cellPadClass,
              getColumnAlignClass(meta?.align),
              pinnedLeft !== undefined && "sm:sticky sm:z-20 sm:bg-muted/95 sm:shadow-[1px_0_0_0] sm:shadow-border"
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
  columnSizing: ColumnSizingState;
  columnVisibility: VisibilityState;
  cellPadClass: string;
  tone?: DataSheetRowTone | undefined;
  toneLabel?: string | undefined;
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
}): string {
  const { cellPadClass, align, borderTone, rowTone, inRange, pinnedLeft, isRowSelected, isActive } =
    options;
  return cn(
    "border-r border-border/40 last:border-r-0 align-middle text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
    cellPadClass,
    getColumnAlignClass(align),
    borderTone && TONE_BORDER_CLASS.get(borderTone),
    resolveCellOverlayBg(inRange, rowTone, isRowSelected),
    pinnedLeft !== undefined && "sm:sticky sm:z-10 sm:shadow-[1px_0_0_0] sm:shadow-border",
    pinnedLeft !== undefined && resolvePinnedBgClass(inRange, rowTone, isRowSelected),
    isActive && "ring-2 ring-inset ring-primary"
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
  cellPadClass,
  tone,
  toneLabel,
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
      data-state={isRowSelected ? "selected" : undefined}
      data-tone={activeTone}
      className={resolveBodyRowClass(activeTone, isRowSelected)}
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
            style={{
              width: cell.column.getSize(),
              insetInlineStart: pinnedLeft !== undefined ? `${pinnedLeft}px` : undefined,
            }}
            className={resolveBodyCellClass({
              cellPadClass,
              align: meta?.align,
              borderTone,
              rowTone: activeTone,
              inRange,
              pinnedLeft,
              isRowSelected,
              isActive,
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

interface SheetTotalsFooterProps<TData> {
  visibleColumns: ReadonlyArray<Column<TData, unknown>>;
  originalRows: readonly TData[];
  pinnedOffsets: Map<string, number>;
  cellPadClass: string;
  ariaRowIndex: number;
  totalsLabel: string;
}

function SheetTotalsFooter<TData>({
  visibleColumns,
  originalRows,
  pinnedOffsets,
  cellPadClass,
  ariaRowIndex,
  totalsLabel,
}: SheetTotalsFooterProps<TData>) {
  return (
    <tfoot
      data-slot="sheet-totals-footer"
      className="sticky bottom-0 z-20 border-t-2 border-border bg-muted/95 font-semibold text-xs text-foreground"
    >
      <tr aria-rowindex={ariaRowIndex}>
        {visibleColumns.map((col, idx) => {
          const meta = col.columnDef.meta as DataSheetColumnMeta<TData> | undefined;
          const pinnedLeft = pinnedOffsets.get(col.id);
          const rawFooter = meta?.footerValue;
          const fallbackFooter = idx === 0 ? totalsLabel : null;
          const content =
            typeof rawFooter === "function" ? rawFooter(originalRows) : (rawFooter ?? fallbackFooter);

          return (
            <td
              key={col.id}
              aria-colindex={idx + 1}
              style={{
                width: col.getSize(),
                insetInlineStart: pinnedLeft !== undefined ? `${pinnedLeft}px` : undefined,
              }}
              className={cn(
                "border-r border-border/50 last:border-r-0 tabular-nums",
                cellPadClass,
                getColumnAlignClass(meta?.align),
                pinnedLeft !== undefined && "sm:sticky sm:z-20 sm:bg-muted/95 sm:shadow-[1px_0_0_0] sm:shadow-border"
              )}
            >
              {content}
            </td>
          );
        })}
      </tr>
    </tfoot>
  );
}

function SheetEmptyRow({
  ariaRowIndex,
  colSpan,
  hasFilter,
  labels,
}: {
  ariaRowIndex: number;
  colSpan: number;
  hasFilter: boolean;
  labels: ResolvedDataSheetLabels;
}) {
  return (
    <tr aria-rowindex={ariaRowIndex}>
      <td colSpan={colSpan} className="px-4 py-12 text-center text-sm text-muted-foreground">
        <p className="font-medium text-foreground">
          {hasFilter ? labels.noMatchingRows : labels.emptyTitle}
        </p>
        {!hasFilter ? <p className="mt-1 text-xs">{labels.emptyDescription}</p> : null}
      </td>
    </tr>
  );
}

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
  headerRowCount: number;
  visibleColCount: number;
  hasActiveInGrid: boolean;
  activeCell: SheetCellCoord | null;
  normalizedRange: ReturnType<typeof normalizeSelectionRange> | null;
  isCellSelected: ((coord: SheetCellCoord) => boolean) | undefined;
  pinnedOffsets: Map<string, number>;
  columnSizing: ColumnSizingState;
  columnVisibility: VisibilityState;
  cellPadClass: string;
  hasFilter: boolean;
  labels: ResolvedDataSheetLabels;
  getRowTone?: ((row: TData, index: number) => DataSheetRowTone | undefined) | undefined;
  onCellClick: (coord: SheetCellCoord, event: React.MouseEvent) => void;
  onCellKeyDown: (coord: SheetCellCoord, event: React.KeyboardEvent) => void;
}

function SheetBodySection<TData>({
  rows,
  headerRowCount,
  visibleColCount,
  hasActiveInGrid,
  activeCell,
  normalizedRange,
  isCellSelected,
  pinnedOffsets,
  columnSizing,
  columnVisibility,
  cellPadClass,
  hasFilter,
  labels,
  getRowTone,
  onCellClick,
  onCellKeyDown,
}: SheetBodySectionProps<TData>) {
  return (
    <tbody>
      {rows.length === 0 ? (
        <SheetEmptyRow
          ariaRowIndex={headerRowCount + 1}
          colSpan={Math.max(1, visibleColCount)}
          hasFilter={hasFilter}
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
          return (
            <SheetBodyRow
              key={row.id}
              tone={activeTone}
              toneLabel={activeTone ? labels.rowTone(activeTone) : undefined}
              row={row}
              rowIndex={rowIndex}
              ariaRowIndex={headerRowCount + rowIndex + 1}
              isRowSelected={row.getIsSelected()}
              isDefaultFocusableRow={!hasActiveInGrid && rowIndex === 0}
              activeCol={activeCell?.row === rowIndex ? activeCell.col : -1}
              selectedMinCol={selectedMinCol}
              selectedMaxCol={selectedMaxCol}
              pinnedOffsets={pinnedOffsets}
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

/**
 * Sticky-header, mobile-safe frozen-column Excel-like `<table role="grid">` renderer.
 */
export function SheetGrid<TData>(props: SheetGridProps<TData>) {
  const {
    table,
    density,
    enableColumnResizing,
    activeCell,
    selectionRange,
    isCellSelected,
    onCellClick,
    onCellKeyDown,
    gridRef,
    caption,
    maxHeightClassName,
    hasFilter,
    labels,
    getRowTone,
    busy,
  } = props;
  const { columnSizing, columnVisibility } = table.getState();
  const visibleColumns = table.getVisibleLeafColumns();
  const pinnedOffsets = React.useMemo(
    () => computePinnedLeftOffsets(visibleColumns),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- columnSizing mutates column.getSize()
    [visibleColumns, columnSizing]
  );
  const headerGroups = table.getHeaderGroups();
  const rows = table.getRowModel().rows;
  const originalRows = React.useMemo(() => rows.map((r) => r.original), [rows]);
  const cellPadClass = density === "compact" ? "px-2 py-1" : "px-3 py-2";
  const normalizedRange = React.useMemo(
    () => (selectionRange ? normalizeSelectionRange(selectionRange) : null),
    [selectionRange]
  );

  const showFooter =
    rows.length > 0 &&
    visibleColumns.some(
      (col) => (col.columnDef.meta as DataSheetColumnMeta<TData> | undefined)?.footerValue !== undefined
    );
  const totalAriaRows = headerGroups.length + rows.length + (showFooter ? 1 : 0);
  const hasActiveInGrid =
    activeCell !== null &&
    activeCell.row >= 0 &&
    activeCell.row < rows.length &&
    activeCell.col >= 0 &&
    activeCell.col < visibleColumns.length;

  return (
    <div
      data-slot="sheet-grid-scroll"
      data-density={density}
      className={cn("w-full overflow-auto bg-background", maxHeightClassName)}
    >
      <table
        ref={gridRef}
        role="grid"
        aria-label={caption ?? labels.gridAriaLabel}
        aria-multiselectable="true"
        aria-busy={busy ? true : undefined}
        aria-rowcount={totalAriaRows}
        aria-colcount={visibleColumns.length}
        style={{ minWidth: table.getTotalSize() }}
        className="w-full border-collapse table-fixed"
      >
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead className="sticky top-0 z-20">
          {headerGroups.map((headerGroup, groupIndex) => (
            <SheetHeaderRow
              key={headerGroup.id}
              headers={headerGroup.headers}
              ariaRowIndex={groupIndex + 1}
              pinnedOffsets={pinnedOffsets}
              enableColumnResizing={enableColumnResizing}
              cellPadClass={cellPadClass}
              labels={labels}
            />
          ))}
        </thead>
        <SheetBodySection
          rows={rows}
          headerRowCount={headerGroups.length}
          visibleColCount={visibleColumns.length}
          hasActiveInGrid={hasActiveInGrid}
          activeCell={activeCell}
          normalizedRange={normalizedRange}
          isCellSelected={isCellSelected}
          pinnedOffsets={pinnedOffsets}
          columnSizing={columnSizing}
          columnVisibility={columnVisibility}
          cellPadClass={cellPadClass}
          hasFilter={hasFilter}
          labels={labels}
          getRowTone={getRowTone}
          onCellClick={onCellClick}
          onCellKeyDown={onCellKeyDown}
        />
        {showFooter ? (
          <SheetTotalsFooter
            visibleColumns={visibleColumns}
            originalRows={originalRows}
            pinnedOffsets={pinnedOffsets}
            cellPadClass={cellPadClass}
            ariaRowIndex={headerGroups.length + rows.length + 1}
            totalsLabel={labels.totalsLabel}
          />
        ) : null}
      </table>
    </div>
  );
}
