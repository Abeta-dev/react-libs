---
name: react-libs-ui
description: Implementation guide for @abeta.dev/ui (v0.35.0) — optional-Radix-peer Tailwind CSS v4 + Radix UI design system (zero heavy optional peers in root barrel, 32 zero-Radix leaf subpaths verified with tsc --skipLibCheck false), 55 standalone UI micro-bundles (incl. ./app-splash-screen, ./empty-state, ./error-boundary, ./install-pwa-banner, ./network-status-banner, ./range-slider, ./info-tip, ./chip, ./native-select, ./countdown-undo-toast, ./mobile-bottom-nav, ./skeleton, ./label, ./textarea, ./device-frame, ./markdown-inline, ./link-preview-card, ./composer-command-menu, ./section-anchor-bar, flagship ./data-sheet & ./range-inputs), facade ./hooks and RSC-safe ./utils backed by @abeta.dev/core, CSP-safe sandboxed ./pdf and ./pdf-canvas, collision-free ./tokens-base.css, ./theme.css, and ./style.css delivery.
---

# `@abeta.dev/ui` Skill (`v0.35.0`)

## Installation

```bash
npm install @abeta.dev/ui @abeta.dev/core lucide-react
```

## Entrypoints & RSC Boundaries

| Subpath | Directive | Contents |
| :--- | :--- | :--- |
| `@abeta.dev/ui` | `'use client'` | Root barrel (zero heavy optional peers; requires Radix/widget peers listed in `COMPATIBILITY.md`; prefer leaf subpaths for minimal installs): accessible UI primitives (`AccessibleTabBar`, `ResponsiveDialog`, `PanelErrorBoundary`, `RagBadge`, `ExpiryAlertStrip`, `NetworkStatusBanner`, `NetworkRetryState`, zero-`next-themes` `Toaster` theme adapter), facade hooks & utilities from `@abeta.dev/core` |
| `@abeta.dev/ui/utils` | **RSC / Server-Safe** | Facade over `@abeta.dev/core/utils`: `cn`, formatters, PII masking, `safeHttpUrl`, `escapeHtml`, `sanitizeSpreadsheetValue`, `csvSafeCell`, `buildCsv`, `parseCsv`, `normalizeCsvHeader`, `normalizeRagTone`, `evaluateExpiryItem`, zero-dep `buildXlsxBlob` / `buildXlsxBytes`, `extractErrorMessage`, `buildQueryString`, `parseContentDispositionFilename`, `createOfflineRetryQueue`, `classifyHttpRetryStatus` |
| `@abeta.dev/ui/hooks` | `'use client'` | Facade over `@abeta.dev/core/hooks`: SSR-hydration-safe `useLocalStorage`, `usePWAInstall` + `initPwaInstallCapture`, `usePlatform`, `useOfflineQueue`, `useFocusTrap`, `useKeyedAsyncResource`, `useMutationAction`, `useClickBackpressure`, `useDebounce`, `useIsMobile` |
| `@abeta.dev/ui/pdf` | `'use client'` | CSP-safe sandboxed `PdfViewer` (zero `unpkg.com`, injectable `workerSrc` / `pdfjsLib` / `rendererAdapter`, default `sandboxed = true`) |
| `@abeta.dev/ui/pdf-canvas` | `'use client'` | Zero-`react-pdf`, zero-Radix, zero-static-peer sandboxed direct `pdfjs-dist` v4/v5/v6 canvas engine (`PdfCanvasViewer`, `PdfCanvasDocument`, `PdfViewerFrame`, `PdfJsLike`, `PdfJsDocumentInitParameters`, `PdfJsRenderParams`, `PdfViewerLabels`, `DEFAULT_PDF_VIEWER_LABELS`, `resolvePdfViewerLabels`, `computeClampedCanvasBacking`, `SANDBOXED_PDF_DOCUMENT_OPTIONS`, `getSandboxedPdfOptions`, `configurePdfWorker`, `isSafePdfUrl`; adapts `page.render` by `pdfjsLib.version` — omits `canvasContext` and skips upfront `getContext("2d")` strictly on `pdfjs-dist >= 5.4` / v6 while passing `{ canvas, canvasContext, viewport }` on 4.x, 5.0.x–5.3.x, and unversioned mocks — and accepts `import * as pdfjsLib from "pdfjs-dist"` with zero casts; bitmap `<canvas role="img">` without selectable text layer) |
| `@abeta.dev/ui/hooks/use-toast` | `'use client'` | Standalone imperative `useToast` and `toast` (zero-Radix `.d.ts` — pure structural types) |
| `@abeta.dev/ui/theme.css` | CSS | Tailwind CSS v4 `@theme` design tokens (incl. `--success`, `--warning`, `--info`), `:root` / `.dark` variables, and cascade layers |
| `@abeta.dev/ui/tokens-base.css` | CSS | Collision-free `--abeta-*` CSS token adapter for host apps with custom `--color-accent`, `--font-sans`, `--font-display`, or `--color-chart-*` tokens |
| `@abeta.dev/ui/style.css` | CSS | Precompiled `@layer abeta-ui` stylesheet for non-Tailwind apps |
| 55 standalone UI micro-bundles (`./button`, `./dialog`, `./responsive-dialog`, `./accessible-tab-bar`, `./app-splash-screen`, `./error-boundary` [`ErrorBoundary`, `PanelErrorBoundary`, `ErrorState`], `./empty-state`, `./rag-badge`, `./switch`, `./tabs`, `./slider`, `./copy-button`, `./install-pwa-banner`, `./network-status-banner`, `./expiry-alert-strip`, `./toast`, `./field`, `./input-group`, `./range-inputs`, `./range-slider`, `./info-tip`, `./chip`, `./native-select`, `./countdown-undo-toast`, `./card`, `./badge`, `./input`, `./data-table`, `./table`, `./select`, `./sheet`, `./popover`, `./tooltip`, `./mobile-bottom-nav`, `./skeleton` [`Skeleton`, `SkeletonList`], `./label`, `./textarea`, `./device-frame`, `./markdown-inline`, `./link-preview-card`, `./composer-command-menu`, `./section-anchor-bar`, plus optional-peer subpaths `./data-sheet` [`@tanstack/react-table`], `./command`, `./combobox`, `./async-select`, `./drawer`, `./calendar`, `./date-range-picker`, `./chart`, `./carousel`, `./form`, `./confetti`) | `'use client'` | Tree-shaken single-component bundles strictly isolating optional peers (`@tanstack/react-table`, `recharts`, `cmdk`, `vaul`, `react-day-picker`, `react-hook-form`, `embla-carousel-react`, `canvas-confetti`, `react-pdf`, `pdfjs-dist`) |

