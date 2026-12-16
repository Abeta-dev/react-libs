# End-to-End Push Notifications Architecture Specification (Web PWA, FCM & Cross-Platform)

> **Document Status:** Architecture Specification (Pre-Implementation — Zero Code Written)  
> **Ecosystem Scope:** `go-backend-libraries` (`go-libs`, `go-app-kit`), `sdui-bff`, `react-libs` (`@abeta.dev/push`), `kmp` (`abeta-kmp-kit` + `kmp/bff`), and `go-whatsapp`  
> **Protocols Covered:** W3C Web Push (RFC 8030 / RFC 8291 / RFC 8292 VAPID), Firebase Cloud Messaging (HTTP v1), Apple Push Notification service (APNs HTTP/2), SSE Real-Time Inbox, and Multi-Channel Cascade Fallback

---

## 1. Executive Decision: Backend-First or Frontend-First?

> [!IMPORTANT]
> **Verdict: Contract-First (Phase 0) → Backend-First (Phase 1) → Frontend Web/PWA & Native Clients (Phases 2–3).**  
> Never build Push Notifications "frontend-first" in isolation. Once Phase 0 freezes the canonical JSON wire contract, frontend (`react-libs`) *can* be built in parallel against `MockPushAdapter` while the backend (`go-backend-libraries` / `sdui-bff`) builds the live delivery pipeline.

### Why Backend Must Lead (After Freezing the Contract)

1. **Cryptographic & Cloud Identity Ownership Lives Server-Side:**
   - **W3C Web Push (VAPID):** The backend generates and stores the ECDSA P-256 keypair (`VAPID_PRIVATE_KEY` stays in KMS/Secret Manager; only `VAPID_PUBLIC_KEY` is served to clients via `GET /v1/push/config`).
   - **FCM / APNs:** The Firebase Admin SDK service account and Apple Developer `.p8` APNs Auth Key live strictly on the backend. Without them, neither Web FCM nor iOS/Android native tokens can be delivered to or validated.
2. **A Push Token Without a Backend Registry Is Useless (and Unsafe):**
   - Browsers and OSes issue opaque endpoints/tokens that expire, rotate silently (`pushsubscriptionchange` / `onNewToken`), and outlive user sessions on shared devices.
   - The backend must own `(tenant_id, user_id, device_id)` binding, authenticated registration/revocation, dead-token pruning (`404`/`410`/`UNREGISTERED`), deduplication, quiet hours, and the persistent **In-App Notification Inbox** (the durable source of truth when push is blocked or dropped).
3. **Cross-Platform Parity Across Your Entire Ecosystem:**
   - Defining the wire schema once in Phase 0 ensures `react-libs` (Web/PWA) and `kmp` (Android, iOS, Desktop) speak the exact same API to `go-backend-libraries` / `sdui-bff`.

### Multi-Repository Ownership Matrix (Grounded in Actual Workspace Libraries)

> [!TIP]
> **Huge Reuse Advantage:** Your workspace already has `go-app-kit/notifications` (with `Broker`, `Sender`, `Cascade`, `QuietHours`, Email, Slack, SMS, Webhook, WhatsApp), `go-app-kit/outbox`, `go-app-kit/consent`, and `go-libs` (`urlguard`, `fieldcrypto`, `sse`, `workerpool`, `tenantguard`, `ratelimit`, `idempotency`, `piimask`). **Do not build a second notification engine** — plug Push directly into `go-app-kit/notifications` and reuse `go-libs` primitives!

| Repository / Module | Already Exists (Reuse As-Is) | What Needs to Be Built | Build Phase |
| :--- | :--- | :--- | :---: |
| **Shared Wire Contract** (`docs/` / OpenAPI) | — | Canonical REST endpoints, `RegisterPushDeviceRequest`, `CanonicalNotificationPayload`, category taxonomy, error codes, deep-link spec | **Phase 0 (First)** |
| **`go-backend-libraries/go-libs`** (`github.com/abeta-dev/go-libs`) | `urlguard`, `loopbackguard`, `fieldcrypto`, `sse` (`Hub`/`Relay`), `workerpool`, `retry`, `circuitbreaker`, `ratelimit`, `idempotency`, `tenantguard`, `jwks`, `rbac`, `piimask`, `metrics`, `telemetry`, `ginmw` | **Zero new domain packages** (keep `go-libs` domain-neutral). Optional minor additive helper in `urlguard`: default Web Push relay host-allowlist preset | **Phase 1 (Reuse / Minor)** |
| **`go-backend-libraries/go-app-kit`** (`github.com/abeta-dev/go-app-kit`) | `notifications/` (`Broker`, `Sender`, `Cascade`, `QuietHours`, `Email`, `Brevo`, `Resend`, `Slack`, `SMS`, `Webhook`, `WhatsApp`), `outbox/` (`Event`, `Store`, `Relay`, `retry`), `consent/` (`Receipt`), `audit/` | Extend `notifications/` with `ChannelPush`, `ErrDeviceUnregistered`, `webpush.go` (VAPID RFC 8291/8292 + `go-libs/urlguard`), `fcm.go` (FCM HTTP v1), optional `apns.go`, `push_registry.go` (`DeviceStore` + multi-device fan-out + dead-token pruning), and push-first `EvaluateCascade` rule | **Phase 1 (Core Backend Lib)** |
| **`sdui-bff`** (`github.com/abeta-dev/sdui-bff`) | Clean Architecture (`internal/{domain,usecase,handler,infra,verticals}`), Gin router, `go-libs` + `kmp/bff` deps | Wire `go-app-kit` (`notifications`, `outbox`, `consent`); add Postgres tables (`push_devices` encrypted via `fieldcrypto`, `push_preferences`, `notification_inbox`), Gin `/v1/push/*` + `/v1/notifications/*` + `/v1/notifications/stream` (SSE via `go-libs/sse`), and background outbox worker | **Phase 1 (Runtime BFF)** |
| **`react-libs`** (`packages/push` → `@abeta.dev/push`) | `@abeta.dev/ui` (`getPlatformInfo` iOS standalone check, `usePWAInstall`, `useToast`, `Sonner`, `useMutationAction`, leaf bundles), `@abeta.dev/auth` (`AuthClient`, `createAuthenticatedFetch`), `@abeta.dev/analytics` | New 8th scoped package `@abeta.dev/push` with 4 isolated subpaths: `.` (universal `PushClient`, `VapidPushAdapter`, `MockPushAdapter`, `getWebPushSupport`, `sanitizePushUrl`), `./fcm` (optional `firebase` peer), `./sw` (`attachWebPushHandlers`), `./react` (`PushProvider`, hooks, SSE inbox hook, WCAG 2.2 AA soft-ask/preferences/bell UI + Storybook + SW templates + AI/MCP/skills sync) | **Phase 2 (Web / PWA)** *(parallelizable via `MockPushAdapter`)* |
| **`kmp`** (`abeta-kmp-kit` + `kmp/bff`) | `:core`, `:network`, `:state`, `:database`, `:design-tokens`, `:ui-atoms`, `:action-engine`, `:sdui-contracts`, `:analytics`, `:watch-companion`, `:storybook`, `kmp/bff` (`pkg/sdui`) | New `:push` KMP module (`commonMain` registrar + offline inbox, `androidMain` FCM + API 33 + channels, `iosMain` APNs/FCM + NSE helper, `desktopMain` SSE + OS alerts); Compose atoms in `:ui-atoms` + `:storybook`; deep-link & SDUI action hook in `:action-engine` / `:sdui-contracts` | **Phase 3 (Native Mobile / Desktop)** |
| **`go-whatsapp`** (`github.com/umesh0492/go-whatsapp`) | Full WhatsApp engine (`message`, `template`, `outbox`, `provider`) already integrated in `go-app-kit/notifications/whatsapp.go` | **Zero code changes** — automatically serves as the cascade fallback channel when Push fails or is denied on urgent alerts | **Already Ready** |
| **`layout-engine`** | SDUI layout transformer | **Zero push transport code** — optional SDUI component schema token only if rendering push prompts via SDUI | **No Changes Needed** |

