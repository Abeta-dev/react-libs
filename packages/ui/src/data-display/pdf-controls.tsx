"use client";

/**
 * @file pdf-controls.tsx — Accessible docked toolbar, pagination bar, loading/error states,
 * and render error boundary shared by PdfCanvasViewer and PdfViewer.
 */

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

import { DEFAULT_PDF_VIEWER_LABELS, type ResolvedPdfViewerLabels } from "./pdf-labels";
import { isSafePdfUrl, triggerPdfDownload, triggerPdfPrint } from "./pdf-viewer-actions";

const BASE_CONTROL_BTN_CLASS =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 hover-elevate active-elevate-2";
const TOOLBAR_BTN_CLASS = `${BASE_CONTROL_BTN_CLASS} border border-transparent h-11 w-11 min-h-11 min-w-11 sm:h-9 sm:w-9 sm:min-h-9 sm:min-w-9`;
const TOOLBAR_ACTION_BTN_CLASS = `${TOOLBAR_BTN_CLASS} text-primary hover:text-primary hover:bg-primary/10`;
const PAGINATION_BTN_CLASS = `${BASE_CONTROL_BTN_CLASS} border border-button-outline shadow-xs active:shadow-none px-3 text-xs min-h-11 sm:min-h-9`;

export function PdfLoadingState({
  label = DEFAULT_PDF_VIEWER_LABELS.loading,
}: {
  label?: string | undefined;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="h-64 flex flex-col items-center justify-center space-y-4"
    >
      <Loader2
        className="h-8 w-8 animate-spin motion-reduce:animate-none text-primary"
        aria-hidden="true"
      />
      <p className="text-sm text-muted-foreground">{label}</p>
    </div>
  );
}

export function PdfErrorState({ title, message }: { title: string; message: string }) {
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

export function UnsafePdfUrlGuard({
  title,
  message,
  onError,
}: {
  title: string;
  message: string;
  onError: (err: Error) => void;
}) {
  React.useEffect(() => {
    onError(new Error(message));
  }, [message, onError]);

  return <PdfErrorState title={title} message={message} />;
}

export function resolveSharedPdfEngine(
  engineProps: {
    file: string | File;
    labels: ResolvedPdfViewerLabels;
    onLoadError: (err: Error) => void;
  },
  options: {
    hasPdfjsLib: boolean;
    isLoadingEngine: boolean;
    renderAdapter: (() => React.ReactNode) | undefined;
    renderCanvasDocument: () => React.ReactNode;
  }
): React.ReactNode | undefined {
  if (options.renderAdapter) return options.renderAdapter();
  if (options.hasPdfjsLib) return options.renderCanvasDocument();
  if (typeof engineProps.file === "string" && !isSafePdfUrl(engineProps.file)) {
    return (
      <UnsafePdfUrlGuard
        title={engineProps.labels.errorTitle}
        message={engineProps.labels.unsafeUrlMessage}
        onError={engineProps.onLoadError}
      />
    );
  }
  if (options.isLoadingEngine) {
    return <PdfLoadingState label={engineProps.labels.loading} />;
  }
  return undefined;
}

export class PdfRenderErrorBoundary extends React.Component<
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

export interface PdfToolbarProps {
  file: string | File;
  showDownload: boolean;
  showPrint: boolean;
  labels: ResolvedPdfViewerLabels;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onZoomIn: () => void;
  onRotate: () => void;
}

interface ToolbarControlSpec {
  id: "zoom-out" | "reset-zoom" | "zoom-in" | "rotate";
  label: string;
  title: string;
  onClick: () => void;
  Icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  dividerBefore?: boolean;
}

/**
 * Dedicated header toolbar (`role="toolbar"`) that never floats over or occludes
 * top-right PDF invoice content.
 */
export function PdfToolbar({
  file,
  showDownload,
  showPrint,
  labels,
  onZoomOut,
  onResetZoom,
  onZoomIn,
  onRotate,
}: PdfToolbarProps) {
  const controls: ReadonlyArray<ToolbarControlSpec> = [
    { id: "zoom-out", label: labels.zoomOut, title: labels.zoomOut, onClick: onZoomOut, Icon: ZoomOut },
    { id: "reset-zoom", label: labels.resetZoom, title: labels.fitPage, onClick: onResetZoom, Icon: Maximize },
    { id: "zoom-in", label: labels.zoomIn, title: labels.zoomIn, onClick: onZoomIn, Icon: ZoomIn },
    { id: "rotate", label: labels.rotate, title: labels.rotate, onClick: onRotate, Icon: RotateCw, dividerBefore: true },
  ];

  return (
    <div
      role="toolbar"
      aria-label={labels.toolbarAriaLabel}
      className="w-full border-b bg-background/95 px-2 py-1.5 flex items-center justify-end gap-1"
    >
      {controls.map(({ id, label, title, onClick, Icon, dividerBefore }) => (
        <React.Fragment key={id}>
          {dividerBefore && <div className="w-px h-4 bg-border mx-1" aria-hidden="true" />}
          <button
            type="button"
            onClick={onClick}
            className={TOOLBAR_BTN_CLASS}
            aria-label={label}
            title={title}
          >
            <Icon className="h-4 w-4" aria-hidden={true} />
          </button>
        </React.Fragment>
      ))}
      {showDownload && (
        <>
          <div className="w-px h-4 bg-border mx-1" aria-hidden="true" />
          <button
            type="button"
            onClick={() => triggerPdfDownload(file)}
            className={TOOLBAR_ACTION_BTN_CLASS}
            aria-label={labels.download}
            title={labels.download}
          >
            <Download className="h-4 w-4" aria-hidden={true} />
          </button>
        </>
      )}
      {showPrint && (
        <>
          {!showDownload && <div className="w-px h-4 bg-border mx-1" aria-hidden="true" />}
          <button
            type="button"
            onClick={() => {
              void triggerPdfPrint(file).catch(() => {});
            }}
            className={TOOLBAR_ACTION_BTN_CLASS}
            aria-label={labels.print}
            title={labels.print}
          >
            <Printer className="h-4 w-4" aria-hidden={true} />
          </button>
        </>
      )}
    </div>
  );
}

export interface PdfPaginationBarProps {
  pageNumber: number;
  numPages: number;
  labels: ResolvedPdfViewerLabels;
  onPrevious: () => void;
  onNext: () => void;
}

export function PdfPaginationBar({
  pageNumber,
  numPages,
  labels,
  onPrevious,
  onNext,
}: PdfPaginationBarProps) {
  return (
    <div className="w-full border-t bg-background p-3 flex items-center justify-between gap-2">
      <button
        type="button"
        onClick={onPrevious}
        disabled={pageNumber <= 1}
        className={PAGINATION_BTN_CLASS}
      >
        <ChevronLeft className="h-4 w-4 mr-1" aria-hidden="true" /> {labels.previous}
      </button>
      <p className="text-sm text-muted-foreground font-medium" aria-live="polite">
        {labels.pageOf(pageNumber, numPages)}
      </p>
      <button
        type="button"
        onClick={onNext}
        disabled={pageNumber >= numPages}
        className={PAGINATION_BTN_CLASS}
      >
        {labels.next} <ChevronRight className="h-4 w-4 ml-1" aria-hidden="true" />
      </button>
    </div>
  );
}
