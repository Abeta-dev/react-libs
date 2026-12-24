# AGENTS.md — Master Agent & Engineering Handbook

> **Universal Multi-Agent Engineering Architecture & CI Invariant Standards (`v0.41.0`)**  
> **Repository:** `@abeta.dev/react-libs` (Omnibus) & Modular Workspace Packages (`@abeta.dev/core`, `@abeta.dev/ui`, `@abeta.dev/india`, `@abeta.dev/talent`, `@abeta.dev/auth`, `@abeta.dev/analytics`, `@abeta.dev/push`, `@abeta.dev/mcp`)  
> **Target Framework:** React 19 / React 18, Tailwind CSS v4, Native Primitives + Base UI (`@base-ui/react`), Node.js `>= 20.0.0`

---

## 0. Mandatory Grounding Before Generation (Fixed Analysis Order)

Every AI coding agent operating in this repository MUST ground its understanding in the exact order below **before generating code, designing changes, or opening arbitrary source files**:

```
AGENTS.md → docs/architecture.md → docs/flows.md → docs/patterns.md → CodeGraph / @abeta.dev/mcp symbols → source reads only for verification
```

| Step | Source | What to Establish Before Proceeding |
| :---: | :--- | :--- |
| **1** | [`AGENTS.md`](./AGENTS.md) | Package ownership, CI invariants (zero `--ignore-rules` `attw`, directive boundaries, bundle budgets), and operational commands. |
| **2** | [`docs/architecture.md`](./docs/architecture.md) | 9-package workspace DAG (`@abeta.dev/core` + 7 domain packages + legacy omnibus), three-tier RSC/client/worker boundaries, triple CSS delivery (`theme.css`, `tokens-base.css`, `style.css`), and authoritative ADRs (`docs/adr/0001`–`0007`). |
| **3** | [`docs/flows.md`](./docs/flows.md) | End-to-end runtime dataflows (Auth refresh/CSRF/origin-locked fetch, Analytics queue/flush, Web Push VAPID/FCM + SSE inbox, India GST/UPI, MCP stdio/remote, CI/release pipelines). |
| **4** | [`docs/patterns.md`](./docs/patterns.md) | Mandatory implementation guardrails (directive discipline, leaf-import isolation, semantic design tokens, `exactOptionalPropertyTypes`, WCAG 2.2 AA, deprecation windows). |
| **5** | **CodeGraph / MCP Symbols** | Query [`public/context-graph.json`](./public/context-graph.json) & [`public/registry.json`](./public/registry.json) (or `@abeta.dev/mcp` tools `abeta_lookup_symbol`, `abeta_check_rsc_boundary`, `abeta_traverse_context_graph`, `abeta_search_rag`, plus local `graphify-out/graph.json` when present) to resolve exact export paths, URNs, and call/import neighbors. |
| **6** | **Targeted Source Reads Only for Verification** | Open specific `src/` or `packages/*` files **only** to verify exact line contents, signatures, and surrounding context immediately prior to editing or confirming a claim. Never shotgun-scan the tree to discover architecture. |

> **CI Enforcement:** `npm run check:truth` (`scripts/docs-match-tree.mjs` Check I) fails if any document in this grounding chain is missing, unreferenced in `AGENTS.md`/`CLAUDE.md`/`GEMINI.md`, or out of sync with `public/context-graph.json` and `public/rag-chunks.jsonl`.

---

## 1. Executive Architecture Overview

This repository is organized as a high-performance **npm workspace monorepo** containing eight domain-scoped modular packages plus a legacy omnibus root package (9 published packages total). Every AI coding agent (Claude Code, Gemini CLI, Cursor, GitHub Copilot, Antigravity) must adhere to the structural boundaries, export maps, and quality invariants established below.

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                     @abeta.dev Monorepo Matrix (9 Packages: 8 Scoped + Omnibus)        │
├────────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                        │
│  ┌──────────────────────────┐  ┌──────────────────────────┐  ┌──────────────────────┐  │
│  │     @abeta.dev/core      │  │     @abeta.dev/ui        │  │    @abeta.dev/india  │  │
│  │    (packages/core)       │  │    (packages/ui)         │  │   (packages/india)   │  │
│  │  Pure RSC ./utils +      │  │  Zero-Radix UI + 99     │  │  GST, PAN, UPI, 194R │  │
│  │  SSR-Safe ./hooks        │  │  Zero-Dep Leaves (132)   │  │  FinTech Cards       │  │
│  └─────────────┬────────────┘  └─────────────┬────────────┘  └──────────┬───────────┘  │
│                │                             │                          │              │
│  ┌─────────────┴────────────┐  ┌─────────────┴────────────┐  ┌──────────┴───────────┐  │
│  │     @abeta.dev/auth      │  │   @abeta.dev/analytics   │  │    @abeta.dev/push   │  │
│  │    (packages/auth)       │  │   (packages/analytics)   │  │    (packages/push)   │  │
│  │  Headless Client + React │  │  Pure Engine + React     │  │  W3C VAPID + FCM +   │  │
│  │  HttpOnly Cookies + CSRF │  │  GA4 / Mixpanel / HTTP   │  │  SW + Fetch-SSE UI   │  │
│  └─────────────┬────────────┘  └─────────────┬────────────┘  └──────────┬───────────┘  │
│                │                             │                          │              │
│  ┌─────────────┴────────────┐  ┌─────────────┴────────────┐             │              │
│  │    @abeta.dev/talent     │  │     @abeta.dev/mcp       │             │              │
│  │   (packages/talent)      │  │    (packages/mcp)        │             │              │
│  │  Quiz, Certificate,      │  │  Zero-Dep Offline MCP    │             │              │
│  │  Checkpoint Runners      │  │  Server & SDK            │             │              │
│  └─────────────┬────────────┘  └─────────────┬────────────┘             │              │
│                └─────────────────────────────┼──────────────────────────┘              │
│                                              ▼                                         │
│                     ┌───────────────────────────────────┐                              │
│                     │       @abeta.dev/react-libs       │                              │
│                     │       (Repository Root '.')       │                              │
│                     │  Omnibus Package (100% Backward   │                              │
│                     │  Compatible Legacy Re-Exports)    │                              │
│                     └───────────────────────────────────┘                              │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Monorepo Package Topology

