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
