# End-to-End Flows — Runtime, Build, Governance & AI Grounding

> **Grounding Step 3 of 6:** Read immediately after [`docs/architecture.md`](./architecture.md) and before [`docs/patterns.md`](./patterns.md).  
> **Purpose:** Map the exact runtime control paths and CI/release pipelines so agents reason over real dataflow before inspecting source files.

---

## 1. Auth Session Lifecycle & Guarded Fetch Flow (`@abeta.dev/auth`)

Headless session state lives inside `AuthClient` (`packages/auth/src/core/auth-client.ts`) and never leaks refresh tokens to `localStorage`.

```mermaid
sequenceDiagram
  participant App as Consumer App / React Hook
  participant Fetch as createAuthenticatedFetch
  participant Client as AuthClient (core)
  participant Coord as RefreshCoordinator (Cross-Tab)
  participant API as Backend Origin

  App->>Client: bootstrap()
  Client->>Client: increment epoch, optional persistence.load()
  Client->>API: single-flight refresh() (HttpOnly cookie)
  API-->>Client: accessToken + expiresAt (or 401 -> unauthenticated)
  App->>Fetch: fetch(url, { replay, isAccessExpired })
  Fetch->>Fetch: verify url.origin === expectedOrigin (redirect: 'error')
  Fetch->>Client: getAccessToken()
  Fetch->>API: request with Bearer token
  alt isAccessExpired(response) && replay provided
    Fetch->>Client: refresh() (deduplicated via refreshFlight mutex)
    Client->>API: refresh cookie exchange
    Fetch->>API: replay() once with fresh Bearer token
  end
  Note over Client,Coord: Logout or cross-tab 'invalidate' bumps epoch so stale in-flight refresh cannot restore a dead session.
```

- **Mutations (`login`, `signup`, `inspectActivation`):** Wrapped in `withCsrf(...)` to attach CSRF headers/tokens via the configured `CsrfProvider`.
- **Epoch Guard & Refresh Failure Classification:** Every state transition increments `epoch`. Any in-flight async call whose captured `epoch` is stale is discarded (`STALE_OPERATION`), preventing race conditions across logout or cross-tab invalidation. `AuthClient.refresh()` transitions to `reauth_required` only on terminal auth errors (`401`/`403`/`AuthRefreshError`), preserving sessions during transient offline or `5xx` network failures.
- **Origin Lock:** `createAuthenticatedFetch` rejects cross-origin targets (`TypeError`) and disables automatic redirects (`redirect: 'error'`) so Bearer tokens are never forwarded off-origin.
- **Client-Side Token Inspection, PKCE, RBAC, Feature Flags, OAuth State, Session Hint & RFC 8693 Impersonation (`packages/auth/src/core/{pkce,jwt,permissions,feature-flags,impersonation,oauth-state-store,session-hint}.ts`):** `generateOAuthState`, `generateCodeVerifier`, `generateCodeChallenge`, and `isValidRedirectUrl` provide zero-React RFC 7636 PKCE and fail-closed open-redirect validation from `@abeta.dev/auth/core`; `decodeJwtPayload`, `isTokenExpired`, and `getTokenSecondsRemaining` parse Web-standard Base64URL JWT claims without Node `crypto` (never substituting for server signature verification); `createPermissionEvaluator` evaluates role grants, wildcard `*` / `prefix:*` rules, deny-precedence overrides, and feature flags via `Map` lookup (prototype-pollution safe); `isFeatureEnabled` & `normalizeFeatureFlagMap` power abort-safe `FeatureFlagProvider` / `useFeatureFlags` / `useFeatureFlag` (`@abeta.dev/auth/react`) and `FeatureDisabledGuard`; `createOAuthStateStore` persists CSPRNG-issued (`issue()` via `crypto.getRandomValues`) single-use TTL-bounded OAuth CSRF state records in `sessionStorage` with fail-closed bounded in-memory fallback when storage throws; `createSessionHint` tracks a non-secret boolean UX presence flag (`"1"`) with cross-tab `"storage"` sync, `{ source: "local" | "storage" }` transition metadata, and `{ crossTabOnly: true }` subscription filtering to eliminate same-tab double-logout re-entrancy; `parseImpersonationClaim` parses RFC 8693 `act` claims fail-closed to `"read_only"` (clamping `expiresAt` to the tighter of `act.exp` and outer JWT `exp`), paired with `isImpersonationExpired` and the canonical non-dismissible `ImpersonationBanner` (also exported as the standalone zero-Radix leaf `@abeta.dev/auth/impersonation-banner` with `showActor`, `labels`, live expiry countdown + `onExpired`, `blockedMessage` assertive alert, and `placement`).

