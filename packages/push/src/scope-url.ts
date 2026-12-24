import type { PushPlatform } from './types';

export const PUSH_SENTINEL_ORIGIN = 'https://abeta.invalid';
export const PUSH_URL_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
export const HTTP_HIERARCHICAL_PREFIX_RE = /^https?:\/\//i;
export const PUSH_SENTINEL_DEVICE_ID = 'sw';

const IPV6_HOST_RE = /^\[[0-9a-f:.]+\]$/;
const HOST_LABEL_RE = /^[a-z0-9-]+$/i;
const DIGITS_ONLY_RE = /^\d+$/;

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]' || lower === '::1';
}

function findAuthorityEnd(value: string, start: number): number {
  for (let i = start; i < value.length; i += 1) {
    const ch = value.charCodeAt(i);
    if (ch === 47 || ch === 63 || ch === 35) {
      return i;
    }
  }
  return value.length;
}

function hasValidRawPort(portText: string): boolean {
  if (!portText || !DIGITS_ONLY_RE.test(portText)) return false;
  const portNum = Number(portText);
  return Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535;
}

function hasValidRawAuthority(authority: string): boolean {
  if (!authority || authority.includes('@')) return false;
  if (authority.startsWith('[')) {
    const closeBracket = authority.indexOf(']');
    if (closeBracket === -1) return false;
    const rest = authority.slice(closeBracket + 1);
    if (!rest) return true;
    return rest.startsWith(':') && hasValidRawPort(rest.slice(1));
  }
  const colonIdx = authority.indexOf(':');
  if (colonIdx === -1) return true;
  if (colonIdx === 0 || authority.indexOf(':', colonIdx + 1) !== -1) return false;
  return hasValidRawPort(authority.slice(colonIdx + 1));
}

function isValidPushHostname(hostname: string): boolean {
  if (!hostname || hostname.length > 253) return false;
  if (hostname.startsWith('[')) {
    return IPV6_HOST_RE.test(hostname);
  }
  if (hostname.startsWith('.') || hostname.endsWith('.') || hostname.includes('..')) {
    return false;
  }
  for (const label of hostname.split('.')) {
    if (
      !label ||
      label.length > 63 ||
      label.startsWith('-') ||
      label.endsWith('-') ||
      !HOST_LABEL_RE.test(label)
    ) {
      return false;
    }
  }
  return true;
}

export function validateSafePushHttpsUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || hasPushControlChars(raw)) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('\\')) return undefined;
  const schemeMatch = HTTP_HIERARCHICAL_PREFIX_RE.exec(trimmed);
  if (!schemeMatch) return undefined;
  const start = schemeMatch[0].length;
  const authority = trimmed.slice(start, findAuthorityEnd(trimmed, start));
  if (!hasValidRawAuthority(authority)) return undefined;
  try {
    const parsed = new URL(trimmed);
    const allowedProtocol =
      parsed.protocol === 'https:' ||
      (parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname));
    if (
      !allowedProtocol ||
      parsed.username ||
      parsed.password ||
      parsed.port === '0' ||
      parsed.origin === 'null' ||
      !isValidPushHostname(parsed.hostname)
    ) {
      return undefined;
    }
    return parsed.href;
  } catch {
    return undefined;
  }
}

export function hasPushControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

export function ensureTrailingSlash(path: string): string {
  return path.endsWith('/') ? path : `${path}/`;
}

export function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  return value.slice(0, end);
}

function hasValidNormalizedPathname(pathname: string): boolean {
  return pathname.startsWith('/') && !pathname.startsWith('//');
}

/**
 * Returns a validated `http:`/`https:` `globalThis.location.href` (excluding `'about:blank'`,
 * userinfo credentials, and opaque `'null'` origins) or `undefined` in SSR / opaque contexts.
 */
export function getSafeLocationBaseHref(): string | undefined {
  const href =
    typeof globalThis !== 'undefined' &&
    typeof globalThis.location?.href === 'string' &&
    globalThis.location.href &&
    globalThis.location.href !== 'about:blank'
      ? globalThis.location.href
      : undefined;
  if (!href) return undefined;
  try {
    const parsed = new URL(href);
    const isHttp = parsed.protocol === 'https:' || parsed.protocol === 'http:';
    if (
      isHttp &&
      !parsed.username &&
      !parsed.password &&
      parsed.origin &&
      parsed.origin !== 'null'
    ) {
      return parsed.href;
    }
  } catch {
    // Ignore malformed location href.
  }
  return undefined;
}

export function isPushPlatform(raw: unknown): raw is PushPlatform {
  return (
    raw === 'web_desktop' ||
    raw === 'web_android' ||
    raw === 'web_ios_pwa' ||
    raw === 'android' ||
    raw === 'ios' ||
    raw === 'desktop'
  );
}

/**
 * Validates that a browser PushSubscription endpoint is a strict credential-free `https:` URL
 * with a valid hostname, non-zero port, non-opaque origin, and no control characters or backslashes.
 */
export function validateStrictHttpsPushEndpoint(raw: unknown): string | undefined {
  const safe = validateSafePushHttpsUrl(raw);
  return safe && safe.startsWith('https://') ? safe : undefined;
}

/**
 * Extracts a normalized pathname starting with `/` (and never `//`) from either:
 * - an app-relative path starting with `/` (rejecting `//`, `\`, control chars, or origin escape via `PUSH_SENTINEL_ORIGIN`), or
 * - an absolute `http:`/`https:` URL without userinfo (`username`/`password`) or opaque `'null'` origin.
 *
 * Returns `null` for malformed, non-HTTP(S), credentialed, or protocol-relative inputs.
 */
export function extractSafeHttpPathname(raw: string): string | null {
  if (typeof raw !== 'string' || hasPushControlChars(raw)) {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('\\') || trimmed.startsWith('//')) {
    return null;
  }
  try {
    if (trimmed.startsWith('/')) {
      const parsed = new URL(trimmed, PUSH_SENTINEL_ORIGIN);
      if (parsed.origin !== PUSH_SENTINEL_ORIGIN) return null;
      return hasValidNormalizedPathname(parsed.pathname) ? parsed.pathname : null;
    }
    const parsed = new URL(trimmed);
    const isHttp = parsed.protocol === 'https:' || parsed.protocol === 'http:';
    if (!isHttp || parsed.username || parsed.password || parsed.origin === 'null') {
      return null;
    }
    return hasValidNormalizedPathname(parsed.pathname) ? parsed.pathname : null;
  } catch {
    return null;
  }
}
