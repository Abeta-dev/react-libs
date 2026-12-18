"use client";

import * as React from "react"
import { ChevronUp, ChevronDown, ChevronsUpDown } from "lucide-react"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableCaption,
} from "./table"
import { Skeleton } from "../feedback/skeleton"
import { cn } from "../lib/utils"

export type SortDirection = "asc" | "desc" | null

export interface DataTableLabels {
  /** Text rendered when `data` is empty (overrides default `"No results found."`). */
  emptyMessage?: string | undefined
  /** Accessible `<nav aria-label>` for pagination (default: `"Table pagination"`). */
  paginationAriaLabel?: string | undefined
  /** Accessible label for the previous-page button (default: `"Previous page"`). */
  previousPage?: string | undefined
  /** Accessible label for the next-page button (default: `"Next page"`). */
  nextPage?: string | undefined
  /** Formatter for the total count suffix (default: `(total) => "of " + total`). */
  ofTotal?: ((total: number) => string) | undefined
  /** Accessible label formatter for numbered page buttons (default: `(page) => "Page " + page`). */
  pageLabel?: ((page: number) => string) | undefined
  /** Accessible label formatter for clickable-row keyboard triggers (default: `(rowIndex) => "Open row " + (rowIndex + 1)`). */
  rowActionLabel?: ((rowIndex: number) => string) | undefined
}

export interface DataTableColumn<T, K extends keyof T = keyof T> {
  key: (K & string) | (string & {})
  header: string
  /** Render a custom cell for this column */
  cell?: (row: T, index: number) => React.ReactNode
  /** If true, column header is clickable for sorting */
  sortable?: boolean
  className?: string
  headerClassName?: string
}

export interface DataTablePaginationProps {
  page: number
  pageSize: number
  total: number
  onPageChange: (page: number) => void
}

export interface DataTableProps<T> extends React.HTMLAttributes<HTMLDivElement> {
  columns: DataTableColumn<T>[]
  data: T[]
  /** Row key extractor — defaults to index if not provided */
  rowKey?: ((row: T, index: number) => string | number) | undefined
  isLoading?: boolean | undefined
  emptyMessage?: string | undefined
  emptyIcon?: React.ReactNode | undefined
  /** Number of skeleton rows to show while loading */
  skeletonRows?: number | undefined
  pagination?: DataTablePaginationProps | undefined
  /** Current sort state */
  sortKey?: string | undefined
  sortDirection?: SortDirection | undefined
  onSort?: ((key: string, direction: SortDirection) => void) | undefined
  className?: string | undefined
  /** Highlight rows on hover (default: true) */
  hoverable?: boolean | undefined
  /** Callback when a row is clicked */
  onRowClick?: ((row: T) => void) | undefined
  /** Optional table caption */
  caption?: string | undefined
  /** Optional localized strings for empty state, pagination, and row actions */
  labels?: DataTableLabels | undefined
}

function SortIcon({ active, direction }: { active: boolean; direction: SortDirection }) {
  if (!active || !direction) {
    return <ChevronsUpDown aria-hidden="true" className="ml-1 h-3.5 w-3.5 opacity-40" />
  }
  return direction === "asc"
    ? <ChevronUp aria-hidden="true" className="ml-1 h-3.5 w-3.5 text-primary" />
    : <ChevronDown aria-hidden="true" className="ml-1 h-3.5 w-3.5 text-primary" />
}

function getAriaSort(
  colKey: string,
  sortKey: string | undefined,
  sortDirection: SortDirection | undefined,
  isSortable: boolean
): "ascending" | "descending" | "none" | undefined {
  if (!isSortable) return undefined
  if (sortKey === colKey) {
    if (sortDirection === "asc") return "ascending"
    if (sortDirection === "desc") return "descending"
    return "none"
  }
  return "none"
}

function getRowCellValue<T>(row: T, key: string): unknown {
  if (row !== null && typeof row === "object") {
    const desc = Object.getOwnPropertyDescriptor(row, key)
    if (desc !== undefined) {
      return desc.value
    }
  }
  return undefined
}