---

## 1A. Per-Library Build Blueprint & How Every Library Connects

### Compile-Time Package Dependency DAG (Strictly Acyclic)

```mermaid
flowchart TD
  subgraph GO_BACKEND["Go Backend Libraries & BFF"]
    GOLIBS["go-libs\n(urlguard, fieldcrypto, sse,\nworkerpool, tenantguard, jwks, piimask)"]
    GOWHATSAPP["go-whatsapp\n(WhatsApp session & template engine)"]
    GOAPPKIT["go-app-kit\n(notifications + NEW webpush/fcm/apns,\noutbox, consent, quiet_hours, cascade)"]
    KMPBFF["kmp/bff\n(pkg/sdui contracts)"]
    SDUIBFF["sdui-bff\n(Runtime HTTP + SSE API,\nPostgres stores, Outbox Worker)"]

    GOAPPKIT --> GOLIBS
    GOAPPKIT -. "WhatsApp fallback" .-> GOWHATSAPP
    SDUIBFF --> GOLIBS
    SDUIBFF --> GOAPPKIT
    SDUIBFF --> KMPBFF
  end

  subgraph WEB_FRONTEND["Web & PWA (react-libs)"]
    UI["@abeta.dev/ui\n(leaf subpaths: card, button, switch, badge, utils)"]
    AUTH["@abeta.dev/auth\n(AuthClient, createAuthenticatedFetch)"]
    PUSH_WEB["@abeta.dev/push\n(., ./fcm, ./sw, ./react)"]
    WEBAPP["Consumer Web / PWA App\n(Next.js / Vite + root /sw.js)"]

    PUSH_WEB -. "optional peer (./react UI)" .-> UI
    PUSH_WEB -. "optional peer (logout bridge)" .-> AUTH
    WEBAPP --> PUSH_WEB
    WEBAPP --> UI
    WEBAPP --> AUTH
  end

  subgraph KMP_CLIENTS["Native Mobile & Desktop (kmp)"]
    KMPCORE["kmp :core, :network, :database, :state"]
    KMPUI["kmp :ui-atoms, :action-engine, :sdui-contracts"]
    KMPPUSH["kmp :push\n(commonMain + androidMain + iosMain + desktopMain)"]
    MOBILEAPP["Android / iOS / Desktop App"]

    KMPPUSH --> KMPCORE
    MOBILEAPP --> KMPPUSH
    MOBILEAPP --> KMPUI
  end

  WEBAPP ==>|"HTTPS REST (/v1/push/*, /v1/notifications/*)\n+ SSE (/v1/notifications/stream)"| SDUIBFF
  MOBILEAPP ==>|"HTTPS REST (/v1/push/*, /v1/notifications/*)\n+ SSE (Desktop) + Deep Links"| SDUIBFF
```

### Exact Connection Seams Between Every Pair of Libraries

| From → To | Connection Mechanism | Exact Contract / API Seam | Why This Seam Matters |
| :--- | :--- | :--- | :--- |
| **`go-app-kit/notifications` → `go-libs`** | Go module import (`go.mod`) | Uses `urlguard` for anti-SSRF push endpoint dialing, `workerpool` for broker concurrency, `piimask` / `redactSecrets` for token redaction, `retry` + `circuitbreaker` for provider resilience | Keeps `go-libs` 100% pure/domain-agnostic while giving Push enterprise SSRF & concurrency safety for free |
| **`sdui-bff` → `go-app-kit`** | Go module import (`go.mod`) | Instantiates `notifications.NewBroker(...)`, registers `WebPushSender` + `FCMSender` + `WhatsAppSender` + `EmailSender`, stores encrypted keys via `go-libs/fieldcrypto`, writes `consent.Receipt` on opt-in/revoke, dispatches via `outbox.Relay` | Single runtime service owns DB tables, secrets, and background workers; libraries stay stateless and testable |
| **`sdui-bff` → `go-whatsapp`** | Indirect via `go-app-kit/notifications` cascade | `EvaluateCascade` routes `PUSH` (0 cost) → `IN_APP` (0 cost) → `WHATSAPP_SESSION` (0 cost 24h window) → `WHATSAPP_TEMPLATE` / `DLT_SMS` / `EMAIL` on urgent delivery failure or user opt-out | Eliminates SMS/WhatsApp spend whenever a user has an active Web/Mobile push registration while guaranteeing urgent delivery |
| **`react-libs` (`@abeta.dev/push`) ↔ `@abeta.dev/auth`** | Optional peer / callback bridge (`bindAuthLogout`) | `PushClient` accepts `createAuthenticatedFetch(authClient, origin)` for origin-locked Bearer + CSRF requests, and subscribes to `authClient` logout transitions to invoke `pushClient.unsubscribe()` + `DELETE /v1/push/devices/{deviceId}` | Guarantees zero cross-user notification leakage on shared workstations/kiosks without hard-coupling `@abeta.dev/push` core to React or Auth |
| **`react-libs` (`@abeta.dev/push/react`) → `@abeta.dev/ui`** | Optional peer via **leaf subpaths only** (`@abeta.dev/ui/button`, `/card`, `/switch`, `/badge`, `/utils`) | Mirrors `@abeta.dev/india/react` leaf-import discipline; enforces zero barrel leaks in `check-leaf-imports.mjs`; reuses `getPlatformInfo()` iOS standalone detection | Non-UI consumers of `@abeta.dev/push` pay 0 KB of React/Radix UI; UI consumers get full Tailwind v4 tokens & WCAG 2.2 AA compliance |
| **`react-libs` (`@abeta.dev/push`) ↔ `sdui-bff`** | HTTPS JSON REST + Server-Sent Events (`EventSource`) | Calls `GET /v1/push/config`, `PUT /v1/push/devices`, `DELETE /v1/push/devices/{deviceId}`, `GET/PATCH /v1/push/preferences`, `GET /v1/notifications`, `POST /v1/push/receipts`, and `GET /v1/notifications/stream` | 100% identical wire contract to `kmp`; `MockPushAdapter` lets `react-libs` build & test before `sdui-bff` is live |
| **`kmp` (`:push`) ↔ `sdui-bff` & `kmp/bff`** | HTTPS JSON REST (Ktor `:network`) + SSE (Desktop) + Universal/App Links | Calls the **exact same `/v1/push/*` & `/v1/notifications/*` endpoints** with `transport: "fcm_android" \| "fcm_ios" \| "apns_ios"`; resolves `clickPath` via `:action-engine` (`:sdui-contracts`) | One backend notification event seamlessly opens the exact same screen across Web PWA, Android, iOS, and Desktop |
| **`react-libs` (`@abeta.dev/push`) → `@abeta.dev/analytics`** | Optional event callback (`onEvent`) | Emits `push_prompt_shown`, `push_permission_granted`, `push_permission_denied`, `push_subscribed`, `push_clicked` into `AnalyticsEngine` | Tracks opt-in funnel conversion & iOS Home-Screen drop-off without coupling push core to analytics |

