/**
 * @module @abeta.dev/core
 *
 * Lightweight zero-Radix runtime core for `@abeta.dev/*`:
 * - Root `.` and `./utils`: Pure RSC/Node-safe utilities (`cn`, formatters, masking,
 *   HTML/URL sanitization, CWE-1236 CSV/XLSX, HTTP helpers, offline retry queue,
 *   cross-platform detection, and print HTML builders).
 * - `./hooks`: SSR-hydration-safe pure React 18/19 hooks with zero Radix/Lucide bloat.
 */

export * from "./utils";
export * from "./lib/platform";
export {
  buildPrintDocumentHtml,
  printHtmlDocument,
  type PrintHtmlDocumentOptions,
} from "./lib/print";
