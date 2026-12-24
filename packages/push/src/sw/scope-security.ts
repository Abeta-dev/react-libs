import {
  normalizePushApiOrigin,
  validateSafePushHttpsUrl,
} from '../idb-meta';
import {
  ensureTrailingSlash,
  extractSafeHttpPathname,
  hasPushControlChars,
  PUSH_SENTINEL_ORIGIN,
  stripTrailingSlashes,
  validateStrictHttpsPushEndpoint,
} from '../scope-url';
import { sanitizePushUrl } from '../support';

export { validateStrictHttpsPushEndpoint };
export const FORBIDDEN_ACTION_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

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
  if (!apiBaseUrl || hasPushControlChars(apiBaseUrl) || apiBaseUrl.includes('\\')) return false;
  if (apiBaseUrl.startsWith('/')) {
    if (apiBaseUrl.startsWith('//')) return false;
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

const SVG_ASSET_EXT_RE = /\.svgz?$/i;

function extractRawAssetPathname(raw: string, isRelative: boolean): string | null {
  let start = 0;
  if (!isRelative) {
    const schemeSep = raw.indexOf('://');
    if (schemeSep === -1) return null;
    start = schemeSep + 3;
  }
  const qIdx = raw.indexOf('?', start);
  const hIdx = raw.indexOf('#', start);
  const end = Math.min(qIdx === -1 ? raw.length : qIdx, hIdx === -1 ? raw.length : hIdx);
  if (isRelative) return raw.slice(0, end);
  const slashIdx = raw.indexOf('/', start);
  return slashIdx === -1 || slashIdx >= end ? '/' : raw.slice(slashIdx, end);
}

function isDisallowedAssetPathname(pathname: string): boolean {
  if (
    !pathname.startsWith('/') ||
    pathname.startsWith('//') ||
    hasPushControlChars(pathname) ||
    pathname.includes('\\') ||
    pathname.split('/').includes('..')
  ) {
    return true;
  }
  const stripped = stripTrailingSlashes(pathname.trim()).trim();
  return stripped.length === 0 || SVG_ASSET_EXT_RE.test(stripped);
}

function isSafeRasterAssetPathname(pathname: string): boolean {
  if (isDisallowedAssetPathname(pathname)) return false;
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  if (isDisallowedAssetPathname(decoded)) return false;
  try {
    const doubleDecoded = decodeURIComponent(decoded);
    if (doubleDecoded !== decoded && isDisallowedAssetPathname(doubleDecoded)) return false;
  } catch {
    // Ignore literal '%' after first decode (e.g. '/icons/50%25-off.png').
  }
  return true;
}

export function sanitizeNotificationAssetUrl(raw: string | undefined): string | undefined {
  if (!raw || typeof raw !== 'string' || hasPushControlChars(raw)) return undefined;
  if (raw.includes('\\') || /\s/.test(raw)) return undefined;
  const isRelative = raw.startsWith('/');
  const rawPathname = extractRawAssetPathname(raw, isRelative);
  if (!rawPathname || !isSafeRasterAssetPathname(rawPathname)) return undefined;
  const candidate = isRelative ? normalizeSafeRelativePath(raw) : validateSafePushHttpsUrl(raw);
  if (!candidate) return undefined;
  try {
    const parsed = isRelative ? new URL(candidate, PUSH_SENTINEL_ORIGIN) : new URL(candidate);
    return isSafeRasterAssetPathname(parsed.pathname) ? candidate : undefined;
  } catch {
    return undefined;
  }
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
  if (!origin || origin === 'null' || !url || hasPushControlChars(url)) return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.includes('\\')) return false;
  try {
    const parsed = new URL(trimmed);
    const isHttp = parsed.protocol === 'https:' || parsed.protocol === 'http:';
    return (
      isHttp &&
      !parsed.username &&
      !parsed.password &&
      parsed.origin !== 'null' &&
      parsed.origin === origin
    );
  } catch {
    return false;
  }
}
