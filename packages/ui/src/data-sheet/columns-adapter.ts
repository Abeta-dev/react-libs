import type * as React from "react";
import type { CellContext, ColumnDef } from "@tanstack/react-table";
import { SHEET_FORBIDDEN_KEYS } from "./prefs-storage";
import { SELECT_COLUMN_ID, type DataSheetColumnMeta, type SheetSortValue } from "./types";

/**
 * Simple, TanStack-free column description. Convert with {@link createSheetColumns}
 * (Adapter pattern) so consumers never touch `ColumnDef` / `meta` directly.
 */
export interface SheetColumn<TData, TValue = unknown> {
  /**
   * Stable column id persisted in layout preferences.
   * Required when `accessor` is a function or omitted (never derived from localized `header`).
   * Defaults to the property name when `accessor` is a string key.
   */
  id?: string | undefined;
  /** Header content. Plain strings are also used for CSV/TSV export and the column picker unless `exportHeader` is provided. */
  header: React.ReactNode;
  /** Plain-text label for CSV/TSV export, column visibility menu, and resize aria-label (recommended for non-string `header`). */
  exportHeader?: string | undefined;
  /**
   * Property key or value getter (`sourceIndex` is the zero-based index in the source `data` array).
   * Omit for display-only columns that only use `render`.
   */
  accessor?: (keyof TData & string) | ((row: TData, sourceIndex: number) => TValue) | undefined;
  /** Initial width in px. */
  width?: number | undefined;
  /** Minimum width in px while resizing. */
  minWidth?: number | undefined;
  /** Maximum width in px while resizing. */
  maxWidth?: number | undefined;
  align?: "left" | "right" | "center" | undefined;
  /** Pin to the inline-start edge on `sm:+` viewports. */
  pin?: "left" | undefined;
  /** Opt-in sorting (default: `false`). */
  sortable?: boolean | undefined;
  /** Allow hiding via the column picker (default: `true`). */
  hideable?: boolean | undefined;
  /** Initial visibility on first load when no persisted user override exists (default: `true`). */
  defaultVisible?: boolean | undefined;
  /** Custom cell renderer (`sourceIndex` is the zero-based index in the source `data` array). */
  render?: ((value: TValue, row: TData, sourceIndex: number) => React.ReactNode) | undefined;
  /** Plain value used for export and range copy (defaults to the accessor value). */
  exportValue?: ((row: TData) => unknown) | undefined;
  /** Exclude this column from CSV/TSV exports and range copies (default: `false`). */
  excludeFromExport?: boolean | undefined;
  /** Footer content or computed footer. */
  footer?: React.ReactNode | ((rows: readonly TData[]) => React.ReactNode) | undefined;
  /** Plain summary footer value emitted at the bottom of exported CSV/TSV when defined. */
  footerExport?: string | ((rows: readonly TData[]) => string) | undefined;
  /** Custom comparable value extractor used for sorting this column. */
  sortValue?: ((row: TData) => SheetSortValue) | undefined;
  /** Native tooltip (`title`) shown on the column header cell. */
  headerTitle?: string | undefined;
  /** Additional class names applied to body cells (`<td>`) in this column. */
  className?: string | undefined;
  /** Additional class names applied to the header cell (`<th>`) in this column. */
  headerClassName?: string | undefined;
  /**
   * Metadata hint marking the column as editable (sets `data-editable="true"` on body cells;
   * pair with `Editable*Cell` in `render` to enable F2/Enter inline editing, or set `false` to block it).
   */
  editable?: boolean | undefined;
}

/**
 * Type-safe helper that infers the `render` value type from a string property key or
 * getter `accessor` and widens cleanly for heterogeneous arrays passed to {@link createSheetColumns}.
 */
export function defineSheetColumn<TData, K extends keyof TData & string>(
  column: Omit<SheetColumn<TData, TData[K]>, "accessor"> & { accessor: K }
): SheetColumn<TData, unknown>;
export function defineSheetColumn<TData, TValue>(
  column: Omit<SheetColumn<TData, TValue>, "accessor"> & {
    id: string;
    accessor: (row: TData, sourceIndex: number) => TValue;
  }
): SheetColumn<TData, unknown>;
export function defineSheetColumn<TData>(
  column: Omit<SheetColumn<TData, undefined>, "accessor"> & {
    id: string;
    accessor?: undefined;
  }
): SheetColumn<TData, unknown>;
export function defineSheetColumn<TData, TValue = unknown>(
  column: SheetColumn<TData, TValue>
): SheetColumn<TData, unknown> {
  const { render, ...rest } = column;
  return {
    ...rest,
    ...(render
      ? {
          render: (value: unknown, row: TData, sourceIndex: number) =>
            render(value as TValue, row, sourceIndex),
        }
      : {}),
  };
}

function assertValidColumnId(id: string, index: number): string {
  if (id.trim().length === 0) {
    throw new Error(`createSheetColumns: column at index ${index} has an empty or whitespace \`id\`.`);
  }
  if (SHEET_FORBIDDEN_KEYS.has(id)) {
    throw new Error(`createSheetColumns: column at index ${index} uses forbidden \`id\` "${id}".`);
  }
  if (id === SELECT_COLUMN_ID) {
    throw new Error(
      `createSheetColumns: column at index ${index} uses reserved \`id\` "${SELECT_COLUMN_ID}".`
    );
  }
  return id;
}

