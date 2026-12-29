# Changelog — `@abeta.dev/analytics`

All notable changes to `@abeta.dev/analytics` are documented here.

## [0.43.0] - 2026-12-29

### Security
- **Breaking:** `AnalyticsEngine` / `AnalyticsProvider` now require consent by default (`consentRequired` defaults to `true`). Nothing is queued, identified or stored, and no page or DOM capture starts, until `setConsent(true)`. Page tracking (history patching and the initial `page_view`) starts on grant and stops on revoke; revoking also removes the stored anonymous and session IDs, and `logout()` resets adapters even after consent was revoked. Consent restored at startup is passed to adapters (`onInit`, then `setConsent(true)`) before page tracking records the landing `page_view`, including adapters added later; revoking also gives a new in-memory page ID. The React quickstart sets `autoTrackPages: false` when it mounts `<PageViewTracker />`, so each page is recorded once.

  ```ts
  // Before (0.42.0): tracked from the first page load
  initAnalytics({ adapters });

  // After: track once the user agrees, and remember the choice
  const analytics = initAnalytics({ adapters, consentStorageKey: "app_analytics_consent" });
  analytics.setConsent(true); // from your consent banner

  // Server-side, first-party pipelines that need no consent:
  initAnalytics({ adapters, consentRequired: false });
  ```

### Added
- `AnalyticsConfig.consentStorageKey` persists the user's consent choice in `localStorage`; `AnalyticsProvider` re-creates the engine when it changes.

## [0.42.0] - 2026-12-28

### Fixed
- Updated `loadGtagScript` (GA4 Consent Mode v2) to default all consent signals to `"denied"` until `consentGranted: true` is explicitly passed or granted via `GoogleAnalyticsAdapter.setConsent(true)` / `AnalyticsEngine.setConsent(true)`, and idempotently upgrade consent on deduplicated script loads.

## [0.41.0] - 2026-12-24

### Added
- Added zero-dependency `FirebaseAnalyticsAdapter` (`FirebaseAnalyticsLike`, `FirebaseAnalyticsAdapterOptions`, `sanitizeGa4EventName`, `sanitizeGa4Params`) mirroring `FcmPushAdapter`'s injected-SDK pattern with GA4 name/parameter/user-property sanitization (guarding throwing getters, `toJSON()` returning `undefined`, nullish raw records, separate 25-key per-call vs 200-key reset tracking caps, and stopping tracking on explicitly nulled keys) and `setConsent(granted)` -> `setAnalyticsCollectionEnabled(analytics, granted)`.
- Added Google Consent Mode v2 support (`setConsent(granted)` with optional `consentMode`, `includeAdConsent`, `waitForUpdateMs`, `adsDataRedaction`, and `urlPassthrough` options) on `GoogleAnalyticsAdapter`, plus consent-gated, SSR-safe `loadGtagScript` (verifying DOM mount targets before mutating `window.gtag`/`dataLayer`) and `isValidGtagMeasurementId` (`G-*`, `GT-*`, `AW-*` validation and `<script>` deduplication).
- Added optional `setConsent?(granted: boolean)` on `AnalyticsAdapter`, wired `AnalyticsEngine.setConsent(granted)` to keep all registered adapters synchronized with `ConsentController` while preventing post-destroy activation, and propagated explicit consent state lazily to dynamically registered adapters via `addAdapter()`.
- Exported structural `AnalyticsEngineLike` interface from both `@abeta.dev/analytics` and `@abeta.dev/analytics/react` (implemented by `AnalyticsEngine`) and typed `AnalyticsProviderProps.engine` / `AnalyticsContextValue.engine` against it to eliminate cross-entrypoint private-field nominal `.d.ts` mismatches.

### Fixed
- Fixed `GoogleAnalyticsAdapter` `window.dataLayer` fallback to read `window.dataLayer` dynamically and push native JS `arguments` objects per the `gtag.js` specification instead of plain JS arrays ignored by `gtag.js`, sanitized `event.metadata` in `track()`, and protected configured `send_to` against metadata spoofing.
- Fixed `GoogleAnalyticsAdapter.identify(userId, traits)` to call `gtag("set", { user_id })` and `gtag("set", "user_properties", traits)`, and `reset()` to clear `user_id: null` plus tracked user property keys to `null`.

## [0.40.0] - 2026-12-24

