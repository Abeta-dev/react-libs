export const PUSH_SENTINEL_ORIGIN = 'https://abeta.invalid';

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

function hasValidNormalizedPathname(pathname: string): boolean {
  return pathname.startsWith('/') && !pathname.startsWith('//');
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