### 0. `@abeta.dev/core` (`packages/core`)
* **Role**: Zero-Radix, zero-Lucide, zero-optional-peer pure RSC utilities and SSR-hydration-safe React 18/19 hooks foundation (transparently re-exported by `@abeta.dev/ui/utils` and `@abeta.dev/ui/hooks`).
* **Subpaths**:
  * `.` & `./utils` — **RSC & Server-Safe**: `cn`, formatters, masking, `safeHttpUrl`, `safeAllowedHostUrl`, `escapeHtml`, `sanitizeSpreadsheetValue`, `csvSafeCell`, `buildCsv`, `sanitizeTsvCell`, `buildTsv` (opt-in `quoteSignedNumbers`), `downloadCsv`, `copyTextSafe`, `parseCsv`, `normalizeCsvHeader`, BigInt `parseNonNeg` / `formatScaled` (opt-in `allowNonInteger`) / `syncRangeText` / `resolveSiblingBound`, multi-currency `minorFactor` / `toMinor` / `fromMinor` / `formatMinorCurrency` / `formatUnitCost`, IANA TZ `toISO` / `isoToDateInput` / `dateInputToEndOfDayISO` / `sameTimezone` / `utcHourLocal`, `createDebouncer` / `createDebouncedCallback`, `normalizeRagTone`, `evaluateExpiryItem`, `buildXlsxBlob`, `buildXlsxBytes`, `extractErrorMessage`, `buildQueryString`, `parseContentDispositionFilename`, `createOfflineRetryQueue`, `classifyHttpRetryStatus`, `printHtmlDocument` / `buildPrintDocumentHtml`, SPA resilience `isChunkLoadError` / `createChunkRecoveryHandler` / `importWithRetry`, `createVersionCacheEvictor`, `parseCacheEpochHeader` / `createLiveCacheInvalidator`, `createApiVersionStore`, `createSignOutStateWiper`, `createScopedHeaderStore`, `detectInAppWebView` / `buildAndroidIntentBreakoutUrl`, `normalizeDecodedDates` (opt-in `preserveCycles`), `createServerClockOffsetTracker`, `createDualTransportClient`, `DualTransportApiError`, `isDualTransportApiError`, `parseRetryAfterHeader`, `uploadBlobToSlot`, `UploadSlotError`, `isUploadSlotError`, `parseS3XmlError`, `parseSafeMarkdown`, `extractTemplateVariables`, `interpolateTemplate`, `escapeTemplateMarkdownValue`, `findNextPillRange`, `findPreviousPillRange`, `resolvePillNavigationKey`, `findTriggerAtCaret`, `reconcileTimeline`, `createDwellTracker`, `ISO_COUNTRY_CODES`, `EXTENDED_ISO_COUNTRY_CODES`, `IsoCountryOptions` (`includeKosovo`), `isValidIsoCountryCode`, `getCountryName`, `listIsoCountries`, `extractFirstSafeUrl`.
  * `./hooks` — **Client (`'use client'`, SSR-hydration-safe)**: `useLocalStorage`, `usePWAInstall` + `initPwaInstallCapture` (iPadOS-aware), `usePlatform` (`SSR_DEFAULT_PLATFORM_INFO`), `useOfflineQueue`, `useKeyedAsyncResource`, `useMutationAction`, `useFocusTrap` (ref-counted scroll lock + hidden/inert filter), `useClickBackpressure`, `useDebounce` (`immediateEmpty`), `useDebouncedCallback`, `useIsMobile`, `lazyWithRetry`, `useConnectionQuality` (`SSR_DEFAULT_CONNECTION_QUALITY`), `useTableKeyboardNav`, `useSignedUrlCache`, `useLinkPreviewExtractor`, `useDwellReadObserver`, `useReverseScrollAnchor`.
  * `./media` — **Universal / RSC & Worker-Safe (Zero Dependencies)**: EXIF/GPS-stripping canvas image compressor (`isCompressibleRasterMime`, `readJpegExifOrientation`, `shouldFallbackWebpToPng`, `computeTargetDimensions`, `getExifOrientationTransform`, `compressImageBlob` with opt-in `passthroughOnDecodeError`, `createImageCompressWorkerHandler`) and zero-dependency ThumbHash codec (`rgbaToThumbHash`, `thumbHashToRgba`, `thumbHashToAverageRgba`, `thumbHashToApproximateAspectRatio`, `thumbHashToDataUrl`, `encodeThumbHashBase64`, `decodeThumbHashBase64`).
  * `./vite` — **Node / Bundler-Config-Safe (Zero Dependencies)**: Vite 5/6/7/8 plugin (`abetaVitePlugin` with `enforce: "post"`, `createUseClientOnWarn`, `createUseClientOnLog`, `isUseClientDirectiveWarning`) silencing benign React client-boundary `MODULE_LEVEL_DIRECTIVE` notices across both Rollup (`build.rollupOptions.onwarn`) and Vite 8 Rolldown (`build.rolldownOptions.onLog`) while chaining existing handlers.

