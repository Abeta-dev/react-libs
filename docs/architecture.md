# Architecture — `@abeta.dev` React Monorepo

> **Grounding Step 2 of 6:** Read immediately after [`AGENTS.md`](../AGENTS.md) and before [`docs/flows.md`](./flows.md).  
> **Scope:** 8 domain-scoped workspace packages (`packages/*`) + 1 legacy omnibus root package (`@abeta.dev/react-libs`).

---

## 1. Monorepo Package Topology & Dependency Graph

The repository is an npm workspace + Turborepo monorepo publishing **9 packages** under `@abeta.dev/*` (npm with Sigstore OIDC provenance) and `@abeta-dev/*` (GitHub Packages).

```mermaid
flowchart TD
  CORE["@abeta.dev/core\n(packages/core)\nZero-Radix pure RSC ./utils + SSR-safe ./hooks"]
  UI["@abeta.dev/ui\n(packages/ui)\nZero Radix: 99 zero-dep leaves + optional @base-ui/react peer, CSS, 132 per-leaf bundles (100% parity), ./data-sheet, ./pdf & ./pdf-canvas"]
  INDIA["@abeta.dev/india\n(packages/india)\nMod-36 GSTIN, exact-paise GST/TDS/194R, UPI + ./react & ./upi-qr"]
  TALENT["@abeta.dev/talent\n(packages/talent)\nCertificates, quizzes, hiring pipeline UI"]
  AUTH["@abeta.dev/auth\n(packages/auth)\nZero-React ./core + ./react + Auth UI"]
  ANALYTICS["@abeta.dev/analytics\n(packages/analytics)\nPure Node/RSC engine + ./react trackers"]
  PUSH["@abeta.dev/push\n(packages/push)\nW3C VAPID + ./fcm + ./sw + ./react SSE Inbox"]
  MCP["@abeta.dev/mcp\n(packages/mcp)\nZero-dep offline stdio MCP server + SDK"]
  ROOT["@abeta.dev/react-libs\n(root '.')\nDeprecated omnibus compatibility barrel"]

  UI --> CORE
  INDIA -. "optional peer (./react)" .-> UI
  TALENT --> UI
  ROOT --> AUTH
  ROOT -. "re-exports legacy subpaths" .-> UI
  ROOT -. "re-exports legacy subpaths" .-> INDIA
  ROOT -. "re-exports legacy subpaths" .-> TALENT
  ROOT -. "re-exports legacy subpaths" .-> ANALYTICS
```

### Package Boundaries & Entrypoints

