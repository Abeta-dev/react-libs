# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **`@abeta.dev/analytics` & `@abeta.dev/analytics/react` (Field Observability Primitives):**
  - Added SSR-safe consent gate (`createConsentController`, `ConsentState`, `ConsentListener`, `ConsentController`, honoring DNT and Global Privacy Control) and opt-in `consentRequired` / `initialConsent` / `respectDoNotTrack` options on `AnalyticsConfig` with zero pre-consent storage writes, DOM mutations, adapter initialization, or queue flushes; added `AnalyticsQueue.clear()` on revocation, `hasConsent()` / `setConsent()` / `subscribeConsent()` on `AnalyticsEngine`, reactive `consentGranted` on `useAnalytics()`, and a referentially stable frozen no-op fallback outside `AnalyticsProvider` and during SSR.
  - Added canonical event taxonomy and typed best-effort tracker (`defineAnalyticsTaxonomy`, `TaxonomyEventName`, `createTypedTracker`) validating unique lowercase `snake_case` names up to 40 characters while rejecting arrays, prototype-pollution keys, and duplicate event names.
  - Added zero-dependency real-user Core Web Vitals primitives (`WEB_VITAL_THRESHOLDS`, `WebVitalName`, `WebVitalRating`, `WebVitalMetric`, `rateWebVital`, `observeWebVitals`, `createWebVitalsAnalyticsReporter`) using native browser performance observers with prerender `activationStart` adjustment, background-tab `firstHiddenTime` gating, `takeRecords()` flushing, CLS=0 reporting, top-10 INP retention, and Next.js web-vitals compatibility.
  - Added secret/PII-scrubbed error boundary telemetry bridge (`createErrorBoundaryReporter`) supporting both `track` and `captureError` sinks without throwing.
  - Added universal W3C Trace Context correlation helpers (`createTraceparent`, `parseTraceparent`, `ParsedTraceparent`, `createObservabilityHeaders`) with forward-compatible version parsing and strict printable US-ASCII `x-request-id` sanitization for end-to-end tracing with Go BFFs and OpenTelemetry collectors.
- **`@abeta.dev/talent` (Vitest & Accessibility Test Coverage):** Wired `packages/talent` into `vitest.config.ts` test and V8 coverage discovery alongside scoped package aliases and added component + `axe-core` tests covering `MatchScoreGauge`, `SalaryRangeDisplay`, `ProofOfWorkCard`, `ProofOfWorkCertificate`, `RadarSweep`, `PipelineKanban`, `DiagnosticQuiz`, and `CheckpointRunner`.
- **Next.js App Router Starter & Recipe (`examples/nextjs-app-router`, `docs/recipes/frontend-observability-and-nextjs-architecture.md`):** Hardened `examples/nextjs-app-router` with `app/providers.tsx` (consent-gated `AnalyticsProvider` + `observeWebVitals`), `app/loading.tsx`, `app/error.tsx` (`createErrorBoundaryReporter`), `app/not-found.tsx`, and feature-module boundaries under `modules/settlement/`, plus an indexed production architecture recipe.
- **`@abeta.dev/core` (`safeOAuthRedirectUrl`, `useTableKeyboardNav`):** Added opt-in `allowSubdomains?: boolean` and `allowNonDefaultPort?: boolean` options (both defaulting to `true` for 100% backward compatibility) to `SafeOAuthRedirectUrlOptions` for strict exact-host and default-port OAuth redirect pinning; and updated `useTableKeyboardNav` to support `initialIndex: -1` (unengaged state until the first navigation key while keeping row `0` keyboard-tabbable) and optional `onSelect` on Enter when `activeIndex >= 0` in global `window` shortcut mode.
- **`@abeta.dev/ui` (`InfoTip`, `Card`, `StandardCard`, `DataSheet`, `PdfCanvasViewer`, `PdfViewer`):**
  - Added optional `portal?: boolean` (default `false`) to `InfoTip` rendering into `document.body` with fixed viewport positioning, automatic vertical/horizontal flipping, resize observation, and passive rAF-coalesced scroll/resize tracking so scrolling `<Sheet>`/`overflow-y-auto` containers never clip tooltips.
  - Added optional semantic landmark `as?: "div" | "section" | "article" | "aside" | "main" | "header" | "footer"` (default `"div"`) to `Card` (`CardElement`, `CardProps`, `CardComponent`) and `StandardCard` (`StandardCardComponent`).
  - Added independent optional `enableCopy?: boolean` (defaulting to `enableExport`) and `enableDensityToggle?: boolean` (defaulting to `true`) toolbar toggles on `DataSheet` and `SheetToolbar`.
  - Added optional `isLoadingEngine?: boolean` (default `false`) on `PdfCanvasViewer` and `PdfViewer` so consumers dynamically importing `pdfjs-dist` display `PdfLoadingState` instead of flashing the "PDF engine not configured" error state.
- **`@abeta.dev/india` (`formatInrCompact`):** Added optional `space?: boolean` (default `true` for 100% backward compatibility) to `FormatInrCompactOptions` so callers can format compact currency without a separator space (e.g. `formatInrCompact(35_000, { space: false })` → `"₹35K"`).

### Fixed
- **`@abeta.dev/auth` (`parseImpersonationClaim`, `isImpersonationExpired`, `getImpersonationRemainingMs`, `ImpersonationBanner`):** Made `toEpochMs` idempotent with a `< 1e10` seconds/milliseconds cutoff (clamping parsed/converted millisecond values `< 1e10` to `0` so 1970 timestamps are never double-scaled into future years and non-finite / `<= 0` timestamps always fail closed as expired); reset `useImpersonationClock`'s `onExpired` notification ref when `isExpired` returns to `false` while normalizing `-0`/`0` and non-finite expiries; extracted bracket/paren-aware Tailwind v4 class merging into `banner-class-merge.ts` for `ImpersonationBanner` (supporting arbitrary/CSS-var color/size/radius tokens without false-positiving `text-shadow-*`, `text-[.875rem]`, `border-1`/`border-3`/`border-b-1`, or `bg-none`/`bg-size-*`/`bg-position-*`); and added a bundle size gate for `packages/auth/dist/impersonation-banner.js`.
- **`@abeta.dev/core` (`safeOAuthRedirectUrl`, `useTableKeyboardNav`):** Rejected leading and trailing dot hostnames in `safeOAuthRedirectUrl` to prevent exact-host pinning bypasses; guarded global `window` Enter `onSelect` in `useTableKeyboardNav` against nested ARIA widgets (`treeitem`, `listbox`, `menu`, `menuitemcheckbox`, `menuitemradio`, `area[href]`), open dialogs/drawers (`drawerOpen`, `<dialog open>`, `[role="dialog"]`, `[role="alertdialog"]`), Shift+Enter, and key repeat; and clamped empty-table `setActiveIndex` updates consistently.
- **`@abeta.dev/ui` (`InfoTip`, `StandardCard`, `Input`, `DataSheet`, `SheetToolbar`, `PdfViewer`, `PdfCanvasViewer`, Forced-Colors Focus Outlines):**
  - Hardened `InfoTip`: gated dismissal and pointer guard on `tipVisible` and `shouldPortal` (fixing portaled `defaultOpen` and live `portal` toggles), listened for Escape on `window` capture with `stopImmediatePropagation()` and separate-modal pass-through (coordinating cleanly with `useFocusTrap`), increased hover bridges to `12px` (`h-3`/`w-3`, WCAG 1.4.13), eliminated `(0, 0)` flash via pre-layout `visibility: hidden`, closed portaled tips when the trigger scrolls completely out of the viewport, removed redundant bubble `onBlur`, and checked `ownerDocument?.defaultView?.Node`.
  - Fixed `StandardCard` polymorphic ref typing (`StandardCardComponent`) so non-div landmark refs (e.g. `<StandardCard as="section" ref={sectionRef} />`) typecheck cleanly.
  - Normalized empty, whitespace-only, boolean, and recursive array `unitPrefix`/`unitSuffix` values in `Input` so empty adornments render a bare `<input>`, and added `has-[:read-only]:focus-within:ring-0` on the adorned wrapper.
  - Hid the visual `SheetToolbar` wrapper (preserving the `sr-only` live region) when all toolbar controls are disabled, added `aria-pressed` plus visible density name on the density toggle button (WCAG 2.5.3), and simplified `hasTopErrorState` in `DataSheet`.
  - Prevented `PdfViewer` from mutating `react-pdf`'s global singleton `workerSrc` while `isLoadingEngine` is `true` without `pdfjsLib`, enforced upfront `isSafePdfUrl` validation before showing `isLoadingEngine` loading state in `PdfViewer` and `PdfCanvasViewer`, and guarded `roundZoomScale` against non-finite or non-positive scale values.
  - Replaced bare `focus-visible:outline-none` / `focus:outline-none` / `outline-none` with `focus-visible:outline-2 focus-visible:outline-transparent` across interactive controls (`Button`, `Badge` with `focus-visible:ring-2`, `Chip`, `Switch`, `InfoTip`, `Input`, `Textarea`, `AccessibleTabBar`, `SheetToolbar` search & reset buttons, PDF viewer toolbar/pagination controls, and `ImpersonationBanner` exit button), while keeping `outline-none` on `RangeSlider`'s hidden `<input type="range">` so only the visible thumbs draw forced-colors outlines (`outline-offset-2`).
- **`@abeta.dev/india` (`formatInrCompact`):** Guarded `formatTrimmedNumber` against trimming trailing zeros from scientific-notation exponents (e.g. `1.2e107`).

## [0.39.1] - 2026-12-24

### Fixed & Hardened
- **`@abeta.dev/core/vite` (Vite 5/6/7/8 Type & Multi-Environment Parity):** Widened `AbetaVitePlugin`, `ViteUserConfigInputLike`, `ViteEnvironmentOptionsLike`, and `VitePluginHookContext` structural typing for strict `exactOptionalPropertyTypes` and `defineConfig` compatibility across Vite 5, 6, 7, and 8; chained Rollup `build.rollupOptions.onLog` alongside `onwarn` and added `configEnvironment` per-environment hook support for Vite 6–8 SSR and multi-environment builds.
- **`@abeta.dev/push` & `@abeta.dev/push/sw` (Dual-App Same-Origin Push Isolation & Fail-Closed Security):**
  - Partitioned IndexedDB metadata keys per app scope (`device:${scopePath}` with root-only legacy `'device'` fallback) and added subpath BFF `apiBaseUrl` persistence/resolution (`https://app.example.com/api/admin` or `/api/admin`) with fail-closed behavior whenever explicit `apiBaseUrl` or `apiOrigin` is invalid, blocked by `allowedApiOrigins`, or relative.
  - Added root-SW subpath exclusion (`excludeScopePaths` in `attachWebPushHandlers`; `DEFAULT_EXCLUDE_SCOPE_PATHS` / `self.ABETA_PUSH_EXCLUDE_SCOPES`) and `includeUncontrolled` / `self.ABETA_PUSH_INCLUDE_UNCONTROLLED` controls across `@abeta.dev/push/sw`, `templates/sw.js`, and `templates/firebase-messaging-sw.js`.
  - Hardened Service Worker message isolation (`isMatchingServiceWorkerScope`, `hasExactOrigin`, `isSameOriginUrl`) to fail closed on non-SW `event.source`, opaque/empty origins, `blob:`/credentialed URLs, and cross-scope spoofs; rejected sentinel `'sw'` device IDs; added 4s `AbortSignal.timeout` on background `PUT /api/v1/push/devices`; parallelized click focus/openWindow with receipt delivery; added `payload.actions` + `event.action` parity in `templates/sw.js` with malformed-action guards; froze relative `./sw.js` and `./` scopes in `VapidPushAdapter` & `FcmPushAdapter` against SPA `history.pushState` drift; normalized trailing-slash scopes (`'/admin'` → `'/admin/'`) with strict `isWorkerActivated` wait; and serialized `PushClient` IndexedDB persist/clear operations via `metaOpChain` + `metaEpoch` so delayed writes cannot resurrect cleared logout metadata.
- **`@abeta.dev/ui` (Zero-Mismatch React 19 Hydration, Shared Contexts & Strict Types):**
  - Updated `SidebarProvider` (`@abeta.dev/ui/sidebar`) to initialize strictly from `defaultOpen` during SSR/hydration and sync `document.cookie` post-hydration in `useEffect`, enforce RFC 6265bis (`__Host-` / `__Secure-`) prefix invariants fail-closed with a null-safe dev warning, and declare `| undefined` on `defaultOpen`/`open`/`onOpenChange` for `exactOptionalPropertyTypes: true`.
  - Shared `Symbol.for(...)` React contexts (`getSharedContext`) across `SidebarProvider`, `ToastProvider`, and `TooltipProvider` to prevent split contexts across bundler chunks, and guarded `typeof window.location.hostname === "string"` in `isLocalHttpDevOrigin()` (`pdf-viewer-actions.ts`).
- **Docs, Recipes, Storybook & Examples:** Hardened Vercel Multi-Zones & single-project Next.js + Vite `/admin/` proxy documentation (`skipTrailingSlashRedirect: true`, Vite `dist/` root rewrites, same-origin HttpOnly + CSRF cookie sharing), refreshed Storybook (`DualStackGuide.stories.tsx`, `Introduction.stories.tsx`, `Performance.stories.tsx`, `Playground.stories.tsx`, live `performance-data.json`), updated both runnable starters (`examples/nextjs-app-router`, `examples/vite-react-19`), and regenerated `public/context-graph.json`, `public/rag-chunks.jsonl`, and `public/registry.json` at `v0.39.1`.

## [0.39.0] - 2026-12-24

### Added
- **`@abeta.dev/ui` (100% Leaf Export Parity — 132 Standalone Per-Leaf Micro-Bundles / 99 Zero-Dep Leaves):** Exposed 58 standalone per-leaf subpath exports under isolated `dist/leaves/<leaf>/` directories (zero relative sibling JS imports for scoped Tailwind CSS v4 `@source`) so no consumer ever has to import the `@abeta.dev/ui` root barrel: all 8 remaining Base UI overlays (`./alert-dialog`, `./context-menu`, `./dropdown-menu`, `./hover-card`, `./menubar`, `./navigation-menu`, `./scroll-area`, `./sidebar` exporting `SidebarProvider`, `useSidebar`, `Sidebar`, and `SidebarMenu`), 7 Base UI composites (`./confirm-dialog`, `./create-entity-panel`, `./diagnostic-quiz`, `./filter-select`, `./language-toggle`, `./persona-dropdown`, `./role-empty-state`), 3 isolated single-peer widget leaves (`./input-otp`, `./resizable`, `./sonner` with drop-in `SonnerToaster`/`Sonner` aliases), and 40 zero-dependency UI leaves (`./active-filter-badge`, `./alert`, `./amount-summary-card`, `./banner`, `./bilingual-tooltip`, `./detail-grid`, `./empty`, `./file-upload`, `./image-viewer`, `./info-list`, `./kbd`, `./kpi-card`, `./line-items-card`, `./loading-state`, `./metric-ticker`, `./multi-select`, `./onboarding-notice`, `./onboarding-panel`, `./page-header`, `./pagination`, `./payment-ledger`, `./progress-ring`, `./quota-card`, `./reaction-bar`, `./search-field`, `./skill-tag-cloud`, `./spinner`, `./status-badge`, `./stepper`, `./timeline`, `./toaster`, `./typography`, `./workspace-banner`, `./checkpoint-runner`, `./match-score-gauge`, `./pipeline-kanban`, `./proof-of-work-card`, `./proof-of-work-certificate`, `./radar-sweep`, `./salary-range-display`). Enforced 100% root-to-leaf parity and per-leaf optional-peer isolation in `check:leaf-imports`, `compatibility-matrix.test.ts`, `leaf-overlay-isolation.test.tsx`, and packed consumer Fixtures 2, 3, and 5.
- **`@abeta.dev/core/vite` (Zero-Dep Vite 5/6/7/8 Plugin & Warning Filters):** Launched zero-dependency universal subpath `@abeta.dev/core/vite` exporting `abetaVitePlugin`, `createUseClientOnWarn`, `createUseClientOnLog`, and `isUseClientDirectiveWarning` (`enforce: "post"`, automatically wiring Rolldown `build.rolldownOptions.onLog` on Vite 8 or Rollup `build.rollupOptions.onwarn` on Vite 5–7 with zero conflict warnings, chaining existing handlers, and verifying strict `exactOptionalPropertyTypes` compatibility against Vite 8).
- **Dual-Stack (Next.js Public + Vite Internal SSO) & Subpath Isolation (`@abeta.dev/ui`, `@abeta.dev/push`, `@abeta.dev/auth`, `@abeta.dev/analytics`):**
  - Added optional RFC 6265 validated `cookieName` and `cookiePath` props (plus automatic HTTPS `; Secure`, `__Host-`/`__Secure-` invariants, and React 19 pure state updates) on `SidebarProvider` (`@abeta.dev/ui/sidebar`) for same-origin dual-portal isolation.
  - Added automatic subpath scope inference (`inferSwScope` -> `/admin/sw.js` infers `/admin/`), exact-scope lookup preventing root `/` SW shadowing, `'activating'`-safe registration readiness, and subpath-bounded Window-client isolation across `VapidPushAdapter`, `FcmPushAdapter`, `attachWebPushHandlers` (`@abeta.dev/push/sw`), and copyable `templates/sw.js` & `templates/firebase-messaging-sw.js`.
  - Allowed loopback Vite dev PDF worker URLs (`http://localhost`, `127.0.0.1`, `[::1]`) with strict control-character and triple-slash rejection in `isSafePdfWorkerSrc` (`@abeta.dev/ui/pdf` & `@abeta.dev/ui/pdf-canvas`).
  - Added TypeScript AST browser-runtime `process`-safety checker (`scripts/process-safety-checker.mjs` inside `check:leaf-imports`) scanning all compiled bundles across root and all 7 browser packages (`0` unguarded `process` references) alongside null-safe `isDevRuntime()` in `OAuthButtonGroup` (`@abeta.dev/auth`).
  - Stabilized `PageViewTracker` (`@abeta.dev/analytics/react`) with cycle-safe canonical `serializeMetadataKey` and effect-synced refs (zero render-phase ref mutation).