### 1. `@abeta.dev/ui` (`packages/ui`)
* **Role**: Primary UI design system layer with zero `@radix-ui/*` dependencies and **100% leaf export parity**: native zero-dependency core primitives (incl. `Toast`) and a single optional `@base-ui/react` (`>=1.0.0 <2.0.0`) peer for floating overlays, menus, select, scroll-area, sidebar, and slider (zero heavy optional peers in root `.`; 99 zero-dependency leaf subpaths; 132 standalone per-leaf `dist/leaves/<leaf>/` directories for scoped Tailwind v4 `@source`, including all 8 remaining Base UI overlays `./alert-dialog`, `./context-menu`, `./dropdown-menu`, `./hover-card`, `./menubar`, `./navigation-menu`, `./scroll-area`, `./sidebar`, isolated `./input-otp`, `./resizable`, `./sonner`, and every non-deprecated public UI component so no consumer ever has to import the root barrel).
* **Contents**: Full accessible Tailwind CSS v4 + native/Base UI design system (`AccessibleTabBar`, `AppSplashScreen`, `ResponsiveDialog`, `PanelErrorBoundary`, `RagBadge`, `ExpiryAlertStrip`, `NetworkStatusBanner`, `NetworkRetryState`, `RangeSlider`, `CountryPicker`, `PercentageSplitEditor`, `AsyncCombobox`, `DeltaPill`, `Sparkline`, `DeviceFrame`, `MarkdownInline`, `LinkPreviewCard`, `ComposerCommandMenu`, `SectionAnchorBar`), facade re-exports over `@abeta.dev/core` (`./utils` & `./hooks`), zero-`next-themes` `Toaster` theme adapter, CSP-safe sandboxed PDF adapters (`./pdf` & `./pdf-canvas`), and semantic design tokens.
* **Exports**:
  * `.` — Root UI component barrel (`'use client'`, zero heavy optional peers, zero `@radix-ui/*`; requires `@base-ui/react`, `sonner`, `input-otp`, and `react-resizable-panels` as listed in `COMPATIBILITY.md`; incl. `RangeInputs`, `CountryPicker`, `PercentageSplitEditor`, `AsyncCombobox`, `DeltaPill`, `Sparkline`, `DeviceFrame`, `MarkdownInline`, `LinkPreviewCard`, `ComposerCommandMenu`, `SectionAnchorBar`; `RangeSlider` is exposed strictly on its standalone zero-dependency leaf subpath `@abeta.dev/ui/range-slider`, and `ImpersonationBanner` is `@deprecated` in favor of `@abeta.dev/auth`). Heavy optional-peer components (`DataSheet`, `Command`, `Combobox`, `AsyncSelect`, `Drawer`, `Calendar`, `DateRangePicker`, `Chart`, `Carousel`, `Form`, `SuccessMicroInteraction` / `confetti`, `PdfViewer`, `PdfCanvasViewer`) are strictly isolated on their dedicated leaf subpaths, and **100% of non-deprecated public components exported from root `.` also have standalone `./<leaf>` subpaths** — including 99 zero-dependency leaf subpaths requiring zero `@radix-ui/*` and zero `@base-ui/react` packages, 21 `@base-ui/react`-only leaves (incl. `./alert-dialog`, `./context-menu`, `./dropdown-menu`, `./hover-card`, `./menubar`, `./navigation-menu`, `./scroll-area`, `./sidebar`), and isolated `./input-otp`, `./resizable`, and `./sonner` leaves (full matrix in `COMPATIBILITY.md`).
  * `./utils` — Pure RSC/Node-safe utilities (facade re-export of `@abeta.dev/core/utils`).
  * `./hooks` — Lightweight SSR-hydration-safe pure React hooks (facade re-export of `@abeta.dev/core/hooks`).
  * `./pdf` — Isolated client-only CSP-safe sandboxed `PdfViewer` subpath (zero `unpkg.com` worker URL; injectable `workerSrc` / `pdfjsLib` / `rendererAdapter`, default `sandboxed = true`).
  * `./pdf-canvas` — Zero-`react-pdf` sandboxed direct `pdfjs-dist` v4/v5/v6 canvas engine (`PdfCanvasViewer`, `PdfCanvasDocument`, `PdfViewerFrame`, `SANDBOXED_PDF_DOCUMENT_OPTIONS`, `getSandboxedPdfOptions`, `configurePdfWorker`).
  * `./hooks/use-toast` — Standalone imperative toast hook (`useToast`, `toast`).
  * `./theme.css` — Tailwind CSS v4 `@theme` design tokens (incl. `--success`, `--warning`, `--info`) and cascade layer ordering preset.
  * `./tokens-base.css` — Collision-free `--abeta-*` CSS token adapter for Tailwind v4 apps with custom host `--color-accent`, `--font-sans`, `--font-display`, or `--color-chart-*` tokens.
  * `./style.css` — Precompiled standalone stylesheet (`@layer abeta-ui`) for zero-Tailwind applications.
  * 132 standalone UI micro-bundles emitted into isolated `dist/leaves/<leaf>/` directories (plus `.`, `./hooks/use-toast`, `./utils`, `./hooks`, and 6 CSS entrypoints = 142 exports, achieving 100% leaf coverage across all non-deprecated `@abeta.dev/ui` components): 99 zero-dependency subpaths, 21 `@base-ui/react`-only leaves (`./alert-dialog`, `./confirm-dialog`, `./context-menu`, `./create-entity-panel`, `./diagnostic-quiz`, `./dialog`, `./dropdown-menu`, `./filter-select`, `./hover-card`, `./language-toggle`, `./menubar`, `./navigation-menu`, `./persona-dropdown`, `./popover`, `./role-empty-state`, `./scroll-area`, `./select`, `./sheet`, `./sidebar`, `./slider`, `./tooltip`), isolated single-peer widget leaves (`./input-otp`, `./resizable`, `./sonner`), plus heavy optional-peer leaves (`./data-sheet`, `./command`, `./combobox`, `./async-select`, `./drawer`, `./calendar`, `./date-range-picker`, `./chart`, `./carousel`, `./form`, `./confetti`, `./pdf`). See [`COMPATIBILITY.md`](./COMPATIBILITY.md) for the complete compiled-dist verified list.