function renderCellValue(value: unknown): React.ReactNode {
  if (value == null) return "—"
  if (typeof value === "string" || typeof value === "number") return value
  if (typeof value === "boolean") return String(value)
  if (React.isValidElement(value)) return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function buildPageWindow(currentPage: number, totalPages: number): (number | "…")[] {
  const windowSize = 5
  const half = Math.floor(windowSize / 2)
  let start = Math.max(1, currentPage - half)
  const end = Math.min(totalPages, start + windowSize - 1)
  if (end - start < windowSize - 1) {
    start = Math.max(1, end - windowSize + 1)
  }

  const pages: (number | "…")[] = []
  if (start > 1) {
    pages.push(1)
    if (start > 2) pages.push("…")
  }
  if (Number.isFinite(start) && Number.isFinite(end) && start <= end) {
    for (let p = start; p <= end; p++) pages.push(p)
  }
  if (end < totalPages && Number.isFinite(totalPages)) {
    if (end < totalPages - 1) pages.push("…")
    pages.push(totalPages)
  }
  return pages
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return Boolean(target.closest('button,a,input,select,textarea,[role="button"],[role="link"]'))
}

interface DataTablePaginationBarProps {
  pagination: DataTablePaginationProps
  safePageSize: number
  totalPages: number
  labels: DataTableLabels | undefined
}

function DataTablePaginationBar({
  pagination,
  safePageSize,
  totalPages,
  labels,
}: DataTablePaginationBarProps) {
  const navLabel = labels?.paginationAriaLabel ?? "Table pagination"
  const prevLabel = labels?.previousPage ?? "Previous page"
  const nextLabel = labels?.nextPage ?? "Next page"
  const formatOfTotal = labels?.ofTotal ?? ((total: number) => `of ${total}`)
  const formatPageLabel = labels?.pageLabel ?? ((page: number) => `Page ${page}`)
  const pages = buildPageWindow(pagination.page, totalPages)

  return (
    <nav
      aria-label={navLabel}
      className="mt-3 flex items-center justify-between gap-2 text-sm text-muted-foreground"
    >
      <span className="shrink-0 tabular-nums">
        {Math.min((pagination.page - 1) * safePageSize + 1, pagination.total)}–
        {Math.min(pagination.page * safePageSize, pagination.total)}{" "}
        <span className="hidden sm:inline">{formatOfTotal(pagination.total)}</span>
      </span>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => pagination.onPageChange(pagination.page - 1)}
          disabled={pagination.page <= 1}
          aria-label={prevLabel}
          className="inline-flex min-h-10 min-w-10 sm:min-h-8 sm:min-w-8 items-center justify-center rounded px-2 py-1 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
        >
          ←
        </button>

        {pages.map((p, idx) =>
          p === "…" ? (
            <span key={`ellipsis-${idx}`} aria-hidden="true" className="px-1 text-xs select-none">
              …
            </span>
          ) : (
            <button
              type="button"
              key={p}
              onClick={() => pagination.onPageChange(p)}
              aria-label={formatPageLabel(p)}
              aria-current={p === pagination.page ? "page" : undefined}
              className={cn(
                "inline-flex min-h-10 min-w-10 sm:min-h-8 sm:min-w-8 items-center justify-center rounded px-2.5 py-1 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                p === pagination.page
                  ? "bg-primary text-primary-foreground"
                  : "hover:bg-muted"
              )}
            >
              {p}
            </button>
          )
        )}

        <button
          type="button"
          onClick={() => pagination.onPageChange(pagination.page + 1)}
          disabled={pagination.page >= totalPages}
          aria-label={nextLabel}
          className="inline-flex min-h-10 min-w-10 sm:min-h-8 sm:min-w-8 items-center justify-center rounded px-2 py-1 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
        >
          →
        </button>
      </div>
    </nav>
  )
}

interface DataTableRowItemProps<T> {
  row: T
  rowIndex: number
  columns: DataTableColumn<T>[]
  hoverable: boolean
  onRowClick: ((row: T) => void) | undefined
  rowActionLabel: ((rowIndex: number) => string) | undefined
}

function DataTableRowItem<T>({
  row,
  rowIndex,
  columns,
  hoverable,
  onRowClick,
  rowActionLabel,
}: DataTableRowItemProps<T>) {
  const formatActionLabel = rowActionLabel ?? ((idx: number) => `Open row ${idx + 1}`)

  return (
    <TableRow
      className={cn(
        hoverable && "cursor-default",
        onRowClick && "cursor-pointer"
      )}
      onClick={
        onRowClick
          ? (event) => {
              if (isInteractiveTarget(event.target)) return
              onRowClick(row)
            }
          : undefined
      }
      data-state={undefined}
    >
      {columns.map((col, colIndex) => {
        const isFirstClickable = Boolean(onRowClick && colIndex === 0)
        const rawContent = col.cell
          ? col.cell(row, rowIndex)
          : renderCellValue(getRowCellValue(row, col.key))

        if (isFirstClickable && !col.cell) {
          return (
            <TableCell key={col.key} className={col.className}>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  onRowClick?.(row)
                }}
                className="w-full text-left font-inherit cursor-pointer rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
              >
                {rawContent}
              </button>
            </TableCell>
          )
        }

        return (
          <TableCell key={col.key} className={col.className}>
            {rawContent}
            {isFirstClickable ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  onRowClick?.(row)
                }}
                className="sr-only focus:not-sr-only focus:ml-2 focus:inline-flex focus:items-center focus:rounded focus:bg-primary focus:px-2 focus:py-0.5 focus:text-xs focus:font-medium focus:text-primary-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {formatActionLabel(rowIndex)}
              </button>
            ) : null}
          </TableCell>
        )
      })}
    </TableRow>
  )
}

