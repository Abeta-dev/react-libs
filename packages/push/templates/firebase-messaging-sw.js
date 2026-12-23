/**
 * Optional Firebase Cloud Messaging (FCM) background Service Worker template.
 * Copy to `public/firebase-messaging-sw.js` (or a subpath such as
 * `public/admin/firebase-messaging-sw.js`) ONLY if you opt into `@abeta.dev/push/fcm`.
 * Replace the placeholder Firebase config values with your project's public web config.
 *
 * Includes open-redirect protection, icon/badge URL validation, automatic
 * `self.registration.scope` subpath defaults and Window-client isolation, Window-client
 * receipt relay (`ABETA_PUSH_RECEIPT`), and IndexedDB (`abeta_push_meta`) `apiOrigin`
 * fallback when no scoped same-origin Window client is open.
 */

/* global importScripts, firebase, self, URL, indexedDB, fetch, setTimeout, clearTimeout */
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
const META_RECORD_KEY = 'device';
const META_IDB_TIMEOUT_MS = 1_500;
const RECEIPT_PATH = '/api/v1/push/receipts';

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

function validateSafeHttpsUrl(raw) {
  const trimmed = cleanRawUrl(raw);
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    const allowedProtocol =
      parsed.protocol === 'https:' ||
      (parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname));
    if (!allowedProtocol || parsed.username || parsed.password || parsed.origin === 'null') {
      return undefined;
    }
    return parsed.href;
  } catch {
    return undefined;
  }
}

function sanitizeClickPath(rawPath, fallbackPath = getScopePath()) {
  const trimmed = cleanRawUrl(rawPath);
  if (!trimmed) return fallbackPath;
  if (trimmed.startsWith('/')) {
    return normalizeRelativePath(trimmed, fallbackPath);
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
    return normalized.startsWith('/') && !normalized.startsWith('//') ? normalized : fallbackPath;
  } catch {
    return fallbackPath;
  }
}

function sanitizeIconUrl(rawIcon, fallbackUrl) {
  const trimmed = cleanRawUrl(rawIcon);
  if (!trimmed) return fallbackUrl;
  if (trimmed.startsWith('/')) {
    return normalizeRelativePath(trimmed, fallbackUrl);
  }
  return validateSafeHttpsUrl(trimmed) || fallbackUrl;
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

function isSameOriginUrl(rawUrl, origin) {
  if (!origin || origin === 'null' || !rawUrl) return false;
  try {
    const parsedOrigin = new URL(rawUrl).origin;
    return parsedOrigin !== 'null' && parsedOrigin === origin;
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
  if (!raw || typeof raw !== 'object' || typeof raw.deviceId !== 'string' || !raw.deviceId.trim()) {
    return null;
  }
  return {
    deviceId: raw.deviceId.trim(),
    apiOrigin: normalizeApiOrigin(raw.apiOrigin),
  };
}

function readPushDeviceMeta() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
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
          const req = tx.objectStore(META_STORE_NAME).get(META_RECORD_KEY);
          req.onsuccess = () => finish(parseMetaRecord(req.result));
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

function isUrlWithinScopePath(rawUrl, scopePath) {
  if (!rawUrl || typeof rawUrl !== 'string' || hasControlChars(rawUrl)) return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.includes('\\') || trimmed.startsWith('//')) return false;
  try {
    const isRelative = trimmed.startsWith('/');
    const parsed = isRelative ? new URL(trimmed, SENTINEL_ORIGIN) : new URL(trimmed);
    if (isRelative && parsed.origin !== SENTINEL_ORIGIN) return false;
    if (parsed.pathname.startsWith('//')) return false;
    if (!scopePath || scopePath === '/') return true;
    const normalizedScope = scopePath.endsWith('/') ? scopePath : `${scopePath}/`;
    const scopeNoSlash = normalizedScope.slice(0, -1);
    return parsed.pathname === scopeNoSlash || parsed.pathname.startsWith(normalizedScope);
  } catch {
    return false;
  }
}

function rankSameOriginWindowClients(windowClients, scopePath = getScopePath()) {
  const origin = getSelfOrigin();
  if (!origin) return [];
  const pool = windowClients.filter(
    (c) => isSameOriginUrl(c.url, origin) && isUrlWithinScopePath(c.url, scopePath),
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
      client.postMessage({ type: RECEIPT_MSG_TYPE, receipt });
      return true;
    } catch {
      // Try next open window client.
    }
  }
  return false;
}

function deliverOrRelayReceipt(windowClients, meta, eventId, status, scopePath = getScopePath()) {
  if (!eventId) return Promise.resolve();
  const receipt = {
    event_id: eventId,
    device_id: meta?.deviceId || 'sw',
    status,
    timestamp_epoch_ms: Date.now(),
  };
  if (relayReceiptToWindowClient(windowClients, receipt, scopePath)) {
    return Promise.resolve();
  }
  if (!meta?.apiOrigin || typeof fetch !== 'function') {
    return Promise.resolve();
  }
  return fetch(`${meta.apiOrigin}${RECEIPT_PATH}`, {
    method: 'POST',
    keepalive: true,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(receipt),
  })
    .then(() => undefined)
    .catch(() => undefined);
}

messaging.onBackgroundMessage((payload) => {
  const scopePath = getScopePath();
  const title = payload?.notification?.title || payload?.data?.title || 'New Notification';
  const body = payload?.notification?.body || payload?.data?.body || '';
  const clickPath = sanitizeClickPath(payload?.data?.clickPath || payload?.data?.click_path, scopePath);
  const icon = sanitizeIconUrl(
    payload?.notification?.icon || payload?.data?.iconUrl,
    `${scopePath}icons/icon-192.png`,
  );
  const badge = sanitizeIconUrl(
    payload?.notification?.badge || payload?.data?.badgeUrl,
    `${scopePath}icons/badge-72.png`,
  );
  const eventId = payload?.data?.notificationId || payload?.data?.event_id;

  const showPromise = self.registration.showNotification(title, {
    body,
    icon,
    badge,
    data: { clickPath, ...(eventId ? { eventId } : {}) },
  });

  if (!eventId) {
    return showPromise;
  }

  const receiptPromise = (async () => {
    const windowClients =
      self.clients && typeof self.clients.matchAll === 'function'
        ? await self.clients.matchAll({ type: 'window', includeUncontrolled: true }).catch(() => [])
        : [];
    const meta = await readPushDeviceMeta();
    await deliverOrRelayReceipt(windowClients, meta, eventId, 'delivered', scopePath);
  })();

  return Promise.all([showPromise, receiptPromise]);
});

self.addEventListener('notificationclick', (event) => {
  event.notification?.close?.();
  const scopePath = getScopePath();
  const targetPath = sanitizeClickPath(event.notification?.data?.clickPath, scopePath);
  const origin = getSelfOrigin();
  const targetUrl = origin ? `${origin}${targetPath}` : targetPath;
  const eventId = event.notification?.data?.eventId;

  event.waitUntil(
    (async () => {
      const [windowClients, meta] = await Promise.all([
        self.clients.matchAll({
          type: 'window',
          includeUncontrolled: true,
        }),
        eventId ? readPushDeviceMeta() : Promise.resolve(null),
      ]);
      await deliverOrRelayReceipt(windowClients, meta, eventId, 'clicked', scopePath);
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
    })(),
  );
});