- **Packed Vite 8 Subpath Fixture, Modernized Starters, Public Storybook Dual-Stack Guide & AI Graph Recipes:** Added packed-tarball Fixture 6 (`fixture-vite-tailwind-subpath-sso` with Vite 8, `@tailwindcss/vite`, `@abeta.dev/ui/tokens-base.css`, per-leaf `@source`, `/admin/` base, AST checks, and Vite SSR), upgraded `examples/vite-react-19` to Vite 8 + `abetaVitePlugin()` + `@tailwindcss/vite` + `lazyWithRetry` + offline CI `check:examples:build` gate, upgraded `examples/nextjs-app-router` to per-leaf `@source`, added interactive Storybook guide `Foundations & Docs/Vite & Next.js Dual-Stack Guide` + refreshed public Storybook SEO metadata (zero stale Radix references), authored `docs/recipes/vite-and-dual-app-architecture.md`, and indexed `docs/recipes/*.md` directly into `public/context-graph.json`, `public/rag-chunks.jsonl`, and `public/registry.json`.

## [0.38.0] - 2026-12-23

### Changed
- **`@abeta.dev/ui` & `@abeta.dev/talent` (Zero `@radix-ui/*` — Base UI Overlays & Native Zero-Dependency `Toast`):** Eliminated all 13 remaining `@radix-ui/react-*` packages across the entire repository (`0` Radix packages remain). Migrated `Dialog`, `Sheet`, `AlertDialog`, `Popover`, `Tooltip`, `HoverCard`, `DropdownMenu`, `ContextMenu`, `Menubar`, `NavigationMenu`, `Select`, `ScrollArea`, and `Slider` to a single optional `@base-ui/react` (`>=1.0.0 <2.0.0`) peer via a backward-compatible `asChild` + `render` adapter (`packages/ui/src/internal/base-ui-compat.tsx`), preserving existing DOM, `data-state`, ARIA, keyboard, and single-argument callback parity; replaced `@radix-ui/react-toast` with a zero-dependency accessible live-region `Toast` primitive (making `./toast` the 59th zero-dependency leaf subpath, requiring neither `@radix-ui/*` nor `@base-ui/react`); decoupled `Command` and `Drawer` declaration outputs from `@radix-ui/react-dialog`; replaced `@radix-ui/react-dialog` with `@base-ui/react` in `@abeta.dev/talent` and `examples/vite-react-19`; and deduplicated remaining legacy `src/components/ui/*` overlay/layout mirrors into thin re-exports.
- **`@abeta.dev/core` & `@abeta.dev/analytics` (Zero Import Cycles):** Extracted internal type-only declarations into `packages/core/src/hooks/offline-queue-types.ts` and `packages/analytics/src/error-watchdog-types.ts` with 100% identical public type re-exports from `use-offline-queue.ts` and `error-watchdog.ts`, achieving `0` runtime cycles and `0` `import type` cycles across all production source files.

## [0.37.0] - 2026-12-23

### Added
- **`@abeta.dev/core` & `@abeta.dev/core/utils` (`createSignOutStateWiper` open-store fallback):** Added optional `clearOpenStoresOnBlocked` to `SignOutStateWiperOptions` (alongside structural `SignOutIDBObjectStoreLike`, `SignOutIDBTransactionLike`, `SignOutIDBObjectStoreNamesLike`, `SignOutIDBDatabaseLike`, `SignOutIDBOpenRequestLike` types, `"cleared_open_stores"` in `SignOutIndexedDBStatus`, and `clearedStores` on `SignOutIndexedDBOutcome`): pre-clears matching existing object stores in a `'readwrite'` transaction before invoking database deletion (avoiding connection-queue deadlocks while aborting `onupgradeneeded` so non-existent databases are never created), closes the handle safely, and reports `"cleared_open_stores"` within a single bounded timeout if deletion is `"blocked"` or `"timed_out"` (transparently re-exported via `@abeta.dev/ui/utils`).
- **`@abeta.dev/core/media` (`isCompressibleRasterMime` & `passthroughOnDecodeError`):** Exported `isCompressibleRasterMime` classifying browser-decodable single-frame raster MIME types (`image/jpeg`, `image/jpg`, `image/png`, `image/webp`, `image/bmp`) vs non-compressible/animated/vector/mobile-raw types (`image/heic`, `image/heif`, `image/gif`, `image/svg+xml`, `image/avif`, empty/non-image), and added opt-in `passthroughOnDecodeError` on `CompressImageOptions` so `compressImageBlob` safely passes through non-compressible raster blobs or decode failures (`reencoded: false` in `CompressedImageResult`) while keeping SVG/XML/HTML XSS guards, `maxInputBytes`, decompression-bomb limits, and `AbortSignal` fail-closed.
- **`@abeta.dev/auth/core` & `@abeta.dev/auth` (`createSessionHint` source metadata & `crossTabOnly`):** Enhanced `SessionHint` `subscribe(listener, options?)` to pass `SessionHintChangeMeta` (`{ source: "local" | "storage" }` via `SessionHintChangeSource`) as the second callback argument to `SessionHintListener` and accept `SessionHintSubscribeOptions` (`{ crossTabOnly?: boolean }`) so cross-tab listeners ignore same-tab `markSignedIn()`/`clear()` writes and eliminate same-tab double-logout re-entrancy with 100% backward compatibility.
- **`@abeta.dev/push`, `@abeta.dev/push/sw` & `@abeta.dev/push/react` (Pre-Logout Revocation, SW Window-Client Relay & Scoped SSE Reconnect Reconciliation):**
  - Added `preLogoutUnsubscribe` (`PreLogoutUnsubscribeOptions`) on `PushClient` (optional on `PushClientLike`, exposed via `useWebPush` / `UseWebPushResult`) to revoke active devices via authenticated `DELETE /api/v1/push/devices/:deviceId` before auth tokens are cleared, followed by local subscription and IndexedDB metadata teardown (`clearPushDeviceMeta`) without throwing when offline or unsubscribed, paired with `BindAuthLogoutOptions` (`{ localOnly?: boolean }`) on `bindAuthLogout` to clean up local state without issuing a post-logout `401` server DELETE request.
  - Extended `PushDeviceMeta` (`persistPushDeviceMeta`, `readPushDeviceMeta`) with optional non-secret `vapidPublicKey` and `apiOrigin` (strict HTTPS or loopback HTTP), updated `attachWebPushHandlers` (`AttachWebPushHandlersOptions` with optional `allowedApiOrigins`, `DEFAULT_FOREGROUND_MESSAGE_TYPE`, `DEFAULT_RECEIPT_MESSAGE_TYPE`, `DEFAULT_SUBSCRIPTION_ROTATED_MESSAGE_TYPE`, `SwPushReceiptMessage`, `SwSubscriptionRotatedMessage`) and `templates/sw.js` to relay `ABETA_PUSH_RECEIPT` and `ABETA_PUSH_SUBSCRIPTION_ROTATED` messages to exact same-origin open window clients (automatically flushed by `PushClient` with authenticated transport headers) while falling back fail-closed to IndexedDB `apiOrigin` + `vapidPublicKey` (or `oldSubscription.options.applicationServerKey`) when no window client is open.
  - Added optional `channelScope` (`TabLeaderSharedOptions`, `LeaderElectedSseOptions`, `UseNotificationInboxOptions`, `NotificationBellInboxProps`) to isolate multi-tenant/multi-user BroadcastChannel names and leader-election storage keys across tabs, plus `onReconnect` (`AuthenticatedSseOptions`, `FetchSseHandlers`, `startAuthenticatedSseStream`, `startLeaderElectedSseStream`, `useNotificationInbox`, `NotificationBellInbox`) with automatic silent REST delta reconciliation (`reconcileOnReconnect`) on SSE reconnect after drops or serverless edge timeouts.
- **`@abeta.dev/ui` (`./error-state` leaf, per-leaf `dist/leaves/<leaf>/` isolation & `RangeSlider` `minGap`/`summary`):** Shipped 74 per-leaf `dist/leaves/<leaf>/` UI micro-bundles (58 zero-Radix leaves) including standalone `@abeta.dev/ui/error-state` (`ErrorState`, `ErrorStateProps`), optional `minGap` and `summary` props on `RangeSlider`, and zero-arg / omitted-`storageKey` defaults on `createOfflineRetryQueue`.

### Changed
- **`@abeta.dev/ui` (Zero-Radix Native Core Primitives — 14 Core `@radix-ui/react-*` Packages Eliminated):** Replaced 14 core HTML/state `@radix-ui/react-*` packages (`slot`, `separator`, `label`, `aspect-ratio`, `progress`, `avatar`, `switch`, `checkbox`, `toggle`, `toggle-group`, `collapsible`, `accordion`, `tabs`, `radio-group`) with zero-dependency, React 18/19-safe, WCAG 2.2 AA native implementations (`packages/ui/src/internal/slot.tsx` + `packages/ui/src/lib/primitive-utils.ts`) preserving full DOM, ARIA, roving-keyboard, controlled/uncontrolled, and native `<form>` submission/reset parity. Reduced `@abeta.dev/ui` optional Radix peer dependencies from 27 to 13 (leaving only floating/overlay/scroll/slider primitives), expanded zero-Radix leaf subpaths from 38 to 58 (newly zero-Radix `./button`, `./copy-button`, `./field`, `./input-group`, `./label`, `./switch`, `./tabs`, plus 13 new standalone zero-Radix leaf micro-bundles: `./accordion`, `./aspect-ratio`, `./avatar`, `./breadcrumb`, `./button-group`, `./checkbox`, `./collapsible`, `./item`, `./progress`, `./radio-group`, `./separator`, `./toggle`, `./toggle-group` — 74 standalone UI micro-bundles total), removed `@radix-ui/react-slot` from `@abeta.dev/talent` and starter apps, and deduplicated the corresponding legacy `src/components/ui/*` mirrors into thin re-exports.

## [0.36.0] - 2026-12-22

### Added
- **`@abeta.dev/core` & `@abeta.dev/core/utils` (`parseCacheEpochHeader`, `createLiveCacheInvalidator`, `createApiVersionStore`, `createSignOutStateWiper`, `createScopedHeaderStore`):** Added four pure RSC/Node-safe cache-epoch and session-store utilities (transparently re-exported via `@abeta.dev/ui/utils`): `parseCacheEpochHeader` (`g:<uint>:u:<uint>`) & `createLiveCacheInvalidator` (monotonic global/user epoch tracking, `createVersionCacheEvictor` composition, `AbortController`-backed lifecycle-safe deploy polling with `visibilitychange` deadband throttling, and clean `stop()`/`dispose()`), `createApiVersionStore` (cached frozen-snapshot reactive `X-App-Version`/`X-API-Version` observer compatible with `useSyncExternalStore`), `createSignOutStateWiper` (deterministic allowlisted `localStorage`/`sessionStorage` wiping with `preserveKeys`, bounded-timeout IndexedDB deletion, Cache Storage prefix cleanup, and `onClear` hooks returning `SignOutWipeReport`), and `createScopedHeaderStore` (validated active tenant/workspace/org HTTP header store with optional storage persistence, cross-tab sync, and non-bypassable ASCII/CRLF header-injection protection).
- **`@abeta.dev/auth/core` & `@abeta.dev/auth` (`createOAuthStateStore`, `createSessionHint`):** Added pure TypeScript, zero-React `createOAuthStateStore` (`OAuthStateStore`, `OAuthStateStoreOptions`, `OAuthStateStorage`, `OAuthStateConsumeResult`, `OAuthStateConsumeFailureReason`) for CSPRNG-backed (`issue()` via `crypto.getRandomValues`) one-shot TTL-bounded OAuth CSRF state persistence with `sessionStorage` + fail-closed bounded in-memory fallback, and `createSessionHint` (`SessionHint`, `SessionHintOptions`, `SessionHintStorage`, `SessionHintListener`) for lightweight non-secret UX session-presence hints with optional cross-tab `"storage"` synchronization.
- **`@abeta.dev/analytics/react` (`useThrottledRoutePing`):** Added `'use client'` hook `useThrottledRoutePing` (`UseThrottledRoutePingOptions`, `RoutePingThrottleScope`) firing sync/async route activity callbacks at most once per `throttleMs` (default 60s) on `pathname` changes and optional `visibilitychange` / `focus` events, stripping query strings and hash fragments to prevent PII/token leakage, with true LRU per-route throttling, hidden-tab gating, React 19 concurrent-safe effect ref syncing, and automatic unmount cleanup.
- **`@abeta.dev/core/media` (EXIF-Stripping Canvas Image Compressor & ThumbHash Codec):** Added a zero-dependency universal `./media` subpath exporting `readJpegExifOrientation` (bounds-checked JPEG APP1 EXIF IFD0 `0x0112` parser for both little-endian II and big-endian MM byte orders), `shouldFallbackWebpToPng` (Safari / iOS WebKit WebP canvas fallback guard), `computeTargetDimensions`, `getExifOrientationTransform`, `compressImageBlob` (fail-closed SVG/XML/HTML rejection, pre-decode PNG/JPEG/GIF/WebP/BMP & post-decode image-bomb `maxInputDimension`/`maxInputPixels` DoS caps, EXIF/GPS stripping via fresh offscreen or HTML canvas redraw with immediate GPU buffer release, orientation baking `1..8`, `maxInputBytes` / monotonic `maxOutputBytes` guards, injectable `decodeBitmap`/`createCanvas` adapters, and graceful passthrough fallback), `createImageCompressWorkerHandler` (Web Worker `onmessage` helper), and the zero-dependency ThumbHash codec (`rgbaToThumbHash`, `thumbHashToRgba`, `thumbHashToAverageRgba`, `thumbHashToApproximateAspectRatio`, `thumbHashToDataUrl` pure PNG data URL encoder without canvas, `encodeThumbHashBase64`, `decodeThumbHashBase64`), alongside `DEFAULT_MAX_INPUT_DIMENSION`, `DEFAULT_MAX_INPUT_PIXELS`, `CompressImageOptions`, `CompressedImageResult`, `DecodedImageLike`, `CanvasSurfaceLike`, `Canvas2DContextLike`, `ImageCompressWorkerRequest`, `ImageCompressWorkerResponse`, `ImageCompressWorkerHandlerConfig`, `ThumbHashRgbaImage`, and `ThumbHashAverageRgba`.
- **`@abeta.dev/core` & `@abeta.dev/core/utils` (`createDualTransportClient` & `uploadBlobToSlot`):** Added zero-dependency dual-transport HTTP client (`createDualTransportClient`, `DualTransportApiError`, `isDualTransportApiError`, `BinaryCodec`, `parseRetryAfterHeader`) supporting JSON + optional caller-injected binary codecs (MessagePack, CBOR, etc.), cross-realm symbol branding, fail-closed relative & absolute origin pinning, RFC 9110 `Retry-After` parsing with safe-integer overflow guards, HTTP Date clock-skew observation (`clockSkewTracker` & `onResponse`), binary-buffer-preserving `normalizeDecodedDates`, URL secret redaction, and race-free 32-bit-clamped `AbortSignal` + timeout composition; added presigned direct-to-storage uploader (`uploadBlobToSlot`, `UploadSlotError`, `isUploadSlotError`, `PresignedUploadSlot`, `parseS3XmlError`) supporting R2/S3 PUT and S3/MinIO multipart POST (strictly appending policy fields before the file part), `credentials: "omit"` / `redirect: "error"` isolation, ambient Cookie/Bearer header rejection, fail-closed `safeHttpUrl`/`safeAllowedHostUrl` URL validation, bounded linear S3 XML error parsing without DOMParser, 32-bit-clamped `timeoutMs`, and monotonic byte progress via injectable XHR or fetch fallback.
- **`@abeta.dev/core` & `@abeta.dev/core/utils` (Safe Inline Markdown, Template Engine, Timeline Reconciler, Dwell Tracker & ISO Countries):** Added five zero-dependency RSC/Node-safe utilities exported from `@abeta.dev/core`, `@abeta.dev/core/utils`, and `@abeta.dev/ui/utils`: strict linear-time ReDoS-free inline Markdown tokenizer (`parseSafeMarkdown`, `DEFAULT_SAFE_MARKDOWN_MAX_LENGTH`, `MarkdownToken`, `ParseSafeMarkdownOptions`) validating links fail-closed via `safeHttpUrl` (plus opt-in strict `allowMailto`) with zero HTML passthrough; code-span-aware `{{var | fallback}}` variable engine with prototype-pollution guards, bounded output expansion (`DEFAULT_TEMPLATE_MAX_OUTPUT_LENGTH`, `maxOutputLength`), `protectedKeys`, missing-variable reporting, WCAG 2.1.2 Tab/Escape pill navigation, and `/slash`/`@mention` trigger scanners (`extractTemplateVariables`, `interpolateTemplate`, `escapeTemplateMarkdownValue`, `findNextPillRange`, `findPreviousPillRange`, `resolvePillNavigationKey`, `findTriggerAtCaret`, `DEFAULT_TEMPLATE_MAX_LENGTH`, `TemplateVariableToken`, `TemplateVariableValue`, `TemplateVariableMap`, `TemplateSegment`, `MissingTemplateVariable`, `ExtractTemplateVariablesOptions`, `InterpolateTemplateOptions`, `InterpolateTemplateResult`, `TextRange`, `PillNavAction`, `ResolvePillNavOptions`, `FindTriggerAtCaretOptions`, `TriggerMatch`); generic monotonic-sequence timeline reconciler deduplicating by `id` / `clientId` with zero array churn when unchanged (`reconcileTimeline`, `TimelineEntry`, `ReconcileTimelineOptions`); visibility-, focus-, and `pagehide`-gated dwell tracker (`createDwellTracker`, `DEFAULT_DWELL_MIN_RATIO`, `DEFAULT_DWELL_MIN_MS`, `DwellTimerScheduler`, `DwellTrackerOptions`, `DwellTracker`); and zero-bloat ISO-3166-1 alpha-2 country lookup & cached `Intl.DisplayNames`/`Intl.Collator` formatter with deterministic fallback (`ISO_COUNTRY_CODES`, `IsoCountry`, `isValidIsoCountryCode`, `getCountryName`, `listIsoCountries`).
- **`@abeta.dev/core/hooks` (`useSignedUrlCache`, `useLinkPreviewExtractor`, `useDwellReadObserver`, `useReverseScrollAnchor`) & `@abeta.dev/core` (`extractFirstSafeUrl`):** Added four SSR-hydration-safe React 18/19 hooks (transparently re-exported by `@abeta.dev/ui/hooks`) plus linear-time O(N) URL extraction (`extractFirstSafeUrl` on `@abeta.dev/core`, `@abeta.dev/core/utils`, and `@abeta.dev/core/hooks`): `useSignedUrlCache` (fail-closed `safeHttpUrl` validation, chunked batch resolution, non-starving pre-expiry refresh with `refreshSkewMs` & 32-bit timer rescheduling, bounded LRU eviction, request coalescing, StrictMode-safe active-run tracking, single-ID invalidation with stale-flight generation guards, and `AbortController` cleanup), `useLinkPreviewExtractor` (32-bit-clamped debounced link-preview extraction, per-URL dismissal until URL changes, bounded LRU cache, `reset()` abort/retry, and stale-request cancellation), `useDwellReadObserver` (viewport intersection + document visibility, `pagehide`/`pageshow`, and window focus/blur dwell gating with 32-bit timer clamp and O(1) bounded ref-callback cache firing once per ID), and `useReverseScrollAnchor` (pre-paint scroll-height delta preservation on prepend, `isNearBottom` tracking, and `scrollToBottom` helper).
- **`@abeta.dev/ui` (Five Zero-Radix Data & Input Leaf Subpaths):** Added five WCAG 2.2 AA zero-Radix leaf subpaths (exported from both their dedicated subpaths and the `@abeta.dev/ui` root barrel): `./country-picker` (`CountryPicker`, `CountryPickerProps`, `CountryPickerLabels`, `CountryOption`, `DEFAULT_ISO_COUNTRY_CODES`, `getDefaultCountryOptions`, `resolveCountryName`), `./percentage-split-editor` (`PercentageSplitEditor`, `PercentageSplitEditorProps`, `PercentageSplitEditorLabels`, `PercentageSplitRow`, `PercentageSplitOption`, `PercentageSplitTotals`, `computeSplitTotals`, `normalizePercentageSplits`), `./async-combobox` (`AsyncCombobox`, `AsyncComboboxProps`, `AsyncComboboxLabels`, `AsyncComboboxOption`), `./delta-pill` (`DeltaPill`, `DeltaPillProps`, `DeltaPillLabels`, `DeltaDirection`, `DeltaPolarity`, `DeltaPillSize`), and `./sparkline` (`Sparkline`, `SparklineProps`, `SparklineLabels`, `SparklineTone`), each backed by Storybook stories, Vitest + `axe-core` tests, SSR smoke coverage, and zero-optional-peer `tsc --skipLibCheck false` verification.
- **`@abeta.dev/ui` (Five Zero-Radix Content & Layout Leaf Subpaths):** Added five zero-Radix, WCAG 2.2 AA standalone leaf subpaths (also re-exported from `@abeta.dev/ui` root barrel, bringing `@abeta.dev/ui` to 60 standalone UI micro-bundles and 37 zero-Radix leaves): `@abeta.dev/ui/device-frame` (`DeviceFrame`, `DeviceFrameProps`, `DeviceFrameVariant`, `DeviceFrameOrientation`), `@abeta.dev/ui/markdown-inline` (`MarkdownInline`, `MarkdownInlineProps`, `MarkdownInlineToken`, `parseMarkdownInline`, `ParseMarkdownInlineOptions` — linear-time O(n) ReDoS-free inline Markdown renderer with `safeHttpUrl`-validated links and zero `dangerouslySetInnerHTML`), `@abeta.dev/ui/link-preview-card` (`LinkPreviewCard`, `LinkPreviewCardProps` — `safeHttpUrl`/`safeImageUrl`-validated rich/compact URL unfurl card enforcing `https:`-only media by default with graceful image/favicon error fallback and `>= 44px` dismiss target), `@abeta.dev/ui/composer-command-menu` (`ComposerCommandMenu`, `ComposerCommandMenuProps`, `ComposerCommandItem`, `getComposerCommandOptionId` — floating/inline ARIA listbox with grouped/flat items, keyboard navigation, and `bg-abeta-accent-hover` active tokens), and `@abeta.dev/ui/section-anchor-bar` (`SectionAnchorBar`, `SectionAnchorBarProps`, `SectionAnchorItem` — sticky horizontal scrollable section jump-link `<nav>` with `aria-current="location"` and SSR-guarded IntersectionObserver scroll-spy).

