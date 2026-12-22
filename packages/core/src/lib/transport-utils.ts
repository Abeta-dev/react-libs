/**
 * @file transport-utils.ts — Internal shared security, abort/timeout composition, and
 * secret-redaction helpers for `dual-transport-client.ts` and `slot-uploader.ts`.
 *
 * Pure RSC/Node/Browser-safe, zero external dependencies.
 */

export const MAX_TIMEOUT_MS = 2_147_483_647;
export const FORBIDDEN_HEADER_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const SENSITIVE_QUERY_KEYS = new Set([
  "x-amz-signature",
  "x-amz-security-token",
  "x-amz-credential",
  "signature",
  "sig",
  "awsaccesskeyid",
  "token",
  "access_token",
  "auth",
  "key",
  "apikey",
  "api_key",
  "secret",
  "googleaccessid",
]);

export function containsControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

export function hasHeaderControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code === 0 || code === 10 || code === 13) {
      return true;
    }
  }
  return false;
}

function redactQueryString(query: string): string {
  const parts = query.split("&");
  let changed = false;
  const out = parts.map((part) => {
    const eq = part.indexOf("=");
    if (eq === -1) return part;
    const rawKey = part.slice(0, eq);
    if (SENSITIVE_QUERY_KEYS.has(rawKey.toLowerCase())) {
      changed = true;
      return `${rawKey}=[redacted]`;
    }
    return part;
  });
  return changed ? out.join("&") : query;
}

function redactSingleUrl(rawUrl: string): string {
  const schemeEnd = rawUrl.indexOf("://");
  if (schemeEnd === -1) return rawUrl;

  let result = rawUrl;
  const afterScheme = schemeEnd + 3;
  const authEndCandidates = [
    result.indexOf("/", afterScheme),
    result.indexOf("?", afterScheme),
    result.indexOf("#", afterScheme),
  ].filter((idx) => idx !== -1);
  const authEnd = authEndCandidates.length > 0 ? Math.min(...authEndCandidates) : result.length;
  const atIdx = result.indexOf("@", afterScheme);
  if (atIdx !== -1 && atIdx < authEnd) {
    result = `${result.slice(0, afterScheme)}[redacted]${result.slice(atIdx)}`;
  }

  const qIdx = result.indexOf("?");
  if (qIdx === -1) return result;
  const hashIdx = result.indexOf("#", qIdx + 1);
  const query = hashIdx === -1 ? result.slice(qIdx + 1) : result.slice(qIdx + 1, hashIdx);
  const tail = hashIdx === -1 ? "" : result.slice(hashIdx);
  const redactedQuery = redactQueryString(query);
  return redactedQuery === query ? result : `${result.slice(0, qIdx + 1)}${redactedQuery}${tail}`;
}

function isUrlDelimiter(code: number): boolean {
  return (
    code <= 0x20 ||
    code === 34 || // "
    code === 39 || // '
    code === 60 || // <
    code === 62 || // >
    code === 41 || // )
    code === 93 // ]
  );
}

function findNextHttpIndex(lower: string, cursor: number): number {
  const httpsIdx = lower.indexOf("https://", cursor);
  const httpIdx = lower.indexOf("http://", cursor);
  if (httpsIdx === -1) return httpIdx;
  if (httpIdx === -1) return httpsIdx;
  return Math.min(httpsIdx, httpIdx);
}

/**
 * Redacts URL authority credentials (`://user:pass@`) and sensitive presigned query parameters
 * (`X-Amz-Signature`, `X-Amz-Security-Token`, `X-Amz-Credential`, `sig`, `token`, etc.) from
 * error messages in linear O(N) time without backtracking regexes.
 */
export function redactUrlSecrets(message: string): string {
  if (!message || (!message.includes("://") && !message.includes("="))) return message;
  const lower = message.toLowerCase();
  let out = "";
  let cursor = 0;

  while (cursor < message.length) {
    const start = findNextHttpIndex(lower, cursor);
    if (start === -1) {
      out += message.slice(cursor);
      break;
    }
    out += message.slice(cursor, start);
    let end = start;
    while (end < message.length && !isUrlDelimiter(message.charCodeAt(end))) {
      end += 1;
    }
    out += redactSingleUrl(message.slice(start, end));
    cursor = end;
  }
  return out;
}

export function isAbortLikeError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  return (err as { name?: unknown }).name === "AbortError";
}

export function createAbortError(): Error {
  const err = new Error("The operation was aborted.");
  err.name = "AbortError";
  return err;
}

export interface ComposedAbort {
  readonly signal: AbortSignal | undefined;
  readonly timeoutMs: number | undefined;
  readonly didTimeout: () => boolean;
  readonly cleanup: () => void;
}

/**
 * Composes an optional external `AbortSignal` with an optional 32-bit-clamped timeout (`<= 2_147_483_647` ms),
 * preventing timer/listener leaks and eliminating external-abort vs timeout races.
 */
export function composeAbortSignal(
  external: AbortSignal | undefined,
  timeoutMs: number | undefined,
  timeoutLabel = "Request"
): ComposedAbort {
  const validTimeout =
    typeof timeoutMs === "number" && Number.isFinite(timeoutMs) && timeoutMs > 0
      ? Math.min(MAX_TIMEOUT_MS, Math.ceil(timeoutMs))
      : 0;
  if (validTimeout === 0) {
    return { signal: external, timeoutMs: undefined, didTimeout: () => false, cleanup: () => {} };
  }

  const controller = new AbortController();
  let timedOut = false;
  if (external?.aborted) {
    controller.abort(external.reason ?? createAbortError());
    return {
      signal: controller.signal,
      timeoutMs: validTimeout,
      didTimeout: () => false,
      cleanup: () => {},
    };
  }

  const timer = globalThis.setTimeout(() => {
    if (controller.signal.aborted) return;
    timedOut = true;
    const timeoutErr = new Error(`${timeoutLabel} timed out after ${validTimeout}ms`);
    timeoutErr.name = "TimeoutError";
    controller.abort(timeoutErr);
  }, validTimeout);

  const onExternalAbort = () => {
    globalThis.clearTimeout(timer);
    if (!controller.signal.aborted) {
      controller.abort(external?.reason ?? createAbortError());
    }
  };
  external?.addEventListener("abort", onExternalAbort, { once: true });

  return {
    signal: controller.signal,
    timeoutMs: validTimeout,
    didTimeout: () => timedOut,
    cleanup: () => {
      globalThis.clearTimeout(timer);
      external?.removeEventListener("abort", onExternalAbort);
    },
  };
}
