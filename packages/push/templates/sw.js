/**
 * Copy this file to `public/sw.js` in your Next.js / Vite / SPA web application
 * to enable zero-dependency W3C Web Push (RFC 8291/8292 VAPID) with open-redirect
 * protection, foreground tab delivery, badge updates, Window-client receipt/rotation
 * relay (`ABETA_PUSH_RECEIPT`, `ABETA_PUSH_SUBSCRIPTION_ROTATED`), and IndexedDB
 * (`abeta_push_meta`) fallback (`apiOrigin` + `vapidPublicKey`) when no tab is open.
 */

/* global self, navigator, URL, indexedDB, fetch, atob */

const FOREGROUND_MSG_TYPE = 'ABETA_PUSH_FOREGROUND';
const RECEIPT_MSG_TYPE = 'ABETA_PUSH_RECEIPT';
const SUBSCRIPTION_ROTATED_MSG_TYPE = 'ABETA_PUSH_SUBSCRIPTION_ROTATED';
const DEFAULT_CLICK_PATH = '/';
const META_DB_NAME = 'abeta_push_meta';
const META_STORE_NAME = 'meta';
const META_RECORD_KEY = 'device';
const RECEIPT_PATH = '/api/v1/push/receipts';
const DEVICE_SYNC_PATH = '/api/v1/push/devices';

function hasControlChars(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function sanitizeClickPath(raw) {
  if (typeof raw !== 'string') return DEFAULT_CLICK_PATH;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('\\') || hasControlChars(trimmed)) {
    return DEFAULT_CLICK_PATH;
  }
  if (trimmed.startsWith('/')) {
    return trimmed.startsWith('//') ? DEFAULT_CLICK_PATH : trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.origin !== self.location.origin) return DEFAULT_CLICK_PATH;
    const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    return normalized.startsWith('/') && !normalized.startsWith('//') ? normalized : DEFAULT_CLICK_PATH;
  } catch {
    return DEFAULT_CLICK_PATH;
  }
}

function normalizeApiOrigin(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  try {
    const parsed = new URL(raw.trim());
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username || parsed.password) {
      return undefined;
    }
    return parsed.origin;
  } catch {
    return undefined;
  }
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replaceAll('-', '+').replaceAll('_', '/');
  const raw = atob(base64);
  return Uint8Array.from(raw, (ch) => ch.charCodeAt(0));
}

function readPushDeviceMeta() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    let db = null;
    try {
      const openReq = indexedDB.open(META_DB_NAME, 1);
      openReq.onupgradeneeded = () => {
        const upgradeDb = openReq.result;
        if (!upgradeDb.objectStoreNames.contains(META_STORE_NAME)) {
          upgradeDb.createObjectStore(META_STORE_NAME);
        }
      };
      openReq.onerror = () => resolve(null);
      openReq.onsuccess = () => {
        db = openReq.result;
        try {
          const tx = db.transaction(META_STORE_NAME, 'readonly');
          const req = tx.objectStore(META_STORE_NAME).get(META_RECORD_KEY);
          req.onsuccess = () => {
            const raw = req.result;
            try {
              db.close();
            } catch {
              // Ignore close errors
            }
            if (!raw || typeof raw !== 'object' || typeof raw.deviceId !== 'string') {
              resolve(null);
              return;
            }
            resolve({
              deviceId: raw.deviceId.trim() || 'sw',
              platform: typeof raw.platform === 'string' ? raw.platform : 'web_desktop',
              vapidPublicKey: typeof raw.vapidPublicKey === 'string' ? raw.vapidPublicKey.trim() : undefined,
              apiOrigin: normalizeApiOrigin(raw.apiOrigin),
            });
          };
          req.onerror = () => {
            try {
              db.close();
            } catch {
              // Ignore close errors
            }
            resolve(null);
          };
        } catch {
          try {
            db.close();
          } catch {
            // Ignore close errors
          }
          resolve(null);
        }
      };
    } catch {
      resolve(null);
    }
  });
}

function relayToPrimaryWindowClient(windowClients, message) {
  const origin = self.location?.origin || '';
  const sameOrigin = origin
    ? windowClients.filter((c) => !c.url || c.url.startsWith(origin))
    : windowClients;
  const pool = sameOrigin.length > 0 ? sameOrigin : windowClients;
  const ordered = [...pool].sort((a, b) => {
    const scoreA = (a.focused ? 2 : 0) + (a.visibilityState === 'visible' ? 1 : 0);
    const scoreB = (b.focused ? 2 : 0) + (b.visibilityState === 'visible' ? 1 : 0);
    return scoreB - scoreA;
  });
  for (const client of ordered) {
    try {
      client.postMessage(message);
      return true;
    } catch {
      // Try next open window client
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
  if (relayToPrimaryWindowClient(windowClients, { type: RECEIPT_MSG_TYPE, receipt })) {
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

self.addEventListener('push', (event) => {
  let payload = { title: 'New Notification', body: '' };
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      payload = { title: 'New Notification', body: event.data.text() };
    }
  }

  const clickPath = sanitizeClickPath(payload.clickPath || payload.click_path || DEFAULT_CLICK_PATH);
  const eventId = payload.notificationId || payload.event_id;

  event.waitUntil(
    (async () => {
      const [windowClients, meta] = await Promise.all([
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }),
        readPushDeviceMeta(),
      ]);
      for (const client of windowClients) {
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
          icon: payload.iconUrl || '/icons/icon-192.png',
          badge: payload.badgeUrl || '/icons/badge-72.png',
          tag: payload.tag,
          data: { clickPath, eventId },
        }),
        deliverOrRelayReceipt(windowClients, meta, eventId, 'delivered'),
      ]);
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetPath = sanitizeClickPath(event.notification.data?.clickPath);
  const targetUrl = `${self.location.origin}${targetPath}`;
  const eventId = event.notification.data?.eventId;

  event.waitUntil(
    (async () => {
      const [windowClients, meta] = await Promise.all([
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }),
        readPushDeviceMeta(),
      ]);
      await deliverOrRelayReceipt(windowClients, meta, eventId, 'clicked');
      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin)) {
          await client.focus();
          if (client.navigate && client.url !== targetUrl) {
            await client.navigate(targetUrl).catch(() => undefined);
          }
          return;
        }
      }
      await self.clients.openWindow(targetUrl);
    })(),
  );
});

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const [windowClients, meta] = await Promise.all([
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }),
        readPushDeviceMeta(),
      ]);
      let nextSub = event.newSubscription || null;
      if (!nextSub && self.registration?.pushManager && meta?.vapidPublicKey) {
        try {
          nextSub = await self.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(meta.vapidPublicKey),
          });
        } catch {
          return;
        }
      }
      if (!nextSub) return;

      const json = nextSub.toJSON();
      const subscription = {
        endpoint: nextSub.endpoint,
        keys: {
          p256dh: json.keys?.p256dh || '',
          auth: json.keys?.auth || '',
        },
      };
      const payload = {
        device_id: meta?.deviceId || 'sw',
        platform: meta?.platform || 'web_desktop',
        transport: 'web_vapid',
        subscription,
      };
      if (
        relayToPrimaryWindowClient(windowClients, {
          type: SUBSCRIPTION_ROTATED_MSG_TYPE,
          ...payload,
        })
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
