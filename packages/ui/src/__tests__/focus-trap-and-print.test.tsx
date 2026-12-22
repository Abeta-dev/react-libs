import * as React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { useFocusTrap } from "../hooks/use-focus-trap";
import { buildPrintDocumentHtml, escapeHtml, printHtmlDocument } from "../lib/print";
import { NetworkStatusBanner, NetworkRetryState } from "../feedback/network-status-banner";

function FocusTrapHarness({
  active,
  onEscape,
  empty = false,
}: {
  active: boolean;
  onEscape?: () => void;
  empty?: boolean;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  useFocusTrap(ref, active, onEscape);

  return (
    <div>
      <button type="button" data-testid="outside-trigger">
        Outside
      </button>
      <div ref={ref} data-testid="trap-container">
        {empty ? (
          <span>No focusable controls</span>
        ) : (
          <>
            <button type="button" data-testid="first-btn">
              First
            </button>
            <input type="text" data-testid="middle-input" aria-label="Middle input" />
            <button type="button" data-testid="disabled-btn" disabled>
              Disabled
            </button>
            <button type="button" data-testid="last-btn">
              Last
            </button>
          </>
        )}
      </div>
    </div>
  );
}

describe("useFocusTrap", () => {
  it("focuses the first focusable child on activation and restores prior focus on deactivation", () => {
    const { rerender } = render(<FocusTrapHarness active={false} />);
    const outside = screen.getByTestId("outside-trigger");
    outside.focus();
    expect(document.activeElement).toBe(outside);

    rerender(<FocusTrapHarness active={true} />);
    expect(document.activeElement).toBe(screen.getByTestId("first-btn"));

    rerender(<FocusTrapHarness active={false} />);
    expect(document.activeElement).toBe(outside);
  });

  it("cycles Tab forward from last to first and Shift+Tab backward from first to last", () => {
    render(<FocusTrapHarness active={true} />);
    const first = screen.getByTestId("first-btn");
    const last = screen.getByTestId("last-btn");

    expect(document.activeElement).toBe(first);

    // Shift+Tab on first cycles to last
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);

    // Tab on last cycles back to first
    fireEvent.keyDown(document, { key: "Tab", shiftKey: false });
    expect(document.activeElement).toBe(first);
  });

  it("invokes onEscape when Escape is pressed", () => {
    const onEscape = vi.fn();
    render(<FocusTrapHarness active={true} onEscape={onEscape} />);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  it("falls back to focusing the container when no focusable children exist", () => {
    render(<FocusTrapHarness active={true} empty={true} />);
    const container = screen.getByTestId("trap-container");
    expect(document.activeElement).toBe(container);
    expect(container).toHaveAttribute("tabindex", "-1");
  });

  it("shares activeTrapStack and scroll-lock counter across dual-bundled instances via globalThis Symbol.for", async () => {
    document.body.style.overflow = "auto";
    const stateSymbol = Symbol.for("@abeta.dev/core/focus-trap-state");

    // Simulate a second ESM/CJS copy of useFocusTrap loaded separately via vi.resetModules()
    vi.resetModules();
    const secondModule = await import("../../../core/src/hooks/use-focus-trap");
    const useFocusTrapInstanceB = secondModule.useFocusTrap;

    function DualTrapHarness({ openA, openB }: { openA: boolean; openB: boolean }) {
      const refA = React.useRef<HTMLDivElement>(null);
      const refB = React.useRef<HTMLDivElement>(null);
      useFocusTrap(refA, openA, undefined, { lockBodyScroll: true });
      useFocusTrapInstanceB(refB, openB, undefined, { lockBodyScroll: true });
      return (
        <div>
          <div ref={refA}>
            <button type="button">A</button>
          </div>
          <div ref={refB}>
            <button type="button">B</button>
          </div>
        </div>
      );
    }

    const { rerender, unmount } = render(<DualTrapHarness openA={true} openB={true} />);
    const sharedState = Reflect.get(globalThis, stateSymbol) as {
      activeTrapStack: HTMLElement[];
      activeScrollLocks: number;
      savedBodyOverflow: string | null;
    };
    expect(sharedState).toBeDefined();
    expect(sharedState.activeScrollLocks).toBe(2);
    expect(sharedState.activeTrapStack).toHaveLength(2);
    expect(document.body.style.overflow).toBe("hidden");

    // Closing only trap A must keep body scroll locked while trap B is still open
    rerender(<DualTrapHarness openA={false} openB={true} />);
    expect(sharedState.activeScrollLocks).toBe(1);
    expect(document.body.style.overflow).toBe("hidden");

    // Closing trap B restores original body overflow
    rerender(<DualTrapHarness openA={false} openB={false} />);
    expect(sharedState.activeScrollLocks).toBe(0);
    expect(document.body.style.overflow).toBe("auto");
    unmount();
  });
});

describe("printHtmlDocument", () => {
  const originalOpen = window.open;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    window.open = originalOpen;
  });

  it("escapes HTML entities in title and embeds A4 @media print rules", () => {
    expect(escapeHtml(`<script>alert("x") & 'y'</script>`)).toBe(
      "&lt;script&gt;alert(&quot;x&quot;) &amp; &#39;y&#39;&lt;/script&gt;"
    );

    const html = buildPrintDocumentHtml({
      title: 'Report <2026> & "Summary"',
      bodyHtml: "<main><h1>Document</h1></main>",
      styles: "h1 { font-size: 18pt; }",
    });

    expect(html).toContain("<title>Report &lt;2026&gt; &amp; &quot;Summary&quot;</title>");
    expect(html).toContain("@page { size: A4; margin: 16mm; }");
    expect(html).toContain("@media print");
    expect(html).toContain("h1 { font-size: 18pt; }");
    expect(html).toContain("<main><h1>Document</h1></main>");
  });

  it("writes and prints via popup window when window.open succeeds", () => {
    const docOpen = vi.fn();
    const docWrite = vi.fn();
    const docClose = vi.fn();
    const popupFocus = vi.fn();
    const popupPrint = vi.fn();

    window.open = vi.fn().mockReturnValue({
      opener: window,
      document: { open: docOpen, write: docWrite, close: docClose },
      focus: popupFocus,
      print: popupPrint,
    }) as unknown as typeof window.open;

    const result = printHtmlDocument({
      title: "Printable <Item>",
      bodyHtml: "<p>Hello</p>",
    });

    expect(result).toBe(true);
    expect(docOpen).toHaveBeenCalledTimes(1);
    expect(docWrite).toHaveBeenCalledWith(expect.stringContaining("&lt;Item&gt;"));
    expect(docClose).toHaveBeenCalledTimes(1);
    expect(popupFocus).toHaveBeenCalledTimes(1);
    expect(popupPrint).toHaveBeenCalledTimes(1);
  });

  it("falls back to hidden iframe printing when popups are blocked", () => {
    window.open = vi.fn().mockReturnValue(null) as unknown as typeof window.open;
    const origCreateElement = document.createElement.bind(document);
    const frameFocus = vi.fn();
    const framePrint = vi.fn();
    const frameDocOpen = vi.fn();
    const frameDocWrite = vi.fn();
    const frameDocClose = vi.fn();

    const createSpy = vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === "iframe") {
        Object.defineProperty(el, "contentWindow", {
          configurable: true,
          value: {
            focus: frameFocus,
            print: framePrint,
            addEventListener: vi.fn(),
          },
        });
        Object.defineProperty(el, "contentDocument", {
          configurable: true,
          value: {
            open: frameDocOpen,
            write: frameDocWrite,
            close: frameDocClose,
          },
        });
      }
      return el;
    });

    const result = printHtmlDocument({
      title: "Fallback Print",
      bodyHtml: "<p>Iframe content</p>",
    });

    createSpy.mockRestore();
    expect(result).toBe(true);
    expect(frameDocOpen).toHaveBeenCalledTimes(1);
    expect(frameDocWrite).toHaveBeenCalledWith(expect.stringContaining("<title>Fallback Print</title>"));
    expect(frameDocClose).toHaveBeenCalledTimes(1);
    expect(frameFocus).toHaveBeenCalledTimes(1);
    expect(framePrint).toHaveBeenCalledTimes(1);
  });

  it("recovers from popup SecurityError and cleans up hidden iframe if printing throws", () => {
    window.open = vi.fn().mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    }) as unknown as typeof window.open;
    const origCreateElement = document.createElement.bind(document);
    let createdIframe: HTMLIFrameElement | null = null;

    const createSpy = vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === "iframe") {
        createdIframe = el as HTMLIFrameElement;
        Object.defineProperty(el, "contentWindow", {
          configurable: true,
          value: {
            focus: vi.fn(),
            print: () => {
              throw new Error("Print dialog failed");
            },
            addEventListener: vi.fn(),
          },
        });
        Object.defineProperty(el, "contentDocument", {
          configurable: true,
          value: { open: vi.fn(), write: vi.fn(), close: vi.fn() },
        });
      }
      return el;
    });

    const result = printHtmlDocument({
      title: "Error Cleanup",
      bodyHtml: "<p>Body</p>",
    });

    createSpy.mockRestore();
    expect(result).toBe(false);
    expect(createdIframe).not.toBeNull();
    expect(createdIframe!.isConnected).toBe(false);
  });

  it("emits escaped styleNonce attribute and attaches afterprint AFTER document.close() and BEFORE window.print()", async () => {
    const html = buildPrintDocumentHtml({
      title: "CSP Print",
      bodyHtml: "<p>Secure</p>",
      styleNonce: 'nonce-"xyz"',
    });
    expect(html).toContain('<style nonce="nonce-&quot;xyz&quot;">');

    // Verify @abeta.dev/core/utils exports print helpers
    const coreUtils = await import("../../../core/src/utils");
    expect(typeof coreUtils.printHtmlDocument).toBe("function");
    expect(typeof coreUtils.buildPrintDocumentHtml).toBe("function");

    const callOrder: string[] = [];
    window.open = vi.fn().mockReturnValue(null) as unknown as typeof window.open;
    const origCreateElement = document.createElement.bind(document);
    const createSpy = vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === "iframe") {
        Object.defineProperty(el, "contentWindow", {
          configurable: true,
          value: {
            addEventListener: (evt: string) => callOrder.push(`addEventListener:${evt}`),
            focus: () => callOrder.push("focus"),
            print: () => callOrder.push("print"),
          },
        });
        Object.defineProperty(el, "contentDocument", {
          configurable: true,
          value: {
            open: () => callOrder.push("open"),
            write: () => callOrder.push("write"),
            close: () => callOrder.push("close"),
          },
        });
      }
      return el;
    });

    const ok = printHtmlDocument({ title: "Order Check", bodyHtml: "<p>Hi</p>" });
    createSpy.mockRestore();
    expect(ok).toBe(true);
    expect(callOrder).toEqual([
      "open",
      "write",
      "close",
      "addEventListener:afterprint",
      "focus",
      "print",
    ]);
  });
});

