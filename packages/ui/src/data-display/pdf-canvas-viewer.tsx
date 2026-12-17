"use client";

import * as React from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileWarning,
  Loader2,
  Maximize,
  Printer,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

import { Button } from "../forms/button";
import { Card } from "../layout/card";
import { ErrorBoundary } from "../feedback/error-boundary";
import { cn } from "../lib/utils";

/**
 * Hardened pdf.js document options neutralizing embedded PDF JavaScript,
 * dynamic evaluation, and unsolicited network range/auto-fetch requests.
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

export interface PdfRendererAdapterProps {
  file: string | File;
  pageNumber: number;
  scale: number;
  rotation: number;
  maxWidth: number;
  sandboxed: boolean;
  documentOptions: Record<string, unknown>;
  workerSrc?: string | undefined;
  onLoadSuccess: (info: { numPages: number }) => void;
  onLoadError: (error: Error) => void;
}

export type PdfRendererAdapter = (props: PdfRendererAdapterProps) => React.ReactNode;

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

function toError(err: unknown): Error {
  if (err instanceof Error) return err;
  return new Error(typeof err === "string" ? err : "Failed to load PDF document");
}

function isSafePrintUrl(url: string): boolean {
  return /^(blob:|https?:|\/)/i.test(url);
}

export function triggerPdfDownload(file: string | File): void {
  if (typeof document === "undefined") return;
  if (typeof file === "string") {
    const a = document.createElement("a");
    a.href = file;
    a.download = file.split("/").pop() || "document.pdf";
    a.click();
    return;
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function triggerPdfPrint(file: string | File): void {
  if (typeof document === "undefined") return;
  let blobUrl: string | null = null;
  let src = "";

  if (typeof file === "string") {
    if (!isSafePrintUrl(file)) {
      return;
    }
    src = file;
  } else {
    blobUrl = URL.createObjectURL(file);
    src = blobUrl;
  }

  const iframe = document.createElement("iframe");
  iframe.style.display = "none";
  iframe.src = src;

  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    }, 1000);
  };

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.print();
    } finally {
      cleanup();
    }
  };

  iframe.onload = () => setTimeout(triggerPrint, 100);
  iframe.onerror = cleanup;
  document.body.appendChild(iframe);
}

export interface PdfCanvasDocumentProps extends PdfRendererAdapterProps {
  pdfjsLib: PdfJsLike;
}

async function buildPdfJsSource(
  file: string | File,
  documentOptions: Record<string, unknown>
): Promise<Record<string, unknown>> {
  if (typeof file === "string") {
    return { ...documentOptions, url: file };
  }
  const buffer = await file.arrayBuffer();
  return { ...documentOptions, data: new Uint8Array(buffer) };
}

/**
 * Direct `pdfjs-dist` (v4/v5/v6) sandboxed canvas renderer with zero `react-pdf` dependency.
 */
