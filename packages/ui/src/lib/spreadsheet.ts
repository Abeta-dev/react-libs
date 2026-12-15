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
  code: "MAX_BYTES_EXCEEDED" | "MAX_ROWS_EXCEEDED" | "UNTERMINATED_QUOTE" | "MISSING_COLUMN";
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
  /** True when parsing stopped early due to `maxBytes` or `maxRows`. */
  truncated: boolean;
  /** Non-throwing parse and schema validation diagnostics. */
  errors: CsvParseError[];
}

/**
 * Normalizes a CSV column header for alias matching by stripping UTF-8 BOM,
 * lowercasing, and joining Unicode alphanumeric runs with `_`.
 */
export function normalizeCsvHeader(header: string): string {
  return (header.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join("_");
}

function posLimit(raw: number | undefined, fallback: number): number {
  return raw && raw > 0 && Number.isFinite(raw) ? Math.floor(raw) : fallback;
}

type AddCsvError = (row: number, code: CsvParseError["code"], message?: string) => void;

function scanCsvRows(
  s: string,
  delim: string,
  commit: (row: string[], line: number) => boolean,
  addErr: AddCsvError
): boolean {
  let row: string[] = [];
  let cell = "";
  let line = 1;
  let quoted = false;
  let truncated = false;
  let i = 0;

  while (i < s.length && !truncated) {
    const ch = s.charAt(i);
    i += 1;
    if (quoted && ch !== '"') {
      line += Number(ch === "\n");
      cell += ch;
    } else if (quoted && s.charAt(i) === '"') {
      cell += '"';
      i += 1;
    } else if (quoted || (ch === '"' && !cell)) {
      quoted = !quoted;
    } else if (ch === delim) {
      row.push(cell);
      cell = "";
    } else if ("\r\n".includes(ch)) {
      row.push(cell);
      truncated = commit(row, line);
      row = [];
      cell = "";
      line += 1;
      i += Number(s.startsWith("\r\n", i - 1));
    } else {
      cell += ch;
    }
  }

  if (truncated) return true;
  if (quoted) addErr(line, "UNTERMINATED_QUOTE");
  if (cell || row.length) {
    row.push(cell);
    return commit(row, line);
  }
  return false;
}

/**
 * Pure RFC 4180 bounded CSV parser companion to `buildCsv` and `buildXlsxBlob`.
 *
 * Strips leading UTF-8 BOM, supports quoted fields, escaped `""`, embedded commas and
 * newlines (`\r\n` / `\n`), enforces `maxBytes` (default 5 MiB) and `maxRows` (default 25,000)
 * DoS caps, skips blank rows by default, and optionally maps normalized column aliases.
 */
export function parseCsv(input: string, options?: ParseCsvOptions): ParseCsvResult {
  const errors: CsvParseError[] = [];
  const rows: string[][] = [];
  const addErr: AddCsvError = (row, code, message = code) => {
    errors.push({ row, code, message });
  };

  const cap = posLimit(options?.maxBytes, 5_242_880);
  const maxRows = posLimit(options?.maxRows, 25_000);
  const skipBlank = options?.skipBlankRows ?? true;
  const trim = options?.trimValues ?? false;

  const commit = (row: string[], line: number): boolean => {
    if (skipBlank && !row.some((c) => c.trim())) return false;
    if (rows.length > maxRows) {
      addErr(line, "MAX_ROWS_EXCEEDED");
      return true;
    }
    rows.push(trim ? row.map((c) => c.trim()) : row);
    return false;
  };

  let truncated = input.length > cap || new Blob([input]).size > cap;
  if (truncated) {
    addErr(0, "MAX_BYTES_EXCEEDED");
  } else {
    const d = options?.delimiter;
    truncated = scanCsvRows(
      input.startsWith("\uFEFF") ? input.slice(1) : input,
      d?.length === 1 && !'"\r\n'.includes(d) ? d : ",",
      commit,
      addErr
    );
  }

  const headers = rows.shift() ?? [];
  const cols = options?.columns;
  const bound = new Map<string, number>();
  headers.forEach((raw, idx) => {
    let k: string | undefined = raw.trim();
    if (cols?.length) {
      const h = normalizeCsvHeader(raw);
      k = h
        ? cols.find((c) => [c.key, ...(c.aliases ?? [])].some((a) => normalizeCsvHeader(a) === h))
            ?.key
        : undefined;
    }
    if (k && !FORBIDDEN_KEY_RE.test(k) && !bound.has(k)) bound.set(k, idx);
  });

  const missingColumns: string[] = [];
  if (headers.length || !truncated) {
    for (const c of cols ?? []) {
      if (c.required && !bound.has(c.key)) {
        missingColumns.push(c.key);
        addErr(0, "MISSING_COLUMN", c.key);
      }
    }
  }

  const pairs = [...bound];
  return {
    headers,
    rows,
    records: rows.map((r) => Object.fromEntries(pairs.map(([k, idx]) => [k, r.at(idx) ?? ""]))),
    missingColumns,
    truncated,
    errors,
  };
}