* **Styling**: For Tailwind CSS v4 projects, import `@abeta.dev/ui/theme.css` (or collision-free `@abeta.dev/ui/tokens-base.css`) and register either per-leaf `@source "../node_modules/@abeta.dev/ui/dist/leaves/<leaf>";` (recommended for leaf-only consumers to avoid scanning unused barrel/sidebar styles) or `@source "../node_modules/@abeta.dev/ui";` (for full barrel apps, plus other installed `@abeta.dev/*` packages). For non-Tailwind projects, import `@abeta.dev/ui/style.css` once at the app entry point.

### 2. `@abeta.dev/india` (`packages/india`)
* **Role**: Zero-bloat India statutory compliance, invoicing, tax calculation, and regional FinTech components.
* **Subpaths**:
  * `.` (`@abeta.dev/india`) — **RSC & Server-Safe (Zero UI/React Bloat)**: Zero-DOM statutory validators (`validateGSTIN` with ISO/IEC 7064 Mod-36 checksum, `computeGSTINCheckDigit`, `isValidGSTINChecksum`, `validatePAN`, `validateIFSC`, `validateFSSAI`, `validatePincode`, `validatePhoneIN`, `validateBankAccountIN`), exact BigInt integer-paise FY 2026-27 GST/TDS & Section 194R barter/benefit engine (`calculateGstTdsPaise`, `FY_2026_27_TDS_SECTIONS`, `SECTION_194R_THRESHOLD_PAISE`, `SECTION_206AA_MIN_RATE_BPS`), legacy tax calculators (`calculateGSTSplit`, `calculateTDS`), timezone-safe IST dates & exact-paise INR helpers (`todayIST`, `formatISTDate`, `rupeesToPaise`, `paiseToRupees`, `formatPaiseInr`, `formatInrCompact`, `CASH_80G_LIMIT_PAISE`, `isCashDonationOver80GCap`, `resolveIncomeTaxActLabel`), Indian currency formatters (`formatLakhs`, `formatCrores`), regional datasets (`INDIA_STATES`, `INDIA_CITIES`, `INDIAN_LANGUAGES`), WhatsApp helpers, and NPCI UPI payment URI generators (`generateUpiPayUri`, `validateUpiId`, `parseUpiPayUri`).
  * `./react` (`@abeta.dev/india/react`) — **Client Components** (`'use client'`, zero static `qrcode` import): Interactive regional components (`AmountSummaryCardIndia`, `LanguageToggle`, `BilingualTooltip`, plus `qrcode`-free `UpiQrCard` with `qrEngine` injection & fallback).
  * `./upi-qr` (`@abeta.dev/india/upi-qr`) — **Client Leaf** (`'use client'`): Dedicated `UpiQrCard` leaf statically bound to optional peer `qrcode`.

### 3. `@abeta.dev/talent` (`packages/talent`)
* **Role**: Talent evaluation, candidate assessment, diagnostic quizzes, hiring pipelines, and verifiable credentials.
* **Contents**:
  * `ProofOfWorkCertificate`: Cryptographically verifiable credential card with `@media print` single-page print stylesheet and hydration-safe date rendering.
  * `CheckpointRunner`: Multistage milestone assessment runner with runnable commands and evidence capture.
  * `DiagnosticQuiz`: Multi-step interactive assessment modal computing weighted track recommendations.
  * `PipelineKanban`, `ProofOfWorkCard` (`MetricVerificationCard`), `MatchScoreGauge`, `RadarSweep`, and `SalaryRangeDisplay`.

