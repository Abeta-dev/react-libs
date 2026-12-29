# Migration Guide

This guide documents architectural evolutions, modular package adoption, and version-by-version upgrade steps across the `@abeta.dev/*` React ecosystem (`@abeta.dev/core`, `@abeta.dev/ui`, `@abeta.dev/india`, `@abeta.dev/talent`, `@abeta.dev/auth`, `@abeta.dev/analytics`, `@abeta.dev/push`, `@abeta.dev/mcp`, and legacy `@abeta.dev/react-libs`).

---

## Migrating from `@abeta.dev/react-libs` to Modular Packages

`@abeta.dev/react-libs` is deprecated in favor of six domain-scoped modular packages. This architectural evolution dramatically reduces consumer bundle footprint and dependency bloat by allowing applications to install only the domain slices they require.

> [!NOTE]
> **100% Backward Compatible**: All legacy export paths from `@abeta.dev/react-libs` (including root exports and subpaths like `@abeta.dev/react-libs/button`, `@abeta.dev/react-libs/india`, `@abeta.dev/react-libs/auth`, etc.) remain fully operational and non-breaking for existing applications.

### Package Mapping Table

| Domain / Area | Legacy Import (`@abeta.dev/react-libs`) | New Modular Package |
| :--- | :--- | :--- |
| **Core UI Components** | `import { Button, Card, Dialog } from "@abeta.dev/react-libs"` | `import { Button, Card, Dialog } from "@abeta.dev/ui"` |
| **Standalone UI Subpaths** | `import { Button } from "@abeta.dev/react-libs/button"` | `import { Button } from "@abeta.dev/ui/button"` |
| **Tailwind v4 Theme Tokens** | `@import "@abeta.dev/react-libs/theme.css";` | `@import "@abeta.dev/ui/theme.css";` |
| **Precompiled Zero-Tailwind CSS** | `import "@abeta.dev/react-libs/style.css";` | `import "@abeta.dev/ui/style.css";` |
| **Isolated PDF Viewer** | `import { PdfViewer } from "@abeta.dev/react-libs/pdf"` | `import { PdfViewer } from "@abeta.dev/ui/pdf"` |
| **Imperative Toast Hook** | `import { useToast, toast } from "@abeta.dev/react-libs/hooks/use-toast"` | `import { useToast, toast } from "@abeta.dev/ui/hooks/use-toast"` |
| **India Statutory Validation** | `import { validateGSTIN, validatePAN } from "@abeta.dev/react-libs/india"` | `import { validateGSTIN, validatePAN } from "@abeta.dev/india"` |
| **India React Components** | `import { AmountSummaryCardIndia, UpiQrCard } from "@abeta.dev/react-libs/india/react"` | `import { AmountSummaryCardIndia, UpiQrCard } from "@abeta.dev/india/react"` |
| **Talent & Verification** | `import { ProofOfWorkCertificate, CheckpointRunner } from "@abeta.dev/react-libs"` | `import { ProofOfWorkCertificate, CheckpointRunner } from "@abeta.dev/talent"` |
| **Authentication & Roles** | `import { useAuth, AuthProvider } from "@abeta.dev/react-libs/auth"` | `import { useAuth, AuthProvider } from "@abeta.dev/auth"` |
| **Behavioral Analytics (Core & React)** | `import { initAnalytics } from "@abeta.dev/react-libs/analytics"` | `import { initAnalytics } from "@abeta.dev/analytics"` (`./react` for hooks) |

---

## Upgrading to v0.43.0

Consent-by-default analytics, OAuth PKCE/state & error-handling hardening, `PipelineKanban` accessibility unification, and strict `0.x` minor-capped peer ranges (PRs `#125`–`#126`):

1. **`@abeta.dev/analytics` & `@abeta.dev/analytics/react` (`consentRequired` Defaults to `true` — Breaking Default Change):**
   - `AnalyticsEngine` and `AnalyticsProvider` now default `consentRequired` to `true`. Nothing is queued, identified, or written to storage, and no DOM or page capture starts until `setConsent(true)` is called.
   - Pass `consentStorageKey` on `AnalyticsConfig` / `AnalyticsProvider` to persist the user's opt-in across visits (`localStorage`); pass `consentRequired: false` only for strictly necessary first-party or server-side pipelines that do not require user consent.
   - Consent restored at startup runs `onInit` and `setConsent(true)` on adapters (including dynamically added ones) before recording the landing `page_view`; revoking consent removes stored anonymous/session IDs and rotates the in-memory page ID; `logout()` resets adapters even after revoke; and legacy `@abeta.dev/react-libs/analytics` session, adapters, and `TrackArea` now re-export the `@abeta.dev/analytics` implementations directly.
2. **`@abeta.dev/auth` (`OAuthButtonGroup` State Store, `consumeStoredOAuthData` & Error Contained Handling):**
   - `OAuthButtonGroup` now stores pending sign-ins in the canonical `createOAuthStateStore` (one `sessionStorage` record, `abeta:oauth-button-group`, keyed by CSRF state with 10-minute expiry, constant-time compare, one-shot consumption, and in-memory fallback when storage is blocked) and cleans up legacy `0.42.0` `abeta_oauth_*` keys.
   - Use exported `consumeStoredOAuthData(state)` (`clearStoredOAuthData`, `ConsumedOAuthData`) on your OAuth callback to atomically consume `{ codeVerifier, provider }` once.
   - Sign-in failures in `OAuthButtonGroup` render an inline `role="alert"` message or invoke `onError(error, provider)` instead of throwing unhandled rejections, while `OAuthButton`'s in-flight lock covers async PKCE generation; `AuthCard` wires `onError` cleanly so only one alert displays.
3. **`@abeta.dev/ui` & `@abeta.dev/talent` (`PipelineKanban` Accessibility & Single-Source Re-Export):**
   - `PipelineKanban` cards are interactive (`role="button"`, focusable, Enter/Space) only when `onCardClick` is provided; the Add button meets `44×44px` on mobile (`< sm`), text uses passing-contrast semantic tokens (`text-muted-foreground`, `border`, `card`, `muted`, `secondary`, `abeta-accent-hover`, `primary`, `success`/`warning`/`destructive`/`info`), card titles are paragraphs rather than headings inside `role="button"`, and focus rings preserve forced-colors outlines.
   - `@abeta.dev/talent` now re-exports `PipelineKanban` from `@abeta.dev/ui/pipeline-kanban`; if using per-leaf Tailwind CSS v4 `@source` scanning, include `@source "../node_modules/@abeta.dev/ui/dist/leaves/pipeline-kanban";` alongside `@source "../node_modules/@abeta.dev/talent/dist";`.
4. **Lockstep `0.x` Peer Caps (`>=0.43.0 <0.44.0`) & Full Package Coverage:**
   - All internal `@abeta.dev/*` peer and dependency ranges now cap at the next `0.x` minor (`>=0.43.0 <0.44.0`), enforced exactly by `scripts/verify-release-version.mjs`, and Vitest coverage now measures every `packages/*/src` source file directly.

---

## Upgrading to v0.42.0

Security, privacy-default, and correctness release across `@abeta.dev/analytics`, `@abeta.dev/india`, `@abeta.dev/ui`, `@abeta.dev/talent`, `@abeta.dev/core`, and `@abeta.dev/mcp` (PRs `#115`–`#123`):

1. **`@abeta.dev/analytics` (GA4 Consent Mode v2 Default `"denied"` — Breaking Default Change):**
   - `loadGtagScript` no longer emits `gtag("consent", "default", { analytics_storage: "granted" })` before user opt-in. All consent signals now default to `"denied"`.
   - Apps that already pass `consentGranted: true` after opt-in keep the same effective consent; apps that omitted `consentGranted` now load GA4 in denied mode until you pass `consentGranted: true` (or call `GoogleAnalyticsAdapter.setConsent(true)` / `AnalyticsEngine.setConsent(true)`). Deduplicated `loadGtagScript` calls upgrade consent idempotently when `consentGranted: true` or `includeAdConsent: true` is later supplied.
2. **`@abeta.dev/india` (Intra-State Per-Head GST Rounding & Strict UPI Amount/VPA Validation — Breaking Default Change):**
   - **Per-head intra-state GST rounding (`#119`):** `calculateGstTdsPaise`, `calculateGSTSplit`, `calculateGstByStateBigInt`, and `AmountSummaryCardIndia` now compute CGST and SGST separately at half the GST rate and round each head independently so `cgst === sgst` (e.g., taxable ₹100.06 at 18% yields ₹9.01 + ₹9.01 instead of ₹9.00 + ₹9.01; inclusive amounts adjust the base so `base + tax === gross`). Matches `go-fintech-india` and updated golden vector `gst-by-state-02`.
   - **Strict UPI amount & VPA validation (`#118`):** `generateUpiPayUri` now validates `upiId` via `validateUpiId` and throws a range error when `amount` is `<= 0`, sub-paisa (`< 0.01`), or exceeds safe decimal bounds instead of silently dropping `am` into an open-amount QR. Omit `amount` (`undefined`) when intentionally requesting an open-amount UPI URI. `UpiQrCard` now renders an accessible invalid-amount alert when `amount <= 0` instead of an open-amount QR or infinite loading state.
3. **`@abeta.dev/ui` & `@abeta.dev/talent` (`ImageViewer` Safe URLs, `ProofOfWorkCertificate` `verified={false}` Default & Tree-Shakeable Root Barrel):**
   - **`ImageViewer` URL sanitization (`#120`):** String `file` sources are checked before reaching `<img src>` or the Download `<a href>`. Safe `http(s)` URLs (`safeImageUrl`), same-origin relative paths, same-origin `blob:` URLs, and base64 raster `data:image/...` URLs are allowed; `javascript:`, `vbscript:`, SVG/`data:` URLs, protocol-relative `//host` URLs, credentials, backslashes, and control characters render `"Unsupported image URL."`.
   - **`ProofOfWorkCertificate` default `verified={false}` (`#122`):** In both `@abeta.dev/ui` and `@abeta.dev/talent`, `ProofOfWorkCertificate` no longer hardcodes a green `"Verified On-Chain / Browser Hash"` check or `"Verifiable Credential"` header by default. Pass `verified={true}` (and optional `verifiedLabel`) only after your backend has verified the certificate; otherwise a neutral `"Not independently verified"` note is rendered, and a missing issue date renders `"—"` instead of `"Verified"`.
   - **Tree-shakeable root barrel (`#115`):** `import { Button } from "@abeta.dev/ui"` now tree-shakes via `/* @__PURE__ */` annotations and `Object.assign(..., { displayName })` folding (reducing single-component imports such as `Button` from ~255 KB to ~8 KB minified, guarded by `npm run check:size`). Per-leaf imports (`@abeta.dev/ui/button`, `@abeta.dev/ui/card`) remain recommended so consumers need zero optional peers.
4. **Lockstep `@abeta.dev/*` Peer Floors (`>=0.42.0 <1.0.0`) & `@abeta.dev/core` / `@abeta.dev/mcp` Fixes:**
   - All internal `@abeta.dev/*` `dependencies`, `peerDependencies`, and `devDependencies` ranges across `@abeta.dev/ui`, `@abeta.dev/india`, and `@abeta.dev/talent` are raised in lockstep to `>=0.42.0 <1.0.0` (`scripts/verify-release-version.mjs` enforces lockstep internal peer floors).
   - `@abeta.dev/core` (`formatMinorCurrency`) pins `minimumFractionDigits: 0` in compact notation (fixing Node 22 ICU `$0.0` formatting), and `@abeta.dev/mcp` (`loadBundledKnowledge`) searches only package-relative locations instead of falling back to `<cwd>/public/registry.json`.

---

## Upgrading to v0.41.0