### Added
- Added SSR-safe consent gate (`createConsentController`, `ConsentState`, `ConsentListener`, `ConsentController`, honoring DNT & Global Privacy Control), opt-in `consentRequired` / `initialConsent` / `respectDoNotTrack` config options on `AnalyticsEngine` with zero pre-consent storage/DOM/adapter/queue side effects, `AnalyticsQueue.clear()` on consent revocation, `hasConsent()` / `setConsent()` / `subscribeConsent()` on `AnalyticsEngine`, reactive `consentGranted` on `useAnalytics()`, and a referentially stable frozen no-op fallback outside `AnalyticsProvider` and during SSR.
- Added canonical event taxonomy and typed non-throwing tracker (`defineAnalyticsTaxonomy`, `TaxonomyEventName`, `createTypedTracker`) rejecting non-plain objects, prototype keys, and duplicate values, with cross-realm thenable error isolation.
- Added zero-dependency Core Web Vitals observers and reporter (`WEB_VITAL_THRESHOLDS`, `rateWebVital`, `observeWebVitals`, `createWebVitalsAnalyticsReporter`) with prerender `activationStart`, background-tab `firstHiddenTime`, `takeRecords()`, CLS=0 emission, and top-10 INP retention.
- Added scrubbed error boundary telemetry bridge (`createErrorBoundaryReporter`) accepting `unknown` errors and supporting both `track` and `captureError` sinks.
- Added universal W3C Trace Context correlation helpers (`createTraceparent`, `parseTraceparent`, `ParsedTraceparent`, `createObservabilityHeaders`) with forward-compatible version parsing and strict US-ASCII `x-request-id` sanitization.

### Fixed
- Fixed `AnalyticsEngine.addAdapter()` sharing the active adapter array with `AnalyticsQueue` when `AnalyticsEngine` is constructed without initial `config.adapters`, cloned `config.adapters` & `onInit` config snapshots, snapshotted in-flight queue adapters, preserved pre-adapter queued events, and guarded `typeof document !== "undefined"` / `window.location` in `getCurrentPageContext()`.

## [0.39.1] - 2026-12-24

### Changed
- Verified lockstep `0.39.1` compatibility across Vite 5/6/7/8 + Next.js App Router consumers and zero unguarded browser `process` accesses.

## [0.39.0] - 2026-12-24

### Fixed
- Hardened `PageViewTracker` (`@abeta.dev/analytics/react`) for Vite / SPA routers with cycle-safe canonical key-sorted `serializeMetadataKey` (distinct `bigint` tagging and safe `toJSON` fallback) and effect-synced metadata refs (zero render-phase ref mutation).

## [0.38.0] - 2026-12-23

### Changed
- Extracted `createRuntimeErrorWatchdog` shared TypeScript interfaces into internal sibling `src/error-watchdog-types.ts` with 100% identical public type re-exports from `error-watchdog.ts`, eliminating the `import type` cycle among `error-watchdog.ts`, `error-watchdog-scrub.ts`, and `error-watchdog-transport.ts` (`0` runtime and `0` type-only import cycles).
- Lockstep `0.38.0` minor release alignment for `@abeta.dev/*` ecosystem publication.

## [0.37.0] - 2026-12-23

### Changed
- Lockstep `0.37.0` minor release alignment for `@abeta.dev/*` ecosystem publication.

## [0.36.0] - 2026-12-22

### Added
- Added `'use client'` hook `useThrottledRoutePing` (`UseThrottledRoutePingOptions`, `RoutePingThrottleScope`) to `@abeta.dev/analytics/react` with query/hash PII stripping, global/per-route LRU throttling, hidden-tab gating, optional `visibilitychange`/`focus` pings, and automatic unmount cleanup.

## [0.35.0] - 2026-12-22

### Added
- Added optional `getHeaders?: () => Record<string, string> | Promise<Record<string, string>>` (evaluated per flush, merged over static `headers`, automatically bypassing `sendBeacon`) and `formatPayload?: (events: RuntimeErrorEvent[]) => unknown` extensibility hooks to `RuntimeErrorWatchdogConfig` (`createRuntimeErrorWatchdog`).

## [0.34.0] - 2026-12-21

