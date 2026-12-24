/**
 * @file pdf-viewer-actions.ts — Pure pdf.js security options, URL sanitization,
 * iOS-safe canvas backing clamp, and download/print browser action helpers shared
 * by PdfCanvasViewer & PdfViewer.
 */

import { DEFAULT_PDF_VIEWER_LABELS } from "./pdf-labels";

export interface PdfDocumentSecurityOptions {
  enableScripting: boolean;
  isEvalSupported: boolean;
  disableAutoFetch: boolean;
  disableRange: boolean;
  disableStream: boolean;
  enableXfa: boolean;
  useSystemFonts: boolean;
  withCredentials: boolean;
}

export const SANDBOXED_PDF_DOCUMENT_OPTIONS: Readonly<PdfDocumentSecurityOptions> = Object.freeze({
  enableScripting: false,
  isEvalSupported: false,
  disableAutoFetch: true,
  disableRange: true,
  disableStream: true,
  enableXfa: false,
  useSystemFonts: false,
  withCredentials: false,
});

/** Maximum backing canvas edge length (px) to stay within iOS Safari / WebKit limits. */
export const PDF_CANVAS_MAX_DIMENSION = 4096;

/** Maximum backing canvas pixel area (16.7 MP = 4096 × 4096) to prevent iOS Safari blank canvas / Jetsam OOM. */
export const PDF_CANVAS_MAX_PIXELS = 16_777_216;

export interface ClampedCanvasBacking {
  outputScale: number;
  canvasWidth: number;
  canvasHeight: number;
  cssWidth: number;
  cssHeight: number;
}

/**
 * Computes HiDPI canvas backing dimensions clamped strictly within
 * `PDF_CANVAS_MAX_DIMENSION` (4096px) and `PDF_CANVAS_MAX_PIXELS` (16.7 MP),
 * while preserving full CSS viewport display dimensions.
 */
export function computeClampedCanvasBacking(
  viewportWidth: number,
  viewportHeight: number,
  dpr: number
): ClampedCanvasBacking {
  const safeW = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1;
  const safeH = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 1;
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? Math.min(dpr, 2) : 1;

  const dimScale = PDF_CANVAS_MAX_DIMENSION / Math.max(safeW, safeH);
  const areaScale = Math.sqrt(PDF_CANVAS_MAX_PIXELS / (safeW * safeH));
  const outputScale = Math.min(safeDpr, dimScale, areaScale);

  const canvasWidth = Math.max(
    1,
    Math.min(PDF_CANVAS_MAX_DIMENSION, Math.floor(safeW * outputScale))
  );
  const canvasHeight = Math.max(
    1,
    Math.min(PDF_CANVAS_MAX_DIMENSION, Math.floor(safeH * outputScale))
  );

  return {
    outputScale,
    canvasWidth,
    canvasHeight,
    cssWidth: Math.max(1, Math.floor(safeW)),
    cssHeight: Math.max(1, Math.floor(safeH)),
  };
}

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

export interface PdfJsRenderParams {
  canvas?: HTMLCanvasElement | null | undefined;
  canvasContext?: CanvasRenderingContext2D | undefined;
  viewport: PdfJsViewport;
  transform?: number[] | undefined;
}

export interface PdfJsPageProxy {
  getViewport(params: { scale: number; rotation?: number | undefined }): PdfJsViewport;
  render(params: PdfJsRenderParams): PdfJsRenderTask;
  cleanup?(): boolean | void;
}

export interface PdfJsDocumentProxy {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfJsPageProxy>;
  destroy?(): Promise<void> | void;
}

export interface PdfJsLoadingTask {
  promise: Promise<PdfJsDocumentProxy>;
  destroy?(): Promise<void> | void;
}

/**
 * Structural document initialization options compatible with `pdfjs-dist` v4, v5, and v6
 * (`DocumentInitParameters`) as well as plain record test mocks (`Record<string, unknown>`).
 */
export type PdfJsDocumentInitParameters = {
  url?: string | URL | undefined;
  data?: string | number[] | ArrayBuffer | Uint8Array | undefined;
  httpHeaders?: object | undefined;
  withCredentials?: boolean | undefined;
  password?: string | undefined;
  enableScripting?: boolean | undefined;
  enableXfa?: boolean | undefined;
  isEvalSupported?: boolean | undefined;
  useSystemFonts?: boolean | undefined;
  disableAutoFetch?: boolean | undefined;
  disableRange?: boolean | undefined;
  disableStream?: boolean | undefined;
  cMapUrl?: string | undefined;
  cMapPacked?: boolean | undefined;
  iccUrl?: string | undefined;
  standardFontDataUrl?: string | undefined;
  wasmUrl?: string | undefined;
  docBaseUrl?: string | undefined;
  verbosity?: number | undefined;
};

