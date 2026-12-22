import { computeCrc32 } from "../lib/crc32";

export const MIN_THUMBHASH_BYTES = 5;
export const MAX_THUMBHASH_BYTES = 64;
export const MAX_THUMBHASH_DIMENSION = 100;

const BASE64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_TYPE_IHDR = 0x49484452;
const PNG_TYPE_IDAT = 0x49444154;
const PNG_TYPE_IEND = 0x49454e44;
const ADLER32_MOD = 65521;

export interface ThumbHashRgbaImage {
  readonly w: number;
  readonly h: number;
  readonly rgba: Uint8Array;
}

export interface ThumbHashAverageRgba {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

interface EncodedDctChannel {
  readonly dc: number;
  readonly ac: readonly number[];
  readonly scale: number;
}

interface DecodedThumbHashHeader {
  readonly lDc: number;
  readonly pDc: number;
  readonly qDc: number;
  readonly lScale: number;
  readonly pScale: number;
  readonly qScale: number;
  readonly aDc: number;
  readonly aScale: number;
  readonly hasAlpha: boolean;
  readonly lx: number;
  readonly ly: number;
  readonly lxRaw: number;
  readonly lyRaw: number;
  readonly acStart: number;
  readonly expectedBytes: number;
}

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function clampInt(value: number, min: number, max: number): number {
  const rounded = Math.round(value);
  if (rounded < min) return min;
  if (rounded > max) return max;
  return rounded;
}

function countAcCoefficients(nx: number, ny: number): number {
  let count = 0;
  for (let cy = 0; cy < ny; cy += 1) {
    const startX = cy > 0 ? 0 : 1;
    for (let cx = startX; cx * ny < nx * (ny - cy); cx += 1) {
      count += 1;
    }
  }
  return count;
}

function computeAverageRgba(
  w: number,
  h: number,
  rgbaView: DataView
): { avgR: number; avgG: number; avgB: number; hasAlpha: boolean } {
  const pixelCount = w * h;
  let avgR = 0;
  let avgG = 0;
  let avgB = 0;
  let avgA = 0;

  for (let i = 0; i < pixelCount; i += 1) {
    const off = i * 4;
    const alpha = rgbaView.getUint8(off + 3) / 255;
    avgR += (alpha / 255) * rgbaView.getUint8(off);
    avgG += (alpha / 255) * rgbaView.getUint8(off + 1);
    avgB += (alpha / 255) * rgbaView.getUint8(off + 2);
    avgA += alpha;
  }

  if (avgA > 0) {
    avgR /= avgA;
    avgG /= avgA;
    avgB /= avgA;
  }

  return { avgR, avgG, avgB, hasAlpha: avgA < pixelCount };
}

function buildLpqaChannels(
  w: number,
  h: number,
  rgbaView: DataView,
  avg: { avgR: number; avgG: number; avgB: number }
): { l: DataView; p: DataView; q: DataView; a: DataView } {
  const count = w * h;
  const l = new DataView(new Float64Array(count).buffer);
  const p = new DataView(new Float64Array(count).buffer);
  const q = new DataView(new Float64Array(count).buffer);
  const a = new DataView(new Float64Array(count).buffer);

  for (let i = 0; i < count; i += 1) {
    const off = i * 4;
    const alpha = rgbaView.getUint8(off + 3) / 255;
    const r = avg.avgR * (1 - alpha) + (alpha / 255) * rgbaView.getUint8(off);
    const g = avg.avgG * (1 - alpha) + (alpha / 255) * rgbaView.getUint8(off + 1);
    const b = avg.avgB * (1 - alpha) + (alpha / 255) * rgbaView.getUint8(off + 2);
    const slot = i * 8;
    l.setFloat64(slot, (r + g + b) / 3, true);
    p.setFloat64(slot, (r + g) / 2 - b, true);
    q.setFloat64(slot, r - g, true);
    a.setFloat64(slot, alpha, true);
  }

  return { l, p, q, a };
}

function computeDctTerm(
  channel: DataView,
  w: number,
  h: number,
  cx: number,
  cy: number,
  fx: DataView
): number {
  const piOverW = Math.PI / w;
  const piOverH = Math.PI / h;
  for (let x = 0; x < w; x += 1) {
    fx.setFloat64(x * 8, Math.cos(piOverW * cx * (x + 0.5)), true);
  }
  let sum = 0;
  for (let y = 0; y < h; y += 1) {
    const fy = Math.cos(piOverH * cy * (y + 0.5));
    const rowBase = y * w;
    for (let x = 0; x < w; x += 1) {
      sum += channel.getFloat64((rowBase + x) * 8, true) * fx.getFloat64(x * 8, true) * fy;
    }
  }
  return sum / (w * h);
}

function encodeDctChannel(
  channel: DataView,
  w: number,
  h: number,
  nx: number,
  ny: number
): EncodedDctChannel {
  let dc = 0;
  const rawAc: number[] = [];
  let scale = 0;
  const fx = new DataView(new Float64Array(w).buffer);

  for (let cy = 0; cy < ny; cy += 1) {
    for (let cx = 0; cx * ny < nx * (ny - cy); cx += 1) {
      const term = computeDctTerm(channel, w, h, cx, cy, fx);
      if (cx > 0 || cy > 0) {
        rawAc.push(term);
        scale = Math.max(scale, Math.abs(term));
      } else {
        dc = term;
      }
    }
  }

  const ac = scale > 0 ? rawAc.map((val) => 0.5 + (0.5 / scale) * val) : rawAc;
  return { dc, ac, scale };
}

function packThumbHashBytes(params: {
  l: EncodedDctChannel;
  p: EncodedDctChannel;
  q: EncodedDctChannel;
  a: EncodedDctChannel;
  hasAlpha: boolean;
  isLandscape: boolean;
  lx: number;
  ly: number;
}): Uint8Array {
  const { l, p, q, a, hasAlpha, isLandscape, lx, ly } = params;
  const header24 =
    clampInt(63 * l.dc, 0, 63) |
    (clampInt(31.5 + 31.5 * p.dc, 0, 63) << 6) |
    (clampInt(31.5 + 31.5 * q.dc, 0, 63) << 12) |
    (clampInt(31 * l.scale, 0, 31) << 18) |
    ((hasAlpha ? 1 : 0) << 23);

  const header16 =
    clampInt(isLandscape ? ly : lx, 1, 7) |
    (clampInt(63 * p.scale, 0, 63) << 3) |
    (clampInt(63 * q.scale, 0, 63) << 9) |
    ((isLandscape ? 1 : 0) << 15);

  const acGroups = hasAlpha ? [l.ac, p.ac, q.ac, a.ac] : [l.ac, p.ac, q.ac];
  let totalNibbles = 0;
  for (const group of acGroups) {
    totalNibbles += group.length;
  }

  const acStart = hasAlpha ? 6 : 5;
  const hash = new Uint8Array(acStart + Math.ceil(totalNibbles / 2));
  const view = new DataView(hash.buffer);
  view.setUint8(0, header24 & 0xff);
  view.setUint8(1, (header24 >> 8) & 0xff);
  view.setUint8(2, (header24 >> 16) & 0xff);
  view.setUint8(3, header16 & 0xff);
  view.setUint8(4, (header16 >> 8) & 0xff);

  if (hasAlpha) {
    const alphaByte = clampInt(15 * a.dc, 0, 15) | (clampInt(15 * a.scale, 0, 15) << 4);
    view.setUint8(5, alphaByte);
  }

  let nibbleIndex = 0;
  for (const group of acGroups) {
    for (const val of group) {
      const bytePos = acStart + (nibbleIndex >> 1);
      const nibble = clampInt(15 * val, 0, 15);
      const prev = view.getUint8(bytePos);
      view.setUint8(bytePos, prev | (nibble << ((nibbleIndex & 1) << 2)));
      nibbleIndex += 1;
    }
  }

  return hash;
}

/**
 * Encodes an RGBA image (`w <= 100`, `h <= 100`) into a compact binary ThumbHash (~21–28 bytes).
 */
export function rgbaToThumbHash(
  w: number,
  h: number,
  rgba: Uint8Array | Uint8ClampedArray
): Uint8Array {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1) {
    throw new RangeError("ThumbHash dimensions must be positive integers");
  }
  if (w > MAX_THUMBHASH_DIMENSION || h > MAX_THUMBHASH_DIMENSION) {
    throw new RangeError(
      `ThumbHash does not support images larger than ${MAX_THUMBHASH_DIMENSION}x${MAX_THUMBHASH_DIMENSION}`
    );
  }
  const requiredBytes = w * h * 4;
  if (rgba.byteLength < requiredBytes) {
    throw new RangeError(`RGBA buffer too small: expected at least ${requiredBytes} bytes`);
  }

