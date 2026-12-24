# `modules/settlement` Feature Module

Self-contained vertical slice for vendor GST/TDS settlement checkout.

- **Owned Routes**: `/` (`app/page.tsx` mounts `VendorCheckout` via this module barrel)
- **Public Barrel**: `modules/settlement/index.ts` (never import internal component/constant paths from outside the module)
- **Server vs Client Split**:
  - Server statutory verification (`validateGSTIN`, `calculateGSTSplit`, `calculateTDS`, `formatLakhs`) runs inside `app/page.tsx` (React Server Component, `0 KB` client JS).
  - Interactive regime toggle, settlement `useTransition`, and UPI QR presentation live inside `components/vendor-checkout.tsx` (`"use client"`).
- **Field Observability Contract**:
  - Canonical event taxonomy defined in `constants/analytics.ts` via `defineAnalyticsTaxonomy` (`SETTLEMENT_EVENTS`).
  - Dispatched exclusively via `createTypedTracker<SettlementEventPayloads>(useAnalytics())` — zero inline event strings, gated by `AnalyticsProvider` consent.