### 4. `@abeta.dev/auth` (`packages/auth`)
* **Role**: Security-first, headless authentication and session lifecycle management.
* **Subpaths**:
  * `@abeta.dev/auth/core`: Pure TypeScript, zero React runtime, zero `'use client'`. Exports `AuthClient`, `AuthClientLike`, `createAuthenticatedFetch`, `AuthClientError`, `AuthRefreshError`, RFC 7636 PKCE & OAuth URL helpers (`generateOAuthState`, `generateCodeVerifier`, `generateCodeChallenge`, `isValidRedirectUrl`), browser-safe JWT claim helpers (`decodeJwtPayload`, `isTokenExpired`, `getTokenSecondsRemaining`), RBAC policy evaluator (`createPermissionEvaluator`, `PermissionPolicy`), pure feature-flag helpers (`isFeatureEnabled`, `normalizeFeatureFlagMap`, `FeatureFlagDecision`, `FeatureFlagMap`), RFC 8693 impersonation helpers (`parseImpersonationClaim`, `isImpersonationExpired`, `getImpersonationRemainingMs`, `ImpersonationClaim`, `ImpersonationMode`), one-shot TTL-bounded OAuth CSRF state store (`createOAuthStateStore`), and non-secret UX session-presence hint (`createSessionHint`) for in-memory token snapshots, single-flight HttpOnly cookie refresh mutex, CSRF protection, and cross-tab session invalidation.
  * `@abeta.dev/auth/react`: React client providers, hooks, and impersonation UI (`AuthClientProvider`, `AuthClientLike`, `useAuthClient`, `useAuthClientSnapshot`, `AuthProvider`, `useAuth`, `useToken`, `useUser`, `useOAuth`, `FeatureFlagProvider`, `useFeatureFlags`, `useFeatureFlag`, `ImpersonationBanner`).
  * `@abeta.dev/auth/impersonation-banner`: Standalone zero-Radix `'use client'` leaf exporting `ImpersonationBanner` (including `showActor?: boolean`), `ImpersonationBannerProps`, `ImpersonationBannerLabels`, `ImpersonationBannerPlacement`, `ImpersonationClaim`, and `ImpersonationMode`.
  * `@abeta.dev/auth` (root): Full client bundle including UI components (`AuthCard`, `LoginForm`, `SignUpForm`, `ForgotPasswordForm`, `OtpForm`, `OAuthButton`, `OAuthButtonGroup`, `FeatureDisabledGuard`, `ImpersonationBanner`), `TokenManager`, `MockAuthAdapter`, RFC 7636 PKCE utilities, and `useClickBackpressure`.

### 5. `@abeta.dev/analytics` (`packages/analytics`)
* **Role**: Zero-bloat behavioral analytics, offline event batching, DOM tracking, runtime error/freeze watchdog, and pluggable vendor adapters.
* **Subpaths**:
  * `.` (`@abeta.dev/analytics`) — **RSC & Node-Safe (Zero React Runtime)**: `AnalyticsEngine`, `AnalyticsQueue`, `SessionManager`, `DomTracker`, `createRuntimeErrorWatchdog`, `ConsoleAdapter`, `HttpAdapter`, `GoogleAnalyticsAdapter` (native `Arguments` `dataLayer` push, Consent Mode v2 `setConsent`, `isValidGtagMeasurementId`, `loadGtagScript`), `FirebaseAnalyticsAdapter` (zero-dep injected SDK + `sanitizeGa4EventName` / `sanitizeGa4Params`), `MixpanelAdapter`, `AnalyticsAdapter` types, plus field observability primitives (`createConsentController`, `defineAnalyticsTaxonomy`, `createTypedTracker`, `WEB_VITAL_THRESHOLDS`, `rateWebVital`, `observeWebVitals`, `createWebVitalsAnalyticsReporter`, `createErrorBoundaryReporter`, `createTraceparent`, `parseTraceparent`, `createObservabilityHeaders`).
  * `./react` (`@abeta.dev/analytics/react`) — **Client Components** (`'use client'`): `AnalyticsProvider`, `useAnalytics` (with reactive `consentGranted` / `hasConsent` / `setConsent` and SSR-safe frozen no-op fallback), `TrackArea`, `PageViewTracker`, `useThrottledRoutePing`.

