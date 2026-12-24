/**
 * Copy this file to `public/sw.js` (or a subpath such as `public/admin/sw.js`) in your
 * Next.js / Vite / SPA web application to enable zero-dependency W3C Web Push (RFC 8291/8292
 * VAPID) with open-redirect & subpath confinement protection, automatic
 * `self.registration.scope` defaults and Window-client isolation (with optional
 * `DEFAULT_EXCLUDE_SCOPE_PATHS` / `self.ABETA_PUSH_EXCLUDE_SCOPES` for root SWs sharing
 * an origin with subpath apps), foreground tab delivery, notification actions (`payload.actions`
 * + `event.action`), badge updates, scope-tagged Window-client receipt/rotation relay
 * (`ABETA_PUSH_RECEIPT`, `ABETA_PUSH_SUBSCRIPTION_ROTATED`), and scope-partitioned IndexedDB
 * (`abeta_push_meta`) fallback (`apiBaseUrl` / `apiOrigin` + `vapidPublicKey`) when no tab is open.
 */

/* global self, navigator, URL, indexedDB, fetch, atob, setTimeout, clearTimeout, AbortSignal */

const FOREGROUND_MSG_TYPE = 'ABETA_PUSH_FOREGROUND';
const RECEIPT_MSG_TYPE = 'ABETA_PUSH_RECEIPT';
const SUBSCRIPTION_ROTATED_MSG_TYPE = 'ABETA_PUSH_SUBSCRIPTION_ROTATED';
const PUSH_SENTINEL_ORIGIN = 'https://abeta.invalid';
const META_DB_NAME = 'abeta_push_meta';
const META_STORE_NAME = 'meta';
const LEGACY_META_RECORD_KEY = 'device';
const META_RECORD_KEY_PREFIX = 'device:';
const SENTINEL_DEVICE_ID = 'sw';
const META_IDB_TIMEOUT_MS = 1_500;
const RECEIPT_FETCH_TIMEOUT_MS = 4_000;
const RECEIPT_PATH = '/api/v1/push/receipts';
const DEVICE_SYNC_PATH = '/api/v1/push/devices';
const FORBIDDEN_ACTION_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// Optional subpath prefixes excluded from root '/' SW Window-client matching (e.g. ['/admin/']).
// Consumers can also set `self.ABETA_PUSH_EXCLUDE_SCOPES = ['/admin/']` before loading this script.
const DEFAULT_EXCLUDE_SCOPE_PATHS = [];
// Set `false` (or `self.ABETA_PUSH_INCLUDE_UNCONTROLLED = false`) to match only controlled clients.
const DEFAULT_INCLUDE_UNCONTROLLED = true;

function getIncludeUncontrolled() {
  return typeof self.ABETA_PUSH_INCLUDE_UNCONTROLLED === 'boolean'
    ? self.ABETA_PUSH_INCLUDE_UNCONTROLLED
    : DEFAULT_INCLUDE_UNCONTROLLED;
}

function hasControlChars(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

function isLoopbackHost(hostname) {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]' || lower === '::1';
}

function stripTrailingSlashes(value) {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  return value.slice(0, end);
}

function normalizeRelativePath(trimmed) {
  if (trimmed.startsWith('//')) return null;
  try {
    const parsed = new URL(trimmed, PUSH_SENTINEL_ORIGIN);
    if (parsed.origin !== PUSH_SENTINEL_ORIGIN) return null;
    const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    return normalized.startsWith('/') && !normalized.startsWith('//') ? normalized : null;
  } catch {
    return null;
  }
}