/**
 * DataTable — generic sortable table with loading skeletons, empty states, i18n labels,
 * accessible clickable rows without invalid `<tr role="button">`, and WCAG 2.2 AA pagination.
 */
function DataTableInternal<T>(
  {
    columns,
    data,
    rowKey,
    isLoading = false,
    emptyMessage,
    emptyIcon,
    skeletonRows = 8,
    pagination,
    sortKey,
    sortDirection,
    onSort,
    className,
    hoverable = true,
    onRowClick,
    caption,
    labels,
    ...props
  }: DataTableProps<T>,
  ref: React.ForwardedRef<HTMLDivElement>
) {
  function handleSort(key: string) {
    if (!onSort) return
    if (sortKey !== key) {
      onSort(key, "asc")
    } else if (sortDirection === "asc") {
      onSort(key, "desc")
    } else {
      onSort(key, null)
    }
  }

  const resolvedEmptyMessage = labels?.emptyMessage ?? emptyMessage ?? "No results found."
  const safePageSize = Math.max(1, pagination?.pageSize || 10)
  let totalPages = 0
  if (pagination) {
    const total = Number.isFinite(pagination.total) ? pagination.total : 0
    totalPages = Math.max(1, Math.ceil(total / safePageSize))
  }

  return (
    <div ref={ref} className={cn("w-full", className)} {...props}>
      <div className="rounded-md border">
        <Table
          aria-busy={isLoading}
          aria-rowcount={pagination ? pagination.total : data.length}
          aria-colcount={columns.length}
        >
          {caption ? <TableCaption>{caption}</TableCaption> : null}
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              {columns.map((col) => {
                const isSortable = Boolean(col.sortable && onSort)
                const sortState = getAriaSort(col.key, sortKey, sortDirection, isSortable)

                return (
                  <TableHead
                    key={col.key}
                    aria-sort={sortState}
                    className={col.headerClassName}
                  >
                    {isSortable ? (
                      <button
                        type="button"
                        onClick={() => handleSort(col.key)}
                        className="inline-flex min-h-9 sm:min-h-7 items-center gap-1 font-medium hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded select-none cursor-pointer text-left"
                      >
                        <span>{col.header}</span>
                        <SortIcon
                          active={sortKey === col.key}
                          direction={sortKey === col.key ? (sortDirection ?? null) : null}
                        />
                      </button>
                    ) : (
                      <div className="flex items-center">
                        {col.header}
                      </div>
                    )}
                  </TableHead>
                )
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading &&
              Array.from({ length: skeletonRows }).map((_, i) => (
                <TableRow key={i} className="hover:bg-transparent">
                  {columns.map((col) => (
                    <TableCell key={col.key} className={col.className}>
                      <Skeleton className="h-4 w-full rounded" />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            {!isLoading && data.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={columns.length}>
                  <div className="flex flex-col items-center justify-center gap-2 py-12 text-muted-foreground">
                    {emptyIcon ?? (
                      <svg
                        aria-hidden="true"
                        className="h-10 w-10 opacity-30"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={1.5}
                          d="M3 10h18M3 14h18M8 4h8a2 2 0 012 2v12a2 2 0 01-2 2H8a2 2 0 01-2-2V6a2 2 0 012-2z"
                        />
                      </svg>
                    )}
                    <p className="text-sm">{resolvedEmptyMessage}</p>
                  </div>
                </TableCell>
              </TableRow>
            )}
            {!isLoading &&
              data.length > 0 &&
              data.map((row, i) => (
                <DataTableRowItem
                  key={rowKey ? rowKey(row, i) : i}
                  row={row}
                  rowIndex={i}
                  columns={columns}
                  hoverable={hoverable}
                  onRowClick={onRowClick}
                  rowActionLabel={labels?.rowActionLabel}
                />
              ))}
          </TableBody>
        </Table>
      </div>

      {pagination && totalPages > 1 ? (
        <DataTablePaginationBar
          pagination={pagination}
          safePageSize={safePageSize}
          totalPages={totalPages}
          labels={labels}
        />
      ) : null}
    </div>
  )
}

export const DataTable = React.forwardRef(DataTableInternal) as <T>(
  props: DataTableProps<T> & React.RefAttributes<HTMLDivElement>
) => React.ReactElement | null;

(DataTable as { displayName?: string }).displayName = "DataTable";
