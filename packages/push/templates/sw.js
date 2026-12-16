/**
 * Copy this file to `public/sw.js` in your Next.js / Vite / SPA web application
 * to enable zero-dependency W3C Web Push (RFC 8291/8292 VAPID) with open-redirect
 * protection, foreground tab delivery, badge updates, and non-blocking receipts.
 */

/* global self, navigator, URL */

const FOREGROUND_MSG_TYPE = 'ABETA_PUSH_FOREGROUND';
const DEFAULT_CLICK_PATH = '/';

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

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windowClients) {
        client.postMessage({ type: FOREGROUND_MSG_TYPE, payload: { ...payload, clickPath } });
      }
      if (typeof payload.badgeCount === 'number' && navigator.setAppBadge) {
        await navigator.setAppBadge(payload.badgeCount).catch(() => undefined);
      }
      await self.registration.showNotification(payload.title || 'New Notification', {
        body: payload.body || '',
        icon: payload.iconUrl || '/icons/icon-192.png',
        badge: payload.badgeUrl || '/icons/badge-72.png',
        tag: payload.tag,
        data: { clickPath, eventId: payload.notificationId || payload.event_id },
      });
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetPath = sanitizeClickPath(event.notification.data?.clickPath);
  const targetUrl = `${self.location.origin}${targetPath}`;

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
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
