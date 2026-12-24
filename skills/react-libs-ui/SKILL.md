---
name: react-libs-ui
description: Implementation guide for @abeta.dev/ui (v0.39.1) — zero-Radix Tailwind CSS v4 + native/Base UI design system with 100% leaf export parity (zero @radix-ui/* packages, single optional @base-ui/react peer across 21 overlay/menu/select/scroll-area/sidebar/slider leaves incl. ./alert-dialog, ./context-menu, ./dropdown-menu, ./hover-card, ./menubar, ./navigation-menu, ./scroll-area, ./sidebar, isolated ./input-otp, ./resizable, ./sonner, zero heavy optional peers in root barrel, 99 zero-dependency leaf subpaths verified with tsc --skipLibCheck false), 132 standalone UI micro-bundles emitted into isolated dist/leaves/<leaf>/ directories for per-leaf Tailwind v4 @source scanning, facade ./hooks and RSC-safe ./utils backed by @abeta.dev/core, CSP-safe sandboxed ./pdf and ./pdf-canvas, collision-free ./tokens-base.css, ./theme.css, and ./style.css delivery.
---

# `@abeta.dev/ui` Skill (`v0.39.1`)

## Installation

```bash
npm install @abeta.dev/ui @abeta.dev/core lucide-react
```

## Entrypoints & RSC Boundaries

| Subpath | Directive | Contents |
| :--- | :--- | :--- |
| `@abeta.dev/ui` | `'use client'` | Root barrel (zero `@radix-ui/*`, zero heavy optional peers; requires `@base-ui/react`, `sonner`, `input-otp`, and `react-resizable-panels` listed in `COMPATIBILITY.md`; prefer leaf subpaths for minimal installs): accessible UI primitives (`AccessibleTabBar`, `ResponsiveDialog`, `PanelErrorBoundary`, `RagBadge`, `ExpiryAlertStrip`, `NetworkStatusBanner`, `NetworkRetryState`, zero-`next-themes` `Toaster` theme adapter), facade hooks & utilities from `@abeta.dev/core` |
| `@abeta.dev/ui/utils` | **RSC / Server-Safe** | Facade over `@abeta.dev/core/utils`: `cn`, formatters, PII masking, `safeHttpUrl`, `escapeHtml`, `sanitizeSpreadsheetValue`, `csvSafeCell`, `buildCsv`, `parseCsv`, `normalizeCsvHeader`, `normalizeRagTone`, `evaluateExpiryItem`, zero-dep `buildXlsxBlob` / `buildXlsxBytes`, `extractErrorMessage`, `buildQueryString`, `parseContentDispositionFilename`, `createOfflineRetryQueue`, `classifyHttpRetryStatus` |
| `@abeta.dev/ui/hooks` | `'use client'` | Facade over `@abeta.dev/core/hooks`: SSR-hydration-safe `useLocalStorage`, `usePWAInstall` + `initPwaInstallCapture`, `usePlatform`, `useOfflineQueue`, `useFocusTrap`, `useKeyedAsyncResource`, `useMutationAction`, `useClickBackpressure`, `useDebounce`, `useIsMobile` |
| `@abeta.dev/ui/pdf` | `'use client'` | CSP-safe sandboxed `PdfViewer` (zero `unpkg.com`, injectable `workerSrc` / `pdfjsLib` / `rendererAdapter`, default `sandboxed = true`) |
| `@abeta.dev/ui/pdf-canvas` | `'use client'` | Zero-`react-pdf`, zero-Radix, zero-static-peer sandboxed direct `pdfjs-dist` v4/v5/v6 canvas engine (`PdfCanvasViewer`, `PdfCanvasDocument`, `PdfViewerFrame`, `PdfJsLike`, `PdfJsDocumentInitParameters`, `PdfJsRenderParams`, `PdfViewerLabels`, `DEFAULT_PDF_VIEWER_LABELS`, `resolvePdfViewerLabels`, `computeClampedCanvasBacking`, `SANDBOXED_PDF_DOCUMENT_OPTIONS`, `getSandboxedPdfOptions`, `configurePdfWorker`, `isSafePdfUrl`; adapts `page.render` by `pdfjsLib.version` — omits `canvasContext` and skips upfront `getContext("2d")` strictly on `pdfjs-dist >= 5.4` / v6 while passing `{ canvas, canvasContext, viewport }` on 4.x, 5.0.x–5.3.x, and unversioned mocks — and accepts `import * as pdfjsLib from "pdfjs-dist"` with zero casts; bitmap `<canvas role="img">` without selectable text layer) |
| `@abeta.dev/ui/hooks/use-toast` | `'use client'` | Standalone imperative `useToast` and `toast` (zero-Radix `.d.ts` — pure structural types) |
| `@abeta.dev/ui/theme.css` | CSS | Tailwind CSS v4 `@theme` design tokens (incl. `--success`, `--warning`, `--info`), `:root` / `.dark` variables, and cascade layers |
| `@abeta.dev/ui/tokens-base.css` | CSS | Collision-free `--abeta-*` CSS token adapter for host apps with custom `--color-accent`, `--font-sans`, `--font-display`, or `--color-chart-*` tokens |
| `@abeta.dev/ui/style.css` | CSS | Precompiled `@layer abeta-ui` stylesheet for non-Tailwind apps |
| 132 standalone UI micro-bundles in `dist/leaves/<leaf>/` (100% root-to-leaf parity across all non-deprecated components: 99 zero-dependency subpaths, 21 `@base-ui/react`-only leaves incl. `./alert-dialog`, `./context-menu`, `./dropdown-menu`, `./hover-card`, `./menubar`, `./navigation-menu`, `./scroll-area`, `./sidebar`, isolated `./input-otp`, `./resizable`, `./sonner`, plus heavy optional-peer subpaths `./data-sheet` [`@tanstack/react-table`], `./command`, `./combobox`, `./async-select`, `./drawer`, `./calendar`, `./date-range-picker`, `./chart`, `./carousel`, `./form`, `./confetti`, `./pdf`, `./pdf-canvas`) | `'use client'` | Tree-shaken single-component bundles achieving 100% leaf coverage so no consumer ever has to import the root barrel, strictly isolating optional peers (`@base-ui/react`, `input-otp`, `react-resizable-panels`, `sonner`, `@tanstack/react-table`, `recharts`, `cmdk`, `vaul`, `react-day-picker`, `react-hook-form`, `embla-carousel-react`, `canvas-confetti`, `react-pdf`, `pdfjs-dist`) and per-leaf Tailwind v4 `@source` directories |

## Key Conventions

- Use `SonnerToaster` / `Sonner` (aliased) alongside native `Toaster` to prevent name collisions.
- Always pair Tailwind CSS v4 `@import "@abeta.dev/ui/theme.css"` (or collision-free `@import "@abeta.dev/ui/tokens-base.css"`) with per-leaf `@source "../node_modules/@abeta.dev/ui/dist/leaves/<leaf>";` (recommended for leaf-only consumers) or `@source "../node_modules/@abeta.dev/ui";` for full-barrel apps (or import `@abeta.dev/ui/style.css` in zero-Tailwind apps).
- Never bypass `DESIGN.md` semantic tokens (`--primary`, `--background`, `--muted-foreground`, `--destructive`) with uncalibrated indigo/purple AI-slop gradients or `animate-bounce`.
- `Button` defaults `debounceSec` to `false` (opt-in double-click backpressure: pass `debounceSec={1}` or `debounceSec={true}` explicitly on async mutation buttons).
- `@abeta.dev/ui` `ImpersonationBanner` is `@deprecated` (`v0.29.0` → sunset `v1.0.0`); use `ImpersonationBanner` from `@abeta.dev/auth`.
- Preserve WCAG 2.2 AA: `React.useId()` input/error pairing, `role="alert"` error banners, `aria-busy="true"` only while loading, `>= 44px` mobile close targets, and zero `axe-core` violations.
- `@abeta.dev/ui/data-sheet` provides TanStack-free column adapters (`createSheetColumns`, `defineSheetColumn` with explicit `id` validation, `exportHeader`, `defaultVisible`, `excludeFromExport`, `footerExport`, `sortValue`, `headerTitle`, `className`, `headerClassName`), `defaultVisibility`, SSR-safe `fillWidth` proportional scaling (`computeFilledColumnWidths`, `useSheetContainerWidth`), focus-safe append-on-demand pagination (`loadMore`, `hasMore`, `isLoadingMore`, `onLoadMoreError`), async grid states & layout slots (`loading`, `skeletonRows`, `error`, `onRetry`, `empty`, `toolbarLeft`, `rowClassName`), semantic `getRowTone`, `selection` shorthand + `isRowSelectable` + Shift+Click / keyboard `Shift+Space` range selection, versioned `{ v: 1 }` preference migration, and IME-safe editable cells (`EditableTextCell`, `EditableMoneyCell`, `EditableDateCell` with `fallbackIso`/`overdue`, `EditableUrlCell` with `linkLabel`, `EditableMediaUrlCell`, `EditableCodeCell` with `saving`, `error`, `commitMode`, and async `onCommit` error rollback).