/**
 * Structural adapter interface compatible with `pdfjs-dist` v4, v5, and v6
 * (`import * as pdfjsLib from "pdfjs-dist"`) with zero type casts.
 */
export interface PdfJsLike extends PdfJsWorkerHost {
  readonly version?: string | undefined;
  getDocument(source: PdfJsDocumentInitParameters): PdfJsLoadingTask;
}

const SANDBOXED_URL_OPTION_KEYS = new Set([
  "cMapUrl",
  "standardFontDataUrl",
  "wasmUrl",
  "iccUrl",
  "docBaseUrl",
]);

function copySafeOptions(
  source: Record<string, unknown>,
  options: { sanitizeResourceUrls: boolean; omitSourceKeys?: boolean }
): Record<string, unknown> {
  const result = new Map<string, unknown>();
  for (const key of Object.keys(source)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    if (options.omitSourceKeys && (key === "url" || key === "data")) continue;
    const value = Object.getOwnPropertyDescriptor(source, key)?.value;
    if (options.sanitizeResourceUrls && SANDBOXED_URL_OPTION_KEYS.has(key)) {
      if (typeof value === "string" && isSafePdfWorkerSrc(value)) {
        result.set(key, value.trim());
      }
      continue;
    }
    result.set(key, value);
  }
  return Object.fromEntries(result);
}

/**
 * Builds document options for `pdfjs-dist` / `react-pdf`.
 * When `sandboxed` is `true` (default), hardened security flags always take precedence
 * and external resource URL options (`cMapUrl`, `standardFontDataUrl`, `wasmUrl`, `iccUrl`,
 * `docBaseUrl`) are restricted to safe relative paths, loopback `http:` dev URLs, or
 * credential-free `https:` URLs.
 */
export function getSandboxedPdfOptions(
  sandboxed: boolean = true,
  extraOptions?: Record<string, unknown>
): Record<string, unknown> {
  if (!sandboxed) {
    return extraOptions ? copySafeOptions(extraOptions, { sanitizeResourceUrls: false }) : {};
  }
  const base = extraOptions ? copySafeOptions(extraOptions, { sanitizeResourceUrls: true }) : {};
  return {
    ...base,
    ...SANDBOXED_PDF_DOCUMENT_OPTIONS,
  };
}

const WORKER_SENTINEL_ORIGIN = "https://abeta.invalid";

function isLoopbackHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h === "::1") return true;
  return (
    h.endsWith(".localhost") &&
    h.length > 10 &&
    h
      .slice(0, -10)
      .split(".")
      .every((s) => /^[a-z0-9-]+$/.test(s) && !s.startsWith("-") && !s.endsWith("-"))
  );
}

function isLocalHttpDevOrigin(): boolean {
  return (
    typeof window !== "undefined" &&
    window.location?.protocol === "http:" &&
    typeof window.location.hostname === "string" &&
    isLoopbackHostname(window.location.hostname)
  );
}

function isSafeRelativePdfPath(trimmed: string): boolean {
  try {
    const parsed = new URL(trimmed, `${WORKER_SENTINEL_ORIGIN}/`);
    return parsed.origin === WORKER_SENTINEL_ORIGIN && !parsed.pathname.startsWith("//");
  } catch {
    return false;
  }
}

export function isSafePdfWorkerSrc(workerSrc: string): boolean {
  if (typeof workerSrc !== "string" || hasControlChars(workerSrc)) return false;
  const trimmed = workerSrc.trim();
  if (!trimmed || trimmed.includes("\\") || trimmed.startsWith("//")) return false;
  if (trimmed.startsWith("/") || !hasSchemePrefix(trimmed)) {
    return isSafeRelativePdfPath(trimmed);
  }
  try {
    const parsed = new URL(trimmed);
    if (!isSafeHttpParsed(parsed, trimmed)) return false;
    return (
      parsed.protocol === "https:" ||
      (parsed.protocol === "http:" &&
        isLocalHttpDevOrigin() &&
        isLoopbackHostname(parsed.hostname))
    );
  } catch {
    return false;
  }
}

