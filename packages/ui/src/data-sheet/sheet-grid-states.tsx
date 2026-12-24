"use client";

import type * as React from "react";
import type { Column, Row } from "@tanstack/react-table";
import { AlertCircle, RefreshCw } from "lucide-react";
import { cn } from "../lib/utils";
import {
  SELECT_COLUMN_ID,
  type DataSheetColumnMeta,
  type DataSheetError,
  type ResolvedDataSheetLabels,
  type SheetCellCoord,
} from "./types";

export function isSheetErrorActive(error: DataSheetError | undefined): boolean {
  if (error === undefined || error === null || error === false) return false;
  if (typeof error === "string") return error.trim().length > 0;
  return true;
}

export function resolveSheetGridMetrics<TData>(options: {
  headerCount: number;
  rows: ReadonlyArray<Row<TData>>;
  visibleColumns: ReadonlyArray<Column<TData, unknown>>;
  activeCell: SheetCellCoord | null;
  loading: boolean;
  skeletonRows: number;
  error: DataSheetError | undefined;
}) {
  const { headerCount, rows, visibleColumns, activeCell, loading, skeletonRows, error } = options;
  const hasError = !loading && isSheetErrorActive(error);
  const skeletonCount = Number.isFinite(skeletonRows)
    ? Math.max(1, Math.min(50, Math.floor(skeletonRows)))
    : 5;
  const showFooter =
    !loading &&
    !hasError &&
    rows.length > 0 &&
    visibleColumns.some(
      (col) =>
        (col.columnDef.meta as DataSheetColumnMeta<TData> | undefined)?.footerValue !== undefined
    );
  let totalAriaRows: number;
  if (loading) {
    totalAriaRows = headerCount + skeletonCount;
  } else if (hasError || rows.length === 0) {
    totalAriaRows = headerCount + 1;
  } else {
    totalAriaRows = headerCount + rows.length + (showFooter ? 1 : 0);
  }
  const hasActiveInGrid =
    activeCell !== null &&
    activeCell.row >= 0 &&
    activeCell.row < rows.length &&
    activeCell.col >= 0 &&
    activeCell.col < visibleColumns.length;

  return { hasError, skeletonCount, showFooter, totalAriaRows, hasActiveInGrid };
}

export function getColumnAlignClass(align: DataSheetColumnMeta["align"]): string {
  if (align === "right") return "text-right";
  if (align === "center") return "text-center";
  return "text-left";
}

export function resolveColumnWidth<TData>(
  col: Column<TData, unknown>,
  columnWidths: ReadonlyMap<string, number> | null
): number {
  return columnWidths?.get(col.id) ?? col.getSize();
}

export interface SheetTotalsFooterProps<TData> {
  visibleColumns: ReadonlyArray<Column<TData, unknown>>;
  originalRows: readonly TData[];
  pinnedOffsets: Map<string, number>;
  columnWidths: ReadonlyMap<string, number> | null;
  cellPadClass: string;
  ariaRowIndex: number;
  totalsLabel: string;
}

export function SheetTotalsFooter<TData>({
  visibleColumns,
  originalRows,
  pinnedOffsets,
  columnWidths,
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
              style={
                {
                  width: resolveColumnWidth(col, columnWidths),
                  ...(pinnedLeft !== undefined ? { "--sheet-pin": `${pinnedLeft}px` } : {}),
                } as React.CSSProperties
              }
              className={cn(
                "border-r border-border/50 last:border-r-0 tabular-nums",
                cellPadClass,
                getColumnAlignClass(meta?.align),
                pinnedLeft !== undefined &&
                  "sm:sticky sm:start-(--sheet-pin) sm:z-20 sm:bg-muted/95 sm:shadow-[1px_0_0_0] sm:shadow-border"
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

export function SheetEmptyRow({
  ariaRowIndex,
  colSpan,
  hasFilter,
  empty,
  labels,
}: {
  ariaRowIndex: number;
  colSpan: number;
  hasFilter: boolean;
  empty?: React.ReactNode | undefined;
  labels: ResolvedDataSheetLabels;
}) {
  return (
    <tr aria-rowindex={ariaRowIndex}>
      <td
        colSpan={colSpan}
        data-slot="sheet-empty-cell"
        className="px-4 py-12 text-center text-sm text-muted-foreground"
      >
        {!hasFilter && empty !== undefined ? (
          empty
        ) : (
          <>
            <p className="font-medium text-foreground">
              {hasFilter ? labels.noMatchingRows : labels.emptyTitle}
            </p>
            {!hasFilter ? <p className="mt-1 text-xs">{labels.emptyDescription}</p> : null}
          </>
        )}
      </td>
    </tr>
  );
}

export function SheetErrorRow({
  ariaRowIndex,
  colSpan,
  error,
  onRetry,
  labels,
}: {
  ariaRowIndex: number;
  colSpan: number;
  error: DataSheetError;
  onRetry?: (() => void) | undefined;
  labels: ResolvedDataSheetLabels;
}) {
  return (
    <tr aria-rowindex={ariaRowIndex} data-slot="sheet-error-row">
      <td colSpan={colSpan} className="px-4 py-10 text-center">
        <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-3">
          <AlertCircle aria-hidden="true" className="h-6 w-6 text-destructive" />
          {typeof error === "string" ? (
            <p className="text-sm font-medium text-foreground">{error}</p>
          ) : (
            <div className="text-sm text-foreground">{error}</div>
          )}
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex min-h-11 sm:min-h-9 items-center gap-1.5 rounded-md border border-border bg-background px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{labels.retry}</span>
            </button>
          ) : null}
        </div>
      </td>
    </tr>
  );
}

export function SheetSkeletonRows<TData>({
  count,
  headerRowCount,
  visibleColumns,
  pinnedOffsets,
  columnWidths,
  cellPadClass,
}: {
  count: number;
  headerRowCount: number;
  visibleColumns: ReadonlyArray<Column<TData, unknown>>;
  pinnedOffsets: Map<string, number>;
  columnWidths: ReadonlyMap<string, number> | null;
  cellPadClass: string;
}) {
  const rowKeys = Array.from({ length: count }, (_, i) => i);
  return (
    <>
      {rowKeys.map((rowIdx) => (
        <tr
          key={`sheet-skeleton-${rowIdx}`}
          aria-rowindex={headerRowCount + rowIdx + 1}
          data-slot="sheet-skeleton-row"
          className="border-b border-border/50"
        >
          {visibleColumns.map((col, colIdx) => {
            const pinnedLeft = pinnedOffsets.get(col.id);
            return (
              <td
                key={col.id}
                role="gridcell"
                aria-colindex={colIdx + 1}
                style={
                  {
                    width: resolveColumnWidth(col, columnWidths),
                    ...(pinnedLeft !== undefined ? { "--sheet-pin": `${pinnedLeft}px` } : {}),
                  } as React.CSSProperties
                }
                className={cn(
                  "border-r border-border/40 last:border-r-0 align-middle",
                  cellPadClass,
                  pinnedLeft !== undefined &&
                    "sm:sticky sm:start-(--sheet-pin) sm:z-10 sm:bg-background sm:shadow-[1px_0_0_0] sm:shadow-border"
                )}
              >
                <div
                  aria-hidden="true"
                  className={cn(
                    "animate-pulse motion-reduce:animate-none rounded bg-muted/80",
                    col.id === SELECT_COLUMN_ID ? "mx-auto h-4 w-4" : "h-4 w-full"
                  )}
                />
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}
