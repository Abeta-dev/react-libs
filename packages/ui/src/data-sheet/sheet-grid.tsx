"use client";

import * as React from "react";
import {
  flexRender,
  type Column,
  type Header,
  type Row,
  type Table as TanStackTable,
} from "@tanstack/react-table";
import { ChevronDown, ChevronUp, ChevronsUpDown } from "lucide-react";
import { cn } from "../lib/utils";
import type {
  DataSheetColumnMeta,
  ResolvedDataSheetLabels,
  SheetCellCoord,
  SheetDensity,
} from "./types";

export interface SheetGridProps<TData> {
  table: TanStackTable<TData>;
  density: SheetDensity;
  enableColumnResizing: boolean;
  activeCell: SheetCellCoord | null;
  isCellSelected: (coord: SheetCellCoord) => boolean;
  onCellClick: (coord: SheetCellCoord, event: React.MouseEvent) => void;
  onCellKeyDown: (coord: SheetCellCoord, event: React.KeyboardEvent) => void;
  cellRefs: React.MutableRefObject<Map<string, HTMLTableCellElement>>;
  caption?: string | undefined;
  maxHeightClassName: string;
  hasFilter: boolean;
  labels: ResolvedDataSheetLabels;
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
              left: pinnedLeft !== undefined ? `${pinnedLeft}px` : undefined,
            }}
            className={cn(
              "relative select-none border-r border-border/60 last:border-r-0 font-semibold text-xs text-muted-foreground align-middle",
              cellPadClass,
              getColumnAlignClass(meta?.align),
              pinnedLeft !== undefined && "sm:sticky sm:z-20 sm:bg-muted/95 sm:shadow-[1px_0_0_0_var(--border)]"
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
                  "absolute right-0 top-0 h-full w-1.5 cursor-col-resize select-none touch-none bg-transparent hover:bg-primary/50",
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
  hasActiveInGrid: boolean;
  pinnedOffsets: Map<string, number>;
  cellPadClass: string;
  activeCell: SheetCellCoord | null;
  isCellSelected: (coord: SheetCellCoord) => boolean;
  onCellClick: (coord: SheetCellCoord, event: React.MouseEvent) => void;
  onCellKeyDown: (coord: SheetCellCoord, event: React.KeyboardEvent) => void;
  cellRefs: React.MutableRefObject<Map<string, HTMLTableCellElement>>;
}

function SheetBodyRow<TData>({
  row,
  rowIndex,
  ariaRowIndex,
  hasActiveInGrid,
  pinnedOffsets,
  cellPadClass,
  activeCell,
  isCellSelected,
  onCellClick,
  onCellKeyDown,
  cellRefs,
}: SheetBodyRowProps<TData>) {
  const cells = row.getVisibleCells();

  return (
    <tr
      aria-rowindex={ariaRowIndex}
      data-state={row.getIsSelected() ? "selected" : undefined}
      className={cn(
        "border-b border-border/70 transition-colors hover:bg-muted/40",
        row.getIsSelected() && "bg-primary/5"
      )}
    >
      {cells.map((cell, colIndex) => {
        const coord: SheetCellCoord = { row: rowIndex, col: colIndex };
        const meta = cell.column.columnDef.meta as DataSheetColumnMeta<TData> | undefined;
        const pinnedLeft = pinnedOffsets.get(cell.column.id);
        const isActive = activeCell?.row === rowIndex && activeCell?.col === colIndex;
        const isDefaultFocusable = !hasActiveInGrid && rowIndex === 0 && colIndex === 0;
        const inRange = isCellSelected(coord);
        const cellKey = `${rowIndex}:${colIndex}`;

        return (
          <td
            key={cell.id}
            ref={(el) => {
              if (el) cellRefs.current.set(cellKey, el);
              else cellRefs.current.delete(cellKey);
            }}
            role="gridcell"
            aria-colindex={colIndex + 1}
            tabIndex={isActive || isDefaultFocusable ? 0 : -1}
            aria-selected={inRange ? true : undefined}
            data-row={rowIndex}
            data-col={colIndex}
            data-pinned={pinnedLeft !== undefined ? "left" : undefined}
            data-selected={inRange ? "true" : undefined}
            onClick={(event) => onCellClick(coord, event)}
            onKeyDown={(event) => onCellKeyDown(coord, event)}
            style={{
              width: cell.column.getSize(),
              left: pinnedLeft !== undefined ? `${pinnedLeft}px` : undefined,
            }}
            className={cn(
              "border-r border-border/40 last:border-r-0 align-middle text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              cellPadClass,
              getColumnAlignClass(meta?.align),
              pinnedLeft !== undefined && "sm:sticky sm:z-10 sm:bg-background sm:shadow-[1px_0_0_0_var(--border)]",
              inRange && "bg-primary/10",
              isActive && "ring-2 ring-inset ring-primary"
            )}
          >
            {flexRender(cell.column.columnDef.cell, cell.getContext())}
          </td>
        );
      })}
    </tr>
  );
}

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
                left: pinnedLeft !== undefined ? `${pinnedLeft}px` : undefined,
              }}
              className={cn(
                "border-r border-border/50 last:border-r-0 tabular-nums",
                cellPadClass,
                getColumnAlignClass(meta?.align),
                pinnedLeft !== undefined && "sm:sticky sm:z-20 sm:bg-muted/95 sm:shadow-[1px_0_0_0_var(--border)]"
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

/**
 * Sticky-header, mobile-safe frozen-column Excel-like `<table role="grid">` renderer.
 */
export function SheetGrid<TData>(props: SheetGridProps<TData>) {
  const {
    table,
    density,
    enableColumnResizing,
    activeCell,
    isCellSelected,
    onCellClick,
    onCellKeyDown,
    cellRefs,
    caption,
    maxHeightClassName,
    hasFilter,
    labels,
  } = props;
  const visibleColumns = table.getVisibleLeafColumns();
  const pinnedOffsets = computePinnedLeftOffsets(visibleColumns);
  const headerGroups = table.getHeaderGroups();
  const rows = table.getRowModel().rows;
  const originalRows = React.useMemo(() => rows.map((r) => r.original), [rows]);
  const cellPadClass = density === "compact" ? "px-2 py-1" : "px-3 py-2";

  const hasFooter = visibleColumns.some((col) => {
    const meta = col.columnDef.meta as DataSheetColumnMeta<TData> | undefined;
    return meta?.footerValue !== undefined;
  });
  const showFooter = hasFooter && rows.length > 0;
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
        role="grid"
        aria-label={caption ?? labels.gridAriaLabel}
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

        <tbody>
          {rows.length === 0 ? (
            <SheetEmptyRow
              ariaRowIndex={headerGroups.length + 1}
              colSpan={Math.max(1, visibleColumns.length)}
              hasFilter={hasFilter}
              labels={labels}
            />
          ) : (
            rows.map((row, rowIndex) => (
              <SheetBodyRow
                key={row.id}
                row={row}
                rowIndex={rowIndex}
                ariaRowIndex={headerGroups.length + rowIndex + 1}
                hasActiveInGrid={hasActiveInGrid}
                pinnedOffsets={pinnedOffsets}
                cellPadClass={cellPadClass}
                activeCell={activeCell}
                isCellSelected={isCellSelected}
                onCellClick={onCellClick}
                onCellKeyDown={onCellKeyDown}
                cellRefs={cellRefs}
              />
            ))
          )}
        </tbody>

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
