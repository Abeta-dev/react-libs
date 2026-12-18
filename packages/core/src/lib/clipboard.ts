/**
 * Universal safe clipboard text copy helper.
 *
 * Uses `navigator.clipboard.writeText` when available in secure browser contexts,
 * falling back cleanly to a temporary hidden `<textarea>` + `document.execCommand("copy")`
 * when clipboard permissions or legacy environments require it. Never throws; SSR/Node-safe.
 */
export async function copyTextSafe(text: string): Promise<boolean> {
  if (typeof text !== "string") {
    return false;
  }

  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }

  if (typeof document === "undefined" || !document.body) {
    return false;
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.top = "-9999px";
  textarea.style.left = "-9999px";
  textarea.style.opacity = "0";

  const previousActive =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;

  document.body.appendChild(textarea);
  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return typeof document.execCommand === "function" && document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea.remove();
    if (previousActive && previousActive.isConnected) {
      previousActive.focus({ preventScroll: true });
    }
  }
}