export function PdfCanvasDocument({
  file,
  pageNumber,
  scale,
  rotation,
  maxWidth,
  documentOptions,
  workerSrc,
  pdfjsLib,
  onLoadSuccess,
  onLoadError,
}: PdfCanvasDocumentProps) {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const [pdfDoc, setPdfDoc] = React.useState<PdfJsDocumentProxy | null>(null);
  const [loading, setLoading] = React.useState(true);

  const onLoadSuccessRef = React.useRef(onLoadSuccess);
  onLoadSuccessRef.current = onLoadSuccess;
  const onLoadErrorRef = React.useRef(onLoadError);
  onLoadErrorRef.current = onLoadError;

  React.useEffect(() => {
    configurePdfWorker(workerSrc, pdfjsLib);
  }, [workerSrc, pdfjsLib]);

  React.useEffect(() => {
    let cancelled = false;
    let loadingTask: PdfJsLoadingTask | null = null;
    let loadedDoc: PdfJsDocumentProxy | null = null;

    setLoading(true);
    setPdfDoc(null);

    const loadDocument = async () => {
      try {
        configurePdfWorker(workerSrc, pdfjsLib);
        const source = await buildPdfJsSource(file, documentOptions);
        if (cancelled) return;
        loadingTask = pdfjsLib.getDocument(source);
        const doc = await loadingTask.promise;
        if (cancelled) {
          void doc.destroy?.();
          return;
        }
        loadedDoc = doc;
        setPdfDoc(doc);
        setLoading(false);
        onLoadSuccessRef.current({ numPages: doc.numPages });
      } catch (err) {
        if (!cancelled) {
          setLoading(false);
          onLoadErrorRef.current(toError(err));
        }
      }
    };

    void loadDocument();

    return () => {
      cancelled = true;
      void loadedDoc?.destroy?.();
      void loadingTask?.destroy?.();
    };
  }, [file, pdfjsLib, workerSrc, documentOptions]);

  React.useEffect(() => {
    if (!pdfDoc) return;
    let cancelled = false;
    let renderTask: PdfJsRenderTask | null = null;

    const renderPage = async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const context = canvas.getContext("2d");
        if (!context) return;

        const baseViewport = page.getViewport({ scale: 1, rotation });
        const fitScale = baseViewport.width > 0 ? maxWidth / baseViewport.width : 1;
        const effectiveScale = fitScale * scale;
        const viewport = page.getViewport({ scale: effectiveScale, rotation });
        const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;

        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const transform = dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined;
        renderTask = page.render({
          canvasContext: context,
          viewport,
          ...(transform ? { transform } : {}),
        });
        await renderTask.promise;
      } catch (err) {
        if (!cancelled) {
          const errorObj = toError(err);
          if (errorObj.name !== "RenderingCancelledException") {
            onLoadErrorRef.current(errorObj);
          }
        }
      }
    };

    void renderPage();

    return () => {
      cancelled = true;
      renderTask?.cancel?.();
    };
  }, [pdfDoc, pageNumber, scale, rotation, maxWidth]);

  if (loading) {
    return (
      <div className="h-64 flex flex-col items-center justify-center space-y-4">
        <Loader2 className="h-8 w-8 animate-spin motion-reduce:animate-none text-primary" aria-hidden="true" />
        <p className="text-sm text-muted-foreground">Loading Document...</p>
      </div>
    );
  }

  return (
    <div
      data-testid="pdf-canvas-document"
      data-page={pageNumber}
      data-scale={scale}
      data-rotate={rotation}
      data-width={maxWidth}
      className="shadow-sm border border-border bg-background"
    >
      <canvas ref={canvasRef} aria-label={`PDF page ${pageNumber}`} />
    </div>
  );
}

export interface PdfCanvasViewerProps {
  /** The URL or File object of the PDF to render */
  file: string | File;
  /** Optional class for the outer container */
  className?: string | undefined;
  /** Maximum width of the rendered PDF page */
  maxWidth?: number | undefined;
  /** Initial scale of the PDF */
  scale?: number | undefined;
  /** Whether to show an internal download button */
  showDownload?: boolean | undefined;
  /** Whether to show a print button */
  showPrint?: boolean | undefined;
  /**
   * Consumer-provided local/bundled pdf.js worker URL (e.g. Vite `?url` import).
   * Zero third-party CDN fallback is ever injected.
   */
  workerSrc?: string | undefined;
  /**
   * Enforces hardened pdf.js document options (`enableScripting: false`,
   * `isEvalSupported: false`, `disableAutoFetch: true`, `disableRange: true`).
   * Defaults to `true`.
   */
  sandboxed?: boolean | undefined;
  /** Optional extra pdf.js document options merged with sandbox defaults */
  documentOptions?: Record<string, unknown> | undefined;
  /** Direct `pdfjs-dist` (v4/v5/v6) module adapter (requires zero `react-pdf`) */
  pdfjsLib?: PdfJsLike | undefined;
  /** Custom PDF renderer strategy adapter */
  rendererAdapter?: PdfRendererAdapter | undefined;
  /** Callback when loading succeeds */
  onLoadSuccess?: ((numPages: number) => void) | undefined;
  /** Callback when loading fails */
  onLoadError?: ((error: Error) => void) | undefined;
}