### Per-Library Detailed Deliverables Checklist

#### A. `go-backend-libraries/go-libs` *(Minimal / Reuse)*
- Reuse existing `urlguard`, `fieldcrypto`, `sse`, `workerpool`, `tenantguard`, `ratelimit`, `idempotency`, `jwks`, `piimask`, `telemetry`.
- Optional additive export in `urlguard`: `DefaultWebPushHosts()` allowlist helper (zero breaking changes, 100% test coverage, passes `check_leaf_imports.sh`).

#### B. `go-backend-libraries/go-app-kit` *(Reusable Backend Push Engine)*
- `notifications/types.go`: add `ChannelPush` (`"PUSH"`), `ErrDeviceUnregistered`, `ErrPayloadTooLarge` (> 4,096 bytes guard).
- `notifications/webpush.go`: RFC 8291 (`aes128gcm`) + RFC 8292 (ES256 VAPID JWT) sender using `urlguard` SSRF-safe HTTP client, `TTL`, `Urgency`, `Topic`.
- `notifications/fcm.go`: FCM HTTP v1 sender (OAuth2 token source, platform overrides for Android/APNs/WebPush, `UNREGISTERED` error classification).
- `notifications/apns.go` *(optional)*: Direct APNs HTTP/2 `.p8` JWT sender.
- `notifications/push_registry.go`: `DeviceStore` interface, `PushDevice`, `PushPreferences`, `PushDispatcher` (fans out across active devices, respects `quiet_hours.go`, auto-prunes dead tokens on `ErrDeviceUnregistered`).
- `notifications/cascade.go`: extend `EvaluateCascade` with optional `HasActivePushDevice bool` so zero-cost `ChannelPush` is preferred before paid `WHATSAPP_TEMPLATE` / `DLT_SMS`.
- Tests: `go test -race ./...`, `100.0%` coverage (`check_coverage.sh`), `golangci-lint`, `check_leaf_imports.sh`, `check_secrets.sh`, docs + `llms*.txt` + CodeGraph sync.

#### C. `sdui-bff` *(Runtime API, Storage & Outbox Worker)*
- Postgres migrations: `push_devices` (`UNIQUE(tenant_id, device_id)` + `fieldcrypto` ciphertext columns), `push_preferences`, `notification_inbox`, `outbox_events`.
- `internal/infra/postgres/push_store.go`: implements `go-app-kit/notifications.DeviceStore`, `InboxStore`, and `outbox.Store`.
- `internal/usecase/push_service.go`: device register/revoke + `go-app-kit/consent.NewReceipt(...)` + inbox persistence + `go-libs/sse.Hub` live broadcast + background `outbox.Relay` worker calling `go-app-kit/notifications.Broker`.
- `internal/handler/push_handler.go`: Gin handlers for `/v1/push/*` & `/v1/notifications/*` behind `go-libs/jwks` + `tenantguard` + `ratelimit` + `idempotency`.

#### D. `react-libs` (`packages/push` → `@abeta.dev/push`)
- 4 subpaths: `@abeta.dev/push` (zero-React core + `VapidPushAdapter` + `MockPushAdapter`), `@abeta.dev/push/fcm` (optional `firebase` peer), `@abeta.dev/push/sw` (Service Worker lifecycle + `pushsubscriptionchange`), `@abeta.dev/push/react` (`PushProvider`, `useWebPush`, `useForegroundPush`, `useNotificationInbox`, `PushPermissionBanner`, `NotificationPreferencesCard`, `NotificationBellInbox`).
- Copyable root SW templates (`packages/push/templates/sw.js` & `firebase-messaging-sw.js`) + wired examples in `examples/nextjs-app-router` & `examples/vite-react-19`.
- Full repo gates: `check:truth` (Checks A–I), `check:types-packages` (8-package zero-`--ignore-rules` ATTW), `check:leaf-imports`, `verify:packed-consumers` (8 tarballs), Storybook stories + `axe-core` + `impeccable detect = []`, `CHANGELOG.md` + `packages/push/CHANGELOG.md`, `skills/react-libs-push/SKILL.md`, `llms*.txt`, `context-graph.json`, `rag-chunks.jsonl`, and `@abeta.dev/mcp`.

#### E. `kmp` (`abeta-kmp-kit`)
- New `:push` Gradle module (`commonMain` + `androidMain` + `iosMain` + `desktopMain`) registered in `settings.gradle.kts` and `:kmp-bom`.
- `:ui-atoms` + `:storybook`: Compose Multiplatform `PushPermissionBanner`, `NotificationPreferencesSheet`, `NotificationInboxItem` (WCAG AA across all theme presets + Light/Dark, 48dp targets, `LiveRegionMode.Polite`).
- `:action-engine` & `:sdui-contracts`: deep-link `clickPath` routing + optional SDUI push prompt action.
- Full repo gates: `./scripts/verify_all.sh` (`spotlessCheck`, `detekt`, `apiCheck`, `check`, `allMetadataJar`, `bundleAndroidMainAar`, headless sample app, Go BFF `-race`, CodeGraph/docs/Storybook freshness).

---

## 2. Complete Platform Coverage Matrix

Every platform has distinct browser/OS constraints. The architecture must handle **all 9 runtime environments** cleanly without crashes or dead UI prompts:

