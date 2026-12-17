import {
  buildCsv,
  buildTsv,
  copyTextSafe,
  downloadCsv,
  sanitizeTsvCell,
} from "@abeta.dev/core/utils";
import type { SheetSelectionRange } from "./types";

export interface SheetExportColumn<TData> {
  id: string;
  header: string;
  getValue: (row: TData) => unknown;
}

/**
 * Extracts visible headers and 2D cell matrix from sheet rows and export columns.
 */
export function extractSheetMatrix<TData>(
  rows: readonly TData[],
  columns: readonly SheetExportColumn<TData>[]
): { headers: string[]; matrix: unknown[][] } {
  const headers = columns.map((col) => col.header);
  const matrix = rows.map((row) => columns.map((col) => col.getValue(row)));
  return { headers, matrix };
}

/**
 * Exports rows and columns to a CWE-1236-safe RFC 4180 CSV file with UTF-8 BOM.
 * Returns `{ csv, downloaded }` so callers can also inspect or audit the emitted CSV string.
 */
export function exportSheetCsv<TData>(
  filename: string,
  rows: readonly TData[],
  columns: readonly SheetExportColumn<TData>[]
): { csv: string; downloaded: boolean } {
  const { headers, matrix } = extractSheetMatrix(rows, columns);
  const csv = buildCsv(headers, matrix, { bom: true });
  const downloaded = downloadCsv(filename, csv, { bom: true });
  return { csv, downloaded };
}

/**
 * Builds a CWE-1236-safe TSV string from the full visible sheet and copies it safely to clipboard.
 */
export async function copySheetTsv<TData>(
  rows: readonly TData[],
  columns: readonly SheetExportColumn<TData>[]
): Promise<{ tsv: string; copied: boolean }> {
  const { headers, matrix } = extractSheetMatrix(rows, columns);
  const tsv = buildTsv(headers, matrix);
  const copied = await copyTextSafe(tsv);
  return { tsv, copied };
}

/**
 * Normalizes a selection range into ordered inclusive bounds `{ minRow, maxRow, minCol, maxCol }`.
 */
export function normalizeSelectionRange(range: SheetSelectionRange): {
  minRow: number;
  maxRow: number;
  minCol: number;
  maxCol: number;
} {
  return {
    minRow: Math.min(range.anchor.row, range.focus.row),
    maxRow: Math.max(range.anchor.row, range.focus.row),
    minCol: Math.min(range.anchor.col, range.focus.col),
    maxCol: Math.max(range.anchor.col, range.focus.col),
  };
}

/**
 * Formats a rectangular selection range from a 2D cell matrix as CWE-1236-safe TSV text.
 */
export function formatSelectionTsv(
  matrix: ReadonlyArray<ReadonlyArray<unknown>>,
  range: SheetSelectionRange
): string {
  const { minRow, maxRow, minCol, maxCol } = normalizeSelectionRange(range);
  const lines: string[] = [];

  for (let r = minRow; r <= maxRow; r += 1) {
    const row = matrix.at(r);
    if (!row) continue;
    const cells: string[] = [];
    for (let c = minCol; c <= maxCol; c += 1) {
      cells.push(sanitizeTsvCell(row.at(c)));
    }
    lines.push(cells.join("\t"));
  }

  return lines.join("\n");
}
