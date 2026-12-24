---
name: react-libs-push
description: "Implement multi-platform Web Push (W3C VAPID RFC 8291/8292), isolated optional FCM Web messaging, hardened Service Worker push handlers with flat W3C & FCM HTTP v1 envelope parsing (go-app-kit parity), Window-client relay & IndexedDB fallback, pre-logout revocation, scoped cross-tab SSE Notification Inbox with reconnect delta reconciliation, and WCAG 2.2 AA i18n-ready React 18/19 push UI using @abeta.dev/push (v0.41.0). Use when adding browser push notifications, PWA iOS Add-to-Home-Screen permission flows, notification preference cards, or focus-trapped notification bell inboxes."
---

# `@abeta.dev/push` (`v0.41.0`) — Multi-Platform Web Push & Durable Inbox Skill

Use this skill when integrating Web Push (VAPID or optional FCM), Service Worker push handlers, or a live Notification Inbox into React 18/19, Next.js App Router, or Vite apps backed by `Abeta-dev/sdui-bff@v0.6.0` and `Abeta-dev/go-app-kit@v0.11.0`.

## 1. Entrypoints & Runtime Boundaries

| Import | Runtime | Directive | Zero-Leak Guarantee |
| :--- | :--- | :--- | :--- |
| `@abeta.dev/push` | Universal / RSC / Browser | None | Zero React, zero `firebase`, zero `@abeta.dev/ui` |
| `@abeta.dev/push/fcm` | Browser (Optional) | None | Optional `firebase` peer injected via `messagingSdk`; restores existing FCM subscription across reloads when notification permission is granted |
| `@abeta.dev/push/sw` | `ServiceWorkerGlobalScope` | None | Zero React, zero DOM; `attachWebPushHandlers` & `parsePushPayload` normalize both flat W3C WebPush JSON and FCM HTTP v1 envelopes |
| `@abeta.dev/push/react` | React Client Components | `'use client'` | WCAG 2.2 AA semantic Tailwind CSS v4 tokens |

## 2. Canonical Integration Flow

1. **Copy Service Worker Template (Root or Subpath)**: Copy `node_modules/@abeta.dev/push/templates/sw.js` to `public/sw.js` (served at `/sw.js`, or at `/admin/sw.js` under Vite `base: '/admin/'` or Next.js `public/admin/sw.js`) — or bundle `@abeta.dev/push/sw`'s `attachWebPushHandlers(self, { receiptEndpoint: '/api/v1/push/receipts' })`. Both automatically derive default `clickPath` from `self.registration.scope`, enforce **subpath-bounded Window-client isolation** (foreground `postMessage`, receipt/rotation relay, and `notificationclick` tab-focus only target tabs within the SW's `registration.scope` pathname, never hijacking sibling `/` tabs; root `/` SWs can set `excludeScopePaths: ['/admin/']` or `self.ABETA_PUSH_EXCLUDE_SCOPES = ['/admin/']` and optionally `includeUncontrolled: false` / `self.ABETA_PUSH_INCLUDE_UNCONTROLLED = false`), relay scope-tagged `ABETA_PUSH_RECEIPT` and `ABETA_PUSH_SUBSCRIPTION_ROTATED` messages to open Window clients (verified fail-closed by `PushClient` & `VapidPushAdapter` against `event.origin`, `event.data.scopePath`, and `event.source.scriptURL`), and fall back to scope-partitioned (`device:${scopePath}`) persisted `deviceId`, `platform`, `vapidPublicKey`, `apiBaseUrl`, and `apiOrigin` in `abeta_push_meta` IndexedDB when no window client is open (with bounded 4s `AbortSignal.timeout` on background `POST /receipts` and `PUT /devices`). Both `VapidPushAdapter` and `FcmPushAdapter` freeze relative `'./sw.js'` / `'./'` script URLs and scopes at construction time against SPA `history.pushState` drift, and `PushClient` serializes IndexedDB persist/clear operations so delayed writes cannot resurrect cleared logout metadata. The copyable `templates/sw.js` and `templates/firebase-messaging-sw.js` templates also derive default `${scope}icons/icon-192.png` and `${scope}icons/badge-72.png` assets from `self.registration.scope`, whereas `attachWebPushHandlers` omits `icon`/`badge` unless `defaultIcon`/`defaultBadge` are explicitly passed. All three SW runtimes plus `FcmPushAdapter.onForegroundMessage` enforce a **raster-only notification asset URL guard** on `iconUrl`, `badgeUrl`, and `imageUrl` (for both `showNotification` and foreground relays, alongside sanitized `clickPath` and `actions[*].clickPath`), allowing only safe relative paths or strict hierarchical `https:` (and loopback `http:`) URLs with valid hostnames while rejecting `.svg`/`.svgz` (including multi-encoded, trailing-dot, encoded-delimiter, matrix-parameter, and whitespace-padded forms), root `/` HTML paths, `..` traversal, userinfo (`@`), port `:0`, trailing empty `:`, malformed `%XX` escapes, and raw/decoded control, `\p{Cf}`, or `U+2028`/`U+2029` characters, and omitting unsafe fallbacks.
2. **Initialize `PushClient` + `createBffPushTransport` (Vite & Next.js)**:
   ```ts
   import { PushClient, VapidPushAdapter, createBffPushTransport } from '@abeta.dev/push';

   // Vite:    const bffBaseUrl = import.meta.env.VITE_BFF_URL;
   // Next.js: const bffBaseUrl = process.env.NEXT_PUBLIC_BFF_URL;
   const bffBaseUrl = import.meta.env.VITE_BFF_URL ?? '/api'; // or process.env.NEXT_PUBLIC_BFF_URL in Next.js

   const client = new PushClient({
     // `scope` auto-infers from `serviceWorkerUrl`: '/sw.js' -> '/', '/admin/sw.js' -> '/admin/'
     // (for Vite subpath deploys, pass `${import.meta.env.BASE_URL}sw.js`).
     // Uses exact-scope registration lookup so a root '/' SW never shadows a subpath SW.
     adapter: new VapidPushAdapter({ serviceWorkerUrl: '/sw.js' }),
     transport: createBffPushTransport({ baseUrl: bffBaseUrl }),
     // Optional for same-origin dual-app isolation (e.g. public '/' + admin '/admin/'):
     // deviceIdStorageKey: 'admin_push_device_id',
     // broadcastChannelName: 'admin-push-sync',
     consentVersion: 'v1.0',
   });
   ```
   When `tenantId`, `userId`, `getHeaders` (e.g. `Authorization: Bearer ...`), or custom `fetchFn` is configured, `createBffPushTransport` automatically provides `getStreamInit()` so `useNotificationInbox` streams over authenticated `fetch`-SSE instead of headerless `EventSource`. See `docs/recipes/vite-and-dual-app-architecture.md` for full dual-app subpath isolation patterns.