  const rgbaView = new DataView(rgba.buffer, rgba.byteOffset, rgba.byteLength);
  const avg = computeAverageRgba(w, h, rgbaView);
  const channels = buildLpqaChannels(w, h, rgbaView, avg);
  const lLimit = avg.hasAlpha ? 5 : 7;
  const maxDim = Math.max(w, h);
  const lx = Math.max(1, Math.round((lLimit * w) / maxDim));
  const ly = Math.max(1, Math.round((lLimit * h) / maxDim));

  const l = encodeDctChannel(channels.l, w, h, Math.max(3, lx), Math.max(3, ly));
  const p = encodeDctChannel(channels.p, w, h, 3, 3);
  const q = encodeDctChannel(channels.q, w, h, 3, 3);
  const a = avg.hasAlpha
    ? encodeDctChannel(channels.a, w, h, 5, 5)
    : { dc: 1, ac: [], scale: 0 };

  return packThumbHashBytes({
    l,
    p,
    q,
    a,
    hasAlpha: avg.hasAlpha,
    isLandscape: w > h,
    lx,
    ly,
  });
}

function assertThumbHashByteBounds(hash: Uint8Array): DataView {
  if (hash.byteLength < MIN_THUMBHASH_BYTES || hash.byteLength > MAX_THUMBHASH_BYTES) {
    throw new RangeError(
      `ThumbHash byte length must be between ${MIN_THUMBHASH_BYTES} and ${MAX_THUMBHASH_BYTES}`
    );
  }
  return new DataView(hash.buffer, hash.byteOffset, hash.byteLength);
}

