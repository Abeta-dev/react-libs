"use client";

import * as React from "react";

import { cn } from "../lib/utils";
import {
  PdfErrorState,
  PdfLoadingState,
  PdfPaginationBar,
  PdfRenderErrorBoundary,
  PdfToolbar,
  resolveSharedPdfEngine,
} from "./pdf-controls";
import {
  resolvePdfViewerLabels,
  type PdfViewerLabels,
  type ResolvedPdfViewerLabels,
} from "./pdf-labels";
import { isSafePdfUrl, type PdfJsLike } from "./pdf-viewer-actions";
import {
  usePdfCanvasRender,
  usePdfJsDocument,
  useStablePdfOptions,
} from "./use-pdf-document";

export { PdfErrorState, PdfLoadingState } from "./pdf-controls";
export {
  DEFAULT_PDF_VIEWER_LABELS,
  resolvePdfViewerLabels,
  type PdfViewerLabels,
  type ResolvedPdfViewerLabels,
} from "./pdf-labels";
export {
  computeClampedCanvasBacking,
  configurePdfWorker,
  getSandboxedPdfOptions,
  isSafePdfUrl,
  isSafePdfWorkerSrc,
  PDF_CANVAS_MAX_DIMENSION,
  PDF_CANVAS_MAX_PIXELS,
  SANDBOXED_PDF_DOCUMENT_OPTIONS,
  triggerPdfDownload,
  triggerPdfPrint,
  type ClampedCanvasBacking,
  type PdfDocumentSecurityOptions,
  type PdfJsDocumentInitParameters,
  type PdfJsDocumentProxy,
  type PdfJsLike,
  type PdfJsLoadingTask,
  type PdfJsPageProxy,
  type PdfJsRenderParams,
  type PdfJsRenderTask,
  type PdfJsViewport,
  type PdfJsWorkerHost,
} from "./pdf-viewer-actions";

export interface PdfRendererAdapterProps {
  file: string | File;
  pageNumber: number;
  scale: number;
  rotation: number;
  maxWidth: number;
  sandboxed: boolean;
  documentOptions: Record<string, unknown>;
  workerSrc?: string | undefined;
  labels: ResolvedPdfViewerLabels;
  onLoadSuccess: (info: { numPages: number }) => void;
  onLoadError: (error: Error) => void;
}

export type PdfRendererAdapter = (props: PdfRendererAdapterProps) => React.ReactNode;

export interface PdfCanvasDocumentProps extends PdfRendererAdapterProps {
  pdfjsLib: PdfJsLike;
}

/**
 * Direct `pdfjs-dist` (v4/v5/v6) sandboxed canvas renderer with zero `react-pdf` dependency.
 *
 * Scope note: renders a sandboxed bitmap `<canvas role="img">` without a selectable text layer.
 * Use `PdfViewer` (`@abeta.dev/ui/pdf`) or supply a custom `rendererAdapter` when selectable
 * text or screen-reader text-layer parity is required.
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
  labels,
  onLoadSuccess,
  onLoadError,
}: PdfCanvasDocumentProps) {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const onLoadSuccessRef = React.useRef(onLoadSuccess);
  const onLoadErrorRef = React.useRef(onLoadError);

  React.useEffect(() => {
    onLoadSuccessRef.current = onLoadSuccess;
    onLoadErrorRef.current = onLoadError;
  }, [onLoadSuccess, onLoadError]);

  const { pdfDoc, loading } = usePdfJsDocument(
    file,
    pdfjsLib,
    workerSrc,
    documentOptions,
    onLoadSuccessRef,
    onLoadErrorRef,
    labels.unsafeUrlMessage
  );

  usePdfCanvasRender({
    pdfDoc,
    pdfjsVersion: pdfjsLib.version,
    canvasRef,
    pageNumber,
    scale,
    rotation,
    maxWidth,
    onLoadErrorRef,
  });

  if (loading) {
    return <PdfLoadingState label={labels.loading} />;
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
      <canvas ref={canvasRef} role="img" aria-label={labels.pageCanvasAriaLabel(pageNumber)} />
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
   * Consumer-provided local/bundled pdf.js worker URL (e.g. Vite `?url` import,
   * loopback `http://localhost` / `http://127.0.0.1` / `http://[::1]` dev URLs, or
   * credential-free `https:` URLs). Zero third-party CDN fallback is ever injected.
   */
  workerSrc?: string | undefined;
  /**
   * Enforces hardened pdf.js document options (`enableScripting: false`,
   * `isEvalSupported: false`, `disableAutoFetch: true`, `disableRange: true`,
   * `disableStream: true`, `enableXfa: false`, `useSystemFonts: false`,
   * `withCredentials: false`) and restricts external resource URL options
   * (`cMapUrl`, `standardFontDataUrl`, `wasmUrl`, `iccUrl`, `docBaseUrl`) to safe
   * relative paths, loopback `http:` dev URLs (`http://localhost`, `http://127.0.0.1`,
   * `http://[::1]`), or credential-free `https:` URLs.
   *
   * Note: disabling range/stream fetching trades incremental streaming on very large PDFs
   * for single-request sandbox predictability, and `useSystemFonts: false` avoids OS font
   * fingerprinting (supply a local `standardFontDataUrl` if non-embedded standard-14 fonts
   * require exact glyph metrics). Defaults to `true`.
   */
  sandboxed?: boolean | undefined;
  /** Optional extra pdf.js document options merged with sandbox defaults */
  documentOptions?: Record<string, unknown> | undefined;
  /** Direct `pdfjs-dist` (v4/v5/v6) module adapter (requires zero `react-pdf`) */
  pdfjsLib?: PdfJsLike | undefined;
  /**
   * Indicates that the consumer is asynchronously loading the PDF engine module
   * (e.g. via dynamic `import("pdfjs-dist")`). While `true` and no `pdfjsLib` or
   * `rendererAdapter` has resolved yet, renders the accessible loading state instead of
   * flashing the "PDF engine not configured" error state. Default: `false`.
   */
  isLoadingEngine?: boolean | undefined;
  /** Custom PDF renderer strategy adapter */
  rendererAdapter?: PdfRendererAdapter | undefined;
  /** Localized labels for all visible and ARIA strings. */
  labels?: PdfViewerLabels | undefined;
  /** Callback when loading succeeds */
  onLoadSuccess?: ((numPages: number) => void) | undefined;
  /** Callback when loading fails */
  onLoadError?: ((error: Error) => void) | undefined;
}

