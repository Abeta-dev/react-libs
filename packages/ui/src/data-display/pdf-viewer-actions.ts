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
    const c = value.charCodeAt(i);
    if (c < 32 || c === 127) return true;
  }
  return false;
}

/**
 * Allows only `http:`, `https:`, valid-origin `blob:`, or single-slash relative paths.
 */
export function isSafePdfUrl(url: string): boolean {
  if (typeof url !== "string" || hasAsciiControlChars(url)) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/")) return /^\/(?![/\\])/.test(trimmed);
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return true;
    if (parsed.protocol !== "blob:") return false;
    const inner = parsed.pathname;
    if (inner.startsWith("null/")) return inner.length > 5 && !inner.includes(":");
    const innerUrl = new URL(inner);
    return innerUrl.protocol === "http:" || innerUrl.protocol === "https:";
  } catch {
    return false;
  }
}

const PDF_BLOB_REVOKE_DELAY_MS = 10_000;
const PDF_PRINT_FALLBACK_CLEANUP_MS = 60_000;

export function triggerPdfDownload(file: string | File): void {
  if (typeof document === "undefined") return;
  let href: string;
  let download: string;
  let blobUrl: string | null = null;
  if (typeof file === "string") {
    if (!isSafePdfUrl(file)) return;
    href = file;
    const base = file.split(/[?#]/, 1)[0] ?? "";
    download = base.split("/").pop()?.trim() || "document.pdf";
  } else {
    blobUrl = URL.createObjectURL(file);
    href = blobUrl;
    download = file.name;
  }
  const a = document.createElement("a");
  a.href = href;
  a.rel = "noopener noreferrer";
  a.download = download;
  document.body?.appendChild(a);
  try {
    a.click();
  } finally {
    a.parentNode?.removeChild(a);
  }
  if (blobUrl) setTimeout(() => URL.revokeObjectURL(blobUrl), PDF_BLOB_REVOKE_DELAY_MS);
}

function createHiddenPrintIframe(src: string): HTMLIFrameElement {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText =
    "position:fixed;width:0;height:0;opacity:0;border:0;pointer-events:none";
  iframe.src = src;
  return iframe;
}

export function triggerPdfPrint(file: string | File): void {
  if (typeof document === "undefined" || !document.body) return;
  let blobUrl: string | null = null;
  let src = "";

  if (typeof file === "string") {
    if (!isSafePdfUrl(file)) return;
    src = file;
  } else {
    blobUrl = URL.createObjectURL(file);
    src = blobUrl;
  }

  const iframe = createHiddenPrintIframe(src);
  let cleaned = false;
  let printDelayTimer: ReturnType<typeof setTimeout> | null = null;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  let boundWin: Window | null = null;

  const scheduleBlobRevoke = (delayMs: number) => {
    if (!blobUrl) return;
    const toRevoke = blobUrl;
    blobUrl = null;
    setTimeout(() => URL.revokeObjectURL(toRevoke), delayMs);
  };

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (printDelayTimer !== null) clearTimeout(printDelayTimer);
    if (fallbackTimer !== null) clearTimeout(fallbackTimer);
    printDelayTimer = null;
    fallbackTimer = null;
    try {
      boundWin?.removeEventListener?.("afterprint", cleanup);
    } catch {
      // Ignore cross-origin SecurityError during cleanup
    }
    iframe.parentNode?.removeChild(iframe);
    scheduleBlobRevoke(1000);
  };

  const triggerPrint = () => {
    if (cleaned) return;
    try {
      boundWin = iframe.contentWindow;
      boundWin?.addEventListener?.("afterprint", cleanup, { once: true });
      boundWin?.print();
    } catch {
      const opened =
        typeof window !== "undefined" && typeof window.open === "function"
          ? window.open(src, "_blank", "noopener,noreferrer")
          : null;
      if (opened) scheduleBlobRevoke(PDF_BLOB_REVOKE_DELAY_MS);
      cleanup();
    }
  };

  iframe.onload = () => {
    if (!cleaned) printDelayTimer = setTimeout(triggerPrint, 100);
  };
  iframe.onerror = cleanup;
  document.body.appendChild(iframe);
  fallbackTimer = setTimeout(cleanup, PDF_PRINT_FALLBACK_CLEANUP_MS);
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

function isPlainObject(value: object): value is Record<string, unknown> {
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function serializePlainContainer(
  value: unknown[] | Record<string, unknown>,
  seen: Set<object>
): string | null {
  seen.add(value);
  try {
    const parts: string[] = [];
    if (Array.isArray(value)) {
      for (const item of value) {
        const s = serializeCanonicalJson(item, seen);
        if (s === null) return null;
        parts.push(s);
      }
      return `[${parts.join(",")}]`;
    }
    for (const key of Object.keys(value).sort()) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
      const propVal = Object.getOwnPropertyDescriptor(value, key)?.value;
      if (propVal === undefined) continue;
      const s = serializeCanonicalJson(propVal, seen);
      if (s === null) return null;
      parts.push(`${JSON.stringify(key)}:${s}`);
    }
    return `{${parts.join(",")}}`;
  } finally {
    seen.delete(value);
  }
}

function serializeCanonicalJson(value: unknown, seen: Set<object>): string | null {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return JSON.stringify(Object.is(value, -0) ? 0 : value);
  }
  if (typeof value !== "object" || seen.has(value)) return null;
  if (!Array.isArray(value) && !isPlainObject(value)) return null;
  return serializePlainContainer(value, seen);
}

export function serializeStablePdfOptionsKey(options?: Record<string, unknown>): string | null {
  if (!options) return "{}";
  return isPlainObject(options) ? serializeCanonicalJson(options, new Set()) : null;
}
