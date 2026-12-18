import { escapeHtml } from "./html";

export { escapeHtml };

export interface PrintHtmlDocumentOptions {
  /** Document title rendered in `<title>` (escaped for HTML safety). */
  title: string;
  /**
   * Inner HTML string placed inside `<body>`.
   * Callers MUST supply trusted markup or escape untrusted text with `escapeHtml`.
   */
  bodyHtml: string;
  /** Optional CSS rules appended inside `<style>` (`</style` sequences are neutralized). */
  styles?: string | undefined;
  /** Optional CSP nonce emitted as `<style nonce="...">` for strict Content-Security-Policy apps. */
  styleNonce?: string | undefined;
}

/** Builds a self-contained A4 print-ready HTML document string. */
export function buildPrintDocumentHtml({
  title,
  bodyHtml,
  styles,
  styleNonce,
}: PrintHtmlDocumentOptions): string {
  const safeTitle = escapeHtml(title);
  const safeStyles = styles ? styles.replace(/<\/style/gi, "<\\/style") : "";
  const safeNonce = styleNonce ? escapeHtml(styleNonce.trim()) : "";
  const styleOpenTag = safeNonce ? `<style nonce="${safeNonce}">` : "<style>";
  return [
    "<!DOCTYPE html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8" />',
    `<title>${safeTitle}</title>`,
    styleOpenTag,
    "@page { size: A4; margin: 16mm; }",
    "* { box-sizing: border-box; }",
    "html, body { margin: 0; padding: 0; background: white; color: black; font-family: system-ui, -apple-system, sans-serif; line-height: 1.5; }",
    "@media print {",
    "  body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }",
    "  .no-print { display: none !important; }",
    "}",
    safeStyles,
    "</style>",
    "</head>",
    `<body>${bodyHtml}</body>`,
    "</html>",
  ]
    .filter(Boolean)
    .join("\n");
}

function writeAndPrintDocument(
  targetWindow: Window,
  targetDocument: Document,
  html: string,
  onAfterPrint?: () => void
): void {
  targetDocument.open();
  targetDocument.write(html);
  targetDocument.close();
  // Attach afterprint AFTER document.close() because document.open() clears prior window listeners.
  if (onAfterPrint && typeof targetWindow.addEventListener === "function") {
    targetWindow.addEventListener("afterprint", onAfterPrint, { once: true });
  }
  if (typeof targetWindow.focus === "function") {
    targetWindow.focus();
  }
  if (typeof targetWindow.print === "function") {
    targetWindow.print();
  }
}

const PRINT_IFRAME_FALLBACK_CLEANUP_MS = 60_000;

function printViaHiddenIframe(html: string): boolean {
  if (!document.body) {
    return false;
  }

  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.opacity = "0";
  iframe.style.pointerEvents = "none";
  document.body.appendChild(iframe);

  let cleaned = false;
  let fallbackTimer: number | null = null;
  const frameWin = iframe.contentWindow;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (fallbackTimer !== null && typeof window.clearTimeout === "function") {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    frameWin?.removeEventListener?.("afterprint", cleanup);
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  };

  const frameDoc = iframe.contentDocument ?? frameWin?.document;
  if (!frameWin || !frameDoc) {
    cleanup();
    return false;
  }

  try {
    writeAndPrintDocument(frameWin, frameDoc, html, cleanup);
  } catch {
    cleanup();
    return false;
  }

  if (typeof window.setTimeout === "function") {
    fallbackTimer = window.setTimeout(cleanup, PRINT_IFRAME_FALLBACK_CLEANUP_MS);
  }

  return true;
}

/**
 * Prints an HTML document in a clean A4 `@media print` layout using a popup window,
 * automatically falling back to a hidden iframe if popups are blocked.
 * Returns `false` when called outside a browser DOM environment.
 */
export function printHtmlDocument(options: PrintHtmlDocumentOptions): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }

  const html = buildPrintDocumentHtml(options);

  if (typeof window.open === "function") {
    try {
      const popup = window.open("", "_blank", "width=900,height=700");
      if (popup && popup.document) {
        try {
          popup.opener = null;
        } catch {
          // Ignore read-only opener environments
        }
        writeAndPrintDocument(popup, popup.document, html);
        return true;
      }
    } catch {
      // Fall back to hidden iframe when popup access throws (e.g. sandboxed SecurityError)
    }
  }

  return printViaHiddenIframe(html);
}
