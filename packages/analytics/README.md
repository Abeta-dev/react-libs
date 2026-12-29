# @abeta.dev/analytics

Zero-bloat behavioral analytics engine for Node.js, React Server Components, and React 18/19 clients — with pluggable adapters (`ConsoleAdapter`, `HttpAdapter`, `GoogleAnalyticsAdapter`, `FirebaseAnalyticsAdapter`, `MixpanelAdapter`), Consent Mode v2 & `loadGtagScript`, automatic PII sanitization, offline batching queue, session tracking, and declarative React wrappers.

## Installation

```bash
npm install @abeta.dev/analytics
```

> **Zero React Bloat on the Server:** `react` and `react-dom` are **optional** peer dependencies. Backend APIs, Next.js Route Handlers, and React Server Components can import `@abeta.dev/analytics` without pulling React or DOM code.

## Entrypoints & Runtime Boundaries

| Import Path | Runtime | Exports |
| :--- | :--- | :--- |
| `@abeta.dev/analytics` | Pure Node / RSC / Universal (zero `'use client'`, zero React) | `AnalyticsEngine`, `AnalyticsEngineLike`, `initAnalytics`, `getAnalyticsEngine`, `createConsentController`, `defineAnalyticsTaxonomy`, `createTypedTracker`, `WEB_VITAL_THRESHOLDS`, `rateWebVital`, `observeWebVitals`, `createWebVitalsAnalyticsReporter`, `createErrorBoundaryReporter`, `createTraceparent`, `parseTraceparent`, `createObservabilityHeaders`, `SessionManager`, `generateUUID`, `AnalyticsQueue`, `DomTracker`, `createRuntimeErrorWatchdog`, `ConsoleAdapter`, `HttpAdapter`, `GoogleAnalyticsAdapter`, `isValidGtagMeasurementId`, `loadGtagScript`, `FirebaseAnalyticsAdapter`, `sanitizeGa4EventName`, `sanitizeGa4Params`, `MixpanelAdapter`, types |
| `@abeta.dev/analytics/react` | Client (`'use client'`) | `AnalyticsProvider`, `AnalyticsEngineLike`, `useAnalytics`, `TrackArea`, `PageViewTracker`, `useThrottledRoutePing` |

## Headless / Server / Node Usage

```ts
import { initAnalytics, ConsoleAdapter, HttpAdapter } from "@abeta.dev/analytics";

const analytics = initAnalytics({
  appId: "vendor-portal",
  // Server-side, first-party events with no browser storage need no consent
  // prompt, so opt out of the default consent gate explicitly.
  consentRequired: false,
  adapters: [
    new ConsoleAdapter(),
    new HttpAdapter({ endpoint: "https://telemetry.example.com/events" }),
  ],
  batchSize: 10,
  flushIntervalMs: 5000,
});

analytics.identify("usr_1042", { role: "procurement_lead" });
analytics.track("invoice_approved", { invoiceId: "INV-2026-042", amountInr: 149900 });
await analytics.flush();
```

## React 18/19 Client Usage

```tsx
"use client";

import { AnalyticsProvider, PageViewTracker, TrackArea, useAnalytics } from "@abeta.dev/analytics/react";
import { ConsoleAdapter } from "@abeta.dev/analytics";

function CheckoutButton() {
  const { track } = useAnalytics();
  return (
    <button type="button" onClick={() => track("checkout_submitted", { channel: "upi" })}>
      Pay via UPI
    </button>
  );
}

// Nothing is tracked until the user agrees (consentRequired defaults to true).
function ConsentBanner() {
  const { consentGranted, setConsent } = useAnalytics();
  if (consentGranted) return null;
  return (
    <div role="dialog" aria-label="Analytics consent">
      <button type="button" onClick={() => setConsent(true)}>Allow analytics</button>
      <button type="button" onClick={() => setConsent(false)}>Decline</button>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <AnalyticsProvider
      config={{
        appId: "vendor-portal",
        adapters: [new ConsoleAdapter()],
        // Remember the choice so returning visitors aren't asked again.
        consentStorageKey: "vendor_portal_analytics_consent",
        autoTrackPages: false, // Managed explicitly via <PageViewTracker />
      }}
    >
      <ConsentBanner />
      <PageViewTracker path="/checkout" pageTitle="Vendor Checkout" />
      <TrackArea area="checkout_panel">
        <CheckoutButton />
        {children}
      </TrackArea>
    </AnalyticsProvider>
  );
}
```

