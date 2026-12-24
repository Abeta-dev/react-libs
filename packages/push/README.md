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
| `@abeta.dev/push` | Universal / RSC / Browser | `PushClient` (`preLogoutUnsubscribe`, `bindAuthLogout(auth, { localOnly })`, auto SW relay flushing), `PushClientLike`, `VapidPushAdapter`, `MockPushAdapter`, `createBffPushTransport`, `persistPushDeviceMeta`, `readPushDeviceMeta`, `clearPushDeviceMeta`, `getWebPushSupport`, `urlBase64ToUint8Array`, `sanitizePushUrl`, `startAuthenticatedSseStream` (`onReconnect`), `createSseParser`, `parseSseBlock`, `clampSseRetryMs`, `createTabLeaderElection` (`channelScope`, typed `post`/`onMessage` cross-tab bus, `close` alias, `localStorage` fallback), `startLeaderElectedSseStream` (`channelScope`, `onReconnect`, isolated `localStorage` fallback) |
| `@abeta.dev/push/fcm` | Browser (Optional `firebase` peer) | `FcmPushAdapter` (isolated FCM Web SDK bridge) |
| `@abeta.dev/push/sw` | Service Worker (`ServiceWorkerGlobalScope`) | `attachWebPushHandlers` & `parsePushPayload` (dual flat W3C WebPush JSON + FCM HTTP v1 envelope parsing, Window-client `ABETA_PUSH_RECEIPT` & `ABETA_PUSH_SUBSCRIPTION_ROTATED` relay + IndexedDB `apiOrigin`/`vapidPublicKey` fallback) + synced copyable `templates/sw.js` and `templates/firebase-messaging-sw.js` |
| `@abeta.dev/push/react` | React Client (`'use client'`) | `PushProvider`, `PushClientLike`, `usePushClient`, `useWebPush` (`preLogoutUnsubscribe`), `useForegroundPush`, `useNotificationInbox` (`channelScope`, `onReconnect`, `reconcileOnReconnect`), `startAuthenticatedSseStream`, `createTabLeaderElection`, `startLeaderElectedSseStream`, `PushPermissionBanner` (full `labels` i18n), `NotificationPreferencesCard` (full `labels` i18n), `NotificationBellInbox` (`channelScope`, `onReconnect`, full `labels` i18n + keyboard focus trap & `Escape` restoration) |

## Authenticated SSE Streaming, Watchdog & Cross-Tab Leader Election

Use `startAuthenticatedSseStream` or `startLeaderElectedSseStream` (or `createTabLeaderElection` for general-purpose cross-tab `post`/`onMessage` messaging with automatic `localStorage` fallback when `BroadcastChannel` is unavailable) from `@abeta.dev/push` or `@abeta.dev/push/react` when you need custom auth/tenant headers, case-insensitive `text/event-stream` `Content-Type` validation, automatic single-shot 401/403 token refresh, server `retry:` directive clamping (`500ms..60000ms`), silent-socket heartbeat watchdog recovery, or single-socket cross-tab fan-out:

```ts
import { startLeaderElectedSseStream } from '@abeta.dev/push/react';

const stream = startLeaderElectedSseStream({
  url: '/api/v1/notifications/stream',
  channelName: 'app-notifications-sse',
  heartbeatTimeoutMs: 65_000,
  getInit: async ({ forceRefresh } = {}) => ({
    headers: { Authorization: `Bearer ${await authClient.getToken({ forceRefresh })}` },
  }),
  onEvent: (event) => {
    console.log(event.event, event.id, event.data);
  },
  onAuthError: (status) => {
    console.warn('SSE auth failed after refresh retry:', status);
  },
});

// Clean up on unmount (callable or via .stop())
stream.stop();
```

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
- **Raster-Only Notification Asset Guard**: `attachWebPushHandlers`, the copyable `templates/sw.js` and `templates/firebase-messaging-sw.js` templates, and `FcmPushAdapter.onForegroundMessage` validate notification `iconUrl`, `badgeUrl`, and `imageUrl` values fail-closed (both for `showNotification` and foreground relays, alongside sanitized `clickPath` and `actions[*].clickPath`) — allowing only safe app-relative paths or strict hierarchical `https:` (and loopback `http:`) URLs with valid RFC 1123/IPv6 hostnames, while rejecting `.svg`/`.svgz` (including multi-encoded, trailing-dot, encoded-delimiter, matrix-parameter, and whitespace-padded forms), root HTML `/` paths, dot-segment traversal (`..`), userinfo (`@`), port `:0`, trailing empty `:`, malformed `%XX` escapes, and raw/decoded control, `\p{Cf}`, or `U+2028`/`U+2029` characters, and omitting unsafe fallbacks.
- **Shared-Device Privacy**: `client.bindAuthLogout(authClient)` automatically unsubscribes and calls `DELETE /api/v1/push/devices/:deviceId` on logout.
- **Subpath Dual-Portal Isolation (`/admin/sw.js`)**: Passing `serviceWorkerUrl: "/admin/sw.js"` to `VapidPushAdapter` or `FcmPushAdapter` automatically infers `scope: "/admin/"` and uses exact-scope registration lookup so a root `"/"` Service Worker on a public Next.js site never shadows an internal Vite SPA; `attachWebPushHandlers` and the copyable templates isolate foreground messages, receipts, and notification clicks strictly to `/admin/*` tabs.
- **Durable Inbox + SSE Fallback**: Users who deny browser push permissions still receive live updates via `/api/v1/notifications/stream` (SSE with `Last-Event-ID` catch-up) and durable REST polling via `/api/v1/notifications`.