## Key Conventions

- Use `SonnerToaster` / `Sonner` (aliased) alongside Radix `Toaster` to prevent name collisions.
- Always pair Tailwind CSS v4 `@import "@abeta.dev/ui/theme.css"` with `@source "../node_modules/@abeta.dev/ui";` (or import `@abeta.dev/ui/style.css` in zero-Tailwind apps).
- Never bypass `DESIGN.md` semantic tokens (`--primary`, `--background`, `--muted-foreground`, `--destructive`) with uncalibrated indigo/purple AI-slop gradients or `animate-bounce`.
- `Button` defaults `debounceSec` to `false` (opt-in double-click backpressure: pass `debounceSec={1}` or `debounceSec={true}` explicitly on async mutation buttons).
- `@abeta.dev/ui` `ImpersonationBanner` is `@deprecated` (`v0.29.0` → sunset `v1.0.0`); use `ImpersonationBanner` from `@abeta.dev/auth`.
- Preserve WCAG 2.2 AA: `React.useId()` input/error pairing, `role="alert"` error banners, `aria-busy="true"` only while loading, `>= 44px` mobile close targets, and zero `axe-core` violations.
- `@abeta.dev/ui/data-sheet` provides TanStack-free column adapters (`createSheetColumns`, `defineSheetColumn` with explicit `id` validation, `exportHeader`, `defaultVisible`, `excludeFromExport`, `footerExport`, `sortValue`, `headerTitle`, `className`, `headerClassName`), `defaultVisibility`, SSR-safe `fillWidth` proportional scaling (`computeFilledColumnWidths`, `useSheetContainerWidth`), focus-safe append-on-demand pagination (`loadMore`, `hasMore`, `isLoadingMore`, `onLoadMoreError`), async grid states & layout slots (`loading`, `skeletonRows`, `error`, `onRetry`, `empty`, `toolbarLeft`, `rowClassName`), semantic `getRowTone`, `selection` shorthand + `isRowSelectable` + Shift+Click / keyboard `Shift+Space` range selection, versioned `{ v: 1 }` preference migration, and IME-safe editable cells (`EditableTextCell`, `EditableMoneyCell`, `EditableDateCell` with `fallbackIso`/`overdue`, `EditableUrlCell` with `linkLabel`, `EditableMediaUrlCell`, `EditableCodeCell` with `saving`, `error`, `commitMode`, and async `onCommit` error rollback).
