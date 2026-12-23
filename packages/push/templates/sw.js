/**
 * Copy this file to `public/sw.js` (or a subpath such as `public/admin/sw.js`) in your
 * Next.js / Vite / SPA web application to enable zero-dependency W3C Web Push (RFC 8291/8292
 * VAPID) with open-redirect protection, automatic `self.registration.scope` subpath defaults
 * and Window-client isolation, foreground tab delivery, badge updates, Window-client
 * receipt/rotation relay (`ABETA_PUSH_RECEIPT`, `ABETA_PUSH_SUBSCRIPTION_ROTATED`), and
 * IndexedDB (`abeta_push_meta`) fallback (`apiOrigin` + `vapidPublicKey`) when no tab is open.
 */

/* global self, navigator, URL, indexedDB, fetch, atob, setTimeout, clearTimeout */

const FOREGROUND_MSG_TYPE = 'ABETA_PUSH_FOREGROUND';
const RECEIPT_MSG_TYPE = 'ABETA_PUSH_RECEIPT';
const SUBSCRIPTION_ROTATED_MSG_TYPE = 'ABETA_PUSH_SUBSCRIPTION_ROTATED';
const PUSH_SENTINEL_ORIGIN = 'https://abeta.invalid';
const META_DB_NAME = 'abeta_push_meta';
const META_STORE_NAME = 'meta';
const META_RECORD_KEY = 'device';
const META_IDB_TIMEOUT_MS = 1_500;
const RECEIPT_PATH = '/api/v1/push/receipts';
const DEVICE_SYNC_PATH = '/api/v1/push/devices';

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

function sanitizeClickPath(raw, fallbackPath = getScopePath()) {
  if (!raw || typeof raw !== 'string' || hasControlChars(raw)) {
    return fallbackPath;
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('\\')) {
    return fallbackPath;
  }
  if (trimmed.startsWith('/')) {
    return normalizeRelativePath(trimmed) || fallbackPath;
  }
  const selfOrigin = self.location?.origin && self.location.origin !== 'null' ? self.location.origin : '';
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
    return normalized.startsWith('/') && !normalized.startsWith('//') ? normalized : fallbackPath;
  } catch {
    return fallbackPath;
  }
}

function validateSafeHttpsUrl(raw) {
  if (typeof raw !== 'string' || hasControlChars(raw)) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('\\')) return undefined;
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

function sanitizeAssetUrl(raw, fallback) {
  if (typeof raw !== 'string' || hasControlChars(raw)) return fallback;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('\\')) return fallback;
  if (trimmed.startsWith('/')) {
    return normalizeRelativePath(trimmed) || fallback;
  }
  return validateSafeHttpsUrl(trimmed) || fallback;
}