| Platform / Runtime | Transport Protocol | Permission & Install Gate | Background Delivery | Foreground Behavior | Key Gotchas & Required Handling |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Desktop Web — Chrome / Edge / Brave / Opera** | W3C Web Push (VAPID) or FCM Web (uses W3C VAPID underneath) | User gesture strongly recommended; prompting on load triggers Chromium Quiet Permission UI suppression | Service Worker `push` event (`userVisibleOnly: true`) | Tab open: SW receives push or FCM `onMessage`; suppress duplicate OS banner when tab is visible | Supports `image`, `actions` (up to 2 buttons), `badge`, `tag`, `renotify`. Incognito blocks Push API (`Notification.permission === 'denied'`). |
| **Desktop Web — Firefox** | W3C Web Push via Mozilla Autopush (or FCM Web) | Strict user-gesture requirement (Firefox blocks unsolicited `requestPermission()`) | Service Worker `push` event | Same SW/foreground split | Requires explicit `TTL` header on every push request. Action buttons have limited OS support. |
| **Desktop Web — Safari (macOS 16+ Ventura+)** | Standard W3C Web Push via Apple `web.push.apple.com` (VAPID) | **Mandatory** user click gesture; rejects calls outside click handler | Service Worker `push` event | Same SW/foreground split | Legacy Safari Website Push API is deprecated — use standard W3C Web Push. Does not render `image` or action buttons identically to Chrome. |
| **Mobile Web — Android (Chrome / Edge / Samsung Internet)** | W3C Web Push (VAPID) or FCM Web | Works in **both** normal browser tabs and installed PWAs; better retention as installed PWA/TWA | Service Worker wakes device via FCM/Android relay | Active tab toast + optional OS notification | Respects Android OS Doze mode (`Urgency: high` only for time-sensitive alerts like approvals/security). |
| **Mobile Web — iOS & iPadOS Safari (16.4+)** | Standard W3C Web Push via Apple `web.push.apple.com` (VAPID) | **ONLY works when installed to Home Screen as a Standalone PWA** (`manifest.json` `"display": "standalone"`). Regular Safari tabs have `PushManager === undefined`! | Service Worker `push` event + `navigator.setAppBadge()` | Active PWA toast + badge sync | **Critical:** Detect `isIOS && !isStandalone` (already in `getPlatformInfo()`) and show "Add to Home Screen" guide *first*. **Never** send silent pushes (`userVisibleOnly: true`); 3 silent pushes cause WebKit to revoke the subscription permanently. |
| **In-App Browsers / WebViews** *(Instagram, LinkedIn, WhatsApp, WKWebView)* | **Unsupported** (`PushManager` / `Notification` absent) | Do **not** render push opt-in banners | None | In-App Notification Inbox polling / SSE | Detect cleanly via `getWebPushSupport().reason === 'unsupported_browser'`; fall back to Email / WhatsApp (`go-whatsapp`). |
| **Native Android (`kmp` `androidMain`)** | FCM HTTP v1 API | Android 13+ (`API 33`): runtime `POST_NOTIFICATIONS` permission with soft-ask dialog | `FirebaseMessagingService` (OS renders `notification` payload or app renders `data` payload) | `onMessageReceived` renders in-app snackbar/banner + refreshes inbox | Must define **Notification Channels** (`security`, `approvals`, `billing`, `updates`) on startup. Handle `onNewToken` rotation. Guard OEM battery savers (Xiaomi/Oppo/Vivo) by keeping critical events in the Inbox. |
| **Native iOS & iPadOS (`kmp` `iosMain`)** | APNs HTTP/2 (direct `.p8` key or via FCM HTTP v1 bridge) | `UNUserNotificationCenter.requestAuthorization` (supports `.provisional` quiet delivery before full opt-in) | APNs wakes OS; **Notification Service Extension (NSE)** intercepts `mutable-content: 1` for rich images & delivery acks | `willPresent` delegate controls banner/sound vs in-app toast | Separate APNs Sandbox (debug) vs Production (TestFlight/App Store) environments. Keep `.p8` key (never expires, unlike `.p12`). |
| **Native Desktop (`kmp` `desktopMain` — macOS / Windows / Linux)** | Persistent WebSocket / SSE from `sdui-bff` + Inbox sync (no universal cloud push relay for JVM) | OS notification permission on macOS (`UNUserNotificationCenter`) / automatic on Windows/Linux | Delivered on reconnect via missed-inbox catch-up | Native OS Toast/Banner + in-app inbox badge | Uses the exact same `CanonicalNotificationPayload` and read-state cursors as Web and Mobile. |

---

## 3. End-to-End Architecture & Control Flows

### 3.1 System Topology Across All Repositories

```mermaid
flowchart TD
  EVENT["Domain Event Producers\n(Orders, Invoices, Auth, Talent)"] --> ENGINE["Notification Broker & Cascade\n(go-app-kit/notifications)"]
  ENGINE --> PREF["Policy, Quiet Hours & Consent\n(go-app-kit/notifications + consent)"]
  PREF --> INBOX["Durable Notification Inbox\n(sdui-bff PostgreSQL + go-libs/sse)"]
  PREF --> OUTBOX["Transactional Outbox & Relay\n(go-app-kit/outbox + go-libs/workerpool)"]

  OUTBOX --> VAPID["W3C VAPID Sender\n(go-app-kit/notifications/webpush.go\n+ go-libs/urlguard Anti-SSRF)"]
  OUTBOX --> FCM["FCM HTTP v1 Sender\n(go-app-kit/notifications/fcm.go)"]
  OUTBOX --> APNS["Direct APNs HTTP/2 Sender\n(Optional go-app-kit/notifications/apns.go)"]
  OUTBOX --> FALLBACK["Existing Cascade Fallbacks\n(go-whatsapp / Email / DLT SMS)"]

  VAPID --> WEB_RELAY["Browser Push Services\n(Apple Web Push / Mozilla / Google)"]
  FCM --> WEB_RELAY
  FCM --> MOBILE_RELAY["Mobile Push Relays\n(Android FCM / iOS APNs Bridge)"]
  APNS --> MOBILE_RELAY

  WEB_RELAY --> PWA["Web & PWA Clients\n(@abeta.dev/push + Service Worker)"]
  MOBILE_RELAY --> KMP["Native Mobile Apps\n(kmp Android + iOS)"]
  INBOX --> DESKTOP["Desktop / WebView / All Clients\n(SSE / Inbox REST Sync)"]

  PWA -->|"Register / Unregister / Receipts"| BFF["Authenticated BFF API\n(sdui-bff / Go API)"]
  KMP -->|"Register / Unregister / Receipts"| BFF
  BFF --> INBOX
```

### 3.2 Registration, Delivery, Interaction & Logout Teardown Sequence

