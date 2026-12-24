---
name: react-libs-analytics
description: Use when adding behavioral analytics, runtime error watchdogs, telemetry adapters, PII sanitization, or React page/click tracking with @abeta.dev/analytics (v0.39.1).
---

# `@abeta.dev/analytics` (`v0.39.1`)

## Install

```bash
npm install @abeta.dev/analytics
```

## Strict RSC vs Client Boundary

- **Server / Node / RSC-Safe (`@abeta.dev/analytics`)**: zero `'use client'`, zero React runtime. Exports `AnalyticsEngine`, `initAnalytics`, `getAnalyticsEngine`, `SessionManager`, `AnalyticsQueue`, `DomTracker`, `createRuntimeErrorWatchdog`, `ConsoleAdapter`, `HttpAdapter`, `GoogleAnalyticsAdapter`, `MixpanelAdapter`, and types.
- **Client Components (`@abeta.dev/analytics/react`)**: `'use client'`. Exports `AnalyticsProvider`, `useAnalytics`, `TrackArea`, `PageViewTracker`, and `useThrottledRoutePing`.

## Canonical Recipes

- Headless engine: `initAnalytics({ app, adapters: [new ConsoleAdapter(), new HttpAdapter({ endpoint })] })`
- Runtime watchdog: `const watchdog = createRuntimeErrorWatchdog({ endpoint: '/api/errors', getHeaders: async () => ({ Authorization: `Bearer ${token}` }), formatPayload: (events) => ({ events }), detectFreeze: true, maxFreezeDriftMs: 30000, ignoredStatuses: [401, 404], isEnabled: () => hasConsent, sanitizeText, beforeSend, apiLoopDetection: { enabled: true, windowMs: 10000, threshold: 10 } }); watchdog.start();` (captures `window.onerror`, `unhandledrejection`, `recordApiError`, sliding-window `recordApiRequest` API loops, and sleep-wake-guarded main-thread freezes with burst throttling, dynamic per-flush `getHeaders`, custom `formatPayload`, and `sendBeacon`/`fetch` batching).
- React shell: wrap app with `<AnalyticsProvider config={...}>`, track views with `<PageViewTracker />`, scope click telemetry with `<TrackArea name="...">`, and fire custom events with `useAnalytics().track(...)`.
- Never import from legacy `@abeta.dev/react-libs/analytics` in greenfield projects — use `@abeta.dev/analytics` and `@abeta.dev/analytics/react`.
