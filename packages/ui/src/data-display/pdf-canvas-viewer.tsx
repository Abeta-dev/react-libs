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
import { cn } from "../lib/utils";
import {
  buildPdfJsSource,
  configurePdfWorker,
  getSandboxedPdfOptions,
  isSafePdfUrl,
  SANDBOXED_PDF_DOCUMENT_OPTIONS,
  serializeStablePdfOptionsKey,
  toPdfError,
  triggerPdfDownload,
  triggerPdfPrint,
  type PdfDocumentSecurityOptions,
  type PdfJsDocumentProxy,
  type PdfJsLike,
  type PdfJsLoadingTask,
  type PdfJsPageProxy,
  type PdfJsRenderTask,
  type PdfJsViewport,
  type PdfJsWorkerHost,
} from "./pdf-viewer-actions";

export {
  configurePdfWorker,
  getSandboxedPdfOptions,
  isSafePdfUrl,
  SANDBOXED_PDF_DOCUMENT_OPTIONS,
  triggerPdfDownload,
  triggerPdfPrint,
  type PdfDocumentSecurityOptions,
  type PdfJsDocumentProxy,
  type PdfJsLike,
  type PdfJsLoadingTask,
  type PdfJsPageProxy,
  type PdfJsRenderTask,
  type PdfJsViewport,
  type PdfJsWorkerHost,
};

export interface PdfViewerLabels {
  loading?: string | undefined;
  errorTitle?: string | undefined;
  notConfiguredTitle?: string | undefined;
  notConfiguredMessage?: string | undefined;
  zoomOut?: string | undefined;
  resetZoom?: string | undefined;
  fitPage?: string | undefined;
  zoomIn?: string | undefined;
  rotate?: string | undefined;
  download?: string | undefined;
  print?: string | undefined;
  previous?: string | undefined;
  next?: string | undefined;
  pageOf?: ((page: number, total: number) => string) | undefined;
  pageCanvasAriaLabel?: ((page: number) => string) | undefined;
}

export type ResolvedPdfViewerLabels = {
  [K in keyof PdfViewerLabels]-?: NonNullable<PdfViewerLabels[K]>;
};

export const DEFAULT_PDF_VIEWER_LABELS: ResolvedPdfViewerLabels = Object.freeze({
  loading: "Loading Document...",
  errorTitle: "Failed to load PDF",
  notConfiguredTitle: "PDF engine not configured",
  notConfiguredMessage:
    "Pass a `pdfjsLib` (`pdfjs-dist`) module or `rendererAdapter` alongside a local `workerSrc`.",
  zoomOut: "Zoom Out",
  resetZoom: "Reset Zoom",
  fitPage: "Fit Page",
  zoomIn: "Zoom In",
  rotate: "Rotate",
  download: "Download",
  print: "Print",
  previous: "Previous",
  next: "Next",
  pageOf: (page: number, total: number) => `Page ${page} of ${total}`,
  pageCanvasAriaLabel: (page: number) => `PDF page ${page}`,
});

export function resolvePdfViewerLabels(labels?: PdfViewerLabels): ResolvedPdfViewerLabels {
  if (!labels) return DEFAULT_PDF_VIEWER_LABELS;
  return {
    loading: labels.loading ?? DEFAULT_PDF_VIEWER_LABELS.loading,
    errorTitle: labels.errorTitle ?? DEFAULT_PDF_VIEWER_LABELS.errorTitle,
    notConfiguredTitle: labels.notConfiguredTitle ?? DEFAULT_PDF_VIEWER_LABELS.notConfiguredTitle,
    notConfiguredMessage: labels.notConfiguredMessage ?? DEFAULT_PDF_VIEWER_LABELS.notConfiguredMessage,
    zoomOut: labels.zoomOut ?? DEFAULT_PDF_VIEWER_LABELS.zoomOut,
    resetZoom: labels.resetZoom ?? DEFAULT_PDF_VIEWER_LABELS.resetZoom,
    fitPage: labels.fitPage ?? DEFAULT_PDF_VIEWER_LABELS.fitPage,
    zoomIn: labels.zoomIn ?? DEFAULT_PDF_VIEWER_LABELS.zoomIn,
    rotate: labels.rotate ?? DEFAULT_PDF_VIEWER_LABELS.rotate,
    download: labels.download ?? DEFAULT_PDF_VIEWER_LABELS.download,
    print: labels.print ?? DEFAULT_PDF_VIEWER_LABELS.print,
    previous: labels.previous ?? DEFAULT_PDF_VIEWER_LABELS.previous,
    next: labels.next ?? DEFAULT_PDF_VIEWER_LABELS.next,
    pageOf: labels.pageOf ?? DEFAULT_PDF_VIEWER_LABELS.pageOf,
    pageCanvasAriaLabel: labels.pageCanvasAriaLabel ?? DEFAULT_PDF_VIEWER_LABELS.pageCanvasAriaLabel,
  };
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
  labels: ResolvedPdfViewerLabels;
  onLoadSuccess: (info: { numPages: number }) => void;
  onLoadError: (error: Error) => void;
}

