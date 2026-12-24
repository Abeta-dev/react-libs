"use client";

import * as React from "react";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

import {
  configurePdfWorker,
  PdfCanvasDocument,
  PdfLoadingState,
  PdfViewerFrame,
  type PdfCanvasViewerProps,
  type PdfRendererAdapter,
} from "./pdf-canvas-viewer";
import { resolveSharedPdfEngine } from "./pdf-controls";

export * from "./pdf-canvas-viewer";

export type PdfViewerProps = PdfCanvasViewerProps;

/**
 * CSP-safe, sandboxed PDF viewer supporting:
 * 1. Injectable `workerSrc` (local Vite `?url` / bundler worker — zero remote CDN script execution).
 * 2. Direct `pdfjs-dist` (v4/v5/v6) rendering via `pdfjsLib` (or custom `rendererAdapter`).
 * 3. Backward-compatible `react-pdf` rendering when `pdfjsLib` is omitted.
 * 4. Hardened `sandboxed = true` defaults (`enableScripting: false`, `isEvalSupported: false`,
 *    `disableAutoFetch: true`, `disableRange: true`, `disableStream: true`, `enableXfa: false`,
 *    `useSystemFonts: false`, `withCredentials: false`), sanitized external resource URL options,
 *    and strict `isSafePdfUrl` validation.
 */
export function PdfViewer({
  workerSrc,
  pdfjsLib,
  isLoadingEngine = false,
  rendererAdapter,
  ...props
}: PdfViewerProps) {
  const rawWorkerSrc = typeof workerSrc === "string" ? workerSrc : "";
  const trimmedWorkerSrc = rawWorkerSrc.trim();
  const targetPdfjs = pdfjsLib ?? pdfjs;
  const [readyWorkerSrc, setReadyWorkerSrc] = React.useState<string>("");

  React.useEffect(() => {
    if (!trimmedWorkerSrc || (isLoadingEngine && !pdfjsLib)) return;
    configurePdfWorker(rawWorkerSrc, targetPdfjs);
    setReadyWorkerSrc(rawWorkerSrc);
  }, [isLoadingEngine, pdfjsLib, rawWorkerSrc, trimmedWorkerSrc, targetPdfjs]);

  const isWorkerReady = !trimmedWorkerSrc || readyWorkerSrc === rawWorkerSrc;

  const renderEngine = React.useCallback<PdfRendererAdapter>(
    (engineProps) => {
      const shared = resolveSharedPdfEngine(engineProps, {
        hasPdfjsLib: Boolean(pdfjsLib),
        isLoadingEngine,
        renderAdapter: rendererAdapter ? () => rendererAdapter(engineProps) : undefined,
        renderCanvasDocument: () => <PdfCanvasDocument {...engineProps} pdfjsLib={pdfjsLib!} />,
      });
      if (shared !== undefined) return shared;
      if (!isWorkerReady) {
        return <PdfLoadingState label={engineProps.labels.loading} />;
      }
      return (
        <Document
          file={engineProps.file}
          options={engineProps.documentOptions}
          onLoadSuccess={engineProps.onLoadSuccess}
          onLoadError={engineProps.onLoadError}
          loading={<PdfLoadingState label={engineProps.labels.loading} />}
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
            loading={
              <div className="h-[500px] w-[400px] bg-muted animate-pulse motion-reduce:animate-none" />
            }
          />
        </Document>
      );
    },
    [pdfjsLib, isLoadingEngine, rendererAdapter, isWorkerReady]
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