## Runtime Error Watchdog

```ts
import { createRuntimeErrorWatchdog } from "@abeta.dev/analytics";

const watchdog = createRuntimeErrorWatchdog({
  endpoint: "https://telemetry.example.com/errors",
  throttleWindowMs: 5000,
  detectFreeze: true,
  freezeThresholdMs: 1500,
  maxFreezeDriftMs: 30_000,
  ignoredStatuses: [401, 404],
  isEnabled: () => true,
  sanitizeText: (text) => text.replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]"),
  apiLoopDetection: { enabled: true, windowMs: 10_000, threshold: 10 },
});

watchdog.start();
watchdog.recordApiError({ url: "/api/v1/items", status: 503, method: "POST" });
watchdog.recordApiRequest({ url: "/api/v1/items", method: "GET" });
```

## Field Observability Primitives

- **Consent Gate & Adapter Sync:** `createConsentController({ storageKey, respectDoNotTrack })` (honoring DNT & Global Privacy Control) and `consentRequired` (on by default: nothing is tracked until `setConsent(true)`; pass `consentRequired: false` only where no consent is needed) / `consentStorageKey` (persists the user's choice in `localStorage` so a returning visitor who opted in is not asked again; a stored choice wins over `initialConsent` and `consentRequired: false`, because it is the user's own decision) / `initialConsent` / `respectDoNotTrack` on `AnalyticsConfig` (`engine.hasConsent()`, `engine.setConsent(true)`, `engine.subscribeConsent(...)`, and reactive `useAnalytics().consentGranted` / `hasConsent()` / `setConsent(true)`). Zero storage writes, DOM mutations, adapter `onInit`, or queue flushes occur before opt-in, revoking consent clears buffered queues immediately, and `engine.setConsent(granted)` automatically invokes `adapter.setConsent?.(granted)` (e.g. GA4 Consent Mode v2 on `GoogleAnalyticsAdapter` and `setAnalyticsCollectionEnabled` on zero-dependency `FirebaseAnalyticsAdapter`). Use consent-gated, SSR-safe `loadGtagScript("G-...", { consentGranted })` to inject and deduplicate `gtag.js`. The loader always sets the Consent Mode v2 default to `"denied"` for every signal; pass `consentGranted: true` only after the user has opted in (it then sends a granted `update`), or call `setConsent(true)` later.
- **Typed Event Taxonomy:** `defineAnalyticsTaxonomy({ ... })` (validates canonical `snake_case` `<= 40` chars, returns frozen catalog) + `TaxonomyEventName<T>` + best-effort `createTypedTracker(sink)`.
- **Zero-Dependency Core Web Vitals:** `WEB_VITAL_THRESHOLDS`, `rateWebVital(name, value)`, `observeWebVitals(onMetric)` (native `PerformanceObserver`, SSR-safe), and `createWebVitalsAnalyticsReporter(sink)` (compatible with both `observeWebVitals` and Next.js `useReportWebVitals`).
- **Error Boundary Bridge:** `createErrorBoundaryReporter(sink, { area, scrubSecrets })` reuses secret/PII scrubbing across both `track` and `captureError` sinks without throwing.
- **W3C Trace Context Correlation:** Universal `createTraceparent()`, `parseTraceparent(header)`, and `createObservabilityHeaders()` (`traceparent` + `x-request-id`) for end-to-end correlation with Go BFFs and OpenTelemetry collectors.

See [`docs/recipes/frontend-observability-and-nextjs-architecture.md`](../../docs/recipes/frontend-observability-and-nextjs-architecture.md) for complete Next.js App Router and Vite integration patterns.

## License

MIT © [Abeta-dev](https://github.com/Abeta-dev/react-libs)
