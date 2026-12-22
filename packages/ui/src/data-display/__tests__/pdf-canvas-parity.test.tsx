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

  it("renders localized labels.unsafeUrlMessage in PdfCanvasViewer and buildPdfJsSource for unsafe URLs without reloading valid PDFs on label changes", async () => {
    const localizedMessage = "URL de PDF no segura";

    // Direct buildPdfJsSource checks (default, localized, empty-string fallback, valid URL)
    await expect(buildPdfJsSource("javascript:alert(1)", {})).rejects.toThrow(
      DEFAULT_PDF_VIEWER_LABELS.unsafeUrlMessage
    );
    await expect(
      buildPdfJsSource("javascript:alert(1)", {}, localizedMessage)
    ).rejects.toThrow(localizedMessage);
    await expect(buildPdfJsSource("javascript:alert(1)", {}, "")).rejects.toThrow(
      DEFAULT_PDF_VIEWER_LABELS.unsafeUrlMessage
    );
    await expect(
      buildPdfJsSource("https://example.com/valid.pdf", SANDBOXED_PDF_DOCUMENT_OPTIONS, localizedMessage)
    ).resolves.toEqual({
      ...SANDBOXED_PDF_DOCUMENT_OPTIONS,
      url: "https://example.com/valid.pdf",
    });

    // End-to-end PdfCanvasViewer check with javascript: URL
    const { pdfjsLib: jsLib, getDocumentMock: jsGetDoc } = createMockPdfjsLib(2);
    const onJsError = vi.fn();
    const { unmount: unmountJs } = render(
      <PdfCanvasViewer
        file="javascript:alert(1)"
        pdfjsLib={jsLib}
        labels={{ unsafeUrlMessage: localizedMessage }}
        onLoadError={onJsError}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
      expect(screen.getByText(localizedMessage)).toBeInTheDocument();
    });
    expect(jsGetDoc).not.toHaveBeenCalled();
    expect(onJsError).toHaveBeenCalledWith(expect.objectContaining({ message: localizedMessage }));
    unmountJs();

    // End-to-end PdfCanvasViewer check with unsafe userinfo URL
    const { pdfjsLib: userinfoLib, getDocumentMock: userinfoGetDoc } = createMockPdfjsLib(2);
    const onUserinfoError = vi.fn();
    const { unmount: unmountUserinfo } = render(
      <PdfCanvasViewer
        file="https://user:pass@evil.example/invoice.pdf"
        pdfjsLib={userinfoLib}
        labels={{ unsafeUrlMessage: localizedMessage }}
        onLoadError={onUserinfoError}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
      expect(screen.getByText(localizedMessage)).toBeInTheDocument();
    });
    expect(userinfoGetDoc).not.toHaveBeenCalled();
    expect(onUserinfoError).toHaveBeenCalledWith(
      expect.objectContaining({ message: localizedMessage })
    );
    unmountUserinfo();

    // Updating labels.unsafeUrlMessage while a valid PDF is loaded must not trigger a reload
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      {} as CanvasRenderingContext2D
    );
    const { pdfjsLib: validLib, getDocumentMock: validGetDoc } = createMockPdfjsLib(2);
    const { rerender, unmount: unmountValid } = render(
      <PdfCanvasViewer
        file="https://example.com/valid.pdf"
        pdfjsLib={validLib}
        labels={{ unsafeUrlMessage: localizedMessage }}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId("pdf-canvas-document")).toBeInTheDocument();
    });
    expect(validGetDoc).toHaveBeenCalledTimes(1);

    rerender(
      <PdfCanvasViewer
        file="https://example.com/valid.pdf"
        pdfjsLib={validLib}
        labels={{ unsafeUrlMessage: "URL PDF non securisee" }}
      />
    );
    expect(validGetDoc).toHaveBeenCalledTimes(1);
    unmountValid();
  });

  it("enforces all 7 hardened flags in SANDBOXED_PDF_DOCUMENT_OPTIONS and getSandboxedPdfOptions with zero-cast PdfJsDocumentInitParameters compatibility", () => {
    const typedParams: PdfJsDocumentInitParameters = SANDBOXED_PDF_DOCUMENT_OPTIONS;
    expect(typedParams).toEqual({
      enableScripting: false,
      isEvalSupported: false,
      disableAutoFetch: true,
      disableRange: true,
      enableXfa: false,
      useSystemFonts: false,
      withCredentials: false,
    });

    expect(getSandboxedPdfOptions()).toEqual({
      enableScripting: false,
      isEvalSupported: false,
      disableAutoFetch: true,
      disableRange: true,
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
        enableXfa: true,
        useSystemFonts: true,
        withCredentials: true,
        docBaseUrl: "https://example.com/",
      })
    ).toEqual({
      docBaseUrl: "https://example.com/",
      enableScripting: false,
      isEvalSupported: false,
      disableAutoFetch: true,
      disableRange: true,
      enableXfa: false,
      useSystemFonts: false,
      withCredentials: false,
    });

    expect(
      getSandboxedPdfOptions(false, {
        enableXfa: true,
        useSystemFonts: true,
        withCredentials: true,
      })
    ).toEqual({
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

  it("omits canvasContext and skips upfront canvas.getContext('2d') for pdfjs-dist v5/v6 (version >= 5) and accepts real pdfjs-dist without casts", async () => {
    // Compile-time structural compatibility check: real `typeof import("pdfjs-dist")`
    // must be directly assignable to `PdfJsLike` with zero type casts.
    const acceptPdfJsLike = (mod: PdfJsLike): PdfJsLike => mod;
    const typeCheck = (realMod: typeof PdfjsDist): PdfJsLike => acceptPdfJsLike(realMod);
    expect(typeof typeCheck).toBe("function");

    for (const version of ["5.4.296", "6.5.438"]) {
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
});
