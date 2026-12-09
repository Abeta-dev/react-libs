/**
 * Browser-safe JWT payload decoder and expiration utilities.
 * Uses Web standard Base64URL + TextDecoder with zero Node.js crypto dependencies.
 */

export interface JwtClaims {
  sub?: string | undefined;
  iss?: string | undefined;
  aud?: string | string[] | undefined;
  exp?: number | undefined;
  nbf?: number | undefined;
  iat?: number | undefined;
  jti?: string | undefined;
  [key: string]: unknown;
}

function decodeBase64UrlToString(segment: string): string {
  const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
  const paddingLength = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + "=".repeat(paddingLength);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/**
 * Decodes the payload segment of a JWT without verifying its signature.
 * Returns `null` for malformed tokens or non-object payloads.
 */
export function decodeJwtPayload<T extends Record<string, unknown> = JwtClaims>(
  token: string
): T | null {
  if (typeof token !== "string" || token.length === 0) {
    return null;
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }

  const payloadSegment = parts[1];
  if (!payloadSegment) {
    return null;
  }

  try {
    const json = decodeBase64UrlToString(payloadSegment);
    const parsed: unknown = JSON.parse(json);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return parsed as T;
  } catch {
    return null;
  }
}

/**
 * Returns the whole seconds remaining until the JWT `exp` claim elapses.
 * Returns `0` for expired, malformed, or `exp`-less tokens.
 */
export function getTokenSecondsRemaining(
  token: string,
  nowMs: number = Date.now()
): number {
  const payload = decodeJwtPayload<JwtClaims>(token);
  if (!payload || typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
    return 0;
  }
  return Math.max(0, Math.floor(payload.exp - nowMs / 1000));
}

/**
 * Returns `true` when the JWT is malformed, lacks a finite `exp` claim,
 * or expires within `skewSeconds` of `nowMs`.
 */
export function isTokenExpired(
  token: string,
  skewSeconds = 0,
  nowMs: number = Date.now()
): boolean {
  const payload = decodeJwtPayload<JwtClaims>(token);
  if (!payload || typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
    return true;
  }
  const safeSkew = Number.isFinite(skewSeconds) ? Math.max(0, skewSeconds) : 0;
  return payload.exp <= nowMs / 1000 + safeSkew;
}