## [0.35.0] - 2026-12-22

### Added
- **`@abeta.dev/core` & `@abeta.dev/core/hooks` (`createOfflineRetryQueue`, `computeOfflineBackoffMs`, `useOfflineQueue`):** Added opt-in inspectable `queued | sending | failed` FSM (`retainFailed`, `status`, `attempts`, `lastError`, `retryItem`, `discardItem`, `onItemFailed`), scheduled exponential backoff (`baseBackoffMs`, `maxBackoffMs`, `nextRetryAt`, `getNextRetryAt`, and unmount-safe automatic wake timer scheduling in `useOfflineQueue`), bounded in-flight discard tombstone protection preventing mid-flight settlement resurrection, and multi-scope isolation (`scope`, `clearScope`, `clearAll`, `listAll`) with 100% backward compatibility.
- **`@abeta.dev/core` & `@abeta.dev/core/utils` (`createEphemeralBlobRegistry`):** Added a pure, zero-dependency, session-only in-memory binary File/Blob retry registry (`put`, `get`, `has`, `delete`, `clear`, `size`, `totalBytes`, `keys`) with bounded FIFO `maxEntries` and optional `maxTotalBytes` byte-budget eviction for pairing binary uploads with JSON-persisted offline queues.
- **`@abeta.dev/ui/data-sheet` (`DataSheet`, `SheetColumn`, `DataSheetColumnMeta`, `DataSheetProps`, `DataSheetLabels`, `EditableMediaUrlCell`, `EditableCodeCell`, `EditableDateCell`, `EditableUrlCell`, `EditableTextCell`, `EditableMoneyCell`, `EditableCommitMode`, `computeFilledColumnWidths`, `useSheetContainerWidth`, `compareSortValues`, `extractSheetMatrix`):**
  - Wired column visibility defaults (`defaultVisibility` on `DataSheetProps` and `defaultVisible` on `SheetColumn` / `DataSheetColumnMeta`) through `createSheetColumns` and `useSheetState` while preserving persisted user overrides and clean reset behavior.
  - Added SSR-safe ResizeObserver-backed proportional column scaling (`fillWidth`) via `computeFilledColumnWidths` and `useSheetContainerWidth`, keeping user manual resizes, fixed columns, and `minWidth`/`maxWidth` constraints intact.
  - Enhanced CSV/TSV export (`sheet-export.ts`) with `excludeFromExport`, CWE-1236-safe `footerExport` summary rows, and selection-scoped toolbar Export CSV / Copy TSV defaults in sorted display order with selected-row count labels (`exportCsvSelected`, `copyTsvSelected`).
  - Added `isRowSelectable` (disabling non-selectable checkboxes and excluding them from Select-All and range selection), Shift+Click & keyboard `Shift+Space` row contiguous range selection in display order, `sortValue` (with `compareSortValues`), `headerTitle`, `className`, and `headerClassName`.
  - Added async state and layout slot props on `DataSheetProps`: `loading`, `skeletonRows`, `error`, `onRetry`, `empty`, `toolbarLeft`, and `rowClassName`, plus `aria-haspopup="dialog"` on the column visibility menu trigger.
  - Enhanced all editable cells with `saving` (`aria-busy="true"` + spinner + `readOnly` input guard), inline `error` (`role="alert"`), async `onCommit` rejection preservation, WCAG 2.2 AA mobile Save/Cancel targets (`commitMode="explicit"`), `fallbackIso` + `overdue` badge on `EditableDateCell`, accessible `linkLabel` on `EditableUrlCell`, uppercase monospace defaults on `EditableCodeCell`, and fail-closed thumbnail preview `EditableMediaUrlCell` (preserving WAI-ARIA roving `tabIndex` and keeping `@abeta.dev/ui/data-sheet` 100% zero-Radix).
- **`@abeta.dev/ui/range-slider` (`RangeSlider`, `RangeSliderProps`, `RangeSliderLabels`):** Added a standalone zero-Radix dual-thumb discrete stop-array slider leaf built on native `<input type="range">` controls with non-linear `stops` mapping, `min <= max` clamping, full LTR/RTL keyboard (Arrow, Page Up/Down, Home, and End keys) and pointer-captured track drag navigation, `id`/`aria-describedby` support, single-stop geometry, `>= 44px` touch targets, `aria-label` / `aria-valuetext` + `formatLabel`, and semantic design tokens (`27` zero-Radix leaf subpaths / `50` standalone UI micro-bundles).
- **`@abeta.dev/ui/countdown-undo-toast` (`CountdownUndoToast`):** Added SSR-hydration-safe optional absolute `expiresAtMs` deadline support (synced inside client effects so SSR + React 19 `hydrateRoot` match deterministically while re-renders never reset active countdowns, preserving 100% backward compatibility with relative `durationMs`) and optional `isUndoing` async backpressure (disables Undo and Dismiss controls with `aria-busy="true"`, blocks Escape dismiss mid-flight, announces the in-flight status politely inside `role="status"`, renders a loading spinner, and pauses the countdown while in flight).
- **`@abeta.dev/push` & `@abeta.dev/push/react` (Authenticated SSE Streaming, Watchdog & Cross-Tab Leader Election):** Exported `startAuthenticatedSseStream`, `AuthenticatedSseOptions`, `SseEvent`, `SseStreamHandle`, `SseStreamStopFn`, `SseInitContext`, `FetchSseHandlers`, `parseSseBlock`, `createSseParser`, `clampSseRetryMs`, `MAX_SSE_BUFFER_LENGTH`, `DEFAULT_MIN_SSE_RETRY_MS`, `DEFAULT_MAX_SSE_RETRY_MS`, `createTabLeaderElection`, `TabLeaderSharedOptions`, `TabLeaderElectionOptions`, `TabLeaderElectionHandle`, `startLeaderElectedSseStream`, `LeaderElectedSseOptions`, and `LeaderElectedSseStreamHandle` from both `@abeta.dev/push` and `@abeta.dev/push/react`. Added single HTTP 401/403 forced token-refresh retry (`getInit({ forceRefresh: true })` via `PushStreamInitOptions`, resetting on the first successful 200 connection and stopping fail-closed on consecutive 401/403), O(N) line-by-line WHATWG §9.2.6 SSE parsing with leading UTF-8 BOM stripping and non-buffering keepalive comments, O(1)-memory abortable stream reading, clamped SSE `retry:` directive support (`500ms..60000ms` with 32-bit timer overflow guard), optional silent-socket `heartbeatTimeoutMs` watchdog abort + exponential backoff reconnect, and SSR-safe BroadcastChannel + localStorage lease leader election with storage split-brain step-down, cross-tab SSE fan-out, and late-joiner `Last-Event-ID` failover continuity.
- **`@abeta.dev/ui/app-splash-screen` (`AppSplashScreen`, `AppSplashScreenProps`):** Exported `./app-splash-screen` as a standalone zero-Radix leaf subpath with `role="status"`, `aria-live="polite"`, `aria-busy="true"`, and `motion-reduce:animate-none` spinner accessibility.
- **`@abeta.dev/ui/install-pwa-banner` (`InstallPwaBanner`, `InstallPwaLabels`, `InstallPwaStorage`, `InstallPwaVariant`):** Added full optional i18n `labels` customization (preserving English defaults), SSR-safe persistent TTL snooze (`snoozeTtlMs` + `storage: "session" | "local"`), and inline `"compact"` variant with `useFocusTrap` focus-trapped popover/sheet instructions and async install backpressure.
- **`@abeta.dev/ui/network-status-banner` (`NetworkStatusBanner`, `NetworkStatusLabels`, `NetworkConnectionQuality`, `NetworkRetryState`):** Added `connectionQuality` (`"offline" | "slow" | "online"`) alongside backward-compatible `isOnline`, optional `dismissible` + `onDismiss` state-aware dismissal, full optional i18n `labels`, and WCAG 2.2 AA semantic design tokens (`bg-destructive`, `bg-warning`, `bg-info`, `bg-success`) replacing hardcoded palette shades.
- **`@abeta.dev/ui/empty-state` (`EmptyState`, `EmptyStateHeadingLevel`):** Widened `EmptyState` `headingAs` to `"h1" | "h2" | "h3" | "h4" | "h5"` (default `"h3"`).
- **`@abeta.dev/auth/core` (Zero-React PKCE & OAuth URL Helpers):** Re-exported `generateOAuthState`, `generateCodeVerifier`, `generateCodeChallenge`, and `isValidRedirectUrl` directly from the pure, SSR-safe `@abeta.dev/auth/core` subpath so non-React and server/edge consumers can use RFC 7636 PKCE and open-redirect validation without pulling React or UI components.
- **`@abeta.dev/auth/impersonation-banner` (Zero-Radix Leaf & `showActor` Prop):** Added the dedicated `'use client'` zero-Radix leaf subpath `@abeta.dev/auth/impersonation-banner` (`ImpersonationBanner`, `ImpersonationBannerProps`, `ImpersonationBannerLabels`, `ImpersonationBannerPlacement`, `ImpersonationClaim`, `ImpersonationMode`) verified by `scripts/verify-directives.mjs` (`packages/auth/dist/impersonation-banner.js` / `.cjs`) and `scripts/check-leaf-imports.mjs`, and added an optional `showActor?: boolean` prop (default `true`) on `ImpersonationBanner` to cleanly omit the acting operator label when not needed.
- **`@abeta.dev/core` (`money`):** Added `toMinorStrict` (`ToMinorStrictOptions`) for strict integer minor-unit parsing without silent rounding, malformed trailing decimals, or `allowNegative` bypasses, and added opt-in `adaptivePrecision`, `minSignificantDigits`, and `maxFractionDigits` options to `formatUnitCost` (`FormatUnitCostOptions`) with integer-ratio precision and fail-closed `perUnits` validation so sub-unit rates preserve significant digits instead of collapsing to zero.
- **`@abeta.dev/core` (`date-normalizer`):** Added recursive genuine Map traversal (including cross-realm and cycle-safe Maps) and configurable `invalidDateValue` (`InvalidDateValue`: `null`, `""`, or `undefined`, defaulting to `null`) to `normalizeDecodedDates`.
- **`@abeta.dev/core` (`clock-skew`):** Added `deadbandMs` jitter deadband option (default `0`) and finite-delta overflow guards to `createServerClockOffsetTracker` so offsets within the deadband clamp to `0` without starving EMA convergence on real clock skew.
- **`@abeta.dev/core` (`url`):** Added `safeImageUrl` (`SafeImageUrlOptions`, with case-insensitive Unix-seconds hexadecimal expiry parameter validation via `checkHexExpiryParam` / `nowSec`, backslash rejection, and optional fail-closed `allowedHosts` / `allowSubdomains`) and `safeOAuthRedirectUrl` (`SafeOAuthRedirectUrlOptions`, enforcing strict HTTPS or opt-in loopback HTTP with backslash/userinfo/control-character rejection and strict multi-label RFC-1123 host/subdomain allowlisting).
- **`@abeta.dev/core/hooks` (`useTableKeyboardNav`):** Added opt-in global window shortcut mode (`listenOnWindow`, `searchInputRef`, `drawerOpen`, `onDrawerPrev`, `onDrawerNext`) supporting `j`/`k` row navigation (ignoring native inputs, contenteditable targets, and ARIA textbox/searchbox/combobox/spinbutton/slider widgets), `/` search input focusing, and drawer left/right arrow stepping.
- **`@abeta.dev/core` & `@abeta.dev/core/utils` (Pure Universal Validators):** Migrated the universal zero-DOM validators (`isValidEmail`, `isValidPhone`, `validateRequired`, `validatePositiveNumber`, `validateDateRange`, `validateTimeRange`, `validatePassword`, `cleanPhoneNumber`, `validateEmail`, `validatePhone`, `validatePostalCode`, `validateTaxId`, `validateBankAccount`, `validateRoutingCode`, `validateUrl`, plus `ValidationResult`, `ValidationLanguage`, and `ValidationOptions`) into `packages/core/src/utils/validators.ts` and exported them from `@abeta.dev/core`, `@abeta.dev/core/utils`, and `@abeta.dev/ui/utils` (making legacy `src/lib/validators.ts` a thin re-export).
- **`@abeta.dev/ui/error-boundary` (`ErrorState`, `ErrorStateProps`) & `@abeta.dev/ui/skeleton` (`SkeletonList`, `SkeletonListProps`):** Exported `ErrorState` and `ErrorStateProps` from the standalone zero-Radix `@abeta.dev/ui/error-boundary` leaf, exported `SkeletonList` and `SkeletonListProps` from the zero-Radix `@abeta.dev/ui/skeleton` leaf, and refactored both components off hardcoded light-only slate/rose/white classes onto dark-mode-safe semantic design tokens (`bg-card`, `border-border`, `bg-muted`, `bg-destructive/10`, `text-destructive`, `text-foreground`, `text-muted-foreground`).
- **`@abeta.dev/analytics` (`createRuntimeErrorWatchdog` Extensibility):** Added optional `getHeaders?: () => Record<string, string> | Promise<Record<string, string>>` (evaluated per flush and merged over static `headers`, automatically bypassing `sendBeacon`) and `formatPayload?: (events: RuntimeErrorEvent[]) => unknown` hooks on `RuntimeErrorWatchdogConfig` so consumers with rotating auth headers or custom telemetry envelopes can adopt the watchdog cleanly.
- **`@abeta.dev/auth/core` (`AuthRefreshError`):** Exported `AuthRefreshError` from `@abeta.dev/auth/core` and `@abeta.dev/auth` to distinguish terminal refresh authentication failures (`401`/`403`) from transient offline or server network errors.

### Changed
- **Zero-Radix `@abeta.dev/ui` feedback leaves:** Decoupled `ErrorState`, `ErrorBoundary`, `EmptyState`, `InstallPwaBanner`, `NetworkStatusBanner`, and `NetworkRetryState` from `@radix-ui/react-slot` using native `<button type="button">` controls styled with shared `buttonVariants`, bringing `@abeta.dev/ui` to 49 standalone UI micro-bundles and 26 zero-Radix leaf subpaths (`./app-splash-screen`, `./empty-state`, `./error-boundary`, `./install-pwa-banner`, and `./network-status-banner` require zero `@radix-ui/*` peers, and `./chart` now requires only `recharts` with zero `@radix-ui/react-slot`).

