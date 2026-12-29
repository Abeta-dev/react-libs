# Changelog — `@abeta.dev/push`

All notable changes to `@abeta.dev/push` are documented in this file.

## [0.43.0] - 2026-12-29

### Changed
- Synchronized lockstep `0.43.0` workspace release for the `@abeta.dev/*` ecosystem.

## [0.42.0] - 2026-12-28

### Changed
- Synchronized lockstep `0.42.0` workspace release for the `@abeta.dev/*` ecosystem.

## [0.41.0] - 2026-12-24

### Added
- Exported `parsePushPayload` (`ParsePushPayloadOptions`) from `@abeta.dev/push/sw`.

### Fixed
- Fixed `parsePushPayload` in `@abeta.dev/push/sw` (and synced `templates/sw.js` & `templates/firebase-messaging-sw.js`) to support both flat W3C WebPush JSON and FCM HTTP v1 WebPush JSON envelopes (`notification.*`, `webpush.notification.*`, `webpush.fcm_options.link`, `fcmOptions.link`, `data.*`, `data.v`, numeric/string `badgeCount`, and validated `image` for full `go-app-kit` parity), treat blank titles as empty fallback, recognize flat body-only JSON payloads, and fail-closed sanitize asset URLs, click paths, actions, and `options.defaultClickPath` via `sanitizeNotificationAssetUrl` and `sanitizeClickPath` instead of falling back to raw JSON strings in `event.data.text()`.

## [0.40.0] - 2026-12-24

### Added
- Added typed `post<TMsg>` and `onMessage<TMsg>` cross-tab message bus methods (and `close()` alias) on `createTabLeaderElection` (`TabLeaderElectionHandle`), isolated from internal `LEADER_*` frames, with automatic `localStorage` `storage`-event cross-tab fallback (including `startLeaderElectedSseStream` fan-out) when `BroadcastChannel` is unavailable and clean listener cleanup on `stop()`/`destroy()`/`close()`.

### Fixed
- Added strictly case-insensitive `Content-Type` `text/event-stream` validation in `startAuthenticatedSseStream` (rejecting non-SSE `200` fallback responses cleanly while remaining backward compatible when the header is omitted) and expanded tests covering `credentials` modes (`"same-origin"`, `"include"`, `"omit"`).
- Hardened raster-only notification asset URL sanitization and foreground payload filtering across `attachWebPushHandlers`, `templates/sw.js`, `templates/firebase-messaging-sw.js`, and `FcmPushAdapter.onForegroundMessage` to reject `.svg`/`.svgz` (including multi-encoded, trailing-dot, encoded-delimiter, matrix-parameter, and whitespace-padded variants), root `/` HTML paths, `..` traversal, authority userinfo (`@`), port `:0`, trailing empty `:`, malformed `%XX` escapes, and raw/decoded control/`\p{Cf}`/`U+2028`/`U+2029` characters, sanitize `clickPath`/`actions` in foreground relays, omit unsafe fallbacks, and align strict HTTPS endpoint validation across `scope-url.ts`.

## [0.39.1] - 2026-12-24

### Added & Fixed
- Added scope-partitioned IndexedDB metadata (`device:${scopePath}` with root-only legacy `'device'` fallback) and subpath BFF `apiBaseUrl` persistence/fallback (`https://app.example.com/api/admin` or `/api/admin`) with fail-closed validation whenever explicit `apiBaseUrl`/`apiOrigin` is invalid, blocked by `allowedApiOrigins`, or relative.
- Added root-SW subpath exclusion (`excludeScopePaths` / `self.ABETA_PUSH_EXCLUDE_SCOPES`) and `includeUncontrolled` / `self.ABETA_PUSH_INCLUDE_UNCONTROLLED` controls across `attachWebPushHandlers`, `templates/sw.js`, and `templates/firebase-messaging-sw.js`.
- Hardened `isMatchingServiceWorkerScope`, `hasExactOrigin`, `isSameOriginUrl`, and template `isUrlWithinScopePath` to fail closed on non-SW `event.source`, opaque/empty origins, `blob:`/credentialed URLs, and cross-scope spoofs; rejected sentinel `'sw'` device IDs; added 4s `AbortSignal.timeout` on background `PUT /api/v1/push/devices`; parallelized click focus/openWindow with receipt delivery; added `payload.actions` + `event.action` parity in `templates/sw.js`; froze relative `./sw.js` and `./` scopes in `VapidPushAdapter` & `FcmPushAdapter` against SPA `history.pushState` drift; serialized `PushClient` IDB persist/clear operations (`metaOpChain` + `metaEpoch`); consolidated shared push URL/scope helpers into `scope-url.ts` and extracted `sw/sw-relay.ts`.

## [0.39.0] - 2026-12-24

### Added
- Added automatic subpath Service Worker scope inference (`inferSwScope`, e.g., `/admin/sw.js` → `/admin/`), exact-scope registration lookup preventing root `/` SW shadowing, `'activating'`-safe registration readiness, and subpath-bounded Window-client isolation across `VapidPushAdapter`, `FcmPushAdapter`, `attachWebPushHandlers` (`@abeta.dev/push/sw`), and copyable `templates/sw.js` & `templates/firebase-messaging-sw.js` (with opaque `'null'` origin hardening) for same-origin dual-portal (Next.js `/` + Vite `/admin/`) deployments.