```mermaid
sequenceDiagram
  participant User
  participant UI as Soft-Ask UI (@abeta.dev/push/react)
  participant Client as PushClient (@abeta.dev/push)
  participant SW as Root Service Worker (/sw.js)
  participant BFF as Backend API (sdui-bff / Go)
  participant Worker as Push Worker (go-backend-libraries)
  participant Relay as Push Relay (Apple / Google / Mozilla)

  User->>UI: Clicks "Enable Notifications" (explicit user gesture)
  UI->>Client: subscribe() (single-flight mutex)
  Client->>BFF: GET /v1/push/config (vapidPublicKey, transports)
  Client->>SW: navigator.serviceWorker.register("/sw.js")
  Client->>User: Notification.requestPermission()
  User-->>Client: "granted"
  Client->>SW: pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })
  SW-->>Client: PushSubscription (endpoint, p256dh, auth)
  Client->>BFF: PUT /v1/push/devices (Bearer + CSRF + deviceId)
  BFF->>BFF: Validate SSRF-safe endpoint + bind (tenant_id, user_id)
  BFF-->>Client: 200 OK (deviceRecordId)

  Note over Worker,Relay: Later, a domain event fires (e.g., PO Approved)
  Worker->>Worker: Persist in notification_inbox + check preferences/quiet hours
  Worker->>Relay: Encrypted Web Push / FCM v1 (TTL, Urgency, Topic)
  alt Relay returns 404 / 410 / UNREGISTERED
    Worker->>BFF: Mark device revoked_at = NOW() (dead-token pruning)
  else Relay accepts (201 / 200)
    Relay->>SW: push event (JSON envelope <= 4 KB)
    alt App tab is visible (foreground)
      SW->>Client: postMessage(payload) -> in-app Toast + inbox refresh
    else App is backgrounded / closed
      SW->>User: registration.showNotification(title, options)
      User->>SW: notificationclick -> origin-verified focus/openWindow(clickUrl)
      SW->>BFF: POST /v1/push/receipts (keepalive: clicked)
    end
  end

  Note over Client,BFF: Critical Shared-Device Security on Logout
  User->>Client: AuthClient.logout() -> pushClient.unsubscribe()
  Client->>SW: subscription.unsubscribe() / deleteToken()
  Client->>BFF: DELETE /v1/push/devices/{deviceId}
```

### 3.3 Client Permission & Support State Machine (`@abeta.dev/push`)

```mermaid
stateDiagram-v2
  [*] --> checking
  checking --> unsupported: No SW / PushManager / Insecure HTTP / WebView
  checking --> requires_ios_install: iOS Safari && !isStandalone
  checking --> denied: Notification.permission == "denied"
  checking --> prompt_ready: Notification.permission == "default"
  checking --> subscribed: Active subscription synced to backend
  checking --> prompt_ready: Permission granted but unsubscribed

  requires_ios_install --> checking: Opened from Home Screen (isStandalone == true)
  prompt_ready --> subscribing: User clicks Enable (explicit gesture)
  subscribing --> subscribed: Adapter subscribe + BFF PUT 200
  subscribing --> denied: User declines OS prompt
  subscribing --> error: SW registration or network failure
  error --> subscribing: User retries

  subscribed --> unsubscribing: User disables or Auth logout
  unsubscribing --> prompt_ready: Local revoke + BFF DELETE
```

---

## 4. Phase 0: Cross-Repo Canonical Wire Contract

Freeze this contract **before writing backend or frontend code**. Both `react-libs` and `kmp` implement against these exact JSON schemas.

### 4.1 REST API Surface (Authenticated via `@abeta.dev/auth` Bearer/Cookie + CSRF)

| Method & Route | Purpose | Auth & Guardrails |
| :--- | :--- | :--- |
| `GET /v1/push/config` | Returns `vapidPublicKey`, enabled transports (`["web_vapid", "fcm_web"]`), available categories, and feature flag state | Authenticated (or public tenant config, cacheable `max-age=300`) |
| `PUT /v1/push/devices` | Idempotent upsert of a browser/mobile push registration keyed by client-generated stable `deviceId` (UUID) | Authenticated + CSRF; validates SSRF-safe endpoint / token format; binds to `(tenantId, userId)` |
| `DELETE /v1/push/devices/{deviceId}` | Revokes device registration on opt-out or **auth logout** | Authenticated + CSRF (must check `device.userId === session.userId`) |
| `GET /v1/push/preferences` | Fetch user's per-category push toggles and quiet hours (`timezone`, `startHour`, `endHour`) | Authenticated |
| `PATCH /v1/push/preferences` | Partial update of category toggles / quiet hours | Authenticated + CSRF |
| `GET /v1/notifications?cursor=&limit=` | Paginated durable **Notification Inbox** + `unreadCount` | Authenticated |
| `POST /v1/notifications/read` | Mark one or all notifications read (syncs badge count across devices) | Authenticated + CSRF |
| `POST /v1/push/receipts` | Best-effort `delivered` / `clicked` / `dismissed` telemetry (accepts `keepalive` / `sendBeacon`) | Authenticated (or short-lived signed `receiptToken` for SW clicks when cookie is unavailable) |
| `POST /v1/push/test` *(non-prod / admin only)* | Triggers a real end-to-end test push to the caller's registered `deviceId` | Strictly rate-limited; disabled or admin-gated in production |

### 4.2 Canonical Device Registration Schema (`PUT /v1/push/devices`)

```typescript
export type PushTransport =
  | "web_vapid"
  | "fcm_web"
  | "fcm_android"
  | "fcm_ios"
  | "apns_ios";

export type PushPlatform =
  | "web_desktop"
  | "web_android"
  | "web_ios_pwa"
  | "android"
  | "ios"
  | "desktop";

export interface RegisterPushDeviceRequest {
  /** Stable client-generated UUID per browser profile / app install (idempotency key). */
  deviceId: string;
  transport: PushTransport;
  platform: PushPlatform;
  /** Required when transport === "web_vapid". */
  webPush?: {
    endpoint: string;
    expirationTime?: number | null;
    keys: {
      p256dh: string;
      auth: string;
    };
  };
  /** Required when transport is "fcm_web" | "fcm_android" | "fcm_ios" | "apns_ios". */
  token?: string;
  /** BCP-47 locale for localized titles/bodies (e.g. "en-IN", "hi-IN"). */
  locale?: string;
  /** IANA timezone for quiet-hours enforcement (e.g. "Asia/Kolkata"). */
  timezone?: string;
  appVersion?: string;
}
```

### 4.3 Canonical Push Payload Envelope (Strict `<= 4 KB` Limit Across W3C, FCM & APNs)

> [!WARNING]
> **Payload Size & Privacy Rule:** W3C Web Push, FCM, and APNs all cap push payloads at **4,096 bytes** (and Apple Web Push counts overhead). Never embed large JSON blobs or sensitive PII (OTPs, Aadhaar/PAN, bank balances, medical notes) in push payloads — lock screens are visible without unlocking the device. Send a concise, non-sensitive summary + `notificationId`, and fetch full details after authenticated app open.

