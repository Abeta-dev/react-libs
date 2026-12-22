---
name: react-libs-push
description: "Implement multi-platform Web Push (W3C VAPID RFC 8291/8292), isolated optional FCM Web messaging, hardened Service Worker push handlers, durable Notification Inbox + live SSE hooks, and WCAG 2.2 AA i18n-ready React 18/19 push UI using @abeta.dev/push (v0.36.0). Use when adding browser push notifications, PWA iOS Add-to-Home-Screen permission flows, notification preference cards, or focus-trapped notification bell inboxes."
---

# `@abeta.dev/push` (`v0.36.0`) — Multi-Platform Web Push & Durable Inbox Skill

Use this skill when integrating Web Push (VAPID or optional FCM), Service Worker push handlers, or a live Notification Inbox into React 18/19, Next.js App Router, or Vite apps backed by `Abeta-dev/sdui-bff@v0.6.0` and `Abeta-dev/go-app-kit@v0.11.0`.

## 1. Entrypoints & Runtime Boundaries

| Import | Runtime | Directive | Zero-Leak Guarantee |
| :--- | :--- | :--- | :--- |
| `@abeta.dev/push` | Universal / RSC / Browser | None | Zero React, zero `firebase`, zero `@abeta.dev/ui` |
| `@abeta.dev/push/fcm` | Browser (Optional) | None | Optional `firebase` peer injected via `messagingSdk`; restores existing FCM subscription across reloads when notification permission is granted |
| `@abeta.dev/push/sw` | `ServiceWorkerGlobalScope` | None | Zero React, zero DOM |
| `@abeta.dev/push/react` | React Client Components | `'use client'` | WCAG 2.2 AA semantic Tailwind CSS v4 tokens |

## 2. Canonical Integration Flow

1. **Copy Service Worker Template**: Copy `node_modules/@abeta.dev/push/templates/sw.js` to `public/sw.js` (or bundle `@abeta.dev/push/sw`'s `attachWebPushHandlers(self, { receiptEndpoint: '/api/v1/push/receipts' })`, which reads persisted `deviceId` and `platform` from IndexedDB populated automatically by `PushClient`).
2. **Initialize `PushClient` + `createBffPushTransport`**:
   ```ts
   import { PushClient, VapidPushAdapter, createBffPushTransport } from '@abeta.dev/push';

   const client = new PushClient({
     adapter: new VapidPushAdapter({ serviceWorkerUrl: '/sw.js' }),
     transport: createBffPushTransport({ baseUrl: process.env.NEXT_PUBLIC_BFF_URL }),
     consentVersion: 'v1.0',
   });
   ```
   When `tenantId`, `userId`, `getHeaders` (e.g. `Authorization: Bearer ...`), or custom `fetchFn` is configured, `createBffPushTransport` automatically provides `getStreamInit()` so `useNotificationInbox` streams over authenticated `fetch`-SSE instead of headerless `EventSource`.
3. **Bind Shared-Device Logout Revocation**: Call `client.bindAuthLogout(authClient)` alongside `@abeta.dev/auth/core` so logout automatically unsubscribes and calls `DELETE /api/v1/push/devices/:deviceId`.
4. **Standalone Authenticated SSE & Cross-Tab Leader Election (`@abeta.dev/push` / `@abeta.dev/push/react`)**: Use `startAuthenticatedSseStream` (single 401/403 forced-refresh retry via `getInit({ forceRefresh: true })`, clamped `retry:` directives, silent-socket `heartbeatTimeoutMs` watchdog, bounded linear `createSseParser`) or `startLeaderElectedSseStream` + `createTabLeaderElection` (single shared HTTP socket per origin with `BroadcastChannel` fan-out and `Last-Event-ID` failover).
5. **Mount Soft-Ask UI & Bell Inbox (`@abeta.dev/push/react`)**:
   - Wrap app shell in `<PushProvider client={client}>` (typed with structural `PushClientLike` across `@abeta.dev/push` and `@abeta.dev/push/react`).
   - Render `<PushPermissionBanner />` (handles soft-ask, iOS Safari Add-to-Home-Screen guidance, Denied recovery, and full optional `labels` i18n — never prompts on mount).
   - Render `<NotificationBellInbox />` (durable `/api/v1/notifications` + live `/api/v1/notifications/stream` SSE + sanitized click navigation + sibling `sr-only` live region + `>= 44px` mobile header actions + zero-dep keyboard focus trap with `Escape` restoration + full optional `labels` i18n) and `<NotificationPreferencesCard />` (serialized PATCH queue, draft rollback on failure, active-typing protection, `>= 44px` mobile targets, full optional `labels` i18n).
