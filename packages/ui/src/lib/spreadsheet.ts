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

const DEFAULT_CSV_MAX_BYTES = 5 * 1024 * 1024;
const DEFAULT_CSV_MAX_ROWS = 25_000;
const FORBIDDEN_KEYS = ["__proto__", "constructor", "prototype"];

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
  return raw && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : fallback;
}

function makeCsvErr(
  row: number,
  code: CsvParseError["code"],
  message: string
): CsvParseError {
  return { row, code, message };
}

function scanCsvMatrix(
  text: string,
  delim: string,
  maxRows: number,
  skipBlank: boolean,
  trimVals: boolean
): [string[], string[][], boolean, CsvParseError[]] {
  let headers: string[] | null = null;
  const rows: string[][] = [];
  const errors: CsvParseError[] = [];
  let truncated = false;
  let inQuotes = false;
  let field = "";
  let row: string[] = [];
  let line = 1;

  const flush = (rowLine: number): void => {
    const cells = row;
    row = [];
    if (skipBlank && cells.every((c) => !c.trim())) return;
    const norm = trimVals ? cells.map((c) => c.trim()) : cells;
    if (!headers) headers = norm;
    else if (rows.length >= maxRows) {
      truncated = true;
      errors.push(makeCsvErr(rowLine, "MAX_ROWS_EXCEEDED", `Max rows ${maxRows}`));
    } else rows.push(norm);
  };

  const stepQuoted = (i: number): number => {
    const ch = text.charAt(i);
    if (ch === '"') {
      if (text.charAt(i + 1) === '"') {
        field += '"';
        return i + 2;
      }
      inQuotes = false;
      return i + 1;
    }
    if (ch === "\n") line += 1;
    field += ch;
    return i + 1;
  };

  const stepPlain = (i: number): number => {
    const ch = text.charAt(i);
    if (ch === '"' && !field) inQuotes = true;
    else if (ch === delim) {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      row.push(field);
      field = "";
      flush(line);
      line += 1;
      return i + (ch === "\r" && text.charAt(i + 1) === "\n" ? 2 : 1);
    } else field += ch;
    return i + 1;
  };

  let idx = 0;
  while (idx < text.length && !truncated) idx = inQuotes ? stepQuoted(idx) : stepPlain(idx);

  if (!truncated) {
    if (inQuotes) errors.push(makeCsvErr(line, "UNTERMINATED_QUOTE", "Unterminated quote"));
    if (field || row.length) {
      row.push(field);
      flush(line);
    }
  }

  return [headers ?? [], rows, truncated, errors];
}

function buildAliasMap(columns: readonly CsvColumnSpec[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const s of columns) {
    for (const a of [s.key, ...(s.aliases ?? [])]) {
      const n = normalizeCsvHeader(a);
      if (n && !map.has(n)) map.set(n, s.key);
    }
  }
  return map;
}

function mapCsvRecords(
  headers: readonly string[],
  rows: readonly string[][],
  columns: readonly CsvColumnSpec[] | undefined
): [Array<Record<string, string>>, string[], CsvParseError[]] {
  const aliasMap = columns?.length ? buildAliasMap(columns) : null;
  const bindings: Array<[number, string]> = [];
  const used = new Set<string>();
  const missing: string[] = [];
  const errors: CsvParseError[] = [];

  headers.forEach((raw, idx) => {
    const key = aliasMap ? aliasMap.get(normalizeCsvHeader(raw)) : raw.trim();
    if (key && !FORBIDDEN_KEYS.includes(key) && !used.has(key)) {
      used.add(key);
      bindings.push([idx, key]);
    }
  });

  for (const s of columns ?? []) {
    if (s.required && !used.has(s.key)) {
      missing.push(s.key);
      errors.push(makeCsvErr(0, "MISSING_COLUMN", s.key));
    }
  }

  return [
    rows.map((r) => Object.fromEntries(bindings.map(([i, k]) => [k, r.at(i) ?? ""]))),
    missing,
    errors,
  ];
}

/**
 * Pure RFC 4180 bounded CSV parser companion to `buildCsv` and `buildXlsxBlob`.
 *
 * Strips leading UTF-8 BOM, supports quoted fields, escaped `""`, embedded commas and
 * newlines (`\r\n` / `\n`), enforces `maxBytes` (default 5 MiB) and `maxRows` (default 25,000)
 * DoS caps, skips blank rows by default, and optionally maps normalized column aliases.
 */
export function parseCsv(input: string, options?: ParseCsvOptions): ParseCsvResult {
  const maxBytes = posLimit(options?.maxBytes, DEFAULT_CSV_MAX_BYTES);
  const tooLarge =
    input.length > maxBytes || (input.length * 3 > maxBytes && new Blob([input]).size > maxBytes);

  if (tooLarge) {
    return {
      headers: [],
      rows: [],
      records: [],
      missingColumns: [],
      truncated: true,
      errors: [makeCsvErr(0, "MAX_BYTES_EXCEEDED", `${maxBytes}`)],
    };
  }

  const d = options?.delimiter;
  const delim = d?.length === 1 && !'"\r\n'.includes(d) ? d : ",";
  const [headers, rows, truncated, scanErrors] = scanCsvMatrix(
    input.startsWith("\uFEFF") ? input.slice(1) : input,
    delim,
    posLimit(options?.maxRows, DEFAULT_CSV_MAX_ROWS),
    options?.skipBlankRows ?? true,
    options?.trimValues ?? false
  );
  const [records, missingColumns, mapErrors] = mapCsvRecords(headers, rows, options?.columns);

  return {
    headers,
    rows,
    records,
    missingColumns,
    truncated,
    errors: [...scanErrors, ...mapErrors],
  };
}
