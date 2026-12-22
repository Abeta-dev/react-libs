"use client";

/**
 * @file use-pdf-document.ts — Cohesive React hooks for stable pdf.js document options,
 * leak-free document lifecycle management, and serialized iOS-safe canvas page rendering.
 */

import * as React from "react";
import {
  buildPdfJsSource,
  computeClampedCanvasBacking,
  configurePdfWorker,
  getSandboxedPdfOptions,
  safeDestroyPdfTarget,
  serializeStablePdfOptionsKey,
  shallowEqualOwnKeys,
  toPdfError,
  type PdfJsDocumentProxy,
  type PdfJsLike,
  type PdfJsLoadingTask,
  type PdfJsPageProxy,
  type PdfJsRenderParams,
  type PdfJsRenderTask,
  type PdfJsViewport,
} from "./pdf-viewer-actions";

interface ActiveRenderHandle {
  task: PdfJsRenderTask;
  promise: Promise<void>;
}

function safeCancelRenderTask(handle: ActiveRenderHandle | null | undefined): void {
  if (!handle?.task.cancel) return;
  try {
    handle.task.cancel();
  } catch {
    // Ignore synchronous cancel errors from pdfjs-dist adapters
  }
}

/**
 * Stabilizes `documentOptions` across parent re-renders using canonical JSON serialization
 * for plain objects and shallow own-key `Object.is` fallback for non-plain values
 * (`Headers`, `AbortSignal`, `ArrayBuffer`, `URL`).
 */
export function useStablePdfOptions(
  sandboxed: boolean,
  documentOptions?: Record<string, unknown>
): Record<string, unknown> {
  const serializedKey = serializeStablePdfOptionsKey(documentOptions);
  const [cached, setCached] = React.useState<{
    key: string | null;
    options: Record<string, unknown> | undefined;
  }>(() => ({
    key: serializedKey,
    options: documentOptions,
  }));

  const isEquivalent =
    serializedKey !== null
      ? cached.key === serializedKey
      : cached.key === null && shallowEqualOwnKeys(cached.options, documentOptions);

  const activeOptions = isEquivalent ? cached.options : documentOptions;

  React.useEffect(() => {
    if (!isEquivalent) {
      setCached({
        key: serializedKey,
        options: documentOptions,
      });
    }
  }, [isEquivalent, serializedKey, documentOptions]);

  return React.useMemo(
    () => getSandboxedPdfOptions(sandboxed, activeOptions),
    [sandboxed, activeOptions]
  );
}

/**
 * Loads and manages the `pdfjs-dist` document proxy with strict cancellation and
 * single-destroy cleanup (avoiding unhandled rejections or double-destroy races).
 */