| Package | Path | Role | Primary Subpaths |
| :--- | :--- | :--- | :--- |
| **`@abeta.dev/core`** | `packages/core` | Zero-Radix, zero-Lucide, zero-optional-peer pure RSC utilities (`cn`, formatters, masking, universal validators `isValidEmail`/`isValidPhone`/`validateRequired`/`validatePositiveNumber`/`validateDateRange`/`validateTimeRange`/`validatePassword`, `safeHttpUrl`, `safeAllowedHostUrl`, `escapeHtml`, CWE-1236 `buildCsv` / `buildTsv` / `downloadCsv` / `buildXlsxBlob` (opt-in `quoteSignedNumbers`), `copyTextSafe`, bounded RFC 4180 `parseCsv` & `normalizeCsvHeader`, BigInt `numericInput` (`parseNonNeg`, `formatScaled` with opt-in `allowNonInteger`), multi-currency integer minor-unit `money`, IANA `timezone`, `createDebouncer`/`createDebouncedCallback`, `normalizeRagTone`, `evaluateExpiryItem`, `extractErrorMessage`, `buildQueryString`, `parseContentDispositionFilename`, headless `createOfflineRetryQueue`, `printHtmlDocument`, SPA resilience `isChunkLoadError`/`createChunkRecoveryHandler`/`importWithRetry`, `createVersionCacheEvictor`, `parseCacheEpochHeader`/`createLiveCacheInvalidator`, `createApiVersionStore`, `createSignOutStateWiper` with `clearOpenStoresOnBlocked`, `createScopedHeaderStore`, `detectInAppWebView`/`buildAndroidIntentBreakoutUrl`, `normalizeDecodedDates` (opt-in `preserveCycles`), `createServerClockOffsetTracker`, `createDualTransportClient`, `DualTransportApiError`, `parseRetryAfterHeader`, `uploadBlobToSlot`, `UploadSlotError`, `parseS3XmlError`, `parseSafeMarkdown`, `extractTemplateVariables`, `interpolateTemplate`, `findTriggerAtCaret`, `reconcileTimeline`, `createDwellTracker`, `ISO_COUNTRY_CODES`, `EXTENDED_ISO_COUNTRY_CODES`, `IsoCountryOptions` (`includeKosovo`), `isValidIsoCountryCode`, `getCountryName`, `listIsoCountries`, `extractFirstSafeUrl`), zero-dep universal `./media` codecs (`isCompressibleRasterMime`, `readJpegExifOrientation`, `shouldFallbackWebpToPng`, `computeTargetDimensions`, `compressImageBlob` with opt-in `passthroughOnDecodeError`, `createImageCompressWorkerHandler`, `rgbaToThumbHash`, `thumbHashToRgba`, `thumbHashToAverageRgba`, `thumbHashToApproximateAspectRatio`, `thumbHashToDataUrl`, `encodeThumbHashBase64`, `decodeThumbHashBase64`), zero-dep Vite 5/6/7/8 bundler plugin `./vite` (`abetaVitePlugin`, `createUseClientOnWarn`, `createUseClientOnLog`, `isUseClientDirectiveWarning`), and SSR-hydration-safe React 18/19 hooks (`useLocalStorage`, `usePWAInstall` + `initPwaInstallCapture`, `usePlatform` + `SSR_DEFAULT_PLATFORM_INFO`, `useOfflineQueue`, `useKeyedAsyncResource`, `useMutationAction`, `useFocusTrap`, `useClickBackpressure`, `useDebounce`, `useDebouncedCallback`, `useIsMobile`, `lazyWithRetry`, `useConnectionQuality`, `useTableKeyboardNav`, `useSignedUrlCache`, `useLinkPreviewExtractor`, `useDwellReadObserver`, `useReverseScrollAnchor`). | `.` (RSC/Node), `./utils` (RSC/Node), `./media` (RSC/Node/Worker), `./vite` (Node/Vite config), `./hooks` (Client) |
| **`@abeta.dev/ui`** | `packages/ui` | Zero-Radix Tailwind CSS v4 + native/Base UI design system primitives with 100% leaf export parity (zero heavy optional peers in root `.`; single optional `@base-ui/react` peer across 21 overlay/menu/select/scroll-area/sidebar/slider leaves incl. `./alert-dialog`, `./context-menu`, `./dropdown-menu`, `./hover-card`, `./menubar`, `./navigation-menu`, `./scroll-area`, `./sidebar`; 99 zero-dependency leaf subpaths; isolated `./input-otp`, `./resizable`, `./sonner`; WCAG 2.2 AA mobile-hardened controls), flagship `./data-sheet` Excel-like grid (isolating optional `@tanstack/react-table`), facade re-exports over `@abeta.dev/core` (`./utils`, `./hooks`), zero-`next-themes` `Toaster` theme adapter, triple CSS delivery (`./theme.css`, collision-free `./tokens-base.css`, `./style.css`), CSP-safe sandboxed `./pdf` & `./pdf-canvas`, and 132 standalone micro-bundles emitted into isolated `dist/leaves/<leaf>/` directories for scoped Tailwind v4 `@source` scanning. | `.`, `./utils`, `./hooks`, `./pdf`, `./pdf-canvas`, `./hooks/use-toast`, `./theme.css`, `./tokens-base.css`, `./style.css`, 132 standalone component leaves (99 zero-dep + 21 Base UI-only + isolated `./input-otp`, `./resizable`, `./sonner`, `./data-sheet`, `./command`, `./combobox`, `./async-select`, `./drawer`, `./calendar`, `./date-range-picker`, `./chart`, `./carousel`, `./form`, `./confetti`) |
| **`@abeta.dev/india`** | `packages/india` | Offline Indian statutory validators (ISO/IEC 7064 Mod-36 GSTIN checksum `validateGSTIN` / `computeGSTINCheckDigit` / `isValidGSTINChecksum`, PAN, IFSC, FSSAI, Pincode, Phone, Bank Account), exact BigInt integer-paise FY 2026-27 GST/TDS & Section 194R barter/benefit engine (`calculateGstTdsPaise`), GST split & TDS calculators, timezone-safe IST dates & exact-paise INR formatting, Lakhs/Crores formatting, NPCI UPI URIs, regional datasets, bilingual FinTech cards (`./react` with zero static `qrcode` import), and isolated `./upi-qr` leaf (`UpiQrCard` with static `qrcode` binding). | `.` (RSC/Node), `./react` (Client), `./upi-qr` (Client QR Leaf) |
| **`@abeta.dev/talent`** | `packages/talent` | `ProofOfWorkCertificate` (print-optimized), `CheckpointRunner`, `DiagnosticQuiz`, `PipelineKanban`, `ProofOfWorkCard`, `MatchScoreGauge`, `RadarSweep`, `SalaryRangeDisplay`. | `.` (Client) |
| **`@abeta.dev/auth`** | `packages/auth` | Headless `AuthClient` (HttpOnly refresh mutex, CSRF, cross-tab invalidation), `createAuthenticatedFetch`, RFC 7636 PKCE & OAuth URL helpers (`generateOAuthState`, `generateCodeVerifier`, `generateCodeChallenge`, `isValidRedirectUrl`), browser-safe JWT payload helpers (`decodeJwtPayload`, `isTokenExpired`, `getTokenSecondsRemaining`), RBAC `createPermissionEvaluator`, feature-flag & RFC 8693 impersonation primitives (`isFeatureEnabled`, `normalizeFeatureFlagMap`, `parseImpersonationClaim`, `isImpersonationExpired`, `FeatureFlagProvider`, `useFeatureFlags`, `useFeatureFlag`, `FeatureDisabledGuard`, `ImpersonationBanner`), one-shot OAuth CSRF state store (`createOAuthStateStore`), non-secret UX session hint (`createSessionHint`), `TokenManager`, React bindings, and semantic-token auth forms. | `./core` (Zero-React), `./react` (Client), `./impersonation-banner` (Zero-Radix Client Leaf), `.` (Full client + UI) |
| **`@abeta.dev/analytics`** | `packages/analytics` | Behavioral `AnalyticsEngine`, offline-persisted `AnalyticsQueue`, `SessionManager`, `DomTracker`, `createRuntimeErrorWatchdog` (burst-throttled runtime/API/freeze telemetry), pluggable vendor adapters (`ConsoleAdapter`, `HttpAdapter`, `GoogleAnalyticsAdapter` with Consent Mode v2 & `loadGtagScript`, zero-dep `FirebaseAnalyticsAdapter`, `MixpanelAdapter`), React hooks/wrappers (`AnalyticsProvider`, `useAnalytics`, `TrackArea`, `PageViewTracker`, `useThrottledRoutePing`), plus field observability primitives (`createConsentController`, `defineAnalyticsTaxonomy`, `createTypedTracker`, `WEB_VITAL_THRESHOLDS`, `rateWebVital`, `observeWebVitals`, `createWebVitalsAnalyticsReporter`, `createErrorBoundaryReporter`, `createTraceparent`, `parseTraceparent`, `createObservabilityHeaders`). | `.` (RSC/Node), `./react` (Client) |
| **`@abeta.dev/push`** | `packages/push` | Zero-dependency W3C Web Push (RFC 8291/8292 VAPID default), isolated optional Firebase FCM adapter (`./fcm`), Service Worker lifecycle helpers (`./sw` + root templates), `createBffPushTransport` (`sdui-bff@v0.6.0`), `createTabLeaderElection` cross-tab bus (`post`/`onMessage`/`close`) & `localStorage` fallback, `startLeaderElectedSseStream`, and accessible React push + SSE inbox UI (`PushPermissionBanner`, `NotificationPreferencesCard`, `NotificationBellInbox`). | `.` (Universal), `./fcm` (Isolated FCM), `./sw` (Service Worker), `./react` (Client) |
| **`@abeta.dev/mcp`** | `packages/mcp` | Zero-dependency offline-first stdio MCP server (`abeta-mcp`) and programmatic SDK over `registry.json`, `context-graph.json`, `rag-chunks.jsonl`, and `llms.txt`. | `.` (Node SDK), `bin: abeta-mcp` |
| **`@abeta.dev/react-libs`** | `.` (root) | Backward-compatible omnibus re-export package formally tracked in [`deprecations.json`](../deprecations.json) (sunset `v1.0.0`). | `.`, `./utils`, `./india`, `./india/react`, `./analytics`, `./analytics/react`, `./pdf`, `./hooks/use-toast`, `./auth`, leaf micro-bundles |