function extractScopePathname(trimmed) {
  try {
    if (trimmed.startsWith('/')) {
      const parsed = new URL(trimmed, PUSH_SENTINEL_ORIGIN);
      return parsed.origin === PUSH_SENTINEL_ORIGIN ? parsed.pathname : null;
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

function resolveScopeBasePath(scope) {
  if (typeof scope !== 'string' || hasControlChars(scope)) {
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

function getScopePath() {
  return resolveScopeBasePath(self.registration?.scope);
}

function getExcludedScopePaths() {
  const runtimeExcludes = Array.isArray(self.ABETA_PUSH_EXCLUDE_SCOPES)
    ? self.ABETA_PUSH_EXCLUDE_SCOPES
    : [];
  const combined = [...DEFAULT_EXCLUDE_SCOPE_PATHS, ...runtimeExcludes];
  const excluded = new Set();
  for (const entry of combined) {
    const normalized = resolveScopeBasePath(entry);
    if (normalized !== '/') {
      excluded.add(normalized);
    }
  }
  return [...excluded];
}

function isPathnameWithinPrefix(pathname, prefixPath) {
  const normalizedPrefix = prefixPath.endsWith('/') ? prefixPath : `${prefixPath}/`;
  const prefixNoSlash = normalizedPrefix.slice(0, -1);
  return pathname === prefixNoSlash || pathname.startsWith(normalizedPrefix);
}

function isUrlWithinScopePath(rawUrl, scopePath, excludedScopes = []) {
  if (!rawUrl || typeof rawUrl !== 'string' || hasControlChars(rawUrl)) return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.includes('\\') || trimmed.startsWith('//')) return false;
  const pathname = extractScopePathname(trimmed);
  if (!pathname || !pathname.startsWith('/') || pathname.startsWith('//')) return false;
  if (scopePath && scopePath !== '/' && !isPathnameWithinPrefix(pathname, scopePath)) {
    return false;
  }
  for (const excluded of excludedScopes) {
    if (excluded && excluded !== '/' && isPathnameWithinPrefix(pathname, excluded)) {
      return false;
    }
  }
  return true;
}

function confineClickPath(candidate, fallbackPath, scopePath) {
  if (!scopePath || scopePath === '/') return candidate;
  return isUrlWithinScopePath(candidate, scopePath) ? candidate : fallbackPath;
}

function sanitizeClickPath(raw, fallbackPath = getScopePath(), scopePath = getScopePath()) {
  if (!raw || typeof raw !== 'string' || hasControlChars(raw)) {
    return fallbackPath;
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('\\')) {
    return fallbackPath;
  }
  if (trimmed.startsWith('/')) {
    const normalized = normalizeRelativePath(trimmed);
    return normalized ? confineClickPath(normalized, fallbackPath, scopePath) : fallbackPath;
  }
  const selfOrigin =
    self.location?.origin && self.location.origin !== 'null' ? self.location.origin : '';
  if (!selfOrigin) return fallbackPath;
  try {
    const parsed = new URL(trimmed);
    const originUrl = new URL(selfOrigin);
    if (
      parsed.username ||
      parsed.password ||
      parsed.origin !== originUrl.origin ||
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
    ) {
      return fallbackPath;
    }
    const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    if (!normalized.startsWith('/') || normalized.startsWith('//')) {
      return fallbackPath;
    }
    return confineClickPath(normalized, fallbackPath, scopePath);
  } catch {
    return fallbackPath;
  }
}

const HTTP_HIERARCHICAL_PREFIX_RE = /^https?:\/\//i;
const IPV6_HOST_RE = /^\[[0-9a-f:.]+\]$/;
const HOST_LABEL_RE = /^[a-z0-9-]+$/i;
const DIGITS_ONLY_RE = /^\d+$/;

function findAuthorityEnd(value, start) {
  for (let i = start; i < value.length; i += 1) {
    const ch = value.charCodeAt(i);
    if (ch === 47 || ch === 63 || ch === 35) {
      return i;
    }
  }
  return value.length;
}

function hasValidRawPort(portText) {
  if (!portText || !DIGITS_ONLY_RE.test(portText)) return false;
  const portNum = Number(portText);
  return Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535;
}

function hasValidRawAuthority(authority) {
  if (!authority || authority.includes('@')) return false;
  if (authority.startsWith('[')) {
    const closeBracket = authority.indexOf(']');
    if (closeBracket === -1) return false;
    const rest = authority.slice(closeBracket + 1);
    if (!rest) return true;
    return rest.startsWith(':') && hasValidRawPort(rest.slice(1));
  }
  const colonIdx = authority.indexOf(':');
  if (colonIdx === -1) return true;
  if (colonIdx === 0 || authority.indexOf(':', colonIdx + 1) !== -1) return false;
  return hasValidRawPort(authority.slice(colonIdx + 1));
}

function isValidHostname(hostname) {
  if (!hostname || hostname.length > 253) return false;
  if (hostname.startsWith('[')) {
    return IPV6_HOST_RE.test(hostname);
  }
  if (hostname.startsWith('.') || hostname.endsWith('.') || hostname.includes('..')) {
    return false;
  }
  for (const label of hostname.split('.')) {
    if (
      !label ||
      label.length > 63 ||
      label.startsWith('-') ||
      label.endsWith('-') ||
      !HOST_LABEL_RE.test(label)
    ) {
      return false;
    }
  }
  return true;
}

function validateSafeHttpsUrl(raw) {
  if (typeof raw !== 'string' || hasControlChars(raw)) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('\\')) return undefined;
  const schemeMatch = HTTP_HIERARCHICAL_PREFIX_RE.exec(trimmed);
  if (!schemeMatch) return undefined;
  const start = schemeMatch[0].length;
  const authority = trimmed.slice(start, findAuthorityEnd(trimmed, start));
  if (!hasValidRawAuthority(authority)) return undefined;
  try {
    const parsed = new URL(trimmed);
    const allowedProtocol =
      parsed.protocol === 'https:' ||
      (parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname));
    if (
      !allowedProtocol ||
      parsed.username ||
      parsed.password ||
      parsed.port === '0' ||
      parsed.origin === 'null' ||
      !isValidHostname(parsed.hostname)
    ) {
      return undefined;
    }
    return parsed.href;
  } catch {
    return undefined;
  }
}

function normalizeApiOrigin(raw) {
  const safeHref = validateSafeHttpsUrl(raw);
  if (!safeHref) return undefined;
  try {
    const origin = new URL(safeHref).origin;
    return origin && origin !== 'null' ? origin : undefined;
  } catch {
    return undefined;
  }
}

function normalizeApiBaseUrl(raw) {
  if (typeof raw !== 'string' || hasControlChars(raw)) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('\\') || trimmed.includes('?') || trimmed.includes('#')) {
    return undefined;
  }
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) return undefined;
    const pathname = extractScopePathname(trimmed);
    if (!pathname || !pathname.startsWith('/') || pathname.startsWith('//')) return undefined;
    const clean = stripTrailingSlashes(pathname);
    return clean.length > 0 ? clean : undefined;
  }
  const safeHref = validateSafeHttpsUrl(trimmed);
  if (!safeHref) return undefined;
  try {
    const parsed = new URL(safeHref);
    if (parsed.search || parsed.hash || parsed.pathname.startsWith('//')) return undefined;
    return `${parsed.origin}${stripTrailingSlashes(parsed.pathname)}`;
  } catch {
    return undefined;
  }
}

