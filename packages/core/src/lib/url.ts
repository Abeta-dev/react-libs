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

function normalizeAllowedHost(rawHost: string): string {
  const lower = rawHost.trim().toLowerCase();
  let start = 0;
  let end = lower.length;
  while (start < end && lower.charCodeAt(start) === 46) start += 1;
  while (end > start && lower.charCodeAt(end - 1) === 46) end -= 1;
  return lower.slice(start, end);
}

/**
 * Validates a URL with `safeHttpUrl` and enforces an explicit hostname allowlist
 * using exact `URL.hostname` parsing (immune to substring/userinfo spoofing).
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
    const allowSubdomains = Boolean(options?.allowSubdomains);

    for (const rawAllowed of allowedHosts) {
      const normalized = normalizeAllowedHost(rawAllowed);
      if (!normalized) continue;
      if (hostname === normalized) {
        return parsed.href;
      }
      if (allowSubdomains && hostname.endsWith(`.${normalized}`)) {
        return parsed.href;
      }
    }
    return null;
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
   * (e.g. `"oe"` on signed CDN URLs). When present on the URL, the URL is rejected if
   * any value for that parameter is malformed or `< nowSec`.
   */
  checkHexExpiryParam?: string | undefined;
  /** Require `https:` protocol only (default: `false`, permitting `https:` and `http:`). */
  httpsOnly?: boolean | undefined;
}

const HEX_TIMESTAMP_RE = /^[0-9a-fA-F]{1,13}$/;

function isValidUnexpiredHexParam(
  searchParams: URLSearchParams,
  paramName: string,
  nowSec: number
): boolean {
  const values = searchParams.getAll(paramName);
  if (values.length === 0) {
    return true;
  }
  for (const rawHex of values) {
    const trimmedHex = rawHex.trim();
    if (!HEX_TIMESTAMP_RE.test(trimmedHex)) {
      return false;
    }
    const expSec = Number.parseInt(trimmedHex, 16);
    if (!Number.isFinite(expSec) || expSec < nowSec) {
      return false;
    }
  }
  return true;
}

/**
 * Validates an untrusted image URL (`https:` or `http:`, rejecting `javascript:`, `data:`,
 * control characters, and authority userinfo) and optionally rejects expired signed-CDN URLs
 * carrying a Unix-seconds hexadecimal expiry query parameter (such as `oe=`).
 *
 * @returns Canonical URL string (`parsed.href`) or `null` if invalid, unsafe, or expired.
 */
export function safeImageUrl(
  raw: string | null | undefined,
  options?: SafeImageUrlOptions
): string | null {
  const canonical = safeHttpUrl(raw);
  if (!canonical) {
    return null;
  }

  try {
    const parsed = new URL(canonical);
    if (options?.httpsOnly && parsed.protocol !== "https:") {
      return null;
    }

    const paramName =
      typeof options?.checkHexExpiryParam === "string" ? options.checkHexExpiryParam.trim() : "";
    if (paramName) {
      let nowSec: number;
      if (options?.nowSec === undefined) {
        nowSec = Math.floor(Date.now() / 1000);
      } else if (typeof options.nowSec === "number" && Number.isFinite(options.nowSec)) {
        nowSec = options.nowSec;
      } else {
        return null;
      }
      if (!isValidUnexpiredHexParam(parsed.searchParams, paramName, nowSec)) {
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
  if (normalized.includes("*") || normalized.includes("/") || normalized.includes("\\")) return false;
  if (normalized.includes(":") || /\s/.test(normalized)) return false;
  return true;
}

function matchesOAuthAllowedHost(hostname: string, allowedHosts: readonly string[]): boolean {
  for (const rawAllowed of allowedHosts) {
    if (typeof rawAllowed !== "string") continue;
    const normalized = normalizeAllowedHost(rawAllowed);
    if (!isValidAllowlistEntry(normalized)) continue;
    if (hostname === normalized) {
      return true;
    }
    const allowSubdomainMatch =
      !isLoopbackHostname(normalized) && !isIpv4Literal(normalized);
    if (allowSubdomainMatch && hostname.endsWith(`.${normalized}`)) {
      return true;
    }
  }
  return false;
}

/**
 * Strictly validates an OAuth redirect URL before navigating or redirecting.
 *
 * Enforces `https:` (or `http:` exclusively for loopback hosts when `allowLocalhostHttp: true`
 * and the loopback host is allowlisted), rejects control characters, userinfo credentials,
 * and backslashes anywhere in the input, and verifies `URL.hostname` matches `allowedHosts`
 * (exact host or dot-delimited subdomain).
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
    return matchesOAuthAllowedHost(hostname, allowedHosts) ? parsed.href : null;
  } catch {
    return null;
  }
}