```typescript
export type PushPriority = "low" | "normal" | "high";

export interface CanonicalNotificationPayload {
  /** Schema version for forward compatibility. */
  v: 1;
  /** Durable ID matching notification_inbox.id (used for dedupe & read receipts). */
  notificationId: string;
  /** Logical category for preferences & Android Notification Channels. */
  category: "security" | "approvals" | "billing" | "messages" | "system";
  title: string;
  body: string;
  /** Relative app path (e.g. "/orders/PO-4821") — resolved against allowed origin only. */
  clickPath: string;
  /** Grouping/replacement tag (e.g. "order-PO-4821") to collapse repeated updates. */
  tag?: string;
  /** Absolute HTTPS image/icon URLs from trusted CDN only. */
  iconUrl?: string;
  imageUrl?: string;
  /** Optional quick action buttons (max 2 for cross-browser safety). */
  actions?: Array<{
    action: string;
    title: string;
    clickPath: string;
  }>;
  /** Current total unread count for navigator.setAppBadge() / iOS & Android badges. */
  badgeCount?: number;
  priority: PushPriority;
  /** ISO-8601 UTC timestamp. */
  sentAt: string;
  /** Optional short-lived opaque token so SW click receipts work without reading JWTs. */
  receiptToken?: string;
}
```

---

## 5. Phase 1: Backend Architecture (`go-libs`, `go-app-kit` & `sdui-bff`)

### 5.1 PostgreSQL Schema (`sdui-bff` Migrations)

- **`push_devices`**: `id (uuid PK)`, `tenant_id`, `user_id`, `device_id (uuid)`, `transport`, `platform`, `endpoint_hash (sha256)`, `endpoint_encrypted`, `p256dh_encrypted`, `auth_encrypted`, `token_encrypted` *(all encrypted at rest via `go-libs/fieldcrypto`)*, `locale`, `timezone`, `app_version`, `failure_count (int default 0)`, `last_seen_at`, `revoked_at (nullable)`, `created_at`, `updated_at`.
  - Unique constraint on `(tenant_id, device_id)` so re-registration on the same device cleanly rebinds ownership if a different user signs in on a shared machine (preventing cross-user leaks!).
- **`push_preferences`**: `(tenant_id, user_id)` PK, `global_enabled (bool)`, `categories (jsonb)`, `quiet_hours_enabled (bool)`, `quiet_start_min (int)`, `quiet_end_min (int)`, `timezone`, `updated_at`.
- **`notification_inbox`**: `id (uuid PK)`, `tenant_id`, `user_id`, `category`, `title`, `body`, `click_path`, `metadata (jsonb)`, `read_at (nullable)`, `created_at`.
- **`outbox_events`** *(managed via existing `go-app-kit/outbox`)* + **`push_deliveries`** ledger: `id (uuid PK)`, `notification_id`, `device_id`, `status (pending | sent | failed | pruned)`, `attempt_count`, `next_attempt_at`, `provider_status_code`, `provider_error`, `created_at`, `updated_at`.
  - Unique constraint on `(notification_id, device_id)` guarantees **at-most-once delivery per device** during worker retries.

### 5.2 Go Transport Adapters (`go-app-kit/notifications`)

1. **`WebPushSender` (`notifications/webpush.go` — Zero SaaS Lock-In):**
   - Implements existing `notifications.Sender` interface (`Channel() == ChannelPush`).
   - Implements RFC 8291 (`aes128gcm` content encryption) + RFC 8292 (ES256 VAPID `Authorization: vapid t=..., k=...`).
   - Always sets `TTL` (mandatory for Firefox Autopush, e.g. `86400` normal / `300` time-sensitive), `Urgency` (`very-low` | `low` | `normal` | `high`), and `Topic` (from `tag`, <= 32 URL-safe chars) so relays collapse queued updates while a device is offline.
   - **Mandatory Anti-SSRF Guard (CRITICAL — reuses `go-libs/urlguard`):** Because the Web Push `endpoint` URL originates from an untrusted browser, `urlguard` validates every `endpoint` at registration *and* right before dialing:
     - Enforce `https://` scheme and default port `443` only.
     - Restrict hostnames to verified push relay domains (`fcm.googleapis.com`, `updates.push.services.mozilla.com`, `web.push.apple.com`, `*.push.apple.com`, `*.notify.windows.com`, `android.googleapis.com`) — configurable allowlist for tests.
     - Use `go-libs/urlguard`'s post-DNS dialer `Control` hook to block loopback, link-local (`169.254.0.0/16` cloud metadata), and RFC 1918/ULA private IPs (prevents DNS rebinding SSRF!).
2. **`FCMSender` (`notifications/fcm.go` — Firebase HTTP v1 API):**
   - Implements `notifications.Sender` using `https://fcm.googleapis.com/v1/projects/{projectId}/messages:send` with Google OAuth2 short-lived bearer tokens (never the retired legacy FCM server key API).
   - Maps `CanonicalNotificationPayload` into platform-specific overrides (`android.notification.channel_id`, `apns.payload.aps.mutable-content: 1`, `apns.payload.aps.badge`, `webpush.fcm_options.link`).
3. **`APNSSender` (`notifications/apns.go` — Optional Direct Apple Path):**
   - HTTP/2 with stateless ES256 `.p8` JWT refreshed every 45 minutes, `apns-collapse-id`, `apns-expiration`, and automatic sandbox vs production host selection.

### 5.3 Dead-Token Pruning, Backoff & Observability

- **Immediate Prune (`revoked_at = NOW()`):** Web Push `404` / `410`; FCM v1 `UNREGISTERED` / `INVALID_ARGUMENT` (bad registration token); APNs `410 Unregistered` / `400 BadDeviceToken`.
- **Retry with Jittered Exponential Backoff:** `429 Too Many Requests` (honoring `Retry-After`) and `500`/`502`/`503`/`504`, capped at e.g. 5 attempts within `TTL`.
- **Quiet Hours & Security Override:** Non-urgent categories (`billing`, `updates`) defer or stay inbox-only during quiet hours; `category: "security"` (new sign-in, password reset) bypasses quiet hours.
- **Zero-PII Logging & Metrics:** Never log `endpoint`, `p256dh`, `auth`, or FCM tokens in plain text (log `endpoint_hash[:12]` only). Emit OTel counters/histograms: `push.delivery.attempts`, `push.delivery.latency_ms`, `push.devices.pruned`, `push.receipts.clicked`.

---

## 6. Phase 2: Frontend Web & PWA SDK (`react-libs` → `@abeta.dev/push`)

### 6.1 Package Structure & Zero-Bloat Subpaths

Follows every `react-libs` invariant (dual ESM/CJS + DTS, zero `--ignore-rules` in `attw`, zero `'use client'` in universal bundles, optional peer isolation verified by `check-leaf-imports.mjs`, and `exactOptionalPropertyTypes: true`):

