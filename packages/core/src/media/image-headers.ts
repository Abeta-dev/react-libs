/**
 * @file image-headers.ts — Pure binary header parsers & security sniffers for `@abeta.dev/core/media`.
 *
 * Zero dependencies, SSR/Node/Worker-safe:
 * - Rejects SVG / XML / HTML scriptable payloads fail-closed (both by MIME and magic bytes).
 * - Parses JPEG APP1 EXIF IFD0 tag `0x0112` (Orientation `1..8`).
 * - Probes raster header dimensions (PNG, JPEG SOF, GIF, WebP VP8/VP8L/VP8X, BMP)
 *   before full image decode so pixel-flood decompression bombs are rejected pre-decode.
 */

export const EXIF_HEADER_SCAN_BYTES = 131_072;
export const DEFAULT_MAX_INPUT_DIMENSION = 16_384;
export const DEFAULT_MAX_INPUT_PIXELS = 64_000_000;

const MAX_JPEG_SEGMENTS = 512;
const MARKUP_PREFIX_SCAN_CHARS = 32;
const ALLOWED_OUTPUT_MIMES = new Set(["image/webp", "image/jpeg", "image/png"]);
const ALLOWED_FALLBACK_MIMES = new Set(["image/jpeg", "image/png"]);
const COMPRESSIBLE_RASTER_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/bmp",
]);
const BLOCKED_DECLARATION_PREFIXES = ["<!--", "<?", "<!"] as const;
const BLOCKED_OPENING_TAGS = [
  "<svg",
  "<html",
  "<head",
  "<body",
  "<script",
  "<iframe",
  "<object",
  "<embed",
  "<img",
  "<math",
  "<meta",
  "<style",
  "<link",
  "<form",
  "<a",
] as const;

export interface ProbedImageDimensions {
  readonly width: number;
  readonly height: number;
}

export interface InspectedImageHeader {
  readonly exifOrientation: number;
  readonly probedDimensions: ProbedImageDimensions | null;
  readonly isGif: boolean;
}

export function assertAllowedOutputMime(
  mime: string,
  fallbackOnly = false
): void {
  const allowed = fallbackOnly ? ALLOWED_FALLBACK_MIMES : ALLOWED_OUTPUT_MIMES;
  if (typeof mime !== "string" || !allowed.has(mime)) {
    throw new RangeError(
      `Unsupported ${fallbackOnly ? "fallbackOutputType" : "outputType"}: "${String(mime)}"`
    );
  }
}

/**
 * Returns `true` for standard browser-decodable single-frame raster MIME types
 * (`image/jpeg`, `image/jpg`, `image/png`, `image/webp`, `image/bmp`), and `false`
 * for animated, vector, mobile-raw, empty, or non-image MIME types (`image/gif`,
 * `image/heic`, `image/heif`, `image/svg+xml`, `image/avif`, etc.).
 */
export function isCompressibleRasterMime(mime: string): boolean {
  if (typeof mime !== "string") return false;
  const baseMime = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  return COMPRESSIBLE_RASTER_MIMES.has(baseMime);
}

/**
 * Rejects SVG (`image/svg+xml`) and non-raster MIME types fail-closed before decode or passthrough.
 * Empty string or `"application/octet-stream"` is permitted here and checked via byte sniffing.
 */
export function assertSafeRasterMime(mimeType: string | undefined): void {
  if (!mimeType) return;
  const baseMime = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!baseMime || baseMime === "application/octet-stream") return;
  if (baseMime.includes("svg") || baseMime.includes("xml") || baseMime.includes("html")) {
    throw new TypeError("SVG/XML/HTML payloads are not supported by raster image compression");
  }
  if (!baseMime.startsWith("image/")) {
    throw new TypeError(`Non-image MIME type "${baseMime}" is not supported by image compression`);
  }
}

interface TextHeaderEncoding {
  readonly start: number;
  readonly stride: 1 | 2;
  readonly littleEndian: boolean;
}

function isAsciiWhitespace(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d || code === 0x0c;
}

function detectTextHeaderEncoding(view: DataView, limit: number): TextHeaderEncoding {
  if (
    limit >= 3 &&
    view.getUint8(0) === 0xef &&
    view.getUint8(1) === 0xbb &&
    view.getUint8(2) === 0xbf
  ) {
    return { start: 3, stride: 1, littleEndian: false };
  }
  if (limit >= 2 && view.getUint8(0) === 0xff && view.getUint8(1) === 0xfe) {
    return { start: 2, stride: 2, littleEndian: true };
  }
  if (limit >= 2 && view.getUint8(0) === 0xfe && view.getUint8(1) === 0xff) {
    return { start: 2, stride: 2, littleEndian: false };
  }
  return { start: 0, stride: 1, littleEndian: false };
}

