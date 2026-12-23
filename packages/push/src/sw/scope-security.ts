import {
  hasPushControlChars,
  normalizePushApiOrigin,
  validateSafePushHttpsUrl,
} from '../idb-meta';
import { ensureTrailingSlash, extractSafeHttpPathname, PUSH_SENTINEL_ORIGIN } from '../scope-url';
import { sanitizePushUrl } from '../support';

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
    const parsed = new URL(raw, PUSH_SENTINEL_ORIGIN);
    if (parsed.origin !== PUSH_SENTINEL_ORIGIN) return undefined;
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

export function resolveScopeBasePath(scope?: string): string {
  if (typeof scope !== 'string') {
    return '/';
  }
  const pathname = extractSafeHttpPathname(scope);
  return pathname ? ensureTrailingSlash(pathname) : '/';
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
  if (!url || typeof url !== 'string' || hasPushControlChars(url)) return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.includes('\\') || trimmed.startsWith('//')) return false;
  try {
    const isRelative = trimmed.startsWith('/');
    const parsed = isRelative ? new URL(trimmed, PUSH_SENTINEL_ORIGIN) : new URL(trimmed);
    if (isRelative && parsed.origin !== PUSH_SENTINEL_ORIGIN) return false;
    if (parsed.pathname.startsWith('//')) return false;
    if (!scopePath || scopePath === '/') return true;
    const normalizedScope = ensureTrailingSlash(scopePath);
    const scopeNoSlash = normalizedScope.slice(0, -1);
    return parsed.pathname === scopeNoSlash || parsed.pathname.startsWith(normalizedScope);
  } catch {
    return false;
  }
}

export function hasExactOrigin(url: string | undefined, origin: string): boolean {
  if (!origin || origin === 'null' || !url) return false;
  try {
    const parsedOrigin = new URL(url).origin;
    return parsedOrigin !== 'null' && parsedOrigin === origin;
  } catch {
    return false;
  }
}
