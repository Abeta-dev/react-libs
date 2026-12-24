# Next.js App Router + Tailwind CSS v4 Starter (`@abeta.dev/*`, Public/SEO + RSC)

Minimal runnable starter demonstrating the modular `@abeta.dev/*` ecosystem (`v0.39.1`) in Next.js App Router with Tailwind CSS v4:

- **Per-leaf Tailwind CSS v4 scanning**: `@import "@abeta.dev/ui/theme.css";` (or collision-free `@abeta.dev/ui/tokens-base.css`) paired with isolated `@source "../node_modules/@abeta.dev/ui/dist/leaves/*";` directives in `app/globals.css` so public routes ship zero unused barrel CSS.
- **React Server Component (`app/page.tsx`)**: runs zero-DOM Indian statutory validation (`validateGSTIN`) and GST/TDS calculations (`calculateGSTSplit`, `calculateTDS`) directly from `@abeta.dev/india` with `0 KB` of client JS.
- **Zero-dependency client leaves (`components/vendor-checkout.tsx`)**: combines zero-dep leaf primitives (`@abeta.dev/ui/button`, `@abeta.dev/ui/card`, `@abeta.dev/ui/badge` — zero `@radix-ui/*`, zero `@base-ui/react`) with `AmountSummaryCardIndia` (`@abeta.dev/india/react`) and `UpiQrCard` (`@abeta.dev/india/upi-qr`).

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

See the complete [Vite 5/6/7/8 & Dual-App Architecture Recipe](../../docs/recipes/vite-and-dual-app-architecture.md) for all three production topologies.