```text
packages/push/
├── package.json              # Exports: ".", "./fcm", "./sw", "./react"
├── tsup.config.ts            # Race-free synchronous dist clean + 4 isolated builds
├── CHANGELOG.md              # Enforced by verify-release-version.mjs & Check A
├── README.md
└── src/
    ├── index.ts              # Pure universal/browser core (zero React, zero firebase)
    ├── types.ts              # Canonical wire contracts & adapter interfaces
    ├── support.ts            # getWebPushSupport() — SSR-safe, secure context, iOS standalone gate
    ├── crypto-utils.ts       # urlBase64ToUint8Array, serializePushSubscription, stable deviceId
    ├── url-guard.ts          # Same-origin / allowlist clickPath validator (blocks javascript:/open redirect)
    ├── push-client.ts        # Headless PushClient (single-flight mutex, state machine, BroadcastChannel sync)
    ├── adapters/
    │   ├── vapid.ts          # Zero-dep W3C Push API adapter (PushManager + SW)
    │   └── mock.ts           # Deterministic MockPushAdapter for Storybook & Vitest
    ├── fcm/
    │   └── index.ts          # FcmPushAdapter (optional peer: firebase >=10 || >=11; lazy-loaded)
    ├── sw/
    │   └── index.ts          # attachWebPushHandlers(self, opts): push, notificationclick, pushsubscriptionchange
    └── react/
        ├── index.ts          # 'use client' barrel
        ├── provider.tsx      # <PushProvider client={...} /> + useWebPush() + useForegroundPush()
        ├── push-permission-banner.tsx        # Soft-ask banner + iOS Add-to-Home-Screen + Denied recovery
        ├── push-permission-banner.stories.tsx
        ├── notification-preferences-card.tsx # Category toggles + quiet hours with backpressure
        └── notification-preferences-card.stories.tsx
```

### 6.2 Handling Subtle Browser & Framework Edge Cases

1. **Service Worker Origin Hosting (Next.js & Vite):**
   - Browsers forbid registering a Service Worker served from `node_modules`. Consumers host a thin root file (`/public/sw.js` or `/public/firebase-messaging-sw.js`) bundled with `@abeta.dev/push/sw` (or using a copyable zero-build template shipped in `packages/push/templates/sw.js`).
   - Serve `/sw.js` with `Cache-Control: no-cache, no-store, must-revalidate` and `Content-Type: application/javascript; charset=utf-8` so updates roll out cleanly without stale SW lock-in.
2. **Silent Browser Key Rotation (`pushsubscriptionchange`):**
   - `@abeta.dev/push/sw` listens for the W3C `pushsubscriptionchange` event, automatically re-subscribes with the stored `applicationServerKey`, and notifies the app/BFF via `PUT /v1/push/devices` so subscriptions don't silently go dark.
3. **Foreground vs Background Deduplication:**
   - Inside the SW `push` handler, inspect `clients.matchAll({ type: 'window', includeUncontrolled: true })`.
   - If a same-origin tab is currently focused (`client.visibilityState === 'visible'`), post the `CanonicalNotificationPayload` via `client.postMessage(...)` so `useForegroundPush()` renders a clean `@abeta.dev/ui` toast/Sonner and updates the Inbox without duplicating an OS banner.
   - If no tab is focused, call `self.registration.showNotification(...)` and update `navigator.setAppBadge(payload.badgeCount)` (guarded for browsers that support the Badging API).
4. **Auth Logout & Cross-Tab Synchronization:**
   - Expose a 1-line integration helper with `@abeta.dev/auth`: whenever `AuthClient` transitions to `unauthenticated` (logout or cross-tab invalidation), `pushClient.unsubscribe()` revokes the local subscription/FCM token and sends `DELETE /v1/push/devices/{deviceId}`.
   - Use `BroadcastChannel` (`abeta-push-sync`) so enabling/disabling notifications in Tab A immediately updates the UI badge/toggle state in Tab B.