## [0.38.0] - 2026-12-23

### Changed
- Lockstep `0.38.0` minor release alignment for `@abeta.dev/*` ecosystem publication.

## [0.37.0] - 2026-12-23

### Added
- **Pre-Logout Push Revocation & Local-Only Auth Logout Cleanup (`@abeta.dev/push` & `@abeta.dev/push/react`):** Added `PushClient.preLogoutUnsubscribe(options?)` (`PreLogoutUnsubscribeOptions`, optional on `PushClientLike`, exposed via `useWebPush`) to revoke active devices via authenticated `DELETE /api/v1/push/devices/:deviceId` with bounded timeout before auth tokens are cleared, then clean up the local browser subscription and IndexedDB metadata (`clearPushDeviceMeta`) safely without throwing. Added `BindAuthLogoutOptions` (`{ localOnly?: boolean }`) to `bindAuthLogout(authClient, options?)` so post-logout transitions clean up local subscription/state/IDB without issuing a guaranteed-`401` server `DELETE`.
- **Service Worker Window-Client Relay & IndexedDB Fallback (`@abeta.dev/push/sw`, `templates/sw.js` & `PushClient`):** Extended `PushDeviceMeta` (`persistPushDeviceMeta`, `readPushDeviceMeta`) with optional non-secret `vapidPublicKey` and `apiOrigin` (strict HTTPS or loopback HTTP); updated `attachWebPushHandlers` (`AttachWebPushHandlersOptions` with optional `allowedApiOrigins`, `DEFAULT_FOREGROUND_MESSAGE_TYPE`, `DEFAULT_RECEIPT_MESSAGE_TYPE`, `DEFAULT_SUBSCRIPTION_ROTATED_MESSAGE_TYPE`, `SwPushReceiptMessage`, `SwSubscriptionRotatedMessage`) and `templates/sw.js` to relay `ABETA_PUSH_RECEIPT` and `ABETA_PUSH_SUBSCRIPTION_ROTATED` messages via `client.postMessage(...)` to exact same-origin open window clients (automatically flushed by `PushClient` via authenticated transport calls) while falling back fail-closed to IndexedDB `apiOrigin` + `vapidPublicKey` (or `oldSubscription.options.applicationServerKey`) when no window client is open.
- **Scoped Cross-Tab Leader Election & SSE Reconnect Reconciliation (`@abeta.dev/push` & `@abeta.dev/push/react`):** Added optional `channelScope?: string` on `createTabLeaderElection`, `startLeaderElectedSseStream`, `useNotificationInbox`, and `NotificationBellInbox` to isolate BroadcastChannel names and leader-election storage keys across multi-tenant/multi-user tabs; added `onReconnect?: () => void` on `startAuthenticatedSseStream`, `startLeaderElectedSseStream`, `useNotificationInbox`, and `NotificationBellInbox` with automatic silent REST delta reconciliation (`reconcileOnReconnect`, default `true`) after SSE drops or serverless edge timeouts.

## [0.36.0] - 2026-12-22

### Changed
- Lockstep `0.36.0` minor release alignment for `@abeta.dev/*` ecosystem publication.

## [0.35.0] - 2026-12-22

### Added
- Exported authenticated `fetch`-SSE streaming, bounded linear-time WHATWG §9.2.6 SSE parsing, silent-socket heartbeat watchdog, and cross-tab leader election (`startAuthenticatedSseStream`, `createSseParser`, `parseSseBlock`, `clampSseRetryMs`, `createTabLeaderElection`, `startLeaderElectedSseStream`, and associated TypeScript contracts) from both `@abeta.dev/push` and `@abeta.dev/push/react`, with single 401/403 forced token-refresh retry (`getInit({ forceRefresh: true })`), 32-bit timer overflow guards, storage split-brain step-down, and late-joiner `Last-Event-ID` carryover.

### Fixed
- Updated `FcmPushAdapter.getExistingSubscription()` to restore an existing FCM token via the registered service worker when notification permission is already granted and no in-memory token is cached after a page reload.

## [0.34.0] - 2026-12-21

### Added
- Exported structural `PushClientLike` interface from both `@abeta.dev/push` and `@abeta.dev/push/react`, implemented by `PushClient`.