### Fixed
- **`@abeta.dev/ui` CSS (`tokens-base.css` & `theme.css` `prefers-reduced-motion`):** Excluded `.animate-spin` loading indicators from the `0.01ms` freeze (`*:not(.animate-spin)`) while slowing `.animate-spin` to a calm `2.5s` rotation cadence, enforcing `transition-duration: 0.01ms !important` and `scroll-behavior: auto !important`, and preserving `motion-reduce:animate-none` opt-outs across both `tokens-base.css` and `theme.css`.
- **`@abeta.dev/ui` (WCAG AA Accent-Hover Token Isolation):** Added `--color-abeta-accent-hover` and `--color-abeta-accent-hover-foreground` mappings to `theme.css` (mirroring `tokens-base.css`), migrated hover, focus, active, and selected surface classes across `Calendar` (and `DatePickerWithRange`, plus upgrading day button focus ring to WCAG 2.2 AA `focus-visible:ring-2 focus-visible:ring-ring`), `CommandItem` (and `AsyncSelect` / `Combobox`), `ContextMenu`, `Dialog`, `DropdownMenu`, `ExpiryAlertStrip`, `Item`, `Menubar`, `MultiSelect`, `NavigationMenu`, `Select`, and `Toggle` from `bg-accent` / `text-accent-foreground` to `bg-abeta-accent-hover` / `text-abeta-accent-hover-foreground`, extracted shared menu hover/focus styles into `menu-styles.ts`, and converted legacy `src/components/ui/*` mirrors into thin re-exports.
- **`@abeta.dev/ui` & `@abeta.dev/talent` (`tokens-base.css` semantic CSS token compatibility):** Replaced undefined bare CSS variables (`var(--border)`, `hsl(var(--primary)/0.15)`, `var(--primary)`, `var(--radius)`, `hsl(var(--sidebar-border))`, `hsl(var(--sidebar-accent))`, `var(--spacing-4)`, and unguarded `hsl(var(--primary))` / `hsl(var(--primary-foreground))`) in `SheetGrid`, `Slider`, `InputGroup`, `Sidebar`, `RadarSweep`, and `Calendar` stylesheets with semantic Tailwind v4 tokens (`shadow-border`, `shadow-primary`, `shadow-primary/15`, `shadow-sidebar-border`, `shadow-sidebar-accent`, `--color-primary`, `--color-primary-foreground`, `--radius-lg`, `--spacing`) that resolve cleanly under `@abeta.dev/ui/tokens-base.css`, `@abeta.dev/ui/theme.css`, and scoped `.dark`/branded theme containers, while deduplicating legacy `src/components/ui/*` and `@abeta.dev/talent` `RadarSweep` mirrors into single-source re-exports.
- **`@abeta.dev/core` (`createChunkRecoveryHandler`, `importWithRetry`, `lazyWithRetry`):** Added a default-on `navigator.onLine` offline guard (`checkOnline`, `isOnline`, and `recoverOnOnline` on `ChunkRecoveryOptions`, returning `{ recovered: false, reason: "offline" }` without consuming cooldown and automatically recovering on browser `"online"` events when attached), added bounded cross-reload `window.name` persistence (non-clobbering, fail-closed when occupied on default `location.reload()`) plus a bounded in-memory fallback map when `sessionStorage` is absent or throws, added re-entrancy / throwing-clock / throwing-reload / 32-bit `setTimeout` guards and stale-SPA MIME-type error detection, and added `hangOnReload` (default `true`) on `ImportWithRetryOptions` and `LazyWithRetryOptions` so triggered chunk reloads return a pending promise instead of flashing error boundaries prior to navigation.
- **`@abeta.dev/ui/pdf-canvas` (`labels.unsafeUrlMessage`, sandboxed PDF hardening & URL validation):** Wired resolved `labels.unsafeUrlMessage` through `PdfViewerFrame`, `PdfCanvasDocument`, and `usePdfJsDocument` into `buildPdfJsSource` (trimming whitespace-only overrides to `DEFAULT_PDF_VIEWER_LABELS.unsafeUrlMessage`, live-updating active unsafe-URL alerts on locale changes without reloading valid PDFs, and eliminating stale error/pagination frames across `unsafe ↔ safe` URL transitions); hardened `SANDBOXED_PDF_DOCUMENT_OPTIONS` / `PdfDocumentSecurityOptions` / `PdfJsDocumentInitParameters` with `disableStream: true`, `enableXfa: false`, `useSystemFonts: false`, and `withCredentials: false` alongside `enableScripting: false`, `isEvalSupported: false`, `disableAutoFetch: true`, and `disableRange: true`; sanitized external resource URL options (`cMapUrl`, `standardFontDataUrl`, `wasmUrl`, `iccUrl`, `docBaseUrl`) under `sandboxed = true`; and tightened `isSafePdfUrl` / `isSafePdfWorkerSrc` against scheme-without-`//` userinfo forms (`http:@evil.com`) and untrimmed or conflicting `url`/`data` payloads.
- **`@abeta.dev/ui/data-sheet` (`getRowTone` full-row tinting & hover/range parity):** Applied semantic row tone background classes across the full `<tr>` and all pinned/unpinned cells with tone-preserving full-row hover parity (`group` + matching opaque desktop `sm:group-hover:bg-[color-mix(...)]` compositing on sticky pinned columns), opaque WCAG 2.2 AA range-selection highlight parity across pinned and unpinned cells, clean row-selection highlight composition, and memo-stable `neutral` normalization while keeping the left accent border strictly on cell 0 and the `sr-only` tone announcement once per row on the first data cell.
- **`@abeta.dev/ui/pdf-canvas` (`pdfjs-dist` 5.0–5.3 Runtime Crash & Print Safety):** Fixed the `page.render(...)` semver gate so `canvas`-only rendering (without `canvasContext`) is used strictly on `pdfjs-dist >= 5.4` (introduced in `5.4.54`) and v6+, while `pdfjs-dist@5.0.x–5.3.x` and v4 always acquire a 2D `canvasContext`; wrapped `createObjectURL` calls in `try/catch` inside `pdf-viewer-actions.ts` and caught rejected print promises in the toolbar click handler (`pdf-controls.tsx`).
- **`@abeta.dev/ui/mobile-bottom-nav`:** Added top-level `"use client";` directive to `mobile-bottom-nav.tsx`.
- **`@abeta.dev/ui/button`:** Added `aria-disabled:pointer-events-none aria-disabled:opacity-50` styling, enforced `preventDefault()` / `stopPropagation()` on click and keyboard activation whenever `disabled` or `isLoading` is true (including `asChild` without an explicit `onClick`), and set `tabIndex={-1}` on disabled `asChild` elements.
- **`@abeta.dev/ui/data-sheet`:** Removed `overflow-hidden` from the outer `DataSheet` container so the column-visibility toolbar dropdown is never clipped, and implemented WAI-ARIA roving `tabIndex` (`0` on the active cell, `-1` on inactive triggers, links, and `SheetCheckbox` cells) so the grid is a single Tab stop.
- **`@abeta.dev/core/hooks` (`useTableKeyboardNav`, `useOfflineQueue`, `useFocusTrap`):** Updated active index state synchronously before row focus in `useTableKeyboardNav` so `onActiveIndexChange` fires once per keyboard move; guarded `useOfflineQueue` deletion with a monotonic timestamp superseding check so settling a stale request never deletes a newer mutation with the same `id`; stored `useFocusTrap` stack and body scroll-lock counters on `globalThis[Symbol.for('@abeta.dev/core/focus-trap-state')]` so dual-bundled ESM/CJS instances share one ref-counted lock.
- **`@abeta.dev/india`:** Parsed naive ISO datetimes (`YYYY-MM-DDTHH:mm:ss` without offset) explicitly as IST (`+05:30`) in `formatISTDate` / date parsing so non-IST hosts never drift by a day, and added safe-integer overflow validation in `roundDivBigInt` for integer-paise tax rounding.
- **`@abeta.dev/india` (`resolveTdsPaymentCode`, `formatPaiseInr`):** Enforced fail-closed `"ErrConflictingDeducteeKind"` errors on `StatutoryCalculationError` when pre-qualified TDS sections (`"194C_IND"`, `"194C(IND)"`, `"194C_OTH"`, `"194C(OTH)"`) are paired with a conflicting `deducteeKind`; normalized hyphens, underscores, and whitespace uniformly across TDS payment-code lookups so `"194A(BANK-SENIOR)"`, `"194A(BANK_SENIOR)"`, and `"194A_BANK_SENIOR"` all resolve to `"393(1)-1020"`; added `"194R(KIND)"` / `"194R_KIND"` aliases alongside `"194R(INKIND)"` resolving to `"393(1)-1034"`; and added native `bigint` support to `formatPaiseInr(paise: number | bigint, options?)` for exact Indian `3-2-2` INR formatting without precision loss beyond `Number.MAX_SAFE_INTEGER`.
- **`@abeta.dev/auth`:** Stored `fetcher` in a ref inside `FeatureFlagProvider` so inline arrow functions never trigger infinite refetch loops; updated `AuthClient.refresh()` to invalidate the session with `reauth_required` only on terminal auth errors (`401`/`403`/`AuthRefreshError`), preserving sessions during transient offline or `5xx` network failures; hardened `generateCodeChallenge` with RFC 7636 §4.1 verifier validation and `isValidRedirectUrl` with Unicode line-separator blocking and normalized origin allowlists.
- **`@abeta.dev/push/fcm`:** Updated `FcmPushAdapter.getExistingSubscription()` to restore an existing FCM token via the registered service worker when notification permission is already granted and no in-memory token is cached after a page reload.
- **Packed-Consumer Type Verification & Storybook Docs:** Enabled strict `"skipLibCheck": false` in packed-consumer Fixture 2 (`scripts/verify-packed-consumers.mjs`) and updated the Storybook Introduction leaf micro-bundle count to 50 (27 zero-Radix leaves).

## [0.34.0] - 2026-12-21

### Added
- **`@abeta.dev/ui/pdf-canvas` (`PdfJsDocumentInitParameters`, `PdfJsRenderParams`):** Exported structural document-init and render-parameter types compatible with `pdfjs-dist` v4, v5, and v6 (`import * as pdfjsLib from "pdfjs-dist"`) with zero type casts.
- **`@abeta.dev/push` (`PushClientLike`):** Exported structural `PushClientLike` interface from both `@abeta.dev/push` and `@abeta.dev/push/react` (`PushClient implements PushClientLike`) so `<PushProvider client={...}>` and `usePushClient()` accept instances across separate `.d.ts` entrypoints without private-property TS2322 clashes.
- **`@abeta.dev/auth` (`AuthClientLike` & `@abeta.dev/auth/react` `ImpersonationBanner`):** Exported structural `AuthClientLike` interface from `@abeta.dev/auth/core`, `@abeta.dev/auth/react`, and `@abeta.dev/auth` (`AuthClient implements AuthClientLike`, accepted by `AuthClientProvider`, `useAuthClient()`, and `createAuthenticatedFetch`), and re-exported `ImpersonationBanner` (`ImpersonationBannerProps`, `ImpersonationBannerLabels`, `ImpersonationBannerPlacement`) directly from `@abeta.dev/auth/react`.
- **Standalone `@abeta.dev/ui` leaf subpaths:** Added `./mobile-bottom-nav` (`MobileBottomNav`, zero-Radix), `./skeleton` (`Skeleton`, zero-Radix), `./textarea` (`Textarea`, zero-Radix), and `./label` (`Label`, `@radix-ui/react-label` only) to `@abeta.dev/ui` `exports`, `typesVersions`, `COMPATIBILITY.md`, compiled-dist peer parity tests, directive checks, and packed-consumer Fixture 3 (`tsc --noEmit --skipLibCheck false`), bringing `@abeta.dev/ui` to 48 standalone UI micro-bundles (21 zero-Radix leaf subpaths).

### Security & Fixed
- **`@abeta.dev/ui/pdf-canvas` (`PdfJsLike`, `PdfJsPageProxy`, `page.render` & zero-Radix isolation):** Switched `PdfJsLike.getDocument` and `PdfJsPageProxy.render` to structural method signatures compatible with `pdfjs-dist` v4, v5, and v6 (fixing TS2322 assignability errors against `pdfjs-dist@6.x` document-init and render parameter contracts), added optional `PdfJsLike.version` so `usePdfCanvasRender` omits `canvasContext` and skips upfront `canvas.getContext("2d")` on `pdfjs-dist` v5/v6 (preserving pdf.js `alpha: false` / `willReadFrequently` attributes and v6 worker rendering) while passing `{ canvas, canvasContext, viewport }` on v4 / unversioned mocks, removed conflicting `text-sm`/`text-xs` classes in `pdf-controls.tsx`, and decoupled toolbar/pagination buttons from `@radix-ui/react-slot` so `@abeta.dev/ui/pdf-canvas` is verified among the 21 zero-Radix / zero-static-optional-peer leaf subpaths (`ZERO_RADIX_LEAVES` + Fixture 3).
- **Cross-entry `.d.ts` compatibility, SSR handle hygiene & packed-consumer gate:** Eliminated duplicate private-class-field `.d.ts` incompatibilities across `@abeta.dev/push` ↔ `@abeta.dev/push/react` and `@abeta.dev/auth/core` ↔ `@abeta.dev/auth/react`, guarded `PushClient` BroadcastChannel initialization and `persistPushDeviceMeta` calls behind `typeof window !== 'undefined'` (verified in real Node SSR Fixture 1 by instantiating `new PushClient(...)` without `.destroy()`), added packed-tarball cross-entry strict TypeScript verification in `scripts/verify-packed-consumers.mjs`, updated `SECURITY.md` active series to `0.34.x`, and synchronized all 9 workspace packages to `0.34.0`.
- **`@abeta.dev/auth`:** Hardened `isValidRedirectUrl` against control-character (`\t`, `\n`, `\r`, `\x00`–`\x1f`, `\x7f`) and backslash open-redirect smuggling using sentinel-origin resolution and fail-closed `allowedOrigins: []` handling; replaced Node `crypto` dynamic import in PKCE helpers with universal Web Crypto `globalThis.crypto`.
- **`@abeta.dev/push`:** Fixed `PushClient.bindAuthLogout` compatibility with 0-argument `AuthClient.subscribe(() => void)` + `getSnapshot()`, seeded initial auth state, and treated `reauth_required` as logged out; serialized `unsubscribe()` behind in-flight `subscribe()`; added same-origin `notificationclick` navigation and icon URL validation to `templates/firebase-messaging-sw.js`; hardened SSE reconnect loops (stop retrying on HTTP 401/403, randomized full jitter, healthy-stream threshold before resetting backoff, and 256 KiB buffer cap via `MAX_SSE_BUFFER_LENGTH`).
- **`@abeta.dev/ui` CSS & components:** Hoisted all `@property` declarations to top-level CSS before `@layer abeta-ui` / `@layer react-libs` in standalone CSS builds (with automated regression test), and updated `tokens-base.css` to `@theme default inline` so host semantic `@theme` tokens always win regardless of import order; made `EditableUrlCell` fail closed on `allowedHosts: []`; hardened `isSafePdfUrl`, `configurePdfWorker` (`isSafePdfWorkerSrc` allowing safe same-origin relative paths or `https:` URLs), and async `triggerPdfPrint` (MIME `application/pdf` + `%PDF-` magic-byte verification for file and URL inputs); zeroed GPU canvas backing store on every PDF `file` change as well as unmount.
- **`@abeta.dev/core`:** Prevented infinite chunk-recovery reload loops when `sessionStorage` writes fail (`writeTimestamp` fails closed without calling reload) and guarded backward clock skew in cooldown checks; hardened `sanitizeTsvCell` / `buildTsv` against CWE-1236 quoted formula injection (`"=..."`, `"+..."`, `"-..."`, `"@..."`).
- **`@abeta.dev/india`:** Removed raw `dangerouslySetInnerHTML` SVG injection in `UpiQrCard`, rendering validated `data:image/png;base64,` images only, validating download data URLs, replacing raw developer install text with i18n `UpiQrCardLabels`, and wrapping clipboard writes in `try/catch`.
- **`@abeta.dev/analytics`:** Made `AnalyticsProvider` initialize strictly inside client-only `useEffect` (zero SSR global mutation) and honor `onError` via ref on initial mount in both development and production; hardened `createRuntimeErrorWatchdog` (skip `sendBeacon` when custom headers exist, 60 KiB `keepalive` guard, flush mutex, capped exponential backoff + 5-failure circuit breaker, trailing-slash self-endpoint matching, JSON secret + email/phone/PAN/Aadhaar PII redaction); capped `AnalyticsQueue` in-memory buffer (`maxMemoryQueue`), gated `HttpAdapter` `keepalive` at `MAX_KEEPALIVE_BYTES` (60 KiB), scrubbed sensitive URL query params in `AnalyticsEngine`, treated `textarea`/`select`/`[contenteditable]` as sensitive in `DomTracker`, and made `captureElementText` opt-in (`false` by default).

## [0.33.1] - 2026-12-21

### Fixed
- **Release Pipeline (`publish.yml` & `scripts/verify-release-version.mjs`):** Updated the `@abeta.dev/ui` ↔ `@abeta.dev/core` pre-publish compatibility gate to validate `peerDependencies['@abeta.dev/core']` alongside `dependencies['@abeta.dev/core']` via a single shared SemVer range verifier (`node scripts/verify-release-version.mjs --ui-core-only`), fixing the `v0.32.0` peer-dependency migration regression and publishing all 9 `@abeta.dev/*` workspace packages cleanly to npm and GitHub Packages.
- **Security Policy & Migration Docs:** Updated `SECURITY.md` active support series to `0.33.x` and updated `MIGRATION.md` and `COMPATIBILITY.md` to reflect published `v0.33.1` status.

## [0.33.0] - 2026-12-19

### Added
- **Cross-repo India statutory golden vectors (`@abeta.dev/india`, UP-17):** Added verbatim `go-fintech-india` v1 fixtures (`golden_gst_fy2025-26.json`, `golden_tds_fy2025-26.json`, `golden_tds_fy2026-27.json`; 110 vectors total with valid PANs and full boundary coverage, preserving `secondary`/`library`/`arithmetic` verification honesty — zero vectors marked `official`). Added pure BigInt engine (`calculateGstAmountBigInt`, `calculateTaxableFromInclusiveBigInt`, `calculateGstByStateBigInt`, `roundToNearestRupeeBigInt`, `calculateTdsWithThresholdBigInt`, `resolveTdsPaymentCode`, `deducteeKindFromPAN`, `getTdsTableForTaxYear`, `TAX_YEAR_TABLES`, `StatutoryCalculationError`) unified on a single canonical `tds-registry.ts` (strict `194I` ₹50,000 monthly/single rent threshold, strict `194O` Individual/HUF + valid-PAN exemption, strict `isValidPAN` for `206AA`, GST `"99"`→`"99"` `INTER_STATE`, fail-closed bare `"194A"` routing `194A(BANK_SENIOR)`→`1020`, `194A(BANK)`→`1021`, `194A(OTHER)`→`1022`, plus `194J(DIRECTOR)`→`1028` and `194R(KIND)`→`1034`).
- **In-app WebView & safe external link helpers (`@abeta.dev/core`, UP-18):** Added SSR-safe, fail-closed HTTPS-only `externalLinkProps`, `openUrlSameView`, `getExternalBrowserHandoffUrl`, `openExternalBrowserHandoff`, `externalBrowserHandoffLinkProps`, and `isSafeAndroidIntentBreakoutUrl` delegating hostname allowlisting to `safeAllowedHostUrl` (fail-closed on `allowedHosts: []`, FQDN trailing-dot normalization, installed iOS PWA `standalone` exclusion, `; wv;` Android WebView detection, and Twitterbot exclusion).
- **`PdfCanvasViewer` i18n `labels`, concurrency/mobile hardening & parity (`@abeta.dev/ui/pdf-canvas`, UP-19):** Added `PdfViewerLabels`, `DEFAULT_PDF_VIEWER_LABELS`, `resolvePdfViewerLabels`, and `computeClampedCanvasBacking` (4096px / 16.7 MP iOS Safari backing-store clamp); serialized async `renderTask.cancel()` + `page.cleanup()` + unmount GPU canvas zeroing; enforced upfront `isSafePdfUrl` rejection before `pdfjsLib.getDocument` / `<Document>`; added docked `role="toolbar"`, `role="region"` keyboard shortcuts, 44px mobile pagination targets, decomposed modular files (`pdf-labels.ts`, `pdf-controls.tsx`, `use-pdf-document.ts`), injected `Dialog` shell + `axe-core` parity tests, real compiled `scripts/verify-pdf-browser.mjs` Chromium check, and Vite `?url` `workerSrc` recipe in `packages/ui/README.md`.

