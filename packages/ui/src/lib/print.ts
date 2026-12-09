export interface PrintHtmlDocumentOptions {
  /** Document title rendered in `<title>` (escaped for HTML safety). */
  title: string;
  /** Inner HTML string placed inside `<body>`. */
  bodyHtml: string;
  /** Optional CSS rules appended inside `<style>`. */
  styles?: string | undefined;
}

function escapeHtmlChar(ch: string): string {
  switch (ch) {
    case "&":
      return "&amp;";
    case "<":
      return "&lt;";
    case ">":
      return "&gt;";
    case '"':
      return "&quot;";
    case "'":
      return "&#39;";
    default:
      return ch;
  }
}

/** Escapes special HTML characters in untrusted text such as document titles. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, escapeHtmlChar);
}

/** Builds a self-contained A4 print-ready HTML document string. */
export function buildPrintDocumentHtml({
  title,
  bodyHtml,
  styles,
}: PrintHtmlDocumentOptions): string {
  const safeTitle = escapeHtml(title);
  const safeStyles = styles ? styles.replace(/<\/style/gi, "<\\/style") : "";
  return [
    "<!DOCTYPE html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8" />',
    `<title>${safeTitle}</title>`,
    "<style>",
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

function writeAndPrintDocument(targetWindow: Window, targetDocument: Document, html: string): void {
  targetDocument.open();
  targetDocument.write(html);
  targetDocument.close();
  if (typeof targetWindow.focus === "function") {
    targetWindow.focus();
  }
  if (typeof targetWindow.print === "function") {
    targetWindow.print();
  }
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

  const cleanup = () => {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  };

  const frameWin = iframe.contentWindow;
  const frameDoc = iframe.contentDocument ?? frameWin?.document;
  if (!frameWin || !frameDoc) {
    cleanup();
    return false;
  }

  if (typeof frameWin.addEventListener === "function") {
    frameWin.addEventListener("afterprint", cleanup, { once: true });
  }

  writeAndPrintDocument(frameWin, frameDoc, html);

  if (typeof window.setTimeout === "function") {
    window.setTimeout(cleanup, 1000);
  }

  return true;
}
