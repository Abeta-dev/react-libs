# Compatibility Matrix & `v1.0.0` Stabilization Plan

> **Applies to:** `@abeta.dev/*` ecosystem (`v0.42.0`)  
> **Deprecation Policy:** [`deprecations.json`](./deprecations.json) (`N+2` minor window or next major)

---

## 1. Runtime & Toolchain Baseline

| Requirement | Supported Range | Verified In CI |
| :--- | :--- | :--- |
| **Node.js** | `>= 20.0.0` | Node 24 |
| **React / React DOM** | `^18.2.0 \|\| ^19.0.0` | React 19 (React 18 supported by peer range & API surface; not yet executed in CI matrix) |
| **Vite & Bundlers** | Vite 5 / 6 / 7 (Rollup) & Vite 8 (Rolldown) via `@abeta.dev/core/vite` (`abetaVitePlugin()`) + `@tailwindcss/vite`; Next.js App Router (Webpack / Turbopack); zero framework-specific runtime deps | Vite 8.4 (Rolldown) + `@tailwindcss/vite` 4.3.5 + packed Vite client/SSR fixtures |
| **Tailwind CSS** | `^4.0.0` (`@abeta.dev/ui/theme.css`, `./tokens-base.css`, `@tailwindcss/vite`) or none (`./style.css`) | Tailwind CSS 4.3.5 |
| **TypeScript** | `>= 5.0.0` (`exactOptionalPropertyTypes: true` & `skipLibCheck: false` safe) | TypeScript 5.9 |
| **Package Managers** | npm 7+, pnpm 8+, Yarn 4 (note peer note below for `--legacy-peer-deps`, npm 6, and strict Yarn PnP) | npm 11 |

---

## 2. Inter-Package Compatibility Matrix

| Consumer Package | `@abeta.dev/core` | `@abeta.dev/ui` | Other Internal / Runtime Peers |
| :--- | :--- | :--- | :--- |
| **`@abeta.dev/core`** | — | None (zero UI deps) | Optional `react` (`^18.2.0 \|\| ^19.0.0`) for `./hooks`; zero-dep universal `.`, `./utils`, `./media`, and `./vite` (`abetaVitePlugin()` for Vite 5/6/7/8) |
| **`@abeta.dev/ui`** | **Peer** `>=0.42.0 <0.43.0` (required; prevents dual-singleton drift) | — | Required `lucide-react`, `react`, `react-dom`; optional `@base-ui/react` (`>=1.0.0 <2.0.0`) & widget peers per subpath (zero `@radix-ui/*` packages; see Section 3) |
| **`@abeta.dev/india`** | None | Optional peer `>=0.42.0 <0.43.0` (`./react` & `./upi-qr` only) | Optional `lucide-react`, `react`, `react-dom` (`./react`, `./upi-qr`); optional `qrcode` (`^1.5.4`) statically bound only on `./upi-qr` (zero static `qrcode` import in `.` or `./react`; `./react` accepts `qrEngine` or graceful fallback) |
| **`@abeta.dev/talent`** | **Peer** `>=0.42.0 <0.43.0` (required; explicit for Yarn PnP) | **Peer** `>=0.42.0 <0.43.0` (leaf imports only: `./utils`, `./button`, `./badge`, `./card`, `./dialog`, `./proof-of-work-certificate`, `./pipeline-kanban`) | Required `@base-ui/react` (`>=1.0.0 <2.0.0`), `lucide-react`, `react`, `react-dom`; optional `canvas-confetti` (`^1.9.4`) |
| **`@abeta.dev/auth`** | None | None | Optional `react`, `react-dom` (`./react` & `.`) |
| **`@abeta.dev/analytics`** | None | None | Optional `react`, `react-dom` (`./react`) |
| **`@abeta.dev/push`** | None | None | Optional `firebase` (`./fcm`), `react`, `react-dom` (`./react`) |
| **`@abeta.dev/mcp`** | None | None | None (zero runtime dependencies) |
| **`@abeta.dev/react-libs`** (deprecated omnibus) | Via `@abeta.dev/ui` | Re-exports | Pins `@abeta.dev/auth` to exact release version; sunset `v1.0.0` |