## [0.32.0] - 2026-12-19

### Changed
- **Packaging — Optional Radix & widget peers on `@abeta.dev/ui` (UP-14)**: Moved all 27 `@radix-ui/react-*` packages, `sonner`, `date-fns`, `input-otp`, and `react-resizable-panels` from `dependencies` to optional `peerDependencies` (`peerDependenciesMeta.optional = true`), and decoupled `@abeta.dev/ui/hooks/use-toast` `.d.ts` from `@radix-ui/react-toast` using pure structural types. All 17 zero-Radix leaf subpaths (`./utils`, `./hooks`, `./hooks/use-toast`, `./accessible-tab-bar`, `./badge`, `./card`, `./chip`, `./countdown-undo-toast`, `./data-table`, `./expiry-alert-strip`, `./info-tip`, `./input`, `./native-select`, `./rag-badge`, `./range-inputs`, `./responsive-dialog`, `./table`) install, bundle, and pass `tsc --skipLibCheck false` with zero `@radix-ui/*` packages.
- **Packaging — `@abeta.dev/core` & `@abeta.dev/talent` peer alignment (UP-20)**: Moved `@abeta.dev/core` from `@abeta.dev/ui` `dependencies` to required `peerDependencies` (`>=0.31.0 <1.0.0`); migrated all 8 `@abeta.dev/talent` components to `@abeta.dev/ui/<leaf>` imports (`./utils`, `./button`, `./badge`, `./card`, `./dialog`) with minimal required peers (`@abeta.dev/core`, `@abeta.dev/ui`, `@radix-ui/react-slot`, `@radix-ui/react-dialog`); widened `@abeta.dev/india` optional `@abeta.dev/ui` peer to `>=0.31.0 <1.0.0`.
- **Packaging — Optional `qrcode` peer & isolated `@abeta.dev/india/upi-qr` leaf (UP-16)**: Moved `qrcode` (`^1.5.4`) from `@abeta.dev/india` `dependencies` to optional `peerDependencies`, added the dedicated `@abeta.dev/india/upi-qr` leaf subpath for static `qrcode` bundling, and removed the top-level static `qrcode` import from `@abeta.dev/india/react` (supporting injectable `qrEngine` and accessible fallback so non-QR consumers work in Node ESM, Vite SSR, and esbuild without `qrcode`).
- **CSS Cascade Layers (`tokens-base.css` & `theme.css`, UP-15)**: Emitted clean Tailwind v4 `@layer theme, base, components, utilities;` (never appending custom layers after `utilities`), wrapped `:root`, `.dark`, and `.theme-orange` inside `@layer base` in `theme.css` (byte-synced with `src/styles/theme.css`), and placed elevation & Radix animation rules in `@layer components` so `@layer utilities` always wins regardless of import order.

### Added
- `@abeta.dev/india/upi-qr` dedicated leaf export (`UpiQrCard`, `UpiQrCardProps`, `UpiQrEngine`) plus injectable `qrEngine` prop and accessible fallback on `UpiQrCard`.
- `COMPATIBILITY.md` documenting inter-package ranges, compiled-dist-verified subpath optional-peer install matrix (`compatibility-matrix.test.ts`), and the `v1.0.0` stabilization plan.
- Tailwind CSS v4 host-token fixtures `examples/host-tokens-oklch.css` and `examples/host-tokens-hex.css` plus automated layer-order tests (`packages/ui/src/__tests__/tokens-layer-order.test.ts`), compiled-peer example checks (`scripts/check-examples.mjs`), and packed-consumer Fixtures 3–5 (`tsc --skipLibCheck false`, `@abeta.dev/india/react` without `qrcode`, standalone `@abeta.dev/talent`).

### Deprecated
- Placing rules in `@layer abeta-ui` inside `tokens-base.css` is deprecated as of `0.32.0` (sunset `v1.0.0`, tracked in `deprecations.json`) in favor of `@layer components`. Standalone `@abeta.dev/ui/style.css` continues to use `@layer abeta-ui`.

## [0.31.0] - 2026-12-18

### Added
- Added to `@abeta.dev/ui/data-sheet` (additive, fully backward compatible): `loadMore` / `hasMore` / `isLoadingMore` / `onLoadMoreError` append-on-demand (focus-safe `aria-disabled` + `aria-busy` button with `min-h-11 sm:min-h-9 pointer-coarse:min-h-11`, `aria-busy` grid, persistently mounted polite live region, explicit `SheetLoadMoreStatus` state machine, once-only unfiltered ArrowDown / PageDown / Ctrl+End on the last row), `getRowTone` (`DataSheetRowTone`; opaque desktop pinned `color-mix` compositing + border-style cue + first-data-cell screen-reader text, never color alone), the `selection` shorthand (`DataSheetSelection`, `resolveSelectionProps`), the `createSheetColumns` / `defineSheetColumn` adapter with `SheetColumn<T, TValue>` (`exportHeader`, explicit validated `id`, prototype-safe own-property lookup), versioned persisted prefs (`{ v: 1, ... }`, future `v >= 2` schemas preserved untouched) and the `migrateLegacyPrefs` / `normalizeSheetPrefs` / `parseSheetPrefs` / `parseSheetPrefsDetailed` / `serializeSheetPrefs` helpers, plus new `DataSheetLabels` keys (`loadMore`, `loadingMore`, `rowsLoaded`, `allRowsLoaded`, `loadMoreError`, `rowTone`).

## [0.30.0] - 2026-12-17

### Added
- Added pure RSC/Node-safe SPA resilience and in-app WebView utilities to `@abeta.dev/core` / `@abeta.dev/core/utils` (re-exported via `@abeta.dev/ui/utils`): `isChunkLoadError`, `createChunkRecoveryHandler`, `importWithRetry`, `createVersionCacheEvictor`, `detectInAppWebView`, `buildAndroidIntentBreakoutUrl` (strict `https:`-only `new URL(...)` validation), `normalizeDecodedDates` (recursive immutable cycle-safe & `maxDepth`-bounded normalizer), and `createServerClockOffsetTracker` (EMA-smoothed HTTP Date skew tracker with outlier clamping).
- Added SSR-hydration-safe SPA hooks to `@abeta.dev/core/hooks` (re-exported via `@abeta.dev/ui/hooks`): `lazyWithRetry` (bounded exponential backoff + throttled chunk recovery), `useConnectionQuality` (`SSR_DEFAULT_CONNECTION_QUALITY` deterministic SSR snapshot synced post-mount), and `useTableKeyboardNav` (roving ArrowUp/ArrowDown/Home/End/Enter/Space + opt-in `j`/`k` navigation).
- Added 4 standalone zero-optional-peer WCAG 2.2 AA leaf subpaths to `@abeta.dev/ui` (keeping the `@abeta.dev/ui` root barrel lean): `@abeta.dev/ui/info-tip` (`InfoTip`, `InfoTipProps`), `@abeta.dev/ui/chip` (`Chip`, `ChipGroup`, `ChipProps`, `ChipGroupProps`), `@abeta.dev/ui/native-select` (`NativeSelect`, `NativeSelectProps`), and `@abeta.dev/ui/countdown-undo-toast` (`CountdownUndoToast`, `CountdownUndoToastProps`, `CountdownUndoToastLabels`), with Storybook 10 stories, Vitest + `axe-core` coverage, and SSR smoke verification.
- Added full optional i18n `labels` customization (`PushPermissionBannerLabels`, `NotificationBellInboxLabels`, `NotificationPreferencesCardLabels`) to `@abeta.dev/push/react` (`PushPermissionBanner`, `NotificationBellInbox`, `NotificationPreferencesCard`) while maintaining 100% backward compatibility and zero runtime dependencies.
- Added accessible keyboard focus trapping (Tab/Shift+Tab), `aria-haspopup="dialog"`, Escape dismiss, and trigger focus restoration to `NotificationBellInbox` in `@abeta.dev/push/react`.

- Added authenticated `fetch`-based SSE streaming fallback (`getStreamInit`) to `createBffPushTransport` / `useNotificationInbox` when custom Authorization, `X-Tenant-ID`, or `X-User-ID` headers are configured, plus IndexedDB `deviceId`/`platform` persistence (`persistPushDeviceMeta`, `readPushDeviceMeta`) for Service Worker delivery/click receipts and `pushsubscriptionchange` rotation.

### Fixed
- Hardened Light and Dark semantic design tokens (`--primary`, `--success`, `--warning`, `--destructive`, `--info`) across `theme.css` and `tokens-base.css` to enforce WCAG 2.2 AA `>= 4.5:1` contrast on solid controls, `/10` tinted `Chip` / Live badge surfaces, and `/15` hover states; prevented `Chip` mobile remove hitbox from overlapping its own label button.
- Hardened `createVersionCacheEvictor` (serialize differing concurrent versions, isolate per-item cache/SW errors, skip persisting `targetVersion` on partial failure), `createChunkRecoveryHandler` / `importWithRetry` (independent in-memory/persisted cooldown checks against backward clock skew + failing storage, finite option guards, cross-realm/cyclic `.cause` traversal, `preventDefault()` before reload), `normalizeDecodedDates` (unspoofable internal-slot Date check, DAG memoization, fail-closed depth/node limits), `createServerClockOffsetTracker` (strict RFC 9110 / ISO-8601 date validation), `detectInAppWebView` (generic iOS WKWebView & iPadOS desktop mode), `useConnectionQuality` (high-RTT classification & guarded `navigator.connection`), and `useTableKeyboardNav` (conditional Space/Enter `preventDefault`, expanded nested interactive selector, non-finite clamping, stable `onFocus`/`handleKeyDown`).
- Hardened `InfoTip` (controlled deadlock & same-tick open/close fix, WCAG 1.4.13 hoverable bridge, scoped Escape focus restore, pinned tooltip click guard, mobile viewport clamping), `CountdownUndoToast` (clear `setInterval` inside `cancel()`, isolate `role="status"` from 20Hz progressbar, finite duration guards, Escape dismiss, zero-flash reopen), `NativeSelect` (uncontrolled placeholder `defaultValue=""` & `multiple` layout), `NotificationBellInbox` (error-safe `markRead`/`markAllRead`, sibling `sr-only` live region, `>= 44px` mobile actions), `NotificationPreferencesCard` (draft rollback on failed PATCH, active-typing preservation, serialized PATCH queue, `>= 44px` mobile targets), `usePopoverFocusTrap` (`tabIndex < 0` / `<fieldset disabled>` filtering, `summary`/`plaintext-only`/`<svg tabindex="0">` support, `restoreFocus` control), and `templates/firebase-messaging-sw.js` (`clickPath` backslash & control-char rejection).

### Changed
- Split `packages/ui/tsup.config.ts` into bounded DTS batches to eliminate Node worker OOMs across all 44 `@abeta.dev/ui` standalone UI micro-bundles.
- Updated `SECURITY.md` supported series to `0.30.x`, regenerated AI/RAG/context-graph artifacts, and synchronized all 9 workspace packages to `0.30.0`.

## [0.29.0] - 2026-12-17

### Added
- Added flagship Excel-like spreadsheet grid subpath `@abeta.dev/ui/data-sheet` (`DataSheet`, `SheetGrid`, `SheetToolbar`, `SheetCheckbox`, `useSheetState`, `useSheetKeyboard`, `isCellInRange`, `extractSheetMatrix`, `exportSheetCsv`, `copySheetTsv`, `normalizeSelectionRange`, `formatSelectionTsv`, `EditableTextCell`, `EditableMoneyCell`, `EditableDateCell`, `EditableUrlCell`, `EditableCodeCell`, `DEFAULT_DATA_SHEET_LABELS`, `DataSheetLabels`, `DataSheetColumnMeta`, `DataSheetProps`, `SheetDensity`, `SheetStorageAdapter`) backed by optional peer `@tanstack/react-table` (`>=8.20.0 <9.0.0`), with keyboard grid navigation (Arrow/Home/End/F2/Space/Ctrl+C and Shift+Click range selection), IME-safe editable cells, frozen left columns (auto-unpinned below `sm`), density toggle, sticky totals footer, override-only persistence, CWE-1236-safe TSV/CSV export, and full i18n `labels`, while keeping the `@abeta.dev/ui` root barrel 100% free of `@tanstack/react-table`.
- Added standalone WCAG 2.2 AA numeric range input primitive `RangeInputs` (`@abeta.dev/ui/range-inputs` and `@abeta.dev/ui`, with `RangeInputsProps`, `RangeInputsLabels`, `RangeInputsValue`) featuring BigInt-exact live draft preservation, `>= 44px` mobile touch targets, `aria-describedby` live validation alerts, and `labels` i18n overrides.
- Added pure RSC/Node-safe utilities to `@abeta.dev/core` / `@abeta.dev/core/utils` (re-exported by `@abeta.dev/ui/utils` and `@abeta.dev/react-libs/utils`): BigInt-exact numeric input helpers (`parseNonNeg`, `formatScaled`, `syncRangeText`, `resolveSiblingBound`, `isRangeTextInvalid`), multi-currency integer minor-unit money helpers (`minorFactor`, `toMinor`, `fromMinor`, `formatMinorCurrency`, `formatUnitCost`), IANA timezone helpers (`toISO`, `isoToDateInput`, `dateInputToEndOfDayISO`, `sameTimezone`, `utcHourLocal`), spreadsheet/clipboard/URL safety helpers (`sanitizeTsvCell`, `buildTsv`, `downloadCsv`, `copyTextSafe`, `safeAllowedHostUrl`), and pure Node-testable debounce factories (`createDebouncer`, `createDebouncedCallback`).
- Added `useDebouncedCallback` and `{ immediateEmpty?: boolean }` support on `useDebounce` (`@abeta.dev/core/hooks`, `@abeta.dev/ui/hooks`), plus ref-counted `lockBodyScroll`, `stopEscapePropagation`, and hidden/inert ancestor filtering on `useFocusTrap`.
- Added `variant?: "modal" | "drawer"`, `titlePrefix`, `titleBadge`, and `titleAs` on `ResponsiveDialog`; `mobileLayout` (`"scroll" | "wrap" | "wrap-all" | "grid-2" | "grid-3"`), automatic `scrollIntoView` on active tab focus/selection, and `controlsPanels` on `AccessibleTabBar`; `align`, `headingAs`, and custom `action` slot on `EmptyState`; and optional `unitPrefix` / `unitSuffix` adornments on `Input`.
- Enhanced `@abeta.dev/auth` `ImpersonationBanner` with `labels` (`ImpersonationBannerLabels`), live expiry countdown and single-fire `onExpired` callback, `blockedMessage` assertive alert banner, `placement` (`"top" | "bottom" | "inline"`), and 100% semantic design tokens.

### Fixed
- Fixed WCAG 2.2 AA and 390px mobile accessibility across core UI primitives: removed invalid clickable row button roles from `DataTable` in favor of accessible cell buttons, relaxed `DataTable` generic constraints to `<T>`, added `labels` (`DataTableLabels`) i18n and `aria-hidden` on sort icons, raised pagination and `Button` / `Input` mobile touch targets, raised `DialogContent`, `SheetContent`, `ToastClose`, and `InstallPwaBanner` close buttons to `>= 44px` on mobile with i18n `closeLabel`, applied solid WCAG AA muted disabled styles on primary/destructive `Button` variants, added `aria-hidden` and `motion-reduce:animate-none` on loading spinners, and omitted `aria-busy` on idle `Button` elements.
- Fixed dangling `aria-controls` axe violations in `AccessibleTabBar` when rendered as a standalone filter bar without associated tab panels (`controlsPanels`).

### Changed
- Changed `Button` default `debounceSec` from `1` to `false` (opt-in double-click backpressure — pass `debounceSec={1}` or `debounceSec={true}` explicitly to enable post-click cooldown; documented in `MIGRATION.md`).
- Updated `SECURITY.md` supported series to `0.29.x`, regenerated AI/RAG/context-graph artifacts, and synchronized all 9 workspace packages to `0.29.0`.

### Deprecated
- Deprecated duplicate `ImpersonationBanner` in `@abeta.dev/ui` (registered in `deprecations.json`, `deprecatedSince: "0.29.0"`, scheduled removal `v1.0.0`) in favor of `ImpersonationBanner` from `@abeta.dev/auth`.

## [0.28.0] - 2026-12-17