---

## 2. Three-Tier Runtime Boundary Architecture

Every compiled ESM/CJS artifact belongs to exactly one runtime tier, enforced automatically in CI by `scripts/verify-directives.mjs` and `scripts/check-leaf-imports.mjs`:

1. **Universal / RSC / Node-Safe Tier (Zero `'use client'`, Zero DOM/React leaks):**
   - `@abeta.dev/core` (`.`, `./utils`, `./media`, `./vite`), `@abeta.dev/ui/utils`, `@abeta.dev/india`, `@abeta.dev/auth/core`, `@abeta.dev/analytics`, `@abeta.dev/push` (`.`, `./fcm`, `./sw`), `@abeta.dev/mcp`, and legacy `@abeta.dev/react-libs/{utils,india,analytics}`.
   - Guaranteed free of `'use client'` anywhere in the compiled body and free of `@abeta.dev/ui` imports so backend/RSC services pay zero UI bloat.
   - Additionally, `scripts/process-safety-checker.mjs` (enforced inside `scripts/check-leaf-imports.mjs`) runs a TypeScript AST scan across all compiled `.js`/`.cjs` bundles of the 7 browser workspace packages (`core`, `ui`, `india`, `talent`, `auth`, `analytics`, `push`) and root `dist/` to guarantee `0` unguarded `process` accesses in Vite / native browser ESM runtimes.