function readEncodedCodeUnit(view: DataView, offset: number, enc: TextHeaderEncoding): number {
  return enc.stride === 2 ? view.getUint16(offset, enc.littleEndian) : view.getUint8(offset);
}

function findLeadingNonWhitespace(view: DataView, limit: number, enc: TextHeaderEncoding): number {
  let pos = enc.start;
  while (pos + enc.stride <= limit && isAsciiWhitespace(readEncodedCodeUnit(view, pos, enc))) {
    pos += enc.stride;
  }
  return pos;
}

function readLowercaseAsciiPrefix(
  view: DataView,
  start: number,
  limit: number,
  enc: TextHeaderEncoding
): string {
  let ascii = "";
  for (
    let pos = start;
    pos + enc.stride <= limit && ascii.length < MARKUP_PREFIX_SCAN_CHARS;
    pos += enc.stride
  ) {
    const code = readEncodedCodeUnit(view, pos, enc);
    if (code > 0x7f) break;
    ascii += code >= 0x41 && code <= 0x5a ? String.fromCharCode(code + 32) : String.fromCharCode(code);
  }
  return ascii;
}

function matchesBlockedOpeningTag(ascii: string): boolean {
  for (const tag of BLOCKED_OPENING_TAGS) {
    if (!ascii.startsWith(tag)) continue;
    if (ascii.length === tag.length) return true;
    const nextCode = ascii.charCodeAt(tag.length);
    if (
      nextCode === 0x3e || // '>'
      nextCode === 0x2f || // '/'
      nextCode === 0x3a || // ':' (XML namespace prefix)
      isAsciiWhitespace(nextCode)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Inspects the full scanned header buffer for disguised SVG, XML, or HTML/script payloads
 * (handling UTF-8 / UTF-16LE / UTF-16BE BOMs, arbitrary ASCII whitespace padding,
 * HTML/XML comments, processing instructions, doctypes, and executable opening tags).
 */
export function assertSafeRasterBytes(bytes: Uint8Array): void {
  const limit = bytes.byteLength;
  if (limit === 0) return;

  const view = new DataView(bytes.buffer, bytes.byteOffset, limit);
  const enc = detectTextHeaderEncoding(view, limit);
  const start = findLeadingNonWhitespace(view, limit, enc);
  if (start + enc.stride > limit || readEncodedCodeUnit(view, start, enc) !== 0x3c) return;

  const ascii = readLowercaseAsciiPrefix(view, start, limit, enc);
  const hasBlockedDeclaration = BLOCKED_DECLARATION_PREFIXES.some((prefix) =>
    ascii.startsWith(prefix)
  );
  if (hasBlockedDeclaration || matchesBlockedOpeningTag(ascii)) {
    throw new TypeError("SVG/XML/HTML payloads are not supported by raster image compression");
  }
}

export function assertImageDimensionsWithinLimits(
  width: number,
  height: number,
  maxInputDimension: number,
  maxInputPixels: number
): void {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new RangeError("Decoded image dimensions must be positive finite numbers");
  }
  if (width > maxInputDimension || height > maxInputDimension) {
    throw new RangeError(
      `Input image dimensions (${width}x${height}) exceed maxInputDimension (${maxInputDimension})`
    );
  }
  if (width * height > maxInputPixels) {
    throw new RangeError(
      `Input image pixel count (${width * height}) exceeds maxInputPixels (${maxInputPixels})`
    );
  }
}

function isStandaloneJpegMarker(marker: number): boolean {
  return marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8);
}

function isJpegSofMarker(marker: number): boolean {
  return (
    (marker >= 0xc0 && marker <= 0xc3) ||
    (marker >= 0xc5 && marker <= 0xc7) ||
    (marker >= 0xc9 && marker <= 0xcb) ||
    (marker >= 0xcd && marker <= 0xcf)
  );
}

function hasExifSignature(view: DataView, start: number, segmentEnd: number): boolean {
  if (segmentEnd - start < 6) return false;
  return (
    view.getUint8(start) === 0x45 &&
    view.getUint8(start + 1) === 0x78 &&
    view.getUint8(start + 2) === 0x69 &&
    view.getUint8(start + 3) === 0x66 &&
    view.getUint8(start + 4) === 0x00 &&
    view.getUint8(start + 5) === 0x00
  );
}

function parseTiffExifOrientation(view: DataView, tiffStart: number, segmentEnd: number): number {
  const tiffLen = segmentEnd - tiffStart;
  if (tiffLen < 8) return 1;

  const byteOrder = view.getUint16(tiffStart, false);
  const littleEndian = byteOrder === 0x4949;
  if (!littleEndian && byteOrder !== 0x4d4d) return 1;
  if (view.getUint16(tiffStart + 2, littleEndian) !== 0x002a) return 1;

  const ifdOffset = view.getUint32(tiffStart + 4, littleEndian);
  if (ifdOffset < 8 || ifdOffset > tiffLen - 2) return 1;

  const ifdPos = tiffStart + ifdOffset;
  const declaredEntries = view.getUint16(ifdPos, littleEndian);
  const entriesStart = ifdPos + 2;
  const maxFitEntries = Math.floor((segmentEnd - entriesStart) / 12);
  const entryCount = Math.min(declaredEntries, maxFitEntries);

  for (let i = 0; i < entryCount; i += 1) {
    const entryPos = entriesStart + i * 12;
    const tag = view.getUint16(entryPos, littleEndian);
    if (tag !== 0x0112) continue;

    const fieldType = view.getUint16(entryPos + 2, littleEndian);
    const count = view.getUint32(entryPos + 4, littleEndian);
    if (fieldType !== 3 || count !== 1) return 1;

    const orientation = view.getUint16(entryPos + 8, littleEndian);
    return orientation >= 1 && orientation <= 8 ? orientation : 1;
  }

  return 1;
}

function skipJpegFillBytes(view: DataView, start: number, len: number): number {
  let offset = start;
  while (offset < len && view.getUint8(offset) === 0xff) {
    offset += 1;
  }
  return offset;
}

function readNextJpegSegment(
  view: DataView,
  offset: number,
  len: number
): { marker: number; segmentStart: number; segmentEnd: number; stop: boolean } {
  if (view.getUint8(offset) !== 0xff) {
    return { marker: 0, segmentStart: offset, segmentEnd: offset, stop: true };
  }
  const markerPos = skipJpegFillBytes(view, offset, len);
  if (markerPos >= len) {
    return { marker: 0, segmentStart: markerPos, segmentEnd: markerPos, stop: true };
  }
  const marker = view.getUint8(markerPos);
  const afterMarker = markerPos + 1;
  if (marker === 0xda || marker === 0xd9) {
    return { marker, segmentStart: afterMarker, segmentEnd: afterMarker, stop: true };
  }
  if (isStandaloneJpegMarker(marker)) {
    return { marker, segmentStart: afterMarker, segmentEnd: afterMarker, stop: false };
  }
  if (afterMarker + 2 > len) {
    return { marker, segmentStart: afterMarker, segmentEnd: afterMarker, stop: true };
  }
  const segLen = view.getUint16(afterMarker, false);
  if (segLen < 2 || segLen > len - afterMarker) {
    return { marker, segmentStart: afterMarker, segmentEnd: afterMarker, stop: true };
  }
  return {
    marker,
    segmentStart: afterMarker + 2,
    segmentEnd: afterMarker + segLen,
    stop: false,
  };
}

/**
 * Parses JPEG APP1 EXIF IFD0 tag `0x0112` (Orientation) from raw bytes.
 * Returns an integer in `1..8`, defaulting safely to `1` on non-JPEG, missing, or malformed input.
 */
export function readJpegExifOrientation(bytes: Uint8Array): number {
  const len = bytes.byteLength;
  if (len < 4) return 1;

  const view = new DataView(bytes.buffer, bytes.byteOffset, len);
  if (view.getUint16(0, false) !== 0xffd8) return 1;

  let offset = 2;
  for (let segments = 0; offset + 1 < len && segments < MAX_JPEG_SEGMENTS; segments += 1) {
    const seg = readNextJpegSegment(view, offset, len);
    if (seg.stop) return 1;
    if (seg.marker === 0xe1 && hasExifSignature(view, seg.segmentStart, seg.segmentEnd)) {
      return parseTiffExifOrientation(view, seg.segmentStart + 6, seg.segmentEnd);
    }
    offset = seg.segmentEnd;
  }

  return 1;
}

function probePngDimensions(view: DataView, len: number): ProbedImageDimensions | null {
  if (
    len < 24 ||
    view.getUint32(0, false) !== 0x89504e47 ||
    view.getUint32(4, false) !== 0x0d0a1a0a ||
    view.getUint32(12, false) !== 0x49484452
  ) {
    return null;
  }
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  return width > 0 && height > 0 ? { width, height } : null;
}

function hasGifMagicBytes(view: DataView, len: number): boolean {
  if (len < 6 || view.getUint32(0, false) !== 0x47494638) {
    return false;
  }
  const ver = view.getUint16(4, false);
  return ver === 0x3761 || ver === 0x3961;
}

function probeGifDimensions(view: DataView, len: number): ProbedImageDimensions | null {
  if (len < 10 || !hasGifMagicBytes(view, len)) {
    return null;
  }
  const width = view.getUint16(6, true);
  const height = view.getUint16(8, true);
  return width > 0 && height > 0 ? { width, height } : null;
}

function probeBmpDimensions(view: DataView, len: number): ProbedImageDimensions | null {
  if (len < 22 || view.getUint16(0, false) !== 0x424d) return null;
  const dibSize = view.getUint32(14, true);
  if (dibSize === 12) {
    const width = view.getUint16(18, true);
    const height = view.getUint16(20, true);
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (dibSize >= 40 && len >= 26) {
    const width = view.getInt32(18, true);
    const height = Math.abs(view.getInt32(22, true));
    return width > 0 && height > 0 ? { width, height } : null;
  }
  return null;
}

function makePositiveDimensions(width: number, height: number): ProbedImageDimensions | null {
  return width > 0 && height > 0 ? { width, height } : null;
}

function probeWebpVp8x(view: DataView, len: number): ProbedImageDimensions | null {
  if (len < 30) return null;
  const width = 1 + (view.getUint8(24) | (view.getUint8(25) << 8) | (view.getUint8(26) << 16));
  const height = 1 + (view.getUint8(27) | (view.getUint8(28) << 8) | (view.getUint8(29) << 16));
  return makePositiveDimensions(width, height);
}

function probeWebpVp8(view: DataView, len: number): ProbedImageDimensions | null {
  if (
    len < 30 ||
    view.getUint8(23) !== 0x9d ||
    view.getUint8(24) !== 0x01 ||
    view.getUint8(25) !== 0x2a
  ) {
    return null;
  }
  return makePositiveDimensions(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff);
}

function probeWebpVp8l(view: DataView, len: number): ProbedImageDimensions | null {
  if (len < 25 || view.getUint8(20) !== 0x2f) return null;
  const bits = view.getUint32(21, true);
  return makePositiveDimensions((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
}

function probeWebpDimensions(view: DataView, len: number): ProbedImageDimensions | null {
  if (
    len < 25 ||
    view.getUint32(0, false) !== 0x52494646 ||
    view.getUint32(8, false) !== 0x57454250
  ) {
    return null;
  }
  const chunk = view.getUint32(12, false);
  if (chunk === 0x56503858) return probeWebpVp8x(view, len);
  if (chunk === 0x56503820) return probeWebpVp8(view, len);
  if (chunk === 0x5650384c) return probeWebpVp8l(view, len);
  return null;
}

function probeJpegDimensions(view: DataView, len: number): ProbedImageDimensions | null {
  if (len < 4 || view.getUint16(0, false) !== 0xffd8) return null;
  let offset = 2;
  for (let segments = 0; offset + 1 < len && segments < MAX_JPEG_SEGMENTS; segments += 1) {
    const seg = readNextJpegSegment(view, offset, len);
    if (seg.stop) return null;
    if (isJpegSofMarker(seg.marker) && seg.segmentEnd - seg.segmentStart >= 5) {
      const height = view.getUint16(seg.segmentStart + 1, false);
      const width = view.getUint16(seg.segmentStart + 3, false);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    offset = seg.segmentEnd;
  }
  return null;
}

/**
 * Probes declared raster dimensions from PNG, JPEG, GIF, WebP, or BMP headers without decoding pixels.
 */
export function probeRasterImageDimensions(bytes: Uint8Array): ProbedImageDimensions | null {
  const len = bytes.byteLength;
  if (len < 4) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, len);
  return (
    probePngDimensions(view, len) ??
    probeJpegDimensions(view, len) ??
    probeWebpDimensions(view, len) ??
    probeGifDimensions(view, len) ??
    probeBmpDimensions(view, len)
  );
}

/**
 * Performs a single leading-slice read of `file` to reject disguised SVG/XML/HTML payloads,
 * extract JPEG EXIF orientation (`1..8`), and probe raster header dimensions pre-decode.
 */
export async function inspectImageBlobHeader(file: Blob): Promise<InspectedImageHeader> {
  if (file.size === 0 || typeof file.slice !== "function") {
    return { exifOrientation: 1, probedDimensions: null, isGif: false };
  }
  const head = file.slice(0, Math.min(file.size, EXIF_HEADER_SCAN_BYTES));
  if (typeof head.arrayBuffer !== "function") {
    return { exifOrientation: 1, probedDimensions: null, isGif: false };
  }
  const buffer = await head.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  assertSafeRasterBytes(bytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    exifOrientation: readJpegExifOrientation(bytes),
    probedDimensions: probeRasterImageDimensions(bytes),
    isGif: hasGifMagicBytes(view, bytes.byteLength),
  };
}
