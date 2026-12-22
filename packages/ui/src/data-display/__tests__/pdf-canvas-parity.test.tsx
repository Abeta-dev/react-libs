import React from "react";
import type * as PdfjsDist from "pdfjs-dist";
import { describe, expect, it, vi, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import axe from "axe-core";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../overlays/dialog";
import {
  computeClampedCanvasBacking,
  DEFAULT_PDF_VIEWER_LABELS,
  getSandboxedPdfOptions,
  isSafePdfUrl,
  PDF_CANVAS_MAX_DIMENSION,
  PDF_CANVAS_MAX_PIXELS,
  PdfCanvasViewer,
  resolvePdfViewerLabels,
  SANDBOXED_PDF_DOCUMENT_OPTIONS,
  triggerPdfDownload,
  type PdfJsDocumentInitParameters,
  type PdfJsLike,
  type PdfViewerLabels,
} from "../pdf-canvas-viewer";
import { buildPdfJsSource } from "../pdf-viewer-actions";

function createMockPdfjsLib(numPages = 3, version?: string) {
  const destroyDoc = vi.fn();
  const cleanupPage = vi.fn();
  const renderMock = vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() }));
  const getPageMock = vi.fn(async () => ({
    getViewport: ({ scale }: { scale: number }) => ({ width: 400 * scale, height: 600 * scale }),
    render: renderMock,
    cleanup: cleanupPage,
  }));
  const getDocumentMock = vi.fn(() => ({
    promise: Promise.resolve({
      numPages,
      getPage: getPageMock,
      destroy: destroyDoc,
    }),
    destroy: vi.fn(),
  }));
  const pdfjsLib: PdfJsLike = {
    ...(version !== undefined ? { version } : {}),
    GlobalWorkerOptions: { workerSrc: "" },
    getDocument: getDocumentMock,
  };
  return { pdfjsLib, destroyDoc, cleanupPage, renderMock, getDocumentMock };
}

