# Vite + React 19 Starter (`@abeta.dev/*`, Tailwind CSS v4 + Vite 6/7/8)

Runnable Vite + React 19 SPA demonstrating the modular `@abeta.dev/*` ecosystem with zero `next/*` dependencies:

- **Vite 6 / 7 / 8 plugin wiring**: `abetaVitePlugin()` from `@abeta.dev/core/vite` (`enforce: "post"`) paired with `@tailwindcss/vite` and `@vitejs/plugin-react` — silences benign `'use client'` `MODULE_LEVEL_DIRECTIVE` warnings across Rollup (Vite 6/7) and Rolldown (Vite 8) with zero `rollupOptions`/`rolldownOptions` conflicts.
- **Per-leaf Tailwind CSS v4 scanning**: `@import "tailwindcss";`, `@import "@abeta.dev/ui/theme.css";`, and CSS-file-relative `@source "../node_modules/@abeta.dev/ui/dist/leaves/*";` directives in `src/index.css`.
- **Route & feature code-splitting + stale-chunk recovery**: a shared `createChunkRecoveryHandler()` instance in `src/chunk-recovery.ts` (attached with HMR cleanup in `src/main.tsx` and passed to `lazyWithRetry` from `@abeta.dev/core/hooks` in `src/App.tsx`) keeps heavy `@abeta.dev/india`, `@abeta.dev/india/upi-qr` (`qrcode`), and `@abeta.dev/talent` views off the public landing chunk.
- **Modular UI leaves**: `@abeta.dev/ui/{button,card,badge,dialog}` with `@base-ui/react` and zero `@radix-ui/*` packages.

## Quick Start

```bash
npm install
npm run dev
```

Run a strict typecheck and production build:

```bash
npm run build
```

Open the local Vite URL (default [http://localhost:5173](http://localhost:5173)) in your browser.

## Vite 6 / 7 / 8 Compatibility

This template pins `vite@^8.0.0` with `@vitejs/plugin-react@^6.0.1` and `@tailwindcss/vite@^4.3.5`. On Vite 6 or 7, use `@vitejs/plugin-react@^4` or `^5` — `abetaVitePlugin()` automatically configures `build.rollupOptions.onwarn` (and chains `build.rollupOptions.onLog` when present) on Rollup (Vite 5/6/7) and `build.rolldownOptions.onLog` on Rolldown (Vite 8), across both root `config` and per-environment `configEnvironment` (SSR / multi-environment builds).

When consuming domain packages such as `@abeta.dev/india` or `@abeta.dev/talent`, keep `@source` entries for both the domain package (`../node_modules/@abeta.dev/india/dist`, `../node_modules/@abeta.dev/talent/dist`) and any transitive `@abeta.dev/ui` leaves they compose (or `@source "../node_modules/@abeta.dev/ui";` when using many leaves).

## Subpath SSO SPA Deployments & Dual-App Pairing

When serving an internal admin or vendor portal under a subpath behind the same origin as a public Next.js site (see [`examples/nextjs-app-router`](../nextjs-app-router/README.md), e.g., `https://example.com/` Next.js public + `https://example.com/admin/` static Vite SPA), uncomment `base` in `vite.config.ts`:

```ts
export default defineConfig({
  base: "/admin/",
  plugins: [abetaVitePlugin(), tailwindcss(), react()],
});
```

Apply the three built-in `v0.40.0` same-origin isolation primitives inside your `/admin/` app:

- **Hydration-safe scoped Sidebar cookie**: `<SidebarProvider cookieName="admin_sidebar_state" cookiePath="/admin">` (RFC 6265 / RFC 6265bis validated; fail-closed on invalid config; auto `; Secure` over HTTPS; syncs cookie in `useEffect` for zero React 19 hydration mismatches).
- **Subpath Web Push SW & scope-partitioned IDB**: copy `node_modules/@abeta.dev/push/templates/sw.js` to `public/sw.js`, pass `serviceWorkerUrl: `${import.meta.env.BASE_URL}sw.js`` (`VapidPushAdapter` / `FcmPushAdapter` auto-infer & freeze `scope: "/admin/"`, partition IndexedDB under `device:/admin/`, persist subpath `apiBaseUrl`, and isolate notifications/tabs strictly to `/admin/*`; on a root `/` public SW, set `excludeScopePaths: ["/admin/"]` or `self.ABETA_PUSH_EXCLUDE_SCOPES = ["/admin/"]` and optionally `self.ABETA_PUSH_INCLUDE_UNCONTROLLED = false`).
- **Localhost Vite dev PDF worker**: `new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString()` works out of the box with `PdfCanvasViewer` / `PdfViewer` (`isSafePdfWorkerSrc` permits loopback HTTP in dev and HTTPS/same-origin in production).

Full guide: [Vite 5/6/7/8 & Dual-App Architecture Recipe](../../docs/recipes/vite-and-dual-app-architecture.md).

## Host Tokens & Zero-Tailwind Alternatives

- **Custom host tokens (`oklch`, custom `--color-accent`, or `--font-sans`)**: replace `@import "@abeta.dev/ui/theme.css";` in `src/index.css` with `@import "@abeta.dev/ui/tokens-base.css";` so Abeta components bind through collision-free `--abeta-*` adapter variables.
- **Zero-Tailwind setup**: uninstall `tailwindcss` and `@tailwindcss/vite`, remove `tailwindcss()` from `vite.config.ts`, remove the `@import` and `@source` rules from `src/index.css`, and add `import "@abeta.dev/ui/style.css";` once at the top of `src/main.tsx`.
