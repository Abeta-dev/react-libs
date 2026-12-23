# Compatibility Matrix & `v1.0.0` Stabilization Plan

> **Applies to:** `@abeta.dev/*` ecosystem (`v0.37.0`)  
> **Deprecation Policy:** [`deprecations.json`](./deprecations.json) (`N+2` minor window or next major)

---

## 1. Runtime & Toolchain Baseline

| Requirement | Supported Range | Verified In CI |
| :--- | :--- | :--- |
| **Node.js** | `>= 20.0.0` | Node 24 |
| **React / React DOM** | `^18.2.0 \|\| ^19.0.0` | React 19 (React 18 supported by peer range & API surface; not yet executed in CI matrix) |
| **Tailwind CSS** | `^4.0.0` (`@abeta.dev/ui/theme.css` or `./tokens-base.css`) or none (`./style.css`) | Tailwind CSS 4.3.5 |
| **TypeScript** | `>= 5.0.0` (`exactOptionalPropertyTypes: true` & `skipLibCheck: false` safe) | TypeScript 5.9 |
| **Package Managers** | npm 7+, pnpm 8+, Yarn 4 (note peer note below for `--legacy-peer-deps`, npm 6, and strict Yarn PnP) | npm 11 |

---

## 2. Inter-Package Compatibility Matrix

| Consumer Package | `@abeta.dev/core` | `@abeta.dev/ui` | Other Internal / Runtime Peers |
| :--- | :--- | :--- | :--- |
| **`@abeta.dev/core`** | — | None (zero UI deps) | Optional `react` (`^18.2.0 \|\| ^19.0.0`) for `./hooks` |
| **`@abeta.dev/ui`** | **Peer** `>=0.31.0 <1.0.0` (required; prevents dual-singleton drift) | — | Required `lucide-react`, `react`, `react-dom`; optional Radix/widget peers per subpath (see Section 3) |
| **`@abeta.dev/india`** | None | Optional peer `>=0.31.0 <1.0.0` (`./react` & `./upi-qr` only) | Optional `lucide-react`, `react`, `react-dom` (`./react`, `./upi-qr`); optional `qrcode` (`^1.5.4`) statically bound only on `./upi-qr` (zero static `qrcode` import in `.` or `./react`; `./react` accepts `qrEngine` or graceful fallback) |
| **`@abeta.dev/talent`** | **Peer** `>=0.31.0 <1.0.0` (required; explicit for Yarn PnP) | **Peer** `>=0.32.0 <1.0.0` (leaf imports only: `./utils`, `./button`, `./badge`, `./card`, `./dialog`) | Required `@radix-ui/react-dialog` (`^1.1.15`), `lucide-react`, `react`, `react-dom`; optional `canvas-confetti` (`^1.9.4`) |
| **`@abeta.dev/auth`** | None | None | Optional `react`, `react-dom` (`./react` & `.`) |
| **`@abeta.dev/analytics`** | None | None | Optional `react`, `react-dom` (`./react`) |
| **`@abeta.dev/push`** | None | None | Optional `firebase` (`./fcm`), `react`, `react-dom` (`./react`) |
| **`@abeta.dev/mcp`** | None | None | None (zero runtime dependencies) |
| **`@abeta.dev/react-libs`** (deprecated omnibus) | Via `@abeta.dev/ui` | Re-exports | Pins `@abeta.dev/auth` to exact release version; sunset `v1.0.0` |

> **Breaking / behavioral notes (`v0.32.0`):**
> - `@abeta.dev/core` moved from `@abeta.dev/ui` `dependencies` to required `peerDependencies` (`>=0.31.0 <1.0.0`) so host apps keep a **single shared instance** (critical for `useFocusTrap` ref-counted scroll locks and `usePWAInstall` capture state). npm 7+ and pnpm auto-install non-optional peers; `--legacy-peer-deps`, npm 6, and strict Yarn PnP consumers must list `@abeta.dev/core` explicitly.
> - **Tiered Hybrid Radix Architecture (`v0.37.0`):** Replaced 14 core HTML/state `@radix-ui/react-*` packages (`slot`, `separator`, `label`, `aspect-ratio`, `progress`, `avatar`, `switch`, `checkbox`, `toggle`, `toggle-group`, `collapsible`, `accordion`, `tabs`, `radio-group`) with zero-dependency, 100% API-compatible native implementations while retaining the remaining 13 overlay/scroll/slider `@radix-ui/react-*` optional peers (`alert-dialog`, `context-menu`, `dialog`, `dropdown-menu`, `hover-card`, `menubar`, `navigation-menu`, `popover`, `scroll-area`, `select`, `slider`, `toast`, `tooltip`), plus `sonner`, `date-fns`, `input-otp`, and `react-resizable-panels`. Consumers importing the `@abeta.dev/ui` **root barrel** (`.`) must install the 13 remaining Radix/widget peers referenced by the barrel (while heavy peers such as `recharts`, `cmdk`, `vaul`, `pdfjs-dist`, `react-pdf`, `react-day-picker`, `react-hook-form`, `embla-carousel-react`, `canvas-confetti`, and `@tanstack/react-table` remain strictly off the root barrel). Leaf-subpath consumers install only the peers listed for the subpaths they actually import.
> - `@abeta.dev/talent` imports exclusively from `@abeta.dev/ui` leaf subpaths (`./utils`, `./button`, `./badge`, `./card`, `./dialog`) and declares its exact minimal peers (`@abeta.dev/core`, `@abeta.dev/ui`, `@radix-ui/react-dialog`, `lucide-react`, `react`, `react-dom` — zero `@radix-ui/react-slot` required) — never requiring the remaining optional `@abeta.dev/ui` peers.
> - `qrcode` moved from `@abeta.dev/india` `dependencies` to optional `peerDependencies`, and its static import is isolated exclusively to the dedicated `@abeta.dev/india/upi-qr` leaf subpath. Importing `{ AmountSummaryCardIndia, LanguageToggle, BilingualTooltip }` from `@abeta.dev/india/react` without `qrcode` installed works cleanly in Node ESM, Vite SSR, and esbuild.