### Security & Fixed
- Made `AnalyticsProvider` initialize strictly inside client-only `useEffect` (zero SSR global mutation) and honor `onError` via ref on initial mount in both development and production.
- Hardened `createRuntimeErrorWatchdog` (skip `sendBeacon` when custom headers exist, 60 KiB `keepalive` guard, flush mutex, capped exponential backoff + 5-failure circuit breaker, trailing-slash self-endpoint matching, JSON secret + email/phone/PAN/Aadhaar PII redaction).
- Capped `AnalyticsQueue` in-memory buffer (`maxMemoryQueue`), gated `HttpAdapter` `keepalive` at `MAX_KEEPALIVE_BYTES` (60 KiB), scrubbed sensitive URL query params in `AnalyticsEngine`, treated `textarea`/`select`/`[contenteditable]` as sensitive in `DomTracker`, and made `captureElementText` opt-in (`false` by default).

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

### Changed
- Synchronized lockstep monorepo release to `0.30.0` alongside `@abeta.dev/core` SPA resilience & in-app WebView kit, `@abeta.dev/ui` standalone secondary leaf primitives (`./info-tip`, `./chip`, `./native-select`, `./countdown-undo-toast`), and `@abeta.dev/push/react` full i18n `labels` & popover focus trap.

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

### Changed
- Synchronized lockstep monorepo release to `0.26.0` alongside `@abeta.dev/push`.

## [0.25.0] - 2026-12-15

### Changed
- Synchronized lockstep monorepo release to `0.25.0` alongside `@abeta.dev/ui` bounded CSV parsing, RAG/expiry utilities, `RagBadge`, and `ExpiryAlertStrip`.

## [0.24.0] - 2026-12-14

### Changed
- Hardened `createRuntimeErrorWatchdog` with `document.hidden` / `visibilitychange` / `pagehide` and `maxFreezeDriftMs` sleep-wake guards against false-positive freeze alerts, dynamic `isEnabled` consent gate, built-in default secret/credential scrubbing (`scrubSecrets`), fail-closed `sanitizeText` and `beforeSend` scrubbing/drop hooks, re-entrancy & self-endpoint loop guards, circular-safe JSON serialization, hard-capped dedup/loop maps, `ignoredStatuses` filtering, and sliding-window API loop detection (`apiLoopDetection`, `recordApiRequest`, `kind: "api_loop"`).
- Synchronized lockstep monorepo release to `0.24.0`.

## [0.23.2] - 2026-12-10

### Changed
- Eliminated a latent multi-entry `tsup` `clean: true` race condition in `packages/analytics/tsup.config.ts` so dual ESM/CJS `.d.ts`/`.d.cts` outputs for `.` and `./react` always emit deterministically, and synchronized lockstep release to `0.23.2`.

## [0.23.1] - 2026-12-10

### Changed
- Synchronized lockstep monorepo release to `0.23.1` alongside expanded `llms-full.txt` / `docs/analytics-architecture.md` watchdog recipes and updated offline `@abeta.dev/mcp` RAG artifacts.

## [0.23.0] - 2026-12-09

### Added
- Added `createRuntimeErrorWatchdog` (`packages/analytics/src/error-watchdog.ts`) with fingerprint burst throttling, `window.onerror` / `unhandledrejection` / `recordApiError` capture, optional main-thread freeze detection, failed-batch re-queueing, and `sendBeacon` / `fetch` batching.

## [0.22.1] - 2026-11-29

### Changed
- Synchronized lockstep monorepo release to `0.22.1` alongside updated repo grounding docs and AI/RAG artifacts.

## [0.22.0] - 2026-11-23

### Added
- Extracted `@abeta.dev/analytics` into a dedicated standalone scoped package with two-tier RSC/client isolation:
  - `@abeta.dev/analytics`: pure Node/RSC universal core (`AnalyticsEngine`, `initAnalytics`, `getAnalyticsEngine`, `SessionManager`, `AnalyticsQueue`, `DomTracker`, `ConsoleAdapter`, `HttpAdapter`, `GoogleAnalyticsAdapter`, `MixpanelAdapter`) with zero React dependencies.
  - `@abeta.dev/analytics/react`: `'use client'` React 18/19 bindings (`AnalyticsProvider`, `useAnalytics`, `TrackArea`, `PageViewTracker`).
- Optional `react` and `react-dom` peer dependencies so backend and RSC consumers install zero UI bloat.
- Dual ESM/CJS builds with complete `.d.ts` / `.d.cts` TypeScript declarations verified by `@arethetypeswrong/cli` (zero `--ignore-rules`).
