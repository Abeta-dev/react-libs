/**
 * Optional Firebase Cloud Messaging (FCM) background Service Worker template.
 * Copy to `public/firebase-messaging-sw.js` ONLY if you opt into `@abeta.dev/push/fcm`.
 * Replace the placeholder Firebase config values with your project's public web config.
 */

/* global importScripts, firebase, self */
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

function sanitizeClickPath(rawPath) {
  if (typeof rawPath !== 'string') return '/';
  const trimmed = rawPath.trim();
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return '/';
  }
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return '/';
    }
  }
  return trimmed;
}

messaging.onBackgroundMessage((payload) => {
  const title = payload.notification?.title || payload.data?.title || 'New Notification';
  const body = payload.notification?.body || payload.data?.body || '';
  const clickPath = sanitizeClickPath(payload.data?.clickPath);

  return self.registration.showNotification(title, {
    body,
    icon: payload.notification?.icon || '/icons/icon-192.png',
    data: { clickPath },
  });
});