---

## 3. `@abeta.dev/ui` Subpath Optional-Peer Install Matrix

Only `class-variance-authority`, `clsx`, and `tailwind-merge` remain direct runtime dependencies of `@abeta.dev/ui` (plus required peer `@abeta.dev/core` and `react`/`react-dom`/`lucide-react` for UI components). Every row below is verified automatically against compiled `packages/ui/dist/` outputs in CI (`compatibility-matrix.test.ts`). Each UI component leaf emits into its own `dist/leaves/<leaf>/` directory so Tailwind CSS v4 consumers can scope `@source "../node_modules/@abeta.dev/ui/dist/leaves/<leaf>";` per leaf without scanning sibling bundles.

### A. Zero-Radix Subpaths (no `@radix-ui/*` required — JS & `.d.ts` verified with `tsc --skipLibCheck false`)

| Subpath(s) | Optional Peers Needed |
| :--- | :--- |
| `./utils` | None (RSC/Node-safe; re-exports `@abeta.dev/core/utils`) |
| `./hooks`, `./hooks/use-toast` | None (`react` only; pure structural types, zero Radix `.d.ts` imports) |
| `./accessible-tab-bar`, `./accordion`, `./app-splash-screen`, `./aspect-ratio`, `./async-combobox`, `./avatar`, `./badge`, `./breadcrumb`, `./button`, `./button-group`, `./card`, `./checkbox`, `./chip`, `./collapsible`, `./composer-command-menu`, `./copy-button`, `./countdown-undo-toast`, `./country-picker`, `./data-table`, `./delta-pill`, `./device-frame`, `./empty-state`, `./error-boundary`, `./error-state`, `./expiry-alert-strip`, `./field`, `./info-tip`, `./input`, `./input-group`, `./install-pwa-banner`, `./item`, `./label`, `./link-preview-card`, `./markdown-inline`, `./mobile-bottom-nav`, `./native-select`, `./network-status-banner`, `./percentage-split-editor`, `./progress`, `./radio-group`, `./rag-badge`, `./range-inputs`, `./range-slider`, `./responsive-dialog`, `./section-anchor-bar`, `./separator`, `./skeleton`, `./sparkline`, `./switch`, `./table`, `./tabs`, `./textarea`, `./toggle`, `./toggle-group` | None beyond `@abeta.dev/core`, `react`, `react-dom`, `lucide-react` |
| `./data-sheet` | `@tanstack/react-table` (`>=8.20.0 <9.0.0`) |
| `./pdf-canvas` | None (zero `.d.ts` or static runtime optional-peer imports; inject `pdfjs-dist >=4.0.0` at runtime via `pdfjsLib` or supply `rendererAdapter`; zero `@radix-ui/*` peers) |

### B. Radix / Widget-Backed Leaf Subpaths