export type PdfRendererAdapter = (props: PdfRendererAdapterProps) => React.ReactNode;

export interface PdfCanvasDocumentProps extends PdfRendererAdapterProps {
  pdfjsLib: PdfJsLike;
}

interface RenderPdfPageParams {
  pdfDoc: PdfJsDocumentProxy;
  canvas: HTMLCanvasElement;
  pageNumber: number;
  scale: number;
  rotation: number;
  maxWidth: number;
  isCancelled: () => boolean;
  onRenderTask: (task: PdfJsRenderTask) => void;
}

async function renderPdfPageToCanvas({
  pdfDoc,
  canvas,
  pageNumber,
  scale,
  rotation,
  maxWidth,
  isCancelled,
  onRenderTask,
}: RenderPdfPageParams): Promise<void> {
  const page = await pdfDoc.getPage(pageNumber);
  if (isCancelled()) return;
  const context = canvas.getContext("2d");
  if (!context) return;

  const baseViewport = page.getViewport({ scale: 1, rotation });
  const fitScale = baseViewport.width > 0 ? maxWidth / baseViewport.width : 1;
  const viewport = page.getViewport({ scale: fitScale * scale, rotation });
  const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;

  canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
  canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;

  const transform = dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined;
  const task = page.render({
    canvasContext: context,
    viewport,
    ...(transform ? { transform } : {}),
  });
  onRenderTask(task);
  await task.promise;
}

function usePdfJsDocument(
  file: string | File,
  pdfjsLib: PdfJsLike,
  workerSrc: string | undefined,
  documentOptions: Record<string, unknown>,
  onLoadSuccessRef: { readonly current: (info: { numPages: number }) => void },
  onLoadErrorRef: { readonly current: (error: Error) => void }
): { pdfDoc: PdfJsDocumentProxy | null; loading: boolean } {
  const [pdfDoc, setPdfDoc] = React.useState<PdfJsDocumentProxy | null>(null);
  const [loading, setLoading] = React.useState(true);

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
          onLoadErrorRef.current(toPdfError(err));
        }
      }
    };

    void loadDocument();
    return () => {
      cancelled = true;
      void loadedDoc?.destroy?.();
      void loadingTask?.destroy?.();
    };
  }, [file, pdfjsLib, workerSrc, documentOptions, onLoadSuccessRef, onLoadErrorRef]);

  return { pdfDoc, loading };
}

export function PdfLoadingState({ label = DEFAULT_PDF_VIEWER_LABELS.loading }: { label?: string | undefined }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="h-64 flex flex-col items-center justify-center space-y-4"
    >
      <Loader2 className="h-8 w-8 animate-spin motion-reduce:animate-none text-primary" aria-hidden="true" />
      <p className="text-sm text-muted-foreground">{label}</p>
    </div>
  );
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
    onLoadErrorRef
  );

  React.useEffect(() => {
    if (!pdfDoc) return;
    let cancelled = false;
    let renderTask: PdfJsRenderTask | null = null;
    const canvas = canvasRef.current;
    if (!canvas) return;

    void renderPdfPageToCanvas({
      pdfDoc,
      canvas,
      pageNumber,
      scale,
      rotation,
      maxWidth,
      isCancelled: () => cancelled,
      onRenderTask: (task) => {
        renderTask = task;
      },
    }).catch((err: unknown) => {
      if (!cancelled) {
        const errorObj = toPdfError(err);
        if (errorObj.name !== "RenderingCancelledException") {
          onLoadErrorRef.current(errorObj);
        }
      }
    });

    return () => {
      cancelled = true;
      renderTask?.cancel?.();
    };
  }, [pdfDoc, pageNumber, scale, rotation, maxWidth]);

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
  /** Localized labels for all visible and ARIA strings. */
  labels?: PdfViewerLabels | undefined;
  /** Callback when loading succeeds */
  onLoadSuccess?: ((numPages: number) => void) | undefined;
  /** Callback when loading fails */
  onLoadError?: ((error: Error) => void) | undefined;
}

