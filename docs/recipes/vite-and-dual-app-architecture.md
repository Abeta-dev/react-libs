# Vite 5/6/7/8 & Dual-App (Public + Internal) Architecture Recipe

> **Applies to:** `@abeta.dev/*` ecosystem (`v0.38.0`) — React 18 / 19, Vite 5 / 6 / 7 / 8, Next.js App Router, Tailwind CSS v4 (or zero-Tailwind CSS)

This guide explains why the `@abeta.dev/*` packages run identically across **Vite** and **Next.js** without framework-specific forks, compares the **three production topologies** for serving public and internal pages from one shared design system, and gives a copy-pasteable **Vite 5/6/7/8 setup checklist**.

---

### Table of Contents

1. [Framework-Agnostic Architecture (`0` Next.js Runtime Dependencies)](#1-framework-agnostic-architecture-0-nextjs-runtime-dependencies)
2. [Three Production Topologies (Public + Internal Pages)](#2-three-production-topologies-public--internal-pages)
   - [Topology Comparison](#topology-comparison)
   - [Topology A — Single Next.js App Router App (`(public)` SSR/RSC + `(internal)` SSO)](#topology-a--single-nextjs-app-router-app-public-ssrrsc--internal-sso)
   - [Topology B — Dual-App Monorepo (Public Next.js SSR/SEO + Internal Vite Static SPA Behind SSO at `/admin/`)](#topology-b--dual-app-monorepo-public-nextjs-ssrseo--internal-vite-static-spa-behind-sso-at-admin)
   - [Topology C — Single Vite SPA (or Vite + React Router v7 / TanStack Start Hybrid)](#topology-c--single-vite-spa-or-vite--react-router-v7--tanstack-start-hybrid)
3. [Complete Vite 5/6/7/8 Setup Checklist](#3-complete-vite-5678-setup-checklist)
   - [1. `vite.config.ts` with `abetaVitePlugin()` (Rollup & Rolldown)](#1-viteconfigts-with-abetaviteplugin-rollup--rolldown)
   - [2. Tailwind CSS v4 `@source` Directives & Zero-Tailwind Fallback](#2-tailwind-css-v4-source-directives--zero-tailwind-fallback)
   - [3. Vite Dev & Production PDF Worker (`PdfCanvasViewer` / `PdfViewer`)](#3-vite-dev--production-pdf-worker-pdfcanvasviewer--pdfviewer)
   - [4. Subpath Web Push Service Worker (`/admin/sw.js`)](#4-subpath-web-push-service-worker-adminswjs)
   - [5. Framework-Safe Environment Variables](#5-framework-safe-environment-variables)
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
| **Zero-warning Vite 5–8 bundler support** | `@abeta.dev/core/vite` (`abetaVitePlugin()`, `enforce: "post"`) silences benign `'use client'` `MODULE_LEVEL_DIRECTIVE` notices across both Vite 5–7 Rollup (`onwarn`) and Vite 8 Rolldown (`onLog`) without dropping real warnings. | `packages/core/src/__tests__/vite.test.ts` + packed Vite fixtures |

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
2. **Subpath Service Worker (`/admin/sw.js`)**:
   Place `node_modules/@abeta.dev/push/templates/sw.js` in `apps/admin/public/sw.js` (served at `/admin/sw.js`) and initialize `new VapidPushAdapter({ serviceWorkerUrl: `${import.meta.env.BASE_URL}sw.js` })`.
   - `VapidPushAdapter` and `FcmPushAdapter` automatically infer `scope: "/admin/"` and use exact-scope lookup (`findExactScopedRegistration`), so a root `"/"` Service Worker on the public Next.js site never shadows `/admin/`.
   - Both `attachWebPushHandlers` (`@abeta.dev/push/sw`) and the copyable `templates/sw.js` / `templates/firebase-messaging-sw.js` templates derive default `clickPath` (`"/admin/"`) from `self.registration.scope` and enforce **subpath-bounded Window-client isolation** — foreground `postMessage`, receipt/rotation relay, and `notificationclick` tab-focus only target tabs under `/admin/` and never hijack a public `/` tab. The copyable `templates/sw.js` and `templates/firebase-messaging-sw.js` templates also derive default `${scope}icons/icon-192.png` and `${scope}icons/badge-72.png` assets from `self.registration.scope`, whereas `attachWebPushHandlers` omits `icon`/`badge` unless `defaultIcon`/`defaultBadge` are explicitly passed.
3. **Scoped Sidebar Cookie (`SidebarProvider`)**:
   Pass `cookieName="admin_sidebar_state"` and `cookiePath="/admin"` so sidebar state is strictly partitioned from public cookies (RFC 6265 validated; `; SameSite=Lax` always set; `; Secure` automatically added over HTTPS).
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
   location /admin/assets/ {
     alias /var/www/admin/dist/assets/;
     add_header Cache-Control "public, max-age=31536000, immutable";
   }

   location = /admin/sw.js {
     alias /var/www/admin/dist/sw.js;
     add_header Cache-Control "no-cache";
   }

   location /admin/ {
     alias /var/www/admin/dist/;
     try_files $uri $uri/ /admin/index.html;
     add_header Cache-Control "no-cache";
   }
   ```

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

### 1. `vite.config.ts` with `abetaVitePlugin()` (Rollup & Rolldown)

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
    // - Vite 5/6/7 (Rollup): chains `build.rollupOptions.onwarn`
    // - Vite 8 (Rolldown):   chains `build.rolldownOptions.onLog`
    // Silences benign React `'use client'` `MODULE_LEVEL_DIRECTIVE` notices with zero conflict warnings.
    abetaVitePlugin(),
  ],
});
```

> [!NOTE]
> **How `abetaVitePlugin()` stays conflict-free across Vite 5–8:**
> - Runs with `enforce: "post"` and inspects `this.meta?.rolldownVersion`.
> - On **Vite 8 (Rolldown)**, it returns only `build.rolldownOptions.onLog` (never touching `rollupOptions`, avoiding Rolldown deprecation/conflict warnings) and chains any existing `onLog` handler via `createUseClientOnLog`.
> - On **Vite 5/6/7 (Rollup)**, it returns only `build.rollupOptions.onwarn` and chains any existing `onwarn` handler via `createUseClientOnWarn`.
> - Only `MODULE_LEVEL_DIRECTIVE` notices referencing `'use client'` / `"use client"` on the header line are filtered (`isUseClientDirectiveWarning`); all other warnings (circular dependencies, `"use server"`, missing exports) still surface normally.

---

### 2. Tailwind CSS v4 `@source` Directives & Zero-Tailwind Fallback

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

// Resolves to loopback http://localhost:<port>/... in `vite dev`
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

`isSafePdfWorkerSrc()` (`@abeta.dev/ui/pdf-canvas`) explicitly permits relative paths, credential-free `https:` URLs, and **loopback `http:` dev URLs** (`http://localhost`, `http://127.0.0.1`, `http://[::1]`), while rejecting `javascript:`, `data:`, `blob:`, non-loopback `http:`, and protocol-relative `//` URLs.

---

### 4. Subpath Web Push Service Worker (`/admin/sw.js`)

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
     // `scope` auto-infers from `serviceWorkerUrl`: "/admin/sw.js" -> "/admin/"
     adapter: new VapidPushAdapter({ serviceWorkerUrl: swUrl }),
     transport: createBffPushTransport({ baseUrl: import.meta.env.VITE_BFF_URL ?? "/api" }),
     deviceIdStorageKey: "admin_push_device_id",
     broadcastChannelName: "admin-push-sync",
     consentVersion: "v1.0",
   });
   ```
3. **Automatic subpath protections inside `templates/sw.js` and `attachWebPushHandlers` (`@abeta.dev/push/sw`)**:
   - **Auto-inferred scope:** `VapidPushAdapter` and `FcmPushAdapter` register `/admin/sw.js` with `{ scope: "/admin/" }` and look up existing registrations by exact scope (ignoring any parent `"/"` registration).
   - **Scope-derived defaults:** Both `attachWebPushHandlers` (`@abeta.dev/push/sw`) and the copyable `templates/sw.js` / `templates/firebase-messaging-sw.js` templates resolve default `clickPath` from `self.registration.scope` (`"/admin/"`). The copyable `templates/sw.js` and `templates/firebase-messaging-sw.js` templates also derive default notification `icon` (`"/admin/icons/icon-192.png"`, i.e. `${scope}icons/icon-192.png`) and `badge` (`"/admin/icons/badge-72.png"`, i.e. `${scope}icons/badge-72.png`) assets from `self.registration.scope`, whereas `attachWebPushHandlers` omits `icon` / `badge` unless `defaultIcon` / `defaultBadge` are explicitly passed.
   - **Subpath-bounded Window-client isolation:** Foreground `ABETA_PUSH_FOREGROUND` broadcasts, `ABETA_PUSH_RECEIPT` / `ABETA_PUSH_SUBSCRIPTION_ROTATED` relays, and `notificationclick` tab focusing filter Window clients to both exact origin **and** `self.registration.scope` pathname (`/admin` or `/admin/*`), so internal notifications never focus or message public `/` tabs.

---

### 5. Framework-Safe Environment Variables

Vite replaces `import.meta.env.*` statically at build time and does **not** polyfill Node's `process` global in the browser. Avoid bare `process.env.*` in shared or Vite client code:

```ts
// Framework-safe development check (works in Vite 5-8 AND Next.js without ReferenceError)
export const isDev =
  Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV) ||
  (typeof process !== "undefined" && process.env?.NODE_ENV === "development");

// Vite app env var:    import.meta.env.VITE_BFF_URL
// Next.js app env var: process.env.NEXT_PUBLIC_BFF_URL
```

---

## 4. Pre-Ship Verification Checklist

- [ ] `vite.config.ts` includes `abetaVitePlugin()` from `@abeta.dev/core/vite` (`0` benign `'use client'` warnings in `vite build` on Vite 5–7 Rollup and Vite 8 Rolldown).
- [ ] CSS `@source` paths are verified relative to the CSS file (and include `@abeta.dev/push` / `@abeta.dev/auth` when used, or `@abeta.dev/ui/dist/leaves/<leaf>` for leaf-only consumers).
- [ ] Zero bare `process.env.*` references remain in Vite browser code.
- [ ] For dual-app same-origin deployments at `/admin/`: `base: "/admin/"`, `/admin/sw.js` scope `"/admin/"`, `SidebarProvider` `cookieName` + `cookiePath="/admin"`, `PushClient` `deviceIdStorageKey` + `broadcastChannelName`, `NotificationBellInbox` `channelScope`, and `createAuthenticatedFetch(authClient, window.location.origin)` are all configured.
- [ ] PDF viewers pass a bundled local `workerSrc` (`new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString()`) with `sandboxed` enabled and zero external CDN worker URLs.
- [ ] For single Vite SPAs: `lazyWithRetry` isolates heavy internal chunks and `createChunkRecoveryHandler().attachWindowListeners()` handles `vite:preloadError`.

---

### Related Recipes & References

- [Enterprise Application Integration Recipe](./full-app-integration.md) — Root bootstrap, multi-brand `.theme-orange` scoping, behavioral analytics, and composite `InvoiceListPage`
- [Compatibility Matrix & `v1.0.0` Stabilization Plan](../../COMPATIBILITY.md) — Supported runtimes, Vite 5–8 + Tailwind v4 baseline, and optional-peer leaf matrix
- [`examples/nextjs-app-router`](../../examples/nextjs-app-router/README.md) & [`examples/vite-react-19`](../../examples/vite-react-19/README.md) — Runnable minimal starter templates