---

## 2. Behavioral Analytics Capture, Offline Queue & Flush Flow (`@abeta.dev/analytics`)

```mermaid
flowchart LR
  DOM["DomTracker\n(click/change delegation,\nPII & data-track-ignore filter)"] --> ENG["AnalyticsEngine\n(track, identify, logout)"]
  REACT["@abeta.dev/analytics/react\n(AnalyticsProvider, useAnalytics,\nPageViewTracker, TrackArea, useThrottledRoutePing)"] --> ENG
  SESS["SessionManager\n(anonymousId in localStorage,\n30m sessionId in sessionStorage)"] --> ENG
  ENG --> Q["AnalyticsQueue\n(batchSize=10, interval=5s,\noffline FIFO localStorage cap=1000)"]
  Q -->|"online / visibilitychange /\npagehide / beforeunload"| ADAPTERS["Adapters:\nHttpAdapter (sendBeacon/fetch)\nGoogleAnalyticsAdapter\nMixpanelAdapter\nConsoleAdapter"]
```

- **Server/RSC Safety:** `@abeta.dev/analytics` (`.`) contains zero React imports and guards browser globals (`window`, `document`, `localStorage`, `sessionStorage`), while `@abeta.dev/analytics/react` provides `'use client'` React bindings.
- **Resilience:** Failed flushes or `navigator.onLine === false` persist queued events into bounded FIFO `localStorage` and coalesce concurrent `flush()` calls. On `destroy()`, all registered `window`/`document` listeners are removed cleanly.
- **Runtime Error & Freeze Watchdog (`packages/analytics/src/error-watchdog.ts`):** `createRuntimeErrorWatchdog(config)` captures `window.onerror`, `unhandledrejection`, manual `recordApiError`, sliding-window API loops (`apiLoopDetection` / `recordApiRequest`), and optional heartbeat-drift main-thread freezes guarded by `document.hidden`, `visibilitychange`, `pagehide`, and `maxFreezeDriftMs` sleep-wake caps, with `isEnabled` consent checks, `sanitizeText` / `beforeSend` scrubbing, `ignoredStatuses`, fingerprint burst throttling, failed-batch re-queueing up to `maxQueueSize`, dynamic per-flush `getHeaders` and custom `formatPayload` hooks, and `navigator.sendBeacon` / `fetch(..., { keepalive: true })` flushing.
- **Field Observability Primitives (`packages/analytics/src/{consent,taxonomy,web-vitals,error-reporter,trace-context}.ts`):** While `consentRequired` is on (the default; `consentRequired: false` opts out) on `AnalyticsEngine`, zero `localStorage`/`sessionStorage` writes, `DomTracker` attachments, `adapter.onInit` calls, or offline queue flushes occur prior to `setConsent(true)`; initial consent resolves in the order: a choice stored under `consentStorageKey`, then Do Not Track / Global Privacy Control when `respectDoNotTrack` is on, then `initialConsent`, then the `consentRequired` default; when consent is already granted at startup, adapters get `onInit` and `setConsent(true)` before page tracking records the landing `page_view`; revoking consent via `setConsent(false)` clears buffered memory and offline storage queues immediately (`AnalyticsQueue.clear()`), stops `DomTracker`, tears down page tracking (restoring patched `history.pushState`/`replaceState` and removing the `popstate` listener) and removes the stored anonymous/session identifiers (`SessionManager.clearStorage()`, which also rotates the in-memory IDs), while `AnalyticsEngine.setConsent(granted)` propagates `adapter.setConsent?.(granted)` to registered adapters (GA4 Consent Mode v2 on `GoogleAnalyticsAdapter`, `setAnalyticsCollectionEnabled` on `FirebaseAnalyticsAdapter`) and `AnalyticsProvider` subscribes via `engine.subscribeConsent` to re-render consumers reactively with `consentGranted`. Typed event taxonomies (`defineAnalyticsTaxonomy`, `createTypedTracker`), zero-dependency Core Web Vitals (`observeWebVitals`, `createWebVitalsAnalyticsReporter`), scrubbed error boundary reporting (`createErrorBoundaryReporter`), and universal W3C Trace Context helpers (`createTraceparent`, `parseTraceparent`, `createObservabilityHeaders`) compose on top of the same consent-gated pipeline.