> **Breaking / behavioral notes (`v0.32.0`):**
> - `@abeta.dev/core` moved from `@abeta.dev/ui` `dependencies` to required `peerDependencies` (`>=0.42.0 <0.43.0`) so host apps keep a **single shared instance** (critical for `useFocusTrap` ref-counted scroll locks and `usePWAInstall` capture state). npm 7+ and pnpm auto-install non-optional peers; `--legacy-peer-deps`, npm 6, and strict Yarn PnP consumers must list `@abeta.dev/core` explicitly.
> - **Zero-Radix Native + Base UI Architecture & 100% Leaf Export Parity:** Eliminated all 27 `@radix-ui/react-*` packages across the entire repository (`0` Radix packages remain). Core HTML/state primitives (`slot`, `separator`, `label`, `aspect-ratio`, `progress`, `avatar`, `switch`, `checkbox`, `toggle`, `toggle-group`, `collapsible`, `accordion`, `tabs`, `radio-group`, and `toast`) are zero-dependency native implementations, while floating overlays, menus, select, scroll-area, sidebar, and slider (`Dialog`, `Sheet`, `AlertDialog`, `Popover`, `Tooltip`, `HoverCard`, `DropdownMenu`, `ContextMenu`, `Menubar`, `NavigationMenu`, `Select`, `ScrollArea`, `Sidebar`, `Slider`) run on a single optional `@base-ui/react` (`>=1.0.0 <2.0.0`) peer while preserving 100% `asChild` + `render` prop backward compatibility. Every non-deprecated public component exported from `@abeta.dev/ui` root now has a dedicated standalone `./<leaf>` subpath (`132` per-leaf micro-bundles in `dist/leaves/<leaf>/`, including `99` zero-dependency leaves, `21` Base UI-only leaves, and isolated `./input-otp`, `./resizable`, and `./sonner` leaves) so **no consumer ever has to import the `@abeta.dev/ui` root barrel** (which requires `@base-ui/react`, `sonner`, `input-otp`, and `react-resizable-panels`). Heavy peers (`recharts`, `cmdk`, `vaul`, `pdfjs-dist`, `react-pdf`, `react-day-picker`, `react-hook-form`, `embla-carousel-react`, `canvas-confetti`, `@tanstack/react-table`) remain strictly off the root barrel. Leaf-subpath consumers install only the peers listed for the subpaths they actually import.
> - `@abeta.dev/talent` imports exclusively from `@abeta.dev/ui` leaf subpaths (`./utils`, `./button`, `./badge`, `./card`, `./dialog`, `./proof-of-work-certificate`, `./pipeline-kanban`, requiring `@abeta.dev/ui >=0.42.0 <0.43.0`) and declares its exact minimal peers (`@abeta.dev/core`, `@abeta.dev/ui`, `@base-ui/react`, `lucide-react`, `react`, `react-dom` — zero `@radix-ui/*` required) — never requiring the remaining optional `@abeta.dev/ui` peers.
> - `qrcode` moved from `@abeta.dev/india` `dependencies` to optional `peerDependencies`, and its static import is isolated exclusively to the dedicated `@abeta.dev/india/upi-qr` leaf subpath. Importing `{ AmountSummaryCardIndia, LanguageToggle, BilingualTooltip }` from `@abeta.dev/india/react` without `qrcode` installed works cleanly in Node ESM, Vite SSR, and esbuild.

---

## 3. `@abeta.dev/ui` Subpath Optional-Peer Install Matrix

Only `class-variance-authority`, `clsx`, and `tailwind-merge` remain direct runtime dependencies of `@abeta.dev/ui` (plus required peer `@abeta.dev/core` and `react`/`react-dom`/`lucide-react` for UI components). Every row below is verified automatically against compiled `packages/ui/dist/` outputs in CI (`compatibility-matrix.test.ts`). Each UI component leaf emits into its own `dist/leaves/<leaf>/` directory so Tailwind CSS v4 consumers can scope `@source "../node_modules/@abeta.dev/ui/dist/leaves/<leaf>";` per leaf without scanning sibling bundles.

### A. Zero-Dependency Subpaths (zero `@radix-ui/*` and zero `@base-ui/react` required — JS & `.d.ts` verified with `tsc --skipLibCheck false`)

