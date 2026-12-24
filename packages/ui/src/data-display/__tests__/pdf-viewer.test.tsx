import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import {
  PdfViewer,
  PdfCanvasViewer,
  SANDBOXED_PDF_DOCUMENT_OPTIONS,
  configurePdfWorker,
  getSandboxedPdfOptions,
  isSafePdfUrl,
  isSafePdfWorkerSrc,
  triggerPdfDownload,
  triggerPdfPrint,
  type PdfJsLike,
} from '../pdf-viewer';
import { pdfjs as mockedPdfjs } from 'react-pdf';

interface MockDocumentProps {
  children?: React.ReactNode;
  file?: string | File;
  options?: Record<string, unknown>;
  onLoadSuccess?: (data: { numPages: number }) => void;
  onLoadError?: (error: Error) => void;
  loading?: React.ReactNode;
}

interface MockPageProps {
  pageNumber?: number;
  scale?: number;
  rotate?: number;
  width?: number;
}

const documentMountWorkerSrcHistory: string[] = [];

// Safely mock react-pdf components structurally for JSDOM constraints.
vi.mock('react-pdf', () => {
  const mockedPdfjs = { GlobalWorkerOptions: { workerSrc: '' } };
  return {
    pdfjs: mockedPdfjs,
    Document: ({ children, file, options, onLoadSuccess, onLoadError, loading }: MockDocumentProps) => {
      const onLoadSuccessRef = React.useRef(onLoadSuccess);
      onLoadSuccessRef.current = onLoadSuccess;
      const onLoadErrorRef = React.useRef(onLoadError);
      onLoadErrorRef.current = onLoadError;

      React.useEffect(() => {
        documentMountWorkerSrcHistory.push(mockedPdfjs.GlobalWorkerOptions.workerSrc);
      }, [file]);

      if (file === 'loading.pdf') {
        return <div data-testid="pdf-loading">{loading}</div>;
      }

      if (file === 'boundary-error.pdf') {
        throw new Error('Crash in Document tree');
      }

      if (file === 'error.pdf') {
        React.useEffect(() => {
          const timer = setTimeout(() => {
            onLoadErrorRef.current?.(new Error('Network error: Document unreachable'));
          }, 10);
          return () => clearTimeout(timer);
        }, [file]);

        return null;
      }

      // Simulate async document load once mounted per file.
      React.useEffect(() => {
        const timer = setTimeout(() => {
          onLoadSuccessRef.current?.({ numPages: 5 });
        }, 10);
        return () => clearTimeout(timer);
      }, [file]);

      const fileName = typeof file === 'string' ? file : file?.name;
      return (
        <div
          data-testid="pdf-document"
          data-file={fileName}
          data-options={JSON.stringify(options ?? {})}
        >
          {children}
        </div>
      );
    },
    Page: ({ pageNumber, scale, rotate, width }: MockPageProps) => (
      <div
        data-testid="pdf-page"
        data-page={pageNumber}
        data-scale={scale}
        data-rotate={rotate}
        data-width={width}
      >
        Page {pageNumber} simulated.
      </div>
    ),
  };
});