### 6. `@abeta.dev/push` (`packages/push`)
* **Role**: Zero-dependency W3C Web Push (RFC 8291/8292 VAPID default), isolated optional Firebase Cloud Messaging (FCM Web), Service Worker lifecycle helpers, and durable SSE Notification Inbox React UI wired 1:1 to `Abeta-dev/sdui-bff@v0.6.0` + `Abeta-dev/go-app-kit@v0.11.0`.
* **Subpaths**:
  * `.` (`@abeta.dev/push`) — **SSR & Universal Safe (Zero React / Zero Firebase)**: `PushClient`, `PushClientLike` (single-flight mutex, `BroadcastChannel` sync, IndexedDB `deviceId`/`platform`/`vapidPublicKey`/`apiOrigin` persistence via `persistPushDeviceMeta`/`readPushDeviceMeta`/`clearPushDeviceMeta`, `preLogoutUnsubscribe`, `bindAuthLogout` with `{ localOnly }`, automatic SW relay flushing), `VapidPushAdapter`, `MockPushAdapter`, `createBffPushTransport` (exposing authenticated `getStreamInit` with `{ forceRefresh: true }` support when custom headers/tenant/user are configured), `startAuthenticatedSseStream` (`onReconnect`), `createSseParser`, `parseSseBlock`, `clampSseRetryMs`, `createTabLeaderElection` (`channelScope`, typed `post`/`onMessage` cross-tab bus, `close` alias, `localStorage` fallback), `startLeaderElectedSseStream` (`channelScope`, `onReconnect`, isolated `localStorage` fallback), `getWebPushSupport` (iOS standalone PWA + secure-context detection), `urlBase64ToUint8Array`, `sanitizePushUrl`.
  * `./fcm` (`@abeta.dev/push/fcm`) — **Isolated Optional Firebase Adapter**: `FcmPushAdapter` accepting injected `firebase/messaging` SDK so default VAPID consumers ship zero Firebase bytes.
  * `./sw` (`@abeta.dev/push/sw`) — **Service Worker Helpers & Root Templates**: `attachWebPushHandlers` & `parsePushPayload` (supports flat W3C WebPush JSON and FCM HTTP v1 envelopes, reads persisted `deviceId`/`platform`/`vapidPublicKey`/`apiOrigin` from IndexedDB, relays `ABETA_PUSH_RECEIPT` and `ABETA_PUSH_SUBSCRIPTION_ROTATED` to open Window clients when available, and falls back to IDB `apiOrigin` + `vapidPublicKey` when no window client is open) + synced hardened copyable `templates/sw.js` & `templates/firebase-messaging-sw.js`.
  * `./react` (`@abeta.dev/push/react`) — **Client Components (`'use client'`)**: `PushProvider`, `PushClientLike`, `usePushClient`, `useWebPush` (`preLogoutUnsubscribe`), `useForegroundPush`, `useNotificationInbox` (REST + authenticated `fetch`-SSE / scoped leader-elected SSE via `channelScope` + `onReconnect` silent REST delta reconciliation & native `EventSource` fallback), `startAuthenticatedSseStream`, `createSseParser`, `parseSseBlock`, `clampSseRetryMs`, `createTabLeaderElection`, `startLeaderElectedSseStream`, `PushPermissionBanner` (full `labels` i18n), `NotificationPreferencesCard` (serialized PATCH queue, draft rollback on error, active-typing protection, `>= 44px` mobile targets, full `labels` i18n), `NotificationBellInbox` (`channelScope`, `onReconnect`, sibling `sr-only` live region, `>= 44px` mobile header actions, WCAG AA Live badge, full `labels` i18n + zero-dep popover keyboard focus trap with `restoreFocus` control).

### 7. `@abeta.dev/mcp` (`packages/mcp`)
* **Role**: Zero-dependency offline-first stdio MCP server (`abeta-mcp`) and TypeScript SDK for AI coding agents, RAG pipelines, and context-graph consumers.
* **Capabilities**: Bundles `llms.txt`, `registry.json`, `context-graph.json`, and `rag-chunks.jsonl` offline (with optional `--remote` mode) and exposes 5 tools (`abeta_list_packages`, `abeta_lookup_symbol`, `abeta_check_rsc_boundary`, `abeta_search_rag`, `abeta_traverse_context_graph`) plus 4 MCP resources (`abeta://llms.txt`, `abeta://registry.json`, `abeta://context-graph.json`, `abeta://rag-chunks.jsonl`).

### 8. `@abeta.dev/react-libs` (Repository Root `.`)
* **Role**: Omnibus backward-compatibility package.
* **Deprecation Notice**: Formally tracked in `deprecations.json` (sunset `v1.0.0`) to guide greenfield projects to modular scoped packages, while preserving all legacy import paths with **zero breaking changes**:
  * `@abeta.dev/react-libs` (Root barrel)
  * `@abeta.dev/react-libs/utils` (Pure server-safe utilities)
  * `@abeta.dev/react-libs/india` & `@abeta.dev/react-libs/india/react`
  * `@abeta.dev/react-libs/analytics` & `@abeta.dev/react-libs/analytics/react` (`@deprecated` → `@abeta.dev/analytics`)
  * `@abeta.dev/react-libs/pdf` (Client-only PDF viewer isolating `pdfjs-dist`)
  * `@abeta.dev/react-libs/hooks/use-toast`
  * `@abeta.dev/react-libs/auth`
  * Micro-bundle subpaths: `/button`, `/dialog`, `/card`, `/badge`, `/input`, `/data-table`, `/charts`, `/command`, `/drawer`, `/carousel`, `/calendar`, `/date-picker`, `/form`.