| Subpath(s) | Optional Peers Needed |
| :--- | :--- |
| `./utils` | None (RSC/Node-safe; re-exports `@abeta.dev/core/utils`) |
| `./hooks`, `./hooks/use-toast` | None (`react` only; pure structural types, zero headless-UI `.d.ts` imports) |
| `./accessible-tab-bar`, `./accordion`, `./active-filter-badge`, `./alert`, `./amount-summary-card`, `./app-splash-screen`, `./aspect-ratio`, `./async-combobox`, `./avatar`, `./badge`, `./banner`, `./bilingual-tooltip`, `./breadcrumb`, `./button`, `./button-group`, `./card`, `./checkbox`, `./checkpoint-runner`, `./chip`, `./collapsible`, `./composer-command-menu`, `./copy-button`, `./countdown-undo-toast`, `./country-picker`, `./data-table`, `./delta-pill`, `./detail-grid`, `./device-frame`, `./empty`, `./empty-state`, `./error-boundary`, `./error-state`, `./expiry-alert-strip`, `./field`, `./file-upload`, `./image-viewer`, `./info-list`, `./info-tip`, `./input`, `./input-group`, `./install-pwa-banner`, `./item`, `./kbd`, `./kpi-card`, `./label`, `./line-items-card`, `./link-preview-card`, `./loading-state`, `./markdown-inline`, `./match-score-gauge`, `./metric-ticker`, `./mobile-bottom-nav`, `./multi-select`, `./native-select`, `./network-status-banner`, `./onboarding-notice`, `./onboarding-panel`, `./page-header`, `./pagination`, `./payment-ledger`, `./percentage-split-editor`, `./pipeline-kanban`, `./progress`, `./progress-ring`, `./proof-of-work-card`, `./proof-of-work-certificate`, `./quota-card`, `./radar-sweep`, `./radio-group`, `./rag-badge`, `./range-inputs`, `./range-slider`, `./reaction-bar`, `./responsive-dialog`, `./salary-range-display`, `./search-field`, `./section-anchor-bar`, `./separator`, `./skeleton`, `./skill-tag-cloud`, `./sparkline`, `./spinner`, `./status-badge`, `./stepper`, `./switch`, `./table`, `./tabs`, `./textarea`, `./timeline`, `./toast`, `./toaster`, `./toggle`, `./toggle-group`, `./typography`, `./workspace-banner` | None beyond `@abeta.dev/core`, `react`, `react-dom`, `lucide-react` |
| `./data-sheet` | `@tanstack/react-table` (`>=8.20.0 <9.0.0`) |
| `./pdf-canvas` | None (zero `.d.ts` or static runtime optional-peer imports; inject `pdfjs-dist >=4.0.0` at runtime via `pdfjsLib` or supply `rendererAdapter`; zero headless-UI peers) |

### B. Base UI & Widget-Backed Leaf Subpaths

| Subpath(s) | Optional Peers Needed |
| :--- | :--- |
| `./pdf` | `react-pdf` (`^10.0.0`), `pdfjs-dist` (`>=4.0.0`, peer of `react-pdf`) |
| `./alert-dialog`, `./confirm-dialog`, `./context-menu`, `./create-entity-panel`, `./diagnostic-quiz`, `./dialog`, `./dropdown-menu`, `./filter-select`, `./hover-card`, `./language-toggle`, `./menubar`, `./navigation-menu`, `./persona-dropdown`, `./popover`, `./role-empty-state`, `./scroll-area`, `./select`, `./sheet`, `./sidebar`, `./slider`, `./tooltip` | `@base-ui/react` (`>=1.0.0 <2.0.0`) |
| `./input-otp` | `input-otp` (`^1.4.2`) |
| `./resizable` | `react-resizable-panels` (`^4.7.5`) |
| `./sonner` | `sonner` (`^2.0.7`) |
| `./drawer` | `vaul` (`^1.1.2`) |
| `./command` | `@base-ui/react`, `cmdk` (`^1.1.1`) |
| `./combobox` | `@base-ui/react`, `cmdk` (`^1.1.1`) |
| `./async-select` | `cmdk` (`^1.1.1`) |
| `./calendar` | `@base-ui/react`, `react-day-picker` (`^9.14.0`) |
| `./date-range-picker` | `@base-ui/react`, `date-fns` (`^4.1.0`), `react-day-picker` (`^9.14.0`) |
| `./form` | `react-hook-form` (`^7.72.0`) |
| `./chart` | `recharts` (`>=3.0.0 <4.0.0`) |
| `./carousel` | `embla-carousel-react` (`^8.6.0`) |
| `./confetti` | `canvas-confetti` (`^1.9.4`) |
| `.` (root barrel) | `@base-ui/react` (`>=1.0.0 <2.0.0`), `sonner`, `input-otp`, `react-resizable-panels` (zero `@radix-ui/*`; zero heavy optional peers: `recharts`, `cmdk`, `vaul`, `pdfjs-dist`, `react-pdf`, `react-day-picker`, `date-fns`, `react-hook-form`, `embla-carousel-react`, `canvas-confetti`, `@tanstack/react-table`) |