/**
 * Explicitly configures a validated consumer-owned worker URL — including relative paths
 * (e.g. Vite `?url` local bundles), credential-free `https:` URLs, or loopback `http:` dev
 * URLs (`http://localhost`, `http://*.localhost` RFC 6761, `http://127.0.0.1`, `http://[::1]`,
 * strictly when the current page itself is served over a local `http:` loopback dev origin) —
 * on a pdf.js host without ever mutating global state with third-party CDN defaults or unsafe
 * schemes (`javascript:`, `data:`, `blob:`, non-loopback `http:`, `//`). On `https:` production
 * pages, all `http:` worker and resource URLs are rejected fail-closed.
 */
export function configurePdfWorker(
  workerSrc: string | undefined,
  targetPdfjs: PdfJsWorkerHost | undefined
): void {
  if (typeof window === "undefined") return;
  if (typeof workerSrc !== "string" || !targetPdfjs?.GlobalWorkerOptions) return;
  if (!isSafePdfWorkerSrc(workerSrc)) return;
  const trimmed = workerSrc.trim();
  let resolved = trimmed;
  if (hasSchemePrefix(trimmed)) {
    try {
      resolved = new URL(trimmed).href;
    } catch {
      return;
    }
  }
  targetPdfjs.GlobalWorkerOptions.workerSrc = resolved;
}

export function toPdfError(err: unknown): Error {
  if (err instanceof Error) return err;
  return new Error(typeof err === "string" ? err : "Failed to load PDF document");
}

/** Safely invokes `.destroy?.()` on a pdf.js document or loading task without unhandled rejections. */
export function safeDestroyPdfTarget(
  target: { destroy?: () => Promise<void> | void } | null | undefined
): void {
  if (!target?.destroy) return;
  try {
    void Promise.resolve(target.destroy()).catch(() => {});
  } catch {
    // Ignore synchronous destroy errors during unmount/cancellation cleanup
  }
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const c = value.charCodeAt(i);
    if (c <= 0x1f || (c >= 0x7f && c <= 0x9f)) return true;
  }
  return false;
}

function hasAuthorityUserinfo(url: string): boolean {
  const schemeEnd = url.indexOf("://");
  if (schemeEnd === -1) return false;
  const afterScheme = url.slice(schemeEnd + 3);
  const pathStart = afterScheme.search(/[/?#\\]/);
  const authority = pathStart === -1 ? afterScheme : afterScheme.slice(0, pathStart);
  return authority.includes("@");
}

function isSafeHttpParsed(parsed: URL, raw: string): boolean {
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  if (!/^https?:\/\//i.test(raw) || /^https?:\/\/\//i.test(raw)) return false;
  if (!parsed.hostname || parsed.username || parsed.password) return false;
  return !hasAuthorityUserinfo(raw);
}

function hasSchemePrefix(value: string): boolean {
  const firstDelimiter = value.search(/[/?#]/);
  const prefix = firstDelimiter === -1 ? value : value.slice(0, firstDelimiter);
  return prefix.includes(":");
}

export function isSafePdfUrl(url: string): boolean {
  if (typeof url !== "string" || hasControlChars(url)) return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.includes("\\") || trimmed.startsWith("//")) return false;
  if (trimmed.startsWith("/") || !hasSchemePrefix(trimmed)) {
    return isSafeRelativePdfPath(trimmed);
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return isSafeHttpParsed(parsed, trimmed);
    }
    if (parsed.protocol !== "blob:") return false;
    const inner = parsed.pathname;
    if (inner.startsWith("null/") || inner.includes("\\")) return false;
    return isSafeHttpParsed(new URL(inner), inner);
  } catch {
    return false;
  }
}

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d] as const;

const hasPdfMagic = (bytes: Uint8Array): boolean =>
  bytes.byteLength >= 5 && PDF_MAGIC.every((b, i) => bytes.at(i) === b);

const isPdfMime = (ct: string | null | undefined): boolean =>
  typeof ct === "string" && (ct.split(";", 1)[0] ?? "").trim().toLowerCase() === "application/pdf";

async function readLeadingBytes(blob: Blob): Promise<Uint8Array | null> {
  try {
    const slice = typeof blob.slice === "function" ? blob.slice(0, 5) : blob;
    if (typeof slice.arrayBuffer === "function") return new Uint8Array(await slice.arrayBuffer());
    if (typeof FileReader === "undefined") return null;
    return await new Promise<Uint8Array | null>((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result instanceof ArrayBuffer ? new Uint8Array(r.result) : null);
      r.onerror = () => resolve(null);
      r.readAsArrayBuffer(slice);
    });
  } catch {
    return null;
  }
}

async function resolveVerifiedPrintBlobUrl(file: string | File): Promise<string | null> {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return null;
  if (typeof file !== "string") {
    if (!isPdfMime(file.type)) return null;
    const head = await readLeadingBytes(file);
    if (!head || !hasPdfMagic(head)) return null;
    try {
      return URL.createObjectURL(file);
    } catch {
      return null;
    }
  }
  if (!isSafePdfUrl(file) || typeof fetch !== "function") return null;
  const safeUrl = file.trim();
  try {
    const res = await fetch(safeUrl, { method: "GET" });
    if (!res.ok || !isPdfMime(res.headers?.get?.("content-type"))) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    return hasPdfMagic(bytes)
      ? URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }))
      : null;
  } catch {
    return null;
  }
}