### Security & Fixed
- Typed `PushProviderProps.client`, `PushClientContext`, and `usePushClient()` against structural `PushClientLike` (zero `private` fields), fixing `TS2322` private-property declaration clashes when passing `new PushClient(...)` from `@abeta.dev/push` into `<PushProvider>` from `@abeta.dev/push/react`.
- Guarded `PushClient` `BroadcastChannel` initialization and IndexedDB metadata persistence behind `typeof window !== 'undefined'` so Node.js SSR renders never open leaked `BroadcastChannel` handles that pin the server event loop.
- Fixed `PushClient.bindAuthLogout` compatibility with 0-argument `AuthClient.subscribe(() => void)` + `getSnapshot()`, seeded initial auth state, treated `reauth_required` as logged out, and serialized `unsubscribe()` behind in-flight `subscribe()`.
- Added same-origin `notificationclick` navigation and icon URL validation to `templates/firebase-messaging-sw.js`, and hardened SSE reconnect loops (stop retrying on HTTP 401/403, randomized full jitter, healthy-stream threshold, and 256 KiB buffer cap via `MAX_SSE_BUFFER_LENGTH`).

## [0.33.1] - 2026-12-21

### Changed
- Lockstep `0.33.1` patch release alignment for `@abeta.dev/*` npm and GitHub Packages publication.

## [0.33.0] - 2026-12-19

### Changed
- Lockstep `0.33.0` release alignment.

## [0.32.0] - 2026-12-19

### Changed
- Lockstep `0.32.0` release alignment with monorepo compatibility matrix (`COMPATIBILITY.md`).

## [0.31.0] - 2026-12-18

### Changed
- Synchronized lockstep release to `0.31.0` (no functional changes in this package).

## [0.30.0] - 2026-12-17

### Added
- Added full optional i18n `labels` maps (`PushPermissionBannerLabels`, `NotificationBellInboxLabels`, `NotificationPreferencesCardLabels`) across `PushPermissionBanner`, `NotificationBellInbox`, and `NotificationPreferencesCard` in `@abeta.dev/push/react` with clean English defaults (100% backward compatible).
- Added zero-dependency keyboard focus trapping (`Tab`/`Shift+Tab`), `aria-haspopup="dialog"`, `role="dialog"`, `Escape` dismiss, accessible close control, and trigger focus restoration to `NotificationBellInbox`.
- Added authenticated `fetch`-based SSE streaming fallback (`getStreamInit`) to `createBffPushTransport` / `useNotificationInbox` and IndexedDB `deviceId`/`platform` metadata persistence (`persistPushDeviceMeta`, `readPushDeviceMeta`) for Service Worker delivery/click receipts and `pushsubscriptionchange` rotation.

### Fixed
- Hardened `NotificationBellInbox` (error-safe `markRead`/`markAllRead`, sibling `sr-only` live region, `>= 4.5:1` Live badge contrast, `>= 44px` mobile actions, SPA navigation focus-restore suppression), `NotificationPreferencesCard` (failed PATCH draft rollback, active-typing preservation across refreshes, serialized PATCH queue, `>= 44px` mobile controls), `usePopoverFocusTrap` (`tabIndex < 0` & `<fieldset disabled>` filtering, `summary`/`plaintext-only`/`<svg tabindex="0">` support, `restoreFocus` option), and `templates/firebase-messaging-sw.js` (`clickPath` backslash & ASCII control-char rejection).

## [0.29.0] - 2026-12-17

### Changed
- Synchronized monorepo release to `0.29.0`.

## [0.28.0] - 2026-12-17

### Changed
- Synchronized lockstep monorepo release to `0.28.0` alongside `@abeta.dev/core`, zero-optional-peer `@abeta.dev/ui`, collision-free `tokens-base.css`, SSR-hydration-safe hooks, CSP-safe sandboxed PDF adapters, and `@abeta.dev/india` Mod-36 GSTIN checksum & FY 2026-27 integer-paise GST/TDS engine.

## [0.27.0] - 2026-12-17

### Changed
- Synchronized lockstep monorepo release to `0.27.0` alongside `@abeta.dev/auth` feature flags / impersonation primitives and `@abeta.dev/india` IST date & exact-paise INR helpers.

## [0.26.0] - 2026-12-16

### Added
- Initial release of `@abeta.dev/push` with 4 isolated tree-shakeable entrypoints:
  - `@abeta.dev/push` (universal/headless core, zero React, zero `firebase`): `PushClient`, `VapidPushAdapter`, `MockPushAdapter`, `createBffPushTransport`, `getWebPushSupport`, `urlBase64ToUint8Array`, `sanitizePushUrl`.
  - `@abeta.dev/push/fcm` (isolated optional Firebase Cloud Messaging Web adapter): `FcmPushAdapter` (`firebase` strictly optional peer).
  - `@abeta.dev/push/sw` (Service Worker runtime): `attachWebPushHandlers` plus copyable root Service Worker templates in `templates/sw.js` and `templates/firebase-messaging-sw.js`.
  - `@abeta.dev/push/react` (`'use client'` React 18/19 bindings & WCAG 2.2 AA UI): `PushProvider`, `usePushClient`, `useWebPush`, `useForegroundPush`, `useNotificationInbox`, `PushPermissionBanner`, `NotificationPreferencesCard`, and `NotificationBellInbox`.
- 1:1 wire parity with `Abeta-dev/sdui-bff@v0.6.0` (`/api/v1/push/*`, `/api/v1/notifications/*`, `/api/v1/notifications/stream` SSE) and `Abeta-dev/go-app-kit@v0.11.0`.