function decodeThumbHashHeader(hash: Uint8Array, requireFullPayload: boolean): DecodedThumbHashHeader {
  const view = assertThumbHashByteBounds(hash);
  const header24 = view.getUint8(0) | (view.getUint8(1) << 8) | (view.getUint8(2) << 16);
  const header16 = view.getUint8(3) | (view.getUint8(4) << 8);
  const hasAlpha = (header24 >> 23) !== 0;

  if (hasAlpha && hash.byteLength < 6) {
    throw new RangeError("Alpha ThumbHash requires at least 6 bytes");
  }

  const shortSide = header16 & 7;
  if (shortSide < 1) {
    throw new RangeError("Invalid ThumbHash header: zero aspect dimension");
  }

  const isLandscape = (header16 >> 15) !== 0;
  const longSide = hasAlpha ? 5 : 7;
  const lxRaw = isLandscape ? longSide : shortSide;
  const lyRaw = isLandscape ? shortSide : longSide;
  const lx = Math.max(3, lxRaw);
  const ly = Math.max(3, lyRaw);
  const acStart = hasAlpha ? 6 : 5;
  const totalNibbles =
    countAcCoefficients(lx, ly) +
    countAcCoefficients(3, 3) * 2 +
    (hasAlpha ? countAcCoefficients(5, 5) : 0);
  const expectedBytes = acStart + Math.ceil(totalNibbles / 2);

  if (requireFullPayload && hash.byteLength < expectedBytes) {
    throw new RangeError(
      `Truncated ThumbHash: expected at least ${expectedBytes} bytes, received ${hash.byteLength}`
    );
  }

  const alphaByte = hasAlpha ? view.getUint8(5) : 0;
  return {
    lDc: (header24 & 63) / 63,
    pDc: ((header24 >> 6) & 63) / 31.5 - 1,
    qDc: ((header24 >> 12) & 63) / 31.5 - 1,
    lScale: ((header24 >> 18) & 31) / 31,
    pScale: ((header16 >> 3) & 63) / 63,
    qScale: ((header16 >> 9) & 63) / 63,
    aDc: hasAlpha ? (alphaByte & 15) / 15 : 1,
    aScale: hasAlpha ? (alphaByte >> 4) / 15 : 0,
    hasAlpha,
    lx,
    ly,
    lxRaw,
    lyRaw,
    acStart,
    expectedBytes,
  };
}

function decodeAcChannel(
  view: DataView,
  acStart: number,
  nx: number,
  ny: number,
  scale: number,
  cursor: { index: number }
): number[] {
  const ac: number[] = [];
  for (let cy = 0; cy < ny; cy += 1) {
    const startX = cy > 0 ? 0 : 1;
    for (let cx = startX; cx * ny < nx * (ny - cy); cx += 1) {
      const byteVal = view.getUint8(acStart + (cursor.index >> 1));
      const nibble = (byteVal >> ((cursor.index & 1) << 2)) & 15;
      ac.push((nibble / 7.5 - 1) * scale);
      cursor.index += 1;
    }
  }
  return ac;
}