100% backward-compatible minor release adding **GA4 Consent Mode v2 & zero-dependency `FirebaseAnalyticsAdapter`** in `@abeta.dev/analytics`, **FCM HTTP v1 WebPush envelope parsing & `go-app-kit` parity** in `@abeta.dev/push/sw`, and **dwell focus recovery, Unicode caret trigger, & Kosovo fallback hardening** in `@abeta.dev/core` (PR #112):

1. **`@abeta.dev/analytics` & `@abeta.dev/analytics/react` (GA4 Consent Mode v2, `loadGtagScript`, `FirebaseAnalyticsAdapter` & `AnalyticsEngineLike`):**
   - **GA4 Consent Mode v2 & `loadGtagScript`:** `GoogleAnalyticsAdapter` pushes native JS `arguments` objects onto `window.dataLayer` per the `gtag.js` specification, adds `setConsent(granted)` (`gtag("consent", "update", ...)` with optional `consentMode`, `includeAdConsent`, `waitForUpdateMs`, `adsDataRedaction`, and `urlPassthrough`), sanitizes `event.metadata` while protecting configured `send_to` from metadata spoofing, splits `identify` into `user_id` + `user_properties` calls, and clears tracked user properties on `reset()`. Load `gtag.js` safely with consent-gated, SSR-safe `loadGtagScript(measurementId, { consentGranted })` and `isValidGtagMeasurementId`.
   - **Zero-Dependency `FirebaseAnalyticsAdapter`:** Inject your existing `firebase/analytics` SDK functions via `new FirebaseAnalyticsAdapter({ analytics, logEvent, setUserId, setUserProperties, setAnalyticsCollectionEnabled })` (`FirebaseAnalyticsLike`) so non-Firebase apps ship zero Firebase bytes. Includes hardened `sanitizeGa4EventName` / `sanitizeGa4Params` (throwing-getter / `toJSON` / nullish-record safe, 25-key per-call / 200-key reset tracking caps).
   - **Engine Consent Sync & Cross-Entrypoint Structural Types:** `AnalyticsEngine.setConsent(granted)` propagates to all adapters via `adapter.setConsent?.(granted)` (blocking post-destroy activation) and `addAdapter()` lazily synchronizes explicit consent state to newly registered adapters. `AnalyticsProviderProps.engine` and `AnalyticsContextValue.engine` now accept structural `AnalyticsEngineLike` (exported from both `@abeta.dev/analytics` and `@abeta.dev/analytics/react`), eliminating type casts when passing `new AnalyticsEngine(...)` across separate `.d.ts` entrypoints.
2. **`@abeta.dev/push/sw` (Dual Flat W3C + FCM HTTP v1 Envelope Parser & Template Parity):**
   - `parsePushPayload(event, options?)` is now exported from `@abeta.dev/push/sw` and synced across `templates/sw.js` and `templates/firebase-messaging-sw.js`, normalizing both flat W3C WebPush JSON and FCM HTTP v1 WebPush JSON envelopes (`notification.*`, `webpush.notification.*`, `webpush.fcm_options.link`, `fcmOptions.link`, `data.*`, `data.v`, numeric/string `badgeCount`, blank titles, and flat body-only JSON payloads) with fail-closed raster-asset, `clickPath`, action, and `options.defaultClickPath` sanitization.
   - **Action for Static Template Consumers:** Re-copy `node_modules/@abeta.dev/push/templates/sw.js` or `templates/firebase-messaging-sw.js` into `public/` if you host static SW templates and deliver FCM HTTP v1 WebPush envelopes.
3. **`@abeta.dev/core` (Dwell Focus Recovery, Unicode Caret Triggers & Minimal-ICU Kosovo Fallback):**
   - `useDwellReadObserver` and `createDwellTracker` refresh focus state via fail-closed `document.hasFocus()` on `visibilitychange` and `pageshow` (clearing overrides when `targetDocument` is `null`) so background-tab mounts and bfcache restores never permanently suppress read receipts.
   - `findTriggerAtCaret` matches full Unicode whitespace (`/\s/`, including NBSP `\u00A0`, EM space `\u2003`, ideographic space `\u3000`, and narrow NBSP `\u202F`) while preserving URL and email rejection.
   - `getCountryName` and `listIsoCountries` guarantee `"Kosovo"` fallback for `"XK"` under minimal-ICU, missing `Intl.DisplayNames`, or invalid/whitespace locales without crashing or evicting valid cached locale formatters.

---

## Upgrading to v0.40.0

100% backward-compatible minor release introducing **field observability primitives** in `@abeta.dev/analytics`, **cross-tab bus + hardened raster-asset security** in `@abeta.dev/push`, **full Vitest + `axe-core` coverage & externalized `ProofOfWorkCertificate`** in `@abeta.dev/talent`, and **consumer ergonomics & accessibility hardening** across `@abeta.dev/core`, `@abeta.dev/ui`, `@abeta.dev/auth`, `@abeta.dev/india`, and `@abeta.dev/mcp` (PRs #107, #108, #109, #110):

1. **Field Observability Primitives (`@abeta.dev/analytics` & `@abeta.dev/analytics/react`):**
   - **Consent Gating:** Adopt `createConsentController({ storageKey, respectDoNotTrack })` (honoring DNT & Global Privacy Control) or configure `consentRequired: true`, `initialConsent`, and `respectDoNotTrack` directly on `AnalyticsConfig`. Zero storage writes, DOM mutations, adapter `onInit` calls, or queue flushes occur prior to opt-in, and revoking consent via `engine.setConsent(false)` clears buffered memory and offline storage queues immediately (`AnalyticsQueue.clear()`). Use `engine.hasConsent()`, `engine.setConsent(granted)`, and `engine.subscribeConsent(listener)`, plus reactive `consentGranted` / `hasConsent()` / `setConsent()` on `useAnalytics()` (with a referentially stable frozen no-op fallback outside `AnalyticsProvider` and during SSR).
   - **Typed Event Taxonomy:** Define frozen canonical `snake_case` catalogs (`<= 40` chars, prototype-pollution & duplicate-value safe) via `defineAnalyticsTaxonomy(...)` and dispatch with best-effort non-throwing `createTypedTracker(sink)`.
   - **Zero-Dependency Core Web Vitals & Error Reporting:** Measure real-user LCP/INP/CLS/FCP/TTFB with `observeWebVitals(createWebVitalsAnalyticsReporter({ track }))` (also compatible with Next.js `useReportWebVitals`) and forward scrubbed React Error Boundary exceptions via `createErrorBoundaryReporter({ track }, { area })`.
   - **W3C Trace Context Correlation:** Generate and parse distributed trace headers across browser and server runtimes using `createTraceparent()`, `parseTraceparent(header)`, and `createObservabilityHeaders()` (`traceparent` + sanitized US-ASCII `x-request-id`) aligned with `Abeta-dev/go-libs` and `Abeta-dev/cloud-native-observability`. See [`docs/recipes/frontend-observability-and-nextjs-architecture.md`](./docs/recipes/frontend-observability-and-nextjs-architecture.md) and [`examples/nextjs-app-router`](./examples/nextjs-app-router/README.md).
2. **`@abeta.dev/talent` Peer Range Update & Externalized `ProofOfWorkCertificate`:**
   - `@abeta.dev/talent` now externalizes `ProofOfWorkCertificate` directly over `@abeta.dev/ui/proof-of-work-certificate` (eliminating bundled duplication and inheriting semantic tokens + `copyTextSafe`) and requires `@abeta.dev/ui >=0.39.0 <1.0.0`.
   - **Tailwind CSS v4 Vite / Next.js Action:** If you use per-leaf `@source` scanning with `ProofOfWorkCertificate` from `@abeta.dev/talent`, add `@source "../node_modules/@abeta.dev/ui/dist/leaves/proof-of-work-certificate";` alongside `@source "../node_modules/@abeta.dev/talent/dist";`.
   - `packages/talent` is now fully wired into monorepo Vitest discovery and V8 coverage with component + `axe-core` tests across all 8 talent components.
3. **`@abeta.dev/push` Cross-Tab Bus, `localStorage` Fallback & Raster-Only SW Security:**
   - `createTabLeaderElection` (`TabLeaderElectionHandle`) adds typed `post` / `onMessage` cross-tab messaging (plus `close()` alias) cleanly separated from internal leader frames, and falls back automatically to `localStorage` `storage` events (including SSE fan-out in `startLeaderElectedSseStream`) when `BroadcastChannel` is unavailable.
   - `startAuthenticatedSseStream` enforces strictly case-insensitive `text/event-stream` `Content-Type` validation whenever a response includes a `Content-Type` header (rejecting HTML/JSON `200` fallbacks cleanly).
   - **Security Hardening (PR #110):** `attachWebPushHandlers`, copyable `templates/sw.js` & `templates/firebase-messaging-sw.js`, and `FcmPushAdapter.onForegroundMessage` enforce raster-only notification asset URLs (`iconUrl`, `badgeUrl`, `imageUrl`) — rejecting `.svg`/`.svgz` (including multi-encoded, trailing-dot, encoded-delimiter, matrix-parameter, and whitespace-padded forms), root `/` HTML paths, `..` traversal, userinfo (`@`), port `:0`, malformed `%XX`, and control/format chars, omitting unsafe fallbacks, and stripping unsanitized `clickPath`/`actions` from foreground relays. Re-copy `templates/sw.js` or `templates/firebase-messaging-sw.js` into `public/` if you host static templates.
4. **Consumer Ergonomics & Security Hardening (`@abeta.dev/core`, `@abeta.dev/ui`, `@abeta.dev/auth`, `@abeta.dev/india`, `@abeta.dev/mcp`):**
   - **`@abeta.dev/core`:** Opt-in `preserveCycles` on `normalizeDecodedDates`, `allowNonInteger` on `formatScaled` (plus Unicode NBSP normalization in `parseNonNeg`), `EXTENDED_ISO_COUNTRY_CODES` & `includeKosovo` (`IsoCountryOptions`), `quoteSignedNumbers` across CSV/TSV sanitizers, `allowSubdomains` / `allowNonDefaultPort` + dot-hostname rejection on `safeOAuthRedirectUrl`, `initialIndex: -1` unengaged state + dialog/widget-guarded global `window` `Enter` `onSelect` on `useTableKeyboardNav`, and Meta Messenger detection in `detectInAppWebView`.
   - **`@abeta.dev/ui`:** `InfoTip` optional `portal?: boolean` (edge-flipping, `12px` hover bridge, rAF scroll/resize tracking, `window` capture `Escape` coordination), polymorphic `as` landmark support on `Card` & `StandardCard`, `DataSheet` `"accent"` row tone, mobile `< sm` pinned-cell & RTL popover fixes, independent `enableCopy` / `enableDensityToggle` toolbar flags + empty-toolbar collapse, `ChipGroup` `legendNode` / `srOnlyLegend`, `PdfCanvasViewer` / `PdfViewer` `isLoadingEngine?: boolean`, `Input` empty/whitespace/array adornment normalization, `CountdownUndoToast` & `Toast` `min-w-0` flex safety, and forced-colors-safe `focus-visible:outline-2 focus-visible:outline-transparent` outlines across interactive leaves.
   - **`@abeta.dev/auth`, `@abeta.dev/india` & `@abeta.dev/mcp`:** Idempotent `< 1e10` ms/s cutoff in `parseImpersonationClaim` / `isImpersonationExpired` and bracket/paren-aware Tailwind v4 `className` merging on `ImpersonationBanner`; `{ space?: boolean }` on `formatInrCompact` with scientific-notation exponent safety; and finite numeric bounds + `http:`/`https:` scheme validation in `@abeta.dev/mcp`.

---

## Upgrading to v0.39.1

100% backward-compatible security, hydration, and Vite 7/8 hardening patch release on top of `v0.39.0`:

1. **Vite 5 / 6 / 7 / 8 Type & Multi-Environment Hardening (`@abeta.dev/core/vite`):**
   - `abetaVitePlugin()` widens `AbetaVitePlugin` / `ViteUserConfigInputLike` / `ViteEnvironmentOptionsLike` / `VitePluginHookContext` for clean strict `exactOptionalPropertyTypes` and `defineConfig` typing across Vite 5, 6, 7, and 8, chains Rollup `onLog` alongside `onwarn`, and hooks `configEnvironment` for Vite 6–8 SSR / multi-environment builds.
2. **Dual-App Same-Origin Push Isolation & Fail-Closed Security (`@abeta.dev/push` & `@abeta.dev/push/sw`):**
   - IndexedDB push metadata keys are automatically partitioned per scope (`device:${scopePath}` with root-only legacy `'device'` fallback) and preserve subpath BFF `apiBaseUrl` (`https://app.example.com/api/admin` or `/api/admin`) with fail-closed behavior on invalid or disallowed explicit `apiBaseUrl`/`apiOrigin`.
   - Root `/` Service Workers sharing an origin with a subpath app can set `excludeScopePaths: ["/admin/"]` in `attachWebPushHandlers(...)` (or `self.ABETA_PUSH_EXCLUDE_SCOPES = ["/admin/"]` / `self.ABETA_PUSH_INCLUDE_UNCONTROLLED = false` in `templates/sw.js` & `templates/firebase-messaging-sw.js`) so public notifications never touch `/admin/*` tabs.
   - `VapidPushAdapter` & `FcmPushAdapter` freeze relative `'./sw.js'` / `'./'` URLs and scopes at construction time against SPA `history.pushState` drift, `PushClient` serializes IndexedDB persist/clear operations to prevent post-logout metadata resurrection, and SW message/origin checks fail closed on non-SW `event.source`, `blob:`/userinfo URLs, and sentinel `'sw'` device IDs.
3. **Zero-Mismatch React 19 Hydration & Strict `SidebarProvider` Types (`@abeta.dev/ui`):**
   - `SidebarProvider` always initializes from `defaultOpen` during SSR/hydration and syncs `document.cookie` inside `useEffect` (pass server-read cookie state into `defaultOpen` in Next.js SSR layouts to avoid post-hydration shift), enforces RFC 6265bis (`__Host-`, `__Secure-`) prefix invariants fail-closed, adds `| undefined` on `defaultOpen`/`open`/`onOpenChange` for `exactOptionalPropertyTypes: true`, and uses `Symbol.for(...)` shared contexts across `SidebarContext`, `ToastContext`, and `TooltipProvider`.
4. **Vercel Multi-Zones & Reverse-Proxy Guidance:**
   - See the updated [Vite 5/6/7/8 & Dual-App Architecture Recipe](./docs/recipes/vite-and-dual-app-architecture.md) for `skipTrailingSlashRedirect: true` alongside `/admin` → `/admin/` redirects, Vite `dist/` root Multi-Zones rewrites, and same-origin HttpOnly + CSRF cookie sharing.

---

## Upgrading to v0.39.0

100% additive and backward-compatible minor release delivering **100% `@abeta.dev/ui` leaf export parity (`132` standalone per-leaf micro-bundles / `99` zero-dep leaves)** and **first-class Vite 5/6/7/8 + Next.js App Router dual-stack support** from one universal set of packages (zero `next/*` runtime dependencies, zero `-vite`/`-next` forks):

1. **100% Leaf Export Parity (`@abeta.dev/ui` — 132 Per-Leaf Micro-Bundles / 99 Zero-Dep Leaves):**
   - Every non-deprecated public UI component now ships as its own standalone `@abeta.dev/ui/<leaf>` export inside an isolated `dist/leaves/<leaf>/` directory (including all 8 remaining Base UI overlays `./alert-dialog`, `./context-menu`, `./dropdown-menu`, `./hover-card`, `./menubar`, `./navigation-menu`, `./scroll-area`, `./sidebar`, isolated `./input-otp`, `./resizable`, `./sonner`, and 40 newly extracted zero-dep leaves).
   - **How to benefit:** Switch root barrel imports (`import { Button, Sidebar } from "@abeta.dev/ui"`) to per-leaf imports (`@abeta.dev/ui/button`, `@abeta.dev/ui/sidebar`) and per-leaf Tailwind CSS v4 `@source "../node_modules/@abeta.dev/ui/dist/leaves/<leaf>";` directives so public pages install only the peers they use and emit minimal JS and CSS.
2. **Zero-Dependency Vite 5/6/7/8 Plugin (`@abeta.dev/core/vite`):**
   - Add `abetaVitePlugin()` (`enforce: "post"`) to `vite.config.ts` alongside `@tailwindcss/vite` and `@vitejs/plugin-react` to silence benign `'use client'` `MODULE_LEVEL_DIRECTIVE` notices across both Vite 5–7 (Rollup `build.rollupOptions.onwarn`) and Vite 8 (Rolldown `build.rolldownOptions.onLog`) with zero `rollupOptions`/`rolldownOptions` conflict warnings.
3. **Same-Origin Dual-Portal Isolation (Public Next.js `/` + Internal Vite `/admin/`):**
   - **Scoped Sidebar Cookies (`@abeta.dev/ui/sidebar`):** Pass `cookieName="admin_sidebar_state"` and `cookiePath="/admin"` to `<SidebarProvider>` (RFC 6265 validated; automatic `; Secure` over HTTPS; React 19 StrictMode-pure writes).
   - **Subpath Web Push SW (`@abeta.dev/push` & `@abeta.dev/push/sw`):** Serving `/admin/sw.js` automatically infers `scope: "/admin/"`, uses exact-scope lookup so a root `/` SW never shadows `/admin/`, and isolates foreground messages, receipt/rotation relays, and `notificationclick` tab focus strictly to `/admin/*` tabs.
   - **Localhost Vite Dev PDF Worker (`@abeta.dev/ui/pdf` & `./pdf-canvas`):** `isSafePdfWorkerSrc()` now accepts loopback HTTP (`http://localhost`, `127.0.0.1`, `[::1]`) so `new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString()` works out of the box in Vite dev servers while keeping production fail-closed.
   - **AST Browser `process` Safety & Stable SPA Analytics:** All compiled bundles across root + 7 browser packages are CI AST-verified to contain `0` unguarded `process` accesses (`OAuthButtonGroup` uses null-safe `isDevRuntime()`), and `PageViewTracker` uses cycle-safe canonical metadata serialization with effect-synced refs.
   - See the complete [Vite 5/6/7/8 & Dual-App Architecture Recipe](./docs/recipes/vite-and-dual-app-architecture.md) and live Storybook guide (**Foundations & Docs → Vite & Next.js Dual-Stack Guide**).

---

## Upgrading to v0.38.0

100% API-compatible architectural release eliminating the final 13 `@radix-ui/react-*` packages across `@abeta.dev/ui`, `@abeta.dev/talent`, and starter templates (`0` Radix packages remain) and achieving zero runtime and zero `import type` cycles across all production source files:

1. **Single Optional `@base-ui/react` Peer Replaces 12 Radix Packages:**
   - `Dialog`, `Sheet`, `AlertDialog`, `Popover`, `Tooltip`, `HoverCard`, `DropdownMenu`, `ContextMenu`, `Menubar`, `NavigationMenu`, `Select`, `ScrollArea`, and `Slider` now run on a single optional peer `@base-ui/react` (`>=1.0.0 <2.0.0`) instead of 12 separate `@radix-ui/react-*` packages.
   - All existing `asChild` triggers, `data-state="open"|"closed"` selectors, and single-argument `onOpenChange(open)` / `onValueChange(value)` callbacks continue to work identically, while consumers can also adopt Base UI's native `render` prop directly.
   - Replace `@radix-ui/react-*` packages in your app's `package.json` with `@base-ui/react@^1.10.0` (only needed if you import overlay/menu/select/scroll-area/slider leaves or the `@abeta.dev/ui` root barrel).
2. **Zero-Dependency Native `Toast` (`@abeta.dev/ui/toast`):**
   - `ToastProvider`, `ToastViewport`, `Toast`, `ToastTitle`, `ToastDescription`, `ToastAction`, and `ToastClose` are now zero-dependency native primitives (`59` zero-dependency leaf subpaths total — zero `@radix-ui/*` and zero `@base-ui/react` required).
3. **`@abeta.dev/talent` & `@abeta.dev/ui/drawer`:**
   - `@abeta.dev/talent` replaces `@radix-ui/react-dialog` with `@base-ui/react` (`>=1.0.0 <2.0.0`) in `peerDependencies`.
   - `@abeta.dev/ui/drawer` emits clean `vaul`-only `.d.ts` declarations with zero `@radix-ui/react-dialog` imports.
4. **`@abeta.dev/core` & `@abeta.dev/analytics` (Zero Import Cycles):**
   - Extracted internal type-only declarations into `offline-queue-types.ts` and `error-watchdog-types.ts` with 100% identical public type re-exports — zero runtime or public API changes.

---

## Upgrading to v0.37.0

100% additive and backward-compatible minor release focusing on production push-logout sequencing, Service Worker Window-client relay, multi-tenant SSE stream isolation & reconnect reconciliation, blocked IndexedDB sign-out store clearing, resilient media passthrough, and cross-tab session-hint ergonomics:

1. **`@abeta.dev/core` & `@abeta.dev/core/media`:**
   - Added optional `clearOpenStoresOnBlocked?: Record<string, readonly string[]>` to `createSignOutStateWiper` (`SignOutStateWiperOptions`) so blocked or timed-out `indexedDB.deleteDatabase` calls fall back cleanly to opening the DB, clearing matching object stores in a `'readwrite'` transaction, closing the handle, and reporting `"cleared_open_stores"` + `clearedStores` without throwing.
   - Exported `isCompressibleRasterMime(mime)` and added opt-in `passthroughOnDecodeError?: boolean` to `compressImageBlob` (`CompressImageOptions`) so non-compressible/animated/mobile-raw raster types (`image/heic`, `image/heif`, `image/gif`, `image/avif`) or decode errors return the original blob (`reencoded: false`) while keeping SVG/XML/HTML XSS checks, `maxInputBytes`, decompression-bomb limits, and `AbortSignal` fail-closed.
2. **`@abeta.dev/auth/core` & `@abeta.dev/auth`:**
   - Enhanced `createSessionHint().subscribe(listener, options?)` to pass `{ source: "local" | "storage" }` (`SessionHintChangeMeta`) as the second callback argument and accept `{ crossTabOnly?: boolean }` (`SessionHintSubscribeOptions`), eliminating same-tab double-`logout()` re-entrancy while staying 100% compatible with existing 0-arg / 1-arg subscribers and `useSyncExternalStore`.
3. **`@abeta.dev/push`, `@abeta.dev/push/sw` & `@abeta.dev/push/react`:**
   - Added `PushClient.preLogoutUnsubscribe(options?)` (and `useWebPush().preLogoutUnsubscribe`) to revoke active push devices via authenticated `DELETE /api/v1/push/devices/:deviceId` BEFORE auth tokens are cleared, then clear local browser subscriptions and `abeta_push_meta` IndexedDB (`clearPushDeviceMeta`) safely without throwing; pair with `pushClient.bindAuthLogout(authClient, { localOnly: true })` so post-logout auth transitions clean local state without firing guaranteed-`401` server `DELETE` calls.
   - Extended `PushDeviceMeta` (`persistPushDeviceMeta` / `readPushDeviceMeta`) with optional non-secret `vapidPublicKey` and `apiOrigin`, and updated `attachWebPushHandlers` + `templates/sw.js` to relay `ABETA_PUSH_RECEIPT` and `ABETA_PUSH_SUBSCRIPTION_ROTATED` messages to open Window clients (auto-flushed by `PushClient`) while falling back to IndexedDB `apiOrigin` + `vapidPublicKey` when no Window client is open.
   - Added optional `channelScope?: string` to `createTabLeaderElection`, `startLeaderElectedSseStream`, `useNotificationInbox`, and `NotificationBellInbox` for multi-tenant/multi-user BroadcastChannel + leader-lease isolation, and `onReconnect?: () => void` + automatic silent REST delta reconciliation (`reconcileOnReconnect`, default `true`) on SSE reconnects.
4. **`@abeta.dev/ui` & `@abeta.dev/talent`:**
   - All 74 standalone UI micro-bundles (58 zero-Radix leaves, including `./error-state` and 13 new native primitive leaves) now emit into isolated `dist/leaves/<leaf>/` directories for scoped Tailwind CSS v4 `@source`, and `RangeSlider` adds optional `minGap` and `summary` props.
   - Replaced 14 core HTML/state `@radix-ui/react-*` packages (`slot`, `separator`, `label`, `aspect-ratio`, `progress`, `avatar`, `switch`, `checkbox`, `toggle`, `toggle-group`, `collapsible`, `accordion`, `tabs`, `radio-group`) with zero-dependency, 100% API-compatible native implementations while retaining the 13 remaining overlay/scroll/slider Radix optional peers; expanded zero-Radix leaves from 38 to 58 and removed `@radix-ui/react-slot` from `@abeta.dev/talent` (now requiring only `@radix-ui/react-dialog`).

---

## Upgrading to v0.36.0

100% additive and backward-compatible minor release expanding `@abeta.dev/ui` to **60 standalone UI micro-bundles (37 zero-Radix leaves)**, launching universal `@abeta.dev/core/media`, and shipping pure runtime stores, dual-transport networking, inline Markdown/template/timeline/dwell utilities, SSR-safe media/scroll hooks, OAuth state/session hints, and route activity pings:

1. **`@abeta.dev/ui` (60 Standalone Leaf Micro-Bundles / 37 Zero-Radix Leaves):**
   - Added five zero-Radix data & input leaf subpaths (`./country-picker`, `./percentage-split-editor`, `./async-combobox`, `./delta-pill`, `./sparkline`) and five zero-Radix content & layout leaf subpaths (`./device-frame`, `./markdown-inline`, `./link-preview-card`, `./composer-command-menu`, `./section-anchor-bar`), each verified with `axe-core`, SSR smoke, and `tsc --skipLibCheck false` with zero `@radix-ui/*` packages installed.
2. **`@abeta.dev/core` (`./media`, Cache-Epoch/Session Stores, Dual-Transport & Slot Uploader, Text/Timeline/Dwell/Country Utilities & 4 SSR-Safe Hooks):**
   - Launched zero-dependency universal `@abeta.dev/core/media` (`compressImageBlob`, `createImageCompressWorkerHandler`, `readJpegExifOrientation`, `shouldFallbackWebpToPng`, `computeTargetDimensions`, `getExifOrientationTransform`, and pure ThumbHash codecs `rgbaToThumbHash` / `thumbHashToDataUrl` / `encodeThumbHashBase64` / `decodeThumbHashBase64`).
   - Added pure RSC/Node-safe `parseCacheEpochHeader` / `createLiveCacheInvalidator`, `createApiVersionStore`, `createSignOutStateWiper`, `createScopedHeaderStore`, `createDualTransportClient` / `uploadBlobToSlot`, `parseSafeMarkdown`, `extractTemplateVariables` / `interpolateTemplate` / `findTriggerAtCaret` / `resolvePillNavigationKey`, `reconcileTimeline`, `createDwellTracker`, `ISO_COUNTRY_CODES` / `getCountryName` / `listIsoCountries`, `extractFirstSafeUrl`, and `trimTrailingUrlPunctuation`.
   - Added SSR-hydration-safe `@abeta.dev/core/hooks` (`useSignedUrlCache`, `useLinkPreviewExtractor`, `useDwellReadObserver`, `useReverseScrollAnchor`), transparently re-exported via `@abeta.dev/ui/hooks`.
3. **`@abeta.dev/auth` & `@abeta.dev/analytics`:**
   - Added pure TypeScript zero-React `createOAuthStateStore` and `createSessionHint` to `@abeta.dev/auth/core` & `@abeta.dev/auth`.
   - Added `'use client'` `useThrottledRoutePing` to `@abeta.dev/analytics/react` with query/hash PII stripping, LRU throttling, and hidden-tab gating.

---

## Upgrading to v0.35.0

100% additive and backward-compatible minor release shipping enterprise parity upgrades across `@abeta.dev/core`, `@abeta.dev/ui`, `@abeta.dev/auth`, `@abeta.dev/push`, `@abeta.dev/india`, `@abeta.dev/analytics`, and `@abeta.dev/talent`:

1. **`@abeta.dev/ui` (50 Standalone Leaf Micro-Bundles / 27 Zero-Radix Leaves & WCAG AA Token Hardening):**
   - Added zero-Radix leaf subpaths `@abeta.dev/ui/app-splash-screen` (`AppSplashScreen`) and `@abeta.dev/ui/range-slider` (`RangeSlider` discrete stop-array dual-thumb slider) and decoupled `./empty-state`, `./error-boundary`, `./install-pwa-banner`, and `./network-status-banner` from `@radix-ui/react-slot` via shared `buttonVariants` (`27` zero-Radix leaves verified with `tsc --skipLibCheck false`).
   - Upgraded `@abeta.dev/ui/data-sheet` with `defaultVisibility` / `defaultVisible`, ResizeObserver `fillWidth`, `excludeFromExport` + CWE-1236-safe `footerExport` + selection-scoped toolbar Export/Copy, `isRowSelectable`, Shift+Click / Shift+Space range selection, `sortValue`, async states (`loading`, `skeletonRows`, `error`, `onRetry`, `empty`, `toolbarLeft`, `rowClassName`), full-row `getRowTone` compositing, and enhanced `Editable*Cell` primitives (`saving`, `error`, `commitMode`, `EditableMediaUrlCell`, `EditableCodeCell`).
   - Hardened `CountdownUndoToast` (`expiresAtMs` SSR-safe deadline stability & `isUndoing` backpressure), `InstallPwaBanner` (i18n `labels`, TTL snooze, compact variant), `NetworkStatusBanner` (`connectionQuality`, state-aware `dismissible`, semantic tokens), `PdfCanvasViewer` (`pdfjs-dist` 5.0–5.3 `canvasContext` fix, live-updated `labels.unsafeUrlMessage`, sandboxed options hardening), `tokens-base.css` semantic shadow/color compatibility, `--color-abeta-accent-hover` WCAG AA hover surface isolation, and `prefers-reduced-motion` `.animate-spin` preservation (`2.5s` calm rotation).
2. **`@abeta.dev/core` (Offline-Queue FSM, Ephemeral Blobs, Strict Money/URL/Date/Clock Helpers & Chunk Recovery):**
   - Enhanced `createOfflineRetryQueue` and `useOfflineQueue` with opt-in `retainFailed` FSM (`queued | sending | failed`, `retryItem`, `discardItem`, `onItemFailed`), capped exponential backoff (`computeOfflineBackoffMs`, wake timer), in-flight discard tombstones, and multi-scope isolation (`scope`, `clearScope`, `clearAll`, `listAll`), paired with session-only `createEphemeralBlobRegistry`.
   - Added pure universal validators (`@abeta.dev/core` / `./utils`), `toMinorStrict`, adaptive `formatUnitCost`, recursive Map traversal + `invalidDateValue` on `normalizeDecodedDates`, `deadbandMs` on `createServerClockOffsetTracker`, `safeImageUrl`, `safeOAuthRedirectUrl`, opt-in global window shortcuts on `useTableKeyboardNav`, and hardened `createChunkRecoveryHandler` / `importWithRetry` / `lazyWithRetry` with offline guards, `window.name` / in-memory fallbacks, and `hangOnReload`.
3. **`@abeta.dev/auth` (Zero-React Core PKCE, Zero-Radix Impersonation Banner Leaf & `AuthRefreshError`):**
   - Re-exported `generateOAuthState`, `generateCodeVerifier`, `generateCodeChallenge` (RFC 7636 §4.1 validated), and `isValidRedirectUrl` from `@abeta.dev/auth/core`, added zero-Radix `@abeta.dev/auth/impersonation-banner` (plus `showActor?: boolean`), and exported `AuthRefreshError` so `AuthClient.refresh()` invalidates sessions only on terminal `401`/`403` errors.
4. **`@abeta.dev/push` (Authenticated SSE Streaming, 401 Refresh Retry, Heartbeat Watchdog & Leader Election):**
   - Exported `startAuthenticatedSseStream`, `createSseParser`, `parseSseBlock`, `clampSseRetryMs`, `createTabLeaderElection`, and `startLeaderElectedSseStream` from both `@abeta.dev/push` and `@abeta.dev/push/react`, and restored reload-safe `FcmPushAdapter.getExistingSubscription()` token lookup.
5. **`@abeta.dev/india` & `@abeta.dev/analytics`:**
   - Enforced fail-closed `"ErrConflictingDeducteeKind"`, uniform hyphen/underscore/`194R(KIND)` TDS aliases, native `bigint` `formatPaiseInr`, and IST naive ISO parsing in `@abeta.dev/india`, and added `getHeaders` + `formatPayload` hooks to `createRuntimeErrorWatchdog` in `@abeta.dev/analytics`.

---

## Upgrading to v0.34.0

100% additive and backward-compatible minor release hardening cross-entry TypeScript `.d.ts` compatibility and `pdfjs-dist` v4/v5/v6 interoperability across `@abeta.dev/ui/pdf-canvas`, `@abeta.dev/push`, and `@abeta.dev/auth`:

1. **`@abeta.dev/ui/pdf-canvas` (`pdfjs-dist` v4/v5/v6 zero-cast & zero-Radix compatibility):** `PdfJsLike` (with optional `version`) and `PdfJsPageProxy` now use structural method signatures (`PdfJsDocumentInitParameters`, `PdfJsRenderParams`), `usePdfCanvasRender` omits `canvasContext` and skips upfront `canvas.getContext("2d")` on `pdfjs-dist` v5/v6 (preserving pdf.js `alpha: false` / `willReadFrequently` attributes and v6 worker rendering) while passing `{ canvas, canvasContext, viewport }` on v4 / unversioned mocks, and `pdf-controls.tsx` no longer pulls `@radix-ui/react-slot`. Consumers importing `import * as pdfjsLib from "pdfjs-dist"` (v4, v5, or v6) can pass `pdfjsLib` directly to `<PdfCanvasViewer pdfjsLib={pdfjsLib} />` with zero type casts and zero `@radix-ui/*` packages installed (`21` zero-Radix leaf subpaths total, with zero `.d.ts` or static runtime optional-peer imports on `./pdf-canvas`).
2. **`@abeta.dev/push` (`PushClientLike` & SSR/auth/SSE hardening):** `PushProviderProps.client` and `usePushClient()` now use the structural `PushClientLike` interface (exported from both `@abeta.dev/push` and `@abeta.dev/push/react`; implemented by `PushClient`), eliminating `TS2322` private-property declaration clashes when instantiating `new PushClient(...)` from `@abeta.dev/push` and passing it into `<PushProvider>` from `@abeta.dev/push/react`. `PushClient` also guards `BroadcastChannel` and IndexedDB metadata writes in SSR, wires 0-arg `AuthClient.subscribe()` + `getSnapshot()` in `bindAuthLogout`, serializes `unsubscribe()` behind in-flight `subscribe()`, and hardens SSE reconnect/buffer safety (`MAX_SSE_BUFFER_LENGTH`).
3. **`@abeta.dev/auth` (`AuthClientLike` & `./react` `ImpersonationBanner`):** `AuthClientProviderProps.client`, `useAuthClient()`, and `createAuthenticatedFetch()` now use the structural `AuthClientLike<TUser>` interface (exported from `@abeta.dev/auth/core`, `@abeta.dev/auth/react`, and `@abeta.dev/auth`; implemented by `AuthClient`), eliminating cross-entry `TS2322` clashes between `@abeta.dev/auth/core` and `@abeta.dev/auth/react`. In addition, `ImpersonationBanner` (`ImpersonationBannerProps`, `ImpersonationBannerLabels`, `ImpersonationBannerPlacement`) is now re-exported directly from `@abeta.dev/auth/react` so leaf React consumers do not need the root `@abeta.dev/auth` barrel.
4. **4 new `@abeta.dev/ui` leaf subpaths & cross-package security/CSS hardening:** Added `./mobile-bottom-nav`, `./skeleton`, `./textarea` (zero-Radix), and `./label` (`@radix-ui/react-label` only) bringing `@abeta.dev/ui` to 48 standalone UI micro-bundles (21 zero-Radix leaves), hoisted standalone CSS `@property` rules and switched `tokens-base.css` to `@theme default inline`, and hardened `@abeta.dev/{auth,core,ui,india,analytics}` against open-redirect smuggling, CWE-1236 TSV formulas, PDF print/worker URL spoofing, SVG injection in `UpiQrCard`, and SSR/watchdog/PII leaks.

---

## Upgrading to v0.33.1

100% backward-compatible patch release fixing the npm / GitHub Packages release pipeline check (`publish.yml` + `scripts/verify-release-version.mjs`) for `@abeta.dev/ui`'s `peerDependencies['@abeta.dev/core']` range (`>=0.31.0 <1.0.0`) introduced in `v0.32.0`. All 9 `@abeta.dev/*` packages (`core`, `ui`, `india`, `talent`, `auth`, `analytics`, `push`, `mcp`, and `react-libs`) are published at `0.33.1`. No consumer code changes are required when upgrading from `v0.31.x`–`v0.33.0`.

---

## Upgrading to v0.33.0

100% additive and backward-compatible minor release (superseded on npm by `v0.33.1`).

1. **`@abeta.dev/india` golden vectors & versioned BigInt tax tables (UP-17):** Use `calculateGstAmountBigInt`, `calculateTaxableFromInclusiveBigInt`, `calculateGstByStateBigInt`, `roundToNearestRupeeBigInt`, `calculateTdsWithThresholdBigInt`, `resolveTdsPaymentCode`, `deducteeKindFromPAN`, `getTdsTableForTaxYear`, and `TAX_YEAR_TABLES` for exact BigInt paise math aligned 1:1 with `Abeta-dev/go-fintech-india` (110 byte-identical golden vectors). Bare `"194A"` fails closed (`TDS_SECTION_AMBIGUOUS`); pass explicit `194A(BANK_SENIOR)` (`1020`), `194A(BANK)` (`1021`), or `194A(OTHER)` (`1022`), alongside `194C_IND` (`1023`), `194C_OTH` (`1024`), `194J(DIRECTOR)` (`1028`), and `194R(KIND)` (`1034`). Verification honesty is preserved (`secondary`/`library`/`arithmetic`; never `official`).
2. **`@abeta.dev/core` WebView & external link helpers (UP-18):** Replace custom `window.open` / `location.assign` / UA `.includes(...)` snippets with fail-closed HTTPS-only `externalLinkProps`, `openUrlSameView`, `getExternalBrowserHandoffUrl`, `openExternalBrowserHandoff`, `externalBrowserHandoffLinkProps`, and `isSafeAndroidIntentBreakoutUrl` (re-exported from `@abeta.dev/core`, `@abeta.dev/core/utils`, and `@abeta.dev/ui/utils`). Pass `allowHttp: true` explicitly if plaintext HTTP is needed; `allowedHosts: []` always fails closed.
3. **`@abeta.dev/ui/pdf-canvas` i18n `labels`, iOS 16.7 MP clamp & Vite `?url` worker recipe (UP-19):** Pass `labels?: PdfViewerLabels` to localize every toolbar, pagination, loading, error, region, and canvas ARIA string. `PdfCanvasViewer` now serializes async render cancellations, clamps backing canvases to iOS Safari 4096px / 16.7 MP via `computeClampedCanvasBacking`, calls `page.cleanup()`, and rejects unsafe URLs upfront before `getDocument`. Use `import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url"` in Vite apps for zero-CDN CSP compliance. (Note: `PdfCanvasViewer` renders sandboxed bitmap `<canvas role="img">` without a selectable text layer; use `PdfViewer` or a custom `rendererAdapter` when selectable text is required.)

---

## Upgrading to v0.32.0

Planned packaging, CSS layer, and compatibility hardening release (not yet tagged or published).

1. **`@abeta.dev/ui` optional Radix & widget peers (UP-14).** All 27 `@radix-ui/react-*` packages, `sonner`, `date-fns`, `input-otp`, and `react-resizable-panels` moved from `dependencies` to optional `peerDependencies`, and `@abeta.dev/ui/hooks/use-toast` now emits pure zero-Radix `.d.ts` types.
   - All 21 zero-Radix leaf imports (`./utils`, `./hooks`, `./hooks/use-toast`, `./accessible-tab-bar`, `./badge`, `./card`, `./chip`, `./countdown-undo-toast`, `./data-table`, `./expiry-alert-strip`, `./info-tip`, `./input`, `./mobile-bottom-nav`, `./native-select`, `./pdf-canvas`, `./rag-badge`, `./range-inputs`, `./responsive-dialog`, `./skeleton`, `./table`, `./textarea`) require **zero** `@radix-ui/*` packages and pass `tsc --noEmit --skipLibCheck false`.
   - Consumers importing the `@abeta.dev/ui` root barrel (`.`) in a bundler keep zero heavy optional peers (`recharts`, `cmdk`, `vaul`, `pdfjs-dist`, `@tanstack/react-table`, etc.) but must install the Radix/widget peers referenced by the barrel. See the exact compiled-dist-verified install matrix in [`COMPATIBILITY.md`](./COMPATIBILITY.md).
2. **`@abeta.dev/core` & `@abeta.dev/talent` peer alignment (UP-20, behavioral note).** `@abeta.dev/core` moved to required `peerDependencies` (`>=0.31.0 <1.0.0`) on `@abeta.dev/ui` and `@abeta.dev/talent` so host apps share a single instance (`useFocusTrap` scroll lock, `usePWAInstall`). `@abeta.dev/talent` now imports exclusively from `@abeta.dev/ui` leaf subpaths (`./utils`, `./button`, `./badge`, `./card`, `./dialog`) and declares minimal required peers (`@abeta.dev/core`, `@abeta.dev/ui`, `@radix-ui/react-slot`, `@radix-ui/react-dialog`). npm 7+ and pnpm auto-install non-optional peers; `--legacy-peer-deps`, npm 6, and strict Yarn PnP consumers must list them explicitly. `@abeta.dev/india` widened its optional `@abeta.dev/ui` peer to `>=0.31.0 <1.0.0`.
3. **`@abeta.dev/india` optional `qrcode` peer & dedicated `./upi-qr` leaf (UP-16).** `qrcode` (`^1.5.4`) moved to optional `peerDependencies`, and static `qrcode` bundling is isolated to `@abeta.dev/india/upi-qr`. Importing `{ AmountSummaryCardIndia, LanguageToggle, BilingualTooltip }` from `@abeta.dev/india/react` works in Node ESM, Vite SSR, and esbuild with zero `qrcode` installed; apps rendering `<UpiQrCard />` in Vite/Next.js/Webpack should import from `@abeta.dev/india/upi-qr` (or pass an explicit `qrEngine` prop) and install `qrcode`.
4. **Tailwind CSS v4 `@layer` order in `tokens-base.css` & `theme.css` (UP-15).** Both stylesheets now emit clean Tailwind v4 `@layer theme, base, components, utilities;` (never appending `reset`/`abeta-ui`/`react-libs`/`overrides` after `utilities`), wrap `:root`/`.dark`/`.theme-orange` in `@layer base` so host `@layer base { :root { ... } }` overrides apply cleanly, and place elevation & Radix animation rules in `@layer components` instead of `@layer abeta-ui` (deprecated in `tokens-base.css`, sunset `v1.0.0`) or unlayered CSS. See `examples/host-tokens-oklch.css` and `examples/host-tokens-hex.css`.

---

## Upgrading to v0.31.0

100% additive and backward-compatible minor release for `@abeta.dev/ui/data-sheet` — zero breaking API, CSS, or storage changes.

1. **`createSheetColumns` & `defineSheetColumn` adapter.** Describe columns as `SheetColumn<T, TValue>` (`id` — required for function accessors and display-only columns, `header`, `exportHeader`, `accessor` key or getter, `width`/`minWidth`/`maxWidth`, `align`, `pin: "left"`, `sortable` (opt-in), `hideable`, `render(value, row, sourceIndex)`, `exportValue`, `footer`, `editable`) and pass `createSheetColumns(columns)` (memoise it) to `<DataSheet columns>`. It emits TanStack `ColumnDef[]` plus `DataSheetColumnMeta`; missing, blank, forbidden, reserved, or duplicate ids throw.
2. **Append-on-demand.** `loadMore` + `hasMore` (+ optional controlled `isLoadingMore` and `onLoadMoreError`) render a focus-safe (`aria-disabled`/`aria-busy`, `min-h-11 sm:min-h-9 pointer-coarse:min-h-11`) "Load more rows" button, mark the grid `aria-busy`, announce progress and errors through a persistently mounted polite live region, and fire once from unfiltered `ArrowDown` / `PageDown` / `Ctrl+End` on the last row (ignoring `Shift`/`Alt` modifiers). Localise via `labels.loadMore`, `loadingMore`, `rowsLoaded`, `allRowsLoaded`, `loadMoreError`.
3. **Row tone.** `getRowTone(row, index)` returns `"success" | "warning" | "danger" | "info" | "neutral"`. Each tone pairs an inline-start border style (solid / dashed / double / dotted), opaque `color-mix` desktop pinned surface, and screen-reader text (`labels.rowTone`) on the first non-selection data cell, so it never relies on color alone.
4. **`selection` shorthand.** `selection` (`true` or `{ value, onChange }`) replaces `enableRowSelection` + `rowSelection` + `onRowSelectionChange`; the legacy props still win when both are set.
5. **Versioned prefs + `migrateLegacyPrefs(key, adapter, storage?)`.** Persisted prefs are written as `{ "v": 1, ... }` with unified `[40..2000]` rounded width bounds (`prefs-storage.ts`); unversioned payloads written by `0.29.x`/`0.30.x` keep loading, and future schema versions (`v >= 2`) are preserved untouched (`status: "future"` via `parseSheetPrefsDetailed`). Call `migrateLegacyPrefs` once before mounting to convert a consumer-specific legacy shape (`status`: `migrated` | `upgraded` | `current` | `future` | `none` | `invalid` | `unavailable`).

> [!NOTE]
> Rolling back to `0.30.x` after `0.31.0` has written `{ "v": 1 }` prefs is safe: older readers ignore the extra `v` key.

### Replacing a bespoke DataSheet (consumer notes)

| Bespoke prop | `@abeta.dev/ui/data-sheet` |
| :--- | :--- |
| `SheetColumn<T>[]` | `createSheetColumns(cols)` |
| `loadMore` / `hasMore` | `loadMore` / `hasMore` (+ `isLoadingMore`) |
| row tone / variant | `getRowTone` |
| `storageKey` prefs | `storageKey` (+ `migrateLegacyPrefs` for the old shape) |
| pinned columns, range-copy (TSV), keyboard grid, column picker, density | built in (`pin: "left"`, `Ctrl/Cmd+C`, arrow keys, Columns menu, density toggle) |

---

## Upgrading to v0.30.0

100% additive and backward-compatible minor release across all 9 packages — zero breaking API or CSS changes.

1. **SPA Resilience & In-App WebView Kit (`@abeta.dev/core` & `@abeta.dev/ui/{utils,hooks}`):**
   - Pure RSC/Node-safe utilities added to `@abeta.dev/core` / `@abeta.dev/core/utils` (re-exported from `@abeta.dev/ui/utils`):
     - `isChunkLoadError`, `createChunkRecoveryHandler`, and `importWithRetry` for post-deploy stale dynamic import recovery with injectable storage/reload adapters.
     - `createVersionCacheEvictor` to clear consumer-specified Cache Storage prefixes, storage key prefixes, and optional Service Workers cleanly on `appVersion` bumps.
     - `detectInAppWebView` and `buildAndroidIntentBreakoutUrl` (strict `https:`-only `new URL(...)` validated Android Chrome `intent://` breakout).
     - `normalizeDecodedDates` (recursive immutable cycle-safe & `maxDepth`-bounded `Date`/ISO/timestamp normalizer) and `createServerClockOffsetTracker` (EMA-smoothed HTTP `Date` skew tracker with outlier clamping).
   - SSR-hydration-safe hooks added to `@abeta.dev/core/hooks` (re-exported from `@abeta.dev/ui/hooks`):
     - `lazyWithRetry`, `useConnectionQuality` (`SSR_DEFAULT_CONNECTION_QUALITY`), and `useTableKeyboardNav`.
2. **4 New Zero-Optional-Peer Leaf Primitives (`@abeta.dev/ui`):**
   - Import directly from dedicated leaf subpaths to keep client bundles lean:
     - `@abeta.dev/ui/info-tip` (`InfoTip`)
     - `@abeta.dev/ui/chip` (`Chip`, `ChipGroup`)
     - `@abeta.dev/ui/native-select` (`NativeSelect`)
     - `@abeta.dev/ui/countdown-undo-toast` (`CountdownUndoToast`)
3. **`@abeta.dev/push/react` Full i18n `labels` & Focus-Trapped Inbox Dialog:**
   - Pass optional `labels` props to `PushPermissionBanner`, `NotificationBellInbox`, and `NotificationPreferencesCard` to localize every visible label, iOS install hint, denied-permission guide, and ARIA string.
   - `NotificationBellInbox` now automatically traps `Tab`/`Shift+Tab` inside its popover `role="dialog"`, dismisses on `Escape`, and restores focus to the bell trigger button without adding any runtime dependencies.

---

## Upgrading to v0.29.0

1. **`Button` Opt-In `debounceSec` Default (`1` → `false`) & WCAG 2.2 AA Mobile Hardening:**
   - `Button` now defaults `debounceSec` to `false` so synchronous UI controls (tabs, filter toggles, modal triggers, repeatable actions) respond immediately without an unexpected 1-second cooldown. Async mutation buttons that want post-click double-submit cooldown should opt in explicitly with `debounceSec={1}` (or `debounceSec={true}` for 1s, or any positive number of seconds).
   - Primary, destructive, and secondary `Button` variants now use solid WCAG AA muted disabled tokens (`bg-muted text-muted-foreground border-border`) instead of translucent `opacity-50`; idle buttons omit `aria-busy` (emitting `aria-busy="true"` only while loading); and mobile touch heights are raised (`min-h-10 sm:min-h-9` default, `min-h-10 sm:min-h-8` for `sm`, `min-h-10 min-w-10` for `icon`).
   - `Input` raises mobile height (`h-11 sm:h-9`) and adds optional `unitPrefix` / `unitSuffix` adornments; `DialogContent`, `SheetContent`, `ToastClose`, and `InstallPwaBanner` raise mobile close targets to `min-h-11 min-w-11 sm:min-h-8 sm:min-w-8` and add i18n `closeLabel`.
   - `DataTable` removes the invalid `<tr role="button">` ARIA pattern in favor of accessible cell buttons, relaxes its row generic from `<T extends Record<string, unknown>>` to `<T>`, raises pagination touch targets to `min-h-10 sm:min-h-8`, and adds `labels?: DataTableLabels`.
2. **Deprecation of `@abeta.dev/ui` `ImpersonationBanner` (Sunset `v1.0.0`, Tracked in `deprecations.json`):**
   - `ImpersonationBanner` in `@abeta.dev/ui` is now `@deprecated` (since `v0.29.0`, scheduled removal `v1.0.0`, preserving an `N+2` minimum deprecation window).
   - Migrate imports to `ImpersonationBanner` from `@abeta.dev/auth`, which now supports full `labels?: ImpersonationBannerLabels` i18n overrides, live expiry countdown + single-fire `onExpired`, `blockedMessage` assertive alert strip, `placement?: "top" | "bottom" | "inline"`, and 100% semantic design tokens.
3. **Flagship `<DataSheet>` Subpath (`@abeta.dev/ui/data-sheet`, Optional Peer `@tanstack/react-table`):**
   - Install optional peer `@tanstack/react-table` (`>=8.20.0 <9.0.0`) only when importing `@abeta.dev/ui/data-sheet`. The `@abeta.dev/ui` root barrel remains 100% free of `@tanstack/react-table`.
   - Import `DataSheet`, `SheetGrid`, `SheetToolbar`, `SheetCheckbox`, `useSheetState`, `useSheetKeyboard`, `exportSheetCsv`, `copySheetTsv`, and IME-safe editable cells (`EditableTextCell`, `EditableMoneyCell`, `EditableDateCell`, `EditableUrlCell`, `EditableCodeCell`) directly from `@abeta.dev/ui/data-sheet`.
4. **BigInt-Exact `numericInput`, Multi-Currency Money, IANA Timezone, TSV/Clipboard/Host-Allowlist & `<RangeInputs>`:**
   - Pure RSC/Node-safe utilities added to `@abeta.dev/core` / `@abeta.dev/core/utils` (and re-exported from `@abeta.dev/ui/utils`): `parseNonNeg`, `formatScaled`, `syncRangeText`, `resolveSiblingBound`, `isRangeTextInvalid`, `minorFactor`, `toMinor`, `fromMinor`, `formatMinorCurrency`, `formatUnitCost`, `toISO`, `isoToDateInput`, `dateInputToEndOfDayISO`, `sameTimezone`, `utcHourLocal`, `sanitizeTsvCell`, `buildTsv`, `downloadCsv`, `copyTextSafe`, `safeAllowedHostUrl`, `createDebouncer`, and `createDebouncedCallback`.
   - Import `<RangeInputs>` from `@abeta.dev/ui/range-inputs` (or `@abeta.dev/ui`) for BigInt draft-safe min/max numeric filters with `>= 44px` mobile inputs and WCAG `aria-describedby` live validation.
5. **Component & Hook Upgrades (100% Backward Compatible):**
   - `ResponsiveDialog`: adds `variant?: "modal" | "drawer"`, `titlePrefix`, `titleBadge`, `titleAs`.
   - `AccessibleTabBar`: adds `mobileLayout?: "scroll" | "wrap" | "wrap-all" | "grid-2" | "grid-3"`, automatic `scrollIntoView` on active tab focus/selection, and `controlsPanels?: boolean` (defaults to `Boolean(idPrefix)` to prevent dangling `aria-controls` on standalone filter bars).
   - `EmptyState`: adds `align?: "center" | "left"`, `headingAs`, and custom `action?: ReactNode` slot.
   - `useFocusTrap`: adds ref-counted `lockBodyScroll`, `stopEscapePropagation`, and hidden/inert ancestor checks.
   - `useDebounce` & `useDebouncedCallback`: adds `{ immediateEmpty?: boolean }` option on `useDebounce` and new `useDebouncedCallback` hook.

---

## Upgrading to v0.28.0

1. **New `@abeta.dev/core` Workspace Package:** Pure RSC utilities (`@abeta.dev/core`, `@abeta.dev/core/utils`) and SSR-hydration-safe React 18/19 hooks (`@abeta.dev/core/hooks`) now ship in a zero-Radix, zero-Lucide standalone package. Existing `@abeta.dev/ui/utils` and `@abeta.dev/ui/hooks` imports remain 100% backward compatible via facade re-exports.
2. **Zero-Optional-Peer `@abeta.dev/ui` Root Barrel & 19 New Leaf Subpaths:**
   - Importing `@abeta.dev/ui` root no longer statically imports any optional peer dependency (`canvas-confetti`, `cmdk`, `embla-carousel-react`, `next-themes`, `react-day-picker`, `react-hook-form`, `recharts`, `vaul`, `react-pdf`, `pdfjs-dist`).
   - `Toaster` (`SonnerToaster`) now uses a zero-`next-themes` theme adapter (explicit `theme` prop, optional `themeAdapter`, or automatic post-mount `<html class="dark">` / `data-theme` observation).
   - If you previously imported optional-peer components (`Command`, `Combobox`, `AsyncSelect`, `Drawer`, `Calendar`, `DateRangePicker`, `ChartContainer`, `Carousel`, `Form`, `SuccessMicroInteraction` / `triggerSuccessConfetti`) from the `@abeta.dev/ui` root barrel, switch to their dedicated leaf subpaths: `@abeta.dev/ui/command`, `@abeta.dev/ui/combobox`, `@abeta.dev/ui/async-select`, `@abeta.dev/ui/drawer`, `@abeta.dev/ui/calendar`, `@abeta.dev/ui/date-range-picker`, `@abeta.dev/ui/chart`, `@abeta.dev/ui/carousel`, `@abeta.dev/ui/form`, and `@abeta.dev/ui/confetti`. (Legacy `@abeta.dev/react-libs` root re-exports remain 100% backward compatible.)
   - Standalone leaf subpaths were also added for `./responsive-dialog`, `./accessible-tab-bar`, `./error-boundary`, `./empty-state`, `./rag-badge`, `./switch`, `./tabs`, `./slider`, `./copy-button`, `./install-pwa-banner`, `./network-status-banner`, `./expiry-alert-strip`, `./toast`, `./field`, `./input-group`, and `./pdf-canvas`.
3. **Peer Dependency Hygiene (`lucide-react` & `recharts`):**
   - `lucide-react` (`>=0.450.0`) is now a peer dependency of `@abeta.dev/ui` and `@abeta.dev/talent` instead of a bundled dependency (npm v7+ installs peers automatically; ensure `lucide-react` is in your app's `dependencies`).
   - `recharts` optional peer widened to `>=3.0.0 <4.0.0`, unused `qrcode` and `next-themes` removed from `@abeta.dev/ui`, and optional `pdfjs-dist` (`>=4.0.0`) added.
4. **Collision-Free CSS Token Adapter (`@abeta.dev/ui/tokens-base.css`):**
   - Existing `@import "@abeta.dev/ui/theme.css";` consumers see zero breaking changes (plus new `--success`, `--warning`, `--info` semantic tokens).
   - Apps with their own Tailwind v4 `--color-accent`, `--font-sans`, `--font-display`, or `--color-chart-*` design tokens can import `@abeta.dev/ui/tokens-base.css` instead of `theme.css` to bind `--abeta-*` alias variables with zero token collisions.
   - `SheetContent`, `Toast`, and `CommandDialog` now use semantic surface tokens (`bg-background`, `bg-popover`, `bg-success`, `bg-warning`, `bg-info`, `bg-destructive`) instead of hardcoded white/slate classes.
5. **React 19 / Vite SSR Hydration-Safe Hooks:**
   - `useLocalStorage`, `usePWAInstall`, `usePlatform`, and `useOfflineQueue` now return deterministic server-matching initial snapshots and sync browser state inside post-mount `useEffect` hooks (zero `hydrateRoot` mismatches).
   - Call `initPwaInstallCapture()` in your client entry module (`src/main.tsx`) before React mounts to avoid missing early `beforeinstallprompt` events; `usePWAInstall` also detects iPadOS (`MacIntel` with touch points).
6. **CSP-Safe Sandboxed PDF Viewer (`@abeta.dev/ui/pdf` & `@abeta.dev/ui/pdf-canvas`):**
   - `PdfViewer` no longer loads a worker script from `https://unpkg.com/...`. Pass a local bundled `workerSrc` (e.g. `import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url"`) or a custom `rendererAdapter`.
   - `sandboxed` defaults to `true` (`enableScripting: false`, `isEvalSupported: false`, `disableAutoFetch: true`, `disableRange: true`, `disableStream: true`, `enableXfa: false`, `useSystemFonts: false`, `withCredentials: false`, plus safe-URL sanitization on `cMapUrl`, `standardFontDataUrl`, `wasmUrl`, `iccUrl`, and `docBaseUrl`).
   - For consumers migrating off `react-pdf`, import `PdfCanvasViewer` from `@abeta.dev/ui/pdf-canvas` directly with `pdfjs-dist` v4/v5/v6.
7. **`@abeta.dev/india` ISO/IEC 7064 Mod-36 GSTIN Checksum & FY 2026-27 Paise Engine:**
   - `validateGSTIN` now verifies the 15th-character ISO/IEC 7064 Mod-36 check digit by default (`computeGSTINCheckDigit` / `isValidGSTINChecksum`). If legacy test fixtures contain synthetic check digits, update them to real Mod-36 GSTINs (e.g. `27AADCA1234D1ZB`) or pass `{ verifyChecksum: false }` explicitly.
   - Use `calculateGstTdsPaise(...)` for exact BigInt integer-paise FY 2026-27 GST, TDS (`194J`, `194J_TECH`, `194C`, `194C_IND`, `194H`, `194R`, Sec 206AA 20% missing-PAN floor), and Section 194R ₹20,000 FY cumulative barter/benefit calculations.

---

## Upgrading to v0.27.0

1. **Zero Breaking Changes:** Drop-in minor release across all 8 `@abeta.dev/*` packages (`0.26.0` -> `0.27.0`).
2. **Feature Flags & RFC 8693 Impersonation (`@abeta.dev/auth`):**
   - Pure RSC/Node-safe `@abeta.dev/auth/core`: import `isFeatureEnabled`, `normalizeFeatureFlagMap`, `parseImpersonationClaim` (fail-closed `read_only` default), and `isImpersonationExpired` (plus `FeatureFlagDecision`, `FeatureFlagMap`, `ImpersonationClaim`, `ImpersonationMode`).
   - React bindings (`@abeta.dev/auth/react` & `@abeta.dev/auth`): wrap subtrees in `FeatureFlagProvider` (static map or abort-safe async `fetcher`) and consume via `useFeatureFlags()` / `useFeatureFlag(flagKey, fallback)`.
   - Accessible UI (`@abeta.dev/auth` & `@abeta.dev/react-libs/auth`): guard feature surfaces with `FeatureDisabledGuard` and render non-dismissible impersonation warnings with `ImpersonationBanner` (`role="region"`, `>= 44px` End Session button, semantic Tailwind v4 tokens).
3. **Timezone-Safe IST Date & Exact-Paise INR Helpers (`@abeta.dev/india` & `@abeta.dev/react-libs/india`):**
   - Pure RSC/Node-safe helpers with zero React/DOM dependencies: `todayIST`, `formatISTDate` (`en-IN` / `hi-IN`), `rupeesToPaise`, `paiseToRupees`, `formatPaiseInr` (exact Indian `3-2-2` integer grouping), `formatInrCompact`, `CASH_80G_LIMIT_PAISE` (`200_000`), `isCashDonationOver80GCap`, and `resolveIncomeTaxActLabel` (`2026-04-01` IST cutoff).

---

## Upgrading to v0.26.0

1. **Zero Breaking Changes:** Drop-in minor release across all 8 `@abeta.dev/*` packages (`0.25.0` -> `0.26.0`).
2. **New `@abeta.dev/push` Scoped Package:** Install `@abeta.dev/push` for zero-dependency W3C Web Push (VAPID RFC 8291/8292), isolated optional `@abeta.dev/push/fcm` Firebase Cloud Messaging Web adapter, `@abeta.dev/push/sw` Service Worker runtime (`attachWebPushHandlers` + copyable `templates/sw.js`), and WCAG 2.2 AA `@abeta.dev/push/react` components (`PushProvider`, `useWebPush`, `useNotificationInbox` with SSE, `PushPermissionBanner` with iOS Add-to-Home-Screen guide, `NotificationPreferencesCard`, `NotificationBellInbox`).
3. **1:1 Backend & Mobile Parity:** `@abeta.dev/push` connects out-of-the-box to `Abeta-dev/sdui-bff@v0.6.0` (`/api/v1/push/*`, `/api/v1/notifications/*`, `/api/v1/notifications/stream`) and `Abeta-dev/go-app-kit@v0.11.0`. See [`docs/push-notifications-architecture.md`](./docs/push-notifications-architecture.md).

---

## Upgrading to v0.25.0

1. **Zero Breaking Changes:** Drop-in minor release across all 7 `@abeta.dev/*` packages (`0.24.0` -> `0.25.0`).
2. **Bounded RFC 4180 CSV Import (`@abeta.dev/ui/utils` & `@abeta.dev/react-libs/utils`):** Import `parseCsv` and `normalizeCsvHeader` for RSC/Node-safe CSV ingestion with UTF-8 BOM stripping, NFC header normalization, O(N) slice scanning, `maxBytes` (5 MiB), `maxRows` (25,000), and `maxColumns` (1,000) DoS caps, prototype-pollution key filtering, and O(1) column alias mapping.
3. **Deterministic RAG & Expiry Helpers + UI Primitives:** Import `normalizeRagTone` and `evaluateExpiryItem` from `@abeta.dev/ui/utils`, paired with WCAG 2.2 AA `RagBadge` and `ExpiryAlertStrip` (`React.forwardRef`, `role="progressbar"`, polite `sr-only` urgent summary, deterministic `now` SSR support, and `labels` i18n overrides) from `@abeta.dev/ui` or `@abeta.dev/react-libs`.
4. **`AccessibleTabBar` Selected Badge Contrast Fix:** Active tab badges now emit `data-slot="tab-badge"` and `data-active="true" | "false"` and use `bg-current/15 text-current` when selected so badges remain WCAG AA legible on custom dark active tab styles automatically.

---

## Upgrading to v0.24.0

1. **Zero Breaking Changes:** Drop-in minor release across all 7 `@abeta.dev/*` packages (`0.23.2` -> `0.24.0`).
2. **Zero-CVE Built-In `.xlsx` Export:** `xlsx` is no longer required as an optional peer dependency. Both `@abeta.dev/ui/utils` (`buildXlsxBlob` / `buildXlsxBytes`) and legacy `@abeta.dev/react-libs` (`exportData(..., "xlsx")`) now generate OOXML `.xlsx` archives natively in pure TypeScript with hardened CWE-1236 protection. You may safely remove `xlsx` from your application's `package.json` if it was only installed for `exportData`.
3. **Expanded RSC-Safe `@abeta.dev/ui/utils`:** Import `safeHttpUrl`, `escapeHtml`, `sanitizeSpreadsheetValue`, `csvSafeCell`, `buildCsv`, `buildXlsxBlob`, `extractErrorMessage`, `buildQueryString`, `parseContentDispositionFilename`, and headless `createOfflineRetryQueue` safely in React Server Components, Node.js, or Edge runtimes.
4. **Lightweight `@abeta.dev/ui/hooks` Subpath:** Import pure hooks (`useFocusTrap`, `useKeyedAsyncResource`, `useMutationAction`, `useOfflineQueue`, `usePWAInstall`, `useClickBackpressure`, `useDebounce`, `useLocalStorage`, `useIsMobile`, `usePlatform`) directly from `@abeta.dev/ui/hooks` with zero Radix UI, Recharts, or Lucide dependencies.
5. **New Accessible UI Primitives & Watchdog Hardening:** Adopt `AccessibleTabBar` + `getTabPanelProps`, `ResponsiveDialog`, `ErrorBoundary` `variant="panel" | "inline"` + `PanelErrorBoundary`, upgraded `useOfflineQueue` (`SyncOutcome`, `dedupeKey`, `maxItems`, `storageError`), and hardened `createRuntimeErrorWatchdog` (`maxFreezeDriftMs`, `isEnabled`, `sanitizeText`, `beforeSend`, `ignoredStatuses`, `apiLoopDetection`).

---

## Upgrading to v0.23.2

1. **Zero Breaking Changes:** Drop-in patch release across all 7 `@abeta.dev/*` packages (`0.23.1` -> `0.23.2`).
2. **Smaller `@abeta.dev/india/react` Bundles:** `AmountSummaryCardIndia` and `UpiQrCard` now import from `@abeta.dev/ui/card`, `@abeta.dev/ui/badge`, and `@abeta.dev/ui/utils` instead of the full `@abeta.dev/ui` barrel, improving tree-shaking automatically with no consumer import changes required.
3. **Deterministic Builds & Strict Changelog Guardrails:** Multi-entry `tsup` builds in `analytics`, `india`, and `mcp` now clean `dist/` synchronously before concurrent builds, and CI enforces dated non-empty changelogs across root and all 6 workspace packages on every release.

---

## Upgrading to v0.23.1

1. **Zero Breaking Changes:** Drop-in patch release across all 7 `@abeta.dev/*` packages (`0.23.0` -> `0.23.1`).
2. **Offline `@abeta.dev/mcp@0.23.1` Expanded RAG Bundle:** Running `npx -y @abeta.dev/mcp@latest` offline now bundles the full `112`-chunk `rag-chunks.jsonl` (including verified `public/llms-full.txt` TypeScript recipes for `useFocusTrap`, `printHtmlDocument`, `NetworkStatusBanner`, `NetworkRetryState`, `createRuntimeErrorWatchdog`, `decodeJwtPayload`, and `createPermissionEvaluator`) alongside `context-graph.json` (`807` nodes, `883` edges) and `registry.json` (`7` packages).

---

## Upgrading to v0.23.0

1. **Zero Breaking Changes:** Drop-in minor release across all 7 `@abeta.dev/*` packages (`0.22.1` -> `0.23.0`).
2. **New `@abeta.dev/ui` Accessibility, Print & Offline Resilience Primitives:** Import `useFocusTrap`, `printHtmlDocument` (`buildPrintDocumentHtml`, `escapeHtml`), `NetworkStatusBanner`, and `NetworkRetryState` directly from `@abeta.dev/ui`.
3. **New `@abeta.dev/analytics` Runtime Error Watchdog:** Use `createRuntimeErrorWatchdog(config)` from `@abeta.dev/analytics` (universal / zero React) for burst-throttled `window.onerror`, `unhandledrejection`, `recordApiError`, and optional main-thread freeze detection with `sendBeacon`/`fetch` batching.
4. **New `@abeta.dev/auth/core` JWT & RBAC Helpers:** Import `decodeJwtPayload`, `isTokenExpired`, `getTokenSecondsRemaining`, and `createPermissionEvaluator` (`PermissionPolicy`, `PermissionEvaluator`) from `@abeta.dev/auth/core` (zero React) or `@abeta.dev/auth`.

---

## Upgrading to v0.22.1

1. **Zero Breaking Changes:** Drop-in patch release across all 7 `@abeta.dev/*` packages (`0.22.0` -> `0.22.1`).
2. **Offline `@abeta.dev/mcp` Grounding & RAG Upgrade:** Running `npx -y @abeta.dev/mcp@latest` offline now bundles the updated `context-graph.json` (`789` nodes, `858` edges, `groundingOrder` metadata) and `110` pre-chunked RAG records including `docs/architecture.md`, `docs/flows.md`, and `docs/patterns.md`.

---

## Upgrading to v0.22.0

1. **Adopt Standalone `@abeta.dev/analytics`:** Replace `@abeta.dev/react-libs/analytics` and `@abeta.dev/react-libs/analytics/react` with `@abeta.dev/analytics` and `@abeta.dev/analytics/react` (legacy subpaths remain backward-compatible until `v1.0.0`, tracked in `deprecations.json`).
2. **Connect AI Tools & RAG via `@abeta.dev/mcp`:** Register `npx -y @abeta.dev/mcp` in Cursor, Claude Desktop, or Windsurf for zero-setup symbol lookup, RSC boundary checking, RAG search, and JSON-LD context graph traversal.
3. **Optional `MatchScoreGauge` Custom Thresholds:** Pass `thresholds={{ aPlus: 90, a: 80, b: 60 }}` if your product uses custom scoring bands (defaults remain `85 / 70 / 50`).
4. **Semantic Tokens in `@abeta.dev/auth`:** Auth forms now inherit `--primary` and `--ring` CSS tokens directly from `@abeta.dev/ui/theme.css` (zero breaking prop changes).

### Migration Steps

1. **Install the required scoped package(s)**:
   ```bash
   # Install only what your app uses:
   npm install @abeta.dev/ui
   npm install @abeta.dev/india
   npm install @abeta.dev/talent
   npm install @abeta.dev/auth
   ```

2. **Configure styling once** (Tailwind v4 or zero-Tailwind precompiled CSS):
   ```css
   /* Option A — Tailwind CSS v4 (app/globals.css or src/index.css) */
   @import "tailwindcss";
   @import "@abeta.dev/ui/theme.css";
   @source "../node_modules/@abeta.dev/ui";
   @source "../node_modules/@abeta.dev/india";
   ```
   ```tsx
   // Option B — Non-Tailwind / Vite / CRA (src/main.tsx)
   import "@abeta.dev/ui/style.css";
   ```

3. **Update your import statements**:
   ```tsx
   // Before (deprecated):
   import { Button, Card } from "@abeta.dev/react-libs";
   import { validateGSTIN } from "@abeta.dev/react-libs/india";
   import { ProofOfWorkCertificate } from "@abeta.dev/react-libs";

   // After (recommended):
   import { Button, Card } from "@abeta.dev/ui";
   import { validateGSTIN } from "@abeta.dev/india";
   import { ProofOfWorkCertificate } from "@abeta.dev/talent";
   ```

---

## Upgrading to v0.21.0

v0.21.0 completes the modular adoption overhaul across all scoped packages while maintaining 100% backward compatibility with `@abeta.dev/react-libs`.

### 1. Full `@abeta.dev/ui` Exports & Dedicated CSS Delivery
`@abeta.dev/ui` now ships full design system export parity along with dedicated stylesheets and isolated client subpaths:
- **Tailwind CSS v4 theme tokens**: Import `@abeta.dev/ui/theme.css` alongside `@source "../node_modules/@abeta.dev/ui";`.
- **Precompiled zero-Tailwind stylesheet**: Import `@abeta.dev/ui/style.css` in Vite, CRA, Tailwind v3, or plain CSS projects with zero PostCSS plugins.
- **Isolated subpaths**: Consume `PdfViewer` from `@abeta.dev/ui/pdf` (isolating `pdfjs-dist` workers from SSR) and imperative toasts from `@abeta.dev/ui/hooks/use-toast`.

### 2. Zero-Bloat `@abeta.dev/india`
`@abeta.dev/india` decouples pure statutory compliance utilities (`validateGSTIN`, `validatePAN`, `validateIFSC`, `calculateGSTSplit`, `calculateTDS`, `generateUpiPayUri`, `validateUpiId`) from heavy UI runtime dependencies, keeping Server Components, API routes, and Edge workers lean while serving `AmountSummaryCardIndia` and `UpiQrCard` via `@abeta.dev/india/react`.

### 3. AI-Ready Documentation (`llms.txt` & `llms-full.txt`)
Machine-readable LLM documentation following the `llmstxt.org` specification is now published alongside Storybook at:
- [https://abeta-dev.github.io/react-libs/llms.txt](https://abeta-dev.github.io/react-libs/llms.txt) (`public/llms.txt`)
- [https://abeta-dev.github.io/react-libs/llms-full.txt](https://abeta-dev.github.io/react-libs/llms-full.txt) (`public/llms-full.txt`)

### 4. Runnable Starter Templates
Copy-ready starter apps are now available under `examples/`:
- `examples/nextjs-app-router` — Next.js App Router + Tailwind CSS v4 + RSC `@abeta.dev/india` + Client `@abeta.dev/ui`.
- `examples/vite-react-19` — Vite 8 + React 19 + Tailwind CSS v4 (`@tailwindcss/vite`, `@abeta.dev/core/vite`, with zero-Tailwind `@abeta.dev/ui/style.css` fallback), `@abeta.dev/india/react`, and `@abeta.dev/talent`.

### 5. Synchronized Package Versions
All scoped packages (`@abeta.dev/ui`, `@abeta.dev/india`, `@abeta.dev/talent`, `@abeta.dev/auth`) and legacy `@abeta.dev/react-libs` are synchronized at `0.21.0`.

---

## Upgrading to v0.20.0

v0.20.0 transitions maintainer and package metadata to `abeta-dev`, introduces comprehensive multi-agent tooling configurations, standardizes design system tokens without AI-slop color palettes, and synchronizes versions across all scoped packages (`@abeta.dev/ui`, `@abeta.dev/india`, `@abeta.dev/talent`, and `@abeta.dev/auth` at `0.20.0`).

### 1. Domain & Author Alignment
Package manifests, licensing, security, and contact channels have transitioned to `abeta-dev <contact@abeta.dev>`.

### 2. Design System Tokens Review
Color tokens have been audited for contrast and accessibility compliance, replacing unverified AI-slop palettes with production-grade color tokens.

### 3. Synchronized Scoped Packages
All scoped packages (`@abeta.dev/ui`, `@abeta.dev/india`, `@abeta.dev/talent`, and `@abeta.dev/auth`) are bumped in lockstep to `0.20.0`.

---

## Upgrading to v0.17.0

v0.17.0 introduces enterprise-grade learning, verification, and social engagement primitives along with local-first persistent state synchronization. All new exports are completely non-breaking and backwards-compatible with v0.16.0.

### 1. Verifiable Credential Display (`<ProofOfWorkCertificate />`)

Consume `<ProofOfWorkCertificate />` from `@abeta.dev/react-libs` for displaying cryptographic certificates, course completions, and hackathon awards:

- **Print & PDF Layout**: Built-in `@media print` CSS ensures clean one-page output without action toolbars or headers.
- **SSR Safe**: Date rendering employs post-mount hydration to prevent Next.js / Remix SSR hydration mismatches.
- **Sharing**: Uses Web Share API with an automatic 1-click clipboard fallback.

```tsx
import { ProofOfWorkCertificate } from "@abeta.dev/react-libs";

export function StudentCertificate() {
  return (
    <ProofOfWorkCertificate
      certificateId="POW-2026-9042"
      recipientName="Sarah Connor"
      recipientHandle="@sconnor"
      projectTitle="Advanced Distributed State Primitives"
      projectSlug="distributed-state-primitives"
      issuerName="Abeta Engineering Academy"
      skills={["TypeScript", "Distributed Consensus", "React 19", "WebSockets"]}
      verificationUrl="https://verify.abeta.dev/cert/POW-2026-9042"
      showActions
    />
  );
}
```

### 2. Interactive Verification Runner (`<CheckpointRunner />`)

Consume `<CheckpointRunner />` from `@abeta.dev/react-libs` to guide developers through sequential verification milestones:

- **Runnable Commands**: Inline terminal snippets with 1-click copy and optional async execution hooks.
- **Evidence Capture**: Retains proof of work (git commit SHAs, test outputs) for auditing.
- **Accessibility**: Includes accessible `role="progressbar"` tracks and explicitly linked label controls.

```tsx
import { CheckpointRunner } from "@abeta.dev/react-libs";

export function ReleaseVerification() {
  return (
    <CheckpointRunner
      checkpoints={[
        { id: "cp-1", title: "Run unit tests", command: "npm test", completed: true },
        { id: "cp-2", title: "Record git commit hash", evidenceRequired: true },
      ]}
      onToggleCheckpoint={(id, evidence) => console.log(id, evidence)}
    />
  );
}
```

### 3. Engagement & Reading Progress (`<ReactionBar />`)

Consume `<ReactionBar />` from `@abeta.dev/react-libs` for floating or in-page user engagement:

- **Applause**: Rapid-fire multi-clap applause up to `maxClapsPerUser` (debouncing bypassed for instantaneous feedback).
- **Controlled or Uncontrolled Bookmarks**: Full support for both internal state and external database binding.
- **Reading Progress Indicator**: Tracks document scroll percentage with division-by-zero protection.

```tsx
import { ReactionBar } from "@abeta.dev/react-libs";

export function ArticleReactions() {
  return (
    <ReactionBar
      initialClaps={42}
      maxClapsPerUser={10}
      showReadingProgress
      onClap={(total) => api.recordClap(total)}
      onToggleBookmark={(isSaved) => api.saveBookmark(isSaved)}
    />
  );
}
```

### 4. Interactive Assessment Modal (`<DiagnosticQuiz />`)

Consume `<DiagnosticQuiz />` from `@abeta.dev/react-libs` for interactive user onboarding and skill track diagnosis:

```tsx
import { DiagnosticQuiz } from "@abeta.dev/react-libs";

export function TrackDiagnosisModal({ open, setOpen }) {
  return (
    <DiagnosticQuiz
      open={open}
      onOpenChange={setOpen}
      title="Engineering Assessment"
      questions={[
        {
          id: "q-1",
          title: "Primary focus area",
          options: [
            { label: "Frontend", trackAffinity: "frontend", weight: 3 },
            { label: "Backend", trackAffinity: "backend", weight: 3 },
          ],
        },
      ]}
      onComplete={(track, scores) => console.log("Recommended:", track, scores)}
    />
  );
}
```

### 5. Local-First Synchronized State Hook (`useLocalFirstStore`)

Exported from `@abeta.dev/react-libs`:

```typescript
import { useLocalFirstStore } from "@abeta.dev/react-libs";

interface Settings {
  theme: "dark" | "light";
  notifications: boolean;
}

export function useUserSettings() {
  return useLocalFirstStore<Settings>({
    key: "user-settings-v1",
    version: 1,
    initialValue: { theme: "light", notifications: true },
    broadcastSync: true, // Syncs across browser tabs via BroadcastChannel
  });
}
```

---

## Upgrading to v0.16.0

### 1. Pure NPCI-Compliant UPI Domain Utilities (`@abeta.dev/react-libs/india`)

`@abeta.dev/react-libs/india` now provides pure, zero-DOM UPI payment utilities compliant with NPCI UPI 2.0 specifications. These can be executed safely in React Server Components, Node.js API routes, server actions, and Edge workers:

- `generateUpiPayUri(params)`: Generates valid `upi://pay` deep links with strictly validated VPA, formatted amounts (`1499.00`), transaction references (`tr`), and encoded notes (`tn`).
- `validateUpiId(vpa)`: Validates handles according to NPCI handle specifications (allowing alphanumeric, dots, hyphens, and underscores before `@`).
- `parseUpiPayUri(uri)`: Parses and extracts query parameters from a `upi://pay` URI into typed `UpiPayParams`.

```typescript
import { generateUpiPayUri, validateUpiId } from "@abeta.dev/react-libs/india";

if (validateUpiId("billing@hdfcbank").isValid) {
  const uri = generateUpiPayUri({
    upiId: "billing@hdfcbank",
    payeeName: "Vendor Billing Desk",
    amount: 2499.50,
    transactionNote: "INV-9842",
  });
  // Output: upi://pay?pa=billing%40hdfcbank&pn=Vendor%20Billing%20Desk&am=2499.50&cu=INR&tn=INV-9842
}
```

### 2. Interactive Counter Standee Component (`@abeta.dev/react-libs/india/react`)

To present a consumer-facing QR standee on retail counters or payment checkouts, consume `<UpiQrCard />` from `@abeta.dev/react-libs/india/react`:

- **Accessibility**: Includes full WCAG 2.2 Level AA compliance with high-contrast visible focus rings, `role="img"`, descriptive `aria-label`, and live copy button announcements.
- **Micro-Interactions**: Built-in 1-click VPA clipboard copy with automatic 2-second checkmark feedback animation (unmount-safe).
- **Features**: Supports preset amounts or interactive user-editable amount inputs, offline QR code download, and compact standee variants.

```tsx
import { UpiQrCard } from "@abeta.dev/react-libs/india/react";

export function CounterPayment() {
  return (
    <UpiQrCard
      upiId="merchant@icici"
      payeeName="Abeta Retail Store"
      amount={499}
      transactionNote="Counter Checkout #12"
      allowAmountEdit
    />
  );
}
```

### 3. Dual Registry Installation: GitHub Packages & npm

Packages are now dual-published to both npmjs.org and GitHub Packages (`npm.pkg.github.com`). If your CI or deployment pipelines consume internal enterprise packages from GitHub Packages, configure your project `.npmrc`:

```ini
@abeta:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}
```

---

## Upgrading to v0.15.0

### 1. Headless Cookie-Backed Auth Client

The new headless client is available from `@abeta.dev/auth/core`, with React bindings from `@abeta.dev/auth/react`. Existing form and `AuthAdapter` APIs remain available; applications only need to migrate when adopting the new one-backend, HttpOnly-cookie session model.

Refresh credentials are intentionally absent from client state. Keep access tokens in memory, implement cookie-backed refresh in the application adapter, and provide CSRF headers for unsafe auth operations. See [`packages/auth/README.md`](./packages/auth/README.md) for the adapter contract and security invariants.

---

## Upgrading to v0.14.2

### 1. Direct Backpressure Hook Re-Export
`useClickBackpressure` is now exported directly from the canonical `@abeta.dev/react-libs` root and `src/hooks/use-click-backpressure.ts`. If your UI components imported this hook from domain subpaths, you may now consume it directly from `@abeta.dev/react-libs`.

### 2. Zero Error Manipulation & Raw Error Access
In accordance with zero error manipulation standards, underlying error causes are now preserved via `AuthError.originalError` and ES2022 `options.cause`. In `AuthContextValue`, `rawError?: unknown` is exposed alongside formatted error messages for uncompromised debugging fidelity.

---

## Upgrading to v0.14.0

### 1. OAuth PKCE and State Nonce Support
The OAuth integration now generates RFC 7636 PKCE `code_challenge` / `code_verifier` pairs and CSRF `state` nonces by default using Web Crypto API. If your custom backend adapter receives OAuth options, inspect the optional `state` and `codeChallenge` parameters:
```tsx
const adapter: AuthAdapter = {
  // ...
  signInWithOAuth: async (provider, options) => {
    // options?.state - cryptographically generated state nonce
    // options?.codeChallenge - SHA-256 code challenge
    // options?.redirectUrl - validated redirect URL (non-http schemes rejected)
  },
};
```

### 2. Form Error Association & Accessible Tab Navigation
All auth forms (`LoginForm`, `SignUpForm`, `ForgotPasswordForm`, `OtpForm`, `AuthCard`) now strictly adhere to WCAG 2.2 Level A/AA:
- Inputs are dynamically coupled to error alerts via `React.useId()`, `aria-describedby`, and `aria-invalid`.
- `AuthCard` implements semantic `role="tablist"` and `role="tab"` navigation; switching tabs automatically clears lingering validation errors.
- Password strength meter uses `role="meter"` with ARIA range and textual state attributes.

### 3. Strict `exactOptionalPropertyTypes: true` Compliance (ADR 0007)
The `TokenManagerOptions` interface has been updated so all optional properties permit `undefined`:
```tsx
export interface TokenManagerOptions {
  refreshThresholdMs?: number | undefined;
  storage?: TokenStorage | undefined;
  tokenStorageKey?: string | undefined;
  refreshTokenStorageKey?: string | undefined;
  onSessionRefreshed?: ((session: AuthSession) => void) | undefined;
  onSessionExpired?: ((error: unknown) => void) | undefined;
}
```

### 4. Tailwind v4 Styles for Monorepo Packages
If you consume `@abeta.dev/auth` standalone in an application using Tailwind CSS v4, ensure you import `@abeta.dev/react-libs/style.css` (which contains compiled styles for all auth and UI components) or add `@source` pointing to the package in your CSS bundle.

---

## Upgrading to v0.13.0

### 1. Turborepo Monorepo Architecture & Backend-Agnostic Auth UI
Authentication components are now provided via Turborepo monorepo workspace `@abeta.dev/auth` or via zero-overhead subpath export `@abeta.dev/react-libs/auth`:
```tsx
// Using standalone package:
import { LoginForm, OAuthButtonGroup, TokenManager } from '@abeta.dev/auth';

// Or using core subpath:
import { LoginForm, OAuthButtonGroup, TokenManager } from '@abeta.dev/react-libs/auth';
```
Any backend (Supabase, Firebase, custom REST/GraphQL, Next.js Auth) can be plugged in by implementing the `AuthAdapter` contract.

### 2. Async Backpressure & Click Debouncing on `Button`
The core `<Button />` primitive now automatically enforces click debouncing (default: `1` second cooldown) and async in-flight promise backpressure to prevent double clicks and duplicate API requests:
```tsx
import { Button } from '@abeta.dev/react-libs';

// Default: 1 second debounce cooldown + async in-flight backpressure
<Button onClick={asyncSubmit}>Submit</Button>

// Custom debounce duration (in seconds):
<Button debounceSec={2.5} onClick={handleAction}>Save</Button>

// Disable debouncing for continuous rapid actions (zoom, rotate, pagination, toggles):
<Button debounceSec={false} onClick={handleNextPage}>Next Page</Button>
```

### 3. Standalone `useClickBackpressure` Hook
You can also apply leading-edge click debouncing and promise backpressure to arbitrary event handlers:
```tsx
import { useClickBackpressure } from '@abeta.dev/react-libs';

const { execute, isPending } = useClickBackpressure(handleSave, {
  debounceSec: 1.5,
  onBlocked: (reason) => console.warn(`Action blocked due to ${reason}`),
});
```

---

## Upgrading to v0.12.0

### 1. Package Rebrand to `@abeta.dev/react-libs`
All packages, documentation, and repository URLs have been standardized to `@abeta.dev/react-libs` and `abeta.dev`:
```bash
npm install @abeta.dev/react-libs
```

### 2. Multi-Tenant Isolated Blob Storage Client
`src/lib/blob-storage.ts` now provides `BlobStorageClient` and `createBlobStorageClient` to prevent cross-tenant SSR pollution:
```tsx
import { createBlobStorageClient, BlobStorageClient } from '@abeta.dev/react-libs';

// Create isolated client instances per-request or per-tenant:
const client = createBlobStorageClient({
  apiBase: 'https://api.vendorportal.com',
  token: tenantJwtToken,
});
const { url } = await client.uploadFile(file, 'invoices');
```
*Note: Top-level helper functions (`uploadFileToStorage`, `downloadFileFromStorage`, `fetchBlobStorageConfig`, etc.) remain fully supported for backward compatibility.*

### 3. Chart CSS Security Sanitization
`ChartStyle` in `src/components/ui/data-display/chart.tsx` now sanitizes chart IDs, CSS custom property keys, and theme colors. If you pass dynamic colors from untrusted user inputs, use `sanitizeCssColor`:
```tsx
import { sanitizeCssColor } from '@abeta.dev/react-libs';

const safeColor = sanitizeCssColor(untrustedUserColorInput);
```

### 4. AnalyticsQueue SPA Lifecycle Cleanup
`AnalyticsQueue.destroy()` now cleans up all bound event listeners on `window` and `document` (`online`, `pagehide`, `beforeunload`, `visibilitychange`), preventing SPA memory leaks across unmounts.

---

## Overview of Architectural Changes

In v0.1.0, `@abeta.dev/react-libs` achieves full domain neutralization, minimal bundle footprint, and strict React Server Components (RSC) purity:
1. **Dedicated Domain Subpath**: Indian regional and compliance logic has been moved from root and `/utils` into a dedicated subpath: `@abeta.dev/react-libs/india`.
2. **Pure RSC `/utils`**: The `@abeta.dev/react-libs/utils` entry point exports pure utilities with zero DOM, browser, or React dependencies.
3. **Pure Analytics Engine vs Client React Subpath**: `@abeta.dev/react-libs/analytics` exports the pure headless engine, queue, and adapters (zero React hooks, zero directives, RSC-safe). React components and hooks (`AnalyticsProvider`, `useAnalytics`, `TrackArea`, `PageViewTracker`) are isolated in `@abeta.dev/react-libs/analytics/react` with a `'use client'` boundary.
4. **Optional Peer Dependencies**: Heavy libraries (`recharts`, `react-pdf`, `xlsx`, `jspdf`, `canvas-confetti`, etc.) are declared as optional peer dependencies.

---

## 1. Indian Domain & Compliance Logic Migration

All Indian-specific validators, tax calculations, and regional constants are isolated in `@abeta.dev/react-libs/india`.

### Before (pre-0.1.0):
```tsx
// Deprecated: imports from root or /utils
import { 
  validateGSTIN, 
  validatePAN, 
  validateIFSC, 
  validateFSSAI, 
  validatePincode, 
  INDIA_STATES, 
  INDIA_CITIES 
} from '@abeta.dev/react-libs';
// or
import { validateGSTIN } from '@abeta.dev/react-libs/utils';
```

### After (v0.1.0):
```tsx
// 1. Pure domain validators, tax calculations, and datasets (Server-safe, Edge-safe, Node-safe):
import { 
  validateGSTIN, 
  validatePAN, 
  validateIFSC, 
  validateFSSAI, 
  validatePincode, 
  calculateGSTSplit, 
  calculateTDS,
  INDIA_STATES, 
  INDIA_CITIES,
  INDIAN_LANGUAGES,
  formatLakhs,
  formatCrores
} from '@abeta.dev/react-libs/india';

// 2. Interactive React UI components ('use client' bounded):
import { AmountSummaryCardIndia } from '@abeta.dev/react-libs/india/react';
```

---

## 2. Purity of `@abeta.dev/react-libs/utils`

`@abeta.dev/react-libs/utils` is now strictly server-safe and contains zero browser DOM references (`window`, `document`, `Blob`).

- If your application imported `downloadFileSecurely` or `exportData` from `@abeta.dev/react-libs/utils`, update the import to root `@abeta.dev/react-libs`:

```tsx
// Before (pre-0.1.0)
import { downloadFileSecurely, exportData } from '@abeta.dev/react-libs/utils';

// After (v0.1.0)
import { downloadFileSecurely, exportData } from '@abeta.dev/react-libs';
```

---

## 3. Analytics Subpath Migration (Pure vs React Boundary)

Analytics functionality is cleanly partitioned between pure headless telemetry and React bindings:

- **Server-Safe Telemetry Engine (`@abeta.dev/react-libs/analytics`)**:
  Contains zero React code and zero `"use client"` directives. Completely safe to import in RSC, background tasks, or server runtimes.
  ```tsx
  import { createAnalyticsEngine, ConsoleAdapter, HttpAdapter } from '@abeta.dev/react-libs/analytics';
  ```

- **React Client Context & Hooks (`@abeta.dev/react-libs/analytics/react`)**:
  Contains `"use client"` bounded provider, hooks, and tracker components.
  ```tsx
  import { AnalyticsProvider, useAnalytics, TrackArea, PageViewTracker } from '@abeta.dev/react-libs/analytics/react';
  ```

---

## 4. Optional Peer Dependencies

To keep the core bundle lightweight and eliminate dependency bloat, heavy visualization and specialized packages are now declared as **optional peer dependencies**.

If you use any of the following features, ensure the corresponding peer package is installed in your project:

| Feature / Component | Required Peer Dependency | Installation Command |
|---|---|---|
| `ChartContainer`, `ChartTooltip`, `ChartLegend` | `recharts` | `npm i recharts` |
| `PdfViewer` (`@abeta.dev/react-libs/pdf`) | `react-pdf` | `npm i react-pdf` |
| Export to Excel (`exportData({ format: 'xlsx' })`) | `xlsx` | `npm i xlsx` |
| Export to PDF (`exportData({ format: 'pdf' })`) | `jspdf`, `jspdf-autotable` | `npm i jspdf jspdf-autotable` |
| Confetti interactions (`SuccessMicroInteraction`) | `canvas-confetti` | `npm i canvas-confetti @types/canvas-confetti` |
| `Carousel` | `embla-carousel-react` | `npm i embla-carousel-react` |
| `Command` (command palette dialog) | `cmdk` | `npm i cmdk` |
| `Drawer` | `vaul` | `npm i vaul` |
| `Calendar`, `DateRangePicker` | `react-day-picker` | `npm i react-day-picker` |

---

## 5. Component API Updates

### `AmountSummaryCard`
The card now accepts dynamic, configurable tax breakdowns rather than hardcoded Indian GST categories (`CGST`, `SGST`, `IGST`).

```tsx
// Before (pre-0.1.0)
<AmountSummaryCard
  subtotal={10000}
  cgst={900}
  sgst={900}
  total={11800}
/>

// After (v0.1.0)
<AmountSummaryCard
  subtotal={10000}
  taxes={[
    { label: 'State Tax', amount: 900, rate: 9 },
    { label: 'City Tax', amount: 900, rate: 9 }
  ]}
  total={11800}
/>
```

> **Tip for India GST apps**: Use `AmountSummaryCardIndia` from `@abeta.dev/react-libs/india/react` which automatically formats GST splits:
> ```tsx
> import { AmountSummaryCardIndia } from '@abeta.dev/react-libs/india/react';
> ```

### `SalaryRangeDisplay`
Deprecated `minLakhs`, `fixedLakhs`, and `esopsLakhs` props have been replaced with standard numeric props and configurable currency:

```tsx
// Before (pre-0.1.0)
<SalaryRangeDisplay minLakhs={20} fixedLakhs={35} esopsLakhs={10} />

// After (v0.1.0)
<SalaryRangeDisplay min={2000000} max={3500000} equity={1000000} currency="$" />
```

### `BilingualTooltip`
`BilingualTooltip` no longer bundles a hardcoded Hindi translation dictionary. Provide your translation map and target language code via props:

```tsx
// After (v0.1.0)
<BilingualTooltip
  term="Gross Revenue"
  dictionary={{ "Gross Revenue": "Ingresos Brutos" }}
  targetLanguage="es"
>
  <span>Hover me</span>
</BilingualTooltip>
```

---

## Upgrading to v0.9.0

`v0.9.0` is 100% backward-compatible with `v0.8.0` and introduces dedicated entry points and layer ordering presets:

### 1. Isolated `DataTable` Subpath (`@abeta.dev/react-libs/data-table`)

Consumers with strict bundle budgets can now import `DataTable` from its standalone subpath to isolate `@tanstack/react-table` from lighter pages:

```tsx
// Backward compatible (still supported):
import { DataTable } from "@abeta.dev/react-libs";

// Recommended for micro-bundle budgets / data dashboards:
import { DataTable } from "@abeta.dev/react-libs/data-table";
```

### 2. Standard Cascade Layer Ordering Preset

If using custom cascade layers, import or declare the standard layer sequence preset in your global stylesheet:

```css
@layer reset, base, react-libs, components, utilities, overrides;
```

---

## Upgrading to v0.11.0

`v0.11.0` is 100% backward-compatible and introduces discrete subpaths for heavy dependencies to eliminate peer dependency bundle overhead:

### 1. Isolated Subpaths for Heavy Peers

Consumers can import heavy primitives from dedicated standalone entry points:
- `@abeta.dev/react-libs/charts` (isolates `recharts`)
- `@abeta.dev/react-libs/command` (isolates `cmdk`)
- `@abeta.dev/react-libs/drawer` (isolates `vaul`)
- `@abeta.dev/react-libs/carousel` (isolates `embla-carousel-react`)
- `@abeta.dev/react-libs/calendar` (isolates `react-day-picker`)
- `@abeta.dev/react-libs/date-picker` (isolates `react-day-picker` and `date-fns`)
- `@abeta.dev/react-libs/form` (isolates `react-hook-form`)

```tsx
// Backward compatible:
import { Calendar, ChartContainer, Drawer } from "@abeta.dev/react-libs";

// Recommended for minimal bundle footprints:
import { Calendar } from "@abeta.dev/react-libs/calendar";
import { ChartContainer } from "@abeta.dev/react-libs/charts";
import { Drawer } from "@abeta.dev/react-libs/drawer";
```

### 2. Accessibility & Reduced Motion Compliance

- Added WCAG 2.3.3 reduced motion `@layer base` media query (`@media (prefers-reduced-motion: reduce)`) in `theme.css`.
- Okabe-Ito colorblind-compliant palette calibrated for `--chart-1` through `--chart-5` ($\Delta E > 35$).
- Interactive `DataTable` rows (`onRowClick`) now feature `role="button"`, `tabIndex={0}`, focus visible rings, and `Enter`/`Space` keyboard navigation.
- Carousel indicators and slider thumbs extended to 44×44px mobile touch hit targets.


