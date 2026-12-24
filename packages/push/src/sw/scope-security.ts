import {
  normalizePushApiOrigin,
  validateSafePushHttpsUrl,
} from '../idb-meta';
import {
  ensureTrailingSlash,
  extractSafeHttpPathname,
  hasPushControlChars,
  HTTP_HIERARCHICAL_PREFIX_RE,
  PUSH_SENTINEL_ORIGIN,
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

const SVG_ASSET_EXT_RE = /\.svgz?[\s.]*$/i;
const ASSET_FORMAT_CHAR_RE = /[\p{Cf}\u2028\u2029]/u;
const ASSET_SEGMENT_DELIM_RE = /[;?#]/;
const MAX_ASSET_DECODE_PASSES = 4;

function isHexDigit(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 70) ||
    (code >= 97 && code <= 102)
  );
}

function isPercentByteAt(value: string, idx: number): boolean {
  return (
    idx + 2 < value.length &&
    value.charCodeAt(idx) === 37 &&
    isHexDigit(value.charCodeAt(idx + 1)) &&
    isHexDigit(value.charCodeAt(idx + 2))
  );
}

function hasUnsafeAssetQueryOrFragmentChars(value: string): boolean {
  return hasPushControlChars(value) || ASSET_FORMAT_CHAR_RE.test(value);
}

function hasUnsafeAssetChars(value: string): boolean {
  return hasUnsafeAssetQueryOrFragmentChars(value) || value.includes('\\');
}

function stripMatrixParams(segment: string): string {
  const delimIdx = segment.search(ASSET_SEGMENT_DELIM_RE);
  return (delimIdx === -1 ? segment : segment.slice(0, delimIdx)).trim();
}

function tryDecodeUri(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function decodeLeadingPercentSeq(run: string, start: number): readonly [string, number] {
  for (let len = Math.min(12, run.length - start); len >= 3; len -= 3) {
    const decoded = tryDecodeUri(run.slice(start, start + len));
    if (decoded !== null) {
      return [decoded, len];
    }
  }
  return [run.slice(start, start + 3), 3];
}

function decodePercentRun(run: string): string {
  const direct = tryDecodeUri(run);
  if (direct !== null) return direct;
  let out = '';
  let i = 0;
  while (i < run.length) {
    const [chunk, step] = decodeLeadingPercentSeq(run, i);
    out += chunk;
    i += step;
  }
  return out;
}

function decodeValidPercentRuns(value: string): string {
  if (!value.includes('%')) return value;
  let out = '';
  let last = 0;
  let i = 0;
  while (i < value.length) {
    if (!isPercentByteAt(value, i)) {
      i += 1;
      continue;
    }
    let end = i + 3;
    while (isPercentByteAt(value, end)) {
      end += 3;
    }
    out += value.slice(last, i) + decodePercentRun(value.slice(i, end));
    last = end;
    i = end;
  }
  return last === 0 ? value : out + value.slice(last);
}

function extractRawAssetPathname(raw: string, isRelative: boolean): string | null {
  let start = 0;
  if (!isRelative) {
    const match = HTTP_HIERARCHICAL_PREFIX_RE.exec(raw);
    if (!match) return null;
    start = match[0].length;
  }
  const qIdx = raw.indexOf('?', start);
  const hIdx = raw.indexOf('#', start);
  const end = Math.min(qIdx === -1 ? raw.length : qIdx, hIdx === -1 ? raw.length : hIdx);
  if (isRelative) return raw.slice(0, end);
  const slashIdx = raw.indexOf('/', start);
  const authorityEnd = slashIdx === -1 || slashIdx >= end ? end : slashIdx;
  if (raw.slice(start, authorityEnd).includes('@')) return null;
  return slashIdx === -1 || slashIdx >= end ? '/' : raw.slice(slashIdx, end);
}

function isDisallowedAssetPathname(pathname: string): boolean {
  if (!pathname.startsWith('/') || pathname.includes('//') || hasUnsafeAssetChars(pathname)) {
    return true;
  }
  let lastBase = '';
  let lastFull = '';
  for (const segment of pathname.split('/')) {
    const trimmed = segment.trim();
    if (!trimmed || trimmed === '.') continue;
    const base = stripMatrixParams(trimmed);
    if (base === '..') return true;
    if (!base || base === '.') {
      if (SVG_ASSET_EXT_RE.test(trimmed)) return true;
      continue;
    }
    lastBase = base;
    lastFull = trimmed;
  }
  return !lastBase || SVG_ASSET_EXT_RE.test(lastBase) || SVG_ASSET_EXT_RE.test(lastFull);
}

function checkDecodedAssetPart(
  value: string,
  isDisallowed: (candidate: string) => boolean,
): boolean {
  if (isDisallowed(value)) return false;
  const decoded = tryDecodeUri(value);
  if (decoded === null) return false;
  let current = decoded;
  let converged = false;
  for (let pass = 0; pass < MAX_ASSET_DECODE_PASSES; pass += 1) {
    if (isDisallowed(current)) return false;
    const next = decodeValidPercentRuns(current);
    if (next === current) {
      converged = true;
      break;
    }
    current = next;
  }
  return converged && !isDisallowed(current);
}

function isDisallowedRawSegmentCandidate(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (!trimmed) return false;
  const base = stripMatrixParams(trimmed);
  return base === '..' || SVG_ASSET_EXT_RE.test(base) || SVG_ASSET_EXT_RE.test(trimmed);
}

function hasSafeRawAssetSegments(pathname: string): boolean {
  for (const rawSegment of pathname.split('/')) {
    if (!rawSegment) continue;
    if (!checkDecodedAssetPart(rawSegment, isDisallowedRawSegmentCandidate)) {
      return false;
    }
  }
  return true;
}

function isSafeRasterAssetPathname(pathname: string): boolean {
  return (
    checkDecodedAssetPart(pathname, isDisallowedAssetPathname) &&
    hasSafeRawAssetSegments(pathname)
  );
}

function isSafeAssetQueryOrFragment(part: string): boolean {
  return !part || checkDecodedAssetPart(part, hasUnsafeAssetQueryOrFragmentChars);
}

export function sanitizeNotificationAssetUrl(raw: string | undefined): string | undefined {
  if (!raw || typeof raw !== 'string' || hasUnsafeAssetChars(raw) || /\s/.test(raw)) {
    return undefined;
  }
  const isRelative = raw.startsWith('/');
  const rawPathname = extractRawAssetPathname(raw, isRelative);
  if (!rawPathname || !isSafeRasterAssetPathname(rawPathname)) return undefined;
  const candidate = isRelative ? normalizeSafeRelativePath(raw) : validateSafePushHttpsUrl(raw);
  if (!candidate) return undefined;
  try {
    const parsed = isRelative ? new URL(candidate, PUSH_SENTINEL_ORIGIN) : new URL(candidate);
    if (
      !isSafeRasterAssetPathname(parsed.pathname) ||
      !isSafeAssetQueryOrFragment(parsed.search) ||
      !isSafeAssetQueryOrFragment(parsed.hash)
    ) {
      return undefined;
    }
    return candidate;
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