function hasExactOrigin(url, origin) {
  if (!origin || origin === 'null' || !url) return false;
  try {
    const parsedOrigin = new URL(url).origin;
    return parsedOrigin !== 'null' && parsedOrigin === origin;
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
  if (!raw || typeof raw !== 'object' || typeof raw.deviceId !== 'string' || !raw.deviceId.trim()) {
    return null;
  }
  const vapidKey =
    typeof raw.vapidPublicKey === 'string' && !hasControlChars(raw.vapidPublicKey)
      ? raw.vapidPublicKey.trim() || undefined
      : undefined;
  return {
    deviceId: raw.deviceId.trim(),
    platform: typeof raw.platform === 'string' ? raw.platform : 'web_desktop',
    vapidPublicKey: vapidKey,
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
    const parsed = isRelative ? new URL(trimmed, PUSH_SENTINEL_ORIGIN) : new URL(trimmed);
    if (isRelative && parsed.origin !== PUSH_SENTINEL_ORIGIN) return false;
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
  const rawOrigin = self.location && typeof self.location.origin === 'string' ? self.location.origin : '';
  if (!rawOrigin || rawOrigin === 'null') return [];
  const pool = windowClients.filter(
    (c) => hasExactOrigin(c.url, rawOrigin) && isUrlWithinScopePath(c.url, scopePath),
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

function deliverOrRelayReceipt(windowClients, meta, eventId, status, scopePath = getScopePath()) {
  if (!eventId) return Promise.resolve();
  const receipt = {
    event_id: eventId,
    device_id: meta?.deviceId || 'sw',
    status,
    timestamp_epoch_ms: Date.now(),
  };
  if (relayToPrimaryWindowClient(windowClients, { type: RECEIPT_MSG_TYPE, receipt }, scopePath)) {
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

function parsePushEventPayload(event) {
  if (!event.data) return { title: 'New Notification', body: '' };
  try {
    const parsed = event.data.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return {
        ...parsed,
        title: typeof parsed.title === 'string' && parsed.title ? parsed.title : 'New Notification',
        body: typeof parsed.body === 'string' ? parsed.body : '',
      };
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

self.addEventListener('push', (event) => {
  const scopePath = getScopePath();
  const defaultIconUrl = `${scopePath}icons/icon-192.png`;
  const defaultBadgeUrl = `${scopePath}icons/badge-72.png`;
  const payload = parsePushEventPayload(event);
  const clickPath = sanitizeClickPath(payload.clickPath || payload.click_path, scopePath);
  const eventId = payload.notificationId || payload.event_id;

  event.waitUntil(
    (async () => {
      const [windowClients, meta] = await Promise.all([
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }),
        readPushDeviceMeta(),
      ]);
      for (const client of rankSameOriginWindowClients(windowClients, scopePath)) {
        try {
          client.postMessage({ type: FOREGROUND_MSG_TYPE, payload: { ...payload, clickPath } });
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
          icon: sanitizeAssetUrl(payload.iconUrl, defaultIconUrl),
          badge: sanitizeAssetUrl(payload.badgeUrl, defaultBadgeUrl),
          tag: payload.tag,
          data: { clickPath, eventId },
        }),
        deliverOrRelayReceipt(windowClients, meta, eventId, 'delivered', scopePath),
      ]);
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const scopePath = getScopePath();
  const targetPath = sanitizeClickPath(event.notification.data?.clickPath, scopePath);
  const origin = self.location?.origin && self.location.origin !== 'null' ? self.location.origin : '';
  const targetUrl = origin ? `${origin}${targetPath}` : targetPath;
  const eventId = event.notification.data?.eventId;

  event.waitUntil(
    (async () => {
      const [windowClients, meta] = await Promise.all([
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }),
        readPushDeviceMeta(),
      ]);
      await deliverOrRelayReceipt(windowClients, meta, eventId, 'clicked', scopePath);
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

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const [windowClients, meta] = await Promise.all([
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }),
        readPushDeviceMeta(),
      ]);
      const nextSub = await resolveNextSwSubscription(event, meta);
      if (!nextSub) return;

      const endpoint = validateSafeHttpsUrl(nextSub.endpoint);
      if (!endpoint || !endpoint.startsWith('https://')) return;
      const json = nextSub.toJSON();
      const keys = json.keys;
      if (!keys || typeof keys !== 'object') return;
      const rawP256dh = Object.prototype.hasOwnProperty.call(keys, 'p256dh') ? keys.p256dh : undefined;
      const rawAuth = Object.prototype.hasOwnProperty.call(keys, 'auth') ? keys.auth : undefined;
      const p256dh = typeof rawP256dh === 'string' && !hasControlChars(rawP256dh) ? rawP256dh.trim() : '';
      const auth = typeof rawAuth === 'string' && !hasControlChars(rawAuth) ? rawAuth.trim() : '';
      if (!p256dh || !auth) return;

      const hasValidExpiration =
        (typeof nextSub.expirationTime === 'number' && Number.isFinite(nextSub.expirationTime)) ||
        nextSub.expirationTime === null;
      const subscription = {
        endpoint,
        ...(hasValidExpiration ? { expirationTime: nextSub.expirationTime } : {}),
        keys: { p256dh, auth },
      };
      const payload = {
        device_id: meta?.deviceId || 'sw',
        platform: meta?.platform || 'web_desktop',
        transport: 'web_vapid',
        subscription,
      };
      const scopePath = getScopePath();
      if (
        relayToPrimaryWindowClient(
          windowClients,
          {
            type: SUBSCRIPTION_ROTATED_MSG_TYPE,
            ...payload,
          },
          scopePath,
        )
      ) {
        return;
      }
      if (!meta?.apiOrigin || typeof fetch !== 'function') return;
      await fetch(`${meta.apiOrigin}${DEVICE_SYNC_PATH}`, {
        method: 'PUT',
        keepalive: true,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).catch(() => undefined);
    })(),
  );
});
