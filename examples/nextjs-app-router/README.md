# Next.js App Router + Tailwind CSS v4 Starter (`@abeta.dev/*`, Public/SEO + RSC + Field Observability)

Minimal runnable starter demonstrating the modular `@abeta.dev/*` ecosystem (`v0.39.1` published baseline, plus unreleased field observability primitives targeting the workspace / upcoming `0.40.0` release) in Next.js App Router with Tailwind CSS v4, feature-module boundaries, and consent-gated field observability:

> **Release Note:** Field observability imports (`consentRequired`, `observeWebVitals`, `createWebVitalsAnalyticsReporter`, `createErrorBoundaryReporter`, `defineAnalyticsTaxonomy`, `createTypedTracker`, and reactive `useAnalytics().consentGranted`) are available from this workspace and scheduled for the upcoming `0.40.0` npm release (not yet in published `0.39.1`).

- **App Router Conventions (`app/layout.tsx`, `app/providers.tsx`, `app/loading.tsx`, `app/error.tsx`, `app/not-found.tsx`)**:
  - `app/layout.tsx` configures `metadata.title` (`{ default, template }`), `suppressHydrationWarning`, and wraps `{children}` in `<AppProviders>`.
  - `app/providers.tsx` (`"use client"`) wires `<AnalyticsProvider>` with `consentRequired: true` and `respectDoNotTrack: true`, observes real-user Core Web Vitals via `observeWebVitals` + `createWebVitalsAnalyticsReporter`, and provides an accessible telemetry consent toggle bar.
  - `app/loading.tsx` renders an accessible streaming Suspense skeleton (`@abeta.dev/ui/skeleton`), `app/error.tsx` reports scrubbed route errors via `createErrorBoundaryReporter` with recovery `reset()`, and `app/not-found.tsx` handles missing routes cleanly.
- **Feature-Module Architecture (`modules/settlement/`)**:
  - `app/page.tsx` stays a thin React Server Component computing zero-DOM statutory validation (`validateGSTIN`, `calculateGSTSplit`, `calculateTDS`, `formatLakhs` from `@abeta.dev/india`) and mounting `<VendorCheckout>` strictly through `modules/settlement/index.ts`.
  - `modules/settlement/constants/analytics.ts` defines a frozen canonical `snake_case` taxonomy (`defineAnalyticsTaxonomy`) consumed by `modules/settlement/components/vendor-checkout.tsx` via `createTypedTracker` + `useAnalytics()` and `useTransition`.
- **Per-leaf Tailwind CSS v4 scanning**: `@import "@abeta.dev/ui/theme.css";` (or collision-free `@abeta.dev/ui/tokens-base.css`) paired with isolated `@source "../node_modules/@abeta.dev/ui/dist/leaves/*";` directives in `app/globals.css` so public routes ship zero unused barrel CSS.

## Quick Start

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Pairing Public Next.js Pages with an Internal Vite SSO Portal

Because `@abeta.dev/*` has **zero `next/*` runtime dependencies**, this public Next.js App Router app shares identical UI leaves, design tokens, and statutory utilities with [`examples/vite-react-19`](../vite-react-19/README.md) (for example serving public SEO routes at `/` via Next.js and an internal SSO static Vite SPA at `/admin/`):

- **Single Next.js App (`(public)` + `(internal)`)**: mount `AuthClientProvider`, `PushProvider`, and `<SidebarProvider cookieName="app_sidebar_state" cookiePath="/app">` strictly inside `app/(internal)/layout.tsx` so public routes ship `0 KB` of internal auth/push/DataSheet/PDF JS.
- **Dual-App Monorepo (Next.js `/` + Vite `/admin/`)**: configure `base: "/admin/"` and `abetaVitePlugin()` in the Vite app, enable `skipTrailingSlashRedirect: true` alongside `/admin` → `/admin/` redirects in `next.config.ts` (for Vercel Multi-Zones / reverse-proxy rewrites), scope `<SidebarProvider cookieName="admin_sidebar_state" cookiePath="/admin">`, serve `/admin/sw.js` for subpath-isolated Web Push, and set `excludeScopePaths: ["/admin/"]` (or `self.ABETA_PUSH_EXCLUDE_SCOPES = ["/admin/"]`) on any root `/` public SW.

See the [Frontend Observability & Next.js App Router Architecture Recipe](../../docs/recipes/frontend-observability-and-nextjs-architecture.md) and the [Vite 5/6/7/8 & Dual-App Architecture Recipe](../../docs/recipes/vite-and-dual-app-architecture.md) for complete production blueprints.
