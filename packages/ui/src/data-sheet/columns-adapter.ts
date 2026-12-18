import type * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import type { DataSheetColumnMeta } from "./types";

/**
 * Simple, TanStack-free column description. Convert with {@link createSheetColumns}
 * (Adapter pattern) so consumers never touch `ColumnDef` / `meta` directly.
 */
export interface SheetColumn<TData> {
  /** Stable column id (required when `accessor` is a function; defaults to the accessor key). */
  id?: string | undefined;
  /** Header content. Plain strings are also used for CSV/TSV export and the column picker. */
  header: React.ReactNode;
  /** Property key or value getter. Omit for display-only columns that only use `render`. */
  accessor?: (keyof TData & string) | ((row: TData, index: number) => unknown) | undefined;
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
  /** Custom cell renderer. */
  render?: ((value: unknown, row: TData, index: number) => React.ReactNode) | undefined;
  /** Plain value used for export and range copy (defaults to the accessor value). */
  exportValue?: ((row: TData) => unknown) | undefined;
  /** Footer content or computed footer. */
  footer?: React.ReactNode | ((rows: readonly TData[]) => React.ReactNode) | undefined;
  /** Marks the column as inline-editable (F2/Enter). */
  editable?: boolean | undefined;
}

function resolveColumnId<TData>(column: SheetColumn<TData>, index: number): string {
  if (column.id) return column.id;
  if (typeof column.accessor === "string") return column.accessor;
  if (typeof column.header === "string" && column.header.length > 0) return column.header;
  throw new Error(`createSheetColumns: column at index ${index} needs an \`id\` (function accessor or non-text header).`);
}

function toMeta<TData>(column: SheetColumn<TData>): DataSheetColumnMeta<TData> {
  const meta: DataSheetColumnMeta<TData> = {};
  if (column.pin) meta.pinned = column.pin;
  if (column.align) meta.align = column.align;
  if (column.editable) meta.editable = true;
  if (column.exportValue) meta.exportValue = column.exportValue;
  if (typeof column.header === "string") meta.exportHeader = column.header;
  if (column.footer !== undefined) meta.footerValue = column.footer;
  return meta;
}

function toColumnDef<TData>(column: SheetColumn<TData>, index: number): ColumnDef<TData, unknown> {
  const id = resolveColumnId(column, index);
  const { accessor, render } = column;
  const def: Record<string, unknown> = {
    id,
    header: column.header,
    enableSorting: column.sortable === true,
    enableHiding: column.hideable !== false,
    meta: toMeta(column),
  };
  if (typeof accessor === "string") def.accessorFn = (row: TData) => Reflect.get(row as object, accessor);
  else if (typeof accessor === "function") def.accessorFn = accessor;
  if (column.width !== undefined) def.size = column.width;
  if (column.minWidth !== undefined) def.minSize = column.minWidth;
  if (column.maxWidth !== undefined) def.maxSize = column.maxWidth;
  if (render) {
    def.cell = ({ getValue, row }: { getValue: () => unknown; row: { original: TData; index: number } }) =>
      render(getValue(), row.original, row.index);
  }
  return def as unknown as ColumnDef<TData, unknown>;
}

/**
 * Adapts simple {@link SheetColumn} descriptions to TanStack `ColumnDef[]` with
 * `DataSheetColumnMeta`. Pure and referentially safe: memoise the result in the caller
 * (`useMemo`) like any `columns` prop. Throws on duplicate ids (programmer error).
 */
export function createSheetColumns<TData>(columns: ReadonlyArray<SheetColumn<TData>>): ColumnDef<TData, unknown>[] {
  const seen = new Set<string>();
  return columns.map((column, index) => {
    const def = toColumnDef(column, index);
    const id = def.id as string;
    if (seen.has(id)) throw new Error(`createSheetColumns: duplicate column id "${id}".`);
    seen.add(id);
    return def;
  });
}
