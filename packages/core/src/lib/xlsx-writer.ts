import { sanitizeSpreadsheetValue } from "./spreadsheet";

export const XLSX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export interface XlsxSheetInput {
  /** Worksheet tab name (sanitized to valid Excel characters and 31-char limit). */
  name: string;
  /** Optional header row emitted as row 1 before `rows`. */
  headers?: readonly string[] | undefined;
  /** 2D matrix of cell values. */
  rows: ReadonlyArray<ReadonlyArray<unknown>>;
}

interface ZipEntry {
  nameBytes: Uint8Array;
  data: Uint8Array;
  crc32: number;
}

const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const NS_RELS = "http://schemas.openxmlformats.org/package/2006/relationships";
const NS_DOC_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const CT_SHEET = "application/vnd.openxmlformats-officedocument.spreadsheetml";

const textEncoder = new TextEncoder();

const CRC32_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table.set([c >>> 0], i);
  }
  return table;
})();

function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    const entry = CRC32_TABLE.at((crc ^ byte) & 0xff) ?? 0;
    crc = entry ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const XML_ESCAPE_FAST_RE =
  // eslint-disable-next-line no-control-regex
  /[&<>"'\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/;

function isIllegalXmlCharCode(code: number): boolean {
  return (
    code <= 0x08 ||
    code === 0x0b ||
    code === 0x0c ||
    (code >= 0x0e && code <= 0x1f) ||
    code === 0xfffe ||
    code === 0xffff
  );
}

function escapeXmlChar(ch: string): string {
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
      return "&apos;";
    default:
      return ch;
  }
}

function readValidSurrogatePair(value: string, index: number): string | null {
  const nextCode = index + 1 < value.length ? value.charCodeAt(index + 1) : 0;
  if (nextCode >= 0xdc00 && nextCode <= 0xdfff) {
    return value.slice(index, index + 2);
  }
  return null;
}

function escapeXml(value: string): string {
  if (!XML_ESCAPE_FAST_RE.test(value)) {
    return value;
  }
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (isIllegalXmlCharCode(code) || (code >= 0xdc00 && code <= 0xdfff)) {
      continue;
    }
    if (code >= 0xd800 && code <= 0xdbff) {
      const pair = readValidSurrogatePair(value, i);
      if (pair) {
        out += pair;
        i += 1;
      }
      continue;
    }
    out += escapeXmlChar(value.charAt(i));
  }
  return out;
}

function columnIndexToName(zeroBasedIndex: number): string {
  let n = zeroBasedIndex + 1;
  let name = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

function isSheetControlCode(code: number): boolean {
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    code === 0xfffe ||
    code === 0xffff
  );
}

function stripSheetControlChars(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (isSheetControlCode(code) || (code >= 0xdc00 && code <= 0xdfff)) {
      continue;
    }
    if (code >= 0xd800 && code <= 0xdbff) {
      const pair = readValidSurrogatePair(value, i);
      if (pair) {
        out += pair;
        i += 1;
      }
      continue;
    }
    out += value.charAt(i);
  }
  return out;
}

function sliceSafeUtf16(value: string, maxUnits: number): string {
  if (value.length <= maxUnits) {
    return value;
  }
  let end = maxUnits;
  // Avoid cutting between a high surrogate and low surrogate.
  if (end > 0) {
    const lastCode = value.charCodeAt(end - 1);
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
      end -= 1;
    }
  }
  return value.slice(0, end);
}

function trimQuotesAndWhitespace(value: string): string {
  let current = value.trim();
  while (current.length > 0) {
    let start = 0;
    let end = current.length;
    while (start < end && current.charAt(start) === "'") start += 1;
    while (end > start && current.charAt(end - 1) === "'") end -= 1;
    const next = current.slice(start, end).trim();
    if (next === current) {
      break;
    }
    current = next;
  }
  return current;
}