function lpqaToRgb(l: number, p: number, q: number): { r: number; g: number; b: number } {
  const b = l - (2 / 3) * p;
  const r = (3 * l - b + q) / 2;
  const g = r - q;
  return { r: clamp01(r), g: clamp01(g), b: clamp01(b) };
}

function evaluateAcChannel(
  ac: readonly number[],
  nx: number,
  ny: number,
  fxTable: DataView,
  fxRowOffset: number,
  fy: DataView
): number {
  let sum = 0;
  let j = 0;
  for (let cy = 0; cy < ny; cy += 1) {
    const fy2 = fy.getFloat64(cy * 8, true) * 2;
    const startX = cy > 0 ? 0 : 1;
    for (let cx = startX; cx * ny < nx * (ny - cy); cx += 1) {
      sum += (ac.at(j) ?? 0) * fxTable.getFloat64((fxRowOffset + cx) * 8, true) * fy2;
      j += 1;
    }
  }
  return sum;
}

function fillCosineBasis(
  out: DataView,
  baseIndex: number,
  count: number,
  coord: number,
  size: number
): void {
  const step = (Math.PI / size) * (coord + 0.5);
  for (let i = 0; i < count; i += 1) {
    out.setFloat64((baseIndex + i) * 8, Math.cos(step * i), true);
  }
}

/**
 * Decodes a binary ThumbHash into an RGBA placeholder image (`w <= 32`, `h <= 32`).
 */
export function thumbHashToRgba(hash: Uint8Array): ThumbHashRgbaImage {
  const hdr = decodeThumbHashHeader(hash, true);
  const view = new DataView(hash.buffer, hash.byteOffset, hash.byteLength);
  const cursor = { index: 0 };
  const lAc = decodeAcChannel(view, hdr.acStart, hdr.lx, hdr.ly, hdr.lScale, cursor);
  const pAc = decodeAcChannel(view, hdr.acStart, 3, 3, hdr.pScale * 1.25, cursor);
  const qAc = decodeAcChannel(view, hdr.acStart, 3, 3, hdr.qScale * 1.25, cursor);
  const aAc = hdr.hasAlpha ? decodeAcChannel(view, hdr.acStart, 5, 5, hdr.aScale, cursor) : [];

  const ratio = hdr.lxRaw / hdr.lyRaw;
  const w = Math.max(1, Math.round(ratio > 1 ? 32 : 32 * ratio));
  const h = Math.max(1, Math.round(ratio > 1 ? 32 / ratio : 32));
  const rgba = new Uint8Array(w * h * 4);
  const outView = new DataView(rgba.buffer);

  const fxLen = Math.max(hdr.lx, hdr.hasAlpha ? 5 : 3);
  const fyLen = Math.max(hdr.ly, hdr.hasAlpha ? 5 : 3);
  const fxTable = new DataView(new Float64Array(w * fxLen).buffer);
  const fy = new DataView(new Float64Array(fyLen).buffer);
  for (let x = 0; x < w; x += 1) {
    fillCosineBasis(fxTable, x * fxLen, fxLen, x, w);
  }

  for (let y = 0; y < h; y += 1) {
    fillCosineBasis(fy, 0, fyLen, y, h);
    for (let x = 0; x < w; x += 1) {
      const fxRowOffset = x * fxLen;
      const l = hdr.lDc + evaluateAcChannel(lAc, hdr.lx, hdr.ly, fxTable, fxRowOffset, fy);
      const p = hdr.pDc + evaluateAcChannel(pAc, 3, 3, fxTable, fxRowOffset, fy);
      const q = hdr.qDc + evaluateAcChannel(qAc, 3, 3, fxTable, fxRowOffset, fy);
      const a = hdr.hasAlpha ? clamp01(hdr.aDc + evaluateAcChannel(aAc, 5, 5, fxTable, fxRowOffset, fy)) : 1;
      const rgb = lpqaToRgb(l, p, q);
      const offset = (y * w + x) * 4;
      outView.setUint8(offset, clampInt(rgb.r * 255, 0, 255));
      outView.setUint8(offset + 1, clampInt(rgb.g * 255, 0, 255));
      outView.setUint8(offset + 2, clampInt(rgb.b * 255, 0, 255));
      outView.setUint8(offset + 3, clampInt(a * 255, 0, 255));
    }
  }

  return { w, h, rgba };
}

