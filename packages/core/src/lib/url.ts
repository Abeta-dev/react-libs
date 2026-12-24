function containsControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

function hasAuthorityUserinfo(trimmedUrl: string): boolean {
  const schemeEnd = trimmedUrl.indexOf("://");
  if (schemeEnd === -1) return false;
  const afterScheme = trimmedUrl.slice(schemeEnd + 3);
  const pathStart = afterScheme.search(/[/?#\\]/);
  const authority = pathStart === -1 ? afterScheme : afterScheme.slice(0, pathStart);
  return authority.includes("@");
}

/**
 * Validates and normalizes an untrusted URL, permitting only explicit `http:` or `https:` URLs.
 *
 * Rejects `javascript:`, `data:`, `vbscript:`, `file:`, `blob:`, protocol-relative (`//`),
 * backslash-prefixed (`\\`, `/\`), extra-slash (`https:///`, `https://\`), userinfo credentials
 * (`https://user:pass@host/`), control-character-obfuscated, and relative URLs.
 *
 * @returns Canonical URL string (`parsed.href`) or `null` if invalid or unsafe.
 */
export function safeHttpUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== "string" || containsControlChar(raw)) {
    return null;
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  if (
    trimmed.startsWith("//") ||
    trimmed.startsWith("\\\\") ||
    trimmed.startsWith("/\\") ||
    trimmed.startsWith("\\/")
  ) {
    return null;
  }

  if (!/^https?:\/\/[^/\\]/i.test(trimmed) || hasAuthorityUserinfo(trimmed)) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (!parsed.hostname || parsed.username || parsed.password) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

export interface SafeAllowedHostUrlOptions {
  /** Require `https:` protocol (default: `true`). */
  httpsOnly?: boolean | undefined;
  /** Allow matching subdomains of an allowlisted host (e.g. `cdn.example.com` for `example.com`). Default: `false`. */
  allowSubdomains?: boolean | undefined;
}

function isAsciiAlphaNum(code: number): boolean {
  return (code >= 97 && code <= 122) || (code >= 48 && code <= 57);
}

function isValidDnsLabel(label: string): boolean {
  if (label.length === 0 || label.length > 63) return false;
  if (!isAsciiAlphaNum(label.charCodeAt(0)) || !isAsciiAlphaNum(label.charCodeAt(label.length - 1))) {
    return false;
  }
  for (let i = 1; i < label.length - 1; i += 1) {
    const code = label.charCodeAt(i);
    if (!isAsciiAlphaNum(code) && code !== 45) return false;
  }
  return true;
}

function normalizeAllowedHost(rawHost: string): string {
  const lower = rawHost.trim().toLowerCase();
  let start = 0;
  let end = lower.length;
  while (start < end && lower.charCodeAt(start) === 46) start += 1;
  while (end > start && lower.charCodeAt(end - 1) === 46) end -= 1;
  return lower.slice(start, end);
}

function isIpv4Octet(part: string): boolean {
  if (part.length === 0 || part.length > 3) return false;
  for (let i = 0; i < part.length; i += 1) {
    const code = part.charCodeAt(i);
    if (code < 48 || code > 57) return false;
  }
  return Number.parseInt(part, 10) <= 255;
}

function isIpv4Literal(hostname: string): boolean {
  const parts = hostname.split(".");
  return parts.length === 4 && parts.every(isIpv4Octet);
}

function isLoopbackHostname(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

function isValidAllowlistEntry(normalized: string): boolean {
  if (!normalized || normalized.length > 253) return false;
  if (normalized === "[::1]") return true;
  if (isIpv4Literal(normalized)) return true;
  const labels = normalized.split(".");
  return labels.every(isValidDnsLabel);
}

function canMatchSubdomains(normalized: string): boolean {
  // Require at least two DNS labels (e.g. `example.com`) so single-label entries like `com`
  // or `localhost` can never act as wildcards matching arbitrary domains.
  return normalized.includes(".") && !isLoopbackHostname(normalized) && !isIpv4Literal(normalized);
}

function matchesAllowedHost(
  hostname: string,
  allowedHosts: ReadonlyArray<string>,
  allowSubdomains: boolean
): boolean {
  for (const rawAllowed of allowedHosts) {
    if (typeof rawAllowed !== "string") continue;
    const normalized = normalizeAllowedHost(rawAllowed);
    if (!isValidAllowlistEntry(normalized)) continue;
    if (hostname === normalized) {
      return true;
    }
    if (allowSubdomains && canMatchSubdomains(normalized) && hostname.endsWith(`.${normalized}`)) {
      return true;
    }
  }
  return false;
}

/**
 * Validates a URL with `safeHttpUrl` and enforces an explicit hostname allowlist
 * using exact `URL.hostname` parsing (immune to substring/userinfo/single-label TLD spoofing).
 *
 * @returns Canonical `parsed.href` or `null` if invalid, wrong protocol, or host is not allowlisted.
 */
export function safeAllowedHostUrl(
  raw: string | null | undefined,
  allowedHosts: ReadonlyArray<string>,
  options?: SafeAllowedHostUrlOptions
): string | null {
  if (!Array.isArray(allowedHosts) || allowedHosts.length === 0) {
    return null;
  }
  const canonical = safeHttpUrl(raw);
  if (!canonical) {
    return null;
  }

  try {
    const parsed = new URL(canonical);
    if (parsed.username || parsed.password) {
      return null;
    }
    const httpsOnly = options?.httpsOnly ?? true;
    if (httpsOnly && parsed.protocol !== "https:") {
      return null;
    }
    const hostname = normalizeAllowedHost(parsed.hostname);
    if (!hostname) {
      return null;
    }
    return matchesAllowedHost(hostname, allowedHosts, Boolean(options?.allowSubdomains))
      ? parsed.href
      : null;
  } catch {
    return null;
  }
}

export interface SafeImageUrlOptions {
  /**
   * Current Unix timestamp in seconds used to evaluate hex expiry query parameters.
   * Defaults to `Math.floor(Date.now() / 1000)` when `checkHexExpiryParam` is specified.
   */
  nowSec?: number | undefined;
  /**
   * Optional query parameter name carrying a Unix-seconds hexadecimal expiry timestamp
   * (e.g. `"oe"` on signed CDN URLs). Matched case-insensitively; when present on the URL,
   * the URL is rejected if any value for that parameter is malformed or `< nowSec`.
   */
  checkHexExpiryParam?: string | undefined;
  /** Require `https:` protocol only (default: `false`, permitting `https:` and `http:`). */
  httpsOnly?: boolean | undefined;
  /** Optional hostname allowlist for SSRF / CDN host pinning (fails closed on empty `[]`). */
  allowedHosts?: ReadonlyArray<string> | undefined;
  /** Allow dot-delimited subdomains when `allowedHosts` is specified (default: `false`). */
  allowSubdomains?: boolean | undefined;
}

const HEX_TIMESTAMP_RE = /^[0-9a-fA-F]{1,13}$/;

function isValidUnexpiredHexParam(
  searchParams: URLSearchParams,
  paramName: string,
  nowSec: number
): boolean {
  const lowerTarget = paramName.toLowerCase();
  for (const [key, rawHex] of searchParams.entries()) {
    if (key.toLowerCase() !== lowerTarget) {
      continue;
    }
    if (!HEX_TIMESTAMP_RE.test(rawHex)) {
      return false;
    }
    const expSec = Number.parseInt(rawHex, 16);
    if (!Number.isFinite(expSec) || expSec < nowSec) {
      return false;
    }
  }
  return true;
}

function isImageHostAllowed(parsed: URL, options: SafeImageUrlOptions | undefined): boolean {
  if (options?.allowedHosts === undefined) {
    return true;
  }
  if (!Array.isArray(options.allowedHosts) || options.allowedHosts.length === 0) {
    return false;
  }
  const hostname = normalizeAllowedHost(parsed.hostname);
  return Boolean(
    hostname && matchesAllowedHost(hostname, options.allowedHosts, Boolean(options.allowSubdomains))
  );
}

function resolveImageNowSec(options: SafeImageUrlOptions | undefined): number | null {
  if (options?.nowSec === undefined) {
    return Math.floor(Date.now() / 1000);
  }
  if (typeof options.nowSec === "number" && Number.isFinite(options.nowSec) && options.nowSec >= 0) {
    return options.nowSec;
  }
  return null;
}

/**
 * Validates an untrusted image URL (`https:` or `http:`, rejecting `javascript:`, `data:`,
 * control characters, backslashes, and authority userinfo), optionally enforces a fail-closed
 * hostname allowlist, and optionally rejects expired signed-CDN URLs carrying a Unix-seconds
 * hexadecimal expiry query parameter (such as `oe=`).
 *
 * @returns Canonical URL string (`parsed.href`, preserving signed query encodings) or `null`.
 */
export function safeImageUrl(
  raw: string | null | undefined,
  options?: SafeImageUrlOptions
): string | null {
  if (typeof raw !== "string" || raw.includes("\\")) {
    return null;
  }
  const canonical = safeHttpUrl(raw);
  if (!canonical) {
    return null;
  }

  try {
    const parsed = new URL(canonical);
    if ((options?.httpsOnly && parsed.protocol !== "https:") || !isImageHostAllowed(parsed, options)) {
      return null;
    }

    const paramName =
      typeof options?.checkHexExpiryParam === "string" ? options.checkHexExpiryParam.trim() : "";
    if (paramName) {
      const nowSec = resolveImageNowSec(options);
      if (nowSec === null || !isValidUnexpiredHexParam(parsed.searchParams, paramName, nowSec)) {
        return null;
      }
    }

    return parsed.href;
  } catch {
    return null;
  }
}

export interface SafeOAuthRedirectUrlOptions {
  /**
   * Explicitly allow plain `http:` redirects to loopback hosts (`localhost`, `127.0.0.1`, `[::1]`)
   * when the loopback host is also present in `allowedHosts`. Default: `false` (strict `https:` only).
   */
  allowLocalhostHttp?: boolean | undefined;
  /**
   * Allow dot-delimited subdomains of multi-label entries in `allowedHosts`
   * (e.g. `eu.auth.provider.org` when `auth.provider.org` is allowlisted).
   * Default: `true` for backward compatibility; pass `false` for strict exact-host pinning.
   */
  allowSubdomains?: boolean | undefined;
  /**
   * Allow explicit non-default ports (e.g. `:8443` on `https:` or `:3000` on `http:`).
   * Default: `true` for backward compatibility; pass `false` to reject non-default ports
   * (default `:443` on `https:` and `:80` on `http:` are normalized away by `URL` and remain allowed).
   */
  allowNonDefaultPort?: boolean | undefined;
}

/**
 * Strictly validates an OAuth redirect URL before navigating or redirecting.
 *
 * Enforces `https:` (or `http:` exclusively for loopback hosts when `allowLocalhostHttp: true`
 * and the loopback host is allowlisted), rejects control characters, userinfo credentials,
 * and backslashes anywhere in the input, and verifies `URL.hostname` matches `allowedHosts`
 * (exact host, or dot-delimited subdomain of a valid multi-label domain unless `allowSubdomains: false`)
 * with optional default-port pinning via `allowNonDefaultPort: false`.
 *
 * @returns Canonical URL string (`parsed.href`) or `null` if invalid or not allowlisted.
 */
export function safeOAuthRedirectUrl(
  raw: string | null | undefined,
  allowedHosts: readonly string[],
  options?: SafeOAuthRedirectUrlOptions
): string | null {
  if (typeof raw !== "string" || raw.includes("\\")) {
    return null;
  }
  if (!Array.isArray(allowedHosts) || allowedHosts.length === 0) {
    return null;
  }

  const canonical = safeHttpUrl(raw);
  if (!canonical) {
    return null;
  }

  try {
    const parsed = new URL(canonical);
    if (parsed.username || parsed.password) {
      return null;
    }
    if (
      parsed.hostname.startsWith(".") ||
      parsed.hostname.endsWith(".") ||
      parsed.hostname.includes("..")
    ) {
      return null;
    }
    const hostname = normalizeAllowedHost(parsed.hostname);
    if (!hostname) {
      return null;
    }

    const isHttps = parsed.protocol === "https:";
    const isAllowedLocalhostHttp =
      Boolean(options?.allowLocalhostHttp) &&
      parsed.protocol === "http:" &&
      isLoopbackHostname(hostname);

    if (!isHttps && !isAllowedLocalhostHttp) {
      return null;
    }

    const allowNonDefaultPort = options?.allowNonDefaultPort ?? true;
    if (!allowNonDefaultPort && parsed.port !== "") {
      return null;
    }

    const allowSubdomains = options?.allowSubdomains ?? true;
    return matchesAllowedHost(hostname, allowedHosts, allowSubdomains) ? parsed.href : null;
  } catch {
    return null;
  }
}

const MAX_URL_EXTRACT_CHARS = 32_768;
const URL_BOUNDARY_PREFIX_CHARS = new Set(["(", "[", "<", '"', "'"]);
const URL_TRAILING_PUNCTUATION = new Set([".", ",", "!", "?", ";", ":", "]", "}", ">", "'", '"']);

function isWhitespaceCode(code: number): boolean {
  return code === 32 || (code >= 9 && code <= 13) || code === 0xa0;
}

function isUrlBoundaryStart(src: string, index: number): boolean {
  if (index === 0) return true;
  const prevCode = src.charCodeAt(index - 1);
  if (isWhitespaceCode(prevCode)) return true;
  return URL_BOUNDARY_PREFIX_CHARS.has(src.charAt(index - 1));
}

/**
 * Strips trailing sentence punctuation and unmatched closing parentheses from a raw URL token
 * in strict O(n) time while preserving balanced parentheses inside URLs (such as Wikipedia paths).
 */
export function trimTrailingUrlPunctuation(raw: string): string {
  let openParens = 0;
  let closeParens = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code === 40) openParens += 1;
    else if (code === 41) closeParens += 1;
  }
  let end = raw.length;
  while (end > 0) {
    const tail = raw.charAt(end - 1);
    if (URL_TRAILING_PUNCTUATION.has(tail)) {
      end -= 1;
      continue;
    }
    if (tail === ")" && closeParens > openParens) {
      closeParens -= 1;
      end -= 1;
      continue;
    }
    break;
  }
  return end === raw.length ? raw : raw.slice(0, end);
}

function findNextHttpScheme(lower: string, from: number): number {
  const httpsIdx = lower.indexOf("https://", from);
  const httpIdx = lower.indexOf("http://", from);
  if (httpsIdx === -1) return httpIdx;
  if (httpIdx === -1) return httpsIdx;
  return Math.min(httpsIdx, httpIdx);
}

function isUrlStopCharCode(code: number): boolean {
  return isWhitespaceCode(code) || code === 60 || code === 62 || code === 34 || code === 39;
}

function scanCandidateUrlEnd(src: string, start: number): number {
  let end = start;
  while (end < src.length && !isUrlStopCharCode(src.charCodeAt(end))) {
    end += 1;
  }
  return start + trimTrailingUrlPunctuation(src.slice(start, end)).length;
}

/**
 * Extracts and canonicalizes the first safe `http:` or `https:` URL from arbitrary text
 * in O(n) linear time without backtracking regular expressions.
 *
 * Strips trailing sentence punctuation and unmatched closing parentheses while preserving
 * balanced parentheses inside URLs (such as Wikipedia paths), and validates every candidate
 * through `safeHttpUrl`.
 */
export function extractFirstSafeUrl(text: string | null | undefined): string | null {
  if (typeof text !== "string" || text.length === 0) {
    return null;
  }
  const src = text.length > MAX_URL_EXTRACT_CHARS ? text.slice(0, MAX_URL_EXTRACT_CHARS) : text;
  const lower = src.toLowerCase();
  let cursor = 0;

  while (cursor < src.length) {
    const start = findNextHttpScheme(lower, cursor);
    if (start === -1) return null;
    if (!isUrlBoundaryStart(src, start)) {
      cursor = start + 4;
      continue;
    }
    const trimmedEnd = scanCandidateUrlEnd(src, start);
    const canonical = safeHttpUrl(src.slice(start, trimmedEnd));
    if (canonical) return canonical;
    cursor = Math.max(start + 7, trimmedEnd);
  }
  return null;
}