2. **React Client Component Tier (`'use client';` required within first 40 bytes):**
   - `@abeta.dev/core/hooks`, `@abeta.dev/ui` (zero-heavy-optional-peer root + lightweight `./hooks` + 132 per-leaf micro-bundles in `dist/leaves/<leaf>/` achieving 100% root-to-leaf coverage: 99 zero-dependency subpaths, 21 `@base-ui/react`-only leaves incl. `./alert-dialog`, `./context-menu`, `./dropdown-menu`, `./hover-card`, `./menubar`, `./navigation-menu`, `./scroll-area`, `./sidebar`, isolated `./input-otp`, `./resizable`, `./sonner`, plus heavy optional-peer leaves `./data-sheet`, `./command`, `./combobox`, `./async-select`, `./drawer`, `./calendar`, `./date-range-picker`, `./chart`, `./carousel`, `./form`, `./confetti`), `@abeta.dev/india/react`, `@abeta.dev/india/upi-qr`, `@abeta.dev/talent`, `@abeta.dev/auth`, `@abeta.dev/auth/react`, & `@abeta.dev/auth/impersonation-banner`, `@abeta.dev/analytics/react`, `@abeta.dev/push/react`.
3. **Isolated Browser Worker Tier (CSP-Safe Sandboxed):**
   - `@abeta.dev/ui/pdf`, `@abeta.dev/ui/pdf-canvas`, and `@abeta.dev/react-libs/pdf` isolate `pdfjs-dist` worker code away from both SSR bundles and default UI barrels, require consumer-provided local `workerSrc` (zero `unpkg.com` CDN dependency), and enforce `sandboxed = true` defaults.

---

## 3. Triple CSS Delivery Architecture

- **Tailwind CSS v4 Consumers (Standard):** Import `@abeta.dev/ui/theme.css` (defining `@theme inline` tokens including `--success`/`--warning`/`--info` and cascade layer order) and declare either per-leaf `@source "../node_modules/@abeta.dev/ui/dist/leaves/<leaf>";` (recommended for leaf-only consumers to keep production CSS minimal) or `@source "../node_modules/@abeta.dev/ui";` (for root-barrel apps, plus other installed `@abeta.dev/*` UI packages). No `tailwind.config.*` file is used.
- **Tailwind CSS v4 Consumers (Collision-Free Adapter):** Import `@abeta.dev/ui/tokens-base.css` when your host app already defines its own `--color-accent`, `--font-sans`, `--font-display`, or `--color-chart-*` tokens; `tokens-base.css` exposes `--abeta-*` alias variables with safe fallbacks and zero host token overrides.
- **Zero-Tailwind Consumers:** Import `@abeta.dev/ui/style.css` once at the application entry point. Compiled utility classes and variables are encapsulated inside `@layer abeta-ui` (and `@layer react-libs` for root) to prevent host stylesheet collisions.
- **Token Authority:** [`src/styles/theme.css`](../src/styles/theme.css), [`packages/ui/src/styles/tokens-base.css`](../packages/ui/src/styles/tokens-base.css), and [`DESIGN.md`](../DESIGN.md) own all semantic variables (`--background`, `--foreground`, `--primary`, `--destructive`, `--success`, `--warning`, `--info`, `--border`, `--ring`, `--radius`, Okabe-Ito `--chart-1..5`).

