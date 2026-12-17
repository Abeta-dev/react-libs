"use client";

import * as React from "react";
import { Document, Page, pdfjs } from "react-pdf";
import { Loader2 } from "lucide-react";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

import {
  configurePdfWorker,
  getSandboxedPdfOptions,
  PdfCanvasDocument,
  PdfCanvasViewer,
  PdfViewerFrame,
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
} from "./pdf-canvas-viewer";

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
};

export type PdfViewerProps = PdfCanvasViewerProps;

/**
 * CSP-safe, sandboxed PDF viewer supporting:
 * 1. Injectable `workerSrc` (local Vite `?url` / bundler worker — zero remote CDN script execution).
 * 2. Direct `pdfjs-dist` (v4/v5/v6) rendering via `pdfjsLib` (or custom `rendererAdapter`).
 * 3. Backward-compatible `react-pdf` rendering when `pdfjsLib` is omitted.
 * 4. Hardened `sandboxed = true` defaults (`enableScripting: false`, `isEvalSupported: false`,
 *    `disableAutoFetch: true`, `disableRange: true`).
 */
export function PdfViewer({
  workerSrc,
  pdfjsLib,
  rendererAdapter,
  ...props
}: PdfViewerProps) {
  React.useEffect(() => {
    if (workerSrc) {
      configurePdfWorker(workerSrc, pdfjsLib ?? pdfjs);
    }
  }, [workerSrc, pdfjsLib]);

  const renderEngine = React.useCallback<PdfRendererAdapter>(
    (engineProps) => {
      if (rendererAdapter) {
        return rendererAdapter(engineProps);
      }
      if (pdfjsLib) {
        return <PdfCanvasDocument {...engineProps} pdfjsLib={pdfjsLib} />;
      }
      if (engineProps.workerSrc) {
        configurePdfWorker(engineProps.workerSrc, pdfjs);
      }
      return (
        <Document
          file={engineProps.file}
          options={engineProps.documentOptions}
          onLoadSuccess={engineProps.onLoadSuccess}
          onLoadError={engineProps.onLoadError}
          loading={
            <div className="h-64 flex flex-col items-center justify-center space-y-4">
              <Loader2 className="h-8 w-8 animate-spin motion-reduce:animate-none text-primary" aria-hidden="true" />
              <p className="text-sm text-muted-foreground">Loading Document...</p>
            </div>
          }
          error={null}
          className="shadow-sm border border-border"
        >
          <Page
            pageNumber={engineProps.pageNumber}
            scale={engineProps.scale}
            rotate={engineProps.rotation}
            width={engineProps.maxWidth}
            renderAnnotationLayer={!engineProps.sandboxed}
            renderTextLayer={true}
            loading={<div className="h-[500px] w-[400px] bg-muted animate-pulse" />}
          />
        </Document>
      );
    },
    [pdfjsLib, rendererAdapter]
  );

  return (
    <PdfViewerFrame
      {...props}
      workerSrc={workerSrc}
      pdfjsLib={pdfjsLib}
      rendererAdapter={rendererAdapter}
      renderEngine={renderEngine}
    />
  );
}
