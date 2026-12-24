const TRACE_VERSION_V00 = "00";
const HEX_32_RE = /^[0-9a-f]{32}$/;
const HEX_16_RE = /^[0-9a-f]{16}$/;
const HEX_2_RE = /^[0-9a-f]{2}$/;
const ALL_ZERO_TRACE_ID = "00000000000000000000000000000000";
const ALL_ZERO_PARENT_ID = "0000000000000000";
const MAX_REQUEST_ID_LENGTH = 128;

function isSafeRequestIdChar(code: number): boolean {
  // Printable non-whitespace US-ASCII token chars: A-Z, a-z, 0-9, ., _, :, /, +, -
  return (
    (code >= 48 && code <= 57) || // 0-9
    (code >= 65 && code <= 90) || // A-Z
    (code >= 97 && code <= 122) || // a-z
    code === 43 || // +
    code === 45 || // -
    code === 46 || // .
    code === 47 || // /
    code === 58 || // :
    code === 95 // _
  );
}

function sanitizeRequestId(value: string): string {
  let out = "";
  for (let i = 0; i < value.length && out.length < MAX_REQUEST_ID_LENGTH; i += 1) {
    const code = value.charCodeAt(i);
    if (isSafeRequestIdChar(code)) {
      out += value.charAt(i);
    }
  }
  return out;
}

export interface ParsedTraceparent {
  version: string;
  traceId: string;
  parentId: string;
  traceFlags: string;
  sampled: boolean;
}

export interface CreateTraceparentOptions {
  sampled?: boolean | undefined;
  traceId?: string | undefined;
  parentId?: string | undefined;
}

export interface ObservabilityHeadersOptions {
  traceparent?: string | undefined;
  sampled?: boolean | undefined;
  requestId?: string | undefined;
}

let fallbackCounter = 1;

function fillFallbackBytes(bytes: Uint8Array): void {
  fallbackCounter = (fallbackCounter + 1) >>> 0;
  let state = (Date.now() ^ (fallbackCounter * 0x9e3779b1)) >>> 0;
  for (let i = 0; i < bytes.length; i += 1) {
    state = (Math.imul(state ^ (state >>> 16), 0x85ebca6b) + 0x7f4a7c15 + i) >>> 0;
    bytes.set([state & 0xff], i);
  }
}

function generateNonZeroHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.getRandomValues === "function"
  ) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    fillFallbackBytes(bytes);
  }

  let hasNonZero = false;
  for (const byte of bytes) {
    if (byte !== 0) {
      hasNonZero = true;
      break;
    }
  }
  if (!hasNonZero && byteLength > 0) {
    bytes.set([1], byteLength - 1);
  }

  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function validateTraceId(traceId: string): string {
  if (!HEX_32_RE.test(traceId) || traceId === ALL_ZERO_TRACE_ID) {
    throw new TypeError(
      "Invalid W3C traceId: expected 32 lowercase hex characters and not all zeros."
    );
  }
  return traceId;
}

function validateParentId(parentId: string): string {
  if (!HEX_16_RE.test(parentId) || parentId === ALL_ZERO_PARENT_ID) {
    throw new TypeError(
      "Invalid W3C parentId: expected 16 lowercase hex characters and not all zeros."
    );
  }
  return parentId;
}

export function createTraceparent(options?: CreateTraceparentOptions): string {
  const traceId =
    options?.traceId !== undefined
      ? validateTraceId(options.traceId)
      : generateNonZeroHex(16);
  const parentId =
    options?.parentId !== undefined
      ? validateParentId(options.parentId)
      : generateNonZeroHex(8);
  const flags = options?.sampled === false ? "00" : "01";
  return `${TRACE_VERSION_V00}-${traceId}-${parentId}-${flags}`;
}

export function parseTraceparent(header: string | null | undefined): ParsedTraceparent | null {
  if (typeof header !== "string") return null;
  const trimmed = header.trim();
  if (!trimmed) return null;

  const parts = trimmed.split("-");
  if (parts.length < 4) return null;

  const version = parts.at(0) ?? "";
  const traceId = parts.at(1) ?? "";
  const parentId = parts.at(2) ?? "";
  const traceFlags = parts.at(3) ?? "";

  if (!HEX_2_RE.test(version) || version === "ff") return null;
  if (version === TRACE_VERSION_V00 && parts.length !== 4) return null;
  if (version !== TRACE_VERSION_V00 && parts.slice(4).some((seg) => seg.length === 0)) {
    return null;
  }
  if (!HEX_32_RE.test(traceId) || traceId === ALL_ZERO_TRACE_ID) return null;
  if (!HEX_16_RE.test(parentId) || parentId === ALL_ZERO_PARENT_ID) return null;
  if (!HEX_2_RE.test(traceFlags)) return null;

  const sampled = (Number.parseInt(traceFlags, 16) & 0x01) === 1;
  return {
    version,
    traceId,
    parentId,
    traceFlags,
    sampled,
  };
}

export function createObservabilityHeaders(
  options?: ObservabilityHeadersOptions
): Record<string, string> {
  const parsed = parseTraceparent(options?.traceparent);
  const traceparent = parsed
    ? `${parsed.version}-${parsed.traceId}-${parsed.parentId}-${parsed.traceFlags}`
    : createTraceparent({ sampled: options?.sampled });

  const cleanRequestId =
    typeof options?.requestId === "string"
      ? sanitizeRequestId(options.requestId)
      : "";
  const requestId = cleanRequestId || generateNonZeroHex(16);

  return {
    traceparent,
    "x-request-id": requestId,
  };
}
