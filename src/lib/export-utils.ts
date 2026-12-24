/**
 * @abeta.dev/react-libs — Export Utilities
 *
 * Client-side CSV, XLSX, and PDF export from in-memory data arrays.
 * Framework-agnostic — no React dependencies.
 *
 * For large/server-side exports, use downloadFileSecurely() (or downloadFromBackend()) instead to stream
 * the file through the platform's Express proxy.
 *
 * Optional Peer Dependencies: jspdf, jspdf-autotable
 * These packages are optional and only required when exporting to PDF.
 * CSV and XLSX exports use the built-in zero-dependency writers.
 */

import {
  buildCsv,
  sanitizeSpreadsheetValue,
  type SanitizeSpreadsheetOptions,
} from "../../packages/ui/src/lib/spreadsheet";
import { buildXlsxBlob } from "../../packages/ui/src/lib/xlsx-writer";

export { sanitizeSpreadsheetValue };
export type { SanitizeSpreadsheetOptions };

export type ExportFormat = "csv" | "xlsx" | "pdf";

export interface ExportColumn {
  /** Column display header */
  header: string;
  /** Key in each data row object */
  key: string;
}

export interface ExportOptions {
  columns?: ExportColumn[];
  /** PDF page orientation (default: landscape) */
  pdfOrientation?: "portrait" | "landscape";
  /** PDF title text (default: filename) */
  pdfTitle?: string;
}

function readOwnCellValue(row: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(row, key)
    ? new Map(Object.entries(row)).get(key)
    : undefined;
}

/**
 * Export data from an in-memory array to CSV, XLSX, or PDF.
 *
 * @example
 * exportData(records, "records-report", "xlsx", {
 *   columns: [
 *     { header: "ID",        key: "id" },
 *     { header: "Name",      key: "name" },
 *     { header: "Amount",    key: "amount" },
 *   ]
 * })
 */
export async function exportData(
  data: Record<string, unknown>[],
  filename: string,
  format: ExportFormat = "csv",
  options: ExportOptions = {}
): Promise<void> {
  if (!data || !data.length) {
    console.warn("exportData: empty data array — nothing to export");
    return;
  }

  const keys = options.columns ? options.columns.map((c) => c.key) : Object.keys(data[0] ?? {});
  const headers = options.columns ? options.columns.map((c) => c.header) : keys;

  if (format === "csv") {
    const rowMatrix = data.map((row) => keys.map((k) => readOwnCellValue(row, k)));
    const csv = buildCsv(headers, rowMatrix);
    triggerDownload(new Blob([csv], { type: "text/csv;charset=utf-8" }), `${filename}.csv`);
    return;
  }

  if (format === "xlsx") {
    const rowMatrix = data.map((row) => keys.map((k) => readOwnCellValue(row, k)));
    const blob = buildXlsxBlob([{ name: "Sheet1", headers, rows: rowMatrix }]);
    triggerDownload(blob, `${filename}.xlsx`);
    return;
  }

  if (format === "pdf") {
    interface JsPdfDoc {
      text: (text: string, x: number, y: number) => void;
      save: (filename: string) => void;
    }
    type JsPdfConstructor = new (orientation?: string) => JsPdfDoc;
    type AutoTableFunction = (doc: unknown, options: Record<string, unknown>) => void;

    let jsPDF: JsPdfConstructor;
    let autoTable: AutoTableFunction;
    try {
      const jsPdfPkg = "jspdf";
      const autoTablePkg = "jspdf-autotable";
      const [jsPDFModule, autoTableModule] = await Promise.all([
        import(/* @vite-ignore */ jsPdfPkg) as Promise<{ default?: JsPdfConstructor } & JsPdfConstructor>,
        import(/* @vite-ignore */ autoTablePkg) as Promise<{ default?: AutoTableFunction } & AutoTableFunction>,
      ]);
      jsPDF = jsPDFModule.default || jsPDFModule;
      autoTable = autoTableModule.default || autoTableModule;
    } catch {
      throw new Error(
        'PDF export requires "jspdf" and "jspdf-autotable" packages. Please install them: npm install jspdf jspdf-autotable'
      );
    }
    const orientation = options.pdfOrientation ?? "landscape";
    const doc = new jsPDF(orientation);
    const title = options.pdfTitle ?? filename.replace(/_/g, " ").toUpperCase();
    doc.text(title, 14, 15);
    autoTable(doc, {
      head: [headers],
      body: data.map((row) =>
        keys.map((k) => {
          const val = readOwnCellValue(row, k);
          return val == null ? "" : String(val);
        })
      ),
      startY: 20,
      styles: { fontSize: 8 },
      headStyles: { fillColor: [15, 23, 42] },
    });
    doc.save(`${filename}.pdf`);
  }
}

/**
 * Download a file from the backend securely via fetch with Authorization header.
 * Framework-neutral — does not assume Vite or any specific bundler.
 *
 * @example
 * await downloadFileSecurely("/api/export/data", "data_export", { status: "active" })
 */
