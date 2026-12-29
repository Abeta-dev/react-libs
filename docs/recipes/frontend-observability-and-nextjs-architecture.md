# Frontend Observability & Next.js App Router Architecture Recipe

> **Applies to:** `@abeta.dev/analytics`, `@abeta.dev/analytics/react`, `@abeta.dev/ui`, and `@abeta.dev/india` (`v0.43.0`+) — React 18 / 19, Next.js App Router (`>= 15.5.31`), Vite 5–8, and `Abeta-dev/go-libs` + `Abeta-dev/cloud-native-observability` OpenTelemetry stacks.

This recipe combines **field-side observability** (consent-gated analytics, typed event taxonomies, zero-dependency Core Web Vitals, scrubbed error boundary reporting, and W3C `traceparent` correlation) with **portable Next.js App Router & feature-module architecture**.

---

## 1. Consent-Gated Field Telemetry (`createConsentController` & `AnalyticsEngine`)

Enforce privacy opt-in **once at the telemetry boundary** rather than scattering `if (hasConsent)` checks across UI components.

```ts
import { createConsentController, initAnalytics, HttpAdapter } from "@abeta.dev/analytics";

// Standalone SSR-safe consent controller (optional localStorage persistence + DNT check)
export const telemetryConsent = createConsentController({
  storageKey: "abeta_telemetry_consent",
  respectDoNotTrack: true,
});

// Or opt-in directly on AnalyticsEngine / AnalyticsProvider:
const analytics = initAnalytics({
  appId: "vendor-portal",
  consentRequired: true,
  initialConsent: false,
  respectDoNotTrack: true,
  adapters: [new HttpAdapter({ endpoint: "/api/v1/telemetry/events" })],
});

// Events, page views, identify(), and auto DOM tracking stay suppressed until opt-in:
analytics.track("checkout_viewed"); // no-op while !hasConsent()
analytics.setConsent(true);
analytics.track("checkout_viewed"); // enqueued & dispatched
```

In React trees, `AnalyticsProvider` exposes reactive `consentGranted`, `hasConsent()`, and `setConsent(granted)` through `useAnalytics()`. Calling `useAnalytics()` outside a provider or during SSR returns a referentially stable, frozen no-op context with zero per-render allocations and zero render-time singleton access. While `consentRequired` is active (the default), zero `localStorage`/`sessionStorage` writes, DOM mutations, adapter `onInit` calls, or queue flushes occur before opt-in; revoking consent via `setConsent(false)` clears buffered memory and offline storage queues immediately.

---

## 2. Typed Event Taxonomy (`defineAnalyticsTaxonomy` & `createTypedTracker`)

Keep every event name in one canonical module per feature. `defineAnalyticsTaxonomy` enforces lowercase `snake_case` (`^[a-z][a-z0-9_]{0,39}$`, matching GA4/Firebase/Mixpanel/PostHog limits) and freezes the object; `createTypedTracker` guarantees compile-time payload safety and best-effort non-throwing dispatch.

```ts
// modules/settlement/constants/analytics.ts
import {
  defineAnalyticsTaxonomy,
  createTypedTracker,
  type TaxonomyEventName,
} from "@abeta.dev/analytics";

export const SETTLEMENT_EVENTS = defineAnalyticsTaxonomy({
  TAX_REGIME_SWITCHED: "settlement_tax_regime_switched",
  PAYOUT_CONFIRMED: "settlement_payout_confirmed",
  PAYOUT_RESET: "settlement_payout_reset",
});

export type SettlementEventName = TaxonomyEventName<typeof SETTLEMENT_EVENTS>;

export type SettlementEventPayloads = {
  [SETTLEMENT_EVENTS.TAX_REGIME_SWITCHED]: { regime: "intra_state" | "inter_state" };
  [SETTLEMENT_EVENTS.PAYOUT_CONFIRMED]: { regime: "intra_state" | "inter_state"; amountInr: number };
  [SETTLEMENT_EVENTS.PAYOUT_RESET]: undefined;
};
```

```tsx
"use client";
import { useMemo } from "react";
import { createTypedTracker } from "@abeta.dev/analytics";
import { useAnalytics } from "@abeta.dev/analytics/react";
import { SETTLEMENT_EVENTS, type SettlementEventPayloads } from "../constants/analytics";

export function TrackedSettlementActions() {
  const analytics = useAnalytics();
  const tracker = useMemo(
    () => createTypedTracker<SettlementEventPayloads>(analytics),
    [analytics]
  );

  return (
    <button
      type="button"
      onClick={() => tracker.track(SETTLEMENT_EVENTS.PAYOUT_RESET)}
    >
      Reset Settlement
    </button>
  );
}
```

---

## 3. Zero-Dependency Real-User Core Web Vitals (`observeWebVitals`)

Pair lab Lighthouse budgets with real-user field vitals (`LCP`, `INP`, `CLS`, `FCP`, `TTFB`) using native browser `PerformanceObserver` — **zero external `web-vitals` dependency**, 100% SSR-safe, and compatible with Next.js `useReportWebVitals`.

```tsx
"use client";
import { useEffect } from "react";
import {
  createWebVitalsAnalyticsReporter,
  observeWebVitals,
} from "@abeta.dev/analytics";
import { useAnalytics } from "@abeta.dev/analytics/react";

export function WebVitalsObserver() {
  const { track, consentGranted } = useAnalytics();

  useEffect(() => {
    if (!consentGranted) return;
    const report = createWebVitalsAnalyticsReporter(
      { track },
      { extraMetadata: { surface: "vendor_portal" } }
    );
    return observeWebVitals(report);
  }, [consentGranted, track]);

  return null;
}
```

