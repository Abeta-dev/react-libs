import type { PushPlatform } from './types';

export const PUSH_SENTINEL_ORIGIN = 'https://abeta.invalid';
export const PUSH_URL_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
export const PUSH_SENTINEL_DEVICE_ID = 'sw';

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
 * with a non-opaque origin and no control characters or backslashes.
 */
export function validateStrictHttpsPushEndpoint(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || hasPushControlChars(raw)) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('\\')) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      parsed.origin === 'null'
    ) {
      return undefined;
    }
    return parsed.href;
  } catch {
    return undefined;
  }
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
