/**
 * @file pdf-viewer-actions.ts — Pure pdf.js security options, URL sanitization,
 * and download/print browser action helpers shared by PdfCanvasViewer & PdfViewer.
 */

export interface PdfDocumentSecurityOptions {
  enableScripting: boolean;
  isEvalSupported: boolean;
  disableAutoFetch: boolean;
  disableRange: boolean;
}

export const SANDBOXED_PDF_DOCUMENT_OPTIONS: Readonly<PdfDocumentSecurityOptions> = Object.freeze({
  enableScripting: false,
  isEvalSupported: false,
  disableAutoFetch: true,
  disableRange: true,
});

export interface PdfJsWorkerHost {
  GlobalWorkerOptions?: {
    workerSrc: string;
  };
}

export interface PdfJsViewport {
  width: number;
  height: number;
}

export interface PdfJsRenderTask {
  promise: Promise<void>;
  cancel?: () => void;
}

export interface PdfJsPageProxy {
  getViewport: (params: { scale: number; rotation?: number }) => PdfJsViewport;
  render: (params: {
    canvasContext: CanvasRenderingContext2D;
    viewport: PdfJsViewport;
    transform?: number[];
  }) => PdfJsRenderTask;
}

export interface PdfJsDocumentProxy {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfJsPageProxy>;
  destroy?: () => Promise<void> | void;
}

export interface PdfJsLoadingTask {
  promise: Promise<PdfJsDocumentProxy>;
  destroy?: () => Promise<void> | void;
}

/**
 * Structural adapter interface compatible with `pdfjs-dist` v4, v5, and v6
 * (`import * as pdfjsLib from "pdfjs-dist"`).
 */
export interface PdfJsLike extends PdfJsWorkerHost {
  getDocument: (
    source: Record<string, unknown> | string | Uint8Array | ArrayBuffer
  ) => PdfJsLoadingTask;
}

/**
 * Builds document options for `pdfjs-dist` / `react-pdf`.
 * When `sandboxed` is `true` (default), hardened security flags always take precedence.
 */
export function getSandboxedPdfOptions(
  sandboxed: boolean = true,
  extraOptions?: Record<string, unknown>
): Record<string, unknown> {
  const base = extraOptions ? { ...extraOptions } : {};
  if (!sandboxed) {
    return base;
  }
  return {
    ...base,
    ...SANDBOXED_PDF_DOCUMENT_OPTIONS,
  };
}

/**
 * Explicitly configures a consumer-owned worker URL (e.g. Vite `?url` local bundle)
 * on a pdf.js host without ever mutating global state with third-party CDN URLs.
 */
export function configurePdfWorker(
  workerSrc: string | undefined,
  targetPdfjs: PdfJsWorkerHost | undefined
): void {
  if (typeof window === "undefined") return;
  const trimmed = typeof workerSrc === "string" ? workerSrc.trim() : "";
  if (!trimmed || !targetPdfjs?.GlobalWorkerOptions) return;
  targetPdfjs.GlobalWorkerOptions.workerSrc = trimmed;
}

export function toPdfError(err: unknown): Error {
  if (err instanceof Error) return err;
  return new Error(typeof err === "string" ? err : "Failed to load PDF document");
}

function hasAsciiControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * Validates that a PDF URL is safe for download/print actions.
 * Allows only `blob:`, `http:`, `https:`, or single-leading-slash relative paths.
 * Rejects protocol-relative (`//`), backslash-relative (`/\`), `javascript:`, `data:`, and ASCII control chars.
 */
export function isSafePdfUrl(url: string): boolean {
  if (typeof url !== "string" || hasAsciiControlChars(url)) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/")) {
    return /^\/(?![/\\])/.test(trimmed);
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:" || parsed.protocol === "blob:";
  } catch {
    return false;
  }
}

const PDF_BLOB_REVOKE_DELAY_MS = 10_000;
const PDF_PRINT_FALLBACK_CLEANUP_MS = 60_000;

export function triggerPdfDownload(file: string | File): void {
  if (typeof document === "undefined") return;
  if (typeof file === "string") {
    if (!isSafePdfUrl(file)) return;
    const a = document.createElement("a");
    a.href = file;
    a.rel = "noopener noreferrer";
    a.download = file.split("/").pop() || "document.pdf";
    a.click();
    return;
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener noreferrer";
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), PDF_BLOB_REVOKE_DELAY_MS);
}

export function triggerPdfPrint(file: string | File): void {
  if (typeof document === "undefined") return;
  let blobUrl: string | null = null;
  let src = "";

  if (typeof file === "string") {
    if (!isSafePdfUrl(file)) return;
    src = file;
  } else {
    blobUrl = URL.createObjectURL(file);
    src = blobUrl;
  }

  const iframe = document.createElement("iframe");
  iframe.style.display = "none";
  iframe.src = src;

  let cleaned = false;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  let boundWin: Window | null = null;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (fallbackTimer !== null) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    boundWin?.removeEventListener?.("afterprint", cleanup);
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
    if (blobUrl) {
      const toRevoke = blobUrl;
      blobUrl = null;
      setTimeout(() => URL.revokeObjectURL(toRevoke), 1000);
    }
  };

  const triggerPrint = () => {
    boundWin = iframe.contentWindow;
    boundWin?.addEventListener?.("afterprint", cleanup, { once: true });
    fallbackTimer = setTimeout(cleanup, PDF_PRINT_FALLBACK_CLEANUP_MS);
    try {
      boundWin?.print();
    } catch {
      cleanup();
    }
  };

  iframe.onload = () => setTimeout(triggerPrint, 100);
  iframe.onerror = cleanup;
  document.body.appendChild(iframe);
}

export async function buildPdfJsSource(
  file: string | File,
  documentOptions: Record<string, unknown>
): Promise<Record<string, unknown>> {
  if (typeof file === "string") {
    return { ...documentOptions, url: file };
  }
  const buffer = await file.arrayBuffer();
  return { ...documentOptions, data: new Uint8Array(buffer) };
}

export function serializeStablePdfOptionsKey(options?: Record<string, unknown>): string | null {
  if (!options) return "[]";
  const entries: Array<[string, unknown]> = [];
  for (const key of Object.keys(options).sort()) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    const value = Object.getOwnPropertyDescriptor(options, key)?.value;
    if (value === undefined) continue;
    if (
      typeof value === "function" ||
      typeof value === "symbol" ||
      (typeof value === "object" && value !== null && ArrayBuffer.isView(value))
    ) {
      return null;
    }
    entries.push([key, value]);
  }
  try {
    return JSON.stringify(entries);
  } catch {
    return null;
  }
}
