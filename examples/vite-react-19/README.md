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

This template pins `vite@^8.0.0` with `@vitejs/plugin-react@^6.0.1` and `@tailwindcss/vite@^4.3.5`. On Vite 6 or 7, use `@vitejs/plugin-react@^4` or `^5` — `abetaVitePlugin()` automatically selects `build.rollupOptions.onwarn` on Rollup (Vite 5/6/7) and `build.rolldownOptions.onLog` on Rolldown (Vite 8).

## Subpath SSO SPA Deployments

When serving an admin or vendor portal under a subpath (for example `https://example.com/admin/`), uncomment `base` in `vite.config.ts`:

```ts
export default defineConfig({
  base: "/admin/",
  plugins: [abetaVitePlugin(), tailwindcss(), react()],
});
```

## Host Tokens & Zero-Tailwind Alternatives

- **Custom host tokens (`oklch`, custom `--color-accent`, or `--font-sans`)**: replace `@import "@abeta.dev/ui/theme.css";` in `src/index.css` with `@import "@abeta.dev/ui/tokens-base.css";` so Abeta components bind through collision-free `--abeta-*` adapter variables.
- **Zero-Tailwind setup**: uninstall `tailwindcss` and `@tailwindcss/vite`, remove `tailwindcss()` from `vite.config.ts`, remove the `@import` and `@source` rules from `src/index.css`, and add `import "@abeta.dev/ui/style.css";` once at the top of `src/main.tsx`.