---

## 3. India Statutory Compliance & FinTech Rendering Flow (`@abeta.dev/india`)

1. **Pure Server / RSC / Node Computation (`@abeta.dev/india`):**
   - Validate inputs offline via checksum validators (`validateGSTIN` with ISO/IEC 7064 Mod-36 checksum / `computeGSTINCheckDigit` / `isValidGSTINChecksum`, `validatePAN`, `validateIFSC`, `validateFSSAI`, `validatePincode`, `validatePhoneIN`, `validateBankAccountIN`).
   - Compute deterministic tax splits (`calculateGstTdsPaise` pure BigInt integer-paise FY 2026-27 GST/TDS & Section 194R barter/benefit engine; `calculateGSTSplit` → intra-state CGST/SGST vs. inter-state IGST; `calculateTDS`), timezone-safe IST dates (`todayIST`, `formatISTDate`), exact integer-paise INR strings (`rupeesToPaise`, `paiseToRupees`, `formatPaiseInr`, `formatInrCompact`), statutory checks (`CASH_80G_LIMIT_PAISE`, `isCashDonationOver80GCap`, `resolveIncomeTaxActLabel` with `2026-04-01` IST cutoff), and regional currency formatting (`formatLakhs`, `formatCrores`).
   - Build validated NPCI UPI payment links via `generateUpiPayUri` / `validateUpiId` / `parseUpiPayUri` and resolve locations from `INDIA_STATES`, `INDIA_CITIES`, `INDIAN_LANGUAGES`.
2. **Interactive Client Presentation (`@abeta.dev/india/react` & `@abeta.dev/ui`):**
   - Pass pre-validated server props into `'use client'` cards (`AmountSummaryCardIndia`, `UpiQrCard`, `LanguageToggle`, `BilingualTooltip`). Optional peer dependency on `@abeta.dev/ui` guarantees backend Node consumers never install React or UI code.
   - Pair `useOfflineQueue` (with `SyncOutcome` 4xx-drop vs 5xx-retry separation, `dedupeKey`, bounded `maxItems`, and `storageError` surfacing) or headless `createOfflineRetryQueue` (`@abeta.dev/ui/utils`) with `NetworkStatusBanner` / `NetworkRetryState` for resilient offline mutation retry flows; use `useKeyedAsyncResource` and `useMutationAction` from `@abeta.dev/ui/hooks` for race-safe async data and double-submit locking; trap focus via `useFocusTrap` or `ResponsiveDialog`, navigate tabs via `AccessibleTabBar` + `getTabPanelProps`, display 5-tone WCAG AA statuses and expiry/SLA windows via `RagBadge` + `ExpiryAlertStrip` (backed by pure `normalizeRagTone` and `evaluateExpiryItem`), isolate widget crashes with `PanelErrorBoundary`, import/export spreadsheets safely via bounded `parseCsv` / `normalizeCsvHeader` and zero-dependency CWE-1236-safe `buildXlsxBlob` / `buildCsv`, and print invoices/certificates safely via `printHtmlDocument` (detached popup with `opener = null` → hidden iframe fallback on popup block).

---

## 4. Web Push Subscription, Service Worker & Live SSE Inbox Flow (`@abeta.dev/push`)

```mermaid
sequenceDiagram
  participant User as Browser / PWA
  participant Client as PushClient (@abeta.dev/push)
  participant SW as Service Worker (@abeta.dev/push/sw)
  participant BFF as sdui-bff@v0.6.0 (/api/v1/push/* & /notifications/*)

  User->>Client: bootstrap() -> GET /api/v1/push/config + /preferences
  User->>Client: subscribe() (explicit user click / soft-ask)
  Client->>SW: PushManager.subscribe(VAPID) or FcmPushAdapter
  Client->>BFF: PUT /api/v1/push/devices (endpoint/keys or FCM token)
  BFF-->>SW: RFC 8291/8292 Web Push or FCM v1 payload
  SW->>SW: sanitizePushUrl(clickPath) + showNotification + postMessage foreground
  User->>BFF: GET /api/v1/notifications/stream (SSE Last-Event-ID replay)
  BFF-->>User: Live unread badge & durable NotificationBellInbox updates
```

