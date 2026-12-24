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

export function isApiBaseUrlPermitted(
  apiBaseUrl: string | undefined,
  selfOrigin: string,
  allowedApiOrigins: ReadonlySet<string> | null,
): boolean {
  if (!apiBaseUrl) return false;
  if (apiBaseUrl.startsWith('/')) {
    if (allowedApiOrigins === null) return true;
    const normalizedSelf = normalizePushApiOrigin(selfOrigin);
    return isOriginPermitted(normalizedSelf, allowedApiOrigins);
  }
  const parsedOrigin = normalizePushApiOrigin(apiBaseUrl);
  return isOriginPermitted(parsedOrigin, allowedApiOrigins);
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

export function buildExcludedScopePaths(raw?: ReadonlyArray<string>): readonly string[] {
  if (!raw || raw.length === 0) return [];
  const excluded = new Set<string>();
  for (const entry of raw) {
    const normalized = resolveScopeBasePath(entry);
    if (normalized !== '/') {
      excluded.add(normalized);
    }
  }
  return [...excluded];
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

function isPathnameWithinPrefix(pathname: string, prefixPath: string): boolean {
  const normalizedPrefix = ensureTrailingSlash(prefixPath);
  const prefixNoSlash = normalizedPrefix.slice(0, -1);
  return pathname === prefixNoSlash || pathname.startsWith(normalizedPrefix);
}

function confineToScopePath(
  candidate: string,
  fallbackPath: string,
  scopePath?: string,
): string {
  if (!scopePath || scopePath === '/') {
    return candidate;
  }
  return isClientWithinScope(candidate, scopePath) ? candidate : fallbackPath;
}

export function sanitizeClickPath(
  rawUrl: string | undefined | null,
  allowedOrigin: string,
  fallbackPath: string,
  scopePath?: string,
): string {
  if (!rawUrl || typeof rawUrl !== 'string' || hasPushControlChars(rawUrl)) {
    return fallbackPath;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.includes('\\')) {
    return fallbackPath;
  }
  if (trimmed.startsWith('/')) {
    const normalized = normalizeSafeRelativePath(trimmed);
    return normalized ? confineToScopePath(normalized, fallbackPath, scopePath) : fallbackPath;
  }
  const sanitized = sanitizePushUrl(trimmed, allowedOrigin);
  if (sanitized !== '/') {
    return confineToScopePath(sanitized, fallbackPath, scopePath);
  }
  if (isSameOriginRootUrl(trimmed, allowedOrigin)) {
    return confineToScopePath('/', fallbackPath, scopePath);
  }
  return fallbackPath;
}

function isPathnameExcluded(
  pathname: string,
  excludeScopePaths?: ReadonlyArray<string>,
): boolean {
  if (!excludeScopePaths || excludeScopePaths.length === 0) return false;
  return excludeScopePaths.some(
    (excluded) => excluded && excluded !== '/' && isPathnameWithinPrefix(pathname, excluded),
  );
}

export function isClientWithinScope(
  url: string | undefined,
  scopePath: string,
  excludeScopePaths?: ReadonlyArray<string>,
): boolean {
  const pathname = typeof url === 'string' ? extractSafeHttpPathname(url) : null;
  if (!pathname) return false;
  if (scopePath && scopePath !== '/' && !isPathnameWithinPrefix(pathname, scopePath)) {
    return false;
  }
  return !isPathnameExcluded(pathname, excludeScopePaths);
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