3. **Bind Shared-Device Logout Revocation**: For Bearer-token SPAs, await `client.preLogoutUnsubscribe()` right before `authClient.logout()` to revoke the active device via authenticated `DELETE /api/v1/push/devices/:deviceId` and clear local subscription + IDB metadata (`clearPushDeviceMeta`), and pair with `client.bindAuthLogout(authClient, { localOnly: true })` so post-logout transitions clean local state without a guaranteed-`401` server `DELETE` (calling `client.bindAuthLogout(authClient)` without options preserves full remote + local unsubscribe).
4. **Standalone Authenticated SSE, Scoped Cross-Tab Leader Election, Cross-Tab Bus & Reconnect Reconciliation (`@abeta.dev/push` / `@abeta.dev/push/react`)**: Use `startAuthenticatedSseStream` (case-insensitive `text/event-stream` `Content-Type` validation, single 401/403 forced-refresh retry via `getInit({ forceRefresh: true })`, clamped `retry:` directives, silent-socket `heartbeatTimeoutMs` watchdog, `onReconnect` callback, bounded linear `createSseParser`) or `startLeaderElectedSseStream` + `createTabLeaderElection` (single shared HTTP socket per `channelScope` with `BroadcastChannel` + isolated `localStorage` fallback fan-out, typed `post`/`onMessage` cross-tab bus + `close` alias cleanly isolated from internal leader frames, `onReconnect`, and `Last-Event-ID` failover).
5. **Mount Soft-Ask UI & Bell Inbox (`@abeta.dev/push/react`)**:
   - Wrap app shell in `<PushProvider client={client}>` (typed with structural `PushClientLike` across `@abeta.dev/push` and `@abeta.dev/push/react`).
   - Render `<PushPermissionBanner />` (handles soft-ask, iOS Safari Add-to-Home-Screen guidance, Denied recovery, and full optional `labels` i18n — never prompts on mount).
   - Render `<NotificationBellInbox channelScope={`${tenantId}:${userId}`} />` (durable `/api/v1/notifications` + live `/api/v1/notifications/stream` SSE + automatic silent REST delta reconciliation on reconnect via `reconcileOnReconnect`/`onReconnect` + sanitized click navigation + sibling `sr-only` live region + `>= 44px` mobile header actions + zero-dep keyboard focus trap with `Escape` restoration + full optional `labels` i18n) and `<NotificationPreferencesCard />` (serialized PATCH queue, draft rollback on failure, active-typing protection, `>= 44px` mobile targets, full optional `labels` i18n).