Or bind directly to Next.js `useReportWebVitals` from `next/web-vitals`:

```tsx
"use client";
import { useMemo } from "react";
import { useReportWebVitals } from "next/web-vitals";
import { createWebVitalsAnalyticsReporter } from "@abeta.dev/analytics";
import { useAnalytics } from "@abeta.dev/analytics/react";

export function NextWebVitalsBridge() {
  const { track } = useAnalytics();
  const report = useMemo(() => createWebVitalsAnalyticsReporter({ track }), [track]);
  useReportWebVitals(report);
  return null;
}
```

`CLS` is automatically scaled (`Math.round(value * 1000)`) while preserving `rawValue`, and every metric is rated (`"good" | "needs-improvement" | "poor"`) against `WEB_VITAL_THRESHOLDS` (`LCP: 2500/4000`, `INP: 200/500`, `CLS: 0.1/0.25`, `FCP: 1800/3000`, `TTFB: 800/1800`).

---

## 4. Scrubbed Error Boundary Reporting (`createErrorBoundaryReporter`)

Route error boundaries (`app/error.tsx`) and React `ErrorBoundary` / `PanelErrorBoundary` components should report unexpected crashes through `createErrorBoundaryReporter`, which automatically scrubs Bearer tokens, JWTs, emails, phone numbers, PAN/Aadhaar patterns, and sensitive metadata keys while keeping only the top component frame.

```tsx
"use client";
import { useEffect, useRef } from "react";
import { createErrorBoundaryReporter } from "@abeta.dev/analytics";
import { useAnalytics } from "@abeta.dev/analytics/react";

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { track, consentGranted } = useAnalytics();
  const reportedErrorRef = useRef<Error | null>(null);

  useEffect(() => {
    if (!consentGranted || reportedErrorRef.current === error) return;
    reportedErrorRef.current = error;
    const report = createErrorBoundaryReporter(
      { track },
      {
        area: "settlement_route",
        scrubSecrets: true,
        metadata: error.digest ? { digest: error.digest } : undefined,
      }
    );
    report(error);
  }, [consentGranted, error, track]);

  return (
    <div role="alert">
      <p>Unable to render this section.</p>
      <button type="button" onClick={reset}>Try again</button>
    </div>
  );
}
```

`createErrorBoundaryReporter` accepts either an analytics `track` sink OR a `createRuntimeErrorWatchdog()` (`captureError`) sink.

---

## 5. End-to-End W3C `traceparent` Correlation (`go-libs` & OTel)

Correlate browser interactions, Next.js Route Handlers, and Go BFF spans in Tempo / Jaeger / Prometheus exemplars using the pure universal W3C Trace Context v00 helpers (`0` browser globals — safe in RSC, Server Actions, Edge, Node, and browsers):

```ts
import {
  createObservabilityHeaders,
  createTraceparent,
  parseTraceparent,
} from "@abeta.dev/analytics";

// Browser fetch / Server Action calling Abeta-dev/go-libs or sdui-bff
const headers = createObservabilityHeaders({ sampled: true });
// => { traceparent: "00-<32-hex-traceId>-<16-hex-parentId>-01", "x-request-id": "<32-hex>" }

const response = await fetch("/api/v1/settlements", {
  method: "POST",
  headers: {
    "content-type": "application/json",
    ...headers,
  },
  body: JSON.stringify({ vendorId: "vnd_42" }),
});

// Server-side validation (strictly rejects all-zero IDs, version ff, malformed hex)
const incoming = parseTraceparent(response.headers.get("traceparent"));
const childHeader = createTraceparent({
  traceId: incoming?.traceId,
  sampled: incoming?.sampled ?? true,
});
```

Pair with `Abeta-dev/go-libs/httpmw` (`RequestID` + OpenTelemetry W3C propagator) and `Abeta-dev/cloud-native-observability` Tempo trace ingestion so frontend field errors, RUM vitals, and backend Go spans share one searchable `traceId`.

---

## 6. Next.js App Router + Feature Module Blueprint

Keep `app/` thin and own vertical product capabilities under `modules/<feature>/`:

```text
examples/nextjs-app-router/
├── app/
│   ├── layout.tsx          # Metadata template, suppressHydrationWarning, <AppProviders>
│   ├── providers.tsx       # "use client" AnalyticsProvider + observeWebVitals + consent bar
│   ├── loading.tsx         # Accessible streaming Suspense skeleton (@abeta.dev/ui/skeleton)
│   ├── error.tsx           # "use client" scrubbed createErrorBoundaryReporter + reset()
│   ├── not-found.tsx       # Accessible 404 convention
│   └── page.tsx            # Thin RSC computing @abeta.dev/india server logic -> mounts module
└── modules/
    └── settlement/
        ├── index.ts        # Public barrel (ONLY cross-boundary import path)
        ├── README.md       # Ownership, routes, server/client split, telemetry contract
        ├── constants/
        │   └── analytics.ts
        └── components/
            └── vendor-checkout.tsx
```

**Architecture Guardrails:**
1. **Cross-boundary imports go strictly through module barrels** (`../modules/settlement`), never deep internal paths.
2. **Server state stays in RSC / query caches; UI state stays local or in module stores** — never mirror server responses into client stores.
3. **Per-leaf Tailwind CSS v4 `@source` scanning**: list only the imported `@abeta.dev/ui/dist/leaves/<leaf>` directories in `app/globals.css` so public routes ship minimal CSS and zero unused heavy peers.
