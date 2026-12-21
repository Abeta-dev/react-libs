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
  const bytes = new Uint8Array(byteLength);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    throw new Error('Web Crypto API (crypto.getRandomValues) is required to generate secure PKCE verifier');
  }
  return base64UrlEncode(bytes);
}

/**
 * Calculates the SHA-256 code challenge for a given code verifier (S256).
 */
export async function generateCodeChallenge(codeVerifier: string): Promise<string> {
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

function hasAsciiControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * Validates a redirect URL against open-redirect and protocol-smuggling vulnerabilities.
 * Disallows javascript:, data:, vbscript:, ASCII control characters, backslashes, and protocol-relative URLs (//).
 * If allowedOrigins is provided (including `[]`), fails closed unless the absolute URL's origin is listed.
 */
export function isValidRedirectUrl(urlStr: string, allowedOrigins?: string[]): boolean {
  if (!urlStr || typeof urlStr !== 'string') {
    return false;
  }

  if (hasAsciiControlChars(urlStr)) {
    return false;
  }

  const trimmed = urlStr.trim();
  if (!trimmed || hasAsciiControlChars(trimmed) || trimmed.includes('\\')) {
    return false;
  }

  // Reject protocol-relative attempts
  if (trimmed.startsWith('//')) {
    return false;
  }

  // Pure relative paths (starting with / but not //) must resolve to the sentinel origin
  if (trimmed.startsWith('/')) {
    try {
      const parsed = new URL(trimmed, REDIRECT_SENTINEL_ORIGIN);
      return parsed.origin === REDIRECT_SENTINEL_ORIGIN;
    } catch {
      return false;
    }
  }

  try {
    const currentOrigin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'http://localhost';

    const parsed = new URL(trimmed, currentOrigin);

    // Reject dangerous schemes
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }

    // If allowedOrigins is provided, fail closed (even for empty array [])
    if (allowedOrigins !== undefined) {
      return allowedOrigins.includes(parsed.origin);
    }

    // Default: Must match current origin
    return parsed.origin === currentOrigin;
  } catch {
    return false;
  }
}