### Added
- Added new 8th scoped workspace package `@abeta.dev/core` (`packages/core`) providing zero-Radix, zero-Lucide, zero-optional-peer pure RSC utilities (`@abeta.dev/core` and `@abeta.dev/core/utils`) and SSR-hydration-safe React 18/19 hooks (`@abeta.dev/core/hooks`), transparently re-exported by `@abeta.dev/ui/utils` and `@abeta.dev/ui/hooks`.
- Added 19 standalone tree-shakeable leaf subpaths to `@abeta.dev/ui`: `./responsive-dialog`, `./accessible-tab-bar`, `./error-boundary`, `./empty-state`, `./rag-badge`, `./switch`, `./tabs`, `./slider`, `./copy-button`, `./install-pwa-banner`, `./network-status-banner`, `./expiry-alert-strip`, `./toast`, `./field`, `./input-group`, `./combobox`, `./async-select`, `./confetti`, and `./pdf-canvas`.
- Added collision-free CSS token adapter `@abeta.dev/ui/tokens-base.css` (and `@abeta.dev/react-libs/tokens-base.css`) exposing `--abeta-*` alias variables with safe fallbacks so Tailwind v4 hosts with custom `--color-accent`, `--font-sans`, `--font-display`, or `--color-chart-*` tokens avoid semantic collisions while keeping `@abeta.dev/ui/theme.css` 100% backward compatible.
- Added CSP-safe sandboxed PDF canvas engine subpath `@abeta.dev/ui/pdf-canvas` (`PdfCanvasViewer`, `PdfCanvasDocument`, `PdfViewerFrame`, `SANDBOXED_PDF_DOCUMENT_OPTIONS`, `getSandboxedPdfOptions`, `configurePdfWorker`, `PdfJsLike`, `PdfRendererAdapter`) supporting direct `pdfjs-dist` v4/v5/v6 and injectable local `workerSrc` without `react-pdf`.
- Added pre-mount `initPwaInstallCapture` helper and iPadOS (MacIntel + touch points) detection to `usePWAInstall`, plus deterministic `SSR_DEFAULT_PLATFORM_INFO` export to `usePlatform`.
- Added ISO/IEC 7064 Mod-36 GSTIN check-digit helpers (`GSTIN_ALPHABET`, `computeGSTINCheckDigit`, `isValidGSTINChecksum`) and pure BigInt integer-paise FY 2026-27 GST/TDS + Section 194R barter/benefit calculator (`calculateGstTdsPaise`, `FY_2026_27_TDS_SECTIONS`, `SECTION_194R_THRESHOLD_PAISE`, `SECTION_206AA_MIN_RATE_BPS`, `CalculateGstTdsPaiseInput`, `GstTdsPaiseResult`, `TdsSectionCode`, `TdsSectionMetadata`) to `@abeta.dev/india` and `@abeta.dev/react-libs/india`.

### Security
- Removed the hardcoded `unpkg.com` CDN worker URL from `PdfViewer` (`@abeta.dev/ui/pdf` and `@abeta.dev/react-libs/pdf`), added explicit `workerSrc`, direct `pdfjsLib`, and `rendererAdapter` injection, and enabled `sandboxed = true` by default (`enableScripting: false`, `isEvalSupported: false`, `disableAutoFetch: true`, `disableRange: true`).

### Fixed
- Eliminated React 19 / Vite SSR hydration mismatches in `useLocalStorage`, `usePWAInstall`, `usePlatform`, and `useOfflineQueue` by returning deterministic server-matching initial snapshots and syncing browser state inside post-mount effects, verified by a real React 19 `hydrateRoot` zero-mismatch test.
- Replaced hardcoded white/slate palette classes in `SheetContent`, `Toast`, and `CommandDialog` with semantic design tokens (`bg-background`, `text-foreground`, `bg-popover`, `bg-success`, `bg-warning`, `bg-info`, `bg-destructive`).
- Eliminated the cross-root source import inside `packages/india/src/validators.ts` and enabled ISO/IEC 7064 Mod-36 checksum verification by default in `validateGSTIN` (with `{ verifyChecksum: false }` opt-out).

### Changed
- Decoupled all optional peer dependencies from the `@abeta.dev/ui` root barrel (`Toaster` now uses a zero-`next-themes` theme adapter observing DOM `.dark` / `data-theme` attributes; optional-peer components live on dedicated leaf subpaths `./command`, `./combobox`, `./async-select`, `./drawer`, `./calendar`, `./date-range-picker`, `./chart`, `./carousel`, `./form`, `./confetti`, `./pdf`, `./pdf-canvas`), verified with a zero-optional-peers Vite client + SSR build smoke test in `scripts/verify-packed-consumers.mjs`.
- Aligned `@abeta.dev/ui` and `@abeta.dev/talent` peer hygiene by moving `lucide-react` (`>=0.450.0`) to `peerDependencies`, removing unused `qrcode` and `next-themes`, widening `recharts` to `>=3.0.0 <4.0.0`, and declaring optional `pdfjs-dist` (`>=4.0.0`) peer support.
- Updated `SECURITY.md` supported series to `0.28.x`, added `skills/react-libs-core/SKILL.md`, regenerated AI/RAG/context-graph artifacts, and synchronized all 9 packages to `0.28.0`.

## [0.27.0] - 2026-12-17

### Added
- Added pure RSC/Node-safe feature-flag evaluation and RFC 8693 impersonation claim helpers to `@abeta.dev/auth/core` (and re-exported from `@abeta.dev/auth` and `@abeta.dev/react-libs/auth`): `FeatureFlagDecision`, `FeatureFlagMap`, `isFeatureEnabled`, `normalizeFeatureFlagMap`, `ImpersonationMode`, `ImpersonationClaim`, `parseImpersonationClaim` (fail-closed `read_only` default mode and tighter expiry clamping), and `isImpersonationExpired`.
- Added abort-safe React feature-flag context and hooks (`FeatureFlagContext`, `FeatureFlagProvider`, `useFeatureFlags`, `useFeatureFlag`) to `@abeta.dev/auth/react` and `@abeta.dev/auth`, plus accessible WCAG 2.2 AA semantic-token UI components `FeatureDisabledGuard` and non-dismissible `ImpersonationBanner` (`>= 44px` End Session target, `React.forwardRef`, Storybook 10 stories, and Vitest + `axe-core` tests) to `@abeta.dev/auth` and `@abeta.dev/react-libs/auth`.
- Added pure timezone-safe IST date, exact-paise integer INR formatting, and Indian statutory helpers (`todayIST`, `formatISTDate`, `rupeesToPaise`, `paiseToRupees`, `formatPaiseInr`, `formatInrCompact`, `CASH_80G_LIMIT_PAISE`, `isCashDonationOver80GCap`, `resolveIncomeTaxActLabel`) to `@abeta.dev/india` and legacy `@abeta.dev/react-libs/india`.

### Changed
- Enabled UTF-8 minification for root universal domain bundles (`dist/india/index.js` and `dist/analytics/index.js`) in `tsup.config.ts` to keep `dist/india/index.js` well under its 25 KB raw / 8 KB gzip budget, updated `SECURITY.md` supported series to `0.27.x`, regenerated AI/RAG/context-graph artifacts, and synchronized all 8 packages to `0.27.0`.

## [0.26.0] - 2026-12-16

### Added
- Added dedicated 8th workspace package `@abeta.dev/push` (`packages/push`) with 4 isolated tree-shakeable entrypoints aligned 1:1 with `Abeta-dev/sdui-bff@v0.6.0` and `Abeta-dev/go-app-kit@v0.11.0`:
  - `@abeta.dev/push` (universal/RSC/browser core, zero React, zero `firebase`): `PushClient`, `VapidPushAdapter`, `MockPushAdapter`, `createBffPushTransport`, `getWebPushSupport`, `urlBase64ToUint8Array`, and `sanitizePushUrl` with single-flight subscribe/unsubscribe concurrency guards, browser BroadcastChannel cross-tab sync, iOS Safari standalone PWA detection (`ios-needs-install`), open-redirect URL sanitization, and `bindAuthLogout` automatic shared-device revocation.
  - `@abeta.dev/push/fcm` (isolated optional Firebase Cloud Messaging Web adapter): `FcmPushAdapter` accepting injected `firebase/messaging` SDK functions so VAPID-only consumers bundle zero Firebase code.
  - `@abeta.dev/push/sw` (Service Worker runtime): `attachWebPushHandlers` (`push`, `notificationclick` with open-redirect guard, `pushsubscriptionchange`, foreground `postMessage`, `setAppBadge`, `keepalive` receipts) plus copyable root Service Worker templates (`packages/push/templates/sw.js` and `packages/push/templates/firebase-messaging-sw.js`).
  - `@abeta.dev/push/react` (`'use client'` React 18/19 bindings & WCAG 2.2 AA UI): `PushProvider`, `usePushClient`, `useWebPush`, `useForegroundPush`, `useNotificationInbox` (REST + live browser SSE EventSource stream), `PushPermissionBanner` (soft-ask + iOS Add-to-Home-Screen guide + Denied browser-settings recovery), `NotificationPreferencesCard` (category switches + locked security alerts + quiet-hours window), and `NotificationBellInbox` (live `aria-live="polite"` unread badge + inbox drawer + Mark All Read), verified with Vitest, `axe-core` (0 WCAG 2.2 AA violations), and Storybook 10 stories.
- Added end-to-end multi-platform push architecture specification in `docs/push-notifications-architecture.md` and portable Agent Skill `skills/react-libs-push/SKILL.md`.

### Changed
- Expanded CI & release truth gates (`scripts/verify-directives.mjs`, `scripts/check-leaf-imports.mjs` with zero-`firebase` leak guard, `scripts/verify-packed-consumers.mjs`, `scripts/verify-release-version.mjs`, `scripts/docs-match-tree.mjs`, `scripts/inventory-symbols.mjs`, `scripts/generate-ai-artifacts.mjs`, `vitest.config.ts`, `.storybook/main.ts`, and `.github/workflows/publish.yml`) from 7 to 8 published packages, updated `SECURITY.md` supported series to `0.26.x`, regenerated AI/RAG/context-graph artifacts, and synchronized all 8 packages to `0.26.0`.

## [0.25.0] - 2026-12-15

### Fixed
- Fixed `AccessibleTabBar` selected tab badge contrast on dark custom active tab styles by adding `data-slot="tab-badge"` and `data-active` attributes and switching active badge classes from `bg-primary/10 text-primary` to contrast-preserving `bg-current/15 text-current`.

### Added
- Added pure RSC/Node-safe bounded RFC 4180 CSV parsing (`parseCsv`, `normalizeCsvHeader`) in `@abeta.dev/ui/utils` and `@abeta.dev/react-libs/utils` with UTF-8 BOM stripping, NFC header normalization, quoted fields, escaped `""`, embedded commas/newlines (`\r\n`/`\n`/`\r`), linear slice-based scanning, `maxBytes` (5 MiB), `maxRows` (25,000), and `maxColumns` (1,000) DoS caps, prototype-pollution key filtering, blank-row skipping, and O(1) normalized column alias mapping.
- Added pure RSC/Node-safe status and expiry window helpers (`normalizeRagTone`, `evaluateExpiryItem`) in `@abeta.dev/ui/utils` and `@abeta.dev/react-libs/utils` with zero-allocation tone lookup (including `"canceled"`/`"cancelled"`), deterministic `now` clock support, inverted/NaN threshold guards, and SSR hydration safety.
- Added accessible UI primitives `RagBadge` (WCAG 2.2 AA 5-tone RAG pill with `React.forwardRef`, WCAG 1.4.11 >=3:1 indicator dots, and deliberate omission of `role="status"` to avoid table live-region spam) and `ExpiryAlertStrip` (generic expiry/SLA tracker strip with `React.forwardRef`, accessible `role="progressbar"` meters, polite `sr-only` `role="status"` urgent summary, locale-independent urgency sorting, compact mode, and full `labels` i18n overrides) to `@abeta.dev/ui` and root `@abeta.dev/react-libs`, with Vitest + `axe-core` tests and Storybook 10 stories.

### Changed
- Compacted shared `src/lib/{formatters,masking,validators}.ts` utilities and recalibrated root `dist/utils.js` gzip budget to `<= 20 KB` raw / `<= 6 KB` gzip (`scripts/check-bundle-size.mjs`) while preserving 100% backward compatibility, updated `SECURITY.md` supported series to `0.25.x`, regenerated AI/RAG/context-graph artifacts, and synchronized all 7 packages to `0.25.0`.

## [0.24.0] - 2026-12-14

### Security
- Eliminated the `xlsx` optional peer dependency across `@abeta.dev/ui` and `@abeta.dev/react-libs` (plus orphaned `jspdf` / `jspdf-autotable` peers in `@abeta.dev/ui`) by shipping a zero-dependency pure-TypeScript OOXML + CRC32 store-ZIP `.xlsx` writer (`buildXlsxBlob`, `buildXlsxBytes`) with valid PKWARE DOS headers, ZIP32 bounds checks, surrogate-safe 31-char sheet-name sanitization, XML 1.0 illegal control/non-character/unpaired-surrogate stripping, and prototype-safe own-property lookup wired directly into `exportData(..., "xlsx")`.
- Closed the CWE-1236 numeric and Unicode whitespace bypasses in `sanitizeSpreadsheetValue` (`Number("\t123") === 123`, `\u3000=CMD()`, `\u200b`–`\u200f`, `\u202a`–`\u202e`, `\u2060`–`\u206f`, `\x7f`–`\x9f`, `\ufeff`, and formula triggers `=`, `+`, `-`, `@`, `|`, `%`), hardened `safeHttpUrl` against leading/trailing control chars and extra-slash/backslash authorities, hardened `parseContentDispositionFilename` against `xfilename*=` spoofing and Unicode RLO filename spoofing, hardened `downloadFileSecurely` against backslash authorities and cleartext `apiBase` downgrades, and updated `SECURITY.md` supported series to `0.24.x`.

### Added
- Expanded RSC/Node-safe `@abeta.dev/ui/utils` with `safeHttpUrl`, pure `escapeHtml`, `sanitizeSpreadsheetValue`, `csvSafeCell`, `buildCsv`, `buildXlsxBlob`, `buildXlsxBytes`, `extractErrorMessage`, `buildQueryString`, `parseContentDispositionFilename`, `createOfflineRetryQueue`, and `classifyHttpRetryStatus`.
- Added race-safe `useKeyedAsyncResource` (request cancellation via `AbortController`, monotonic sequencing, truthful `resolvedKey` with `keepPreviousData`, synchronous key-mismatch hiding, StrictMode-safe initial data) and `useMutationAction` (synchronous double-submit lock, exception-safe `getBusyId`, per-row busy ID tracking, unmount guard) to `@abeta.dev/ui`.
- Added lightweight client subpath `@abeta.dev/ui/hooks` exporting 10 pure hooks (`useFocusTrap`, `useKeyedAsyncResource`, `useMutationAction`, `useOfflineQueue`, `usePWAInstall`, `useClickBackpressure`, `useDebounce`, `useLocalStorage`, `useIsMobile`, `usePlatform`) with zero Radix UI, Recharts, or Lucide overhead.
- Added accessible UI primitives `AccessibleTabBar` + `getTabPanelProps` (roving tabIndex, LTR/RTL arrow/Home/End navigation preserving modifier shortcuts, disabled skipping, `>= 44px` touch targets, mobile horizontal scroll) and `ResponsiveDialog` (LIFO focus-trapped centered modal on `sm:+`, mobile bottom sheet on `< 640px`, dark-mode safe scrim, ref-counted scroll lock, hydration-safe portal, `>= 44px` close control), plus extended `ErrorBoundary` (`variant`, `labels`, `showErrorDetails`, non-Error throw normalization) and exported `PanelErrorBoundary`.

