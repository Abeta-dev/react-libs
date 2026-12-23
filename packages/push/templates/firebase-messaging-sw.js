/**
 * Optional Firebase Cloud Messaging (FCM) background Service Worker template.
 * Copy to `public/firebase-messaging-sw.js` ONLY if you opt into `@abeta.dev/push/fcm`.
 * Replace the placeholder Firebase config values with your project's public web config.
 *
 * Includes open-redirect protection, icon URL validation, Window-client receipt relay
 * (`ABETA_PUSH_RECEIPT`), and IndexedDB (`abeta_push_meta`) `apiOrigin` fallback when no
 * same-origin Window client is open.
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
const DEFAULT_CLICK_PATH = '/';
const DEFAULT_ICON_URL = '/icons/icon-192.png';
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

function getEffectiveOrigin() {
  return self.location && typeof self.location.origin === 'string' && self.location.origin !== 'null'
    ? self.location.origin
    : SENTINEL_ORIGIN;
}

function normalizeRelativePath(trimmed, origin, fallback) {
  if (trimmed.startsWith('//')) return fallback;
  try {
    const parsed = new URL(trimmed, origin);
    if (parsed.origin !== origin) return fallback;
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

function sanitizeClickPath(rawPath) {
  const trimmed = cleanRawUrl(rawPath);
  if (!trimmed) return DEFAULT_CLICK_PATH;
  const origin = getEffectiveOrigin();
  if (trimmed.startsWith('/')) {
    return normalizeRelativePath(trimmed, origin, DEFAULT_CLICK_PATH);
  }
  try {
    const parsed = new URL(trimmed);
    const isHttp = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    if (parsed.username || parsed.password || !isHttp || parsed.origin !== origin) {
      return DEFAULT_CLICK_PATH;
    }
    const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    return normalized.startsWith('/') && !normalized.startsWith('//') ? normalized : DEFAULT_CLICK_PATH;
  } catch {
    return DEFAULT_CLICK_PATH;
  }
}

function sanitizeIconUrl(rawIcon) {
  const trimmed = cleanRawUrl(rawIcon);
  if (!trimmed) return DEFAULT_ICON_URL;
  const origin = getEffectiveOrigin();
  if (trimmed.startsWith('/')) {
    return normalizeRelativePath(trimmed, origin, DEFAULT_ICON_URL);
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) return DEFAULT_ICON_URL;
    if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && parsed.origin === origin)) {
      return parsed.toString();
    }
    return DEFAULT_ICON_URL;
  } catch {
    return DEFAULT_ICON_URL;
  }
}

function normalizeApiOrigin(raw) {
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
    return parsed.origin;
  } catch {
    return undefined;
  }
}

function isSameOriginUrl(rawUrl, origin) {
  if (!origin || origin === 'null' || origin === SENTINEL_ORIGIN || !rawUrl) return false;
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

function rankSameOriginWindowClients(windowClients) {
  const origin =
    self.location && typeof self.location.origin === 'string' && self.location.origin !== 'null'
      ? self.location.origin
      : '';
  if (!origin) return [];
  return [...windowClients.filter((c) => isSameOriginUrl(c.url, origin))].sort((a, b) => {
    const scoreA = (a.focused ? 2 : 0) + (a.visibilityState === 'visible' ? 1 : 0);
    const scoreB = (b.focused ? 2 : 0) + (b.visibilityState === 'visible' ? 1 : 0);
    return scoreB - scoreA;
  });
}

function relayReceiptToWindowClient(windowClients, receipt) {
  for (const client of rankSameOriginWindowClients(windowClients)) {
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

function deliverOrRelayReceipt(windowClients, meta, eventId, status) {
  if (!eventId) return Promise.resolve();
  const receipt = {
    event_id: eventId,
    device_id: meta?.deviceId || 'sw',
    status,
    timestamp_epoch_ms: Date.now(),
  };
  if (relayReceiptToWindowClient(windowClients, receipt)) {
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
  const title = payload?.notification?.title || payload?.data?.title || 'New Notification';
  const body = payload?.notification?.body || payload?.data?.body || '';
  const clickPath = sanitizeClickPath(payload?.data?.clickPath || payload?.data?.click_path);
  const icon = sanitizeIconUrl(payload?.notification?.icon || payload?.data?.iconUrl);
  const eventId = payload?.data?.notificationId || payload?.data?.event_id;

  const showPromise = self.registration.showNotification(title, {
    body,
    icon,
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
    await deliverOrRelayReceipt(windowClients, meta, eventId, 'delivered');
  })();

  return Promise.all([showPromise, receiptPromise]);
});

self.addEventListener('notificationclick', (event) => {
  event.notification?.close?.();
  const targetPath = sanitizeClickPath(event.notification?.data?.clickPath);
  const origin =
    self.location && typeof self.location.origin === 'string' && self.location.origin !== 'null'
      ? self.location.origin
      : '';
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
      await deliverOrRelayReceipt(windowClients, meta, eventId, 'clicked');
      for (const client of rankSameOriginWindowClients(windowClients)) {
        await client.focus();
        if (typeof client.navigate === 'function' && client.url !== targetUrl) {
          await client.navigate(targetUrl).catch(() => undefined);
        }
        return;
      }
      await self.clients.openWindow(targetUrl);
    })(),
  );
});