### 9. AI Discovery, RAG, Context Graph & Runnable Starter Templates
* **`public/llms.txt` & `public/llms-full.txt`**: Machine-readable LLM indexes following `llmstxt.org`, published at `https://abeta-dev.github.io/react-libs/llms.txt` and `https://abeta-dev.github.io/react-libs/llms-full.txt`.
* **`public/context-graph.json`, `public/rag-chunks.jsonl`, & `public/registry.json`**: Zero-drift machine-readable context graph, pre-chunked RAG JSONL corpus, and package registry generated via `npm run generate:ai-artifacts` and enforced in `docs-match-tree.mjs`.
* **10 Modular Package Agent Skills (+ 2 Review Skills)**: `skills/react-libs/SKILL.md`, `skills/react-libs-{core,ui,india,talent,auth,analytics,push,mcp}/SKILL.md`, `.skills/react-libs/SKILL.md`, plus `skills/abeta-ruthless-pr-review/SKILL.md` and `skills/abeta-review-addon-react-ts/SKILL.md`.
* **GitHub Copilot Agents & Fork-Safe Automation**:
  * **Scoped Instructions (`.github/instructions/`)**: `react.instructions.md`, `docs.instructions.md`, and `workflows.instructions.md`.
  * **Custom Agents (`.github/agents/`)**: `pr-reviewer`, `security-auditor`, `docs-sync`, and `react-design-engineer`.
  * **Copilot Environment Setup**: `.github/workflows/copilot-setup-steps.yml` (`copilot-setup-steps` job on Node 24 running `npm ci` and `npm run check:types`).
  * **Maintainer `/ai-review` & Deterministic Triage**: `.github/workflows/ai-pr-review.yml` (maintainer-gated, checks out trusted `main` only, wraps PR diffs capped at 24 KiB in `<UNTRUSTED_PR_DATA>`) and `.github/workflows/issue-triage.yml` (zero-secret deterministic labeling and sticky references).
* **`examples/nextjs-app-router`**: Minimal Next.js App Router + Tailwind CSS v4 starter demonstrating `@abeta.dev/ui/theme.css`, RSC `@abeta.dev/india`, and client `@abeta.dev/ui` + `@abeta.dev/india/react`.
* **`examples/vite-react-19`**: Runnable Vite 6/7/8 + React 19 starter demonstrating `@abeta.dev/core/vite` (`abetaVitePlugin()`), Tailwind CSS v4 (`@tailwindcss/vite` + per-leaf `@source`), `lazyWithRetry` + `createChunkRecoveryHandler`, `@abeta.dev/ui` leaves, `@abeta.dev/india/react`, and `@abeta.dev/talent` (plus zero-Tailwind `@abeta.dev/ui/style.css` option).
* **`docs/recipes/vite-and-dual-app-architecture.md`**: Production guide covering Vite 5/6/7/8 (`@abeta.dev/core/vite` + `@tailwindcss/vite`), loopback dev PDF workers, subpath `/admin/sw.js` push workers, and all 3 public + internal app topologies (single Next.js, dual-app Next.js + Vite static SPA behind SSO, and single Vite SPA / hybrid).
* **`docs/recipes/frontend-observability-and-nextjs-architecture.md`**: Production guide covering consent-gated analytics, typed event taxonomies, zero-dependency Core Web Vitals, scrubbed error boundary reporting, W3C `traceparent` correlation with `go-libs`/`cloud-native-observability`, and Next.js App Router feature modules.

---

## 3. Strict CI Invariants & Truth Gates

Every pull request, commit, and agent operation is validated against our immutable CI truth & quality gates (including `docs-match-tree.mjs` Checks A–I):

### Gate 1: Zero `--ignore-rules` in ATT W
* **Requirement**: `@arethetypeswrong/cli` (`attw`) must analyze all packed output artifacts without suppressing any type errors.
* **Invariant**: The flag `--ignore-rules` is strictly forbidden in `package.json`, `.github/workflows/`, and `.attw.json`.
* **Verification**: `npm run check:types-pkg` runs `attw --pack . --exclude-entrypoints ./dist/style.css ./theme.css ./styles/theme.css`.

### Gate 2: Directive Boundary Discipline & Clean DTS Packaging
* **Client Modules**:
  * Files in `CLIENT_FILES` (e.g. `dist/index.js`, `dist/pdf.js`, `dist/button.js`, `dist/india/react/index.js`) must begin with the literal string `'use client';` in their first 40 bytes.
  * Must not contain duplicate `'use client'` statements.
* **Universal / Server Modules**:
  * Files in `UNIVERSAL_FILES` (e.g. `dist/utils.js`, `dist/india/index.js`, `dist/analytics/index.js`) must NOT contain `'use client'` anywhere in their body.
* **Clean DTS Output**:
  * Build configs must not emit stray hashed type chunks (e.g. `use-toast-*.d.ts`).
* **Verification**: `node scripts/verify-directives.mjs`.

### Gate 3: CI Truth Gate (`docs-match-tree.mjs`)
* **Version Alignment**: Asserts that `package.json` version, `README.md` badges, and top entry in `CHANGELOG.md` match the target git tag or release version exactly.
* **Action Version Pinning**: All GitHub Actions in `.github/workflows/` must use pinned, legitimate major versions (`actions/checkout@v7`, `actions/setup-node@v7`, `actions/upload-pages-artifact@v5`, `actions/deploy-pages@v5`, `actions/upload-artifact@v7`).
* **Engine Enforcement**: Asserts that docs do not advertise unsupported Node versions (< 20.0.0).
* **Verification**: `npm run check:truth`.