export function PdfViewerFrame({
  file,
  className,
  maxWidth = 800,
  scale = 1.0,
  showDownload = false,
  showPrint = false,
  workerSrc,
  sandboxed = true,
  documentOptions,
  onLoadSuccess,
  onLoadError,
  renderEngine,
}: PdfCanvasViewerProps & { renderEngine: PdfRendererAdapter }) {
  const [numPages, setNumPages] = React.useState<number | null>(null);
  const [pageNumber, setPageNumber] = React.useState<number>(1);
  const [error, setError] = React.useState<Error | null>(null);
  const [currentScale, setCurrentScale] = React.useState(scale);
  const [rotation, setRotation] = React.useState(0);

  React.useEffect(() => {
    setCurrentScale(scale);
  }, [scale]);

  const prevFileRef = React.useRef(file);
  React.useEffect(() => {
    if (prevFileRef.current !== file) {
      prevFileRef.current = file;
      setPageNumber(1);
      setError(null);
      setNumPages(null);
    }
  }, [file]);

  const mergedOptions = React.useMemo(
    () => getSandboxedPdfOptions(sandboxed, documentOptions),
    [sandboxed, documentOptions]
  );

  const handleDocumentLoadSuccess = React.useCallback(
    ({ numPages: loadedPages }: { numPages: number }) => {
      setNumPages(loadedPages);
      setPageNumber(1);
      setError(null);
      onLoadSuccess?.(loadedPages);
    },
    [onLoadSuccess]
  );

  const handleDocumentLoadError = React.useCallback(
    (err: Error) => {
      setError(err);
      onLoadError?.(err);
    },
    [onLoadError]
  );

  return (
    <Card className={cn("relative flex flex-col items-center overflow-hidden bg-muted/20", className)}>
      {/* Top Controls Bar */}
      {!error && (
        <div className="absolute top-2 right-2 z-10 flex items-center gap-1 bg-background/80 backdrop-blur-md p-1 rounded-md border shadow-sm">
          <Button
            variant="ghost"
            size="icon"
            debounceSec={false}
            onClick={() => setCurrentScale((s) => Math.max(s - 0.2, 0.5))}
            className="h-7 w-7"
            aria-label="Zoom Out"
            title="Zoom Out"
          >
            <ZoomOut className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            debounceSec={false}
            onClick={() => setCurrentScale(1.0)}
            className="h-7 w-7"
            aria-label="Reset Zoom"
            title="Fit Page"
          >
            <Maximize className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            debounceSec={false}
            onClick={() => setCurrentScale((s) => Math.min(s + 0.2, 3.0))}
            className="h-7 w-7"
            aria-label="Zoom In"
            title="Zoom In"
          >
            <ZoomIn className="h-4 w-4" aria-hidden="true" />
          </Button>
          <div className="w-px h-4 bg-border mx-1" />
          <Button
            variant="ghost"
            size="icon"
            debounceSec={false}
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="h-7 w-7"
            aria-label="Rotate"
            title="Rotate"
          >
            <RotateCw className="h-4 w-4" aria-hidden="true" />
          </Button>

          {showDownload && (
            <>
              <div className="w-px h-4 bg-border mx-1" />
              <Button
                variant="ghost"
                size="icon"
                onClick={() => triggerPdfDownload(file)}
                className="h-7 w-7 text-primary hover:text-primary hover:bg-primary/10"
                aria-label="Download"
                title="Download"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
              </Button>
            </>
          )}

          {showPrint && (
            <>
              {!showDownload && <div className="w-px h-4 bg-border mx-1" />}
              <Button
                variant="ghost"
                size="icon"
                onClick={() => triggerPdfPrint(file)}
                className="h-7 w-7 text-primary hover:text-primary hover:bg-primary/10"
                aria-label="Print"
                title="Print"
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
              </Button>
            </>
          )}
        </div>
      )}

      {/* PDF Viewport */}
      <div className="w-full flex justify-center p-4 overflow-auto shrink-0 max-h-[70vh]">
        {error ? (
          <div className="h-48 w-full max-w-sm flex flex-col items-center justify-center text-center p-6 space-y-3" role="alert">
            <FileWarning className="w-10 h-10 text-destructive" aria-hidden="true" />
            <div>
              <p className="font-semibold text-foreground">Failed to load PDF</p>
              <p className="text-sm text-muted-foreground">{error.message}</p>
            </div>
          </div>
        ) : (
          <ErrorBoundary
            onError={(err) => {
              setError(err);
              onLoadError?.(err);
            }}
            fallback={({ error: err }) => (
              <div className="h-48 w-full max-w-sm flex flex-col items-center justify-center text-center p-6 space-y-3" role="alert">
                <FileWarning className="w-10 h-10 text-destructive" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-foreground">Failed to load PDF</p>
                  <p className="text-sm text-muted-foreground">{err.message}</p>
                </div>
              </div>
            )}
          >
            {renderEngine({
              file,
              pageNumber,
              scale: currentScale,
              rotation,
              maxWidth,
              sandboxed,
              documentOptions: mergedOptions,
              workerSrc,
              onLoadSuccess: handleDocumentLoadSuccess,
              onLoadError: handleDocumentLoadError,
            })}
          </ErrorBoundary>
        )}
      </div>

      {/* Bottom Pagination Controls */}
      {numPages && numPages > 1 && !error && (
        <div className="w-full border-t bg-background p-3 flex items-center justify-between">
          <Button
            variant="outline"
            size="sm"
            debounceSec={false}
            onClick={() => setPageNumber((p) => Math.max(p - 1, 1))}
            disabled={pageNumber <= 1}
          >
            <ChevronLeft className="h-4 w-4 mr-1" aria-hidden="true" /> Previous
          </Button>
          <p className="text-sm text-muted-foreground font-medium">
            Page {pageNumber} of {numPages}
          </p>
          <Button
            variant="outline"
            size="sm"
            debounceSec={false}
            onClick={() => setPageNumber((p) => Math.min(p + 1, numPages))}
            disabled={pageNumber >= numPages}
          >
            Next <ChevronRight className="h-4 w-4 ml-1" aria-hidden="true" />
          </Button>
        </div>
      )}
    </Card>
  );
}

