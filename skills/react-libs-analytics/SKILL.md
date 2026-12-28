---
name: react-libs-analytics
description: Use when adding behavioral analytics, field observability (consent gating, GA4 Consent Mode v2 default-denied, zero-dep FirebaseAnalyticsAdapter, typed taxonomies, Core Web Vitals, error boundary reporting, W3C traceparent), runtime error watchdogs, telemetry adapters, PII sanitization, or React page/click tracking with @abeta.dev/analytics (v0.42.0).
---

# `@abeta.dev/analytics` (`v0.42.0`)

## Install

```bash
npm install @abeta.dev/analytics
```

## Strict RSC vs Client Boundary

- **Server / Node / RSC-Safe (`@abeta.dev/analytics`)**: zero `'use client'`, zero React runtime. Exports `AnalyticsEngine`, `AnalyticsEngineLike`, `initAnalytics`, `getAnalyticsEngine`, `SessionManager`, `AnalyticsQueue`, `DomTracker`, `createRuntimeErrorWatchdog`, `ConsoleAdapter`, `HttpAdapter`, `GoogleAnalyticsAdapter` (native `Arguments` `dataLayer` fallback, Consent Mode v2 `setConsent`, `isValidGtagMeasurementId`, consent-gated SSR-safe `loadGtagScript`), zero-dependency `FirebaseAnalyticsAdapter` (`FirebaseAnalyticsLike`, `sanitizeGa4EventName`, `sanitizeGa4Params`), `MixpanelAdapter`, and field observability primitives `createConsentController`, `defineAnalyticsTaxonomy`, `createTypedTracker`, `WEB_VITAL_THRESHOLDS`, `rateWebVital`, `observeWebVitals`, `createWebVitalsAnalyticsReporter`, `createErrorBoundaryReporter`, `createTraceparent`, `parseTraceparent`, `createObservabilityHeaders`, and types.
- **Client Components (`@abeta.dev/analytics/react`)**: `'use client'`. Exports `AnalyticsProvider`, `AnalyticsEngineLike`, `useAnalytics` (with reactive `consentGranted`, `hasConsent` / `setConsent`, and SSR-safe frozen noop fallback), `TrackArea`, `PageViewTracker`, and `useThrottledRoutePing`.

## Canonical Recipes

- Consent is required by default: nothing is queued, identified or captured until `setConsent(true)`. Browser apps show a consent choice and call `setConsent(true)` (persist it with `consentStorageKey`); server-side first-party pipelines that need no consent pass `consentRequired: false` explicitly.
- Headless engine: `initAnalytics({ appId: 'vendor-portal', consentRequired: false, adapters: [new ConsoleAdapter(), new HttpAdapter({ endpoint })] })` (server-side only; in a browser keep the default and call `setConsent(true)` after the user agrees)
- Runtime watchdog: `const watchdog = createRuntimeErrorWatchdog({ endpoint: '/api/errors', getHeaders: async () => ({ Authorization: `Bearer ${token}` }), formatPayload: (events) => ({ events }), detectFreeze: true, maxFreezeDriftMs: 30000, ignoredStatuses: [401, 404], isEnabled: () => hasConsent, sanitizeText, beforeSend, apiLoopDetection: { enabled: true, windowMs: 10000, threshold: 10 } }); watchdog.start();` (captures `window.onerror`, `unhandledrejection`, `recordApiError`, sliding-window `recordApiRequest` API loops, and sleep-wake-guarded main-thread freezes with burst throttling, dynamic per-flush `getHeaders`, custom `formatPayload`, and `sendBeacon`/`fetch` batching).
- React shell: wrap app with `<AnalyticsProvider config={{ appId: 'vendor-portal', consentStorageKey: 'vendor_portal_consent', respectDoNotTrack: true, ... }}>` (consent is required by default`, read reactive `useAnalytics().consentGranted` and toggle via `setConsent(true)`, define canonical event constants with `defineAnalyticsTaxonomy(...)` + `createTypedTracker(...)`, observe field vitals via `observeWebVitals(createWebVitalsAnalyticsReporter({ track }))`, report scrubbed route errors via `createErrorBoundaryReporter({ track }, { area })`, and attach W3C trace headers via `createObservabilityHeaders()`.
- Full Next.js App Router & field observability blueprint: [`docs/recipes/frontend-observability-and-nextjs-architecture.md`](../../docs/recipes/frontend-observability-and-nextjs-architecture.md).
- Never import from legacy `@abeta.dev/react-libs/analytics` in greenfield projects — use `@abeta.dev/analytics` and `@abeta.dev/analytics/react`.