### Gate 4: Exported Symbol & Component Inventory Gate
* **Requirement**: Every component mentioned in `README.md` and every bullet under `### Added` in `CHANGELOG.md` must be cross-checked against actual TypeScript exports.
* **Invariant**: Fabricating or renaming symbols in documentation without corresponding implementation immediately halts CI.
* **Verification**: `node scripts/inventory-symbols.mjs`.

### Gate 5: P95 Performance Gate
* **Requirement**: Client component render, re-render, and mount cycles must satisfy strict performance SLAs.
* **Invariant**: P95 render latency must not exceed **750ms** across synthetic stress test matrices.
* **Verification**: `PERF_P95_THRESHOLD=750 npm run perf`.

### Gate 6: Bundle Size Budget Enforcement
* **Requirement**: Every generated artifact in `dist/` is capped by raw and gzipped size ceilings:
  * `dist/index.js`: Max Raw 540 KB, Max Gzip 108 KB
  * `dist/utils.js`: Max Raw 20 KB, Max Gzip 6 KB
  * `dist/india/index.js`: Max Raw 25 KB, Max Gzip 8 KB
  * Standalone Primitives (`button`, `card`, `badge`, `input`): Max Raw 6-8 KB, Max Gzip 2-3 KB
* **Verification**: `npm run check:size`.

---

## 4. Standard Operational Commands

| Command | Purpose |
| :--- | :--- |
| `npm run build` | Builds packages/auth, wipes root dist, compiles ESM/CJS bundles via tsup, and compiles Tailwind v4 CSS. |
| `npm run build:packages` | Compiles all eight scoped workspace packages (`@abeta.dev/{core,ui,india,talent,auth,analytics,push,mcp}`). |
| `npm run test` | Executes full Vitest test suite with V8 coverage report and json output. |
| `npm run check:truth` | Executes CI Truth Gate (`scripts/docs-match-tree.mjs`, Checks A–I), validating versions, directives, attw, inventory, RAG/context-graph drift, leaf imports, deprecations, examples, and mandatory grounding docs. |
| `npm run check:types-packages` | Runs zero-`--ignore-rules` `attw` across all eight scoped workspace packages. |
| `npm run check:leaf-imports` | Enforces leaf-import isolation, server bundle purity, `COMPATIBILITY.md` compiled-dist parity, and the TypeScript AST browser-runtime `process` safety gate (`scripts/process-safety-checker.mjs`, `0` unguarded `process` accesses across compiled JS/CJS browser bundles). |
| `npm run check:deprecations` | Validates every `@deprecated` symbol against `deprecations.json` sunset windows. |
| `npm run check:examples` | Verifies starter templates (`examples/*`) dependencies and `@abeta.dev/*` import specifiers. |
| `npm run generate:ai-artifacts` | Regenerates `public/{context-graph.json,rag-chunks.jsonl,registry.json}` (`--check` for CI drift check). |
| `npm run check:size` | Executes bundle size budget check against all built artifacts. |
| `npm run check:directives` | Verifies `'use client'` presence in client bundles and total absence in universal modules. |
| `npm run check:ssr` | Runs SSR hydration smoke tests (`src/__tests__/ssr-smoke.test.tsx`). |
| `npm run check:types` | Runs `tsc --noEmit` across root TypeScript configuration. |
| `npm run lint` | Runs ESLint with zero-warning tolerance (`--max-warnings 0`), including `design-tokens` on `packages/auth/src/components/`. |
| `npm run lint:fix` | Automatically fixes autofixable ESLint and formatting issues. |
| `npm run storybook` | Starts local Storybook dev server on port 6006. |
| `npm run build-storybook` | Compiles static Storybook documentation into `storybook-static/`. |

---

## 5. Architectural Conventions for AI Agents

1. **Directive First Rule**:
   * Any component importing React hooks (`useState`, `useEffect`, `useRef`, etc.) or accessing DOM APIs (`window`, `document`, `navigator`) must have `'use client';` at line 1.
   * Any utility file containing math, string formatting, or pure validation must NEVER contain `'use client'`.

2. **Tailwind CSS v4 Only**:
   * Do not create or reference `tailwind.config.js` or `tailwind.config.ts`.
   * Use CSS theme variables declared in `src/styles/theme.css` (`--primary`, `--background`, `--radius`, etc.).
   * Use the `cn(...)` utility (`clsx` + `tailwind-merge`) for all class merging.

3. **Accessibility First (WCAG 2.2 AA)**:
   * Always provide accessible labels, ARIA roles, and keyboard handlers.
   * Use `React.useId()` for dynamic element ID pairing between inputs and error messages.
   * Interactive buttons in loading states must show a spinner and announce `aria-busy="true"`.
   * Error banners must declare `role="alert"`.

4. **100% Backward Compatibility**:
   * When refactoring or adding features to `@abeta.dev/ui`, always ensure corresponding re-exports are maintained in root `src/index.ts` so `@abeta.dev/react-libs` consumers experience zero breakage.
   * Never modify existing export signatures without adding deprecation notices and backwards-compatible adapters.

5. **Documentation Metrics Truthfulness**:
   * Never hardcode test counts, component counts, or coverage percentages in documentation. They must be verifiable by `node scripts/measure-metrics.mjs`.
