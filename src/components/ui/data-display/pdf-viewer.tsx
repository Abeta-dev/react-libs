import {
  configurePdfWorker,
  getSandboxedPdfOptions,
  PdfCanvasDocument,
  PdfCanvasViewer,
  PdfViewer as ScopedPdfViewer,
  SANDBOXED_PDF_DOCUMENT_OPTIONS,
  type PdfCanvasDocumentProps,
  type PdfCanvasViewerProps,
  type PdfDocumentSecurityOptions,
  type PdfJsDocumentProxy,
  type PdfJsLike,
  type PdfJsLoadingTask,
  type PdfJsPageProxy,
  type PdfJsRenderTask,
  type PdfJsViewport,
  type PdfJsWorkerHost,
  type PdfRendererAdapter,
  type PdfRendererAdapterProps,
  type PdfViewerProps,
} from "../../../../packages/ui/src/data-display/pdf-viewer";

export {
  configurePdfWorker,
  getSandboxedPdfOptions,
  PdfCanvasDocument,
  PdfCanvasViewer,
  SANDBOXED_PDF_DOCUMENT_OPTIONS,
  type PdfCanvasDocumentProps,
  type PdfCanvasViewerProps,
  type PdfDocumentSecurityOptions,
  type PdfJsDocumentProxy,
  type PdfJsLike,
  type PdfJsLoadingTask,
  type PdfJsPageProxy,
  type PdfJsRenderTask,
  type PdfJsViewport,
  type PdfJsWorkerHost,
  type PdfRendererAdapter,
  type PdfRendererAdapterProps,
  type PdfViewerProps,
};

/**
 * @deprecated Importing PdfViewer from '@abeta.dev/react-libs' or '@abeta.dev/react-libs/pdf' is deprecated. Migrate to '@abeta.dev/ui/pdf' or '@abeta.dev/ui/pdf-canvas'.
 */
export const PdfViewer = ScopedPdfViewer;
