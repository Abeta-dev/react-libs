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

export interface SanitizeSpreadsheetOptions {
  /**
   * When `true`, strictly prefixes signed numeric values (e.g. `"-1"`, `"-42.5"`, `"+1"`,
   * and negative finite JS numbers) with a leading `'` for strict OWASP CWE-1236 formula
   * neutralization (default: `false`, preserving clean finite negative numeric strings and
   * JS numbers unquoted).
   */
  quoteSignedNumbers?: boolean | undefined;
}

function isCleanFiniteNumericString(str: string, allowLeadingMinus: boolean): boolean {
  if (str.length === 0) return false;
  const start = allowLeadingMinus && str.charCodeAt(0) === 45 ? 1 : 0; // optional leading '-'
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

function hasDangerousSpreadsheetPrefix(str: string, quoteSignedNumbers: boolean): boolean {
  if (str.length === 0) {
    return false;
  }

  // Only allow clean, unpadded finite numeric strings (blocks Number("\t123") === 123 bypasses).
  if (isCleanFiniteNumericString(str, !quoteSignedNumbers)) {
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
 * - Preserves finite numbers and booleans directly (or prefixes negative numbers with `'` when `quoteSignedNumbers: true`).
 * - Allows clean finite numeric strings matching `/^-?\d+(?:\.\d+)?$/` by default (or unsigned `/^\d+(?:\.\d+)?$/` when `quoteSignedNumbers: true`).
 * - Prefixes strings starting with formula triggers (`=`, `+`, `-`, `@`, `|`, `%`),
 *   ASCII control chars (`\x00`–`\x1f` including `\t`, `\r`, `\n`), zero-width spaces (`\u200b`),
 *   or BOM (`\ufeff`), as well as whitespace-padded formula triggers, with a leading single quote `'`.
 */
export function sanitizeSpreadsheetValue(
  val: unknown,
  options?: SanitizeSpreadsheetOptions
): string | number | boolean {
  const quoteSignedNumbers = options?.quoteSignedNumbers === true;
  if (val == null) {
    return "";
  }
  if (typeof val === "boolean") {
    return val;
  }
  if (typeof val === "number") {
    if (!Number.isFinite(val)) return "";
    return quoteSignedNumbers && val < 0 ? `'${String(val)}` : val;
  }

  const str = safeToString(val);
  return hasDangerousSpreadsheetPrefix(str, quoteSignedNumbers) ? `'${str}` : str;
}

/**
 * Formats a single cell value as an RFC 4180 CSV field with CWE-1236 formula neutralization.
 */
export function csvSafeCell(val: unknown, options?: SanitizeSpreadsheetOptions): string {
  const safe = sanitizeSpreadsheetValue(val, options);
  const str = String(safe);
  return `"${str.replace(/"/g, '""')}"`;
}

export interface CsvBuildOptions extends SanitizeSpreadsheetOptions {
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
  const sanitizeOpts = options?.quoteSignedNumbers
    ? { quoteSignedNumbers: true }
    : undefined;
  const lines: string[] = [];

  if (headers.length > 0) {
    lines.push(headers.map((header) => csvSafeCell(header, sanitizeOpts)).join(","));
  }

  for (const row of rows) {
    lines.push(row.map((cell) => csvSafeCell(cell, sanitizeOpts)).join(","));
  }

  const body = lines.join(lineEnding);
  return options?.bom ? `\uFEFF${body}` : body;
}

function startsWithUnquotedDoubleQuote(str: string): boolean {
  let idx = 0;
  while (idx < str.length && isLeadingTrimSkipCode(str.charCodeAt(idx))) {
    idx += 1;
  }
  return idx < str.length && str.charCodeAt(idx) === 34; // '"'
}

/**
 * Formats a single cell value as a CWE-1236-safe TSV field, neutralizing spreadsheet
 * formula triggers (including double-quote-wrapped payloads like `"=1+1"` that Excel
 * and Google Sheets unquote on TSV paste) and replacing embedded tabs/newlines with spaces.
 */
export function sanitizeTsvCell(val: unknown, options?: SanitizeSpreadsheetOptions): string {
  const safe = sanitizeSpreadsheetValue(val, options);
  const collapsed = String(safe).replace(/[\t\r\n\v\f\u0085\u2028\u2029]+/g, " ");
  if (startsWithUnquotedDoubleQuote(collapsed)) {
    return `'${collapsed}`;
  }
  return collapsed;
}

export interface TsvBuildOptions extends SanitizeSpreadsheetOptions {
  /** Row delimiter (default: `"\n"`). */
  lineEnding?: "\n" | "\r\n" | undefined;
}

/**
 * Builds a CWE-1236-safe tab-separated values (TSV) string suitable for spreadsheet paste.
 * Pure, RSC/Node-safe utility with zero DOM dependencies.
 */
export function buildTsv(
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<unknown>>,
  options?: TsvBuildOptions
): string {
  const lineEnding = options?.lineEnding ?? "\n";
  const sanitizeOpts = options?.quoteSignedNumbers
    ? { quoteSignedNumbers: true }
    : undefined;
  const lines: string[] = [];

  if (headers.length > 0) {
    lines.push(headers.map((header) => sanitizeTsvCell(header, sanitizeOpts)).join("\t"));
  }

  for (const row of rows) {
    lines.push(row.map((cell) => sanitizeTsvCell(cell, sanitizeOpts)).join("\t"));
  }

  return lines.join(lineEnding);
}

export interface DownloadCsvOptions {
  /** Prepend UTF-8 BOM (`\uFEFF`) so Excel auto-detects UTF-8 characters (default: `true`). */
  bom?: boolean | undefined;
}

/**
 * Triggers a browser CSV file download with UTF-8 BOM support and deterministic object URL cleanup.
 * Returns `false` in SSR/Node environments where DOM Blob/URL download APIs are unavailable.
 */
export function downloadCsv(
  filename: string,
  csvContent: string,
  options?: DownloadCsvOptions
): boolean {
  if (
    typeof document === "undefined" ||
    !document.body ||
    typeof Blob === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return false;
  }

  const trimmedName = (filename || "export.csv").trim();
  const safeName = trimmedName.toLowerCase().endsWith(".csv")
    ? trimmedName
    : `${trimmedName}.csv`;
  const includeBom = options?.bom ?? true;
  const payload =
    includeBom && !csvContent.startsWith("\uFEFF") ? `\uFEFF${csvContent}` : csvContent;

  const blob = new Blob([payload], { type: "text/csv;charset=utf-8;" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = safeName;
  anchor.style.display = "none";

  let downloaded = false;
  document.body.appendChild(anchor);
  try {
    anchor.click();
    downloaded = true;
    return true;
  } catch {
    return false;
  } finally {
    anchor.remove();
    if (typeof URL.revokeObjectURL === "function") {
      if (downloaded) {
        globalThis.setTimeout(() => {
          URL.revokeObjectURL(objectUrl);
        }, 1000);
      } else {
        URL.revokeObjectURL(objectUrl);
      }
    }
  }
}

const FORBIDDEN_KEY_RE = /^(__proto__|constructor|prototype)$/;

export interface CsvColumnSpec {
  /** Canonical key populated on each mapped record object. */
  key: string;
  /** Accepted header aliases (matched after `normalizeCsvHeader`). */
  aliases?: readonly string[] | undefined;
  /** When true, missing this column adds `key` to `missingColumns` and reports an error. */
  required?: boolean | undefined;
}

export interface ParseCsvOptions {
  /** Single-character field separator (default: `","`). */
  delimiter?: string | undefined;
  /** Maximum UTF-8 byte length accepted before aborting with `MAX_BYTES_EXCEEDED` (default: 5 MiB). */
  maxBytes?: number | undefined;
  /** Maximum number of data rows parsed before stopping with `MAX_ROWS_EXCEEDED` (default: `25_000`). */
  maxRows?: number | undefined;
  /** Maximum number of columns per row before stopping with `MAX_COLUMNS_EXCEEDED` (default: `1_000`). */
  maxColumns?: number | undefined;
  /** Skip blank rows where every cell is whitespace/empty (default: `true`). */
  skipBlankRows?: boolean | undefined;
  /** Trim leading/trailing whitespace from parsed cell values (default: `false`). */
  trimValues?: boolean | undefined;
  /** Optional column specification with header alias normalization and required-column checks. */
  columns?: readonly CsvColumnSpec[] | undefined;
}

export interface CsvParseError {
  /** 1-based source row/line number (`0` for file-level or header-level errors). */
  row: number;
  /** Machine-readable error code. */
  code:
    | "MAX_BYTES_EXCEEDED"
    | "MAX_ROWS_EXCEEDED"
    | "MAX_COLUMNS_EXCEEDED"
    | "UNTERMINATED_QUOTE"
    | "MISSING_COLUMN";
  /** Human-readable diagnostic message. */
  message: string;
}

export interface ParseCsvResult {
  /** Raw header names from the first non-blank row (with any UTF-8 BOM stripped). */
  headers: string[];
  /** Positional parsed data rows (excluding the header row). */
  rows: string[][];
  /** Data rows mapped to objects keyed by resolved column `key` (or header name). */
  records: Array<Record<string, string>>;
  /** Required column keys missing from the header row (populated when `columns` is set). */
  missingColumns: string[];
  /** True when parsing stopped early due to `maxBytes`, `maxRows`, or `maxColumns`. */
  truncated: boolean;
  /** Non-throwing parse and schema validation diagnostics. */
  errors: CsvParseError[];
}

/**
 * Normalizes a CSV column header for alias matching by stripping UTF-8 BOM,
 * NFC-normalizing, lowercasing, and joining Unicode alphanumeric runs with `_`.
 */
export function normalizeCsvHeader(header: string): string {
  if (typeof header !== "string") return "";
  return (header.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join("_");
}

function posLimit(raw: number | undefined, fallback: number): number {
  return raw && raw > 0 && Number.isFinite(raw) ? Math.floor(raw) : fallback;
}

function exceedsUtf8Bytes(s: string, cap: number): boolean {
  if (s.length > cap) return true;
  if (s.length * 3 <= cap) return false;
  return new TextEncoder().encode(s).byteLength > cap;
}

type AddCsvError = (row: number, code: CsvParseError["code"], message: string) => void;

interface CsvScanState {
  s: string;
  delim: string;
  maxCols: number;
  row: string[];
  parts: string[];
  segStart: number;
  line: number;
  quoted: boolean;
  hasCell: boolean;
  i: number;
  commit: (row: string[], line: number) => boolean;
  addErr: AddCsvError;
}

function pushCsvCell(st: CsvScanState, end: number): boolean {
  if (st.row.length >= st.maxCols) {
    st.addErr(st.line, "MAX_COLUMNS_EXCEEDED", `Exceeds maxColumns (${st.maxCols})`);
    return true;
  }
  if (end > st.segStart) st.parts.push(st.s.slice(st.segStart, end));
  st.row.push(st.parts.length <= 1 ? (st.parts[0] ?? "") : st.parts.join(""));
  st.parts = [];
  return false;
}

function stepCsvQuoted(st: CsvScanState): void {
  const ch = st.s.charAt(st.i);
  if (ch !== '"') {
    if (ch === "\n" || (ch === "\r" && st.s.charAt(st.i + 1) !== "\n")) st.line += 1;
    st.i += 1;
    return;
  }
  if (st.s.charAt(st.i + 1) === '"') {
    st.parts.push(st.s.slice(st.segStart, st.i + 1));
    st.i += 2;
  } else {
    if (st.i > st.segStart) st.parts.push(st.s.slice(st.segStart, st.i));
    st.quoted = false;
    st.i += 1;
  }
  st.segStart = st.i;
}

function stepCsvPlain(st: CsvScanState): boolean {
  const ch = st.s.charAt(st.i);
  if (ch === '"' && !st.hasCell) {
    st.quoted = true;
    st.hasCell = true;
    st.segStart = ++st.i;
    return false;
  }
  if (ch === st.delim) {
    if (pushCsvCell(st, st.i)) return true;
    st.hasCell = false;
    st.segStart = ++st.i;
    return false;
  }
  if (ch === "\r" || ch === "\n") {
    if (pushCsvCell(st, st.i) || st.commit(st.row, st.line)) return true;
    st.row = [];
    st.hasCell = false;
    st.line += 1;
    st.i += ch === "\r" && st.s.charAt(st.i + 1) === "\n" ? 2 : 1;
    st.segStart = st.i;
    return false;
  }
  st.hasCell = true;
  st.i += 1;
  return false;
}

function scanCsvRows(
  s: string,
  delim: string,
  maxCols: number,
  commit: (row: string[], line: number) => boolean,
  addErr: AddCsvError
): boolean {
  const st: CsvScanState = {
    s,
    delim,
    maxCols,
    row: [],
    parts: [],
    segStart: 0,
    line: 1,
    quoted: false,
    hasCell: false,
    i: 0,
    commit,
    addErr,
  };

  while (st.i < st.s.length) {
    if (st.quoted) stepCsvQuoted(st);
    else if (stepCsvPlain(st)) return true;
  }

  if (st.quoted) st.addErr(st.line, "UNTERMINATED_QUOTE", "Unterminated quote");
  if (st.hasCell || st.row.length > 0) {
    return pushCsvCell(st, st.s.length) || st.commit(st.row, st.line);
  }
  return false;
}

function buildCsvAliasMap(cols: readonly CsvColumnSpec[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const c of cols) {
    for (const a of [c.key, ...(c.aliases ?? [])]) {
      const n = normalizeCsvHeader(a);
      if (n && !map.has(n)) map.set(n, c.key);
    }
  }
  return map;
}

function bindCsvHeaders(
  headers: readonly string[],
  cols: readonly CsvColumnSpec[] | undefined,
  truncated: boolean,
  addErr: AddCsvError
): [Array<[string, number]>, string[]] {
  const aliasMap = cols?.length ? buildCsvAliasMap(cols) : null;
  const bound = new Map<string, number>();
  headers.forEach((raw, idx) => {
    const k = aliasMap ? aliasMap.get(normalizeCsvHeader(raw)) : raw.trim();
    if (k && !FORBIDDEN_KEY_RE.test(k) && !bound.has(k)) bound.set(k, idx);
  });

  const missing: string[] = [];
  if (headers.length || !truncated) {
    for (const c of cols ?? []) {
      if (c.required && !bound.has(c.key)) {
        missing.push(c.key);
        addErr(0, "MISSING_COLUMN", `Missing column: ${c.key}`);
      }
    }
  }
  return [[...bound], missing];
}

/**
 * Pure RFC 4180 bounded CSV parser companion to `buildCsv` and `buildXlsxBlob`.
 *
 * Strips leading UTF-8 BOM, supports quoted fields, escaped `""`, embedded commas and
 * newlines (`\r\n` / `\n` / `\r`), enforces `maxBytes` (default 5 MiB), `maxRows`
 * (default 25,000), and `maxColumns` (default 1,000) DoS caps, skips blank rows by
 * default, and optionally maps normalized column aliases with O(1) lookup.
 */
export function parseCsv(input: string, options?: ParseCsvOptions): ParseCsvResult {
  const rawInput = typeof input === "string" ? input : "";
  const errors: CsvParseError[] = [];
  const rows: string[][] = [];
  const addErr: AddCsvError = (row, code, message) => {
    errors.push({ row, code, message });
  };

  const cap = posLimit(options?.maxBytes, 5_242_880);
  const maxRows = posLimit(options?.maxRows, 25_000);
  const maxCols = posLimit(options?.maxColumns, 1_000);
  const skipBlank = options?.skipBlankRows ?? true;
  const trim = options?.trimValues ?? false;

  const commit = (row: string[], line: number): boolean => {
    if (skipBlank && !row.some((c) => c.trim())) return false;
    if (rows.length > maxRows) {
      addErr(line, "MAX_ROWS_EXCEEDED", `Exceeds maxRows (${maxRows})`);
      return true;
    }
    rows.push(trim ? row.map((c) => c.trim()) : row);
    return false;
  };

  let truncated = exceedsUtf8Bytes(rawInput, cap);
  if (truncated) {
    addErr(0, "MAX_BYTES_EXCEEDED", `Exceeds maxBytes (${cap})`);
  } else {
    const d = options?.delimiter;
    truncated = scanCsvRows(
      rawInput.startsWith("\uFEFF") ? rawInput.slice(1) : rawInput,
      d?.length === 1 && !'"\r\n'.includes(d) ? d : ",",
      maxCols,
      commit,
      addErr
    );
  }

  const headers = rows.shift() ?? [];
  const [pairs, missingColumns] = bindCsvHeaders(headers, options?.columns, truncated, addErr);

  return {
    headers,
    rows,
    records: rows.map((r) => Object.fromEntries(pairs.map(([k, idx]) => [k, r.at(idx) ?? ""]))),
    missingColumns,
    truncated,
    errors,
  };
}