5. **Accessibility (WCAG 2.2 AA) & `/impeccable` Design Standards:**
   - Soft-ask banner (`PushPermissionBanner`): semantic tokens only (`DESIGN.md`), `>= 44×44px` touch targets, dismissible with persistent cooldown (e.g. don't re-nag for 14 days after dismiss), `aria-live="polite"`, `aria-busy` on the Enable button while subscribing, `motion-reduce:animate-none`.
   - iOS Safari non-standalone mode: renders clear step-by-step "Tap Share → Add to Home Screen" guidance (never a broken "Enable" button that silently fails).
   - Denied state: explains how to re-enable notifications in browser site settings without dead-end buttons.

---

## 7. Phase 3: Native Mobile & Desktop (`kmp`)

Once Phase 0 (Contract) and Phase 1 (Backend) exist, `kmp` integrates with zero backend changes:

- **`commonMain`:** `PushGateway` interface + `PushTokenSynchronizer` calling `PUT /v1/push/devices` on login/token refresh and `DELETE /v1/push/devices/{deviceId}` on logout, plus `NotificationInboxRepository` for `GET /v1/notifications`.
- **`androidMain`:**
  - `FirebaseMessagingService` subclass handling `onNewToken` and `onMessageReceived`.
  - Pre-register OS `NotificationChannel`s mapped 1:1 to `CanonicalNotificationPayload.category` (`security`, `approvals`, `billing`, `messages`, `system`).
  - Android 13+ (`Build.VERSION_CODES.TIRAMISU`) soft-ask dialog before requesting `Manifest.permission.POST_NOTIFICATIONS`.
  - Android App Links resolving `clickPath` directly into the Compose navigation graph.
- **`iosMain`:**
  - `UNUserNotificationCenterDelegate` handling foreground presentation (`willPresent`) and tap routing (`didReceive`).
  - APNs device token registration bridged via FCM (or direct `.p8` APNs) + `mutable-content: 1` **Notification Service Extension (NSE)** for rich images and delivery receipts.
  - Universal Links resolving `clickPath` identically to Web & Android.
- **`desktopMain`:**
  - Subscribes to `sdui-bff` WebSocket/SSE stream + inbox sync, displaying native OS notifications and keeping unread badges in sync across devices.

---

## 8. Security, Privacy & Abuse Threat Model

| Threat Vector | Impact | Mandatory Mitigation |
| :--- | :--- | :--- |
| **SSRF via Web Push `endpoint`** | Attacker registers `endpoint: "http://169.254.169.254/latest/meta-data"` to probe internal VPC/cloud metadata from Go backend | Enforce HTTPS port 443, hostname allowlist for known browser push relays, and post-DNS non-private IP dialer guard in `go-backend-libraries/push` |
| **Shared-Device Notification Leakage** | User A logs out; User B logs in on same kiosk/laptop and sees User A's approval/billing notifications | `AuthClient.logout()` calls `pushClient.unsubscribe()` + `DELETE /v1/push/devices/{deviceId}`; backend unique constraint on `(tenant_id, device_id)` reassigns/revokes previous user binding on re-register |
| **Open Redirect / Phishing via `clickPath`** | Crafted payload sends user to `javascript:` or external phishing domain on click | Backend accepts only relative `clickPath` (`/...`); SW validates resolved URL `url.origin === self.location.origin` (or explicit allowlist) before `clients.openWindow` |
| **Sensitive PII Exposure on Lock Screen** | OTPs, PAN/GSTIN, invoice amounts, or confidential HR details displayed on locked phones | Strict policy: push payload carries generic title/body + `notificationId`; sensitive fields stay behind authenticated API fetch |
| **Permission Fatigue / Domain Penalty** | Calling `requestPermission()` on page load causes Chrome Quiet UI / permanent user blocks | Soft-ask UI gate mandatory; 14-day dismiss cooldown; explicit click gesture verified before calling browser permission API |
| **Secret Leakage (VAPID / Firebase SA / APNs `.p8`)** | Full impersonation of push sender | Secrets live strictly in server secret manager; TruffleHog / secret-scanning CI blocks any private key from entering git; VAPID key rotation supports dual public keys during transition |
| **DPDP Act (India) / GDPR Consent & Erasure** | Regulatory non-compliance | Store explicit opt-in timestamp + revocation timestamp in `push_devices` & `push_preferences`; cascade-delete on account deletion |

---

## 9. Verification & End-to-End Testing Strategy

1. **Backend (`go-backend-libraries` & `sdui-bff`):**
   - Unit tests (`-race`, 100% coverage): RFC 8291 encryption vectors, VAPID JWT signing, SSRF dialer rejecting loopback/RFC1918/metadata IPs, dead-token pruning on `404`/`410`/`UNREGISTERED`, quiet-hours timezone boundaries, idempotent delivery deduplication.
   - Integration tests against local mock HTTP/2 push relay + Postgres outbox worker.
2. **Frontend (`react-libs` `@abeta.dev/push`):**
   - Unit & hook tests (Vitest + JSDOM): full permission state machine, iOS non-standalone vs standalone detection, single-flight subscribe mutex, logout teardown, `urlBase64ToUint8Array`, `sanitizePushUrl` XSS/open-redirect attacks, `FcmPushAdapter` mocked lazy import, `attachWebPushHandlers` SW event tests (`push`, `notificationclick`, `pushsubscriptionchange`).
   - Storybook stories + automated `axe-core` WCAG 2.2 AA tests + `/impeccable` audit (`0` findings).
   - Repo CI gates: `check:leaf-imports` (prove `firebase` never leaks into default `@abeta.dev/push` or `@abeta.dev/ui`), zero-`--ignore-rules` `attw`, `verify:packed-consumers`, `check:truth` (Checks A–I), `llms*.txt` + `context-graph.json` + `rag-chunks.jsonl` + `@abeta.dev/mcp` + `SKILL.md` sync.
3. **Real-Device E2E Matrix (Mandatory Before GA):**
   - Chromium Playwright test verifying real Service Worker registration + simulated push event + click navigation.
   - Physical iOS 16.4+ iPhone: verify Safari tab shows "Add to Home Screen" guide → install to Home Screen → grant permission → receive background push + badge count → tap opens deep link.
   - Physical Android 13+ device: verify Chrome PWA push AND native `kmp` FCM push + `POST_NOTIFICATIONS` prompt + Notification Channel routing.
   - macOS Safari 16+ desktop: verify user-gesture permission prompt + background push delivery.

---

## 10. Proposed Phased Execution Plan

| Phase | Target Repo(s) | Deliverables | Exit Gate |
| :---: | :--- | :--- | :--- |
| **Phase 0** | Shared Spec (`docs/`) | Freeze REST endpoints, JSON schemas, `CanonicalNotificationPayload`, category taxonomy, and deep-link rules | Stakeholder sign-off on contract |
| **Phase 1** | `go-libs` *(minor)* + `go-app-kit` + `sdui-bff` | Extend `go-app-kit/notifications` (`webpush.go`, `fcm.go`, optional `apns.go`, `push_registry.go`, push-first `EvaluateCascade`), wire `go-app-kit/outbox` + `go-app-kit/consent` + `go-libs/{urlguard,fieldcrypto,sse}` into `sdui-bff` (`/v1/push/*`, `/v1/notifications/*`, `/v1/notifications/stream`) | `-race`, `100.0%` coverage in `go-app-kit`, `golangci-lint`, `check_leaf_imports.sh`, staging `/v1/push/test` delivers real Web Push & FCM |
| **Phase 2** | `react-libs` (`@abeta.dev/push`) | 8th workspace package (`./`, `./fcm`, `./sw`, `./react`), soft-ask, preferences & bell inbox UI, Storybook stories, SW templates, starter examples, AI/RAG/MCP/skills/changelog sync | All CI Truth Gates (Checks A–I), zero-`--ignore-rules` `attw`, 8-package packed consumer tests, `impeccable detect = []` |
| **Phase 3** | `kmp` (`:push`, `:ui-atoms`, `:action-engine`, `:storybook`) | New `:push` module (`commonMain` + `androidMain` FCM/Channels/API-33 + `iosMain` APNs/NSE + `desktopMain` SSE/OS alerts), Compose UI atoms + Storybook, deep-link routing | `./scripts/verify_all.sh` green + physical iOS, Android & Desktop E2E checklist signed off |

---

## 11. Decisions Needed Before Any Coding Begins

Please confirm your preferences on these 5 decisions before we move into Phase 0 / implementation:

1. **Primary Transport Strategy for Web:**
   - **Recommended:** **W3C Web Push (VAPID) as default zero-dependency transport** + **optional `@abeta.dev/push/fcm` adapter** for teams already standardized on Firebase (gives zero vendor lock-in for Web while supporting unified FCM for teams that want one dashboard).
   - *Alternative:* FCM-only everywhere (simpler single backend sender, but requires Firebase SDK on Web and Google dependency for all Web pushes).
2. **React Package Placement:**
   - **Recommended:** New dedicated `@abeta.dev/push` workspace package (`packages/push`) in `react-libs`.
   - *Alternative:* Subpaths inside `@abeta.dev/ui` (`@abeta.dev/ui/push`, `@abeta.dev/ui/push/fcm`).
3. **In-App Notification Inbox Scope:**
   - Should Phase 1–2 include the persistent **Notification Inbox + Bell UI (`NotificationBellInbox`)** alongside push delivery *(recommended — acts as the durable fallback for WebViews, denied permissions, and Desktop)*, or push-only first?
4. **Starting Repository:**
   - Do you want to **start Phase 1 in `go-backend-libraries` / `sdui-bff` first**, or **build Phase 2 (`@abeta.dev/push` in `react-libs`) in parallel using `MockPushAdapter`** once we commit this contract?
5. **Spec Location in Git:**
   - Should we commit this approved specification into `react-libs/docs/push-notifications-architecture.md` (mirroring `docs/analytics-architecture.md`) and mirror the wire contract into `go-backend-libraries`?
