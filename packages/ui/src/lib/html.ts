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

/**
 * Escapes HTML metacharacters (`&`, `<`, `>`, `"`, `'`) in untrusted text.
 * Pure, RSC/Node-safe utility with zero DOM dependencies.
 */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, escapeHtmlChar);
}
