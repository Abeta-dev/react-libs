/**
 * @file pdf-labels.ts — Localized visible and ARIA label contracts for PDF viewers.
 */

export interface PdfViewerLabels {
  loading?: string | undefined;
  errorTitle?: string | undefined;
  notConfiguredTitle?: string | undefined;
  notConfiguredMessage?: string | undefined;
  unsafeUrlMessage?: string | undefined;
  viewerRegionAriaLabel?: string | undefined;
  toolbarAriaLabel?: string | undefined;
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
  unsafeUrlMessage: "Unsafe PDF URL",
  viewerRegionAriaLabel: "PDF document viewer",
  toolbarAriaLabel: "PDF viewer controls",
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
    notConfiguredMessage:
      labels.notConfiguredMessage ?? DEFAULT_PDF_VIEWER_LABELS.notConfiguredMessage,
    unsafeUrlMessage:
      typeof labels.unsafeUrlMessage === "string" && labels.unsafeUrlMessage.trim().length > 0
        ? labels.unsafeUrlMessage.trim()
        : DEFAULT_PDF_VIEWER_LABELS.unsafeUrlMessage,
    viewerRegionAriaLabel:
      labels.viewerRegionAriaLabel ?? DEFAULT_PDF_VIEWER_LABELS.viewerRegionAriaLabel,
    toolbarAriaLabel: labels.toolbarAriaLabel ?? DEFAULT_PDF_VIEWER_LABELS.toolbarAriaLabel,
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
    pageCanvasAriaLabel:
      labels.pageCanvasAriaLabel ?? DEFAULT_PDF_VIEWER_LABELS.pageCanvasAriaLabel,
  };
}