### Changed
- Upgraded `useOfflineQueue` and headless `createOfflineRetryQueue` with serialized/reconciled concurrent `flush()` handling (zero data loss on concurrent `enqueue()` / `clear()`), `SyncOutcome` (4xx drop vs 5xx retry), `dedupeKey` coalescing, bounded FIFO `maxItems`, `autoSyncOnOnline`, IDB connection cleanup, and storage quota error surfacing (`storageError`, `onStorageError`, `onItemDropped`) with in-memory flush fallback.
- Hardened `createRuntimeErrorWatchdog` in `@abeta.dev/analytics` with background-tab & sleep/wake freeze guards (`maxFreezeDriftMs`, `visibilitychange`, `pagehide`), `isEnabled` consent hook, built-in default secret scrubbing (`scrubSecrets`), fail-closed `sanitizeText` / `beforeSend` scrubbing hooks, re-entrancy & self-endpoint loop guards, circular-safe JSON serialization, hard-capped dedup/loop maps, `ignoredStatuses`, and sliding-window API loop detection (`recordApiRequest`).
- Includes merged dependency maintenance (#49) and GitHub Copilot custom agents, scoped instructions, `/ai-review`, and issue triage workflows (#50), comprehensive Vitest unit/security/concurrency + WCAG `axe-core` + SSR smoke tests, Storybook 10 stories, updated root `dist/index.js` bundle budget (`<= 540 KB` raw, `<= 108 KB` gzip), regenerated AI/RAG/context-graph artifacts, and synchronized all 7 packages to `0.24.0`.

## [0.23.2] - 2026-12-10

### Changed
- Switched `@abeta.dev/india/react` (`AmountSummaryCardIndia` and `UpiQrCard`) from importing the full `@abeta.dev/ui` barrel to leaf subpaths (`@abeta.dev/ui/card`, `@abeta.dev/ui/badge`, `@abeta.dev/ui/utils`), reducing consumer bundle footprint and speeding up clean-checkout test execution by >3x.
- Eliminated a latent multi-entry `tsup` `clean: true` race condition across `packages/analytics`, `packages/india`, and `packages/mcp` by performing synchronous `dist/` cleanup once before concurrent entry builds.
- Strengthened release & changelog CI guardrails in `scripts/verify-release-version.mjs` and `scripts/docs-match-tree.mjs` (Check A) to require dated, non-empty Keep-a-Changelog entries (`## [x.y.z] - YYYY-MM-DD`) in root `CHANGELOG.md` and all 6 `packages/*/CHANGELOG.md` files plus matching sections in `MIGRATION.md`, `WIKI.md`, and `QUALITY_STANDARDS_AND_AUDIT_SCORECARD.md` on every release.
- Added collocated Storybook 10 story `packages/ui/src/feedback/network-status-banner.stories.tsx` with `storybook/test` play assertions for `NetworkStatusBanner` and `NetworkRetryState`, expanded `vitest.config.ts` to cover `packages/india` and new `@abeta.dev/ui` resilience modules, resolved all critical/high/low dev-dependency advisories (`cross-spawn`, `source-map-js`, `undici`, `vite`, `esbuild`, `ws`, `zod`), and synchronized all 7 packages to `0.23.2`.

## [0.23.1] - 2026-12-10

### Changed
- Baked the expanded `public/llms-full.txt` verified recipes (`useFocusTrap`, `printHtmlDocument` / `buildPrintDocumentHtml` / `escapeHtml`, `NetworkStatusBanner`, `NetworkRetryState`, `createRuntimeErrorWatchdog`, `decodeJwtPayload` / `isTokenExpired` / `getTokenSecondsRemaining`, `createPermissionEvaluator`, standalone `@abeta.dev/analytics`, and `@abeta.dev/mcp` + Mandatory Grounding Order) and regenerated `112`-chunk `rag-chunks.jsonl` (`807` graph nodes, `883` edges) directly into the offline `@abeta.dev/mcp@0.23.1` npm tarball.
- Synchronized `WIKI.md`, `docs/analytics-architecture.md`, `docs/patterns.md`, `docs/flows.md`, `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `skills/react-libs/SKILL.md`, `.skills/react-libs/SKILL.md`, `CONTRIBUTING.md`, `QUALITY_STANDARDS_AND_AUDIT_SCORECARD.md`, `.github/PULL_REQUEST_TEMPLATE.md`, `.github/copilot-instructions.md`, starter templates (`examples/*`), and all 7 monorepo packages to `0.23.1` (zero breaking changes).

## [0.23.0] - 2026-12-09

### Added
- Added browser-safe JWT payload helpers (`decodeJwtPayload`, `isTokenExpired`, `getTokenSecondsRemaining`) and RBAC/feature-flag policy evaluator (`createPermissionEvaluator`, `PermissionPolicy`) to `@abeta.dev/auth/core` and `@abeta.dev/auth` (`packages/auth`).
- Added `createRuntimeErrorWatchdog` in `@abeta.dev/analytics` (`packages/analytics`) with burst-throttled deduplication, `window.onerror`/`unhandledrejection`/API error capture, optional main-thread freeze detection, and `sendBeacon`/`fetch` batching.
- Added `useFocusTrap`, `printHtmlDocument` (with `buildPrintDocumentHtml` / `escapeHtml`), `NetworkStatusBanner`, and `NetworkRetryState` to `@abeta.dev/ui` (`packages/ui`).

### Changed
- Hardened `NetworkStatusBanner` and `NetworkRetryState` with `/impeccable` & WCAG 2.2 AA refinements (`aria-busy` on loading retry controls, assertive/polite `aria-live` + `aria-atomic`, `motion-reduce:animate-none`, `tabular-nums` pending counts, crisp bordered status icon) and added defensive `</style` escaping in `buildPrintDocumentHtml`.
- Updated 18 minor/patch dependencies (including `recharts`, `tailwind-merge`, `react-resizable-panels`, Storybook 10.6.10, `typescript-eslint`, `eslint-plugin-sonarjs` 4.2.3), removed 6 unused `sonarjs/pseudo-random` lint directives, updated all grounding docs/skills/RAG/context-graph artifacts, and synchronized all 7 packages to `0.23.0`.

## [0.22.1] - 2026-11-29

### Changed
- Synchronized offline bundled knowledge inside `@abeta.dev/mcp` (`context-graph.json`, `rag-chunks.jsonl`, `registry.json`, `llms.txt`) to include the mandatory repo grounding order (`AGENTS.md` -> `docs/architecture.md` -> `docs/flows.md` -> `docs/patterns.md` -> CodeGraph / `@abeta.dev/mcp` symbols -> source reads only for verification), 4 grounding-doc graph nodes, and 110 pre-chunked RAG records.
- Added `docs/architecture.md`, `docs/flows.md`, and `docs/patterns.md` plus CI Truth Gate Check I in `scripts/docs-match-tree.mjs` enforcing zero drift across `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, and `public/context-graph.json`.
- Synced `PRODUCT.md`, `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `docs/recipes/full-app-integration.md`, starter templates (`examples/nextjs-app-router`, `examples/vite-react-19`), and all 7 monorepo packages to `0.22.1`.

## [0.22.0] - 2026-11-23

### Added
- Dedicated `@abeta.dev/analytics` scoped workspace package (`packages/analytics`) with pure Node/RSC core (`AnalyticsEngine`, `initAnalytics`, `getAnalyticsEngine`, `SessionManager`, `AnalyticsQueue`, `DomTracker`, `ConsoleAdapter`, `HttpAdapter`, `GoogleAnalyticsAdapter`, `MixpanelAdapter`) and `'use client'` React bindings (`AnalyticsProvider`, `useAnalytics`, `TrackArea`, `PageViewTracker`) under `@abeta.dev/analytics/react`.
- Zero-dependency `@abeta.dev/mcp` Model Context Protocol (MCP) stdio server and SDK (`packages/mcp`) exposing 5 tools (`abeta_list_packages`, `abeta_lookup_symbol`, `abeta_check_rsc_boundary`, `abeta_search_rag`, `abeta_traverse_context_graph`) and 4 resources (`abeta://llms.txt`, `abeta://registry.json`, `abeta://context-graph.json`, `abeta://rag-chunks.jsonl`) with bundled offline knowledge and `--remote` live mode.
- Machine-readable RAG and Context-Graph artifacts generated zero-drift by `scripts/generate-ai-artifacts.mjs` (`public/context-graph.json`, `public/rag-chunks.jsonl`, and `public/registry.json`), plus portable agent skills `skills/react-libs-analytics/SKILL.md` and `skills/react-libs-mcp/SKILL.md`.
- Automated CI guardrails: leaf-import hygiene and bundle-isolation gate (`scripts/check-leaf-imports.mjs`), strict deprecation window sunset gate (`deprecations.json` + `scripts/check-deprecations.mjs`), and starter-template verification gate (`scripts/check-examples.mjs`).
- Configurable `thresholds` prop (`MatchScoreThresholds`) on `MatchScoreGauge` (defaulting to `{ aPlus: 85, a: 70, b: 50 }` for 100% backward compatibility).

### Changed
- Migrated `@abeta.dev/auth` form components (`LoginForm`, `SignUpForm`, `ForgotPasswordForm`, `OtpForm`, `OAuthButton`) from hardcoded indigo palette utilities to semantic design tokens (`bg-primary`, `text-primary`, `focus:border-primary`, `ring-ring`) and expanded ESLint `design-tokens` enforcement to `packages/auth/src/components/`.
- Upgraded GitHub Actions workflows to Node 24-native majors (`actions/checkout@v7`, `actions/setup-node@v7`, `actions/upload-artifact@v7`, `actions/upload-pages-artifact@v5`, `actions/deploy-pages@v5`, `github/codeql-action/*@v4`) and synchronized all 7 packages to `0.22.0`.

## [0.21.0] - 2026-11-20

### Added
- Full design system barrel exports, precompiled stylesheet (`@abeta.dev/ui/style.css`), Tailwind v4 theme tokens (`@abeta.dev/ui/theme.css`), isolated `PdfViewer` subpath (`@abeta.dev/ui/pdf`), and standalone toast hook subpath (`@abeta.dev/ui/hooks/use-toast`) in `@abeta.dev/ui`.
- Machine-readable AI documentation (`llms.txt`, `public/llms.txt`, and `public/llms-full.txt`) published alongside Storybook with verified TypeScript recipes across `@abeta.dev/ui`, `@abeta.dev/india`, `@abeta.dev/talent`, and `@abeta.dev/auth`.
- Portable multi-model agent skills under `skills/react-libs`, `skills/react-libs-ui`, `skills/react-libs-india`, `skills/react-libs-talent`, and `skills/react-libs-auth`, plus repository governance automation (`.github/dependabot.yml`, `.github/CODEOWNERS`, `.github/workflows/codeql.yml`, `.github/workflows/scorecard.yml`, and monorepo PR/issue templates).
- Runnable starter templates under `examples/nextjs-app-router` (Tailwind v4 + React Server Components with `@abeta.dev/india` and client `@abeta.dev/ui`) and `examples/vite-react-19` (zero-Tailwind precompiled stylesheet with `@abeta.dev/india/react` and `@abeta.dev/talent`).

### Changed
- Reframed root `README.md` into a modular monorepo hub featuring the four-package matrix, 30-second Next.js App Router and Vite + React 19 quickstarts, starter templates, and live GitHub Pages Storybook and `llms.txt` links.
- Streamlined `@abeta.dev/india` for zero-bloat server and client packaging across pure compliance exports (`validateGSTIN`, `validatePAN`, `validateIFSC`, `calculateGSTSplit`, `generateUpiPayUri`) and interactive `@abeta.dev/india/react` exports (`AmountSummaryCardIndia`, `UpiQrCard`).
- Updated `MIGRATION.md`, `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, and `.skills/react-libs/SKILL.md` for v0.21.0 styling exports, package entrypoints, starter examples, and verified component signatures.
- Synchronized version `0.21.0` across `@abeta.dev/ui`, `@abeta.dev/india`, `@abeta.dev/talent`, `@abeta.dev/auth`, and legacy `@abeta.dev/react-libs`, and updated Storybook version badges.

## [0.20.0] - 2026-11-10

### Changed
- Domain and author transition across repository manifests and documentation to `abeta-dev` and `contact@abeta.dev`.
- Updated package author and maintainer identity in `package.json`, `packages/ui/package.json`, `packages/india/package.json`, `packages/talent/package.json`, and `packages/auth/package.json`.
- Updated repository license copyright notice, code of conduct enforcement email, and security vulnerability contact channels.
- Synchronized version bump of all scoped monorepo packages (`@abeta.dev/ui`, `@abeta.dev/india`, `@abeta.dev/talent`, and `@abeta.dev/auth`) to `0.20.0`.
- Standardized design system token architectures across theme variables and documentation, eliminating unverified AI-slop color palettes in favor of accessible, high-contrast tokens.

### Added
- Dedicated AI Agent configurations and developer guidelines including `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.cursorrules`, `.cursor/rules/*.mdc`, GitHub Copilot instructions, and agent skills.
- Impeccable design system review, tokens documentation, and formal design guidelines for accessible UI primitives.
- Monorepo dependency alignment ensuring `@abeta.dev/react-libs` explicitly pins `@abeta.dev/auth` at `0.20.0`.

## [0.17.1] - 2026-09-24

### Added
- Scaffolding for modular scoped packages `@abeta.dev/ui`, `@abeta.dev/india`, and `@abeta.dev/talent` in preparation for phased migration from monolithic `@abeta.dev/react-libs`.
- Authored CSF 3 Storybook stories for 8 previously unrepresented components: `AmountSummaryCardIndia`, `LoginForm`, `SignUpForm`, `ForgotPasswordForm`, `OtpForm`, `OAuthButton`, `OAuthButtonGroup`, and `AuthCard`.
- Storybook SEO meta tags, OpenGraph card assets, schema.org JSON-LD structured data, robots.txt, and sitemap.xml for documentation discovery.
- Three living enterprise interactive workflow stories demonstrating vendor onboarding, compliance checkpoint verification, and multi-tenant authentication.

### Changed
- Marked legacy `@abeta.dev/react-libs` exports as deprecated with JSDoc annotations directing consumers to scoped packages according to `MIGRATION.md`.
- Overhauled Storybook taxonomy into a unified 6-tier hierarchy and added interactive sandbox workbench.
- Parallelized CI validation pipeline into 3 concurrent jobs: static analysis with Storybook, test suites with performance gates, and build verification.
- Consolidated Vitest single-pass test execution with dual reporting, eliminating redundant test suite runs in CI.

### Fixed
- Fixed Storybook GitHub Pages deployment silent-skip issue caused by stale cache checks.
- Fixed Tailwind v4 custom dark theme CSS variables and radius scale computation in Storybook preview.

## [0.17.0] - 2026-09-20

### Added
- Added verifiable credential display component `ProofOfWorkCertificate` in `@abeta.dev/react-libs` (`src/components/ui/data-display/proof-of-work-certificate.tsx`) with cryptographic certificate IDs, issuer customization, skills tags, PDF printing, and Web Share API fallback.
- Added interactive verification runner component `CheckpointRunner` in `@abeta.dev/react-libs` (`src/components/ui/feedback/checkpoint-runner.tsx`) with command snippet execution, verification evidence tracking, progress calculation, and expandable hints.
- Added social engagement component `ReactionBar` in `@abeta.dev/react-libs` (`src/components/ui/feedback/reaction-bar.tsx`) with multi-clap applause limits, controlled bookmark toggling, clipboard share fallback, and reading progress tracking.
- Added interactive skill assessment modal `DiagnosticQuiz` in `@abeta.dev/react-libs` (`src/components/ui/overlays/diagnostic-quiz.tsx`) with multi-step question flow, radio accessibility, empty question guards, and automated track recommendation.
- Exported canonical local-first state hook `useLocalFirstStore` in `@abeta.dev/react-libs` (`src/hooks/use-local-first-store.ts`) with versioned schema migrations, cross-tab broadcast synchronization, and sanitized JSON export/import.
- Added comprehensive unit test suites (28 tests across 5 test suites) and CSF 3 Storybook stories for all promoted components.

### Fixed
- Fixed `jsx-a11y/label-has-associated-control` in `CheckpointRunner` by explicitly associating label element with evidence input element.
- Fixed SSR hydration mismatch in `ProofOfWorkCertificate` by ensuring dates are hydrated safely post-mount.
- Fixed prototype injection hazards in `DiagnosticQuiz` scoring by adopting typed map data structures.
- Adjusted `dist/index.js` bundle size budget in `scripts/check-bundle-size.mjs` to accommodate new learning and verification primitives (<= 530 KB raw, <= 105 KB gzip).

## [0.16.0] - 2026-09-19

### Added
- Added pure NPCI-compliant UPI utilities in `@abeta.dev/react-libs/india`: `generateUpiPayUri`, `validateUpiId`, and `parseUpiPayUri` with RFC 3986 parameter encoding, amount formatters, and handle validation.
- Added interactive counter standee component `UpiQrCard` in `@abeta.dev/react-libs/india/react` with dynamic QR rendering, 1-click VPA clipboard copy, offline PNG download, and open amount inputs.
- Added dual-publishing GitHub Actions workflow to publish artifacts to GitHub Packages (`npm.pkg.github.com`) alongside npm.
- Added comprehensive test suites and Storybook stories for UPI primitives and the `UpiQrCard` component.

### Changed
- Externalized third-party QR generation dependencies in packaging bundle configurations.

## [0.15.1] - 2026-09-17

### Changed
- Pinned `@abeta.dev/auth@0.3.1` with repository metadata normalization and npm registry replication resilience.

## [0.15.0] - 2026-09-17

### Added
- Updated the root package to pin and distribute the new `@abeta.dev/auth@0.3.0` headless cookie-backed auth client contracts.

## [0.14.2] - 2026-09-17

### Changed
- Normalized monorepo release metadata and pinned the root package to the exact tested `@abeta.dev/auth@0.2.2` artifact.
- Added packed external-consumer verification and publish safeguards that verify or skip immutable versions, publish auth before the root package, and verify registry availability before the root publish.

## [0.14.1] - 2026-09-17

### Added
- Exported canonical `useClickBackpressure` hook in `@abeta.dev/react-libs` (`src/hooks/use-click-backpressure.ts`), decoupling foundational UI primitives from domain packages.
- Exported `getStoredOAuthState`, `getStoredCodeVerifier`, and `clearStoredOAuthData` in `@abeta.dev/auth` for secure OAuth 2.0 PKCE and CSRF callback verification.
- Added `rawError?: unknown` to `AuthContextValue` and `AuthContext` to expose unmanipulated raw errors to consuming developers for enhanced debugging.
- Added `options?: { cause?: unknown }` and `originalError?: unknown` to `AuthError` (ES2022 cause pattern) to preserve underlying error causes.
- Added dual-package Context singleton identity assertion test (`src/__tests__/auth-singleton.test.ts`) guaranteeing identical context reference between `@abeta.dev/auth` and `@abeta.dev/react-libs/auth`.
- Added explicit package subpath exports in `package.json` for `./style.css`, `./dist/style.css`, `./theme.css`, and `./styles/theme.css` eliminating `ERR_PACKAGE_PATH_NOT_EXPORTED` bundling errors.

### Changed
- Decoupled foundational `<Button />` primitive from `@abeta.dev/auth`, resolving the inverted architectural dependency (DIP/KISS).
- Added `@source "../india"` and `@source "../../packages/auth/src"` to `src/styles/tailwind-bundle.css` so regional Indian components and auth styles are compiled into `dist/style.css`.
- Pinned `@abeta.dev/auth` workspace dependency in root `package.json` to `"^0.2.1"`, preventing React Context splitting via wildcard dependencies.
- Updated `useClickBackpressure` return type to `Promise<Awaited<TReturn> | undefined>` for accurate TypeScript promise resolution.
- Updated `@arethetypeswrong/cli` packaging truth gate to verify all 22 code subpaths with 100% 🟢 green status.

### Fixed
- **Security**: Eliminated master storage admin secret key (`storageSecretKey`) exposure in client memory in `src/lib/blob-storage.ts`.
- **Security**: Fixed unauthenticated admin session takeover in `MockAuthAdapter.verifyOtp` by verifying OTP against the active session or matching email, eliminating fallback to administrative users.
- **Security**: Hardened OAuth PKCE and CSRF by persisting `state` nonces and `code_verifier` in `sessionStorage` across browser navigation redirects.
- **Security**: Neutralized protocol-relative URL phishing bypasses (`//evil.com` and `/\`) in `signup-form.tsx`.
- **Security**: Protected Bearer tokens in `src/lib/export-utils.ts` by validating download origins, blocking dangerous schemes (`javascript:`, `data:`, `//`), and preventing unencrypted HTTP token transmission on HTTPS origins.
- **Security**: Neutralized directory traversal attacks (`../`) in cloud storage operations in `src/lib/blob-storage.ts`.
- **Security**: Prevented silent PKCE cryptographic downgrades in `packages/auth/src/core/pkce.ts` by adding Node.js crypto fallback and throwing explicit exceptions when Web Crypto is unavailable.
- **Security**: Neutralized CSV and XLSX formula injection (CWE-1236) in `src/lib/export-utils.ts` against leading whitespace, tabs (`\t`), carriage returns (`\r`), and trigger characters (`=, +, -, @, %, |`).
- **Accessibility**: Implemented full WAI-ARIA tablist pattern with keyboard arrow navigation (ArrowLeft, ArrowRight, Home, End) and roving `tabIndex` in `AuthCard` (WCAG 2.1 SC 2.1.1).
- **Accessibility**: Added high-contrast visible focus rings (`focus-visible:ring-2 focus-visible:ring-indigo-500`) to inline buttons, password toggles, and form actions (WCAG 2.2 SC 2.4.7 / 2.4.11).
- **Accessibility**: Replaced indiscriminate `aria-invalid="true"` attribution on form inputs with fine-grained field tracking, ensuring typing in a field immediately clears its invalid status (WCAG 2.2 SC 3.3.1).
- **Accessibility**: Added `tabIndex={0}`, `role="region"`, and accessible label to `Table` for keyboard-accessible horizontal scrolling, and added `@media (prefers-reduced-motion: reduce)` to progress shimmer animations.
- **Concurrency**: Prevented zombie session resurrection in `TokenManager` via `isLoggedOut` state guard and aborting in-flight refreshes via `AbortSignal` on `signOut()` and `destroy()`.
- **Concurrency**: Clamped `setTimeout` delay intervals to 32-bit signed integer boundary (`2,147,483,647` ms) in `TokenManager` and `useToken`.
- **Concurrency**: Ensured direct execution without blocking or artificial delays when `debounceSec={false}` is provided to `<Button />`.
- **Type Safety**: Removed runtime-crashing type lie `undefined as unknown as AuthSession` from `AuthCard.onSuccess`.
- **Type Safety**: Eliminated `any` type escapes from `AuthContext` and enforced strict generics throughout auth hooks.
- **Type Safety**: Restored ADR 0007 compliance (`exactOptionalPropertyTypes: true`) across `card.tsx`, `progress.tsx`, and `language-toggle.tsx`.

## [0.14.0] - 2026-09-17

### Added
- Exported `generateCodeChallenge`, `generateCodeVerifier`, and `generateOAuthState` in `@abeta.dev/auth` (`packages/auth/src/core/pkce.ts`) implementing RFC 7636 SHA-256 PKCE challenge generation and cryptographically secure state nonces for OAuth flows.
- Exported `GitHubIcon`, `AppleIcon`, and `MicrosoftIcon` SVG branding components in `@abeta.dev/auth` for OAuth authentication buttons.
- Added comprehensive engineering quality scorecard `QUALITY_STANDARDS_AND_AUDIT_SCORECARD.md` covering 26 automated quality parameters across security, architecture, accessibility, concurrency, and testing rigor.

### Changed
- Expanded automated test suite from 1,346 to 1,463 passing tests across 153 test suites with zero failures (100% pass rate).
- Integrated `@abeta.dev/auth` test suites directly into root `vitest.config.ts` and GitHub Actions CI pipelines.
- Relaxed Node engine requirement in `package.json` to `node >= 20.0.0` and aligned peer dependencies across workspace packages to React `^18.2.0 || ^19.0.0`.
- Configured Tailwind CSS v4 `@source` scanner in `src/styles/tailwind-bundle.css` to ingest `@abeta.dev/auth` component styles, compiling complete auth utility classes into the unified stylesheet bundle.
- Synchronized Turborepo task graph so root build topologically depends on `@abeta.dev/auth` build, and ordered npm publication in `.github/workflows/publish.yml`.

### Fixed
- Fixed authentication bypass vulnerability in `MockAuthAdapter.refreshToken()` by enforcing active token validation and rotation (RTR) and rejecting invalid tokens with `AuthError('Invalid refresh token')`.
- Hardened OAuth and form security by validating redirect URL origins against open redirects and sanitizing terms and privacy URLs against `javascript:` injection (CWE-79).
- Hardened `TokenManager` concurrency: synchronized proactive background refresh with consumer requests via shared mutex, clamped timer intervals against 32-bit integer overflow, and integrated `AbortController` on sign-out to prevent post-logout session resurrection.
- Hardened `useClickBackpressure` hook: closed TOCTOU race window with synchronous lock acquisition before handler execution, decoupled cancellation state per invocation, and ensured ref purity for React 19 Concurrent Mode.
- Fixed WCAG 2.2 Level A/AA violations across all auth forms (`LoginForm`, `SignUpForm`, `ForgotPasswordForm`, `OtpForm`, `AuthCard`): added unique `React.useId()` dynamic IDs, linked error banners via `role="alert"` and `aria-describedby`, added `role="meter"` to password strength indicators, grouped OTP inputs with `autocomplete="one-time-code"`, and expanded password visibility toggle touch target to 44×44px with high-contrast focus rings.
- Purged all synthetic smoke tests and generator script `scripts/generate-smoke-tests.mjs`, replacing them with genuine DOM mounting and behavioral assertions across 15 component test suites.
- Restored ADR 0007 compliance (`exactOptionalPropertyTypes: true`) across `TokenManagerOptions` in `@abeta.dev/auth`.

## [0.13.0] - 2026-09-16

### Added
- Exported `@abeta.dev/react-libs/auth` subpath export in root package.json connecting to the `@abeta.dev/auth` monorepo package with zero-overhead re-export.
- Exported `useClickBackpressure` hook in `@abeta.dev/react-libs` (`src/hooks/use-click-backpressure.ts`) providing leading-edge click debouncing, configurable cooldown windows, and async promise in-flight backpressure.
- Added `debounceSec` and `onBlocked` props to `Button` primitive (`src/components/ui/forms/button.tsx`) defaulting to 1s debouncing cooldown and async backpressure while supporting custom intervals or disabling via `debounceSec={false}`.

### Changed
- Migrated codebase architecture to Turborepo with npm workspaces and `turbo.json` task orchestration.
- Expanded automated test suite from 1,282 to 1,346 passing tests across 144 test suites (100% pass rate).

### Fixed
- Fixed double-triggering on rapid user clicks and duplicate async in-flight mutations across all action buttons and auth forms.
- Prevented unneeded React state updates and test `act(...)` warnings on synchronous button clicks by isolating pending state tracking to async Promise execution.
- Added explicit `debounceSec={false}` to high-frequency image viewer, PDF viewer, copy button, and PWA guide controls to preserve rapid multi-click operations.

## [0.12.0] - 2026-09-16

### Added
- Exported `sanitizeCssColor` utility in `@abeta.dev/react-libs` (`src/components/ui/data-display/chart.tsx`) mitigating CSS injection and style breakout attacks (CWE-79).
- Exported instantiable `BlobStorageClient` and `createBlobStorageClient` factory in `@abeta.dev/react-libs` (`src/lib/blob-storage.ts`) providing isolated storage configuration and eliminating cross-tenant pollution in SSR environments.

### Changed
- Expanded automated test suite from 1,255 to 1,282 passing tests across 133 test suites (100% pass rate).

### Fixed
- Hardened `ChartStyle` in `src/components/ui/data-display/chart.tsx` by sanitizing chart IDs, CSS custom property keys, and theme color values against tag closing and CSS breakout sequences.
- Fixed single-page application (SPA) memory leak in `AnalyticsQueue` (`src/lib/analytics/queue.ts`) by binding lifecycle listeners (`online`, `pagehide`, `beforeunload`, `visibilitychange`) to class instance properties and detaching them in `destroy()`.
- Purged all legacy repository URLs, copyright notices, and author handles across `package.json`, `LICENSE`, `eslint.config.mjs`, issue templates, and storybook files, standardizing exclusively on `abeta.dev`.

## [0.11.0] - 2026-09-15

### Added
- Dedicated standalone subpaths for heavy peer dependencies: `@abeta.dev/react-libs/charts`, `@abeta.dev/react-libs/command`, `@abeta.dev/react-libs/drawer`, `@abeta.dev/react-libs/carousel`, `@abeta.dev/react-libs/calendar`, `@abeta.dev/react-libs/date-picker`, and `@abeta.dev/react-libs/form`.
- Colorblind-compliant Okabe-Ito data visualization palette for `--chart-1` through `--chart-5` in light and dark modes.
- Global WCAG 2.3.3 reduced motion compliance media query in `src/styles/theme.css` resetting animation and transition durations.
- Interactive keyboard navigation on `DataTable` clickable rows supporting keyboard row activation.
- Expanded visual and keyboard accessibility smoke regression test suite in `src/__tests__/visual-smoke.test.tsx`.

### Changed
- Expanded automated test suite from 1,048 to 1,255 passing tests across 133 test suites (100% pass rate).
- Elevated test coverage across analytics subsystem (`engine.ts`, `queue.ts`, `session.ts`, `dom-tracker.ts`, and adapters) to over 90%.

### Fixed
- Fixed `Slider` component prop spreading under strict `"exactOptionalPropertyTypes": true` by conditionally passing `onValueChange` and `aria-readonly`.
- Fixed static type narrowing in `useAnalytics` test suite by leveraging standard `renderHook` from `@testing-library/react`.
- Added formula injection sanitization (CWE-1236) in `export-utils.ts` and path traversal mitigation (CWE-22) in `blob-storage.ts`.

## [0.10.0] - 2026-09-15

### Changed
- Elevated core repository positioning to Enterprise B2B Design System & Application Engine for React 19 (vendor portals, compliance workflows, audit telemetry, and offline PWAs).
- Deepened 20 component test suites across overlays, forms, navigation, feedback, and mobile PWA, expanding test suite from 890 to 1,048 passing unit tests (85.08% line coverage, 75.59% branch coverage).
- Untracked built distribution files from Git version control, restored `.gitignore` exclusion, and verified `prepare` and `prepack` lifecycle hooks for clean npm distribution.

### Added
- Automated visual and layout smoke regression test suite asserting visual tokens, dark mode container scoping, and responsive mobile navigation.
- Package script `test:visual` and integrated CI Visual & Layout Smoke Regression Gate in GitHub Actions.

### Fixed
- Hardened `useOfflineQueue` with automated sync failure recovery and retry count checks, preventing unhandled mutation rejections from deadlocking the offline sync queue.
- Added defensive parameter sanitization across all 18+ generic and Indian statutory form validators (`validateEmail`, `validatePhone`, `validateGSTIN`, `validatePAN`, etc.) to safeguard against `null`, `undefined`, and non-string inputs.
- Hardened `DataTable` pagination calculations with defensive page size clamping (`Math.max(1, pageSize)`), eliminating potential infinite page calculation loops.
- Validated URL schemes in `PdfViewer` print handler to reject unsafe URI schemes (such as `javascript:` execution).
- Resolved WCAG 2.1 AA contrast ratio failure for `--destructive` semantic color tokens in light mode by deepening crimson hue to `#dc2626` (contrast >= 4.5:1).
- Restored keyboard focus visibility rings on interactive elements in `SkillTagCloud` and `NavigationMenu`.
- Added uncontrolled input state support to `SearchField` and `AsyncSelect` components.
- Rebuilt `calendar.test.tsx` and expanded `pdf-viewer.test.tsx` interaction test suites, lifting `pdf-viewer.tsx` test coverage from 30% to 95.31%.

## [0.9.0] - 2026-09-15

### Added
- Dedicated standalone subpath `@abeta.dev/react-libs/data-table` (`DataTable`) isolating `@tanstack/react-table` for data-heavy pages.
- Pre-configured CSS cascade layer ordering preset in `src/styles/theme.css` (`@layer reset, base, react-libs, components, utilities, overrides;`).
- Complete Storybook coverage across 100% of UI components (29 new story files for feedback, mobile PWA, and complex data-display primitives).
- Enterprise full-application integration recipe (`docs/recipes/full-app-integration.md`) covering React 19 / Next.js 15, multi-brand theming, and composite workflows.
- Continuous automated visual regression testing architecture guide (`docs/recipes/visual-regression-testing.md`) with Playwright snapshot runner and Chromatic CI review gates.

## [0.8.0] - 2026-09-14

### Added
- Bilingual form validation system (`ValidationLanguage = 'en' | 'hi'`) with Hindi localized message dictionaries (`VALIDATION_MESSAGES_HI`, `VALIDATION_MESSAGES_IN_HI`).
- Generic form validators: `cleanPhoneNumber`, `isValidEmail`, `isValidPhone`, `validatePassword`, `validatePositiveNumber`, `validateDateRange`, `validateTimeRange`, and `validateRequired`.
- India WhatsApp utilities: `generateWhatsAppUrl`, `generateWhatsAppAppUrl`, `openWhatsApp`, and template interpolator `formatWhatsAppTemplate`.
- Cross-platform runtime detection and device interaction helpers: `isIOS`, `isAndroid`, `isMobile`, `isStandalone`, `platformName`, `hasTouch`, `triggerHaptic`, and `nativeShare`.
- Mobile and PWA hooks: `usePlatform`, `usePWAInstall`, and `useOfflineQueue` (IndexedDB + localStorage mutation queue with retry limits and automatic online flush).
- Mobile and PWA components: `InstallPwaBanner`, `AppSplashScreen`, and `MobileBottomNav`.

## [0.7.0] - 2026-09-13

### Changed
- Adopted `"exactOptionalPropertyTypes": true` across the entire codebase (`tsconfig.json`) per ADR 0007, resolving all 28 type discrepancies across headless wrappers, DOM fetch calls, and internal interface definitions.
- Expanded ESLint scope to cover 100% of repository assets (including tests, stories, and build scripts) with zero warnings (`eslint . --max-warnings 0`).
- Documented 5 standalone primitive subpaths (`@abeta.dev/react-libs/button`, `@abeta.dev/react-libs/dialog`, `@abeta.dev/react-libs/card`, `@abeta.dev/react-libs/badge`, `@abeta.dev/react-libs/input`) in the README subpath matrix and clarified modern ESM tree-shaking boundaries.
- Streamlined Vitest runner concurrency in `vitest.config.ts`.
- Cleaned up redundant regex escape characters in `scripts/docs-match-tree.mjs` and `scripts/inventory-symbols.mjs`.

### Fixed
- Fixed unescaped regular expressions and unused imports across build and truth-gate scripts (`scripts/build-css.mjs`, `scripts/docs-match-tree.mjs`, `scripts/inventory-symbols.mjs`).
- Resolved Storybook accessibility issues in tabs and hover-card stories.
- Updated ADR 0007 status to "Adopted" with domain resolutions.

## [0.6.1] - 2026-09-13

### Fixed
- Eliminated duplicate `'use client'` directives in source files (`Button`, `Dialog`, `Input`) ensuring single-directive banners across ESM and CJS bundles.
- Resolved initial render state tearing in `AnalyticsProvider` by synchronously initializing `initAnalytics` in `useState` lazy initializer with zero render-time ref mutations for full React 19 compiler compliance.
- Replaced unsafe `any` casting in test DOMMatrix polyfill (`src/test/setup.ts`) to satisfy strict ESLint rules (`--max-warnings 0`).
- Exported `Sonner` component alias from `@abeta.dev/react-libs` root barrel to guarantee 100% symbol parity with `README.md`.

### Security
- Hardened `scripts/verify-release-version.mjs` to match strictly against topmost `CHANGELOG.md` release to prevent historical version rollback bypasses.
- Hardened `scripts/check-exports.mjs` to assert leading `export` keywords, blocking commented-out exports from passing verification.
- Enforced non-zero CI exit on test failures in `scripts/generate-performance-report.mjs` so benchmark runners cannot swallow errors.
- Expanded `scripts/verify-directives.mjs` to inspect all 20 client entries and 6 server entries across both ESM (`.js`) and CJS (`.cjs`) outputs, asserting at most one directive on Line 1 and zero leaks in server modules.
- Hardened `scripts/inventory-symbols.mjs` and `scripts/docs-match-tree.mjs` with an automated `verifyReadmeComponents()` gate cross-referencing all 71 documented components in `README.md` against the exported AST symbol tree.
- Synchronized `.github/workflows/publish.yml` with the complete 13-step CI quality and truth gate suite prior to package distribution.

### Changed
- Tightened per-component bundle size budgets in `scripts/check-bundle-size.mjs` (`button`: 8 KB, `dialog`: 15 KB, `card`: 8 KB, `badge`: 6 KB, `input`: 6 KB) and introduced a dedicated budget for `@abeta.dev/react-libs/analytics/react` (35 KB raw, 10 KB gzip).

## [0.6.0] - 2026-09-11

### Added
- Dedicated client subpaths `@abeta.dev/react-libs/button`, `@abeta.dev/react-libs/dialog`, `@abeta.dev/react-libs/card`, `@abeta.dev/react-libs/badge`, `@abeta.dev/react-libs/input` (`Button`, `Dialog`, `Card`, `Badge`, `Input`) for fine-grained per-component tree-shaking with dual ESM/CJS exports and TypeScript definitions.
- Automated per-entry bundle size verification budgets in `scripts/check-bundle-size.mjs` ensuring component subpaths remain under strict budgets (`dist/button.js` <= 15 KB raw, measured 2.55 KB raw).
- Dedicated client subpath `@abeta.dev/react-libs/analytics/react` (`AnalyticsProvider`, `useAnalytics`, `TrackArea`, `PageViewTracker`) with explicit `'use client'` directive boundary.
- Pure headless domain isolation for `@abeta.dev/react-libs/analytics` with zero React hooks, zero client directives, and full server runtime safety.

### Changed
- Isolated `window.history.pushState` and `window.history.replaceState` monkey-patching in `AnalyticsEngine` behind explicit opt-in (`patchHistory: true`, defaults to `false`) with full method restoration and event listener cleanup upon `destroy()`.
- Configured Storybook a11y parameters to `a11y: { test: 'error' }` in `.storybook/preview.ts` to block on accessibility violations.
- Documented `src/components/ui/__tests__/accessibility.test.tsx` (automated `axe-core` suite) as the blocking CI gate for accessibility compliance.
- Expanded `src/__tests__/ssr-smoke.test.tsx` to systematically verify server-side rendering and module directive boundaries across all `package.json` `exports` entries.
- Streamlined Vitest runner concurrency (`maxWorkers: 2`) and removed redundant `prestorybook` test execution.

### Fixed
- Migrated all hardcoded slate and indigo color classes in `AmountSummaryCard` to semantic design tokens (`text-muted-foreground`, `text-primary`, `border-border`, `bg-card`, `bg-destructive`).
- Stabilized `AnalyticsProvider` configuration equality: adapter comparison by name and stable `onError` callback reference to eliminate recreation churn.
- Eliminated state updates during render in `AnalyticsProvider` to prevent React render loops and cascading updates.
- Documented `SidebarProvider` SSR hydration contract requiring `defaultOpen` to read server cookies to prevent client hydration mismatch.

## [0.1.0] - 2026-09-09
Initial public release.

### Added
- 50+ accessible Tailwind UI components (buttons, dialogs, dropdowns, forms, layout, data display)
- Modern DataTable built on TanStack Table with filtering, pagination, and column controls
- Dual packaging: ESM and CJS builds with TypeScript .d.ts declarations
- Dedicated pure subpath `@abeta.dev/react-libs/utils` for domain-neutral utilities
- Dedicated subpaths for `@abeta.dev/react-libs/india` (pure domain tax/compliance/locations) and `@abeta.dev/react-libs/india/react` (interactive AmountSummaryCardIndia component)
- Pluggable client analytics library (`@abeta.dev/react-libs/analytics`) with console, Google Analytics, HTTP, and Mixpanel adapters
- Standalone Tailwind CSS stylesheet exported via `./style.css`
- PDF viewer component (`@abeta.dev/react-libs/pdf`) with optional peer dependencies
- Toast notification system (`@abeta.dev/react-libs/hooks/use-toast`)

### Known limitations
- Root index bundle is ~425 KB raw due to complete UI primitive inclusion; subpath imports should be preferred for lean bundles
- PDF viewer requires optional peer dependencies (react-pdf, pdfjs-dist) to be installed separately by consumers
- Analytics engine persists offline events in browser localStorage which is limited by browser storage quotas
