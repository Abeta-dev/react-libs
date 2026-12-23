# @abeta.dev/ui

> **Accessible, production-grade React 19 UI design system built with Tailwind CSS v4, zero-dependency native primitives, and Base UI (`@base-ui/react`).**  
> Accessible component modules (`AccessibleTabBar`, `ResponsiveDialog`, `PanelErrorBoundary`, `RagBadge`, `ExpiryAlertStrip`, `NetworkStatusBanner`, `NetworkRetryState`, forms, data tables, overlays, navigation, charts), lightweight pure `./hooks` subpath (`useKeyedAsyncResource`, `useMutationAction`, `useOfflineQueue`, `useFocusTrap`), RSC-safe `./utils` (zero-dep `buildXlsxBlob`, `buildCsv`, `parseCsv`, `normalizeCsvHeader`, `normalizeRagTone`, `evaluateExpiryItem`, `safeHttpUrl`, `escapeHtml`, `createOfflineRetryQueue`), dual ESM/CJS builds, and tree-shakeable micro-bundles.

[![npm version](https://img.shields.io/npm/v/@abeta.dev/ui.svg)](https://www.npmjs.com/package/@abeta.dev/ui)
[![React 19](https://img.shields.io/badge/react-18%20%7C%2019-149eca)](https://react.dev)
[![Tailwind CSS v4](https://img.shields.io/badge/tailwind-v4-38bdf8)](https://tailwindcss.com)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](./LICENSE)
[![Storybook](https://img.shields.io/badge/storybook-docs-ff4785)](https://abeta-dev.github.io/react-libs/)

---

## Installation

```bash
npm install @abeta.dev/ui @abeta.dev/core lucide-react
```

Ensure React 18 or 19 is installed in your project:

```bash
npm install react@^19.0.0 react-dom@^19.0.0
```

> **Zero-Radix Native + Base UI optional peers**: All 27 legacy `@radix-ui/react-*` packages have been eliminated (`0` Radix packages remain). Core HTML/state primitives (`Slot`, `Separator`, `Label`, `AspectRatio`, `Progress`, `Avatar`, `Switch`, `Checkbox`, `Toggle`, `ToggleGroup`, `Collapsible`, `Accordion`, `Tabs`, `RadioGroup`, and `Toast`) are implemented natively with **zero** external headless-UI dependencies. Floating overlays, menus, select, scroll-area, and slider (`Dialog`, `Sheet`, `AlertDialog`, `Popover`, `Tooltip`, `HoverCard`, `DropdownMenu`, `ContextMenu`, `Menubar`, `NavigationMenu`, `Select`, `ScrollArea`, `Slider`) run on a single optional `@base-ui/react` (`>=1.0.0 <2.0.0`) peer alongside optional widget peers (`sonner`, `date-fns`, `input-otp`, `react-resizable-panels`, etc.), and `@abeta.dev/core` is a required peer (`>=0.31.0 <1.0.0`) to prevent dual-singleton drift. Only `class-variance-authority`, `clsx`, and `tailwind-merge` remain direct dependencies. All 59 zero-dependency leaf subpaths (`./utils`, `./hooks`, `./hooks/use-toast`, `./accessible-tab-bar`, `./accordion`, `./app-splash-screen`, `./aspect-ratio`, `./async-combobox`, `./avatar`, `./badge`, `./breadcrumb`, `./button`, `./button-group`, `./card`, `./checkbox`, `./chip`, `./collapsible`, `./composer-command-menu`, `./copy-button`, `./countdown-undo-toast`, `./country-picker`, `./data-table`, `./delta-pill`, `./device-frame`, `./empty-state`, `./error-boundary`, `./error-state`, `./expiry-alert-strip`, `./field`, `./info-tip`, `./input`, `./input-group`, `./install-pwa-banner`, `./item`, `./label`, `./link-preview-card`, `./markdown-inline`, `./mobile-bottom-nav`, `./native-select`, `./network-status-banner`, `./pdf-canvas`, `./percentage-split-editor`, `./progress`, `./radio-group`, `./rag-badge`, `./range-inputs`, `./range-slider`, `./responsive-dialog`, `./section-anchor-bar`, `./separator`, `./skeleton`, `./sparkline`, `./switch`, `./table`, `./tabs`, `./textarea`, `./toast`, `./toggle`, `./toggle-group`) install, bundle, and pass `tsc --skipLibCheck false` with **zero** `@radix-ui/*` and **zero** `@base-ui/react` packages. Consumers importing the root barrel (`.`) keep zero heavy optional peers (`recharts`, `cmdk`, `vaul`, `pdfjs-dist`, `@tanstack/react-table`, etc.) and need only `@base-ui/react`, `sonner`, `input-otp`, and `react-resizable-panels`. See [`COMPATIBILITY.md`](../../COMPATIBILITY.md) as the single source of truth for the full install matrix.

### Optional Peer Install Matrix (Summary — Authoritative Table in [`COMPATIBILITY.md`](../../COMPATIBILITY.md))

| Leaf Subpath Group | Extra Optional Peers Required |
| :--- | :--- |
| `./utils`, `./hooks`, `./hooks/use-toast` | None (`react` only; zero headless-UI `.d.ts` imports) |
| `./accessible-tab-bar`, `./accordion`, `./app-splash-screen`, `./aspect-ratio`, `./async-combobox`, `./avatar`, `./badge`, `./breadcrumb`, `./button`, `./button-group`, `./card`, `./checkbox`, `./chip`, `./collapsible`, `./composer-command-menu`, `./copy-button`, `./countdown-undo-toast`, `./country-picker`, `./data-table`, `./delta-pill`, `./device-frame`, `./empty-state`, `./error-boundary`, `./error-state`, `./expiry-alert-strip`, `./field`, `./info-tip`, `./input`, `./input-group`, `./install-pwa-banner`, `./item`, `./label`, `./link-preview-card`, `./markdown-inline`, `./mobile-bottom-nav`, `./native-select`, `./network-status-banner`, `./percentage-split-editor`, `./progress`, `./radio-group`, `./rag-badge`, `./range-inputs`, `./range-slider`, `./responsive-dialog`, `./section-anchor-bar`, `./separator`, `./skeleton`, `./sparkline`, `./switch`, `./table`, `./tabs`, `./textarea`, `./toast`, `./toggle`, `./toggle-group` | None (`@abeta.dev/core`, `react`, `react-dom`, `lucide-react` only) |
| `./pdf-canvas` | None statically (zero `.d.ts` or runtime optional-peer imports; inject `pdfjs-dist >=4.0.0` at runtime via `pdfjsLib` or supply `rendererAdapter`; zero `@base-ui/react` or `@radix-ui/*` peers) |
| `./data-sheet` | `@tanstack/react-table` (`>=8.20.0 <9.0.0`) |
| `./dialog`, `./sheet`, `./select`, `./slider`, `./popover`, `./tooltip` | `@base-ui/react` (`>=1.0.0 <2.0.0`) |
| `./drawer` | `vaul` |
| `./command`, `./combobox`, `./async-select` | `cmdk` (+ `@base-ui/react` for `command` and `combobox`) |
| `./calendar`, `./date-range-picker`, `./form`, `./chart`, `./carousel`, `./confetti`, `./pdf` | Matching widget peer (+ `@base-ui/react` for `calendar` / `date-range-picker`; full compiled-dist verified table: [`COMPATIBILITY.md`](../../COMPATIBILITY.md)). |
| `.` (root barrel) | `@base-ui/react` (`>=1.0.0 <2.0.0`), `sonner`, `input-otp`, `react-resizable-panels` (zero `@radix-ui/*`; zero heavy optional peers like `recharts`/`cmdk`/`vaul`/`pdfjs-dist`/`@tanstack/react-table`). |

---

## Styling & CSS Setup

Choose **one** of two styling strategies depending on whether your app uses Tailwind CSS v4.

### Option 1: Tailwind CSS v4 (Recommended)

Import `@abeta.dev/ui/theme.css` in your global stylesheet (e.g. `app/globals.css` or `src/index.css`) and register `@source` so Tailwind v4 scans component utility classes.

For apps importing only specific UI leaves (recommended for minimal production CSS), point `@source` at each isolated per-leaf directory under `dist/leaves/<leaf>` so Tailwind v4 scans only the components you actually use instead of the full barrel:

```css
@import "tailwindcss";
@import "@abeta.dev/ui/theme.css";

/* Per-leaf @source (recommended when importing individual leaves — avoids scanning unused barrel/sidebar classes): */
@source "../node_modules/@abeta.dev/ui/dist/leaves/pdf-canvas";
@source "../node_modules/@abeta.dev/ui/dist/leaves/data-sheet";
@source "../node_modules/@abeta.dev/ui/dist/leaves/error-state";
@source "../node_modules/@abeta.dev/ui/dist/leaves/range-slider";
```

If your application imports broadly from the `@abeta.dev/ui` root barrel, register the full package directory:

```css
@import "tailwindcss";
@import "@abeta.dev/ui/theme.css";
@source "../node_modules/@abeta.dev/ui";
```

This registers all semantic CSS tokens (`--primary`, `--background`, `--card`, `--muted`, `--destructive`, `--success`, `--warning`, `--info`, `--border`, `--chart-1..5`, `--sidebar-*`) with Tailwind v4's `@theme inline` directive and ships overlay animations and `prefers-reduced-motion` accessibility rules.

### Option 1B: Tailwind CSS v4 Collision-Free Token Adapter (`@abeta.dev/ui/tokens-base.css`)

If your host app already defines its own `--color-accent`, `--font-sans`, `--font-display`, or `--color-chart-*` tokens, import `@abeta.dev/ui/tokens-base.css` instead of `theme.css`. As of `v0.32.0`, elevation & overlay animation rules live inside `@layer components` so Tailwind v4 `@layer utilities` always wins regardless of import order (before or after `@import "tailwindcss";`):

```css
@import "tailwindcss";
@import "@abeta.dev/ui/tokens-base.css";
/* Scan only the leaves you import (or "../node_modules/@abeta.dev/ui" for full barrel apps): */
@source "../node_modules/@abeta.dev/ui/dist/leaves/pdf-canvas";
@source "../node_modules/@abeta.dev/ui/dist/leaves/chip";
```

See runnable fixtures in [`examples/host-tokens-oklch.css`](../../examples/host-tokens-oklch.css) and [`examples/host-tokens-hex.css`](../../examples/host-tokens-hex.css).

### Option 2: Zero-Tailwind / Tailwind v3 / Plain CSS

If your application does not use Tailwind CSS v4, import the precompiled standalone stylesheet once at your app entry point (`src/main.tsx` or `app/layout.tsx`):

```tsx
import "@abeta.dev/ui/style.css";
```

`dist/style.css` is precompiled and encapsulated inside `@layer abeta-ui { ... }` so your application's own styles override component defaults cleanly without specificity wars or `!important`.

---

## Dark Mode & Brand Theming

Semantic tokens automatically switch when the `.dark` class is applied to `<html>` (or any container):

```tsx
// Toggle dark mode manually (or use next-themes with attribute="class")
document.documentElement.classList.toggle("dark");
```

With [`next-themes`](https://github.com/pacocoursey/next-themes) in Next.js App Router:

```tsx
"use client";

import { ThemeProvider } from "next-themes";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      {children}
    </ThemeProvider>
  );
}
```

Override any token in `:root` / `.dark` or apply the built-in `.theme-orange` accent preset:

```css
:root {
  --primary: 221.2 83.2% 53.3%;
  --primary-foreground: 210 40% 98%;
  --radius: 0.75rem;
}
```

---

## Framework Quick Starts

### Next.js App Router (RSC + Client Components)

Pure formatting, class merging, and masking helpers live in `@abeta.dev/ui/utils` with **zero `'use client'`** and **zero React/DOM runtime**, so they run directly in React Server Components, Server Actions, and Route Handlers:

```tsx
// app/invoices/page.tsx (React Server Component)
import { cn, formatCurrency, maskSensitiveValue } from "@abeta.dev/ui/utils";
import { InvoiceActions } from "./invoice-actions";

export default async function InvoicesPage() {
  return (
    <main className={cn("mx-auto max-w-4xl space-y-6 p-6")}>
      <h1 className="text-2xl font-semibold">Invoices</h1>
      <p>Total Due: {formatCurrency(48250, "USD", "en-US")}</p>
      <p>Account: {maskSensitiveValue("9876543210", { isMasked: true })}</p>
      <InvoiceActions />
    </main>
  );
}
```

```tsx
// app/invoices/invoice-actions.tsx
"use client";

import { Button } from "@abeta.dev/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@abeta.dev/ui/card";
import { useToast } from "@abeta.dev/ui/hooks/use-toast";

export function InvoiceActions() {
  const { toast } = useToast();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Quick Action</CardTitle>
      </CardHeader>
      <CardContent>
        <Button onClick={() => toast({ title: "Invoice sent" })}>
          Send Reminder
        </Button>
      </CardContent>
    </Card>
  );
}
```

For browser-only PDF viewing (`pdfjs-dist` workers), import `PdfViewer` from `@abeta.dev/ui/pdf` (or zero-`react-pdf` `PdfCanvasViewer` from `@abeta.dev/ui/pdf-canvas`) inside a client component (or via `next/dynamic(..., { ssr: false })`):

```tsx
"use client";

import * as pdfjsLib from "pdfjs-dist";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url"; // Vite `?url` local worker (zero unpkg CDN)
import { PdfCanvasViewer } from "@abeta.dev/ui/pdf-canvas";

export function ContractPreview() {
  return (
    <PdfCanvasViewer
      file="/contracts/msa.pdf"
      pdfjsLib={pdfjsLib}
      workerSrc={workerSrc}
      sandboxed
      showDownload
      showPrint
      labels={{
        zoomIn: "Zoom in",
        zoomOut: "Zoom out",
        pageOf: (page, total) => `Page ${page} of ${total}`,
      }}
    />
  );
}
```

> **CSP, Mobile & Accessibility Note:** Zero external CDN worker URLs (`unpkg.com`) are ever injected. Using Vite's `?url` suffix emits `pdf.worker.min.mjs` under your own origin (`worker-src 'self'`). `sandboxed` defaults to `true` (`enableScripting: false`, `isEvalSupported: false`, `disableAutoFetch: true`, `disableRange: true`, `disableStream: true`, `enableXfa: false`, `useSystemFonts: false`, `withCredentials: false`, and safe-URL sanitization on `cMapUrl` / `standardFontDataUrl` / `wasmUrl` / `iccUrl` / `docBaseUrl`; for very large PDFs requiring progressive range streaming or local OS font fallback, opt out explicitly with `sandboxed={false}` or supply a consumer-hosted `standardFontDataUrl`). `PdfCanvasViewer` serializes async render cancellations, clamps HiDPI canvas backing to iOS Safari 4096px / 16.7 MP limits via `computeClampedCanvasBacking`, calls `page.cleanup()`, and renders a sandboxed bitmap `<canvas role="img">` without a selectable text layer (use `PdfViewer` or a custom `rendererAdapter` when selectable text or screen-reader text-layer parity is required).

### Vite + React 19

```tsx
// src/main.tsx
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@abeta.dev/ui/style.css"; // Or import ./index.css with Tailwind v4 theme.css
import App from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
```

```bash
# Zero @radix-ui/* optional peers required for the leaf imports below!
```

```tsx
// src/App.tsx
import { Badge } from "@abeta.dev/ui/badge";
import { Button } from "@abeta.dev/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@abeta.dev/ui/card";
import { DataTable } from "@abeta.dev/ui/data-table";
import { useToast } from "@abeta.dev/ui/hooks/use-toast";

export default function App() {
  const { toast } = useToast();

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Vendor Orders</CardTitle>
          <Badge variant="secondary">Live</Badge>
        </CardHeader>
        <CardContent className="space-y-4">
          <DataTable
            columns={[
              { key: "po", header: "PO #", sortable: true },
              { key: "vendor", header: "Vendor" },
            ]}
            data={[{ po: "PO-1042", vendor: "Abeta Industrial" }]}
          />
          <Button onClick={() => toast({ title: "Synced orders" })}>
            Sync Now
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
```

---

## Subpath Micro-Bundles & Exports

Every JavaScript subpath ships dual **ESM** (`import`) and **CommonJS** (`require`) with full TypeScript declarations (`.d.ts` & `.d.cts`), verified by `@arethetypeswrong/cli` with zero warnings. For the complete, CI-verified per-subpath optional peer matrix and bundle budgets, see [`COMPATIBILITY.md`](../../COMPATIBILITY.md) and [`scripts/check-bundle-size.mjs`](../../scripts/check-bundle-size.mjs).

| Subpath | Runtime / Directive | Optional Peers | Contents |
|---|---|---|---|
| `@abeta.dev/ui` | Client (`'use client'`) | `@base-ui/react` + `sonner`/`input-otp`/`react-resizable-panels` (zero `@radix-ui/*`; zero heavy peers) | Full barrel: UI component primitives (forms, layout, data-display, navigation, overlays, feedback including `NetworkStatusBanner` / `NetworkRetryState`, core), hooks (`useFocusTrap`, `useOfflineQueue`, etc.), `printHtmlDocument`, formatters, masking & platform helpers. |
| `@abeta.dev/ui/utils` | **RSC & Server-Safe** | None | Pure zero-DOM helpers: `cn`, `formatCurrency`, `formatNumber`, `formatDate`, `formatDateTime`, `formatRelativeTime`, `formatWeight`, `formatQuantity`, `formatFileSize`, `formatPercent`, `formatLocalizedDate`, `formatLocalizedDateTime`, `formatLocalizedNumber`, `formatBytes`, `maskSensitiveValue`. |
| `@abeta.dev/ui/hooks` | Client (`'use client'`) | None | SSR-hydration-safe React hooks facade over `@abeta.dev/core/hooks`. |
| `@abeta.dev/ui/hooks/use-toast` | Client (`'use client'`) | None | Standalone imperative toast hook (`useToast`, `toast`, `reducer`) with pure zero-dependency `.d.ts`. |
| `@abeta.dev/ui/card`, `./accordion`, `./app-splash-screen`, `./aspect-ratio`, `./avatar`, `./badge`, `./breadcrumb`, `./button`, `./button-group`, `./checkbox`, `./collapsible`, `./copy-button`, `./field`, `./input`, `./input-group`, `./item`, `./label`, `./progress`, `./radio-group`, `./separator`, `./switch`, `./table`, `./tabs`, `./toast`, `./toggle`, `./toggle-group`, `./data-table`, `./empty-state`, `./error-boundary`, `./error-state`, `./install-pwa-banner`, `./network-status-banner`, `./chip`, `./info-tip`, `./native-select`, `./range-inputs`, `./range-slider`, `./countdown-undo-toast`, `./country-picker`, `./percentage-split-editor`, `./async-combobox`, `./delta-pill`, `./sparkline`, `./device-frame`, `./markdown-inline`, `./link-preview-card`, `./composer-command-menu`, `./section-anchor-bar`, `./rag-badge`, `./expiry-alert-strip`, `./accessible-tab-bar`, `./responsive-dialog`, `./mobile-bottom-nav`, `./skeleton`, `./textarea` | Client (`'use client'`) | None | 55 zero-dependency UI component leaf subpaths (59 total zero-dependency subpaths incl. `./utils`, `./hooks`, `./hooks/use-toast`, `./pdf-canvas`; zero `@radix-ui/*` and zero `@base-ui/react`; `@abeta.dev/core`, `react`, `react-dom`, `lucide-react` only). |
| `@abeta.dev/ui/dialog`, `./sheet`, `./select`, `./slider`, `./popover`, `./tooltip` | Client (`'use client'`) | `@base-ui/react` (`>=1.0.0 <2.0.0`) | Base UI-backed overlay, menu, select, and slider leaves (zero `@radix-ui/*`; exact mapping in [`COMPATIBILITY.md`](../../COMPATIBILITY.md)). |
| `@abeta.dev/ui/data-sheet`, `./command`, `./combobox`, `./async-select`, `./drawer`, `./calendar`, `./date-range-picker`, `./chart`, `./carousel`, `./form`, `./confetti`, `./pdf`, `./pdf-canvas` | Client (`'use client'`) | Matching widget peer | Heavy domain/widget leaves strictly isolated off the root barrel (exact mapping in [`COMPATIBILITY.md`](../../COMPATIBILITY.md)). |
| `@abeta.dev/ui/theme.css` | CSS | None | Tailwind CSS v4 `@theme inline` tokens (`@layer base` tokens + `@layer components` helpers; alias: `./styles/theme.css`). |
| `@abeta.dev/ui/tokens-base.css` | CSS | None | Collision-free `--abeta-*` Tailwind CSS v4 adapter (`@layer theme, base, components, utilities;`; alias: `./styles/tokens-base.css`). |
| `@abeta.dev/ui/style.css` | CSS | None | Standalone precompiled `@layer abeta-ui` stylesheet for zero-Tailwind apps (alias: `./dist/style.css`). |

---

## Documentation & AI Discovery

- **Interactive Storybook**: [https://abeta-dev.github.io/react-libs/](https://abeta-dev.github.io/react-libs/)
- **LLM / AI Agent Index (`llms.txt`)**: [https://abeta-dev.github.io/react-libs/llms.txt](https://abeta-dev.github.io/react-libs/llms.txt)
- **Full API Reference for AI (`llms-full.txt`)**: [https://abeta-dev.github.io/react-libs/llms-full.txt](https://abeta-dev.github.io/react-libs/llms-full.txt)

## Companion Packages

- [`@abeta.dev/india`](https://www.npmjs.com/package/@abeta.dev/india) — India statutory compliance (GSTIN, PAN, IFSC, UPI QR) & FinTech cards
- [`@abeta.dev/talent`](https://www.npmjs.com/package/@abeta.dev/talent) — Proof-of-work certificates, checkpoint runners, diagnostic quizzes & hiring pipelines
- [`@abeta.dev/auth`](https://www.npmjs.com/package/@abeta.dev/auth) — Headless `AuthClient`, HttpOnly cookie refresh mutex, CSRF protection & auth forms

## License

[MIT](./LICENSE) © 2026 [abeta-dev](https://abeta.dev)
