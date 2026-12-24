/**
 * Optional Firebase Cloud Messaging (FCM) background Service Worker template.
 * Copy to `public/firebase-messaging-sw.js` (or a subpath such as
 * `public/admin/firebase-messaging-sw.js`) ONLY if you opt into `@abeta.dev/push/fcm`.
 * Replace the placeholder Firebase config values with your project's public web config.
 *
 * Includes open-redirect & subpath confinement protection, icon/badge URL validation,
 * automatic `self.registration.scope` subpath defaults and Window-client isolation (with
 * optional `DEFAULT_EXCLUDE_SCOPE_PATHS` / `self.ABETA_PUSH_EXCLUDE_SCOPES` for root SWs
 * sharing an origin with subpath apps), scope-tagged Window-client receipt relay
 * (`ABETA_PUSH_RECEIPT`), and scope-partitioned IndexedDB (`abeta_push_meta`)
 * `apiBaseUrl` / `apiOrigin` fallback when no scoped same-origin Window client is open.
 */

/* global importScripts, firebase, self, URL, indexedDB, fetch, setTimeout, clearTimeout, AbortSignal */
importScripts('https://www.gstatic.com/firebasejs/11.0.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/11.0.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: 'REPLACE_WITH_FIREBASE_API_KEY',
  authDomain: 'REPLACE_WITH_FIREBASE_AUTH_DOMAIN',
  projectId: 'REPLACE_WITH_FIREBASE_PROJECT_ID',
  messagingSenderId: 'REPLACE_WITH_FIREBASE_SENDER_ID',
  appId: 'REPLACE_WITH_FIREBASE_APP_ID',
});

const messaging = firebase.messaging();
const RECEIPT_MSG_TYPE = 'ABETA_PUSH_RECEIPT';
const SENTINEL_ORIGIN = 'https://abeta.invalid';
const META_DB_NAME = 'abeta_push_meta';
const META_STORE_NAME = 'meta';
const LEGACY_META_RECORD_KEY = 'device';
const META_RECORD_KEY_PREFIX = 'device:';
const SENTINEL_DEVICE_ID = 'sw';
const META_IDB_TIMEOUT_MS = 1_500;
const RECEIPT_FETCH_TIMEOUT_MS = 4_000;
const RECEIPT_PATH = '/api/v1/push/receipts';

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
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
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

function getSelfOrigin() {
  return self.location &&
    typeof self.location.origin === 'string' &&
    self.location.origin.length > 0 &&
    self.location.origin !== 'null'
    ? self.location.origin
    : '';
}

function normalizeRelativePath(trimmed, fallback) {
  if (trimmed.startsWith('//')) return fallback;
  try {
    const parsed = new URL(trimmed, SENTINEL_ORIGIN);
    if (parsed.origin !== SENTINEL_ORIGIN) return fallback;
    const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    return normalized.startsWith('/') && !normalized.startsWith('//') ? normalized : fallback;
  } catch {
    return fallback;
  }
}

function cleanRawUrl(raw) {
  if (typeof raw !== 'string' || hasControlChars(raw)) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('\\')) return null;
  return trimmed;
}