const PDF_BLOB_REVOKE_DELAY_MS = 10_000;
const PDF_PRINT_FALLBACK_CLEANUP_MS = 60_000;

function safeRevokeObjectUrl(url: string): void {
  if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore teardown errors in restricted or stubbed environments
    }
  }
}

export function triggerPdfDownload(file: string | File): void {
  if (typeof document === "undefined") return;
  let href: string;
  let download: string;
  let blobUrl: string | null = null;
  if (typeof file === "string") {
    if (!isSafePdfUrl(file)) return;
    const safeUrl = file.trim();
    href = safeUrl;
    const base = safeUrl.split(/[?#]/, 1)[0] ?? "";
    download = base.split("/").pop()?.trim() || "document.pdf";
  } else {
    if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return;
    try {
      blobUrl = URL.createObjectURL(file);
    } catch {
      return;
    }
    href = blobUrl;
    download = file.name.trim() || "document.pdf";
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
  if (blobUrl) {
    const toRevoke = blobUrl;
    setTimeout(() => safeRevokeObjectUrl(toRevoke), PDF_BLOB_REVOKE_DELAY_MS);
  }
}

function createHiddenPrintIframe(src: string): HTMLIFrameElement {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText =
    "position:fixed;width:0;height:0;opacity:0;border:0;pointer-events:none";
  iframe.src = src;
  return iframe;
}

export async function triggerPdfPrint(file: string | File): Promise<void> {
  if (typeof document === "undefined" || !document.body) return;

  const src = await resolveVerifiedPrintBlobUrl(file);
  if (!src) return;

  let blobUrl: string | null = src;

  const iframe = createHiddenPrintIframe(src);
  let cleaned = false;
  let printDelayTimer: ReturnType<typeof setTimeout> | null = null;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  let boundWin: Window | null = null;

  const scheduleBlobRevoke = (delayMs: number) => {
    if (!blobUrl) return;
    const toRevoke = blobUrl;
    blobUrl = null;
    setTimeout(() => safeRevokeObjectUrl(toRevoke), delayMs);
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
  documentOptions: Record<string, unknown>,
  unsafeUrlMessage: string = DEFAULT_PDF_VIEWER_LABELS.unsafeUrlMessage
): Promise<PdfJsDocumentInitParameters> {
  const cleanOptions = copySafeOptions(documentOptions, {
    sanitizeResourceUrls: false,
    omitSourceKeys: true,
  });
  if (typeof file === "string") {
    if (!isSafePdfUrl(file)) {
      const resolvedMessage =
        typeof unsafeUrlMessage === "string" && unsafeUrlMessage.trim().length > 0
          ? unsafeUrlMessage.trim()
          : DEFAULT_PDF_VIEWER_LABELS.unsafeUrlMessage;
      throw new Error(resolvedMessage);
    }
    return { ...cleanOptions, url: file.trim() };
  }
  const buffer = await file.arrayBuffer();
  return { ...cleanOptions, data: new Uint8Array(buffer) };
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

/** Shallow own-key `Object.is` comparison used when `documentOptions` contains non-plain objects. */
export function shallowEqualOwnKeys(
  a: Record<string, unknown> | undefined,
  b: Record<string, unknown> | undefined
): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    const valA = Object.getOwnPropertyDescriptor(a, key)?.value;
    const valB = Object.getOwnPropertyDescriptor(b, key)?.value;
    if (!Object.is(valA, valB)) return false;
  }
  return true;
}