function roundZoomScale(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1.0;
  const rounded = Math.round(value * 10) / 10;
  return rounded <= 0 ? 0.1 : rounded;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

interface PdfKeyboardShortcutOptions {
  disabled: boolean;
  numPages: number | null;
  onPrevious: () => void;
  onNext: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
}

function usePdfViewerKeyboardShortcuts(
  regionRef: React.RefObject<HTMLDivElement | null>,
  { disabled, numPages, onPrevious, onNext, onZoomIn, onZoomOut, onResetZoom }: PdfKeyboardShortcutOptions
): void {
  React.useEffect(() => {
    const region = regionRef.current;
    if (!region) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (disabled || event.ctrlKey || event.metaKey || event.altKey || isEditableTarget(event.target)) {
        return;
      }
      if ((event.key === "ArrowLeft" || event.key === "PageUp") && numPages && numPages > 1) {
        event.preventDefault();
        onPrevious();
      } else if ((event.key === "ArrowRight" || event.key === "PageDown") && numPages && numPages > 1) {
        event.preventDefault();
        onNext();
      } else if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        onZoomIn();
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        onZoomOut();
      } else if (event.key === "0") {
        event.preventDefault();
        onResetZoom();
      }
    };
    region.addEventListener("keydown", onKeyDown);
    return () => region.removeEventListener("keydown", onKeyDown);
  }, [regionRef, disabled, numPages, onPrevious, onNext, onZoomIn, onZoomOut, onResetZoom]);
}

interface PdfViewerErrorState {
  file: string | File;
  error: Error;
  isUnsafeUrl: boolean;
}

interface PdfViewerLoadedState {
  file: string | File;
  numPages: number;
}