### C. Why Optional Peers Instead of a New `ui-primitives` Package in `0.x`?

Splitting into a brand-new `@abeta.dev/ui-primitives` package during `0.x` would break existing leaf import specifiers (`@abeta.dev/ui/chip`, `@abeta.dev/ui/info-tip`, etc.) and duplicate CSS `@source` paths. Making `@base-ui/react` and widget packages optional peers alongside **100% leaf export parity** (`132` standalone per-leaf micro-bundles in `dist/leaves/<leaf>/`, including **99 zero-dependency leaf installs** today with zero `@radix-ui/*` and zero `@base-ui/react`) eliminates the root-barrel trap with zero import-path churn, while keeping the option open to introduce a dedicated primitives package alias in `v1.0.0` if demand warrants it.

---

## 4. `v1.0.0` Stabilization Plan

No breaking removals happen until every gate below is green across at least two consecutive minor releases:

| Milestone | Scope | Exit Gate |
| :--- | :--- | :--- |
| **Phase 1 — Packaging & Layer Stability (`v0.32.0`)** | Optional Radix/widget peers on `@abeta.dev/ui`, isolated `@abeta.dev/india/upi-qr` leaf & optional `qrcode` peer, `@abeta.dev/talent` leaf imports & minimal peers, pure structural `@abeta.dev/ui/hooks/use-toast` `.d.ts`, `@abeta.dev/core` peer range alignment, Tailwind v4 `@layer base` / `@layer components` cascade fix in `theme.css`/`tokens-base.css`, `COMPATIBILITY.md` with compiled-dist parity test. | Zero-Radix Vite + React 19 + `tsc --skipLibCheck false` client & SSR build (Fixture 3); `@abeta.dev/india/react` without `qrcode` in Node ESM + Vite SSR + esbuild (Fixture 4); standalone `@abeta.dev/talent` Vite client + SSR build (Fixture 5); Tailwind 4.3 layer-order & host-token fixture tests green; pure backend zero-`qrcode` fixture green (Fixture 1). |
| **Phase 2 — Compliance & Runtime Parity (`v0.33.1`)** | Cross-repo golden tax vectors (`go-fintech-india` ↔ `@abeta.dev/india`), `core/utils/webview` helpers, `pdf-canvas` browser fixture & Vite `?url` `workerSrc` recipe. | 100% golden-vector parity test pass; headless browser PDF test verified or explicitly documented where Chromium is absent. |
| **Phase 3 — Sunset Audit & Deprecation Drain (`v0.34.0`+)** | Audit every active entry in [`deprecations.json`](./deprecations.json) (`@abeta.dev/react-libs`, `@abeta.dev/react-libs/analytics`, `AmountSummaryItem.tax_rate`, `transportCost`, `tdsPercentage`, `@abeta.dev/ui` `ImpersonationBanner`, `tokens-base.css` `@layer abeta-ui` placement). | Downstream consumer dry-run shows zero active uses of deprecated APIs; codemods or exact search/replace tables published in `MIGRATION.md`. |
| **Phase 4 — Release Candidate & `v1.0.0` Freeze** | Real-browser E2E matrix (390px mobile + desktop, Light/Dark contrast, screen-reader spot checks on `DataSheet`, `Dialog`, `NotificationBellInbox`), React 18 CI verification lane, lockstep SemVer `1.0.0` peer ranges (`>=1.0.0 <2.0.0`), zero `--ignore-rules` `attw`, Sigstore provenance publish, and archive legacy omnibus `@abeta.dev/react-libs`. | 100% green CI + Playwright visual/a11y suite + 2-week RC soak with zero P0/P1 regressions across downstream apps. |