function sanitizeSheetName(raw: string, fallbackIndex: number, usedNames: Set<string>): string {
  const stripped = stripSheetControlChars(raw).replace(/[:\\/?*[\]]/g, " ");
  const cleaned = trimQuotesAndWhitespace(sliceSafeUtf16(trimQuotesAndWhitespace(stripped), 31));
  const base = cleaned || `Sheet${fallbackIndex + 1}`;
  let candidate = base;
  let suffix = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const tag = ` (${suffix})`;
    const prefix = trimQuotesAndWhitespace(
      sliceSafeUtf16(base, Math.max(1, 31 - tag.length))
    ) || "S";
    candidate = `${prefix}${tag}`;
    suffix += 1;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function buildCellXml(raw: unknown, colIndex: number, rowNum: number): string | null {
  if (raw === null || raw === undefined || raw === "") {
    return null;
  }
  const safe = sanitizeSpreadsheetValue(raw);
  if (safe === "") {
    return null;
  }
  const ref = `${columnIndexToName(colIndex)}${rowNum}`;

  if (typeof safe === "number" && Number.isFinite(safe)) {
    return `<c r="${ref}"><v>${safe}</v></c>`;
  }
  if (typeof safe === "boolean") {
    return `<c r="${ref}" t="b"><v>${safe ? 1 : 0}</v></c>`;
  }
  const text = escapeXml(String(safe));
  return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`;
}

function buildWorksheetXml(sheet: XlsxSheetInput): string {
  const allRows: ReadonlyArray<ReadonlyArray<unknown>> =
    sheet.headers && sheet.headers.length > 0
      ? [sheet.headers, ...sheet.rows]
      : sheet.rows;

  const rowXmlParts: string[] = [];

  for (let r = 0; r < allRows.length; r += 1) {
    const row = allRows.at(r);
    if (!row || row.length === 0) continue;
    const rowNum = r + 1;
    const cellParts: string[] = [];

    for (let c = 0; c < row.length; c += 1) {
      const cellXml = buildCellXml(row.at(c), c, rowNum);
      if (cellXml) {
        cellParts.push(cellXml);
      }
    }

    if (cellParts.length > 0) {
      rowXmlParts.push(`<row r="${rowNum}">${cellParts.join("")}</row>`);
    }
  }

  return `${XML_DECL}<worksheet xmlns="${NS_MAIN}"><sheetData>${rowXmlParts.join("")}</sheetData></worksheet>`;
}

const DOS_DATE_1980_01_01 = 0x0021;
const MAX_ZIP32_ENTRIES = 0xffff;
const MAX_ZIP32_SIZE = 0xffffffff;

function buildStoreZip(files: ReadonlyArray<{ path: string; content: string }>): Uint8Array {
  if (files.length > MAX_ZIP32_ENTRIES) {
    throw new RangeError(`XLSX ZIP32 entry limit exceeded (${files.length} > ${MAX_ZIP32_ENTRIES})`);
  }

  const entries: ZipEntry[] = files.map((file) => {
    const nameBytes = textEncoder.encode(file.path);
    const data = textEncoder.encode(file.content);
    if (nameBytes.length > MAX_ZIP32_ENTRIES || data.length > MAX_ZIP32_SIZE) {
      throw new RangeError(`XLSX ZIP32 entry "${file.path}" exceeds 32-bit ZIP limits`);
    }
    return { nameBytes, data, crc32: computeCrc32(data) };
  });

  let localTotal = 0;
  let centralTotal = 0;
  for (const entry of entries) {
    localTotal += 30 + entry.nameBytes.length + entry.data.length;
    centralTotal += 46 + entry.nameBytes.length;
  }

  if (localTotal > MAX_ZIP32_SIZE || centralTotal > MAX_ZIP32_SIZE) {
    throw new RangeError("XLSX ZIP32 archive exceeds 4 GiB offset limit");
  }

  const out = new Uint8Array(localTotal + centralTotal + 22);
  const view = new DataView(out.buffer);
  const offsets: number[] = [];
  let pos = 0;

  for (const entry of entries) {
    offsets.push(pos);
    view.setUint32(pos, 0x04034b50, true);
    view.setUint16(pos + 4, 20, true);
    view.setUint16(pos + 6, 0x0800, true);
    view.setUint16(pos + 8, 0, true);
    view.setUint16(pos + 12, DOS_DATE_1980_01_01, true);
    view.setUint32(pos + 14, entry.crc32, true);
    view.setUint32(pos + 18, entry.data.length, true);
    view.setUint32(pos + 22, entry.data.length, true);
    view.setUint16(pos + 26, entry.nameBytes.length, true);
    out.set(entry.nameBytes, pos + 30);
    out.set(entry.data, pos + 30 + entry.nameBytes.length);
    pos += 30 + entry.nameBytes.length + entry.data.length;
  }

  const centralStart = pos;
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries.at(i);
    const offset = offsets.at(i);
    if (!entry || offset === undefined) continue;
    view.setUint32(pos, 0x02014b50, true);
    view.setUint16(pos + 4, 20, true);
    view.setUint16(pos + 6, 20, true);
    view.setUint16(pos + 8, 0x0800, true);
    view.setUint16(pos + 10, 0, true);
    view.setUint16(pos + 14, DOS_DATE_1980_01_01, true);
    view.setUint32(pos + 16, entry.crc32, true);
    view.setUint32(pos + 20, entry.data.length, true);
    view.setUint32(pos + 24, entry.data.length, true);
    view.setUint16(pos + 28, entry.nameBytes.length, true);
    view.setUint32(pos + 42, offset, true);
    out.set(entry.nameBytes, pos + 46);
    pos += 46 + entry.nameBytes.length;
  }

  view.setUint32(pos, 0x06054b50, true);
  view.setUint16(pos + 8, entries.length, true);
  view.setUint16(pos + 10, entries.length, true);
  view.setUint32(pos + 12, pos - centralStart, true);
  view.setUint32(pos + 16, centralStart, true);

  return out;
}

/**
 * Generates a valid zero-dependency OOXML `.xlsx` archive as raw bytes (`Uint8Array`).
 * Every cell value is neutralized against CWE-1236 formula injection.
 */
export function buildXlsxBytes(sheets: readonly XlsxSheetInput[]): Uint8Array {
  const normalizedSheets: readonly XlsxSheetInput[] =
    sheets.length > 0 ? sheets : [{ name: "Sheet1", rows: [] }];

  const usedNames = new Set<string>();
  const sheetEntries = normalizedSheets.map((sheet, index) => ({
    index: index + 1,
    name: sanitizeSheetName(sheet.name, index, usedNames),
    xml: buildWorksheetXml(sheet),
  }));

  const stylesRelId = `rId${sheetEntries.length + 1}`;

  const contentTypesXml =
    `${XML_DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="${CT_SHEET}.sheet.main+xml"/>` +
    sheetEntries
      .map((s) => `<Override PartName="/xl/worksheets/sheet${s.index}.xml" ContentType="${CT_SHEET}.worksheet+xml"/>`)
      .join("") +
    `<Override PartName="/xl/styles.xml" ContentType="${CT_SHEET}.styles+xml"/></Types>`;

  const rootRelsXml =
    `${XML_DECL}<Relationships xmlns="${NS_RELS}">` +
    `<Relationship Id="rId1" Type="${NS_DOC_REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`;

  const workbookXml =
    `${XML_DECL}<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_DOC_REL}"><sheets>` +
    sheetEntries
      .map((s) => `<sheet name="${escapeXml(s.name)}" sheetId="${s.index}" r:id="rId${s.index}"/>`)
      .join("") +
    `</sheets></workbook>`;

  const workbookRelsXml =
    `${XML_DECL}<Relationships xmlns="${NS_RELS}">` +
    sheetEntries
      .map((s) => `<Relationship Id="rId${s.index}" Type="${NS_DOC_REL}/worksheet" Target="worksheets/sheet${s.index}.xml"/>`)
      .join("") +
    `<Relationship Id="${stylesRelId}" Type="${NS_DOC_REL}/styles" Target="styles.xml"/></Relationships>`;

  const stylesXml =
    `${XML_DECL}<styleSheet xmlns="${NS_MAIN}">` +
    `<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>` +
    `<fills count="1"><fill><patternFill patternType="none"/></fill></fills>` +
    `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
    `<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellXfs></styleSheet>`;

  const zipFiles = [
    { path: "[Content_Types].xml", content: contentTypesXml },
    { path: "_rels/.rels", content: rootRelsXml },
    { path: "xl/workbook.xml", content: workbookXml },
    { path: "xl/_rels/workbook.xml.rels", content: workbookRelsXml },
    { path: "xl/styles.xml", content: stylesXml },
    ...sheetEntries.map((s) => ({ path: `xl/worksheets/sheet${s.index}.xml`, content: s.xml })),
  ];

  return buildStoreZip(zipFiles);
}

/**
 * Generates a zero-dependency OOXML `.xlsx` `Blob` ready for browser downloads or uploads.
 * Eliminates the need for the `xlsx` optional peer dependency and neutralizes CWE-1236 cells.
 */
export function buildXlsxBlob(sheets: readonly XlsxSheetInput[]): Blob {
  const bytes = buildXlsxBytes(sheets);
  return new Blob([bytes.slice()], { type: XLSX_MIME_TYPE });
}
