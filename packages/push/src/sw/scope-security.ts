import {
  hasPushControlChars,
  normalizePushApiOrigin,
  validateSafePushHttpsUrl,
} from '../idb-meta';
import { sanitizePushUrl } from '../support';

export const SW_SENTINEL_ORIGIN = 'https://abeta.invalid';
export const FORBIDDEN_ACTION_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function validateStrictHttpsPushEndpoint(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || hasPushControlChars(raw)) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('\\')) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.origin === 'null') {
      return undefined;
    }
    return parsed.href;
  } catch {
    return undefined;
  }
}

export function buildAllowedApiOrigins(raw: ReadonlyArray<string> | undefined): ReadonlySet<string> | null {
  if (raw === undefined) return null;
  const set = new Set<string>();
  for (const entry of raw) {
    const normalized = normalizePushApiOrigin(entry);
    if (normalized) set.add(normalized);
  }
  return set;
}

export function isOriginPermitted(
  origin: string | undefined,
  allowedApiOrigins: ReadonlySet<string> | null,
): boolean {
  if (!origin) return false;
  return allowedApiOrigins === null || allowedApiOrigins.has(origin);
}

export function normalizeSafeRelativePath(raw: string): string | undefined {
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\') || hasPushControlChars(raw)) {
    return undefined;
  }
  try {
    const parsed = new URL(raw, SW_SENTINEL_ORIGIN);
    if (parsed.origin !== SW_SENTINEL_ORIGIN) return undefined;
    const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    return normalized.startsWith('/') && !normalized.startsWith('//') ? normalized : undefined;
  } catch {
    return undefined;
  }
}

export function sanitizeNotificationAssetUrl(raw: string | undefined): string | undefined {
  if (!raw || typeof raw !== 'string' || hasPushControlChars(raw)) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('\\')) return undefined;
  if (trimmed.startsWith('/')) {
    return normalizeSafeRelativePath(trimmed);
  }
  return validateSafePushHttpsUrl(trimmed);
}

function extractScopePathname(trimmed: string): string | null {
  try {
    if (trimmed.startsWith('/')) {
      const parsed = new URL(trimmed, SW_SENTINEL_ORIGIN);
      return parsed.origin === SW_SENTINEL_ORIGIN ? parsed.pathname : null;
    }
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      parsed.username ||
      parsed.password ||
      parsed.origin === 'null'
    ) {
      return null;
    }
    return parsed.pathname;
  } catch {
    return null;
  }
}

export function resolveScopeBasePath(scope?: string): string {
  if (typeof scope !== 'string' || hasPushControlChars(scope)) {
    return '/';
  }
  const trimmed = scope.trim();
  if (!trimmed || trimmed.includes('\\') || trimmed.startsWith('//')) {
    return '/';
  }
  const pathname = extractScopePathname(trimmed);
  if (!pathname || !pathname.startsWith('/') || pathname.startsWith('//')) {
    return '/';
  }
  return pathname.endsWith('/') ? pathname : `${pathname}/`;
}

function isSameOriginRootUrl(trimmed: string, allowedOrigin: string): boolean {
  if (!allowedOrigin || allowedOrigin === 'null') return false;
  try {
    const parsed = new URL(trimmed);
    const originUrl = new URL(allowedOrigin);
    return (
      !parsed.username &&
      !parsed.password &&
      parsed.origin === originUrl.origin &&
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      parsed.pathname === '/' &&
      !parsed.search &&
      !parsed.hash
    );
  } catch {
    return false;
  }
}

export function sanitizeClickPath(
  rawUrl: string | undefined | null,
  allowedOrigin: string,
  fallbackPath: string,
): string {
  if (!rawUrl || typeof rawUrl !== 'string' || hasPushControlChars(rawUrl)) {
    return fallbackPath;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.includes('\\')) {
    return fallbackPath;
  }
  if (trimmed.startsWith('/')) {
    return normalizeSafeRelativePath(trimmed) ?? fallbackPath;
  }
  const sanitized = sanitizePushUrl(trimmed, allowedOrigin);
  if (sanitized !== '/') {
    return sanitized;
  }
  return isSameOriginRootUrl(trimmed, allowedOrigin) ? '/' : fallbackPath;
}

export function isClientWithinScope(url: string | undefined, scopePath: string): boolean {
  if (scopePath === '/') return true;
  if (!url) return false;
  try {
    const parsed =
      url.startsWith('/') && !url.startsWith('//')
        ? new URL(url, SW_SENTINEL_ORIGIN)
        : new URL(url);
    const scopeWithoutTrailingSlash = scopePath.endsWith('/') ? scopePath.slice(0, -1) : scopePath;
    return parsed.pathname === scopeWithoutTrailingSlash || parsed.pathname.startsWith(scopePath);
  } catch {
    return false;
  }
}

export function hasExactOrigin(url: string | undefined, origin: string): boolean {
  if (origin === 'null') return false;
  if (!origin) return true;
  if (!url) return false;
  try {
    const parsedOrigin = new URL(url).origin;
    return parsedOrigin !== 'null' && parsedOrigin === origin;
  } catch {
    return false;
  }
}