function usePdfViewerFrameState(file: string | File, scale: number) {
  const [loadedState, setLoadedState] = React.useState<PdfViewerLoadedState | null>(null);
  const [pageNumber, setPageNumber] = React.useState<number>(1);
  const [errorState, setErrorState] = React.useState<PdfViewerErrorState | null>(null);
  const [currentScale, setCurrentScale] = React.useState(() => roundZoomScale(scale));
  const [rotation, setRotation] = React.useState(0);
  const prevFileRef = React.useRef(file);

  const numPages = loadedState?.file === file ? loadedState.numPages : null;
  const error = errorState?.file === file ? errorState.error : null;
  const isUnsafeUrlError = errorState?.file === file ? errorState.isUnsafeUrl : false;

  React.useEffect(() => {
    setCurrentScale(roundZoomScale(scale));
  }, [scale]);

  React.useEffect(() => {
    if (prevFileRef.current !== file) {
      prevFileRef.current = file;
      setPageNumber(1);
      setRotation(0);
      setErrorState(null);
      setLoadedState(null);
    }
  }, [file]);

  const handleZoomOut = React.useCallback(
    () => setCurrentScale((s) => Math.max(roundZoomScale(s - 0.2), 0.5)),
    []
  );
  const handleResetZoom = React.useCallback(() => setCurrentScale(1.0), []);
  const handleZoomIn = React.useCallback(
    () => setCurrentScale((s) => Math.min(roundZoomScale(s + 0.2), 3.0)),
    []
  );
  const handleRotate = React.useCallback(() => setRotation((r) => (r + 90) % 360), []);
  const handlePrevious = React.useCallback(() => setPageNumber((p) => Math.max(p - 1, 1)), []);
  const handleNext = React.useCallback(
    () => setPageNumber((p) => (numPages ? Math.min(p + 1, numPages) : p)),
    [numPages]
  );

  return {
    numPages,
    setLoadedState,
    pageNumber,
    setPageNumber,
    error,
    isUnsafeUrlError,
    setErrorState,
    currentScale,
    rotation,
    handleZoomOut,
    handleResetZoom,
    handleZoomIn,
    handleRotate,
    handlePrevious,
    handleNext,
  };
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
  labels: labelOverrides,
  onLoadSuccess,
  onLoadError,
  renderEngine,
}: PdfCanvasViewerProps & { renderEngine: PdfRendererAdapter }) {
  const labels = React.useMemo(() => resolvePdfViewerLabels(labelOverrides), [labelOverrides]);
  const state = usePdfViewerFrameState(file, scale);
  const { setLoadedState, setPageNumber, setErrorState } = state;
  const mergedOptions = useStablePdfOptions(sandboxed, documentOptions);
  const regionRef = React.useRef<HTMLDivElement | null>(null);

  const handleDocumentLoadSuccess = React.useCallback(
    ({ numPages: loadedPages }: { numPages: number }) => {
      setLoadedState({ file, numPages: loadedPages });
      setPageNumber(1);
      setErrorState(null);
      onLoadSuccess?.(loadedPages);
    },
    [file, setLoadedState, setPageNumber, setErrorState, onLoadSuccess]
  );

  const handleDocumentLoadError = React.useCallback(
    (err: Error) => {
      const isUnsafeUrl = typeof file === "string" && !isSafePdfUrl(file);
      setErrorState({ file, error: err, isUnsafeUrl });
      onLoadError?.(err);
    },
    [file, setErrorState, onLoadError]
  );

  usePdfViewerKeyboardShortcuts(regionRef, {
    disabled: Boolean(state.error),
    numPages: state.numPages,
    onPrevious: state.handlePrevious,
    onNext: state.handleNext,
    onZoomIn: state.handleZoomIn,
    onZoomOut: state.handleZoomOut,
    onResetZoom: state.handleResetZoom,
  });

  const displayedErrorMessage = state.isUnsafeUrlError
    ? labels.unsafeUrlMessage
    : (state.error?.message ?? "");

  return (
    <div
      ref={regionRef}
      role="region"
      aria-label={labels.viewerRegionAriaLabel}
      className={cn(
        "rounded-xl border bg-card text-card-foreground shadow relative flex flex-col items-center overflow-hidden bg-muted/20",
        className
      )}
    >
      {!state.error && (
        <PdfToolbar
          file={file}
          showDownload={showDownload}
          showPrint={showPrint}
          labels={labels}
          onZoomOut={state.handleZoomOut}
          onResetZoom={state.handleResetZoom}
          onZoomIn={state.handleZoomIn}
          onRotate={state.handleRotate}
        />
      )}
      <div className="w-full flex justify-center p-4 overflow-auto shrink-0 max-h-[70vh]">
        {state.error ? (
          <PdfErrorState title={labels.errorTitle} message={displayedErrorMessage} />
        ) : (
          <PdfRenderErrorBoundary errorTitle={labels.errorTitle} onError={handleDocumentLoadError}>
            {renderEngine({
              file,
              pageNumber: state.pageNumber,
              scale: state.currentScale,
              rotation: state.rotation,
              maxWidth,
              sandboxed,
              documentOptions: mergedOptions,
              workerSrc,
              labels,
              onLoadSuccess: handleDocumentLoadSuccess,
              onLoadError: handleDocumentLoadError,
            })}
          </PdfRenderErrorBoundary>
        )}
      </div>
      {state.numPages && state.numPages > 1 && !state.error && (
        <PdfPaginationBar
          pageNumber={state.pageNumber}
          numPages={state.numPages}
          labels={labels}
          onPrevious={state.handlePrevious}
          onNext={state.handleNext}
        />
      )}
    </div>
  );
}

/**
 * Zero-`react-pdf`, CSP-safe sandboxed PDF viewer powered directly by an injected
 * `pdfjs-dist` (v4/v5/v6) module or custom `rendererAdapter`.
 */
export function PdfCanvasViewer({
  pdfjsLib,
  isLoadingEngine = false,
  rendererAdapter,
  ...props
}: PdfCanvasViewerProps) {
  const renderEngine = React.useCallback<PdfRendererAdapter>(
    (engineProps) => {
      const shared = resolveSharedPdfEngine(engineProps, {
        hasPdfjsLib: Boolean(pdfjsLib),
        isLoadingEngine,
        renderAdapter: rendererAdapter ? () => rendererAdapter(engineProps) : undefined,
        renderCanvasDocument: () => <PdfCanvasDocument {...engineProps} pdfjsLib={pdfjsLib!} />,
      });
      if (shared !== undefined) return shared;
      return (
        <PdfErrorState
          title={engineProps.labels.notConfiguredTitle}
          message={engineProps.labels.notConfiguredMessage}
        />
      );
    },
    [pdfjsLib, isLoadingEngine, rendererAdapter]
  );

  return <PdfViewerFrame {...props} renderEngine={renderEngine} />;
}