describe("NetworkStatusBanner & NetworkRetryState", () => {
  it("renders nothing when online with zero pending mutations and showWhenOnline is false", () => {
    const { container } = render(<NetworkStatusBanner isOnline={true} pendingCount={0} />);
    expect(container.firstChild).toBeNull();
  });

  it("displays offline alert, pending mutation count, and a >= 44px retry button", () => {
    const onRetry = vi.fn();
    render(
      <NetworkStatusBanner
        isOnline={false}
        pendingCount={4}
        onRetry={onRetry}
        retryLabel="Retry sync"
      />
    );

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByTestId("network-pending-count")).toHaveTextContent("4 pending");

    const retryBtn = screen.getByRole("button", { name: /retry sync/i });
    expect(retryBtn.className).toContain("min-h-[44px]");
    expect(retryBtn.className).toContain("min-w-[44px]");

    fireEvent.click(retryBtn);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("renders reconnecting state with disabled retry button while busy", () => {
    const onRetry = vi.fn();
    render(
      <NetworkStatusBanner
        isOnline={false}
        isReconnecting={true}
        pendingCount={2}
        onRetry={onRetry}
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Reconnecting to network...");
    expect(screen.getByRole("alert")).toHaveAttribute("aria-live", "assertive");
    const retryBtn = screen.getByRole("button", { name: /retry/i });
    expect(retryBtn).toBeDisabled();
    expect(retryBtn).toHaveAttribute("aria-busy", "true");
  });

  it("escapes closing style tags defensively in buildPrintDocumentHtml", () => {
    const html = buildPrintDocumentHtml({
      title: "Safe Print",
      bodyHtml: "<p>Body</p>",
      styles: "body { color: black; }</style><script>alert(1)</script>",
    });
    expect(html).not.toContain("</style><script>");
    expect(html).toContain("<\\/style>");
  });

  it("renders NetworkRetryState with pending count and >= 44px retry control", () => {
    const onRetry = vi.fn();
    render(
      <NetworkRetryState
        title="Unable to sync"
        description="Reconnect to continue."
        pendingCount={3}
        onRetry={onRetry}
      />
    );

    expect(screen.getByText("Unable to sync")).toBeInTheDocument();
    expect(screen.getByText("3 queued changes pending sync")).toBeInTheDocument();

    const btn = screen.getByRole("button", { name: /try again/i });
    expect(btn.className).toContain("min-h-[44px]");
    fireEvent.click(btn);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