export async function downloadFileSecurely(
  endpoint: string,
  filename: string,
  queryParams?: Record<string, string>,
  tokenKey?: string,
  signal?: AbortSignal,
  apiBase?: string
): Promise<void>;
export async function downloadFileSecurely(
  endpoint: string,
  filename: string,
  queryParams?: Record<string, string>,
  tokenKey?: string,
  apiBase?: string
): Promise<void>;
export async function downloadFileSecurely(
  endpoint: string,
  filename: string,
  queryParams: Record<string, string> = {},
  tokenKey = "auth_jwt",
  signalOrApiBase?: AbortSignal | string,
  apiBaseParam?: string
): Promise<void> {
  const signal = signalOrApiBase instanceof AbortSignal ? signalOrApiBase : undefined;
  const apiBase = typeof signalOrApiBase === "string" ? signalOrApiBase : apiBaseParam;

  const token =
    typeof window !== "undefined"
      ? localStorage.getItem(tokenKey) || localStorage.getItem("jwt") || ""
      : "";
  if (!token) throw new Error("Not authenticated — please log in again.");

  if (hasControlChars(endpoint) || (apiBase ? hasControlChars(apiBase) : false)) {
    throw new Error(`Untrusted download URL: dangerous scheme or protocol-relative URL in ${endpoint}`);
  }
  const trimmedEndpoint = endpoint.trim();
  const base = (apiBase ?? "").trim();
  const isAbsoluteHttp = /^https?:\/\//i.test(trimmedEndpoint);
  const fullEndpoint = isAbsoluteHttp ? trimmedEndpoint : `${base}${trimmedEndpoint}`;

  // Security check: Validate origin before attaching Bearer token to prevent arbitrary token exfiltration
  validateDownloadOrigin(trimmedEndpoint, base);

  // SECURE DOWNLOAD: Use fetch with Authorization header to avoid token leakage in logs/history
  const response = await fetch(`${fullEndpoint}?${new URLSearchParams(queryParams).toString()}`, {
    method: 'GET',
    headers: { 'Authorization': `Bearer ${token}` },
    ...(signal ? { signal } : {}),
  });

  if (!response.ok) throw new Error(`Download failed: ${response.statusText}`);

  const blob = await response.blob();
  triggerBlobDownload(blob, filename);
}

/** Backward-compatible alias for downloadFileSecurely */
export const downloadFromBackend = downloadFileSecurely;

/** Backward-compatible shorthand */
export function exportToCSV(data: Record<string, unknown>[], filename: string): void {
  void exportData(data, filename, "csv");
}

// ─── Internal ─────────────────────────────────────────────────────────────────

function triggerDownload(blob: Blob, filename: string) {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    if (a.parentNode) {
      a.parentNode.removeChild(a);
    }
    URL.revokeObjectURL(url);
  }, 200);
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

function isDangerousSchemeOrRelativeAuthority(value: string): boolean {
  return (
    value.startsWith("//") ||
    value.startsWith("\\\\") ||
    value.startsWith("/\\") ||
    value.startsWith("\\/") ||
    /^(?:javascript|data|vbscript|file|blob):/i.test(value)
  );
}

function assertNotCleartextDowngrade(targetUrl: URL): void {
  if (
    typeof window !== "undefined" &&
    window.location?.protocol === "https:" &&
    targetUrl.protocol === "http:" &&
    targetUrl.hostname !== "localhost" &&
    targetUrl.hostname !== "127.0.0.1"
  ) {
    throw new Error(
      `Untrusted download URL origin: refusing to attach Bearer token to unencrypted HTTP host ${targetUrl.host}`
    );
  }
}

function parseValidatedHttpUrl(rawUrl: string, label: string, originBase?: string): URL {
  try {
    const parsed = originBase ? new URL(rawUrl, originBase) : new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error(`Untrusted download URL scheme: ${parsed.protocol}`);
    }
    return parsed;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Untrusted download URL")) {
      throw err;
    }
    throw new Error(`Invalid download ${label} URL: ${rawUrl}`);
  }
}

function validateDownloadOrigin(endpoint: string, base?: string): void {
  const hasUnsafeInput =
    hasControlChars(endpoint) ||
    Boolean(base && hasControlChars(base)) ||
    isDangerousSchemeOrRelativeAuthority(endpoint) ||
    Boolean(base && isDangerousSchemeOrRelativeAuthority(base));

  if (hasUnsafeInput) {
    throw new Error(`Untrusted download URL: dangerous scheme or protocol-relative URL in ${endpoint}`);
  }

  const originBase =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "http://localhost";

  if (!/^https?:\/\//i.test(endpoint)) {
    if (base) {
      assertNotCleartextDowngrade(parseValidatedHttpUrl(base, "base", originBase));
    }
    return;
  }

  assertNotCleartextDowngrade(parseValidatedHttpUrl(endpoint, "endpoint"));
  if (base) {
    parseValidatedHttpUrl(base, "base", originBase);
  }
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const downloadUrl = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = downloadUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(downloadUrl);
}
