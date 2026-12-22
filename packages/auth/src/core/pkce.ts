/**
 * OAuth 2.0 PKCE & Security Utilities (RFC 7636)
 *
 * Provides cryptographic state nonce generation, PKCE code verifier and
 * S256 code challenge generation, and open-redirect validation.
 */

function base64UrlEncode(buffer: Uint8Array): string {
  const binary = Array.from(buffer, (byte) => String.fromCharCode(byte)).join('');
  const base64 = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_');
  let end = base64.length;
  while (end > 0 && base64.charCodeAt(end - 1) === 61) {
    end--;
  }
  return base64.slice(0, end);
}

/**
 * Generates a cryptographically secure random state parameter for CSRF mitigation.
 */
export function generateOAuthState(byteLength = 32): string {
  if (!Number.isInteger(byteLength) || byteLength < 1 || byteLength > 65536) {
    throw new RangeError('byteLength must be an integer between 1 and 65536');
  }
  const bytes = new Uint8Array(byteLength);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    throw new Error('Web Crypto API (crypto.getRandomValues) is required to generate secure OAuth state');
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Generates a high-entropy cryptographic code verifier for PKCE (RFC 7636).
 */
export function generateCodeVerifier(byteLength = 32): string {
  if (!Number.isInteger(byteLength) || byteLength < 32 || byteLength > 96) {
    throw new RangeError('byteLength must be an integer between 32 and 96 (RFC 7636)');
  }
  const bytes = new Uint8Array(byteLength);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    throw new Error('Web Crypto API (crypto.getRandomValues) is required to generate secure PKCE verifier');
  }
  return base64UrlEncode(bytes);
}

const PKCE_VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;

/**
 * Calculates the SHA-256 code challenge for a given code verifier (S256).
 * Enforces RFC 7636 §4.1 verifier constraints (43–128 unreserved ASCII characters).
 */
export async function generateCodeChallenge(codeVerifier: string): Promise<string> {
  if (typeof codeVerifier !== 'string' || !PKCE_VERIFIER_RE.test(codeVerifier)) {
    throw new RangeError(
      'codeVerifier must be 43 to 128 unreserved ASCII characters ([A-Za-z0-9._~-]) per RFC 7636 §4.1'
    );
  }
  if (
    typeof globalThis.crypto !== 'undefined' &&
    globalThis.crypto.subtle &&
    typeof globalThis.crypto.subtle.digest === 'function'
  ) {
    const encoder = new TextEncoder();
    const data = encoder.encode(codeVerifier);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
    return base64UrlEncode(new Uint8Array(digest));
  }

  throw new Error(
    'generateCodeChallenge: Web Crypto API (crypto.subtle.digest) is required for RFC 7636 S256 PKCE.'
  );
}

const REDIRECT_SENTINEL_ORIGIN = 'https://abeta.invalid';

function hasUnsafeRedirectChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (
      code <= 0x1f ||
      (code >= 0x7f && code <= 0x9f) ||
      (code >= 0x200b && code <= 0x200f) ||
      code === 0x2028 ||
      code === 0x2029 ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2060 && code <= 0x206f) ||
      code === 0xfeff
    ) {
      return true;
    }
  }
  return false;
}

function normalizeAllowedOrigin(rawOrigin: string): string | null {
  if (!rawOrigin || typeof rawOrigin !== 'string' || hasUnsafeRedirectChars(rawOrigin)) {
    return null;
  }
  const trimmed = rawOrigin.trim();
  if (!/^https?:\/\//i.test(trimmed) || trimmed.includes('\\')) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.username ||
      parsed.password ||
      parsed.pathname !== '/' ||
      parsed.search ||
      parsed.hash
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Validates a redirect URL against open-redirect and protocol-smuggling vulnerabilities.
 * Disallows javascript:, data:, vbscript:, C0/C1 control & bidi/zero-width characters,
 * backslashes, userinfo credentials, path-normalized protocol-relative URLs (`/..//`),
 * and protocol-relative URLs (`//`).
 * If `allowedOrigins` is provided (including `[]`), fails closed unless the absolute URL's origin is listed.
 * In SSR or opaque-origin (`'null'`) environments without `allowedOrigins`, absolute URLs fail closed.
 */
export function isValidRedirectUrl(urlStr: string, allowedOrigins?: string[]): boolean {
  if (!urlStr || typeof urlStr !== 'string' || hasUnsafeRedirectChars(urlStr)) {
    return false;
  }

  const trimmed = urlStr.trim();
  if (!trimmed || trimmed.includes('\\') || trimmed.startsWith('//')) {
    return false;
  }

  // Pure relative paths (starting with / but not //) must resolve to the sentinel origin
  // and must not normalize into a protocol-relative pathname (e.g. `/..//evil.com`).
  if (trimmed.startsWith('/')) {
    try {
      const parsed = new URL(trimmed, REDIRECT_SENTINEL_ORIGIN);
      return (
        parsed.origin === REDIRECT_SENTINEL_ORIGIN &&
        parsed.pathname.startsWith('/') &&
        !parsed.pathname.startsWith('//')
      );
    } catch {
      return false;
    }
  }

  // Non-slash inputs must be explicit absolute http(s):// URLs (never resolved against a base origin).
  if (!/^https?:\/\//i.test(trimmed)) {
    return false;
  }

  try {
    const parsed = new URL(trimmed);

    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username || parsed.password) {
      return false;
    }

    // If allowedOrigins is provided, fail closed (even for empty array [])
    if (allowedOrigins !== undefined) {
      return allowedOrigins.some((entry) => normalizeAllowedOrigin(entry) === parsed.origin);
    }

    // Default: Must match current browser origin; fail closed in SSR or opaque 'null' origins
    const currentOrigin =
      typeof window !== 'undefined' &&
      typeof window.location?.origin === 'string' &&
      window.location.origin !== 'null'
        ? window.location.origin
        : null;

    return currentOrigin !== null && parsed.origin === currentOrigin;
  } catch {
    return false;
  }
}