export function usePdfJsDocument(
  file: string | File,
  pdfjsLib: PdfJsLike,
  workerSrc: string | undefined,
  documentOptions: Record<string, unknown>,
  onLoadSuccessRef: { readonly current: (info: { numPages: number }) => void },
  onLoadErrorRef: { readonly current: (error: Error) => void },
  unsafeUrlMessage?: string
): { pdfDoc: PdfJsDocumentProxy | null; loading: boolean } {
  const [pdfDoc, setPdfDoc] = React.useState<PdfJsDocumentProxy | null>(null);
  const [loading, setLoading] = React.useState(true);
  const unsafeUrlMessageRef = React.useRef(unsafeUrlMessage);

  React.useEffect(() => {
    unsafeUrlMessageRef.current = unsafeUrlMessage;
  }, [unsafeUrlMessage]);

  React.useEffect(() => {
    let cancelled = false;
    let loadingTask: PdfJsLoadingTask | null = null;
    let loadedDoc: PdfJsDocumentProxy | null = null;

    setLoading(true);
    setPdfDoc(null);

    const loadDocument = async () => {
      try {
        configurePdfWorker(workerSrc, pdfjsLib);
        const source = await buildPdfJsSource(
          file,
          documentOptions,
          unsafeUrlMessageRef.current
        );
        if (cancelled) return;
        loadingTask = pdfjsLib.getDocument(source);
        const doc = await loadingTask.promise;
        if (cancelled) {
          safeDestroyPdfTarget(doc);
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
      if (loadedDoc) {
        safeDestroyPdfTarget(loadedDoc);
      } else {
        safeDestroyPdfTarget(loadingTask);
      }
    };
  }, [file, pdfjsLib, workerSrc, documentOptions, onLoadSuccessRef, onLoadErrorRef]);

  return { pdfDoc, loading };
}

interface UsePdfCanvasRenderParams {
  pdfDoc: PdfJsDocumentProxy | null;
  pdfjsVersion?: string | undefined;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  pageNumber: number;
  scale: number;
  rotation: number;
  maxWidth: number;
  onLoadErrorRef: { readonly current: (error: Error) => void };
}

function supportsCanvasOnlyRender(pdfjsVersion?: string): boolean {
  if (!pdfjsVersion) return false;
  const match = /^v?(\d+)\.(\d+)/.exec(pdfjsVersion.trim());
  if (!match) return false;
  const major = Number.parseInt(match[1] ?? "", 10);
  const minor = Number.parseInt(match[2] ?? "", 10);
  return major > 5 || (major === 5 && minor >= 4);
}

function acquireRenderContext(
  canvas: HTMLCanvasElement,
  pdfjsVersion?: string
): { ok: true; context: CanvasRenderingContext2D | null } | { ok: false } {
  if (typeof canvas.getContext !== "function") return { ok: false };
  if (supportsCanvasOnlyRender(pdfjsVersion)) {
    return { ok: true, context: null };
  }
  const context =
    canvas.getContext("2d", { alpha: false, willReadFrequently: true }) ??
    canvas.getContext("2d");
  return context ? { ok: true, context } : { ok: false };
}

function buildRenderParams(
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D | null,
  viewport: PdfJsViewport,
  outputScale: number
): PdfJsRenderParams {
  const transform =
    outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined;
  return {
    canvas,
    ...(context ? { canvasContext: context } : {}),
    viewport,
    ...(transform ? { transform } : {}),
  };
}

async function renderPdfPageToCanvas(params: {
  pdfDoc: PdfJsDocumentProxy;
  pdfjsVersion?: string | undefined;
  canvas: HTMLCanvasElement;
  pageNumber: number;
  scale: number;
  rotation: number;
  maxWidth: number;
  activeRenderRef: React.MutableRefObject<ActiveRenderHandle | null>;
  isCancelled: () => boolean;
}): Promise<void> {
  const {
    pdfDoc,
    pdfjsVersion,
    canvas,
    pageNumber,
    scale,
    rotation,
    maxWidth,
    activeRenderRef,
    isCancelled,
  } = params;
  const prior = activeRenderRef.current;
  if (prior) {
    safeCancelRenderTask(prior);
    await prior.promise.catch(() => {});
  }
  if (isCancelled()) return;

  let page: PdfJsPageProxy | null = null;
  let currentHandle: ActiveRenderHandle | null = null;
  try {
    page = await pdfDoc.getPage(pageNumber);
    if (isCancelled()) return;

    const ctxResult = acquireRenderContext(canvas, pdfjsVersion);
    if (!ctxResult.ok) return;

    const baseViewport = page.getViewport({ scale: 1, rotation });
    const fitScale = baseViewport.width > 0 ? maxWidth / baseViewport.width : 1;
    const viewport = page.getViewport({ scale: fitScale * scale, rotation });
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const backing = computeClampedCanvasBacking(viewport.width, viewport.height, dpr);

    canvas.width = backing.canvasWidth;
    canvas.height = backing.canvasHeight;
    canvas.style.width = `${backing.cssWidth}px`;
    canvas.style.height = `${backing.cssHeight}px`;

    const task = page.render(
      buildRenderParams(canvas, ctxResult.context, viewport, backing.outputScale)
    );
    currentHandle = { task, promise: task.promise };
    activeRenderRef.current = currentHandle;
    await task.promise;
  } finally {
    if (currentHandle && activeRenderRef.current === currentHandle) {
      activeRenderRef.current = null;
    }
    page?.cleanup?.();
  }
}

/**
 * Serializes `pdfjs-dist` canvas renders so rapid zoom/page/rotation changes ALWAYS
 * await cancellation of the in-flight render task before resizing or calling `page.render()`,
 * clamps HiDPI canvas backing to iOS Safari 16.7 MP / 4096px limits, invokes `page.cleanup?.()`,
 * and zeroes canvas dimensions on unmount to release GPU memory.
 */
export function usePdfCanvasRender({
  pdfDoc,
  pdfjsVersion,
  canvasRef,
  pageNumber,
  scale,
  rotation,
  maxWidth,
  onLoadErrorRef,
}: UsePdfCanvasRenderParams): void {
  const activeRenderRef = React.useRef<ActiveRenderHandle | null>(null);
  const lastCanvasRef = React.useRef<HTMLCanvasElement | null>(null);

  const releaseCanvasBacking = React.useCallback(() => {
    const canvas = lastCanvasRef.current;
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
      lastCanvasRef.current = null;
    }
  }, []);

  const cancelActiveRender = React.useCallback(() => {
    safeCancelRenderTask(activeRenderRef.current);
  }, []);

  React.useEffect(() => {
    if (!pdfDoc) {
      cancelActiveRender();
      releaseCanvasBacking();
      return;
    }

    return () => {
      cancelActiveRender();
      releaseCanvasBacking();
    };
  }, [pdfDoc, cancelActiveRender, releaseCanvasBacking]);

  React.useEffect(() => {
    if (!pdfDoc) return;
    let cancelled = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    lastCanvasRef.current = canvas;

    void renderPdfPageToCanvas({
      pdfDoc,
      pdfjsVersion,
      canvas,
      pageNumber,
      scale,
      rotation,
      maxWidth,
      activeRenderRef,
      isCancelled: () => cancelled,
    }).catch((err: unknown) => {
      if (cancelled) return;
      const errorObj = toPdfError(err);
      if (errorObj.name !== "RenderingCancelledException") {
        onLoadErrorRef.current(errorObj);
      }
    });

    return () => {
      cancelled = true;
      cancelActiveRender();
    };
  }, [pdfDoc, pdfjsVersion, canvasRef, pageNumber, scale, rotation, maxWidth, onLoadErrorRef, cancelActiveRender]);
}
