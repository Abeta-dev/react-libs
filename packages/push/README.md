# `@abeta.dev/push`

Zero-dependency multi-platform **Web Push (W3C VAPID RFC 8291/8292)**, isolated optional **Firebase Cloud Messaging (FCM)** adapter, **Service Worker** push runtime, durable **Notification Inbox + SSE** hooks, and WCAG 2.2 AA React 18/19 UI components — aligned 1:1 with `Abeta-dev/go-app-kit@v0.11.0`, `Abeta-dev/sdui-bff@v0.6.0`, and `Abeta-dev/kmp` (`:push`).

## Installation

```bash
npm install @abeta.dev/push
```

> **Zero Firebase bloat by default**: `@abeta.dev/push` uses standard W3C Web Push (VAPID) with zero external runtime dependencies. Only install `firebase` if you opt into `@abeta.dev/push/fcm`.

## Entrypoints & Runtime Boundaries

| Import Path | Runtime | Purpose |
| :--- | :--- | :--- |
| `@abeta.dev/push` | Universal / RSC / Browser | `PushClient`, `PushClientLike`, `VapidPushAdapter`, `MockPushAdapter`, `createBffPushTransport`, `getWebPushSupport`, `urlBase64ToUint8Array`, `sanitizePushUrl` |
| `@abeta.dev/push/fcm` | Browser (Optional `firebase` peer) | `FcmPushAdapter` (isolated FCM Web SDK bridge) |
| `@abeta.dev/push/sw` | Service Worker (`ServiceWorkerGlobalScope`) | `attachWebPushHandlers` + copyable `templates/sw.js` and `templates/firebase-messaging-sw.js` |
| `@abeta.dev/push/react` | React Client (`'use client'`) | `PushProvider`, `PushClientLike`, `usePushClient`, `useWebPush`, `useForegroundPush`, `useNotificationInbox`, `PushPermissionBanner` (full `labels` i18n), `NotificationPreferencesCard` (full `labels` i18n), `NotificationBellInbox` (full `labels` i18n + keyboard focus trap & `Escape` restoration) |

## Quickstart (W3C VAPID + `sdui-bff` Inbox & SSE)

```tsx
'use client';

import { useMemo } from 'react';
import { PushClient, VapidPushAdapter, createBffPushTransport } from '@abeta.dev/push';
import {
  PushProvider,
  PushPermissionBanner,
  NotificationBellInbox,
  NotificationPreferencesCard,
} from '@abeta.dev/push/react';

export function NotificationsShell({ baseUrl }: { baseUrl: string }) {
  const client = useMemo(() => {
    const transport = createBffPushTransport({ baseUrl, tenantId: 'abeta-fresh' });
    return new PushClient({
      adapter: new VapidPushAdapter({ serviceWorkerUrl: '/sw.js' }),
      transport,
    });
  }, [baseUrl]);

  return (
    <PushProvider client={client}>
      <NotificationBellInbox />
      <PushPermissionBanner />
      <NotificationPreferencesCard />
    </PushProvider>
  );
}
```

## Security & Platform Guarantees

- **Soft-Ask Permission Flow**: Never invokes `Notification.requestPermission()` on page mount. Guides iOS Safari users through **Share → Add to Home Screen** when running outside standalone PWA mode (`ios-needs-install`).
- **Open-Redirect Prevention**: Both `sanitizePushUrl` and `attachWebPushHandlers` reject absolute external origins, protocol-relative (`//`), backslash, and control-character URLs.
- **Shared-Device Privacy**: `client.bindAuthLogout(authClient)` automatically unsubscribes and calls `DELETE /api/v1/push/devices/:deviceId` on logout.
- **Durable Inbox + SSE Fallback**: Users who deny browser push permissions still receive live updates via `/api/v1/notifications/stream` (SSE with `Last-Event-ID` catch-up) and durable REST polling via `/api/v1/notifications`.
