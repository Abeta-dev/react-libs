import React from "react";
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
  DEFAULT_PDF_VIEWER_LABELS,
  PdfCanvasViewer,
  resolvePdfViewerLabels,
  type PdfJsLike,
  type PdfViewerLabels,
} from "../pdf-canvas-viewer";

function createMockPdfjsLib(numPages = 3) {
  const destroyDoc = vi.fn();
  const renderMock = vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() }));
  const getPageMock = vi.fn(async () => ({
    getViewport: ({ scale }: { scale: number }) => ({ width: 400 * scale, height: 600 * scale }),
    render: renderMock,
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
    GlobalWorkerOptions: { workerSrc: "" },
    getDocument: getDocumentMock,
  };
  return { pdfjsLib, destroyDoc, renderMock, getDocumentMock };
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

describe("PdfCanvasViewer parity: labels i18n, Dialog shell & axe (UP-19)", () => {
  it("resolves partial labels overrides onto DEFAULT_PDF_VIEWER_LABELS", () => {
    const resolved = resolvePdfViewerLabels({ next: "Siguiente" });
    expect(resolved.next).toBe("Siguiente");
    expect(resolved.previous).toBe(DEFAULT_PDF_VIEWER_LABELS.previous);
    expect(resolved.pageOf(2, 5)).toBe("Page 2 of 5");
  });

  it("localizes toolbar, pagination, canvas aria-label, and not-configured state via labels prop", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      {} as CanvasRenderingContext2D
    );
    const { pdfjsLib } = createMockPdfjsLib(2);

    const { rerender } = render(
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

    expect(screen.getByRole("img", { name: "PDF पृष्ठ 1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "छोटा करें" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ज़ूम रीसेट करें" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "बड़ा करें" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "घुमाएँ" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "डाउनलोड" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "प्रिंट" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /अगला/ }));
    expect(screen.getByText("पृष्ठ 2 / 2")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "PDF पृष्ठ 2" })).toBeInTheDocument();

    rerender(<PdfCanvasViewer file="https://example.com/invoice.pdf" labels={HINDI_LABELS} />);
    expect(screen.getByText("PDF इंजन कॉन्फ़िगर नहीं है")).toBeInTheDocument();
    expect(screen.getByText("कृपया pdfjsLib और स्थानीय workerSrc प्रदान करें।")).toBeInTheDocument();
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
});