/**
 * Extracts the normalized (`0..1`) average RGBA color directly from a ThumbHash header.
 */
export function thumbHashToAverageRgba(hash: Uint8Array): ThumbHashAverageRgba {
  const hdr = decodeThumbHashHeader(hash, false);
  const rgb = lpqaToRgb(hdr.lDc, hdr.pDc, hdr.qDc);
  return { r: rgb.r, g: rgb.g, b: rgb.b, a: clamp01(hdr.aDc) };
}

/**
 * Extracts the approximate width-to-height aspect ratio encoded in a ThumbHash header.
 */
export function thumbHashToApproximateAspectRatio(hash: Uint8Array): number {
  const hdr = decodeThumbHashHeader(hash, false);
  return hdr.lxRaw / hdr.lyRaw;
}

function computeAdler32(bytes: Uint8Array): number {
  let s1 = 1;
  let s2 = 0;
  for (const byte of bytes) {
    s1 = (s1 + byte) % ADLER32_MOD;
    s2 = (s2 + s1) % ADLER32_MOD;
  }
  return (((s2 << 16) | s1) >>> 0);
}

function writePngChunk(
  out: Uint8Array,
  view: DataView,
  offset: number,
  typeCode: number,
  data: Uint8Array
): number {
  view.setUint32(offset, data.byteLength, false);
  view.setUint32(offset + 4, typeCode, false);
  out.set(data, offset + 8);
  const crcInput = out.subarray(offset + 4, offset + 8 + data.byteLength);
  view.setUint32(offset + 8 + data.byteLength, computeCrc32(crcInput), false);
  return offset + 12 + data.byteLength;
}

function encodeRgbaToPngBytes(w: number, h: number, rgba: Uint8Array): Uint8Array {
  const rowBytes = w * 4;
  const rawScanlines = new Uint8Array(h * (1 + rowBytes));
  for (let y = 0; y < h; y += 1) {
    const destRow = y * (1 + rowBytes);
    rawScanlines.set(rgba.subarray(y * rowBytes, (y + 1) * rowBytes), destRow + 1);
  }

  const rawLen = rawScanlines.byteLength;
  if (rawLen > 0xffff) {
    throw new RangeError(`PNG scanline buffer (${rawLen} bytes) exceeds uncompressed block limit`);
  }
  const zlibData = new Uint8Array(2 + 5 + rawLen + 4);
  const zlibView = new DataView(zlibData.buffer);
  zlibView.setUint8(0, 0x78);
  zlibView.setUint8(1, 0x01);
  zlibView.setUint8(2, 0x01);
  zlibView.setUint16(3, rawLen, true);
  zlibView.setUint16(5, (~rawLen) & 0xffff, true);
  zlibData.set(rawScanlines, 7);
  zlibView.setUint32(7 + rawLen, computeAdler32(rawScanlines), false);

  const ihdrData = new Uint8Array(13);
  const ihdrView = new DataView(ihdrData.buffer);
  ihdrView.setUint32(0, w, false);
  ihdrView.setUint32(4, h, false);
  ihdrView.setUint8(8, 8);
  ihdrView.setUint8(9, 6);

  const totalSize = PNG_SIGNATURE.byteLength + (12 + 13) + (12 + zlibData.byteLength) + 12;
  const png = new Uint8Array(totalSize);
  const pngView = new DataView(png.buffer);
  png.set(PNG_SIGNATURE, 0);

  let pos = PNG_SIGNATURE.byteLength;
  pos = writePngChunk(png, pngView, pos, PNG_TYPE_IHDR, ihdrData);
  pos = writePngChunk(png, pngView, pos, PNG_TYPE_IDAT, zlibData);
  writePngChunk(png, pngView, pos, PNG_TYPE_IEND, new Uint8Array(0));
  return png;
}

function encodeBytesToBase64(bytes: Uint8Array): string {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const len = bytes.byteLength;
  let out = "";

  for (let i = 0; i < len; i += 3) {
    const b0 = view.getUint8(i);
    const has1 = i + 1 < len;
    const has2 = i + 2 < len;
    const b1 = has1 ? view.getUint8(i + 1) : 0;
    const b2 = has2 ? view.getUint8(i + 2) : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;

    out += BASE64_ALPHABET.charAt((triple >> 18) & 63);
    out += BASE64_ALPHABET.charAt((triple >> 12) & 63);
    out += has1 ? BASE64_ALPHABET.charAt((triple >> 6) & 63) : "=";
    out += has2 ? BASE64_ALPHABET.charAt(triple & 63) : "=";
  }

  return out;
}

