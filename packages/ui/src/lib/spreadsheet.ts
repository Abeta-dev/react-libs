const FORMULA_TRIGGERS = "=+-@|%";

function consumeAsciiDigits(str: string, start: number): number {
  let idx = start;
  while (idx < str.length) {
    const code = str.charCodeAt(idx);
    if (code < 48 || code > 57) break;
    idx += 1;
  }
  return idx;
}

function isCleanFiniteNumericString(str: string): boolean {
  if (str.length === 0) return false;
  const start = str.charCodeAt(0) === 45 ? 1 : 0; // optional leading '-'
  const afterInt = consumeAsciiDigits(str, start);
  if (afterInt === start) return false;

  if (afterInt < str.length) {
    if (str.charCodeAt(afterInt) !== 46) return false; // '.'
    const afterFrac = consumeAsciiDigits(str, afterInt + 1);
    if (afterFrac === afterInt + 1 || afterFrac !== str.length) return false;
  }

  return Number.isFinite(Number(str));
}

function isInvisibleOrControlCode(code: number): boolean {
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    code === 0x00ad ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2060 && code <= 0x206f) ||
    code === 0xfeff
  );
}

function isUnicodeWhitespaceCode(code: number): boolean {
  return (
    code === 0x20 ||
    code === 0xa0 ||
    code === 0x1680 ||
    code === 0x180e ||
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000
  );
}

function isLeadingTrimSkipCode(code: number): boolean {
  return isInvisibleOrControlCode(code) || isUnicodeWhitespaceCode(code);
}

function safeToString(val: unknown): string {
  if (typeof val === "string") return val;
  if (typeof val === "symbol") return val.toString();
  try {
    return String(val);
  } catch {
    return Object.prototype.toString.call(val);
  }
}

function hasDangerousSpreadsheetPrefix(str: string): boolean {
  if (str.length === 0) {
    return false;
  }

  // Only allow clean, unpadded finite numeric strings (blocks Number("\t123") === 123 bypasses).
  if (isCleanFiniteNumericString(str)) {
    return false;
  }

  const firstCode = str.charCodeAt(0);
  if (isInvisibleOrControlCode(firstCode) || FORMULA_TRIGGERS.includes(str.charAt(0))) {
    return true;
  }

  let idx = 0;
  while (idx < str.length && isLeadingTrimSkipCode(str.charCodeAt(idx))) {
    idx += 1;
  }

  return idx < str.length && FORMULA_TRIGGERS.includes(str.charAt(idx));
}

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) for CSV and XLSX cells.
 *
 * - Preserves finite numbers and booleans directly.
 * - Allows clean finite numeric strings matching `/^-?\d+(?:\.\d+)?$/`.
 * - Prefixes strings starting with formula triggers (`=`, `+`, `-`, `@`, `|`, `%`),
 *   ASCII control chars (`\x00`–`\x1f` including `\t`, `\r`, `\n`), zero-width spaces (`\u200b`),
 *   or BOM (`\ufeff`), as well as whitespace-padded formula triggers, with a leading single quote `'`.
 */
export function sanitizeSpreadsheetValue(val: unknown): string | number | boolean {
  if (val == null) {
    return "";
  }
  if (typeof val === "boolean") {
    return val;
  }
  if (typeof val === "number") {
    return Number.isFinite(val) ? val : "";
  }

  const str = safeToString(val);
  return hasDangerousSpreadsheetPrefix(str) ? `'${str}` : str;
}

/**
 * Formats a single cell value as an RFC 4180 CSV field with CWE-1236 formula neutralization.
 */
export function csvSafeCell(val: unknown): string {
  const safe = sanitizeSpreadsheetValue(val);
  const str = String(safe);
  return `"${str.replace(/"/g, '""')}"`;
}

export interface CsvBuildOptions {
  /** Prepend UTF-8 BOM (`\uFEFF`) so spreadsheet apps auto-detect UTF-8 (default: false). */
  bom?: boolean | undefined;
  /** Row delimiter (default: `"\n"`). */
  lineEnding?: "\n" | "\r\n" | undefined;
}

/**
 * Builds a CWE-1236-safe RFC 4180 CSV string from header and row arrays.
 * Pure, RSC/Node-safe utility with zero DOM dependencies.
 */
export function buildCsv(
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<unknown>>,
  options?: CsvBuildOptions
): string {
  const lineEnding = options?.lineEnding ?? "\n";
  const lines: string[] = [];

  if (headers.length > 0) {
    lines.push(headers.map((header) => csvSafeCell(header)).join(","));
  }

  for (const row of rows) {
    lines.push(row.map((cell) => csvSafeCell(cell)).join(","));
  }

  const body = lines.join(lineEnding);
  return options?.bom ? `\uFEFF${body}` : body;
}
