# Vite 5/6/7/8 & Dual-App (Public + Internal) Architecture Recipe

> **Applies to:** `@abeta.dev/*` ecosystem (`v0.39.0`+) — React 18 / 19, Vite 5 / 6 / 7 / 8, Next.js App Router (`>= 15.5.31`), Tailwind CSS v4 (or zero-Tailwind CSS)

This guide explains why the `@abeta.dev/*` packages run identically across **Vite** and **Next.js** without framework-specific forks, compares the **three production topologies** for serving public and internal pages from one shared design system, and gives a copy-pasteable **Vite 5/6/7/8 + Vercel / Nginx / CSP setup checklist**.

---

### Table of Contents

1. [Framework-Agnostic Architecture (`0` Next.js Runtime Dependencies)](#1-framework-agnostic-architecture-0-nextjs-runtime-dependencies)
2. [Three Production Topologies (Public + Internal Pages)](#2-three-production-topologies-public--internal-pages)
   - [Topology Comparison](#topology-comparison)
   - [Topology A — Single Next.js App Router App (`(public)` SSR/RSC + `(internal)` SSO)](#topology-a--single-nextjs-app-router-app-public-ssrrsc--internal-sso)
   - [Topology B — Dual-App Monorepo (Public Next.js SSR/SEO + Internal Vite Static SPA Behind SSO at `/admin/`)](#topology-b--dual-app-monorepo-public-nextjs-ssrseo--internal-vite-static-spa-behind-sso-at-admin)
   - [Vercel Dual-App Deployment (Single-Project Rewrites vs Vercel Multi-Zones)](#vercel-dual-app-deployment-single-project-rewrites-vs-vercel-multi-zones)
   - [Same-Origin HttpOnly + CSRF Cookie Sharing Across Next.js (`/`) & Vite (`/admin/`)](#same-origin-httponly--csrf-cookie-sharing-across-nextjs--and-vite-admin)
   - [Topology C — Single Vite SPA (or Vite + React Router v7 / TanStack Start Hybrid)](#topology-c--single-vite-spa-or-vite--react-router-v7--tanstack-start-hybrid)
3. [Complete Vite 5/6/7/8 Setup Checklist](#3-complete-vite-5678-setup-checklist)
   - [1. `vite.config.ts` with `abetaVitePlugin()` (Rollup, Rolldown & Environment API)](#1-viteconfigts-with-abetaviteplugin-rollup-rolldown--environment-api)
   - [2. Tailwind CSS v4 `@source` Directives (incl. Transitive Domain Packages) & Zero-Tailwind Fallback](#2-tailwind-css-v4-source-directives-incl-transitive-domain-packages--zero-tailwind-fallback)
   - [3. Vite Dev & Production PDF Worker (`PdfCanvasViewer` / `PdfViewer`)](#3-vite-dev--production-pdf-worker-pdfcanvasviewer--pdfviewer)
   - [4. Subpath Web Push Service Worker (`/admin/sw.js`) & Root Exclusion](#4-subpath-web-push-service-worker-adminswjs--root-exclusion)
   - [5. Production CSP Baseline](#5-production-csp-baseline)
   - [6. Framework-Safe Environment Variables & Next.js `transpilePackages` Note](#6-framework-safe-environment-variables--nextjs-transpilepackages-note)
4. [Pre-Ship Verification Checklist](#4-pre-ship-verification-checklist)

---

## 1. Framework-Agnostic Architecture (`0` Next.js Runtime Dependencies)

All 8 modular scoped packages — the 7 universal/browser runtime packages (`@abeta.dev/core`, `@abeta.dev/ui`, `@abeta.dev/india`, `@abeta.dev/talent`, `@abeta.dev/auth`, `@abeta.dev/analytics`, `@abeta.dev/push`) plus the zero-dependency Node stdio MCP server (`@abeta.dev/mcp`), together with **`132` standalone per-leaf UI micro-bundles** (`99` zero-dependency leaves under `dist/leaves/<leaf>/`) and **`@abeta.dev/core/vite`** — work identically across Vite 5/6/7/8 and Next.js App Router with **zero `-vite` or `-next` forks**.

| Architectural Guarantee | Why It Matters Across Vite & Next.js | CI Enforcement |
| :--- | :--- | :--- |
| **`0` Next.js & `0` `@radix-ui/*` runtime deps** | No `next/*` router/image/headers or `next-themes` coupling anywhere in the tree; floating overlays use a single optional `@base-ui/react` peer while `99` UI leaves need zero headless-UI peers. | `npm run check:leaf-imports` + `COMPATIBILITY.md` compiled-dist check |
| **AST browser-runtime `process` safety** | Every compiled `.js`/`.cjs` bundle across all 7 browser packages contains `0` unguarded `process` identifiers or non-optional `globalThis`/`window`/`self.process.*` chains — preventing `ReferenceError: process is not defined` in native Vite/ESM browsers. | `scripts/process-safety-checker.mjs` inside `npm run check:leaf-imports` |
| **Zero module-level DOM access** | `window`, `document`, `navigator`, and `localStorage` are never evaluated at import time; hooks return deterministic SSR snapshots (`SSR_DEFAULT_PLATFORM_INFO`, `SSR_DEFAULT_CONNECTION_QUALITY`) and sync in `useEffect`. | `npm run check:ssr` (real React 19 `hydrateRoot` smoke) |
| **Three-tier runtime boundaries** | Pure universal modules (`@abeta.dev/core/utils`, `@abeta.dev/india`, `@abeta.dev/auth/core`, `@abeta.dev/analytics`, `@abeta.dev/push`) stay free of `'use client'`; interactive UI lives on `'use client'` leaves; `pdfjs-dist` workers stay isolated on `./pdf` & `./pdf-canvas`. | `npm run check:directives` (`scripts/verify-directives.mjs`) |
| **Zero-warning Vite 5–8 bundler support** | `@abeta.dev/core/vite` (`abetaVitePlugin()`, `enforce: "post"`) silences benign `'use client'` `MODULE_LEVEL_DIRECTIVE` notices across Vite 5–7 Rollup (`onwarn` + optional `onLog`), Vite 8 Rolldown (`onLog`), and Vite 6–8 `configEnvironment` (SSR / multi-environment builds) without dropping real warnings. | `packages/core/src/__tests__/vite.test.ts` + packed Vite fixtures |

---

## 2. Three Production Topologies (Public + Internal Pages)

Teams often serve public SEO/marketing pages and authenticated internal workspaces (vendor portals, ops consoles, admin tools) using the same `@abeta.dev/*` component library and design tokens. Choose the topology that fits your deployment model:

### Topology Comparison

| Dimension | Topology A: Single Next.js App Router | Topology B: Dual-App Monorepo (Next.js Public + Vite Internal SPA) | Topology C: Single Vite SPA (or Vite Hybrid SSR) |
| :--- | :--- | :--- | :--- |
| **Public Pages** | Next.js `(public)` RSC + zero-dep UI leaves | Next.js App Router SSR/ISR at `/` | Lightweight public Vite route chunks (or React Router v7 / TanStack Start SSR) |
| **Internal SSO App** | Next.js `(internal)` `'use client'` layout | Static Vite SPA on CDN/S3/Nginx at `/admin/` (`0` Node runtime) | Code-split via `lazyWithRetry` behind auth guard |
| **Design Token Parity** | Single `@abeta.dev/ui/theme.css` (or `tokens-base.css`) | Identical `@abeta.dev/*` packages + CSS tokens in both apps | Single `@abeta.dev/ui/theme.css` or `style.css` |
| **Best Fit** | Unified deployment & shared BFF/Server Actions | Independent deploy cadence, static CDN internal console, strict bundle & blast-radius isolation | Fast SPA-first apps or non-Next.js Vite meta-frameworks |

---

### Topology A — Single Next.js App Router App (`(public)` SSR/RSC + `(internal)` SSO)

Keep public routes in an App Router route group `(public)` that renders **pure React Server Components** plus zero-dependency leaves (`@abeta.dev/ui/button`, `@abeta.dev/ui/card`, `@abeta.dev/ui/badge`, `@abeta.dev/india`, `@abeta.dev/core/utils`). Mount authenticated providers and heavy enterprise leaves strictly inside `(internal)/layout.tsx`:

```text
app/
├── globals.css                      # @import "tailwindcss"; @import "@abeta.dev/ui/theme.css"; + @source
├── (public)/
│   ├── layout.tsx                   # Pure RSC shell — zero auth/push/grid/PDF JS
│   └── page.tsx                     # @abeta.dev/india + @abeta.dev/ui/{button,card,badge}
└── (internal)/
    ├── layout.tsx                   # Reads server sidebar cookie -> renders InternalShell ('use client')
    ├── internal-shell.tsx           # AuthClientProvider + PushProvider + SidebarProvider
    ├── invoices/page.tsx            # @abeta.dev/ui/data-sheet
    └── contracts/page.tsx           # @abeta.dev/ui/pdf-canvas
```

```tsx
// app/(internal)/layout.tsx (Server Component — zero hydration flash for Sidebar)
import { cookies } from "next/headers";
import { InternalShell } from "./internal-shell";

export default async function InternalLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const defaultOpen = cookieStore.get("app_sidebar_state")?.value !== "false";

  return <InternalShell defaultSidebarOpen={defaultOpen}>{children}</InternalShell>;
}
```

```tsx
// app/(internal)/internal-shell.tsx
"use client";

import * as React from "react";
import { AuthClientProvider } from "@abeta.dev/auth/react";
import { PushClient, VapidPushAdapter, createBffPushTransport } from "@abeta.dev/push";
import { PushProvider, NotificationBellInbox } from "@abeta.dev/push/react";
import { SidebarProvider } from "@abeta.dev/ui/sidebar";
import { authClient } from "@/lib/auth-client";

export function InternalShell({
  defaultSidebarOpen,
  children,
}: {
  defaultSidebarOpen: boolean;
  children: React.ReactNode;
}) {
  const pushClient = React.useMemo(
    () =>
      new PushClient({
        // Auto-infers scope '/app/' and isolates notification clicks/relay to /app/* tabs
        adapter: new VapidPushAdapter({ serviceWorkerUrl: "/app/sw.js" }),
        transport: createBffPushTransport({
          baseUrl: process.env.NEXT_PUBLIC_BFF_URL ?? "/api",
          getHeaders: async (opts): Promise<Record<string, string>> => {
            const token = opts?.forceRefresh
              ? await authClient.refresh()
              : await authClient.getAccessToken();
            return token ? { Authorization: `Bearer ${token}` } : {};
          },
        }),
        consentVersion: "v1.0",
      }),
    [],
  );

  return (
    <AuthClientProvider client={authClient}>
      <PushProvider client={pushClient}>
        <SidebarProvider
          defaultOpen={defaultSidebarOpen}
          cookieName="app_sidebar_state"
          cookiePath="/app"
        >
          <header className="flex items-center justify-end p-3">
            <NotificationBellInbox channelScope="internal-app" />
          </header>
          <main className="flex-1">{children}</main>
        </SidebarProvider>
      </PushProvider>
    </AuthClientProvider>
  );
}
```

**Bundle result:** Because `(public)` never imports `AuthClientProvider`, `PushProvider`, `SidebarProvider`, `DataSheet`, or `PdfCanvasViewer`, public pages ship **`0 KB`** of internal SSO, `@tanstack/react-table`, Web Push, or `pdfjs-dist` JavaScript.

---

### Topology B — Dual-App Monorepo (Public Next.js SSR/SEO + Internal Vite Static SPA Behind SSO at `/admin/`)

When your public site needs Next.js SSR/SEO at `/` while your internal admin or vendor console benefits from a **pure static Vite SPA** deployed to S3 + CloudFront, Cloudflare Pages, or Nginx at `/admin/` (**zero Node server runtime**), both apps consume the exact same `@abeta.dev/*` packages and Tailwind CSS v4 tokens (`@abeta.dev/ui/theme.css` or collision-free `@abeta.dev/ui/tokens-base.css`):

```text
                       https://app.example.com
                                 │
                   ┌─────────────┴─────────────┐
                   │   Reverse Proxy / CDN     │
                   │ (Nginx / CloudFront / ALB)│
                   └──────┬──────────────┬─────┘
                          │              │
        /* (public)       ▼              ▼       /admin/* (internal SSO)
          ┌───────────────────────┐   ┌─────────────────────────────────┐
          │  apps/web (Next.js)   │   │  apps/admin (Vite Static SPA)   │
          │  SSR/ISR + RSC leaves │   │  base: '/admin/' (S3 / Nginx)   │
          │  @abeta.dev/ui/*      │   │  @abeta.dev/ui/* + data-sheet   │
          │  @abeta.dev/india     │   │  @abeta.dev/{auth,push,talent}  │
          └───────────────────────┘   └─────────────────────────────────┘
```

#### Same-Origin Reverse-Proxy Isolation Checklist

When two apps share the same origin (`https://app.example.com`), browser cookies, `localStorage`, `BroadcastChannel`, and Service Workers are **origin-scoped by default**. Apply all six isolation controls in `apps/admin`:

1. **Vite Subpath Base (`vite.config.ts`)**:
   Set `base: "/admin/"` so static chunks, CSS, `import.meta.env.BASE_URL`, and PDF worker URLs resolve under `/admin/`.
2. **Subpath Service Worker (`/admin/sw.js`) & Root Exclusion**:
   Place `node_modules/@abeta.dev/push/templates/sw.js` in `apps/admin/public/sw.js` (served at `/admin/sw.js`) and initialize `new VapidPushAdapter({ serviceWorkerUrl: `${import.meta.env.BASE_URL}sw.js` })`.
   - `VapidPushAdapter` and `FcmPushAdapter` automatically infer and trailing-slash-normalize `scope: "/admin/"` and use exact-scope lookup (`findExactScopedRegistration`), so a root `"/"` Service Worker on the public Next.js site never shadows `/admin/`.
   - Both `attachWebPushHandlers` (`@abeta.dev/push/sw`) and the copyable `templates/sw.js` / `templates/firebase-messaging-sw.js` templates derive default `clickPath` (`"/admin/"`) from `self.registration.scope`, partition `abeta_push_meta` IndexedDB keys by scope (`device:/` vs `device:/admin/`), enforce **subpath confinement on `notificationclick`** (relative paths outside `/admin/` such as `/#profile` or `/invoices` fall back to `/admin/` so an admin tab is never evicted to public `/`), tag all relayed messages with `scopePath` (verified alongside `event.source.scriptURL` inside `PushClient` and `VapidPushAdapter`), and persist subpath BFF base paths (`apiBaseUrl`, e.g. `https://app.example.com/api/admin`) alongside `apiOrigin`.
   - When the public Next.js site ALSO registers a root `/sw.js`, configure `excludeScopePaths: ["/admin/"]` in `attachWebPushHandlers(...)` (or set `self.ABETA_PUSH_EXCLUDE_SCOPES = ['/admin/']` / `DEFAULT_EXCLUDE_SCOPE_PATHS = ['/admin/']` in `public/sw.js`) so the root Service Worker never steals focus from or relays public notifications into `/admin/*` tabs.
3. **Scoped Sidebar Cookie (`SidebarProvider`)**:
   Pass `cookieName="admin_sidebar_state"` and `cookiePath="/admin"` so sidebar state is strictly partitioned from public cookies (RFC 6265 validated; invalid values emit a dev warning and skip cookie writes rather than silently widening scope to `path="/"` or `"sidebar_state"`; `; SameSite=Lax` always set; `; Secure` automatically added over HTTPS; cookie sync happens inside `useEffect` for zero React 19 hydration mismatches).
4. **Scoped Push Storage, BroadcastChannel & SSE Leader Election**:
   Configure `PushClient` with distinct keys so same-origin tabs never cross-talk:
   ```ts
   const pushClient = new PushClient({
     adapter: new VapidPushAdapter({ serviceWorkerUrl: `${import.meta.env.BASE_URL}sw.js` }),
     transport: createBffPushTransport({
       baseUrl: import.meta.env.VITE_BFF_URL ?? "/api/admin",
       getHeaders: async (opts): Promise<Record<string, string>> => {
         const token = opts?.forceRefresh
           ? await authClient.refresh()
           : await authClient.getAccessToken();
         return token ? { Authorization: `Bearer ${token}` } : {};
       },
     }),
     deviceIdStorageKey: "admin_push_device_id",
     broadcastChannelName: "admin-push-sync",
     consentVersion: "v1.0",
   });
   ```
   Pair with `<NotificationBellInbox channelScope={`admin:${tenantId}:${userId}`} />` to isolate cross-tab SSE leader election.
5. **Origin-Locked Auth Transport (`@abeta.dev/auth/core`)**:
   Pin `createAuthenticatedFetch` to `window.location.origin` (same-origin reverse-proxied BFF) or your exact BFF origin so Bearer tokens are never sent off-origin and redirects fail closed (`redirect: "error"`):
   ```ts
   import { AuthClient, createAuthenticatedFetch } from "@abeta.dev/auth/core";

   export const authClient = new AuthClient({
     adapter: adminAuthAdapter,
     csrf: adminCsrfProvider,
   });

   // Fails closed if any caller attempts a cross-origin URL or 3xx redirect
   export const adminApi = createAuthenticatedFetch(authClient, window.location.origin);
   ```
6. **Reverse-Proxy SPA Fallback & Cache Headers (Nginx Example)**:
   ```nginx
   location = /admin {
     return 308 /admin/;
   }

   location /admin/assets/ {
     alias /var/www/admin/dist/assets/;
     add_header Cache-Control "public, max-age=31536000, immutable";
   }

   location = /admin/sw.js {
     alias /var/www/admin/dist/sw.js;
     add_header Cache-Control "no-cache";
     add_header Service-Worker-Allowed "/admin/";
   }

   location /admin/ {
     alias /var/www/admin/dist/;
     try_files $uri $uri/ /admin/index.html;
     add_header Cache-Control "no-cache";
   }
   ```

#### Vercel Dual-App Deployment (Single-Project Rewrites vs Vercel Multi-Zones)

When hosting the public Next.js app on **Vercel** alongside the Vite static SPA at `/admin/`, choose between two supported patterns:

- **Option 1 — Vercel Multi-Zones (Recommended for Independent Deploys):** Deploy `apps/admin` as its own static Vercel project (`https://admin-spa.internal.vercel.app`) with Vite `base: "/admin/"` (keeping Vite's default `build.outDir: "dist"`, which emits `assets/*`, `sw.js`, `icons/*`, and `index.html` at the static root of `ADMIN_ORIGIN`), then proxy `/admin` from the public Next.js `next.config.ts` using `rewrites()` + `headers()` below. No duplicate SPA rewrite is needed in `apps/admin/vercel.json` because `next.config.ts` already rewrites client routes to `${ADMIN_ORIGIN}/index.html`. (If you instead set Vite `build.outDir: "dist/admin"` so files live under `/admin/*` on `ADMIN_ORIGIN`, prefix the `destination` paths below with `/admin/`.) Each app deploys independently on its own Git push without rebuilding the other.
- **Option 2 — Single-Project Build Output:** Run `npm run --workspace=apps/admin build` before `next build`, copy `apps/admin/dist` into `apps/web/public/admin/`, keep `skipTrailingSlashRedirect: true` + `redirects()` + `headers()` below, and use a `fallback` rewrite from `/admin/:path*` to `/admin/index.html` (Next.js serves static files from `public/admin/` before `fallback` rewrites). Simpler CI, shared preview URLs, single Vercel project.

```ts
// apps/web/next.config.ts
import type { NextConfig } from "next";

const ADMIN_ORIGIN = process.env.ADMIN_SPA_ORIGIN ?? "https://admin-spa.example.internal";

const nextConfig: NextConfig = {
  // Required when redirecting bare /admin -> /admin/: without this flag, Next.js's
  // default trailing-slash normalization (308 /admin/ -> /admin) creates an infinite redirect loop.
  skipTrailingSlashRedirect: true,

  // Redirect bare /admin -> /admin/ so relative assets & Service Worker scope align cleanly
  async redirects() {
    return [
      {
        source: "/admin",
        destination: "/admin/",
        permanent: false,
      },
    ];
  },

  async headers() {
    return [
      {
        source: "/admin/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache" },
          { key: "Service-Worker-Allowed", value: "/admin/" },
        ],
      },
      {
        source: "/admin/assets/:path*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
    ];
  },

  async rewrites() {
    return {
      beforeFiles: [
        // 1. Forward static Vite assets, icons, and /admin/sw.js to Vite's dist/ root on ADMIN_ORIGIN
        {
          source: "/admin/assets/:path*",
          destination: `${ADMIN_ORIGIN}/assets/:path*`,
        },
        {
          source: "/admin/sw.js",
          destination: `${ADMIN_ORIGIN}/sw.js`,
        },
        {
          source: "/admin/icons/:path*",
          destination: `${ADMIN_ORIGIN}/icons/:path*`,
        },
        // 2. SPA fallback for client-side routes under /admin/*
        {
          source: "/admin/",
          destination: `${ADMIN_ORIGIN}/index.html`,
        },
        {
          source: "/admin/:path*",
          destination: `${ADMIN_ORIGIN}/index.html`,
        },
      ],
    };
  },
};

export default nextConfig;
```

> [!IMPORTANT]
> **Trailing-Slash Loop & Static-File Order:** Always enable `skipTrailingSlashRedirect: true` alongside the `/admin` → `/admin/` redirect so Next.js never bounces `/admin/` back to `/admin`. Always place `/admin/assets/:path*`, `/admin/sw.js`, and `/admin/icons/:path*` **above** the catch-all `/admin/:path* -> ${ADMIN_ORIGIN}/index.html` rewrite so hashed JS/CSS chunks and the Service Worker script never receive `text/html` (which triggers MIME-type and SW registration errors). For single-project builds with assets copied to `public/admin/`, use `fallback` rewrites (or omit the asset rewrites since Next.js serves `public/` before `fallback` rewrites) and rewrite `/admin/:path*` to `/admin/index.html`.

#### Same-Origin HttpOnly + CSRF Cookie Sharing Across Next.js (`/`) & Vite (`/admin/`)

Because Next.js (`/`) and the Vite SPA (`/admin/`) are reverse-proxied behind the **exact same origin** (`https://app.example.com`), both surfaces can seamlessly share one BFF session without storing tokens in `localStorage`:

1. **Refresh Token Cookie (BFF-issued):** Set `HttpOnly; Secure; SameSite=Lax; Path=/api/v1/auth` (or `Path=/api`) so the browser automatically attaches the refresh cookie to both Next.js Server Component / client refreshes and Vite `/admin/` BFF refreshes, while keeping JavaScript unable to read it.
2. **Double-Submit CSRF Cookie (`__Host-csrf` or `csrf_token`):** Set `Secure; SameSite=Lax; Path=/` (non-`HttpOnly`) so `@abeta.dev/auth/core`'s `CsrfProvider` can read the token and echo it in `X-CSRF-Token` on `POST`/`PUT`/`PATCH`/`DELETE` mutations from either `/` or `/admin/`.
3. **In-Memory Access Tokens + Cross-Tab Invalidation:** Instantiate `AuthClient` (`@abeta.dev/auth/core`) in each app; access tokens stay strictly in memory, `createAuthenticatedFetch(authClient, window.location.origin)` pins all API calls to the shared origin (`redirect: "error"`), and `createSessionHint` (`@abeta.dev/auth/core`) + `BroadcastChannel` propagate sign-out immediately across public and `/admin/` tabs.
4. **Scoped Non-Auth State:** Keep non-auth UI/push state strictly partitioned per surface (`SidebarProvider` `cookiePath="/admin"`, `PushClient` `deviceIdStorageKey` + `broadcastChannelName` + automatic `device:${scopePath}` IndexedDB keys, and `<NotificationBellInbox channelScope="admin:..." />`).

---

### Topology C — Single Vite SPA (or Vite + React Router v7 / TanStack Start Hybrid)

In a single Vite application serving both public landing pages and authenticated workspaces, split heavy internal routes with **`lazyWithRetry`** (`@abeta.dev/core/hooks`) and install **`createChunkRecoveryHandler().attachWindowListeners()`** (`@abeta.dev/core/utils`) once at client bootstrap so post-deploy stale chunks recover cleanly without infinite reload loops:

```tsx
// src/main.tsx
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createChunkRecoveryHandler } from "@abeta.dev/core/utils";
import { initPwaInstallCapture } from "@abeta.dev/core/hooks";
import "./index.css";
import { App } from "./App";

// 1. Capture early beforeinstallprompt events before React mounts
initPwaInstallCapture();

// 2. Recover Vite `vite:preloadError`, dynamic import errors, and deferred offline reloads
const chunkRecovery = createChunkRecoveryHandler({ cooldownMs: 30_000 });
chunkRecovery.attachWindowListeners();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
```

```tsx
// src/routes/app-routes.tsx
import { Suspense } from "react";
import { lazyWithRetry } from "@abeta.dev/core/hooks";
import { LoadingState } from "@abeta.dev/ui/loading-state";
import { PublicLandingPage } from "./public-landing";

// Heavy SSO, DataSheet, Push, and PDF modules stay off the initial public bundle
const InternalWorkspaceApp = lazyWithRetry(() => import("./internal-workspace"));

export function AppRouter({ isInternalRoute }: { isInternalRoute: boolean }) {
  if (!isInternalRoute) {
    return <PublicLandingPage />;
  }

  return (
    <Suspense fallback={<LoadingState label="Loading workspace..." />}>
      <InternalWorkspaceApp />
    </Suspense>
  );
}
```

> [!TIP]
> **Vite SSR / React Router v7 / TanStack Start Hybrid:** Because `@abeta.dev/*` packages perform **zero module-level DOM access**, you can prerender or SSR public routes directly in Vite (`vite build --ssr`) while keeping `createChunkRecoveryHandler().attachWindowListeners()` and `initPwaInstallCapture()` inside the browser entry (`entry.client.tsx`).

---

## 3. Complete Vite 5/6/7/8 Setup Checklist

### 1. `vite.config.ts` with `abetaVitePlugin()` (Rollup, Rolldown & Environment API)

Install Vite, React, Tailwind CSS v4 Vite plugin, and `@abeta.dev/core`:

```bash
npm install @abeta.dev/core @abeta.dev/ui lucide-react
npm install -D vite @vitejs/plugin-react tailwindcss @tailwindcss/vite
```

Configure `vite.config.ts`:

```ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { abetaVitePlugin } from "@abeta.dev/core/vite";

export default defineConfig({
  // Set to "/admin/" for subpath deployments; omit or use "/" for root deployments
  base: "/admin/",
  plugins: [
    react(),
    tailwindcss(),
    // Zero-dependency plugin (`enforce: "post"`):
    // - Vite 5/6/7 (Rollup): chains `build.rollupOptions.onwarn` (and `rollupOptions.onLog` when configured)
    // - Vite 8 (Rolldown):   chains `build.rolldownOptions.onLog`
    // - Vite 6/7/8 SSR/Multi-Env: implements `configEnvironment` so per-environment handlers stay clean too
    abetaVitePlugin(),
  ],
});
```

> [!NOTE]
> **How `abetaVitePlugin()` stays conflict-free across Vite 5–8:**
> - Runs with `enforce: "post"`, accepts Vite 5/6/7/8 `ConfigPluginContext` shapes (including Vite 7's `{ rollupVersion, viteVersion }` without `rolldownVersion`) cleanly under `tsc --strict` and `exactOptionalPropertyTypes: true`, and inspects `this.meta?.rolldownVersion`.
> - On **Vite 8 (Rolldown)**, both `config` and `configEnvironment` return only `build.rolldownOptions.onLog` (never touching `rollupOptions`, avoiding Rolldown deprecation/conflict warnings) and chain any existing `onLog` handler via `createUseClientOnLog` without double-wrapping.
> - On **Vite 5/6/7 (Rollup)**, both `config` and `configEnvironment` return `build.rollupOptions.onwarn` (via `createUseClientOnWarn`) and ALSO chain `build.rollupOptions.onLog` (via `createUseClientOnLog`) whenever the user or an earlier plugin configured Rollup 4 `onLog`.
> - Only `MODULE_LEVEL_DIRECTIVE` notices referencing `'use client'` / `"use client"` on the header line are filtered (`isUseClientDirectiveWarning`); all other warnings (circular dependencies, `"use server"`, missing exports) still surface normally.

---

### 2. Tailwind CSS v4 `@source` Directives (incl. Transitive Domain Packages) & Zero-Tailwind Fallback

Tailwind CSS v4 resolves `@source` paths **relative to the CSS file containing the directive**.

#### Option A: Tailwind CSS v4 (Standard `theme.css` or Collision-Free `tokens-base.css`)

```css
/* src/index.css */
@import "tailwindcss";
@import "@abeta.dev/ui/theme.css";
/* Or use the collision-free adapter when your app defines custom --color-accent / --font-sans / --color-chart-* tokens:
   @import "@abeta.dev/ui/tokens-base.css"; */

/* Full-package @source (adjust "../" depth if hoisted in a monorepo, e.g. "../../../node_modules/...") */
@source "../node_modules/@abeta.dev/ui";
@source "../node_modules/@abeta.dev/india";
@source "../node_modules/@abeta.dev/talent";
@source "../node_modules/@abeta.dev/auth";
@source "../node_modules/@abeta.dev/push";
```

When importing only individual `@abeta.dev/ui/<leaf>` subpaths (for example on lightweight public pages or strict CSS budgets), point `@source` strictly to each leaf's isolated `dist/leaves/<leaf>` directory so unused sibling classes are never scanned:

```css
/* src/index.css — minimal per-leaf Tailwind v4 scanning */
@import "tailwindcss";
@import "@abeta.dev/ui/tokens-base.css";

@source "../node_modules/@abeta.dev/ui/dist/leaves/button";
@source "../node_modules/@abeta.dev/ui/dist/leaves/card";
@source "../node_modules/@abeta.dev/ui/dist/leaves/data-sheet";
@source "../node_modules/@abeta.dev/ui/dist/leaves/pdf-canvas";
@source "../node_modules/@abeta.dev/auth";
@source "../node_modules/@abeta.dev/push";
```

> [!TIP]
> **Transitive `@source` for Domain Packages (`@abeta.dev/india`, `@abeta.dev/talent`):** Because `@abeta.dev/india/react` and `@abeta.dev/talent` compose `@abeta.dev/ui/<leaf>` subpaths internally (for example `card`, `badge`, `button`, `dialog`, `select`, `tooltip`, `progress`), declare `@source` for BOTH the domain package's `dist` (`../node_modules/@abeta.dev/india/dist`, `../node_modules/@abeta.dev/talent/dist`) AND either the transitive `@abeta.dev/ui/dist/leaves/<leaf>` directories or `@source "../node_modules/@abeta.dev/ui";` so none of the inner UI primitive utilities are pruned in production CSS.

#### Option B: Zero-Tailwind Fallback (`@abeta.dev/ui/style.css`)

If your Vite SPA does not run Tailwind CSS (or uses Tailwind v3 / plain CSS), omit `@tailwindcss/vite` and import the precompiled cascade-layered stylesheet (`@layer abeta-ui`) once in `src/main.tsx`:

```tsx
// src/main.tsx
import "@abeta.dev/ui/style.css";
```

---

### 3. Vite Dev & Production PDF Worker (`PdfCanvasViewer` / `PdfViewer`)

`@abeta.dev/ui/pdf-canvas` and `@abeta.dev/ui/pdf` ship **zero external CDN worker URLs** (`unpkg.com` is banned in CI) and default to `sandboxed = true`. In Vite, bundle the local `pdfjs-dist` worker using `new URL(..., import.meta.url)`:

```tsx
import * as pdfjsLib from "pdfjs-dist";
import { PdfCanvasViewer } from "@abeta.dev/ui/pdf-canvas";

// Resolves to loopback http://localhost:<port>/... (or http://admin.localhost:<port>/...) in `vite dev`
// and to a hashed same-origin asset URL under `base` in `vite build`.
const pdfWorkerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

export function ContractDocumentViewer({ url }: { url: string }) {
  return (
    <PdfCanvasViewer
      file={url}
      pdfjsLib={pdfjsLib}
      workerSrc={pdfWorkerSrc}
      sandboxed
      showDownload
      showPrint
    />
  );
}
```

`isSafePdfWorkerSrc()` (`@abeta.dev/ui/pdf-canvas`) permits relative paths and credential-free `https:` URLs everywhere, and permits **loopback `http:` dev URLs** (`http://localhost`, RFC 6761 `http://*.localhost`, `http://127.0.0.1`, `http://[::1]`) **strictly when the host page itself is served over a local `http:` loopback dev origin** — rejecting all `http:` worker/cMap URLs on `https:` production pages alongside `javascript:`, `data:`, `blob:`, non-loopback `http:`, and protocol-relative `//` URLs.

---

### 4. Subpath Web Push Service Worker (`/admin/sw.js`) & Root Exclusion

1. Copy the hardened zero-dependency Service Worker template into your Vite `public/` directory:
   ```bash
   cp node_modules/@abeta.dev/push/templates/sw.js public/sw.js
   ```
   With `base: "/admin/"`, Vite serves `public/sw.js` at `/admin/sw.js` in both `vite dev` and `vite build` (`dist/sw.js`).
2. Pass the subpath-aware URL to `VapidPushAdapter` (or `FcmPushAdapter`):
   ```ts
   import { PushClient, VapidPushAdapter, createBffPushTransport } from "@abeta.dev/push";

   const swUrl = `${import.meta.env.BASE_URL}sw.js`; // "/admin/sw.js" when base: "/admin/"

   export const pushClient = new PushClient({
     // `scope` auto-infers and normalizes trailing slash: "/admin/sw.js" -> "/admin/"
     adapter: new VapidPushAdapter({ serviceWorkerUrl: swUrl }),
     transport: createBffPushTransport({ baseUrl: import.meta.env.VITE_BFF_URL ?? "/api/admin" }),
     deviceIdStorageKey: "admin_push_device_id",
     broadcastChannelName: "admin-push-sync",
     consentVersion: "v1.0",
   });
   ```
3. **Automatic subpath protections inside `templates/sw.js` and `attachWebPushHandlers` (`@abeta.dev/push/sw`)**:
   - **Auto-inferred trailing-slash scope:** `VapidPushAdapter` and `FcmPushAdapter` normalize `scope` (`"/admin"` → `"/admin/"`) before calling `navigator.serviceWorker.register` and look up existing registrations by exact scope (ignoring any parent `"/"` registration).
   - **Scope-partitioned IndexedDB & BFF subpath base URL:** `PushClient` persists `deviceId`, `platform`, `vapidPublicKey`, `apiOrigin`, and subpath `apiBaseUrl` (e.g. `https://app.example.com/api/admin`) under `device:${scopePath}` (`device:/` vs `device:/admin/`), so logging out of `/admin/` never wipes root `'/'` metadata and vice versa.
   - **Scope-confined `notificationclick` & parallel click receipts:** Relative click paths outside `scopePath` (e.g. `/#profile` or `/invoices` under `/admin/sw.js`) fall back safely to `/admin/`, and delivery/click receipts run concurrently (`Promise.all`) with `client.focus()` / `clients.openWindow()` using bounded `AbortSignal.timeout(4000)` so slow networks never stall notification opening.
   - **Subpath-bounded Window-client isolation & root exclusion:** Foreground `ABETA_PUSH_FOREGROUND`, `ABETA_PUSH_RECEIPT`, and `ABETA_PUSH_SUBSCRIPTION_ROTATED` messages carry `scopePath` and are verified against both `message.scopePath` and `event.source.scriptURL` inside `PushClient` and `VapidPushAdapter`. For root `'/'` SWs sharing an origin with `/admin/`, pass `excludeScopePaths: ['/admin/']` (or configure `DEFAULT_EXCLUDE_SCOPE_PATHS = ['/admin/']` / `self.ABETA_PUSH_EXCLUDE_SCOPES = ['/admin/']` in `public/sw.js`) so public pushes never target `/admin/*` tabs.

---

### 5. Production CSP Baseline

All `@abeta.dev/*` packages work under strict Content Security Policy without `unsafe-eval` or third-party CDN worker origins. Baseline directives for dual-app deployments using `@abeta.dev/{ui,auth,push,analytics}` + `@abeta.dev/ui/pdf-canvas`:

```http
Content-Security-Policy:
  default-src 'self';
  script-src 'self';
  style-src 'self' 'unsafe-inline';
  worker-src 'self';
  connect-src 'self' https://api.example.com;
  img-src 'self' data: blob:;
  frame-src 'self' blob:;
  font-src 'self';
  object-src 'none';
  base-uri 'self';
  frame-ancestors 'none';
```

- **`worker-src 'self'`**: Permits bundled local `pdf.worker.min.mjs` and Service Workers (`/sw.js`, `/admin/sw.js`) without external CDNs (`unpkg.com` is never referenced).
- **`connect-src 'self' <bff-origin>`**: Covers authenticated BFF fetches, SSE inbox streams (`/api/v1/notifications/stream`), and analytics/push receipt beacons. (If opting into `@abeta.dev/push/fcm`, also allow Firebase endpoints per Google FCM docs.)
- **`img-src 'self' data: blob:`**: Supports inline ThumbHash data URLs (`thumbHashToDataUrl`), QR canvas/data URLs (`UpiQrCard`), and client-side compressed raster previews (`compressImageBlob`).
- **`frame-src 'self' blob:`**: Required when `showPrint` is enabled on `PdfCanvasViewer` / `PdfViewer`, which prints verified `%PDF-` blobs inside a hidden same-origin `blob:` iframe (`triggerPdfPrint`). Omit `blob:` from `frame-src` if PDF printing is disabled.

---

### 6. Framework-Safe Environment Variables & Next.js `transpilePackages` Note

Vite replaces `import.meta.env.*` statically at build time and does **not** polyfill Node's `process` global in the browser. Avoid bare `process.env.*` in shared or Vite client code:

```ts
// Framework-safe development check (works in Vite 5-8 AND Next.js without ReferenceError)
export const isDev =
  Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV) ||
  (typeof process !== "undefined" && process.env?.NODE_ENV === "development");

// Vite app env var:    import.meta.env.VITE_BFF_URL
// Next.js app env var: process.env.NEXT_PUBLIC_BFF_URL
```

> [!NOTE]
> **Next.js `transpilePackages`:** All published `@abeta.dev/*` packages ship prebuilt dual ESM/CJS bundles (`dist/*.js`, `dist/*.cjs`) with explicit `'use client'` boundaries, so **`transpilePackages` is NOT required** in `next.config.ts` when consuming published packages from npm / GitHub Packages. Add an internal monorepo package to `transpilePackages` only if you link raw `.ts`/`.tsx` workspace source directly instead of built `dist/` artifacts.

---

## 4. Pre-Ship Verification Checklist

- [ ] `vite.config.ts` includes `abetaVitePlugin()` from `@abeta.dev/core/vite` (`0` benign `'use client'` warnings in `vite build` and `vite build --ssr` on Vite 5–7 Rollup and Vite 8 Rolldown).
- [ ] CSS `@source` paths are verified relative to the CSS file (including `@abeta.dev/push`, `@abeta.dev/auth`, and transitive `@abeta.dev/ui` leaves when using `@abeta.dev/india` / `@abeta.dev/talent`).
- [ ] Zero bare `process.env.*` references remain in Vite browser code.
- [ ] Next.js apps run a patched release (`next >= 15.5.31`) and configure `Service-Worker-Allowed: /admin/` + `Cache-Control: no-cache` on `/admin/sw.js` and `immutable` caching on `/admin/assets/:path*`.
- [ ] For dual-app same-origin deployments at `/admin/`: `base: "/admin/"`, `/admin/sw.js` scope `"/admin/"`, root `/sw.js` `excludeScopePaths: ["/admin/"]` (if present), `SidebarProvider` `cookieName` + `cookiePath="/admin"`, `PushClient` `deviceIdStorageKey` + `broadcastChannelName`, `NotificationBellInbox` `channelScope`, and `createAuthenticatedFetch(authClient, window.location.origin)` are all configured.
- [ ] Production CSP includes `worker-src 'self'`, `connect-src`, `img-src 'self' data: blob:`, and `frame-src 'self' blob:` (when PDF print is enabled).
- [ ] PDF viewers pass a bundled local `workerSrc` (`new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString()`) with `sandboxed` enabled and zero external CDN worker URLs.
- [ ] For single Vite SPAs: `lazyWithRetry` isolates heavy internal chunks and `createChunkRecoveryHandler().attachWindowListeners()` handles `vite:preloadError`.

---

### Related Recipes & References

- [Enterprise Application Integration Recipe](./full-app-integration.md) — Root bootstrap, multi-brand `.theme-orange` scoping, behavioral analytics, and composite `InvoiceListPage`
- [Compatibility Matrix & `v1.0.0` Stabilization Plan](../../COMPATIBILITY.md) — Supported runtimes, Vite 5–8 + Tailwind v4 baseline, and optional-peer leaf matrix
- [`examples/nextjs-app-router`](../../examples/nextjs-app-router/README.md) & [`examples/vite-react-19`](../../examples/vite-react-19/README.md) — Runnable minimal starter templates