- **Auth Logout Coupling & Pre-Logout Revocation:** Call `await pushClient.preLogoutUnsubscribe()` immediately before `authClient.logout()` to issue authenticated `DELETE /api/v1/push/devices/:deviceId` while tokens are still valid and clear local subscription + `abeta_push_meta` IndexedDB (`clearPushDeviceMeta`), paired with `pushClient.bindAuthLogout(authClient, { localOnly: true })` so post-logout auth transitions clean up local state without firing a guaranteed-`401` server `DELETE` (default `bindAuthLogout(authClient)` preserves full remote + local unsubscribe).
- **Service Worker Window-Client Relay, Subpath Scope Isolation & Scoped SSE Reconnects:** `VapidPushAdapter` and `FcmPushAdapter` automatically infer and normalize trailing-slash `scope` from `serviceWorkerUrl` (`/admin/sw.js` → `/admin/`) and use exact-scope registration lookup so a root `'/'` SW never shadows a subpath SW. Both `attachWebPushHandlers` and the copyable `templates/sw.js` / `templates/firebase-messaging-sw.js` templates derive default `clickPath` from `self.registration.scope`, enforce subpath confinement on `notificationclick` (`scopePath`), partition `abeta_push_meta` IndexedDB keys per scope (`device:${scopePath}` with legacy `'device'` read fallback strictly on `'/'`), tag all relayed messages (`ABETA_PUSH_FOREGROUND`, `ABETA_PUSH_RECEIPT`, `ABETA_PUSH_SUBSCRIPTION_ROTATED`) with `scopePath` (verified alongside `event.source.scriptURL` inside `PushClient` and `VapidPushAdapter`), support `excludeScopePaths` / `self.ABETA_PUSH_EXCLUDE_SCOPES` so root `'/'` SWs never target `/admin/*` tabs, run click receipts concurrently (`Promise.all`) with `client.focus()`/`openWindow()` using bounded `AbortSignal.timeout(4000)`, omit fake `'sw'` sentinel `device_id` values, and fall back to non-secret `apiBaseUrl` (preserving subpath BFF prefixes such as `/api/admin`) / `apiOrigin` + `vapidPublicKey` persisted in IndexedDB when no Window client is open; the copyable templates also derive default `${scope}icons/icon-192.png` and `${scope}icons/badge-72.png` assets from `self.registration.scope`, whereas `attachWebPushHandlers` omits `icon`/`badge` unless `defaultIcon`/`defaultBadge` are explicitly passed. `startLeaderElectedSseStream`, `createTabLeaderElection` (with typed `post`/`onMessage` cross-tab bus, `close` alias, and automatic `localStorage` `storage`-event fallback when `BroadcastChannel` is unavailable — plus an isolated stream-scoped fallback bus for SSE fan-out), `useNotificationInbox`, and `NotificationBellInbox` accept optional `channelScope` for multi-tenant/multi-user tab isolation and `onReconnect` for automatic silent REST delta reconciliation after stream drops or serverless edge timeouts.
- **Open-Redirect Protection:** Both `sanitizePushUrl` and `attachWebPushHandlers` reject cross-origin, `//`, backslash, and ASCII-control-character `clickPath` targets before `clients.openWindow`/`navigate`.
- **Raster-Only Notification Asset Guard & Dual W3C/FCM Envelope Parsing:** `parsePushPayload`, `attachWebPushHandlers`, `templates/sw.js`, `templates/firebase-messaging-sw.js`, and `FcmPushAdapter.onForegroundMessage` normalize both flat W3C WebPush JSON and FCM HTTP v1 envelopes (`notification.*`, `data.*`, `fcmOptions.link`) and sanitize `iconUrl`, `badgeUrl`, and `imageUrl` (for both `showNotification` and foreground `ABETA_PUSH_FOREGROUND` / FCM relays, alongside sanitized `clickPath` and `actions[*].clickPath`) — permitting only safe relative paths or strict hierarchical `https:` (and loopback `http:`) URLs with valid RFC 1123/IPv6 hostnames, while rejecting `.svg`/`.svgz` (including multi-encoded, trailing-dot, encoded-delimiter, matrix-parameter, and whitespace-padded forms), root HTML `/` paths, `..` traversal, userinfo (`@`), port `:0`, trailing empty `:`, malformed `%XX` escapes, and raw/decoded control, `\p{Cf}`, or `U+2028`/`U+2029` characters, and omitting unsafe fallbacks.
- **i18n & Keyboard Dialog Trap (`@abeta.dev/push/react`):** `PushPermissionBanner`, `NotificationBellInbox`, and `NotificationPreferencesCard` accept full optional `labels` i18n maps; `NotificationBellInbox` traps `Tab`/`Shift+Tab` inside its `role="dialog"` panel, dismisses on `Escape`, and restores focus to the trigger button with zero runtime dependencies.

