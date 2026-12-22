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

function hasUnmatchedClosingParen(candidate: string): boolean {
  let open = 0;
  let close = 0;
  for (let i = 0; i < candidate.length; i += 1) {
    const ch = candidate.charCodeAt(i);
    if (ch === 40) open += 1;
    else if (ch === 41) close += 1;
  }
  return close > open;
}

function trimCandidateUrlEnd(src: string, start: number, rawEnd: number): number {
  let end = rawEnd;
  while (end > start) {
    const tail = src.charAt(end - 1);
    if (URL_TRAILING_PUNCTUATION.has(tail)) {
      end -= 1;
      continue;
    }
    if (tail === ")" && hasUnmatchedClosingParen(src.slice(start, end))) {
      end -= 1;
      continue;
    }
    break;
  }
  return end;
}

function findNextHttpScheme(lower: string, from: number): number {
  const httpsIdx = lower.indexOf("https://", from);
  const httpIdx = lower.indexOf("http://", from);
  if (httpsIdx === -1) return httpIdx;
  if (httpIdx === -1) return httpsIdx;
  return Math.min(httpsIdx, httpIdx);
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
    let end = start;
    while (end < src.length && !isWhitespaceCode(src.charCodeAt(end))) {
      const ch = src.charAt(end);
      if (ch === "<" || ch === ">" || ch === '"' || ch === "'") break;
      end += 1;
    }
    const trimmedEnd = trimCandidateUrlEnd(src, start, end);
    const canonical = safeHttpUrl(src.slice(start, trimmedEnd));
    if (canonical) return canonical;
    cursor = Math.max(start + 7, end);
  }
  return null;
}