const SVG_ASSET_EXT_RE = /\.svgz?[\s.]*$/i;
const ASSET_FORMAT_CHAR_RE = /[\p{Cf}\u2028\u2029]/u;
const ASSET_SEGMENT_DELIM_RE = /[;?#]/;
const MAX_ASSET_DECODE_PASSES = 4;

function isHexDigit(code) {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 70) ||
    (code >= 97 && code <= 102)
  );
}

function isPercentByteAt(value, idx) {
  return (
    idx + 2 < value.length &&
    value.charCodeAt(idx) === 37 &&
    isHexDigit(value.charCodeAt(idx + 1)) &&
    isHexDigit(value.charCodeAt(idx + 2))
  );
}

function hasUnsafeAssetQueryOrFragmentChars(value) {
  return hasControlChars(value) || ASSET_FORMAT_CHAR_RE.test(value);
}

function hasUnsafeAssetChars(value) {
  return hasUnsafeAssetQueryOrFragmentChars(value) || value.includes('\\');
}

function stripMatrixParams(segment) {
  const delimIdx = segment.search(ASSET_SEGMENT_DELIM_RE);
  return (delimIdx === -1 ? segment : segment.slice(0, delimIdx)).trim();
}

function tryDecodeUri(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function decodeLeadingPercentSeq(run, start) {
  for (let len = Math.min(12, run.length - start); len >= 3; len -= 3) {
    const decoded = tryDecodeUri(run.slice(start, start + len));
    if (decoded !== null) {
      return [decoded, len];
    }
  }
  return [run.slice(start, start + 3), 3];
}

function decodePercentRun(run) {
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

function decodeValidPercentRuns(value) {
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

function extractRawAssetPathname(raw, isRelative) {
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

function isDisallowedAssetPathname(pathname) {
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

function checkDecodedAssetPart(value, isDisallowed) {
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

function isDisallowedRawSegmentCandidate(candidate) {
  const trimmed = candidate.trim();
  if (!trimmed) return false;
  const base = stripMatrixParams(trimmed);
  return base === '..' || SVG_ASSET_EXT_RE.test(base) || SVG_ASSET_EXT_RE.test(trimmed);
}

function hasSafeRawAssetSegments(pathname) {
  for (const rawSegment of pathname.split('/')) {
    if (!rawSegment) continue;
    if (!checkDecodedAssetPart(rawSegment, isDisallowedRawSegmentCandidate)) {
      return false;
    }
  }
  return true;
}

function isSafeRasterAssetPathname(pathname) {
  return (
    checkDecodedAssetPart(pathname, isDisallowedAssetPathname) &&
    hasSafeRawAssetSegments(pathname)
  );
}

function isSafeAssetQueryOrFragment(part) {
  return !part || checkDecodedAssetPart(part, hasUnsafeAssetQueryOrFragmentChars);
}

function sanitizeSingleAssetUrl(raw) {
  if (typeof raw !== 'string' || !raw || hasUnsafeAssetChars(raw) || /\s/.test(raw)) {
    return undefined;
  }
  const isRelative = raw.startsWith('/');
  const rawPathname = extractRawAssetPathname(raw, isRelative);
  if (!rawPathname || !isSafeRasterAssetPathname(rawPathname)) return undefined;
  const candidate = isRelative ? normalizeRelativePath(raw) : validateSafeHttpsUrl(raw);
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

function sanitizeAssetUrl(raw, fallback) {
  return sanitizeSingleAssetUrl(raw) ?? sanitizeSingleAssetUrl(fallback);
}

function hasExactOrigin(url, origin) {
  if (!origin || origin === 'null' || !url || typeof url !== 'string' || hasControlChars(url)) {
    return false;
  }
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

function urlBase64ToUint8Array(base64String) {
  const trimmed = base64String.trim();
  if (!trimmed || !/^[A-Za-z0-9_-]+={0,2}$/.test(trimmed)) {
    throw new Error('Invalid base64url VAPID key.');
  }
  const padding = '='.repeat((4 - (trimmed.length % 4)) % 4);
  const base64 = (trimmed + padding).replaceAll('-', '+').replaceAll('_', '/');
  const raw = atob(base64);
  return Uint8Array.from(raw, (ch) => ch.charCodeAt(0));
}

function safeCloseDb(db) {
  if (!db) return;
  try {
    db.close();
  } catch {
    // Ignore close errors
  }
}

function parseMetaRecord(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.deviceId !== 'string') {
    return null;
  }
  const deviceId = hasControlChars(raw.deviceId) ? '' : raw.deviceId.trim();
  if (!deviceId || deviceId === SENTINEL_DEVICE_ID) {
    return null;
  }
  const vapidKey =
    typeof raw.vapidPublicKey === 'string' && !hasControlChars(raw.vapidPublicKey)
      ? raw.vapidPublicKey.trim() || undefined
      : undefined;
  const apiBaseUrl = normalizeApiBaseUrl(raw.apiBaseUrl);
  const apiOrigin =
    normalizeApiOrigin(raw.apiOrigin) || (apiBaseUrl ? normalizeApiOrigin(apiBaseUrl) : undefined);
  return {
    deviceId,
    platform: typeof raw.platform === 'string' ? raw.platform : 'web_desktop',
    vapidPublicKey: vapidKey,
    apiOrigin,
    apiBaseUrl,
  };
}

function readPushDeviceMeta(scopePath = getScopePath()) {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  const normalizedScope = resolveScopeBasePath(scopePath);
  const primaryKey = `${META_RECORD_KEY_PREFIX}${normalizedScope}`;
  return new Promise((resolve) => {
    let settled = false;
    let db = null;
    let openReq = null;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (openReq) {
        const pending = openReq;
        pending.onerror = null;
        pending.onblocked = null;
        pending.onsuccess = () => safeCloseDb(pending.result);
      }
      safeCloseDb(db);
      db = null;
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), META_IDB_TIMEOUT_MS);
    try {
      openReq = indexedDB.open(META_DB_NAME, 1);
      openReq.onupgradeneeded = () => {
        const upgradeDb = openReq.result;
        if (!upgradeDb.objectStoreNames.contains(META_STORE_NAME)) {
          upgradeDb.createObjectStore(META_STORE_NAME);
        }
      };
      openReq.onerror = () => finish(null);
      openReq.onblocked = () => finish(null);
      openReq.onsuccess = () => {
        if (settled) {
          safeCloseDb(openReq.result);
          return;
        }
        db = openReq.result;
        try {
          const tx = db.transaction(META_STORE_NAME, 'readonly');
          const store = tx.objectStore(META_STORE_NAME);
          const req = store.get(primaryKey);
          req.onsuccess = () => {
            if (req.result !== undefined || normalizedScope !== '/') {
              finish(parseMetaRecord(req.result));
              return;
            }
            const legacyReq = store.get(LEGACY_META_RECORD_KEY);
            legacyReq.onsuccess = () => finish(parseMetaRecord(legacyReq.result));
            legacyReq.onerror = () => finish(null);
          };
          req.onerror = () => finish(null);
          tx.onerror = () => finish(null);
          tx.onabort = () => finish(null);
        } catch {
          finish(null);
        }
      };
    } catch {
      finish(null);
    }
  });
}

function rankSameOriginWindowClients(windowClients, scopePath = getScopePath()) {
  const rawOrigin =
    self.location && typeof self.location.origin === 'string' ? self.location.origin : '';
  if (!rawOrigin || rawOrigin === 'null') return [];
  const excludedScopes = getExcludedScopePaths();
  const pool = windowClients.filter(
    (c) =>
      hasExactOrigin(c.url, rawOrigin) &&
      isUrlWithinScopePath(c.url, scopePath, excludedScopes),
  );
  return [...pool].sort((a, b) => {
    const scoreA = (a.focused ? 2 : 0) + (a.visibilityState === 'visible' ? 1 : 0);
    const scoreB = (b.focused ? 2 : 0) + (b.visibilityState === 'visible' ? 1 : 0);
    return scoreB - scoreA;
  });
}

function relayToPrimaryWindowClient(windowClients, message, scopePath = getScopePath()) {
  for (const client of rankSameOriginWindowClients(windowClients, scopePath)) {
    try {
      client.postMessage(message);
      return true;
    } catch {
      // Try next open window client
    }
  }
  return false;
}

function createBoundedReceiptSignal() {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    try {
      return AbortSignal.timeout(RECEIPT_FETCH_TIMEOUT_MS);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function resolveApiEndpoint(meta, defaultPath) {
  const base = meta?.apiBaseUrl || meta?.apiOrigin;
  return base ? `${base}${defaultPath}` : undefined;
}

function deliverOrRelayReceipt(windowClients, meta, eventId, status, scopePath = getScopePath()) {
  if (!eventId) return Promise.resolve();
  const receipt = {
    event_id: eventId,
    ...(meta?.deviceId ? { device_id: meta.deviceId } : {}),
    status,
    timestamp_epoch_ms: Date.now(),
  };
  if (
    relayToPrimaryWindowClient(
      windowClients,
      { type: RECEIPT_MSG_TYPE, scopePath, receipt },
      scopePath,
    )
  ) {
    return Promise.resolve();
  }
  const endpoint = resolveApiEndpoint(meta, RECEIPT_PATH);
  if (!endpoint || typeof fetch !== 'function') {
    return Promise.resolve();
  }
  const signal = createBoundedReceiptSignal();
  return fetch(endpoint, {
    method: 'POST',
    keepalive: true,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(receipt),
    ...(signal ? { signal } : {}),
  })
    .then(() => undefined)
    .catch(() => undefined);
}

function isPlainRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readOwnProp(record, key) {
  if (
    !record ||
    FORBIDDEN_ACTION_KEYS.has(key) ||
    !Object.prototype.hasOwnProperty.call(record, key)
  ) {
    return undefined;
  }
  return Object.getOwnPropertyDescriptor(record, key)?.value;
}

function readStringProp(record, key) {
  const val = readOwnProp(record, key);
  return typeof val === 'string' ? val : undefined;
}

const VALID_PRIORITIES = new Set(['LOW', 'NORMAL', 'HIGH', 'CRITICAL']);

function readNonEmptyStringProp(record, key, trimResult = false) {
  const val = readStringProp(record, key);
  if (val === undefined) return undefined;
  const trimmed = val.trim();
  if (trimmed.length === 0) return undefined;
  return trimResult ? trimmed : val;
}

function pickFirstSafeAsset(candidates) {
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const safe = sanitizeSingleAssetUrl(candidate);
    if (safe) return safe;
  }
  return undefined;
}

function pickFirstSafeClick(candidates, scopePath) {
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const safe = sanitizeClickPath(candidate, '', scopePath);
    if (safe) return safe;
  }
  return undefined;
}

function parseSingleBadgeCount(candidate) {
  if (typeof candidate === 'number') {
    return Number.isFinite(candidate) && candidate >= 0 ? Math.floor(candidate) : undefined;
  }
  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    if (!DIGITS_ONLY_RE.test(trimmed)) return undefined;
    const parsed = Number.parseInt(trimmed, 10);
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
  }
  return undefined;
}

function parseBadgeCount(candidates) {
  for (const candidate of candidates) {
    const parsed = parseSingleBadgeCount(candidate);
    if (parsed !== undefined) return parsed;
  }
  return undefined;
}

function parseStringDataRecord(data) {
  if (!data) return undefined;
  const entries = [];
  for (const [key, value] of Object.entries(data)) {
    if (!FORBIDDEN_ACTION_KEYS.has(key) && typeof value === 'string') {
      entries.push([key, value]);
    }
  }
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

function parsePositiveInt(candidates) {
  for (const candidate of candidates) {
    const parsed = parseSingleBadgeCount(candidate);
    if (parsed !== undefined && parsed >= 1) return parsed;
  }
  return undefined;
}

function parsePriorityValue(candidates) {
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && VALID_PRIORITIES.has(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function parseActionsValue(sources, dataActions) {
  for (const candidate of sources) {
    if (Array.isArray(candidate)) return candidate;
  }
  if (typeof dataActions === 'string' && dataActions.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(dataActions);
      return Array.isArray(parsed) ? parsed : undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

const RECOGNIZED_DATA_KEYS = [
  'title',
  'body',
  'notificationId',
  'event_id',
  'clickPath',
  'click_path',
];

function hasRecognizedFields(record) {
  return record !== undefined && RECOGNIZED_DATA_KEYS.some((k) => typeof readOwnProp(record, k) === 'string');
}

function pickFirstString(sources, nonEmpty, trimResult = false) {
  for (const [record, key] of sources) {
    const val = nonEmpty
      ? readNonEmptyStringProp(record, key, trimResult)
      : readStringProp(record, key);
    if (val !== undefined) return val;
  }
  return undefined;
}

function resolveFcmOptions(record) {
  if (!record) return undefined;
  const camel = readOwnProp(record, 'fcmOptions');
  if (isPlainRecord(camel)) return camel;
  const snake = readOwnProp(record, 'fcm_options');
  return isPlainRecord(snake) ? snake : undefined;
}

function extractEnvelopeSections(parsed) {
  const rawWebpush = readOwnProp(parsed, 'webpush');
  const webpush = isPlainRecord(rawWebpush) ? rawWebpush : undefined;
  const rawWpNotif = readOwnProp(webpush, 'notification');
  const webpushNotification = isPlainRecord(rawWpNotif) ? rawWpNotif : undefined;
  const webpushFcmOptions = resolveFcmOptions(webpush);
  const rawNotification = readOwnProp(parsed, 'notification');
  const notification = isPlainRecord(rawNotification) ? rawNotification : undefined;
  const rawData = readOwnProp(parsed, 'data');
  const data = isPlainRecord(rawData) ? rawData : undefined;
  const fcmOptions = resolveFcmOptions(parsed);
  if (
    !hasRecognizedFields(parsed) &&
    !webpushNotification &&
    !webpushFcmOptions &&
    !notification &&
    !fcmOptions &&
    !hasRecognizedFields(data)
  ) {
    return null;
  }
  return { raw: parsed, webpushNotification, notification, data, webpushFcmOptions, fcmOptions };
}

function assignDefinedProps(target, entries) {
  for (const [key, value] of Object.entries(entries)) {
    if (value !== undefined) {
      Object.defineProperty(target, key, {
        value,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
  }
  return target;
}

function extractSwEnvelopeMetadata(sections) {
  const { raw, webpushNotification, notification, data } = sections;
  return {
    v: parsePositiveInt([readOwnProp(raw, 'v'), readOwnProp(data, 'v')]),
    notificationId: pickFirstString([[raw, 'notificationId'], [data, 'notificationId']], true, true),
    event_id: pickFirstString([[raw, 'event_id'], [data, 'event_id']], true, true),
    category: pickFirstString([[raw, 'category'], [data, 'category']], true, true),
    priority: parsePriorityValue([readOwnProp(raw, 'priority'), readOwnProp(data, 'priority')]),
    tag: pickFirstString(
      [[raw, 'tag'], [webpushNotification, 'tag'], [notification, 'tag'], [data, 'tag']],
      true,
      true,
    ),
    receiptToken: pickFirstString(
      [[raw, 'receiptToken'], [raw, 'receipt_token'], [data, 'receiptToken'], [data, 'receipt_token']],
      true,
      true,
    ),
    sentAt: pickFirstString(
      [[raw, 'sentAt'], [raw, 'sent_at'], [data, 'sentAt'], [data, 'sent_at']],
      true,
      true,
    ),
    badgeCount: parseBadgeCount([
      readOwnProp(raw, 'badgeCount'),
      readOwnProp(raw, 'badge_count'),
      readOwnProp(data, 'badgeCount'),
      readOwnProp(data, 'badge_count'),
    ]),
    actions: parseActionsValue(
      [
        readOwnProp(raw, 'actions'),
        readOwnProp(webpushNotification, 'actions'),
        readOwnProp(notification, 'actions'),
      ],
      readOwnProp(data, 'actions'),
    ),
    data: parseStringDataRecord(data),
  };
}

function extractSwEnvelopeMedia(sections, scopePath) {
  const { raw, webpushNotification, notification, data, webpushFcmOptions, fcmOptions } = sections;
  return {
    iconUrl: pickFirstSafeAsset([
      readOwnProp(raw, 'iconUrl'),
      readOwnProp(webpushNotification, 'icon'),
      readOwnProp(notification, 'icon'),
      readOwnProp(data, 'iconUrl'),
      readOwnProp(data, 'icon_url'),
      readOwnProp(data, 'icon'),
    ]),
    badgeUrl: pickFirstSafeAsset([
      readOwnProp(raw, 'badgeUrl'),
      readOwnProp(webpushNotification, 'badge'),
      readOwnProp(notification, 'badge'),
      readOwnProp(data, 'badgeUrl'),
      readOwnProp(data, 'badge_url'),
      readOwnProp(data, 'badge'),
    ]),
    imageUrl: pickFirstSafeAsset([
      readOwnProp(raw, 'imageUrl'),
      readOwnProp(webpushNotification, 'image'),
      readOwnProp(notification, 'image'),
      readOwnProp(data, 'imageUrl'),
      readOwnProp(data, 'image_url'),
      readOwnProp(data, 'image'),
    ]),
    clickPath: pickFirstSafeClick(
      [
        readOwnProp(raw, 'clickPath'),
        readOwnProp(raw, 'click_path'),
        readOwnProp(data, 'clickPath'),
        readOwnProp(data, 'click_path'),
        readOwnProp(webpushFcmOptions, 'link'),
        readOwnProp(fcmOptions, 'link'),
        readOwnProp(webpushNotification, 'click_action'),
        readOwnProp(notification, 'click_action'),
      ],
      scopePath,
    ),
  };
}

function normalizeSwEnvelope(sections, scopePath) {
  const { raw, webpushNotification, notification, data } = sections;
  const title =
    pickFirstString(
      [[raw, 'title'], [webpushNotification, 'title'], [notification, 'title'], [data, 'title']],
      true,
    ) || 'New Notification';
  const body =
    pickFirstString(
      [[raw, 'body'], [webpushNotification, 'body'], [notification, 'body'], [data, 'body']],
      false,
    ) ?? '';

  const payload = { title, body };
  assignDefinedProps(payload, extractSwEnvelopeMetadata(sections));
  assignDefinedProps(payload, extractSwEnvelopeMedia(sections, scopePath));
  return payload;
}

function parsePushEventPayload(event, scopePath = getScopePath()) {
  if (!event.data) return { title: 'New Notification', body: '' };
  try {
    const parsed = event.data.json();
    if (isPlainRecord(parsed)) {
      const sections = extractEnvelopeSections(parsed);
      if (sections) {
        return normalizeSwEnvelope(sections, scopePath);
      }
    }
  } catch {
    // Fallback to plain text payload below
  }
  try {
    return { title: 'New Notification', body: event.data.text() || '' };
  } catch {
    return { title: 'New Notification', body: '' };
  }
}

function parseNotificationAction(act, defaultClickPath) {
  if (!act || typeof act !== 'object') return null;
  const actionKey = typeof act.action === 'string' ? act.action.trim() : '';
  const title = typeof act.title === 'string' ? act.title.trim() : '';
  if (!actionKey || !title || FORBIDDEN_ACTION_KEYS.has(actionKey)) return null;
  let rawPath = defaultClickPath;
  if (typeof act.clickPath === 'string') {
    rawPath = act.clickPath;
  } else if (typeof act.click_path === 'string') {
    rawPath = act.click_path;
  }
  return { actionKey, title, rawPath };
}

function buildNotificationActions(rawActions, defaultClickPath, scopePath) {
  const actionMap = {};
  const swActions = [];
  if (!Array.isArray(rawActions)) {
    return { actionMap, swActions };
  }
  for (const act of rawActions) {
    if (swActions.length >= 2) break;
    const parsed = parseNotificationAction(act, defaultClickPath);
    if (!parsed) continue;
    const safePath = sanitizeClickPath(parsed.rawPath, scopePath, scopePath);
    Object.defineProperty(actionMap, parsed.actionKey, {
      value: safePath,
      enumerable: true,
      configurable: true,
      writable: true,
    });
    swActions.push({ action: parsed.actionKey, title: parsed.title });
  }
  return { actionMap, swActions };
}

function buildForegroundActions(swActions, actionMap, fallbackClickPath) {
  return swActions.map((act) => {
    const desc = Object.getOwnPropertyDescriptor(actionMap, act.action);
    const safeClickPath = typeof desc?.value === 'string' ? desc.value : fallbackClickPath;
    return {
      action: act.action,
      title: act.title,
      clickPath: safeClickPath,
    };
  });
}

function buildForegroundPayload(payload, clickPath, swActions, actionMap) {
  const rest = { ...payload };
  delete rest.iconUrl;
  delete rest.badgeUrl;
  delete rest.imageUrl;
  delete rest.click_path;
  delete rest.actions;
  const iconUrl = sanitizeSingleAssetUrl(payload.iconUrl);
  const badgeUrl = sanitizeSingleAssetUrl(payload.badgeUrl);
  const imageUrl = sanitizeSingleAssetUrl(payload.imageUrl);
  const actions = buildForegroundActions(swActions, actionMap, clickPath);
  return {
    ...rest,
    clickPath,
    ...(iconUrl ? { iconUrl } : {}),
    ...(badgeUrl ? { badgeUrl } : {}),
    ...(imageUrl ? { imageUrl } : {}),
    ...(actions.length > 0 ? { actions } : {}),
  };
}

self.addEventListener('push', (event) => {
  const scopePath = getScopePath();
  const defaultIconUrl = `${scopePath}icons/icon-192.png`;
  const defaultBadgeUrl = `${scopePath}icons/badge-72.png`;
  const payload = parsePushEventPayload(event, scopePath);
  const clickPath = sanitizeClickPath(
    payload.clickPath || payload.click_path,
    scopePath,
    scopePath,
  );
  const eventId = payload.notificationId || payload.event_id;
  const { actionMap, swActions } = buildNotificationActions(
    payload.actions,
    clickPath,
    scopePath,
  );
  const foregroundPayload = buildForegroundPayload(payload, clickPath, swActions, actionMap);
  const icon = sanitizeAssetUrl(payload.iconUrl, defaultIconUrl);
  const badge = sanitizeAssetUrl(payload.badgeUrl, defaultBadgeUrl);
  const image = sanitizeSingleAssetUrl(payload.imageUrl);

  event.waitUntil(
    (async () => {
      const [windowClients, meta] = await Promise.all([
        self.clients.matchAll({ type: 'window', includeUncontrolled: getIncludeUncontrolled() }),
        readPushDeviceMeta(scopePath),
      ]);
      for (const client of rankSameOriginWindowClients(windowClients, scopePath)) {
        try {
          client.postMessage({
            type: FOREGROUND_MSG_TYPE,
            scopePath,
            payload: foregroundPayload,
          });
        } catch {
          // Ignore closed window client
        }
      }
      if (typeof payload.badgeCount === 'number' && navigator.setAppBadge) {
        await navigator.setAppBadge(payload.badgeCount).catch(() => undefined);
      }
      await Promise.all([
        self.registration.showNotification(payload.title || 'New Notification', {
          body: payload.body || '',
          ...(icon ? { icon } : {}),
          ...(badge ? { badge } : {}),
          ...(image ? { image } : {}),
          ...(payload.tag ? { tag: payload.tag } : {}),
          data: {
            clickPath,
            actionMap,
            ...(eventId ? { eventId } : {}),
            ...(payload.category ? { category: payload.category } : {}),
          },
          ...(swActions.length > 0 ? { actions: swActions } : {}),
        }),
        deliverOrRelayReceipt(windowClients, meta, eventId, 'delivered', scopePath),
      ]);
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const scopePath = getScopePath();
  const data = event.notification.data || {};
  const actionMap = data.actionMap && typeof data.actionMap === 'object' ? data.actionMap : {};
  const actionDesc =
    event.action && !FORBIDDEN_ACTION_KEYS.has(event.action)
      ? Object.getOwnPropertyDescriptor(actionMap, event.action)
      : undefined;
  const selectedRaw =
    typeof actionDesc?.value === 'string' && actionDesc.value
      ? actionDesc.value
      : data.clickPath;
  const targetPath = sanitizeClickPath(selectedRaw, scopePath, scopePath);
  const origin =
    self.location?.origin && self.location.origin !== 'null' ? self.location.origin : '';
  const targetUrl = origin ? `${origin}${targetPath}` : targetPath;
  const eventId = data.eventId;

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: getIncludeUncontrolled(),
      });

      const focusOrOpen = async () => {
        for (const client of rankSameOriginWindowClients(windowClients, scopePath)) {
          try {
            await client.focus();
          } catch {
            continue;
          }
          if (client.navigate && client.url !== targetUrl) {
            await client.navigate(targetUrl).catch(() => undefined);
          }
          return;
        }
        await self.clients.openWindow(targetUrl);
      };

      const receiptWork = async () => {
        if (!eventId) return;
        const meta = await readPushDeviceMeta(scopePath);
        await deliverOrRelayReceipt(windowClients, meta, eventId, 'clicked', scopePath);
      };

      await Promise.all([focusOrOpen(), receiptWork()]);
    })(),
  );
});

async function resolveNextSwSubscription(event, meta) {
  if (event.newSubscription) return event.newSubscription;
  if (!self.registration?.pushManager) return null;
  try {
    const applicationServerKey =
      event.oldSubscription?.options?.applicationServerKey ||
      (meta?.vapidPublicKey ? urlBase64ToUint8Array(meta.vapidPublicKey) : undefined);
    if (!applicationServerKey) return null;
    return await self.registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    });
  } catch {
    return null;
  }
}

function extractValidatedRotatedSubscription(nextSub) {
  const endpoint = validateSafeHttpsUrl(nextSub.endpoint);
  if (!endpoint || !endpoint.startsWith('https://')) return null;
  const json = nextSub.toJSON();
  const keys = json.keys;
  if (!keys || typeof keys !== 'object') return null;
  const rawP256dh = Object.prototype.hasOwnProperty.call(keys, 'p256dh') ? keys.p256dh : undefined;
  const rawAuth = Object.prototype.hasOwnProperty.call(keys, 'auth') ? keys.auth : undefined;
  const p256dh =
    typeof rawP256dh === 'string' && !hasControlChars(rawP256dh) ? rawP256dh.trim() : '';
  const auth = typeof rawAuth === 'string' && !hasControlChars(rawAuth) ? rawAuth.trim() : '';
  if (!p256dh || !auth) return null;
  const hasValidExpiration =
    (typeof nextSub.expirationTime === 'number' && Number.isFinite(nextSub.expirationTime)) ||
    nextSub.expirationTime === null;
  return {
    endpoint,
    ...(hasValidExpiration ? { expirationTime: nextSub.expirationTime } : {}),
    keys: { p256dh, auth },
  };
}

self.addEventListener('pushsubscriptionchange', (event) => {
  const scopePath = getScopePath();
  event.waitUntil(
    (async () => {
      const [windowClients, meta] = await Promise.all([
        self.clients.matchAll({ type: 'window', includeUncontrolled: getIncludeUncontrolled() }),
        readPushDeviceMeta(scopePath),
      ]);
      const nextSub = await resolveNextSwSubscription(event, meta);
      if (!nextSub) return;
      const subscription = extractValidatedRotatedSubscription(nextSub);
      if (!subscription) return;

      const payload = {
        ...(meta?.deviceId ? { device_id: meta.deviceId } : {}),
        platform: meta?.platform || 'web_desktop',
        transport: 'web_vapid',
        subscription,
      };
      if (
        relayToPrimaryWindowClient(
          windowClients,
          { type: SUBSCRIPTION_ROTATED_MSG_TYPE, scopePath, ...payload },
          scopePath,
        )
      ) {
        return;
      }
      // Never issue a direct background PUT /devices without an authentic persisted deviceId
      const syncEndpoint = resolveApiEndpoint(meta, DEVICE_SYNC_PATH);
      if (!meta?.deviceId || !syncEndpoint || typeof fetch !== 'function') return;
      const signal = createBoundedReceiptSignal();
      await fetch(syncEndpoint, {
        method: 'PUT',
        keepalive: true,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        ...(signal ? { signal } : {}),
      }).catch(() => undefined);
    })(),
  );
});