function decodeBase64Code(code: number): number {
  if (code >= 65 && code <= 90) return code - 65;
  if (code >= 97 && code <= 122) return code - 71;
  if (code >= 48 && code <= 57) return code + 4;
  if (code === 43) return 62;
  if (code === 47) return 63;
  return -1;
}

/**
 * Decodes a binary ThumbHash into an inline PNG `data:image/png;base64,...` URL
 * without requiring DOM Canvas APIs (works identically in SSR, Node, Edge, Workers, and browsers).
 */
export function thumbHashToDataUrl(hash: Uint8Array): string {
  const { w, h, rgba } = thumbHashToRgba(hash);
  const pngBytes = encodeRgbaToPngBytes(w, h, rgba);
  return `data:image/png;base64,${encodeBytesToBase64(pngBytes)}`;
}

/**
 * Encodes a validated binary ThumbHash (`5..64` bytes) to a standard RFC 4648 Base64 string.
 */
export function encodeThumbHashBase64(hash: Uint8Array): string {
  assertThumbHashByteBounds(hash);
  return encodeBytesToBase64(hash);
}

function parseBase64Padding(b64: string): { dataLen: number; padLen: number } {
  const len = b64.length;
  if (len === 0 || len > 100) {
    throw new RangeError("Invalid ThumbHash Base64 length");
  }
  let padLen = 0;
  if (b64.charCodeAt(len - 1) === 61) {
    padLen = len >= 2 && b64.charCodeAt(len - 2) === 61 ? 2 : 1;
    if (len % 4 !== 0) {
      throw new RangeError("Padded ThumbHash Base64 length must be a multiple of 4");
    }
  } else if (len % 4 === 1) {
    throw new RangeError("Invalid unpadded ThumbHash Base64 length");
  }
  return { dataLen: len - padLen, padLen };
}

function decodeBase64Quad(
  b64: string,
  index: number,
  dataLen: number,
  outView: DataView,
  outOffset: number
): number {
  const v0 = decodeBase64Code(b64.charCodeAt(index));
  const v1 = decodeBase64Code(b64.charCodeAt(index + 1));
  const has2 = index + 2 < dataLen;
  const has3 = index + 3 < dataLen;
  const v2 = has2 ? decodeBase64Code(b64.charCodeAt(index + 2)) : 0;
  const v3 = has3 ? decodeBase64Code(b64.charCodeAt(index + 3)) : 0;

  if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) {
    throw new RangeError("Invalid Base64 character in ThumbHash");
  }
  if ((!has2 && (v1 & 0x0f) !== 0) || (has2 && !has3 && (v2 & 0x03) !== 0)) {
    throw new RangeError("Non-canonical trailing bits in ThumbHash Base64");
  }

  let written = outOffset;
  outView.setUint8(written, (v0 << 2) | (v1 >> 4));
  written += 1;
  if (has2) {
    outView.setUint8(written, ((v1 & 0x0f) << 4) | (v2 >> 2));
    written += 1;
  }
  if (has3) {
    outView.setUint8(written, ((v2 & 0x03) << 6) | v3);
    written += 1;
  }
  return written;
}

/**
 * Strictly validates and decodes a Base64-encoded ThumbHash back into raw bytes (`5..64` bytes).
 */
export function decodeThumbHashBase64(b64: string): Uint8Array {
  if (typeof b64 !== "string") {
    throw new TypeError("ThumbHash Base64 input must be a string");
  }
  const { dataLen } = parseBase64Padding(b64);
  const fullQuads = Math.floor(dataLen / 4);
  const remainder = dataLen % 4;
  let extraBytes = 0;
  if (remainder === 2) {
    extraBytes = 1;
  } else if (remainder === 3) {
    extraBytes = 2;
  }
  const byteLen = fullQuads * 3 + extraBytes;

  if (byteLen < MIN_THUMBHASH_BYTES || byteLen > MAX_THUMBHASH_BYTES) {
    throw new RangeError(
      `Decoded ThumbHash byte length (${byteLen}) must be between ${MIN_THUMBHASH_BYTES} and ${MAX_THUMBHASH_BYTES}`
    );
  }

  const out = new Uint8Array(byteLen);
  const outView = new DataView(out.buffer);
  let outPos = 0;

  for (let i = 0; i < dataLen; i += 4) {
    outPos = decodeBase64Quad(b64, i, dataLen, outView, outPos);
  }

  return out;
}
