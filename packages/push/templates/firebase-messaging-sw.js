/**
 * Optional Firebase Cloud Messaging (FCM) background Service Worker template.
 * Copy to `public/firebase-messaging-sw.js` ONLY if you opt into `@abeta.dev/push/fcm`.
 * Replace the placeholder Firebase config values with your project's public web config.
 */

/* global importScripts, firebase, self, URL */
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
const DEFAULT_CLICK_PATH = '/';
const DEFAULT_ICON_URL = '/icons/icon-192.png';
const SENTINEL_ORIGIN = 'https://abeta.invalid';

function hasControlChars(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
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

function isSameOriginUrl(rawUrl, origin) {
  if (!origin || origin === SENTINEL_ORIGIN) return false;
  try {
    return new URL(rawUrl).origin === origin;
  } catch {
    return false;
  }
}

messaging.onBackgroundMessage((payload) => {
  const title = payload?.notification?.title || payload?.data?.title || 'New Notification';
  const body = payload?.notification?.body || payload?.data?.body || '';
  const clickPath = sanitizeClickPath(payload?.data?.clickPath || payload?.data?.click_path);
  const icon = sanitizeIconUrl(payload?.notification?.icon || payload?.data?.iconUrl);

  return self.registration.showNotification(title, {
    body,
    icon,
    data: { clickPath },
  });
});

self.addEventListener('notificationclick', (event) => {
  event.notification?.close?.();
  const targetPath = sanitizeClickPath(event.notification?.data?.clickPath);
  const origin = self.location && typeof self.location.origin === 'string' && self.location.origin !== 'null'
    ? self.location.origin
    : '';
  const targetUrl = origin ? `${origin}${targetPath}` : targetPath;

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of windowClients) {
        if (isSameOriginUrl(client.url, origin)) {
          await client.focus();
          if (typeof client.navigate === 'function' && client.url !== targetUrl) {
            await client.navigate(targetUrl).catch(() => undefined);
          }
          return;
        }
      }
      await self.clients.openWindow(targetUrl);
    })(),
  );
});
