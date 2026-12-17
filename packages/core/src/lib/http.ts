export type QueryPrimitive = string | number | boolean;
export type QueryParamValue =
  | QueryPrimitive
  | null
  | undefined
  | ReadonlyArray<QueryPrimitive | null | undefined>;

export interface BuildQueryStringOptions {
  /** Prepend `"?"` when the resulting query string is non-empty (default: `false`). */
  leadingQuestionMark?: boolean | undefined;
  /** Skip empty or whitespace-only string values (default: `true`). */
  skipEmptyStrings?: boolean | undefined;
}

function readOwnValue(record: Record<string, unknown>, key: string): unknown {
  if (!Object.hasOwn(record, key)) return undefined;
  return Object.getOwnPropertyDescriptor(record, key)?.value;
}

function readStringField(record: Record<string, unknown>, key: string): string | null {
  const value = readOwnValue(record, key);
  if (typeof value === "string" && value.trim().length > 0) {
    return value.trim();
  }
  return null;
}

function extractArrayErrorMessage(items: unknown[]): string | null {
  if (items.length === 0) return null;
  const first = items.at(0);
  if (typeof first === "string" && first.trim().length > 0) {
    return first.trim();
  }
  if (first && typeof first === "object") {
    const obj = first as Record<string, unknown>;
    return readStringField(obj, "message") ?? readStringField(obj, "msg");
  }
  return null;
}

function extractNestedErrorField(record: Record<string, unknown>): string | null {
  const direct =
    readStringField(record, "message") ??
    readStringField(record, "error") ??
    readStringField(record, "detail") ??
    readStringField(record, "title");
  if (direct) {
    return direct;
  }

  const nestedError = readOwnValue(record, "error");
  if (nestedError && typeof nestedError === "object") {
    const msg = readStringField(nestedError as Record<string, unknown>, "message");
    if (msg) return msg;
  }

  const list = readOwnValue(record, "detail") ?? readOwnValue(record, "errors");
  return Array.isArray(list) ? extractArrayErrorMessage(list) : null;
}

/**
 * Extracts a human-readable error message from unknown thrown values or structured API payloads
 * (`Error`, strings, `{ message }`, `{ error: { message } }`, `{ detail }`, `{ errors }`).
 */
export function extractErrorMessage(
  error: unknown,
  fallback = "An unexpected error occurred."
): string {
  if (error instanceof Error) {
    const trimmed = error.message.trim();
    return trimmed.length > 0 ? trimmed : fallback;
  }

  if (typeof error === "string") {
    const trimmed = error.trim();
    return trimmed.length > 0 ? trimmed : fallback;
  }

  if (error && typeof error === "object") {
    const extracted = extractNestedErrorField(error as Record<string, unknown>);
    if (extracted) {
      return extracted;
    }
  }

  return fallback;
}

function appendQueryPrimitive(
  searchParams: URLSearchParams,
  key: string,
  value: QueryPrimitive | null | undefined,
  skipEmptyStrings: boolean
): void {
  if (value === null || value === undefined) {
    return;
  }
  if (typeof value === "number" && !Number.isFinite(value)) {
    return;
  }
  const str = String(value);
  if (skipEmptyStrings && str.trim().length === 0) {
    return;
  }
  searchParams.append(key, str);
}

/**
 * Builds a URL-encoded query string from a parameter record, skipping `null`, `undefined`,
 * non-finite numbers, and (by default) empty strings, while supporting array values cleanly.
 */
export function buildQueryString(
  params: Record<string, QueryParamValue> | null | undefined,
  options?: BuildQueryStringOptions
): string {
  if (!params) {
    return "";
  }

  const skipEmptyStrings = options?.skipEmptyStrings ?? true;
  const searchParams = new URLSearchParams();

  for (const [key, rawValue] of Object.entries(params)) {
    if (rawValue === null || rawValue === undefined) {
      continue;
    }
    if (Array.isArray(rawValue)) {
      for (const item of rawValue) {
        appendQueryPrimitive(searchParams, key, item, skipEmptyStrings);
      }
    } else {
      appendQueryPrimitive(searchParams, key, rawValue as QueryPrimitive, skipEmptyStrings);
    }
  }

  const encoded = searchParams.toString();
  if (!encoded) {
    return "";
  }
  return options?.leadingQuestionMark ? `?${encoded}` : encoded;
}

function isUnsafeFilenameCharCode(code: number): boolean {
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    code === 0x061c ||
    code === 0x200e ||
    code === 0x200f ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  );
}

function sanitizeDownloadFilename(raw: string): string | null {
  let clean = "";
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (isUnsafeFilenameCharCode(code)) {
      continue;
    }
    clean += raw.charAt(i);
  }

  // Strip directory path segments to prevent path traversal from untrusted headers.
  const segments = clean.split(/[/\\]/);
  const basename = (segments.at(-1) ?? "").trim();
  if (!basename || basename === "." || basename === "..") {
    return null;
  }
  return basename;
}

function decodeRfc5987Value(raw: string): string | null {
  const firstQuote = raw.indexOf("'");
  const secondQuote = firstQuote === -1 ? -1 : raw.indexOf("'", firstQuote + 1);
  const encodedPart = secondQuote !== -1 ? raw.slice(secondQuote + 1) : raw;
  try {
    return decodeURIComponent(encodedPart.trim());
  } catch {
    return encodedPart.trim();
  }
}

/**
 * Parses an HTTP `Content-Disposition` header (`filename*=` RFC 5987 prioritized over `filename=`)
 * and returns a traversal-safe basename or `fallback` (`null` by default).
 */
export function parseContentDispositionFilename(
  header: string | null | undefined,
  fallback?: string
): string | null {
  const defaultValue = fallback ?? null;
  if (typeof header !== "string" || header.trim().length === 0) {
    return defaultValue;
  }

  // Priority 1: RFC 5987 extended parameter filename*=UTF-8''...
  const extMatch = /(?:^|[;\s])filename\*\s*=\s*(?:"([^"]+)"|([^;\r\n]+))/i.exec(header);
  const extRaw = extMatch?.[1] ?? extMatch?.[2];
  if (extRaw) {
    const decoded = decodeRfc5987Value(extRaw);
    if (decoded) {
      const safe = sanitizeDownloadFilename(decoded);
      if (safe) return safe;
    }
  }

  // Priority 2: Standard quoted filename="..."
  const quotedMatch = /(?:^|[;\s])filename\s*=\s*"((?:[^"\\]|\\.)*)"/i.exec(header);
  if (quotedMatch?.[1]) {
    const unescaped = quotedMatch[1].replace(/\\(["\\])/g, "$1");
    const safe = sanitizeDownloadFilename(unescaped);
    if (safe) return safe;
  }

  // Priority 3: Standard unquoted filename=token
  const tokenMatch = /(?:^|[;\s])filename\s*=\s*([^;\r\n"]+)/i.exec(header);
  if (tokenMatch?.[1]) {
    const safe = sanitizeDownloadFilename(tokenMatch[1]);
    if (safe) return safe;
  }

  return defaultValue;
}