function resolveColumnId<TData, TValue>(
  column: SheetColumn<TData, TValue>,
  index: number
): string {
  if (column.id !== undefined) return assertValidColumnId(column.id, index);
  if (typeof column.accessor === "string") return assertValidColumnId(column.accessor, index);
  throw new Error(
    `createSheetColumns: column at index ${index} needs an \`id\` (required for function accessors and display-only columns).`
  );
}

function readOwnRowProperty<TData>(row: TData, key: string): unknown {
  if (row === null || row === undefined || typeof row !== "object") return undefined;
  if (!Object.prototype.hasOwnProperty.call(row, key)) return undefined;
  return Object.getOwnPropertyDescriptor(row, key)?.value;
}

/** Deterministic comparator for `sortValue` extractors (null/undefined/NaN/empty strings sort last in ascending order). */
export function compareSortValues(a: SheetSortValue, b: SheetSortValue): number {
  const aMissing =
    a == null || (typeof a === "number" && Number.isNaN(a)) || (typeof a === "string" && a.trim() === "");
  const bMissing =
    b == null || (typeof b === "number" && Number.isNaN(b)) || (typeof b === "string" && b.trim() === "");
  if (aMissing && bMissing) return 0;
  if (aMissing) return 1;
  if (bMissing) return -1;
  if (typeof a === "number" && typeof b === "number") {
    if (a === b) return 0;
    return a < b ? -1 : 1;
  }
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

function toMeta<TData, TValue>(column: SheetColumn<TData, TValue>): DataSheetColumnMeta<TData> {
  const meta: DataSheetColumnMeta<TData> = {};
  if (column.pin) meta.pinned = column.pin;
  if (column.align) meta.align = column.align;
  if (column.editable !== undefined) meta.editable = column.editable;
  if (column.exportValue) meta.exportValue = column.exportValue;
  const exportHeader =
    column.exportHeader ?? (typeof column.header === "string" ? column.header : undefined);
  if (exportHeader !== undefined) meta.exportHeader = exportHeader;
  if (column.footer !== undefined) meta.footerValue = column.footer;
  if (column.defaultVisible !== undefined) meta.defaultVisible = column.defaultVisible;
  if (column.excludeFromExport !== undefined) meta.excludeFromExport = column.excludeFromExport;
  if (column.footerExport !== undefined) meta.footerExport = column.footerExport;
  if (column.sortValue) meta.sortValue = column.sortValue;
  if (column.headerTitle !== undefined) meta.headerTitle = column.headerTitle;
  if (column.className !== undefined) meta.className = column.className;
  if (column.headerClassName !== undefined) meta.headerClassName = column.headerClassName;
  return meta;
}

function toColumnDef<TData>(
  column: SheetColumn<TData, unknown>,
  index: number
): ColumnDef<TData, unknown> {
  const id = resolveColumnId(column, index);
  const { accessor, render, sortValue } = column;
  const header: ColumnDef<TData, unknown>["header"] =
    typeof column.header === "string" ? column.header : () => column.header;
  const enableSorting = column.sortable ?? Boolean(sortValue);

  const base: ColumnDef<TData, unknown> = {
    id,
    header,
    enableSorting,
    enableHiding: column.hideable !== false,
    meta: toMeta(column),
    ...(column.width !== undefined ? { size: column.width } : {}),
    ...(column.minWidth !== undefined ? { minSize: column.minWidth } : {}),
    ...(column.maxWidth !== undefined ? { maxSize: column.maxWidth } : {}),
    ...(sortValue
      ? {
          sortDescFirst: false,
          sortingFn: (rowA, rowB) =>
            compareSortValues(sortValue(rowA.original), sortValue(rowB.original)),
        }
      : {}),
    ...(render
      ? {
          cell: ({ getValue, row }: CellContext<TData, unknown>) =>
            render(getValue(), row.original, row.index),
        }
      : {}),
  };

  if (typeof accessor === "string") {
    return {
      ...base,
      accessorFn: (row: TData) => readOwnRowProperty(row, accessor),
    } satisfies ColumnDef<TData, unknown>;
  }
  if (typeof accessor === "function") {
    return {
      ...base,
      accessorFn: (row: TData, sourceIndex: number) => accessor(row, sourceIndex),
    } satisfies ColumnDef<TData, unknown>;
  }
  if (sortValue) {
    return {
      ...base,
      accessorFn: () => undefined,
    } satisfies ColumnDef<TData, unknown>;
  }
  return base;
}

/**
 * Adapts simple {@link SheetColumn} descriptions to TanStack `ColumnDef[]` with
 * `DataSheetColumnMeta`. Pure and referentially safe: memoise the result in the caller
 * (`useMemo`) like any `columns` prop. Throws on missing, forbidden, reserved, or duplicate ids.
 */
export function createSheetColumns<TData>(
  columns: ReadonlyArray<SheetColumn<TData, unknown>>
): ColumnDef<TData, unknown>[] {
  const seen = new Set<string>();
  return columns.map((column, index) => {
    const def = toColumnDef(column, index);
    const id = def.id as string;
    if (seen.has(id)) throw new Error(`createSheetColumns: duplicate column id "${id}".`);
    seen.add(id);
    return def;
  });
}