function extractScopePathname(trimmed) {
  try {
    if (trimmed.startsWith('/')) {
      const parsed = new URL(trimmed, SENTINEL_ORIGIN);
      return parsed.origin === SENTINEL_ORIGIN ? parsed.pathname : null;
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
  const trimmed = cleanRawUrl(scope);
  if (!trimmed || trimmed.startsWith('//')) {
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
  const trimmed = cleanRawUrl(rawUrl);
  if (!trimmed || trimmed.startsWith('//')) return false;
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
  const trimmed = cleanRawUrl(raw);
  if (!trimmed) return undefined;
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

function sanitizeClickPath(rawPath, fallbackPath = getScopePath(), scopePath = getScopePath()) {
  const trimmed = cleanRawUrl(rawPath);
  if (!trimmed) return fallbackPath;
  if (trimmed.startsWith('/')) {
    const normalized = normalizeRelativePath(trimmed, null);
    return normalized ? confineClickPath(normalized, fallbackPath, scopePath) : fallbackPath;
  }
  const selfOrigin = getSelfOrigin();
  if (!selfOrigin) return fallbackPath;
  try {
    const parsed = new URL(trimmed);
    const originUrl = new URL(selfOrigin);
    const isHttp = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    if (
      parsed.username ||
      parsed.password ||
      !isHttp ||
      parsed.origin === 'null' ||
      parsed.origin !== originUrl.origin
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
  const candidate = isRelative ? normalizeRelativePath(raw, null) : validateSafeHttpsUrl(raw);
  if (!candidate) return undefined;
  try {
    const parsed = isRelative ? new URL(candidate, SENTINEL_ORIGIN) : new URL(candidate);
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

function sanitizeIconUrl(rawIcon, fallbackUrl) {
  return sanitizeSingleAssetUrl(rawIcon) ?? sanitizeSingleAssetUrl(fallbackUrl);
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
  const trimmed = cleanRawUrl(raw);
  if (!trimmed || trimmed.includes('?') || trimmed.includes('#')) return undefined;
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

function isSameOriginUrl(rawUrl, origin) {
  if (!origin || origin === 'null') return false;
  const trimmed = cleanRawUrl(rawUrl);
  if (!trimmed) return false;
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

function safeCloseDb(db) {
  if (!db) return;
  try {
    db.close();
  } catch {
    // Ignore close errors.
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
  const apiBaseUrl = normalizeApiBaseUrl(raw.apiBaseUrl);
  const apiOrigin =
    normalizeApiOrigin(raw.apiOrigin) || (apiBaseUrl ? normalizeApiOrigin(apiBaseUrl) : undefined);
  return {
    deviceId,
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
  const origin = getSelfOrigin();
  if (!origin) return [];
  const excludedScopes = getExcludedScopePaths();
  const pool = windowClients.filter(
    (c) =>
      isSameOriginUrl(c.url, origin) &&
      isUrlWithinScopePath(c.url, scopePath, excludedScopes),
  );
  return [...pool].sort((a, b) => {
    const scoreA = (a.focused ? 2 : 0) + (a.visibilityState === 'visible' ? 1 : 0);
    const scoreB = (b.focused ? 2 : 0) + (b.visibilityState === 'visible' ? 1 : 0);
    return scoreB - scoreA;
  });
}

function relayReceiptToWindowClient(windowClients, receipt, scopePath = getScopePath()) {
  for (const client of rankSameOriginWindowClients(windowClients, scopePath)) {
    if (typeof client.postMessage !== 'function') continue;
    try {
      client.postMessage({ type: RECEIPT_MSG_TYPE, scopePath, receipt });
      return true;
    } catch {
      // Try next open window client.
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

function deliverOrRelayReceipt(windowClients, meta, eventId, status, scopePath = getScopePath()) {
  if (!eventId) return Promise.resolve();
  const receipt = {
    event_id: eventId,
    ...(meta?.deviceId ? { device_id: meta.deviceId } : {}),
    status,
    timestamp_epoch_ms: Date.now(),
  };
  if (relayReceiptToWindowClient(windowClients, receipt, scopePath)) {
    return Promise.resolve();
  }
  const base = meta?.apiBaseUrl || meta?.apiOrigin;
  if (!base || typeof fetch !== 'function') {
    return Promise.resolve();
  }
  const signal = createBoundedReceiptSignal();
  return fetch(`${base}${RECEIPT_PATH}`, {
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

function pickFirstFcmString(candidates, nonEmpty, trimResult = false) {
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    if (!nonEmpty) return candidate;
    const trimmed = candidate.trim();
    if (trimmed.length > 0) return trimResult ? trimmed : candidate;
  }
  return undefined;
}

function pickFirstSafeFcmAsset(candidates, fallbackUrl) {
  for (const candidate of candidates) {
    const safe = sanitizeSingleAssetUrl(candidate);
    if (safe) return safe;
  }
  return sanitizeIconUrl(undefined, fallbackUrl);
}

function pickFirstSafeFcmClick(candidates, scopePath) {
  for (const candidate of candidates) {
    const safe = sanitizeClickPath(candidate, '', scopePath);
    if (safe) return safe;
  }
  return scopePath;
}

messaging.onBackgroundMessage((payload) => {
  const scopePath = getScopePath();
  const wpNotif = payload?.webpush?.notification;
  const notif = payload?.notification;
  const data = payload?.data;
  const wpOpts = payload?.webpush?.fcmOptions || payload?.webpush?.fcm_options;
  const fcmOpts = payload?.fcmOptions || payload?.fcm_options;

  const title =
    pickFirstFcmString([wpNotif?.title, notif?.title, data?.title], true) || 'New Notification';
  const body = pickFirstFcmString([wpNotif?.body, notif?.body, data?.body], false) || '';
  const clickPath = pickFirstSafeFcmClick(
    [
      data?.clickPath,
      data?.click_path,
      wpOpts?.link,
      fcmOpts?.link,
      wpNotif?.click_action,
      notif?.click_action,
    ],
    scopePath,
  );
  const icon = pickFirstSafeFcmAsset(
    [wpNotif?.icon, notif?.icon, data?.iconUrl, data?.icon_url, data?.icon],
    `${scopePath}icons/icon-192.png`,
  );
  const badge = pickFirstSafeFcmAsset(
    [wpNotif?.badge, notif?.badge, data?.badgeUrl, data?.badge_url, data?.badge],
    `${scopePath}icons/badge-72.png`,
  );
  const image = pickFirstSafeFcmAsset(
    [wpNotif?.image, notif?.image, data?.imageUrl, data?.image_url, data?.image],
    undefined,
  );
  const tag = pickFirstFcmString([wpNotif?.tag, notif?.tag, data?.tag], true, true);
  const eventId = pickFirstFcmString([data?.notificationId, data?.event_id], true, true);

  const showPromise = self.registration.showNotification(title, {
    body,
    ...(icon ? { icon } : {}),
    ...(badge ? { badge } : {}),
    ...(image ? { image } : {}),
    ...(tag ? { tag } : {}),
    data: { clickPath, ...(eventId ? { eventId } : {}) },
  });

  if (!eventId) {
    return showPromise;
  }

  const receiptPromise = (async () => {
    const windowClients =
      self.clients && typeof self.clients.matchAll === 'function'
        ? await self.clients
            .matchAll({ type: 'window', includeUncontrolled: getIncludeUncontrolled() })
            .catch(() => [])
        : [];
    const meta = await readPushDeviceMeta(scopePath);
    await deliverOrRelayReceipt(windowClients, meta, eventId, 'delivered', scopePath);
  })();

  return Promise.all([showPromise, receiptPromise]);
});

self.addEventListener('notificationclick', (event) => {
  event.notification?.close?.();
  const scopePath = getScopePath();
  const targetPath = sanitizeClickPath(event.notification?.data?.clickPath, scopePath, scopePath);
  const origin = getSelfOrigin();
  const targetUrl = origin ? `${origin}${targetPath}` : targetPath;
  const eventId = event.notification?.data?.eventId;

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
          if (typeof client.navigate === 'function' && client.url !== targetUrl) {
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