/**
 * Zero-`react-pdf`, CSP-safe sandboxed PDF viewer powered directly by an injected
 * `pdfjs-dist` (v4/v5/v6) module or custom `rendererAdapter`.
 */
export function PdfCanvasViewer({
  pdfjsLib,
  rendererAdapter,
  ...props
}: PdfCanvasViewerProps) {
  const renderEngine = React.useCallback<PdfRendererAdapter>(
    (engineProps) => {
      if (rendererAdapter) {
        return rendererAdapter(engineProps);
      }
      if (!pdfjsLib) {
        return (
          <div className="h-48 w-full max-w-sm flex flex-col items-center justify-center text-center p-6 space-y-3" role="alert">
            <FileWarning className="w-10 h-10 text-destructive" aria-hidden="true" />
            <div>
              <p className="font-semibold text-foreground">PDF engine not configured</p>
              <p className="text-sm text-muted-foreground">
                Pass a `pdfjsLib` (`pdfjs-dist`) module or `rendererAdapter` alongside a local `workerSrc`.
              </p>
            </div>
          </div>
        );
      }
      return <PdfCanvasDocument {...engineProps} pdfjsLib={pdfjsLib} />;
    },
    [pdfjsLib, rendererAdapter]
  );

  return <PdfViewerFrame {...props} renderEngine={renderEngine} />;
}