---

## 4. Knowledge Graph, RAG & AI Discovery Layer

| Artifact | Location | Consumer Role |
| :--- | :--- | :--- |
| **Machine Context Graph** | [`public/context-graph.json`](../public/context-graph.json) | Committed, CI-verified JSON-LD graph mapping Ecosystem → Packages → Subpaths → Symbols → Deprecations → ADRs → Skills → Grounding Docs. |
| **RAG Corpus** | [`public/rag-chunks.jsonl`](../public/rag-chunks.jsonl) | Pre-chunked, URN-linked, SHA-256-stamped JSONL records for vector/hybrid retrieval. |
| **Package Registry** | [`public/registry.json`](../public/registry.json) | Structured catalog of all 9 packages, subpaths, runtime flags, peers, and URLs. |
| **LLM Indexes & Skills** | [`llms.txt`](../llms.txt), [`public/llms-full.txt`](../public/llms-full.txt), `skills/react-libs*/SKILL.md` | Compact and full `llmstxt.org` indexes + 10 portable Agent Skills. |
| **MCP Server** | [`packages/mcp`](../packages/mcp/README.md) | Offline-first stdio MCP server (`npx -y @abeta.dev/mcp`) exposing 5 query tools and 4 resources. |
| **Local AST CodeGraph** | `graphify-out/graph.json`, `graphify-out/GRAPH_REPORT.md` | Gitignored local call/import AST graph for deep intra-file impact tracing when present. |

---

## 5. Authoritative References & ADRs

- **Product & Design Authorities:** [`PRODUCT.md`](../PRODUCT.md) (product truth), [`DESIGN.md`](../DESIGN.md) (visual tokens & accessibility craft), [`docs/analytics-architecture.md`](./analytics-architecture.md), [`docs/push-notifications-architecture.md`](./push-notifications-architecture.md), [`docs/recipes/vite-and-dual-app-architecture.md`](./recipes/vite-and-dual-app-architecture.md) (Vite 5/6/7/8 + dual-app public/internal architecture), and [`docs/recipes/frontend-observability-and-nextjs-architecture.md`](./recipes/frontend-observability-and-nextjs-architecture.md) (field observability & Next.js App Router architecture).
- **Architecture Decision Records (`docs/adr/`):**
  - [`0001-tsup-and-dual-module-publishing.md`](./adr/0001-tsup-and-dual-module-publishing.md) — Dual ESM/CJS + DTS build architecture
  - [`0002-peer-vs-optional-dependencies.md`](./adr/0002-peer-vs-optional-dependencies.md) — Optional peer dependency strategy
  - [`0003-ssr-and-react-server-components-architecture.md`](./adr/0003-ssr-and-react-server-components-architecture.md) — RSC & `'use client'` boundaries
  - [`0004-accessibility-baseline-and-wcag-compliance.md`](./adr/0004-accessibility-baseline-and-wcag-compliance.md) — WCAG 2.1/2.2 AA baseline
  - [`0005-controlled-and-uncontrolled-component-convention.md`](./adr/0005-controlled-and-uncontrolled-component-convention.md) — State ownership conventions
  - [`0006-domain-subpath-isolation-architecture.md`](./adr/0006-domain-subpath-isolation-architecture.md) — Domain subpath isolation
  - [`0007-exact-optional-property-types-compatibility.md`](./adr/0007-exact-optional-property-types-compatibility.md) — Strict `exactOptionalPropertyTypes` compatibility
- **Next Grounding Step:** Continue to [`docs/flows.md`](./flows.md).