const HINDI_LABELS: PdfViewerLabels = {
  loading: "दस्तावेज़ लोड हो रहा है…",
  errorTitle: "PDF लोड नहीं हुआ",
  notConfiguredTitle: "PDF इंजन कॉन्फ़िगर नहीं है",
  notConfiguredMessage: "कृपया pdfjsLib और स्थानीय workerSrc प्रदान करें।",
  zoomOut: "छोटा करें",
  resetZoom: "ज़ूम रीसेट करें",
  fitPage: "पृष्ठ फिट करें",
  zoomIn: "बड़ा करें",
  rotate: "घुमाएँ",
  download: "डाउनलोड",
  print: "प्रिंट",
  previous: "पिछला",
  next: "अगला",
  pageOf: (page, total) => `पृष्ठ ${page} / ${total}`,
  pageCanvasAriaLabel: (page) => `PDF पृष्ठ ${page}`,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("PdfCanvasViewer parity: labels i18n, Dialog shell, concurrency, iOS memory cap, and accessibility", () => {
  it("resolves partial labels overrides onto DEFAULT_PDF_VIEWER_LABELS", () => {
    const resolved = resolvePdfViewerLabels({ next: "Siguiente" });
    expect(resolved.next).toBe("Siguiente");
    expect(resolved.previous).toBe(DEFAULT_PDF_VIEWER_LABELS.previous);
    expect(resolved.pageOf(2, 5)).toBe("Page 2 of 5");
  });

  it("localizes toolbar, pagination, canvas aria-label, landmarks, 44px touch targets, and not-configured state", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      {} as CanvasRenderingContext2D
    );
    const { pdfjsLib, cleanupPage } = createMockPdfjsLib(2);

    const { rerender, unmount } = render(
      <PdfCanvasViewer
        file="https://example.com/invoice.pdf"
        workerSrc="/assets/pdf.worker.min.mjs"
        pdfjsLib={pdfjsLib}
        showDownload
        showPrint
        labels={HINDI_LABELS}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId("pdf-canvas-document")).toBeInTheDocument();
      expect(screen.getByText("पृष्ठ 1 / 2")).toBeInTheDocument();
    });

    expect(screen.getByRole("region", { name: "PDF document viewer" })).toBeInTheDocument();
    expect(screen.getByRole("toolbar", { name: "PDF viewer controls" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "PDF पृष्ठ 1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "छोटा करें" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ज़ूम रीसेट करें" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "बड़ा करें" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "घुमाएँ" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "डाउनलोड" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "प्रिंट" })).toBeInTheDocument();

    const nextBtn = screen.getByRole("button", { name: /अगला/ });
    const prevBtn = screen.getByRole("button", { name: /पिछला/ });
    expect(nextBtn.className).toContain("min-h-11");
    expect(prevBtn.className).toContain("min-h-11");
    expect(nextBtn.className).toContain("text-xs");
    expect(prevBtn.className).toContain("text-xs");
    expect(nextBtn.className).not.toContain("text-sm");
    expect(prevBtn.className).not.toContain("text-sm");

    fireEvent.click(nextBtn);
    await waitFor(() => {
      expect(screen.getByText("पृष्ठ 2 / 2")).toBeInTheDocument();
      expect(screen.getByRole("img", { name: "PDF पृष्ठ 2" })).toBeInTheDocument();
    });
    expect(cleanupPage).toHaveBeenCalled();

    // Keyboard navigation on viewer region (ArrowLeft, +, -, 0)
    const region = screen.getByRole("region", { name: "PDF document viewer" });
    fireEvent.keyDown(region, { key: "ArrowLeft" });
    expect(screen.getByText("पृष्ठ 1 / 2")).toBeInTheDocument();
    fireEvent.keyDown(region, { key: "+" });
    expect(screen.getByTestId("pdf-canvas-document")).toHaveAttribute("data-scale", "1.2");
    fireEvent.keyDown(region, { key: "0" });
    expect(screen.getByTestId("pdf-canvas-document")).toHaveAttribute("data-scale", "1");

    // Canvas backing is zeroed on unmount to release GPU memory
    const canvas = screen.getByRole("img", { name: "PDF पृष्ठ 1" }) as HTMLCanvasElement;
    rerender(<PdfCanvasViewer file="https://example.com/invoice.pdf" labels={HINDI_LABELS} />);
    expect(screen.getByText("PDF इंजन कॉन्फ़िगर नहीं है")).toBeInTheDocument();
    expect(screen.getByText("कृपया pdfjsLib और स्थानीय workerSrc प्रदान करें।")).toBeInTheDocument();
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
    unmount();
  });

  it("serializes async renderTask.cancel() so rapid zoom/page clicks never overlap two active page.render() calls", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      {} as CanvasRenderingContext2D
    );

    let activeRenders = 0;
    let maxConcurrentRenders = 0;
    const pendingResolvers: Array<() => void> = [];

    const renderMock = vi.fn(() => {
      activeRenders += 1;
      maxConcurrentRenders = Math.max(maxConcurrentRenders, activeRenders);
      let rejectCancel!: (err: Error) => void;
      const promise = new Promise<void>((resolve, reject) => {
        rejectCancel = reject;
        pendingResolvers.push(() => {
          activeRenders -= 1;
          resolve();
        });
      });
      return {
        promise,
        cancel: () => {
          // Simulate asynchronous pdfjs-dist cancel settling on next microtask
          queueMicrotask(() => {
            activeRenders -= 1;
            const err = new Error("Rendering cancelled");
            err.name = "RenderingCancelledException";
            rejectCancel(err);
          });
        },
      };
    });

    const pdfjsLib: PdfJsLike = {
      GlobalWorkerOptions: { workerSrc: "" },
      getDocument: vi.fn(() => ({
        promise: Promise.resolve({
          numPages: 3,
          getPage: vi.fn(async () => ({
            getViewport: ({ scale }: { scale: number }) => ({ width: 400 * scale, height: 600 * scale }),
            render: renderMock,
            cleanup: vi.fn(),
          })),
          destroy: vi.fn(),
        }),
        destroy: vi.fn(),
      })),
    };

    render(<PdfCanvasViewer file="https://example.com/rapid.pdf" pdfjsLib={pdfjsLib} />);
    await waitFor(() => {
      expect(renderMock).toHaveBeenCalledTimes(1);
    });

    // Rapidly click zoom in twice while first render is still in-flight
    const zoomIn = screen.getByRole("button", { name: /zoom in/i });
    fireEvent.click(zoomIn);
    fireEvent.click(zoomIn);

    await waitFor(() => {
      expect(renderMock.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
    // At no point may two page.render() calls run concurrently on the same canvas
    expect(maxConcurrentRenders).toBe(1);
    // Cleanly settle remaining promise
    while (pendingResolvers.length > 0) {
      pendingResolvers.shift()?.();
    }
  });

  it("clamps HiDPI canvas backing store strictly within iOS Safari 4096px / 16.7 MP limits", () => {
    // At maxWidth=800, scale=3.0 (2400 x 3394), dpr=2 => unclamped 4800 x 6788 = 32.6 MP (> iOS 16.7 MP crash)
    const clamped = computeClampedCanvasBacking(2400, 3394, 2);
    expect(clamped.canvasWidth).toBeLessThanOrEqual(PDF_CANVAS_MAX_DIMENSION);
    expect(clamped.canvasHeight).toBeLessThanOrEqual(PDF_CANVAS_MAX_DIMENSION);
    expect(clamped.canvasWidth * clamped.canvasHeight).toBeLessThanOrEqual(PDF_CANVAS_MAX_PIXELS);
    expect(clamped.cssWidth).toBe(2400);
    expect(clamped.cssHeight).toBe(3394);
    expect(clamped.outputScale).toBeLessThan(2);

    // Normal 400 x 600 @ dpr=2 stays sharp at full 2x
    const sharp = computeClampedCanvasBacking(400, 600, 2);
    expect(sharp.canvasWidth).toBe(800);
    expect(sharp.canvasHeight).toBe(1200);
    expect(sharp.outputScale).toBe(2);
  });

  it("blocks unsafe URLs (javascript:, user:pass@, C1 controls) before pdfjsLib.getDocument is ever invoked", async () => {
    expect(isSafePdfUrl("https://user:pass@evil.example/invoice.pdf")).toBe(false);
    expect(isSafePdfUrl("https://example.com/a.pdf\u0085")).toBe(false);
    expect(isSafePdfUrl("javascript:alert(1)")).toBe(false);

    const { pdfjsLib, getDocumentMock } = createMockPdfjsLib(2);
    const onLoadError = vi.fn();

    render(
      <PdfCanvasViewer
        file="https://user:pass@evil.example/invoice.pdf"
        pdfjsLib={pdfjsLib}
        onLoadError={onLoadError}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
      expect(screen.getByText("Unsafe PDF URL")).toBeInTheDocument();
    });
    expect(getDocumentMock).not.toHaveBeenCalled();
    expect(onLoadError).toHaveBeenCalled();
  });

  it("renders localized labels.unsafeUrlMessage, live-updates locale on unsafe alerts, trims whitespace fallbacks, and transitions unsafe <-> safe cleanly without reloading valid PDFs", async () => {
    const localizedMessage = "URL de PDF no segura";
    const frenchMessage = "URL PDF non securisee";

    // Direct buildPdfJsSource & resolvePdfViewerLabels checks (default, localized, empty/whitespace fallback, trimming, conflicting key stripping)
    expect(resolvePdfViewerLabels({ unsafeUrlMessage: "   " }).unsafeUrlMessage).toBe(
      DEFAULT_PDF_VIEWER_LABELS.unsafeUrlMessage
    );
    await expect(buildPdfJsSource("javascript:alert(1)", {})).rejects.toThrow(
      DEFAULT_PDF_VIEWER_LABELS.unsafeUrlMessage
    );
    await expect(
      buildPdfJsSource("javascript:alert(1)", {}, localizedMessage)
    ).rejects.toThrow(localizedMessage);
    await expect(buildPdfJsSource("javascript:alert(1)", {}, "")).rejects.toThrow(
      DEFAULT_PDF_VIEWER_LABELS.unsafeUrlMessage
    );
    await expect(buildPdfJsSource("javascript:alert(1)", {}, "   ")).rejects.toThrow(
      DEFAULT_PDF_VIEWER_LABELS.unsafeUrlMessage
    );
    await expect(
      buildPdfJsSource(
        "  https://example.com/valid.pdf  ",
        { ...SANDBOXED_PDF_DOCUMENT_OPTIONS, data: "should-be-stripped" },
        localizedMessage
      )
    ).resolves.toEqual({
      ...SANDBOXED_PDF_DOCUMENT_OPTIONS,
      url: "https://example.com/valid.pdf",
    });

    // Hardened URL checks: vbscript:, mixed-case JAVASCRIPT:, scheme-without-// userinfo (http:@evil.com, https:evil.com)
    expect(isSafePdfUrl("vbscript:msgbox(1)")).toBe(false);
    expect(isSafePdfUrl("JaVaScRiPt:alert(1)")).toBe(false);
    expect(isSafePdfUrl("http:@evil.com/invoice.pdf")).toBe(false);
    expect(isSafePdfUrl("https:@evil.com/invoice.pdf")).toBe(false);
    expect(isSafePdfUrl("https:evil.com/invoice.pdf")).toBe(false);
    expect(isSafePdfUrl("blob:http:@evil.com/uuid")).toBe(false);

    // End-to-end PdfCanvasViewer check: unsafe URL -> live locale update -> safe URL -> unsafe URL
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      {} as CanvasRenderingContext2D
    );
    const { pdfjsLib: transLib, getDocumentMock: transGetDoc, destroyDoc: transDestroy } =
      createMockPdfjsLib(2);
    const onTransError = vi.fn();
    const { rerender: rerenderTrans, unmount: unmountTrans } = render(
      <PdfCanvasViewer
        file="javascript:alert(1)"
        pdfjsLib={transLib}
        labels={{ unsafeUrlMessage: localizedMessage }}
        onLoadError={onTransError}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
      expect(screen.getByText(localizedMessage)).toBeInTheDocument();
    });
    expect(transGetDoc).not.toHaveBeenCalled();
    expect(onTransError).toHaveBeenCalledWith(expect.objectContaining({ message: localizedMessage }));

    // Live locale change while already displaying unsafe URL alert MUST update alert text immediately
    rerenderTrans(
      <PdfCanvasViewer
        file="javascript:alert(1)"
        pdfjsLib={transLib}
        labels={{ errorTitle: "Erreur PDF", unsafeUrlMessage: frenchMessage }}
        onLoadError={onTransError}
      />
    );
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Erreur PDF")).toBeInTheDocument();
    expect(screen.getByText(frenchMessage)).toBeInTheDocument();
    expect(transGetDoc).not.toHaveBeenCalled();

    // Transition unsafe -> safe clears alert synchronously and loads the valid PDF cleanly
    rerenderTrans(
      <PdfCanvasViewer
        file="https://example.com/valid.pdf"
        pdfjsLib={transLib}
        labels={{ unsafeUrlMessage: frenchMessage }}
        onLoadError={onTransError}
      />
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId("pdf-canvas-document")).toBeInTheDocument();
      expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
    });
    expect(transGetDoc).toHaveBeenCalledTimes(1);

    // Updating labels.unsafeUrlMessage while a valid PDF is loaded must NOT trigger a reload
    rerenderTrans(
      <PdfCanvasViewer
        file="https://example.com/valid.pdf"
        pdfjsLib={transLib}
        labels={{ unsafeUrlMessage: localizedMessage }}
        onLoadError={onTransError}
      />
    );
    expect(transGetDoc).toHaveBeenCalledTimes(1);

    // Transition safe -> unsafe destroys previous document, clears pagination, and renders localized alert
    rerenderTrans(
      <PdfCanvasViewer
        file="https://user:pass@evil.example/invoice.pdf"
        pdfjsLib={transLib}
        labels={{ unsafeUrlMessage: localizedMessage }}
        onLoadError={onTransError}
      />
    );
    expect(screen.queryByText("Page 1 of 2")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
      expect(screen.getByText(localizedMessage)).toBeInTheDocument();
    });
    expect(transDestroy).toHaveBeenCalledTimes(1);
    expect(transGetDoc).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("toolbar")).not.toBeInTheDocument();
    unmountTrans();
  });

  it("enforces all 8 hardened flags in SANDBOXED_PDF_DOCUMENT_OPTIONS and sanitizes external resource URL options in getSandboxedPdfOptions with zero-cast PdfJsDocumentInitParameters compatibility", () => {
    const typedParams: PdfJsDocumentInitParameters = SANDBOXED_PDF_DOCUMENT_OPTIONS;
    expect(typedParams).toEqual({
      enableScripting: false,
      isEvalSupported: false,
      disableAutoFetch: true,
      disableRange: true,
      disableStream: true,
      enableXfa: false,
      useSystemFonts: false,
      withCredentials: false,
    });

    expect(getSandboxedPdfOptions()).toEqual({
      enableScripting: false,
      isEvalSupported: false,
      disableAutoFetch: true,
      disableRange: true,
      disableStream: true,
      enableXfa: false,
      useSystemFonts: false,
      withCredentials: false,
    });

    expect(
      getSandboxedPdfOptions(true, {
        enableScripting: true,
        isEvalSupported: true,
        disableAutoFetch: false,
        disableRange: false,
        disableStream: false,
        enableXfa: true,
        useSystemFonts: true,
        withCredentials: true,
        docBaseUrl: "https://example.com/",
        cMapUrl: "/assets/cmaps/",
        standardFontDataUrl: "http://insecure.example/fonts/",
        wasmUrl: "javascript:alert(1)",
        iccUrl: "//evil.example/icc/",
      })
    ).toEqual({
      docBaseUrl: "https://example.com/",
      cMapUrl: "/assets/cmaps/",
      enableScripting: false,
      isEvalSupported: false,
      disableAutoFetch: true,
      disableRange: true,
      disableStream: true,
      enableXfa: false,
      useSystemFonts: false,
      withCredentials: false,
    });

    expect(
      getSandboxedPdfOptions(false, {
        disableStream: false,
        enableXfa: true,
        useSystemFonts: true,
        withCredentials: true,
      })
    ).toEqual({
      disableStream: false,
      enableXfa: true,
      useSystemFonts: true,
      withCredentials: true,
    });
  });

  it("handles duplicate localized toolbar labels without duplicate React keys and preserves shallow-equal non-plain documentOptions without reload", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      {} as CanvasRenderingContext2D
    );
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { pdfjsLib, getDocumentMock } = createMockPdfjsLib(2);

    const headers = new Headers({ Authorization: "Bearer test" });
    const dupLabels: PdfViewerLabels = {
      zoomOut: "Zoom",
      resetZoom: "Zoom",
      zoomIn: "Zoom",
      rotate: "Zoom",
    };

    const { rerender } = render(
      <PdfCanvasViewer
        file="https://example.com/keys.pdf"
        pdfjsLib={pdfjsLib}
        labels={dupLabels}
        documentOptions={{ httpHeaders: headers }}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId("pdf-canvas-document")).toBeInTheDocument();
    });
    expect(getDocumentMock).toHaveBeenCalledTimes(1);

    // Rerender with brand-new wrapper object referencing the exact same non-plain Headers instance
    rerender(
      <PdfCanvasViewer
        file="https://example.com/keys.pdf"
        pdfjsLib={pdfjsLib}
        labels={dupLabels}
        documentOptions={{ httpHeaders: headers }}
      />
    );
    expect(getDocumentMock).toHaveBeenCalledTimes(1);

    const keyWarnings = errorSpy.mock.calls.filter((args) =>
      args.some((a) => typeof a === "string" && a.includes("same key"))
    );
    expect(keyWarnings).toHaveLength(0);
  });

  it("integrates inside an injected @abeta.dev/ui/dialog shell with Escape close cleanup and 0 axe violations", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      {} as CanvasRenderingContext2D
    );
    const { pdfjsLib, destroyDoc } = createMockPdfjsLib(2);

    function Harness() {
      const [open, setOpen] = React.useState(true);
      return (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Invoice Preview</DialogTitle>
              <DialogDescription>Sandboxed canvas preview inside Dialog shell.</DialogDescription>
            </DialogHeader>
            <PdfCanvasViewer
              file="https://example.com/dialog-invoice.pdf"
              workerSrc="/assets/pdf.worker.min.mjs"
              pdfjsLib={pdfjsLib}
              labels={HINDI_LABELS}
            />
          </DialogContent>
        </Dialog>
      );
    }

    render(<Harness />);
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => {
      expect(within(dialog).getByTestId("pdf-canvas-document")).toBeInTheDocument();
    });

    fireEvent.click(within(dialog).getByRole("button", { name: "घुमाएँ" }));
    expect(within(dialog).getByTestId("pdf-canvas-document")).toHaveAttribute("data-rotate", "90");

    const results = await axe.run(dialog);
    expect(results.violations).toHaveLength(0);

    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(destroyDoc).toHaveBeenCalled();
  });

  it("omits canvasContext and skips upfront canvas.getContext('2d') for pdfjs-dist >= 5.4 (5.4.54, 5.4.296, 6.5.438) and accepts real pdfjs-dist without casts", async () => {
    // Compile-time structural compatibility check: real `typeof import("pdfjs-dist")`
    // must be directly assignable to `PdfJsLike` with zero type casts.
    const acceptPdfJsLike = (mod: PdfJsLike): PdfJsLike => mod;
    const typeCheck = (realMod: typeof PdfjsDist): PdfJsLike => acceptPdfJsLike(realMod);
    expect(typeof typeCheck).toBe("function");

    for (const version of ["5.4.54", "5.4.296", "6.5.438"]) {
      const getContextSpy = vi
        .spyOn(HTMLCanvasElement.prototype, "getContext")
        .mockReturnValue({} as CanvasRenderingContext2D);
      const { pdfjsLib, renderMock } = createMockPdfjsLib(1, version);

      const { unmount } = render(
        <PdfCanvasViewer
          file={`https://example.com/pdfjs-${version}.pdf`}
          workerSrc="/assets/pdf.worker.min.mjs"
          pdfjsLib={pdfjsLib}
        />
      );

      await waitFor(() => {
        expect(renderMock).toHaveBeenCalledTimes(1);
      });

      const canvasEl = screen.getByRole("img", { name: "PDF page 1" });
      expect(getContextSpy).not.toHaveBeenCalled();
      const calledParams = (renderMock.mock.calls[0] as unknown[] | undefined)?.[0] as Record<
        string,
        unknown
      >;
      expect(calledParams.canvas).toBe(canvasEl);
      expect(calledParams.viewport).toEqual({
        width: expect.any(Number),
        height: expect.any(Number),
      });
      expect("canvasContext" in calledParams).toBe(false);

      unmount();
      getContextSpy.mockRestore();
    }
  });

  it("acquires 2D canvasContext for pdfjs-dist 5.0.x–5.3.x (5.0.375, 5.1.91, 5.2.133, 5.3.93) where canvas-only render did not exist yet", async () => {
    const mockCtx = {} as CanvasRenderingContext2D;

    for (const version of ["5.0.375", "5.1.91", "5.2.133", "5.3.93"]) {
      const getContextSpy = vi
        .spyOn(HTMLCanvasElement.prototype, "getContext")
        .mockReturnValue(mockCtx);
      const { pdfjsLib, renderMock } = createMockPdfjsLib(1, version);

      const { unmount } = render(
        <PdfCanvasViewer
          file={`https://example.com/pdfjs-${version}.pdf`}
          workerSrc="/assets/pdf.worker.min.mjs"
          pdfjsLib={pdfjsLib}
        />
      );

      await waitFor(() => {
        expect(renderMock).toHaveBeenCalledTimes(1);
      });

      const canvasEl = screen.getByRole("img", { name: "PDF page 1" });
      expect(getContextSpy).toHaveBeenCalledWith("2d", { alpha: false, willReadFrequently: true });
      expect(renderMock).toHaveBeenCalledWith(
        expect.objectContaining({
          canvas: canvasEl,
          canvasContext: mockCtx,
          viewport: expect.objectContaining({
            width: expect.any(Number),
            height: expect.any(Number),
          }),
        })
      );

      unmount();
      getContextSpy.mockRestore();
    }
  });

  it("handles URL.createObjectURL failures in File print/download actions without unhandled rejections", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      {} as CanvasRenderingContext2D
    );
    const { pdfjsLib } = createMockPdfjsLib(1, "5.4.54");
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
    const pdfFile = new File([pdfBytes], "invoice.pdf", { type: "application/pdf" });
    Object.defineProperty(pdfFile, "arrayBuffer", {
      value: async () => pdfBytes.buffer,
    });
    const origCreateObjectUrl = URL.createObjectURL;
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      writable: true,
      value: vi.fn(() => {
        throw new Error("createObjectURL unavailable");
      }),
    });

    try {
      render(
        <PdfCanvasViewer
          file={pdfFile}
          workerSrc="/assets/pdf.worker.min.mjs"
          pdfjsLib={pdfjsLib}
          showPrint
          showDownload
        />
      );
      await waitFor(() => {
        expect(screen.getByTestId("pdf-canvas-document")).toBeInTheDocument();
      });
      expect(() => fireEvent.click(screen.getByRole("button", { name: /print/i }))).not.toThrow();
      expect(() => fireEvent.click(screen.getByRole("button", { name: /download/i }))).not.toThrow();
      await Promise.resolve();
    } finally {
      Object.defineProperty(URL, "createObjectURL", {
        configurable: true,
        writable: true,
        value: origCreateObjectUrl,
      });
    }
  });

  it("acquires optimized 2D context and passes { canvas, canvasContext, viewport } for pdfjs-dist v4 and unversioned mocks", async () => {
    const mockCtx = {} as CanvasRenderingContext2D;
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue(mockCtx);

    // 1. Explicit v4.10.38 mock
    const v4Mock = createMockPdfjsLib(1, "4.10.38");
    const { unmount } = render(
      <PdfCanvasViewer
        file="https://example.com/v4-compat.pdf"
        workerSrc="/assets/pdf.worker.min.mjs"
        pdfjsLib={v4Mock.pdfjsLib}
      />
    );

    await waitFor(() => {
      expect(v4Mock.renderMock).toHaveBeenCalledTimes(1);
    });

    const v4Canvas = screen.getByRole("img", { name: "PDF page 1" });
    expect(getContextSpy).toHaveBeenCalledWith("2d", { alpha: false, willReadFrequently: true });
    expect(v4Mock.renderMock).toHaveBeenCalledWith(
      expect.objectContaining({
        canvas: v4Canvas,
        canvasContext: mockCtx,
        viewport: expect.objectContaining({ width: expect.any(Number), height: expect.any(Number) }),
      })
    );
    unmount();

    // 2. Unversioned test mock
    getContextSpy.mockClear();
    const unversionedMock = createMockPdfjsLib(1);
    render(
      <PdfCanvasViewer
        file="https://example.com/unversioned-compat.pdf"
        workerSrc="/assets/pdf.worker.min.mjs"
        pdfjsLib={unversionedMock.pdfjsLib}
      />
    );

    await waitFor(() => {
      expect(unversionedMock.renderMock).toHaveBeenCalledTimes(1);
    });

    const unversionedCanvas = screen.getByRole("img", { name: "PDF page 1" });
    expect(getContextSpy).toHaveBeenCalledWith("2d", { alpha: false, willReadFrequently: true });
    expect(unversionedMock.renderMock).toHaveBeenCalledWith(
      expect.objectContaining({
        canvas: unversionedCanvas,
        canvasContext: mockCtx,
        viewport: expect.objectContaining({ width: expect.any(Number), height: expect.any(Number) }),
      })
    );
  });

  it("zeroes previous GPU canvas backing store immediately when file prop changes without unmounting", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      {} as CanvasRenderingContext2D
    );
    const { pdfjsLib } = createMockPdfjsLib(2);

    const { rerender, unmount } = render(
      <PdfCanvasViewer file="https://example.com/file-a.pdf" pdfjsLib={pdfjsLib} />
    );

    const firstCanvas = (await screen.findByRole("img", {
      name: "PDF page 1",
    })) as HTMLCanvasElement;
    await waitFor(() => {
      expect(firstCanvas.width).toBeGreaterThan(0);
      expect(firstCanvas.height).toBeGreaterThan(0);
    });

    // Switching file prop while viewer stays mounted MUST zero the old canvas backing store
    rerender(<PdfCanvasViewer file="https://example.com/file-b.pdf" pdfjsLib={pdfjsLib} />);

    await waitFor(() => {
      expect(firstCanvas.width).toBe(0);
      expect(firstCanvas.height).toBe(0);
    });
    unmount();
  });

  it("defaults empty File.name to document.pdf in triggerPdfDownload and guards URL.revokeObjectURL", () => {
    vi.useFakeTimers();
    const createSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:unnamed-pdf");
    const revokeSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {
      throw new Error("stubbed revoke");
    });
    let capturedDownload: string | null = null;
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      capturedDownload = this.download;
    });

    try {
      const unnamedFile = new File(["%PDF-1.7"], "", { type: "application/pdf" });
      triggerPdfDownload(unnamedFile);
      expect(capturedDownload).toBe("document.pdf");
      // Advancing timers must not throw when URL.revokeObjectURL throws
      expect(() => vi.advanceTimersByTime(10_500)).not.toThrow();
      expect(revokeSpy).toHaveBeenCalledWith("blob:unnamed-pdf");
    } finally {
      clickSpy.mockRestore();
      createSpy.mockRestore();
      revokeSpy.mockRestore();
      vi.useRealTimers();
    }
  });
});