describe('PdfViewer Component', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders loading state when document is in progress', () => {
    render(<PdfViewer file="loading.pdf" />);
    expect(screen.getByText('Loading Document...')).toBeInTheDocument();
  });

  it('renders document container and page once loaded', async () => {
    render(<PdfViewer file="test.pdf" maxWidth={750} />);
    expect(await screen.findByTestId('pdf-document')).toBeInTheDocument();
    const page = screen.getByTestId('pdf-page');
    expect(page).toHaveAttribute('data-page', '1');
    expect(page).toHaveAttribute('data-width', '750');
  });

  it('updates scale when clicking zoom in, zoom out, and reset zoom buttons', async () => {
    render(<PdfViewer file="test.pdf" scale={1.0} />);
    const page = await screen.findByTestId('pdf-page');
    expect(Number(page.getAttribute('data-scale'))).toBeCloseTo(1.0);

    const zoomInBtn = screen.getByRole('button', { name: /zoom in/i });
    fireEvent.click(zoomInBtn);
    expect(Number(page.getAttribute('data-scale'))).toBeCloseTo(1.2);

    const zoomOutBtn = screen.getByRole('button', { name: /zoom out/i });
    fireEvent.click(zoomOutBtn);
    expect(Number(page.getAttribute('data-scale'))).toBeCloseTo(1.0);

    fireEvent.click(zoomOutBtn);
    expect(Number(page.getAttribute('data-scale'))).toBeCloseTo(0.8);

    const resetZoomBtn = screen.getByRole('button', { name: /reset zoom/i });
    fireEvent.click(resetZoomBtn);
    expect(Number(page.getAttribute('data-scale'))).toBeCloseTo(1.0);
  });

  it('rotates the document by 90 degrees when clicking rotate button', async () => {
    render(<PdfViewer file="test.pdf" />);
    const page = await screen.findByTestId('pdf-page');
    expect(page).toHaveAttribute('data-rotate', '0');

    const rotateBtn = screen.getByRole('button', { name: /rotate/i });
    fireEvent.click(rotateBtn);
    expect(page).toHaveAttribute('data-rotate', '90');

    fireEvent.click(rotateBtn);
    expect(page).toHaveAttribute('data-rotate', '180');

    fireEvent.click(rotateBtn);
    expect(page).toHaveAttribute('data-rotate', '270');

    fireEvent.click(rotateBtn);
    expect(page).toHaveAttribute('data-rotate', '0');
  });

  it('handles download button click with mock URL', async () => {
    let clickedAnchor: HTMLAnchorElement | null = null;
    const clickSpy = vi.fn();
    const origCreateElement = document.createElement.bind(document);

    vi.spyOn(document, 'createElement').mockImplementation((tagName: string, ...args) => {
      const el = origCreateElement(tagName, ...args);
      if (tagName === 'a') {
        clickedAnchor = el as HTMLAnchorElement;
        el.click = clickSpy;
      }
      return el;
    });

    render(<PdfViewer file="https://example.com/documents/sample-invoice.pdf" showDownload />);
    const downloadBtn = await screen.findByRole('button', { name: /download/i });
    fireEvent.click(downloadBtn);

    expect(clickedAnchor).not.toBeNull();
    expect((clickedAnchor as HTMLAnchorElement | null)?.download).toBe('sample-invoice.pdf');
    expect((clickedAnchor as HTMLAnchorElement | null)?.href).toContain('sample-invoice.pdf');
    expect((clickedAnchor as HTMLAnchorElement | null)?.rel).toBe('noopener noreferrer');
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('handles download button click with File object', async () => {
    let clickedAnchor: HTMLAnchorElement | null = null;
    const clickSpy = vi.fn();
    const origCreateElement = document.createElement.bind(document);

    vi.spyOn(document, 'createElement').mockImplementation((tagName: string, ...args) => {
      const el = origCreateElement(tagName, ...args);
      if (tagName === 'a') {
        clickedAnchor = el as HTMLAnchorElement;
        el.click = clickSpy;
      }
      return el;
    });

    const createObjectURLSpy = vi.fn(() => 'blob:mock-object-url');
    const revokeObjectURLSpy = vi.fn();
    window.URL.createObjectURL = createObjectURLSpy;
    window.URL.revokeObjectURL = revokeObjectURLSpy;

    const mockFile = new File(['content'], 'contract.pdf', { type: 'application/pdf' });
    render(<PdfViewer file={mockFile} showDownload />);

    const downloadBtn = await screen.findByRole('button', { name: /download/i });
    fireEvent.click(downloadBtn);

    expect(createObjectURLSpy).toHaveBeenCalledWith(mockFile);
    expect(clickedAnchor).not.toBeNull();
    expect((clickedAnchor as HTMLAnchorElement | null)?.download).toBe('contract.pdf');
    expect((clickedAnchor as HTMLAnchorElement | null)?.href).toContain('blob:mock-object-url');
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('handles print button click by creating hidden iframe and triggering print', async () => {
    const printSpy = vi.fn();
    const origCreateElement = document.createElement.bind(document);
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () =>
      new Response(new TextEncoder().encode('%PDF-1.4\n%%EOF'), {
        status: 200,
        headers: { 'Content-Type': 'application/pdf' },
      })
    ) as unknown as typeof fetch;
    window.URL.createObjectURL = vi.fn(() => 'blob:https://example.com/verified-print');
    window.URL.revokeObjectURL = vi.fn();

    vi.spyOn(document, 'createElement').mockImplementation((tagName: string, ...args) => {
      const el = origCreateElement(tagName, ...args);
      if (tagName === 'iframe') {
        Object.defineProperty(el, 'contentWindow', {
          value: { print: printSpy },
          configurable: true,
        });
        queueMicrotask(() => {
          if (typeof el.onload === 'function') {
            el.onload(new Event('load'));
          }
        });
      }
      return el;
    });

    try {
      render(<PdfViewer file="https://example.com/print-sample.pdf" showPrint />);
      const printBtn = await screen.findByRole('button', { name: /print/i });
      fireEvent.click(printBtn);

      await waitFor(() => {
        expect(printSpy).toHaveBeenCalledTimes(1);
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('handles print button click with File object', async () => {
    const printSpy = vi.fn();
    const origCreateElement = document.createElement.bind(document);

    vi.spyOn(document, 'createElement').mockImplementation((tagName: string, ...args) => {
      const el = origCreateElement(tagName, ...args);
      if (tagName === 'iframe') {
        Object.defineProperty(el, 'contentWindow', {
          value: { print: printSpy },
          configurable: true,
        });
        queueMicrotask(() => {
          if (typeof el.onload === 'function') {
            el.onload(new Event('load'));
          }
        });
      }
      return el;
    });

    const createObjectURLSpy = vi.fn(() => 'blob:https://example.com/mock-print-url');
    window.URL.createObjectURL = createObjectURLSpy;

    const mockFile = new File(['%PDF-1.4\ncontent'], 'printable.pdf', { type: 'application/pdf' });
    render(<PdfViewer file={mockFile} showPrint />);
    const printBtn = await screen.findByRole('button', { name: /print/i });
    fireEvent.click(printBtn);

    await waitFor(() => {
      expect(printSpy).toHaveBeenCalledTimes(1);
    });
    expect(createObjectURLSpy).toHaveBeenCalledWith(mockFile);
  });

  it('displays error state when document fails to load and fires onLoadError', async () => {
    const handleError = vi.fn();
    render(<PdfViewer file="error.pdf" onLoadError={handleError} />);

    expect(await screen.findByText('Failed to load PDF')).toBeInTheDocument();
    expect(screen.getByText('Network error: Document unreachable')).toBeInTheDocument();
    expect(handleError).toHaveBeenCalledTimes(1);
    expect(handleError).toHaveBeenCalledWith(expect.any(Error));

    // Ensure control toolbar and pagination are not displayed on error
    expect(screen.queryByRole('button', { name: /zoom in/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /next/i })).not.toBeInTheDocument();
  });

  it('catches render errors via ErrorBoundary and displays fallback', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const handleError = vi.fn();
    render(<PdfViewer file="boundary-error.pdf" onLoadError={handleError} />);

    expect(await screen.findByText('Crash in Document tree')).toBeInTheDocument();
    expect(screen.getByText('Failed to load PDF')).toBeInTheDocument();
    expect(handleError).toHaveBeenCalledTimes(1);
    consoleError.mockRestore();
  });

  it('navigates through multi-page documents with pagination controls', async () => {
    render(<PdfViewer file="test.pdf" />);
    await waitFor(() => {
      expect(screen.getByText('Page 1 of 5')).toBeInTheDocument();
    });

    const nextBtn = screen.getByRole('button', { name: /next/i });
    const prevBtn = screen.getByRole('button', { name: /previous/i });
    const page = screen.getByTestId('pdf-page');

    expect(prevBtn).toBeDisabled();
    expect(nextBtn).toBeEnabled();
    expect(page).toHaveAttribute('data-page', '1');

    // Go to page 2
    fireEvent.click(nextBtn);
    expect(screen.getByText('Page 2 of 5')).toBeInTheDocument();
    expect(page).toHaveAttribute('data-page', '2');
    expect(prevBtn).toBeEnabled();

    // Go to previous page (page 1)
    fireEvent.click(prevBtn);
    expect(screen.getByText('Page 1 of 5')).toBeInTheDocument();
    expect(page).toHaveAttribute('data-page', '1');
    expect(prevBtn).toBeDisabled();

    // Navigate to the last page (page 5)
    fireEvent.click(nextBtn);
    fireEvent.click(nextBtn);
    fireEvent.click(nextBtn);
    fireEvent.click(nextBtn);
    expect(screen.getByText('Page 5 of 5')).toBeInTheDocument();
    expect(page).toHaveAttribute('data-page', '5');
    expect(nextBtn).toBeDisabled();
  });

  it('resets page number when file prop changes', async () => {
    const { rerender } = render(<PdfViewer file="doc-1.pdf" />);
    await waitFor(() => {
      expect(screen.getByText('Page 1 of 5')).toBeInTheDocument();
    });

    const nextBtn = screen.getByRole('button', { name: /next/i });
    fireEvent.click(nextBtn);
    expect(screen.getByText('Page 2 of 5')).toBeInTheDocument();

    // Change file prop
    rerender(<PdfViewer file="doc-2.pdf" />);
    await waitFor(() => {
      expect(screen.getByText('Page 1 of 5')).toBeInTheDocument();
    });
    expect(screen.getByTestId('pdf-page')).toHaveAttribute('data-page', '1');
  });

  it('rejects unsafe URL schemes like javascript: upfront before mounting <Document> and in triggerPdfPrint', async () => {
    const onLoadError = vi.fn();
    render(<PdfViewer file="javascript:alert(1)" showPrint={true} onLoadError={onLoadError} />);
    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.getByText('Unsafe PDF URL')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('pdf-document')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /print/i })).not.toBeInTheDocument();
    expect(onLoadError).toHaveBeenCalled();

    const appendChildSpy = vi.spyOn(document.body, 'appendChild');
    triggerPdfPrint('javascript:alert(1)');
    // iframe should NOT be appended to body because unsafe scheme is rejected
    expect(appendChildSpy).not.toHaveBeenCalled();
    appendChildSpy.mockRestore();
  });

  it('allows safe verified PDF URLs in handlePrint', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () =>
      new Response(new TextEncoder().encode('%PDF-1.7\n%%EOF'), {
        status: 200,
        headers: { 'Content-Type': 'application/pdf; charset=binary' },
      })
    ) as unknown as typeof fetch;
    window.URL.createObjectURL = vi.fn(() => 'blob:https://example.com/safe-print');
    window.URL.revokeObjectURL = vi.fn();

    try {
      render(<PdfViewer file="https://example.com/test.pdf" showPrint={true} />);
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /print/i })).toBeInTheDocument();
      });

      const appendChildSpy = vi.spyOn(document.body, 'appendChild');
      fireEvent.click(screen.getByRole('button', { name: /print/i }));
      await waitFor(() => {
        expect(appendChildSpy).toHaveBeenCalled();
      });
      appendChildSpy.mockRestore();
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('never injects an unpkg.com CDN worker and enforces hardened sandboxed options by default', async () => {
    mockedPdfjs.GlobalWorkerOptions.workerSrc = '';
    render(
      <PdfViewer
        file="test.pdf"
        workerSrc="/assets/pdf.worker.min.mjs"
        documentOptions={{
          enableScripting: true,
          isEvalSupported: true,
          disableAutoFetch: false,
          disableRange: false,
          disableStream: false,
          enableXfa: true,
          useSystemFonts: true,
          withCredentials: true,
        }}
      />
    );

    const doc = await screen.findByTestId('pdf-document');
    expect(mockedPdfjs.GlobalWorkerOptions.workerSrc).toBe('/assets/pdf.worker.min.mjs');
    expect(mockedPdfjs.GlobalWorkerOptions.workerSrc).not.toContain('unpkg.com');

    const passedOptions = JSON.parse(doc.getAttribute('data-options') ?? '{}');
    expect(passedOptions).toMatchObject(SANDBOXED_PDF_DOCUMENT_OPTIONS);
    expect(passedOptions.enableScripting).toBe(false);
    expect(passedOptions.isEvalSupported).toBe(false);
    expect(passedOptions.disableAutoFetch).toBe(true);
    expect(passedOptions.disableRange).toBe(true);
    expect(passedOptions.disableStream).toBe(true);
    expect(passedOptions.enableXfa).toBe(false);
    expect(passedOptions.useSystemFonts).toBe(false);
    expect(passedOptions.withCredentials).toBe(false);
    expect(SANDBOXED_PDF_DOCUMENT_OPTIONS).toEqual({
      enableScripting: false,
      isEvalSupported: false,
      disableAutoFetch: true,
      disableRange: true,
      disableStream: true,
      enableXfa: false,
      useSystemFonts: false,
      withCredentials: false,
    });
    expect(Object.isFrozen(SANDBOXED_PDF_DOCUMENT_OPTIONS)).toBe(true);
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
        cMapPacked: true,
      })
    ).toEqual({
      cMapPacked: true,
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
      getSandboxedPdfOptions(false, { disableRange: false, disableStream: false, withCredentials: true })
    ).toEqual({ disableRange: false, disableStream: false, withCredentials: true });
  });

  it('renders directly via injected pdfjsLib (pdfjs-dist v5/v6) with hardened options and cleanup', async () => {
    const destroyDoc = vi.fn();
    const cancelRender = vi.fn();
    const renderMock = vi.fn(() => ({ promise: Promise.resolve(), cancel: cancelRender }));
    const getPageMock = vi.fn(async () => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 400 * scale, height: 600 * scale }),
      render: renderMock,
    }));
    const getDocumentMock = vi.fn(() => ({
      promise: Promise.resolve({
        numPages: 3,
        getPage: getPageMock,
        destroy: destroyDoc,
      }),
      destroy: vi.fn(),
    }));
    const mockPdfjsLib: PdfJsLike = {
      GlobalWorkerOptions: { workerSrc: '' },
      getDocument: getDocumentMock,
    };

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);

    const { unmount } = render(
      <PdfCanvasViewer
        file="https://example.com/invoice.pdf"
        workerSrc="/workers/pdf.worker.mjs"
        pdfjsLib={mockPdfjsLib}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('pdf-canvas-document')).toBeInTheDocument();
      expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
    });

    expect(mockPdfjsLib.GlobalWorkerOptions?.workerSrc).toBe('/workers/pdf.worker.mjs');
    expect(getDocumentMock).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://example.com/invoice.pdf',
        enableScripting: false,
        isEvalSupported: false,
        disableAutoFetch: true,
        disableRange: true,
        disableStream: true,
        enableXfa: false,
        useSystemFonts: false,
        withCredentials: false,
      })
    );
    await waitFor(() => {
      expect(renderMock).toHaveBeenCalled();
    });

    unmount();
    expect(destroyDoc).toHaveBeenCalled();
  });

  it('supports custom rendererAdapter strategy', () => {
    render(
      <PdfViewer
        file="custom.pdf"
        rendererAdapter={({ file, sandboxed }) => (
          <div data-testid="custom-adapter" data-sandboxed={String(sandboxed)}>
            {String(file)}
          </div>
        )}
      />
    );

    const el = screen.getByTestId('custom-adapter');
    expect(el).toHaveTextContent('custom.pdf');
    expect(el).toHaveAttribute('data-sandboxed', 'true');
  });

  it('rejects protocol-relative, javascript:, data:, and control-char URLs in isSafePdfUrl, download, and print', () => {
    expect(isSafePdfUrl('https://example.com/a.pdf')).toBe(true);
    expect(isSafePdfUrl('http://example.com/a.pdf')).toBe(true);
    expect(isSafePdfUrl('blob:https://example.com/123')).toBe(true);
    expect(isSafePdfUrl('/documents/report.pdf')).toBe(true);

    expect(isSafePdfUrl('//evil.com/phish.pdf')).toBe(false);
    expect(isSafePdfUrl('/\\evil.com/phish.pdf')).toBe(false);
    expect(isSafePdfUrl('javascript:alert(1)')).toBe(false);
    expect(isSafePdfUrl('data:application/pdf;base64,JVBERi0=')).toBe(false);
    expect(isSafePdfUrl('https://example.com/a.pdf\nX-Injected: 1')).toBe(false);
    expect(isSafePdfUrl('   ')).toBe(false);

    const createElementSpy = vi.spyOn(document, 'createElement');
    triggerPdfDownload('//evil.com/phish.pdf');
    triggerPdfDownload('javascript:alert(1)');
    triggerPdfDownload('data:text/html,<script>alert(1)</script>');
    triggerPdfPrint('//evil.com/phish.pdf');
    triggerPdfPrint('data:application/pdf;base64,JVBERi0=');
    expect(createElementSpy).not.toHaveBeenCalled();
  });

  it('cleans up print iframe on afterprint and avoids premature 1s teardown', async () => {
    vi.useFakeTimers();
    try {
      const listeners = new Map<string, EventListener>();
      const printSpy = vi.fn();
      const revokeSpy = vi.fn();
      window.URL.createObjectURL = vi.fn(() => 'blob:afterprint-test');
      window.URL.revokeObjectURL = revokeSpy;

      let createdIframe: HTMLIFrameElement | null = null;
      const origCreateElement = document.createElement.bind(document);
      vi.spyOn(document, 'createElement').mockImplementation((tagName: string, ...args) => {
        const el = origCreateElement(tagName, ...args);
        if (tagName === 'iframe') {
          createdIframe = el as HTMLIFrameElement;
          Object.defineProperty(el, 'contentWindow', {
            value: {
              print: printSpy,
              addEventListener: (evt: string, fn: EventListener) => listeners.set(evt, fn),
              removeEventListener: (evt: string) => listeners.delete(evt),
            },
            configurable: true,
          });
        }
        return el;
      });

      const file = new File(['%PDF-1.4\npdf'], 'invoice.pdf', { type: 'application/pdf' });
      await triggerPdfPrint(file);
      expect(createdIframe).not.toBeNull();
      (createdIframe as unknown as HTMLIFrameElement).onload?.(new Event('load'));
      vi.advanceTimersByTime(100);
      expect(printSpy).toHaveBeenCalledTimes(1);

      // Still attached after 5s while user interacts with print dialog
      vi.advanceTimersByTime(5000);
      expect((createdIframe as unknown as HTMLIFrameElement).parentNode).toBe(document.body);
      expect(revokeSpy).not.toHaveBeenCalled();

      // Immediate removal upon afterprint, deferred blob revoke
      listeners.get('afterprint')?.(new Event('afterprint'));
      expect((createdIframe as unknown as HTMLIFrameElement).parentNode).toBeNull();
      vi.advanceTimersByTime(1000);
      expect(revokeSpy).toHaveBeenCalledWith('blob:afterprint-test');
    } finally {
      vi.useRealTimers();
    }
  });

  it('stabilizes inline documentOptions across re-renders so PdfCanvasDocument does not reload in a loop', async () => {
    const getDocumentMock = vi.fn(() => ({
      promise: Promise.resolve({
        numPages: 2,
        getPage: vi.fn(async () => ({
          getViewport: ({ scale }: { scale: number }) => ({ width: 400 * scale, height: 600 * scale }),
          render: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() })),
        })),
        destroy: vi.fn(),
      }),
      destroy: vi.fn(),
    }));
    const mockPdfjsLib: PdfJsLike = {
      GlobalWorkerOptions: { workerSrc: '' },
      getDocument: getDocumentMock,
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);

    const { rerender } = render(
      <PdfCanvasViewer
        file="https://example.com/stable.pdf"
        pdfjsLib={mockPdfjsLib}
        documentOptions={{ withCredentials: true }}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('pdf-canvas-document')).toBeInTheDocument();
    });
    expect(getDocumentMock).toHaveBeenCalledTimes(1);

    // Rerender with brand-new inline object with identical contents
    rerender(
      <PdfCanvasViewer
        file="https://example.com/stable.pdf"
        pdfjsLib={mockPdfjsLib}
        documentOptions={{ withCredentials: true }}
      />
    );
    expect(getDocumentMock).toHaveBeenCalledTimes(1);

    // Verify WCAG attributes on toolbar & pagination
    const zoomIn = screen.getByRole('button', { name: /zoom in/i });
    expect(zoomIn).toHaveAttribute('type', 'button');
    expect(zoomIn.className).toContain('min-h-11');
    expect(zoomIn.className).toContain('min-w-11');
    expect(zoomIn.className).toContain('sm:min-h-9');
    expect(screen.getByText('Page 1 of 2')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByRole('img', { name: 'PDF page 1' })).toBeInTheDocument();
  });

  it('gates child <Document> mount until useEffect configures GlobalWorkerOptions.workerSrc (zero render-phase mutation)', async () => {
    documentMountWorkerSrcHistory.length = 0;
    mockedPdfjs.GlobalWorkerOptions.workerSrc = '';

    render(<PdfViewer file="worker-order.pdf" workerSrc="/assets/sync-check.worker.mjs" />);

    await screen.findByTestId('pdf-document');
    expect(documentMountWorkerSrcHistory).toEqual(['/assets/sync-check.worker.mjs']);
  });

  it('rejects blob:null/, blob:javascript:, and blob:data: URLs while allowing valid-origin blob: URLs', () => {
    expect(isSafePdfUrl('blob:https://example.com/123')).toBe(true);
    expect(isSafePdfUrl('blob:http://localhost:3000/abc')).toBe(true);
    expect(isSafePdfUrl('blob:null/550e8400-e29b-41d4-a716-446655440000')).toBe(false);
    expect(isSafePdfUrl('blob:javascript:alert(1)')).toBe(false);
    expect(isSafePdfUrl('blob:data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafePdfUrl('blob:file:///etc/passwd')).toBe(false);
  });

  it('blocks HTML/SVG print XSS in triggerPdfPrint and validates workerSrc in configurePdfWorker', async () => {
    const origFetch = globalThis.fetch;
    const appendChildSpy = vi.spyOn(document.body, 'appendChild');

    try {
      // 1. Spoofed File with application/pdf MIME but HTML payload (missing %PDF- magic bytes)
      const spoofedMimeFile = new File(['<html><script>alert(1)</script></html>'], 'evil.pdf', {
        type: 'application/pdf',
      });
      await triggerPdfPrint(spoofedMimeFile);
      expect(appendChildSpy).not.toHaveBeenCalled();

      // 2. Non-PDF MIME File even if bytes start with %PDF-
      const htmlMimeFile = new File(['%PDF-1.4<html></html>'], 'evil.html', {
        type: 'text/html',
      });
      await triggerPdfPrint(htmlMimeFile);
      expect(appendChildSpy).not.toHaveBeenCalled();

      // 3. URL returning text/html or image/svg+xml must NEVER create an iframe in host origin
      globalThis.fetch = vi.fn(async () =>
        new Response('<svg onload="alert(1)"></svg>', {
          status: 200,
          headers: { 'Content-Type': 'image/svg+xml' },
        })
      ) as unknown as typeof fetch;
      await triggerPdfPrint('https://example.com/actually-svg.pdf');
      expect(appendChildSpy).not.toHaveBeenCalled();

      // 4. URL returning application/pdf header but non-PDF body must be rejected
      globalThis.fetch = vi.fn(async () =>
        new Response('<html><body>XSS</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'application/pdf' },
        })
      ) as unknown as typeof fetch;
      await triggerPdfPrint('https://example.com/spoofed-header.pdf');
      expect(appendChildSpy).not.toHaveBeenCalled();

      // 5. configurePdfWorker rejects javascript:, data:, http:, blob:, and protocol-relative workerSrc
      expect(isSafePdfWorkerSrc('/assets/pdf.worker.mjs')).toBe(true);
      expect(isSafePdfWorkerSrc('./pdf.worker.mjs')).toBe(true);
      expect(isSafePdfWorkerSrc('https://cdn.example.com/pdf.worker.mjs')).toBe(true);
      expect(isSafePdfWorkerSrc('javascript:alert(1)')).toBe(false);
      expect(isSafePdfWorkerSrc('data:text/javascript,alert(1)')).toBe(false);
      expect(isSafePdfWorkerSrc('http://evil.example/worker.js')).toBe(false);
      expect(isSafePdfWorkerSrc('//evil.example/worker.js')).toBe(false);
      expect(isSafePdfWorkerSrc('/..//evil.example/worker.js')).toBe(false);
      expect(isSafePdfWorkerSrc('blob:https://example.com/worker')).toBe(false);
      expect(isSafePdfUrl('/..//evil.example/invoice.pdf')).toBe(false);
      expect(isSafePdfUrl('/./..//evil.example/invoice.pdf')).toBe(false);

      const host = { GlobalWorkerOptions: { workerSrc: '/safe/initial.mjs' } };
      configurePdfWorker('javascript:alert(1)', host);
      configurePdfWorker('data:text/javascript,evil()', host);
      configurePdfWorker('http://insecure.example/worker.js', host);
      expect(host.GlobalWorkerOptions.workerSrc).toBe('/safe/initial.mjs');

      configurePdfWorker('https://cdn.example.com/pdf.worker.mjs', host);
      expect(host.GlobalWorkerOptions.workerSrc).toBe('https://cdn.example.com/pdf.worker.mjs');
    } finally {
      appendChildSpy.mockRestore();
      globalThis.fetch = origFetch;
    }
  });

  it('appends download anchor to document.body before click and strips query/hash from filename', () => {
    let wasConnectedDuringClick = false;
    let clickedAnchor: HTMLAnchorElement | null = null;
    const origCreateElement = document.createElement.bind(document);

    vi.spyOn(document, 'createElement').mockImplementation((tagName: string, ...args) => {
      const el = origCreateElement(tagName, ...args);
      if (tagName === 'a') {
        clickedAnchor = el as HTMLAnchorElement;
        el.click = vi.fn(() => {
          wasConnectedDuringClick = el.isConnected;
        });
      }
      return el;
    });

    triggerPdfDownload('https://example.com/files/invoice-2026.pdf?sig=abc123#page=2');
    expect(wasConnectedDuringClick).toBe(true);
    expect((clickedAnchor as HTMLAnchorElement | null)?.download).toBe('invoice-2026.pdf');
    expect((clickedAnchor as HTMLAnchorElement | null)?.isConnected).toBe(false);
  });

  it('cleans up print iframe when onload never fires and falls back to window.open on cross-origin SecurityError', async () => {
    vi.useFakeTimers();
    const originalOpen = window.open;
    const origFetch = globalThis.fetch;
    try {
      const revokeSpy = vi.fn();
      window.URL.createObjectURL = vi.fn(() => 'blob:https://example.com/never-loads');
      window.URL.revokeObjectURL = revokeSpy;

      let neverLoadedIframe: HTMLIFrameElement | null = null;
      const origCreateElement = document.createElement.bind(document);
      vi.spyOn(document, 'createElement').mockImplementation((tagName: string, ...args) => {
        const el = origCreateElement(tagName, ...args);
        if (tagName === 'iframe') {
          neverLoadedIframe = el as HTMLIFrameElement;
        }
        return el;
      });

      const file = new File(['%PDF-1.4\npdf'], 'stalled.pdf', { type: 'application/pdf' });
      await triggerPdfPrint(file);
      expect(neverLoadedIframe).not.toBeNull();
      expect((neverLoadedIframe as unknown as HTMLIFrameElement).style.display).not.toBe('none');
      expect((neverLoadedIframe as unknown as HTMLIFrameElement).style.position).toBe('fixed');
      expect((neverLoadedIframe as unknown as HTMLIFrameElement).isConnected).toBe(true);

      // Even without onload ever firing, fallback cleanup removes iframe & revokes blob
      vi.advanceTimersByTime(60_000);
      expect((neverLoadedIframe as unknown as HTMLIFrameElement).isConnected).toBe(false);
      vi.advanceTimersByTime(1000);
      expect(revokeSpy).toHaveBeenCalledWith('blob:https://example.com/never-loads');

      // Cross-origin SecurityError falls back to window.open without leaking iframe
      globalThis.fetch = vi.fn(async () =>
        new Response(new TextEncoder().encode('%PDF-1.4\n%%EOF'), {
          status: 200,
          headers: { 'Content-Type': 'application/pdf' },
        })
      ) as unknown as typeof fetch;
      window.URL.createObjectURL = vi.fn(() => 'blob:https://example.com/verified-protected');

      const openSpy = vi.fn(() => ({}) as Window);
      window.open = openSpy;
      let crossOriginIframe: HTMLIFrameElement | null = null;
      vi.spyOn(document, 'createElement').mockImplementation((tagName: string, ...args) => {
        const el = origCreateElement(tagName, ...args);
        if (tagName === 'iframe') {
          crossOriginIframe = el as HTMLIFrameElement;
          Object.defineProperty(el, 'contentWindow', {
            value: {
              addEventListener: () => {
                throw new DOMException('Blocked cross-origin frame', 'SecurityError');
              },
              removeEventListener: () => {
                throw new DOMException('Blocked cross-origin frame', 'SecurityError');
              },
              print: () => {
                throw new DOMException('Blocked cross-origin frame', 'SecurityError');
              },
            },
            configurable: true,
          });
        }
        return el;
      });

      await triggerPdfPrint('https://cdn.example.org/protected.pdf');
      (crossOriginIframe as unknown as HTMLIFrameElement).onload?.(new Event('load'));
      vi.advanceTimersByTime(100);
      expect(openSpy).toHaveBeenCalledWith(
        'blob:https://example.com/verified-protected',
        '_blank',
        'noopener,noreferrer'
      );
      expect((crossOriginIframe as unknown as HTMLIFrameElement).isConnected).toBe(false);
    } finally {
      globalThis.fetch = origFetch;
      window.open = originalOpen;
      vi.useRealTimers();
    }
  });

  it('preserves non-plain documentOptions (Headers, ArrayBuffer, AbortSignal, URL) and resets rotation on file change', async () => {
    let capturedSource: Record<string, unknown> | null = null;
    const getDocumentMock = vi.fn((source: Record<string, unknown>) => {
      capturedSource = source;
      return {
        promise: Promise.resolve({
          numPages: 2,
          getPage: vi.fn(async () => ({
            getViewport: ({ scale }: { scale: number }) => ({ width: 400 * scale, height: 600 * scale }),
            render: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() })),
          })),
          destroy: vi.fn(),
        }),
        destroy: vi.fn(),
      };
    });
    const mockPdfjsLib: PdfJsLike = {
      GlobalWorkerOptions: { workerSrc: '' },
      getDocument: getDocumentMock,
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);

    const headers = new Headers({ 'X-Custom': '1' });
    const cMapBuffer = new ArrayBuffer(8);
    const controller = new AbortController();
    const baseUrl = new URL('https://example.com/cmaps/');
    const options = {
      httpHeaders: headers,
      cMapData: cMapBuffer,
      signal: controller.signal,
      cMapUrlObj: baseUrl,
    };

    const { rerender } = render(
      <PdfCanvasViewer
        file="https://example.com/first.pdf"
        pdfjsLib={mockPdfjsLib}
        documentOptions={options}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('pdf-canvas-document')).toBeInTheDocument();
    });
    expect(capturedSource?.httpHeaders).toBe(headers);
    expect(capturedSource?.cMapData).toBe(cMapBuffer);
    expect(capturedSource?.signal).toBe(controller.signal);
    expect(capturedSource?.cMapUrlObj).toBe(baseUrl);

    // Rotate 90 degrees, then switch file and assert rotation resets to 0
    fireEvent.click(screen.getByRole('button', { name: /rotate/i }));
    expect(screen.getByTestId('pdf-canvas-document')).toHaveAttribute('data-rotate', '90');

    rerender(
      <PdfCanvasViewer
        file="https://example.com/second.pdf"
        pdfjsLib={mockPdfjsLib}
        documentOptions={options}
      />
    );
    await waitFor(() => {
      expect(screen.getByTestId('pdf-canvas-document')).toHaveAttribute('data-rotate', '0');
    });
  });

  it('allows Vite dev loopback http:// worker URLs (incl. *.localhost RFC 6761) on local http: dev origins while rejecting them on https: production origins and rejecting spoofed hosts, userinfo, and unsafe schemes', () => {
    // Positive Vite dev loopback URLs on jsdom's default http://localhost:3000 dev origin
    const validLoopbackUrls = [
      'http://localhost:5173/node_modules/.vite/deps/pdf.worker.min.mjs',
      'http://localhost:5173/assets/pdf.worker.min.mjs?v=abc123',
      'http://localhost/pdf.worker.min.mjs',
      'HTTP://LOCALHOST:5173/assets/pdf.worker.min.mjs',
      'http://admin.localhost:5173/assets/pdf.worker.min.mjs',
      'http://sub.app.localhost:5173/pdf.worker.min.mjs',
      'http://127.0.0.1:5173/node_modules/pdfjs-dist/build/pdf.worker.min.mjs',
      'http://127.0.0.1/pdf.worker.min.mjs',
      'http://[::1]:5173/node_modules/pdfjs-dist/build/pdf.worker.min.mjs',
      'http://[::1]/pdf.worker.min.mjs',
      'https://cdn.example.com/pdf.worker.min.mjs',
      '/assets/pdf.worker.min.mjs',
      './pdf.worker.min.mjs',
    ];
    for (const url of validLoopbackUrls) {
      expect(isSafePdfWorkerSrc(url), `expected valid workerSrc: ${url}`).toBe(true);
    }

    // Negative security edge cases
    const invalidWorkerUrls = [
      'http://cdn.example.com/w.js',
      'http://10.0.0.1:5173/w.js',
      'http://192.168.1.10:5173/w.js',
      'http://0.0.0.0:5173/w.js',
      'http://127.0.0.2:5173/w.js',
      'http://localhost.evil.com/w.js',
      'http://127.0.0.1.evil.com/w.js',
      'http://evil-localhost:5173/w.js',
      'http://.localhost:5173/w.js',
      'http://sub..localhost:5173/w.js',
      'http://-bad.localhost:5173/w.js',
      'http://bad-.localhost:5173/w.js',
      'http://localhost./w.js',
      'http://user:pass@localhost:5173/w.js',
      'http://@localhost:5173/w.js',
      'http://localhost:5173@evil.com/w.js',
      'https://user:pass@cdn.example.com/w.js',
      '//evil.com/w.js',
      '//localhost:5173/w.js',
      'http:localhost:5173/w.js',
      'http:///localhost/w.js',
      'https:///cdn.example.com/w.js',
      'http:////localhost/w.js',
      'javascript:alert(1)',
      'data:text/javascript,alert(1)',
      'blob:http://localhost:5173/worker',
      'blob:https://example.com/worker',
      'file:///etc/passwd',
      'http://localhost:5173\\w.js',
      '/assets\\w.js',
      'http://localhost:5173/w.js\nX-Injected: 1',
      'http://localhost:5173/w.js\r\n',
      'http://localhost:5173/w.js\u0085',
      '   ',
    ];
    for (const url of invalidWorkerUrls) {
      expect(isSafePdfWorkerSrc(url), `expected rejected workerSrc: ${url}`).toBe(false);
    }
    expect(isSafePdfUrl('http:///localhost/doc.pdf')).toBe(false);
    expect(isSafePdfUrl('https:///cdn.example.com/doc.pdf')).toBe(false);

    // configurePdfWorker accepts Vite dev loopback URLs, canonicalizes absolute URLs, and ignores all rejected URLs
    const host = { GlobalWorkerOptions: { workerSrc: '/initial.worker.mjs' } };
    for (const badUrl of invalidWorkerUrls) {
      configurePdfWorker(badUrl, host);
      expect(host.GlobalWorkerOptions.workerSrc).toBe('/initial.worker.mjs');
    }

    configurePdfWorker('  http://localhost:5173/node_modules/pdfjs-dist/build/pdf.worker.min.mjs  ', host);
    expect(host.GlobalWorkerOptions.workerSrc).toBe(
      'http://localhost:5173/node_modules/pdfjs-dist/build/pdf.worker.min.mjs'
    );

    configurePdfWorker('http://admin.localhost:5173/assets/pdf.worker.min.mjs', host);
    expect(host.GlobalWorkerOptions.workerSrc).toBe(
      'http://admin.localhost:5173/assets/pdf.worker.min.mjs'
    );

    configurePdfWorker('HTTP://LOCALHOST:5173/assets/pdf.worker.min.mjs', host);
    expect(host.GlobalWorkerOptions.workerSrc).toBe(
      'http://localhost:5173/assets/pdf.worker.min.mjs'
    );

    configurePdfWorker('HTTPS://CDN.EXAMPLE.COM/pdf.worker.min.mjs', host);
    expect(host.GlobalWorkerOptions.workerSrc).toBe(
      'https://cdn.example.com/pdf.worker.min.mjs'
    );

    configurePdfWorker('/assets/relative-worker.min.mjs', host);
    expect(host.GlobalWorkerOptions.workerSrc).toBe('/assets/relative-worker.min.mjs');

    configurePdfWorker('http://127.0.0.1:5173/pdf.worker.min.mjs', host);
    expect(host.GlobalWorkerOptions.workerSrc).toBe('http://127.0.0.1:5173/pdf.worker.min.mjs');

    configurePdfWorker('http://[::1]:5173/pdf.worker.min.mjs', host);
    expect(host.GlobalWorkerOptions.workerSrc).toBe('http://[::1]:5173/pdf.worker.min.mjs');

    // Sandboxed resource URL options also accept loopback dev URLs on local http: dev origins while stripping non-loopback http://
    expect(
      getSandboxedPdfOptions(true, {
        cMapUrl: 'http://localhost:5173/cmaps/',
        standardFontDataUrl: 'http://cdn.example.com/fonts/',
      })
    ).toEqual({
      cMapUrl: 'http://localhost:5173/cmaps/',
      ...SANDBOXED_PDF_DOCUMENT_OPTIONS,
    });

    // Production https: pages and non-loopback http: pages MUST reject ALL http:// loopback worker & cMap URLs!
    const originalLocation = window.location;
    try {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: { ...originalLocation, protocol: 'https:', hostname: 'app.example.com' },
      });
      for (const loopbackUrl of [
        'http://localhost:5173/pdf.worker.min.mjs',
        'http://admin.localhost:5173/pdf.worker.min.mjs',
        'http://127.0.0.1:5173/pdf.worker.min.mjs',
        'http://[::1]:5173/pdf.worker.min.mjs',
      ]) {
        expect(isSafePdfWorkerSrc(loopbackUrl), `expected https: page to reject ${loopbackUrl}`).toBe(false);
      }
      expect(isSafePdfWorkerSrc('https://cdn.example.com/pdf.worker.min.mjs')).toBe(true);
      expect(isSafePdfWorkerSrc('/assets/pdf.worker.min.mjs')).toBe(true);
      expect(
        getSandboxedPdfOptions(true, {
          cMapUrl: 'http://localhost:5173/cmaps/',
          standardFontDataUrl: 'https://cdn.example.com/fonts/',
        })
      ).toEqual({
        standardFontDataUrl: 'https://cdn.example.com/fonts/',
        ...SANDBOXED_PDF_DOCUMENT_OPTIONS,
      });

      // Non-loopback http: host also rejects http://localhost worker URLs
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: { ...originalLocation, protocol: 'http:', hostname: 'staging.example.com' },
      });
      expect(isSafePdfWorkerSrc('http://localhost:5173/pdf.worker.min.mjs')).toBe(false);

      // Local http://admin.localhost:5173 dev origin allows RFC 6761 *.localhost & loopback workers
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: { ...originalLocation, protocol: 'http:', hostname: 'admin.localhost' },
      });
      expect(isSafePdfWorkerSrc('http://admin.localhost:5173/pdf.worker.min.mjs')).toBe(true);
      expect(isSafePdfWorkerSrc('http://localhost:5173/pdf.worker.min.mjs')).toBe(true);
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
      });
    }
  });

  it('does not mutate GlobalWorkerOptions.workerSrc for unsafe workerSrc and configures valid loopback dev workerSrc on PdfViewer with pdfjsLib', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);

    const createMockPdfjs = (initialWorkerSrc: string): PdfJsLike => ({
      GlobalWorkerOptions: { workerSrc: initialWorkerSrc },
      getDocument: vi.fn(() => ({
        promise: Promise.resolve({
          numPages: 1,
          getPage: vi.fn(async () => ({
            getViewport: ({ scale }: { scale: number }) => ({ width: 400 * scale, height: 600 * scale }),
            render: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() })),
          })),
          destroy: vi.fn(),
        }),
        destroy: vi.fn(),
      })),
    });

    const unsafeMockPdfjs = createMockPdfjs('/initial-safe.worker.mjs');
    const { unmount: unmountUnsafe } = render(
      <PdfViewer file="test.pdf" workerSrc={'/assets/worker.mjs\r\n'} pdfjsLib={unsafeMockPdfjs} />
    );
    await waitFor(() => {
      expect(screen.getByTestId('pdf-canvas-document')).toBeInTheDocument();
    });
    expect(unsafeMockPdfjs.GlobalWorkerOptions?.workerSrc).toBe('/initial-safe.worker.mjs');
    unmountUnsafe();

    const loopbackMockPdfjs = createMockPdfjs('');
    const { unmount: unmountLoopback } = render(
      <PdfViewer
        file="test.pdf"
        workerSrc="http://localhost:5173/pdf.worker.min.mjs"
        pdfjsLib={loopbackMockPdfjs}
      />
    );
    await waitFor(() => {
      expect(screen.getByTestId('pdf-canvas-document')).toBeInTheDocument();
    });
    expect(loopbackMockPdfjs.GlobalWorkerOptions?.workerSrc).toBe(
      'http://localhost:5173/pdf.worker.min.mjs'
    );
    unmountLoopback();
  });

  it('shows accessible loading state instead of flashing not-configured error when isLoadingEngine={true}', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);

    const { rerender } = render(
      <PdfCanvasViewer file="https://example.com/async.pdf" isLoadingEngine />
    );

    expect(screen.getByRole('status')).toHaveTextContent('Loading Document...');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('PDF engine not configured')).not.toBeInTheDocument();

    // When engine loading stops without pdfjsLib, falls back cleanly to not-configured alert
    rerender(<PdfCanvasViewer file="https://example.com/async.pdf" isLoadingEngine={false} />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('PDF engine not configured')).toBeInTheDocument();

    // Once dynamic pdfjsLib resolves, renders the PDF document cleanly
    const resolvedPdfjs: PdfJsLike = {
      GlobalWorkerOptions: { workerSrc: '' },
      getDocument: vi.fn(() => ({
        promise: Promise.resolve({
          numPages: 1,
          getPage: vi.fn(async () => ({
            getViewport: ({ scale }: { scale: number }) => ({ width: 400 * scale, height: 600 * scale }),
            render: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() })),
          })),
          destroy: vi.fn(),
        }),
        destroy: vi.fn(),
      })),
    };
    rerender(
      <PdfCanvasViewer
        file="https://example.com/async.pdf"
        pdfjsLib={resolvedPdfjs}
        isLoadingEngine={false}
      />
    );
    await waitFor(() => {
      expect(screen.getByTestId('pdf-canvas-document')).toBeInTheDocument();
    });

    // PdfViewer also respects isLoadingEngine={true} while dynamic engine is pending
    // and must NOT mutate react-pdf's global singleton workerSrc while isLoadingEngine is true
    const prevWorkerSrc = mockedPdfjs.GlobalWorkerOptions.workerSrc;
    try {
      mockedPdfjs.GlobalWorkerOptions.workerSrc = '/untouched-global.worker.mjs';
      const { rerender: rerenderViewer, unmount } = render(
        <PdfViewer file="test.pdf" workerSrc="/dynamic-only.worker.mjs" isLoadingEngine />
      );
      expect(screen.getByRole('status')).toHaveTextContent('Loading Document...');
      expect(screen.queryByTestId('pdf-document')).not.toBeInTheDocument();
      expect(mockedPdfjs.GlobalWorkerOptions.workerSrc).toBe('/untouched-global.worker.mjs');

      // Once dynamic pdfjsLib resolves, workerSrc is configured on pdfjsLib without touching react-pdf's singleton
      rerenderViewer(
        <PdfViewer
          file="test.pdf"
          workerSrc="/dynamic-only.worker.mjs"
          pdfjsLib={resolvedPdfjs}
          isLoadingEngine={false}
        />
      );
      await waitFor(() => {
        expect(screen.getByTestId('pdf-canvas-document')).toBeInTheDocument();
      });
      expect(resolvedPdfjs.GlobalWorkerOptions?.workerSrc).toBe('/dynamic-only.worker.mjs');
      expect(mockedPdfjs.GlobalWorkerOptions.workerSrc).toBe('/untouched-global.worker.mjs');
      unmount();
    } finally {
      mockedPdfjs.GlobalWorkerOptions.workerSrc = prevWorkerSrc;
    }
  });

  it('rejects unsafe PDF URLs upfront even while isLoadingEngine={true}, guards non-finite/non-positive scales, and preserves forced-colors outlines on controls', async () => {
    const onCanvasErr = vi.fn();
    const { unmount: unmountCanvas } = render(
      <PdfCanvasViewer
        file="javascript:alert(1)"
        isLoadingEngine
        onLoadError={onCanvasErr}
      />
    );
    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.getByText('Unsafe PDF URL')).toBeInTheDocument();
    });
    expect(onCanvasErr).toHaveBeenCalledTimes(1);
    unmountCanvas();

    const onViewerErr = vi.fn();
    const { unmount: unmountViewer } = render(
      <PdfViewer
        file="javascript:alert(1)"
        isLoadingEngine
        onLoadError={onViewerErr}
      />
    );
    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.getByText('Unsafe PDF URL')).toBeInTheDocument();
    });
    expect(onViewerErr).toHaveBeenCalledTimes(1);
    unmountViewer();

    // Non-finite / <= 0 scale safely normalizes to 1.0, and toolbar/pagination buttons keep forced-colors outline
    for (const badScale of [Number.NaN, 0, -2, Number.POSITIVE_INFINITY]) {
      const { unmount: unmountScale } = render(
        <PdfViewer file="test.pdf" scale={badScale} />
      );
      const page = await screen.findByTestId('pdf-page');
      expect(Number(page.getAttribute('data-scale'))).toBeCloseTo(1.0);
      const zoomInBtn = screen.getByRole('button', { name: /zoom in/i });
      expect(zoomInBtn.className).toContain('focus-visible:outline-2');
      expect(zoomInBtn.className).toContain('focus-visible:outline-transparent');
      expect(zoomInBtn.className).not.toContain('focus-visible:outline-none');
      unmountScale();
    }
  });
});