| Subpath(s) | Optional Peers Needed |
| :--- | :--- |
| `./pdf` | `react-pdf` (`^10.0.0`), `pdfjs-dist` (`>=4.0.0`, peer of `react-pdf`) |
| `./dialog`, `./sheet` | `@radix-ui/react-dialog` |
| `./select` | `@radix-ui/react-select` |
| `./slider` | `@radix-ui/react-slider` |
| `./toast` | `@radix-ui/react-toast` |
| `./popover` | `@radix-ui/react-popover` |
| `./tooltip` | `@radix-ui/react-tooltip` |
| `./drawer` | `vaul` (`^1.1.2`), `@radix-ui/react-dialog` (referenced in `dist/leaves/drawer/index.d.ts` via `vaul`; required under strict PnP & `skipLibCheck: false`) |
| `./command` | `@radix-ui/react-dialog`, `cmdk` (`^1.1.1`) |
| `./combobox` | `@radix-ui/react-popover`, `cmdk` (`^1.1.1`) |
| `./async-select` | `cmdk` (`^1.1.1`) |
| `./calendar` | `@radix-ui/react-popover`, `react-day-picker` (`^9.14.0`) |
| `./date-range-picker` | `@radix-ui/react-popover`, `date-fns` (`^4.1.0`), `react-day-picker` (`^9.14.0`) |
| `./form` | `react-hook-form` (`^7.72.0`) |
| `./chart` | `recharts` (`>=3.0.0 <4.0.0`) |
| `./carousel` | `embla-carousel-react` (`^8.6.0`) |
| `./confetti` | `canvas-confetti` (`^1.9.4`) |
| `.` (root barrel) | Remaining 13 `@radix-ui/react-*` overlay/scroll/slider primitives listed in `packages/ui/package.json`, plus `sonner`, `input-otp`, `react-resizable-panels` (zero heavy optional peers: `recharts`, `cmdk`, `vaul`, `pdfjs-dist`, `react-pdf`, `react-day-picker`, `date-fns`, `react-hook-form`, `embla-carousel-react`, `canvas-confetti`, `@tanstack/react-table`) |

### C. Why Optional Peers Instead of a New `ui-primitives` Package in `0.x`?

Splitting into a brand-new `@abeta.dev/ui-primitives` package during `0.x` would break existing leaf import specifiers (`@abeta.dev/ui/chip`, `@abeta.dev/ui/info-tip`, etc.) and duplicate CSS `@source` paths. Making Radix/widget packages optional peers achieves **zero-Radix leaf installs today** with zero import-path churn, while keeping the option open to introduce a dedicated zero-Radix package alias in `v1.0.0` if demand warrants it.

---

## 4. `v1.0.0` Stabilization Plan

No breaking removals happen until every gate below is green across at least two consecutive minor releases:

| Milestone | Scope | Exit Gate |
| :--- | :--- | :--- |
| **Phase 1 — Packaging & Layer Stability (`v0.32.0`, this PR)** | Optional Radix/widget peers on `@abeta.dev/ui`, isolated `@abeta.dev/india/upi-qr` leaf & optional `qrcode` peer, `@abeta.dev/talent` leaf imports & minimal peers, pure structural `@abeta.dev/ui/hooks/use-toast` `.d.ts`, `@abeta.dev/core` peer range alignment, Tailwind v4 `@layer base` / `@layer components` cascade fix in `theme.css`/`tokens-base.css`, `COMPATIBILITY.md` with compiled-dist parity test. | Zero-Radix Vite + React 19 + `tsc --skipLibCheck false` client & SSR build (Fixture 3); `@abeta.dev/india/react` without `qrcode` in Node ESM + Vite SSR + esbuild (Fixture 4); standalone `@abeta.dev/talent` Vite client + SSR build (Fixture 5); Tailwind 4.3 layer-order & host-token fixture tests green; pure backend zero-`qrcode` fixture green (Fixture 1). |
| **Phase 2 — Compliance & Runtime Parity (`v0.33.1`)** | Cross-repo golden tax vectors (`go-fintech-india` ↔ `@abeta.dev/india`), `core/utils/webview` helpers, `pdf-canvas` browser fixture & Vite `?url` `workerSrc` recipe. | 100% golden-vector parity test pass; headless browser PDF test verified or explicitly documented where Chromium is absent. |
| **Phase 3 — Sunset Audit & Deprecation Drain (`v0.34.0`+)** | Audit every active entry in [`deprecations.json`](./deprecations.json) (`@abeta.dev/react-libs`, `@abeta.dev/react-libs/analytics`, `AmountSummaryItem.tax_rate`, `transportCost`, `tdsPercentage`, `@abeta.dev/ui` `ImpersonationBanner`, `tokens-base.css` `@layer abeta-ui` placement). | Downstream consumer dry-run shows zero active uses of deprecated APIs; codemods or exact search/replace tables published in `MIGRATION.md`. |
| **Phase 4 — Release Candidate & `v1.0.0` Freeze** | Real-browser E2E matrix (390px mobile + desktop, Light/Dark contrast, screen-reader spot checks on `DataSheet`, `Dialog`, `NotificationBellInbox`), React 18 CI verification lane, lockstep SemVer `1.0.0` peer ranges (`>=1.0.0 <2.0.0`), zero `--ignore-rules` `attw`, Sigstore provenance publish, and archive legacy omnibus `@abeta.dev/react-libs`. | 100% green CI + Playwright visual/a11y suite + 2-week RC soak with zero P0/P1 regressions across downstream apps. |