---

## 5. AI Agent Grounding & MCP Query Flow (`@abeta.dev/mcp`)

```mermaid
flowchart LR
  AGENT["AI Agent / IDE\n(Claude Code, Cursor,\nAntigravity, Gemini CLI)"] -->|"JSON-RPC 2.0 over stdio"| CLI["abeta-mcp\n(packages/mcp/dist/cli.js)"]
  CLI -->|"Default: offline <25ms"| BUNDLE["Bundled dist/data/\n(registry.json, context-graph.json,\nrag-chunks.jsonl, llms.txt)"]
  CLI -->|"Optional: --remote"| PAGES["GitHub Pages\nhttps://abeta-dev.github.io/react-libs/"]
```

- **5 Tools:** `abeta_list_packages`, `abeta_lookup_symbol`, `abeta_check_rsc_boundary`, `abeta_search_rag`, `abeta_traverse_context_graph`.
- **4 Resources:** `abeta://llms.txt`, `abeta://registry.json`, `abeta://context-graph.json`, `abeta://rag-chunks.jsonl`.
- **Sync Path:** `npm run generate:ai-artifacts` writes deterministic `public/{context-graph.json,rag-chunks.jsonl,registry.json}`, which `packages/mcp/tsup.config.ts` copies into `packages/mcp/dist/data/` during build and CI verifies via `--check`.

---

## 6. Build, CI Truth Gate & Dual-Registry Release Flow

1. **Deterministic Workspace Build Order (`npm run build:packages && npm run build`):**
   - `@abeta.dev/core` → `@abeta.dev/ui` → `@abeta.dev/india` → `@abeta.dev/talent` → `@abeta.dev/auth` → `@abeta.dev/analytics` → `@abeta.dev/push` → `@abeta.dev/mcp` → root `@abeta.dev/react-libs` (with Tailwind CSS v4 standalone CSS + `tokens-base.css` compilation via `scripts/build-css.mjs`).
2. **Pull Request CI Pipeline (`.github/workflows/ci.yml` + CodeQL):**
   - Parallel lanes: `Static Analysis & Storybook` (`tsc`, `eslint --max-warnings 0`, Storybook static build) + `Test Suite & Performance Gate` (Vitest + V8 coverage + SSR `hydrateRoot` smoke + P95 render SLA `<= 750ms`) + `Build & Release Integrity` (`verify:release`, `check:exports`, `check:directives`, `check:size`, `check:types-packages` zero-`--ignore-rules` `attw`, `check:truth` Checks A–I incl. AST browser-runtime `process` safety via `scripts/process-safety-checker.mjs` inside `check:leaf-imports`, `verify:packed-consumers` across all 9 packed tarballs + zero-optional-peers Vite client/SSR smoke & `@abeta.dev/core/vite` Rollup/Rolldown compatibility; see [`docs/recipes/vite-and-dual-app-architecture.md`](./recipes/vite-and-dual-app-architecture.md)).
   - Required `validate` gate joins all three lanes.
3. **Merge to `main`:**
   - Automatically triggers `Deploy to GitHub Pages`, publishing Storybook + `llms.txt` + `llms-full.txt` + `context-graph.json` + `rag-chunks.jsonl` + `registry.json` + `sitemap.xml` to `https://abeta-dev.github.io/react-libs/`.
4. **Annotated Release Tag (`v*` → `.github/workflows/publish.yml`):**
   - `gate-ci` verifies zero failed check-runs on the tagged commit.
   - `publish` rebuilds, verifies all gates + packed consumers, publishes all 8 `@abeta.dev/*` packages to `registry.npmjs.org` with `--provenance` (Sigstore OIDC), creates the GitHub Release from `CHANGELOG.md`, and publishes all 8 remapped `@abeta-dev/*` packages to GitHub Packages.

- **Next Grounding Step:** Continue to [`docs/patterns.md`](./patterns.md).