function useStablePdfOptions(
  sandboxed: boolean,
  documentOptions?: Record<string, unknown>
): Record<string, unknown> {
  const serializedKey = serializeStablePdfOptionsKey(documentOptions);
  const [cached, setCached] = React.useState<{
    key: string | null;
    options: Record<string, unknown> | undefined;
  }>(() => ({
    key: serializedKey,
    options: serializedKey !== null ? documentOptions : undefined,
  }));

  const activeOptions =
    serializedKey !== null && cached.key === serializedKey
      ? cached.options
      : documentOptions;

  React.useEffect(() => {
    if (serializedKey !== cached.key) {
      setCached({
        key: serializedKey,
        options: serializedKey !== null ? documentOptions : undefined,
      });
    }
  }, [serializedKey, cached.key, documentOptions]);

  return React.useMemo(
    () => getSandboxedPdfOptions(sandboxed, activeOptions),
    [sandboxed, activeOptions]
  );
}

function PdfErrorState({ title, message }: { title: string; message: string }) {
  return (
    <div
      className="h-48 w-full max-w-sm flex flex-col items-center justify-center text-center p-6 space-y-3"
      role="alert"
    >
      <FileWarning className="w-10 h-10 text-destructive" aria-hidden="true" />
      <div>
        <p className="font-semibold text-foreground">{title}</p>
        <p className="text-sm text-muted-foreground">{message}</p>
      </div>
    </div>
  );
}

class PdfRenderErrorBoundary extends React.Component<
  { errorTitle: string; onError: (error: Error) => void; children: React.ReactNode },
  { error: Error | null }
> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  override componentDidCatch(error: Error): void {
    this.props.onError(error);
  }

  override render(): React.ReactNode {
    if (this.state.error) {
      return <PdfErrorState title={this.props.errorTitle} message={this.state.error.message} />;
    }
    return this.props.children;
  }
}

interface PdfToolbarProps {
  file: string | File;
  showDownload: boolean;
  showPrint: boolean;
  labels: ResolvedPdfViewerLabels;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onZoomIn: () => void;
  onRotate: () => void;
}

const TOOLBAR_BTN_CLASS = "h-11 w-11 min-h-11 min-w-11 sm:h-9 sm:w-9 sm:min-h-9 sm:min-w-9";
const TOOLBAR_ACTION_BTN_CLASS = `${TOOLBAR_BTN_CLASS} text-primary hover:text-primary hover:bg-primary/10`;

function PdfToolbar({
  file,
  showDownload,
  showPrint,
  labels,
  onZoomOut,
  onResetZoom,
  onZoomIn,
  onRotate,
}: PdfToolbarProps) {
  const controls: Array<[string, string, () => void, React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>]> = [
    [labels.zoomOut, labels.zoomOut, onZoomOut, ZoomOut],
    [labels.resetZoom, labels.fitPage, onResetZoom, Maximize],
    [labels.zoomIn, labels.zoomIn, onZoomIn, ZoomIn],
    [labels.rotate, labels.rotate, onRotate, RotateCw],
  ];
  return (
    <div className="absolute top-2 right-2 z-10 flex items-center gap-1 bg-background/80 backdrop-blur-md p-1 rounded-md border shadow-sm">
      {controls.map(([label, title, onClick, Icon], i) => (
        <React.Fragment key={label}>
          {i === 3 && <div className="w-px h-4 bg-border mx-1" />}
          <Button type="button" variant="ghost" size="icon" debounceSec={false} onClick={onClick} className={TOOLBAR_BTN_CLASS} aria-label={label} title={title}>
            <Icon className="h-4 w-4" aria-hidden={true} />
          </Button>
        </React.Fragment>
      ))}
      {showDownload && (
        <>
          <div className="w-px h-4 bg-border mx-1" />
          <Button type="button" variant="ghost" size="icon" onClick={() => triggerPdfDownload(file)} className={TOOLBAR_ACTION_BTN_CLASS} aria-label={labels.download} title={labels.download}>
            <Download className="h-4 w-4" aria-hidden={true} />
          </Button>
        </>
      )}
      {showPrint && (
        <>
          {!showDownload && <div className="w-px h-4 bg-border mx-1" />}
          <Button type="button" variant="ghost" size="icon" onClick={() => triggerPdfPrint(file)} className={TOOLBAR_ACTION_BTN_CLASS} aria-label={labels.print} title={labels.print}>
            <Printer className="h-4 w-4" aria-hidden={true} />
          </Button>
        </>
      )}
    </div>
  );
}

interface PdfPaginationBarProps {
  pageNumber: number;
  numPages: number;
  labels: ResolvedPdfViewerLabels;
  onPrevious: () => void;
  onNext: () => void;
}

function PdfPaginationBar({ pageNumber, numPages, labels, onPrevious, onNext }: PdfPaginationBarProps) {
  return (
    <div className="w-full border-t bg-background p-3 flex items-center justify-between">
      <Button type="button" variant="outline" size="sm" debounceSec={false} onClick={onPrevious} disabled={pageNumber <= 1}>
        <ChevronLeft className="h-4 w-4 mr-1" aria-hidden="true" /> {labels.previous}
      </Button>
      <p className="text-sm text-muted-foreground font-medium" aria-live="polite">
        {labels.pageOf(pageNumber, numPages)}
      </p>
      <Button type="button" variant="outline" size="sm" debounceSec={false} onClick={onNext} disabled={pageNumber >= numPages}>
        {labels.next} <ChevronRight className="h-4 w-4 ml-1" aria-hidden="true" />
      </Button>
    </div>
  );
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
  const [numPages, setNumPages] = React.useState<number | null>(null);
  const [pageNumber, setPageNumber] = React.useState<number>(1);
  const [error, setError] = React.useState<Error | null>(null);
  const [currentScale, setCurrentScale] = React.useState(scale);
  const [rotation, setRotation] = React.useState(0);
  const prevFileRef = React.useRef(file);

  React.useEffect(() => {
    setCurrentScale(scale);
  }, [scale]);

  React.useEffect(() => {
    if (prevFileRef.current !== file) {
      prevFileRef.current = file;
      setPageNumber(1);
      setRotation(0);
      setError(null);
      setNumPages(null);
    }
  }, [file]);

  const mergedOptions = useStablePdfOptions(sandboxed, documentOptions);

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
    <div
      className={cn(
        "rounded-xl border bg-card text-card-foreground shadow relative flex flex-col items-center overflow-hidden bg-muted/20",
        className
      )}
    >
      {!error && (
        <PdfToolbar
          file={file}
          showDownload={showDownload}
          showPrint={showPrint}
          labels={labels}
          onZoomOut={() => setCurrentScale((s) => Math.max(s - 0.2, 0.5))}
          onResetZoom={() => setCurrentScale(1.0)}
          onZoomIn={() => setCurrentScale((s) => Math.min(s + 0.2, 3.0))}
          onRotate={() => setRotation((r) => (r + 90) % 360)}
        />
      )}
      <div className="w-full flex justify-center p-4 overflow-auto shrink-0 max-h-[70vh]">
        {error ? (
          <PdfErrorState title={labels.errorTitle} message={error.message} />
        ) : (
          <PdfRenderErrorBoundary errorTitle={labels.errorTitle} onError={handleDocumentLoadError}>
            {renderEngine({
              file,
              pageNumber,
              scale: currentScale,
              rotation,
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
      {numPages && numPages > 1 && !error && (
        <PdfPaginationBar
          pageNumber={pageNumber}
          numPages={numPages}
          labels={labels}
          onPrevious={() => setPageNumber((p) => Math.max(p - 1, 1))}
          onNext={() => setPageNumber((p) => Math.min(p + 1, numPages))}
        />
      )}
    </div>
  );
}

/**
 * Zero-`react-pdf`, CSP-safe sandboxed PDF viewer powered directly by an injected
 * `pdfjs-dist` (v4/v5/v6) module or custom `rendererAdapter`.
 */
export function PdfCanvasViewer({ pdfjsLib, rendererAdapter, ...props }: PdfCanvasViewerProps) {
  const renderEngine = React.useCallback<PdfRendererAdapter>(
    (engineProps) => {
      if (rendererAdapter) return rendererAdapter(engineProps);
      if (!pdfjsLib) {
        return (
          <PdfErrorState
            title={engineProps.labels.notConfiguredTitle}
            message={engineProps.labels.notConfiguredMessage}
          />
        );
      }
      return <PdfCanvasDocument {...engineProps} pdfjsLib={pdfjsLib} />;
    },
    [pdfjsLib, rendererAdapter]
  );

  return <PdfViewerFrame {...props} renderEngine={renderEngine} />;
}
