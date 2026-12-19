# Compatibility Matrix & `v1.0.0` Stabilization Plan

> **Applies to:** `@abeta.dev/*` ecosystem (`v0.32.0` planned; not yet tagged or published)  
> **Deprecation Policy:** [`deprecations.json`](./deprecations.json) (`N+2` minor window or next major)

---

## 1. Runtime & Toolchain Baseline

| Requirement | Supported Range | Verified In CI |
| :--- | :--- | :--- |
| **Node.js** | `>= 20.0.0` | Node 24 |
| **React / React DOM** | `^18.2.0 \|\| ^19.0.0` | React 19 |
| **Tailwind CSS** | `^4.0.0` (`@abeta.dev/ui/theme.css` or `./tokens-base.css`) or none (`./style.css`) | Tailwind CSS 4.3.5 |
| **TypeScript** | `>= 5.0.0` (`exactOptionalPropertyTypes: true` safe) | TypeScript 5.9 |
| **Package Managers** | npm 7+, pnpm 8+, Yarn 4 (note peer note below for `--legacy-peer-deps` / npm 6) | npm 11 |

---

## 2. Inter-Package Compatibility Matrix

| Consumer Package | `@abeta.dev/core` | `@abeta.dev/ui` | Other Internal Peers |
| :--- | :--- | :--- | :--- |
| **`@abeta.dev/core`** | — | None (zero UI deps) | Optional `react` (`^18.2.0 \|\| ^19.0.0`) for `./hooks` |
| **`@abeta.dev/ui`** | **Peer** `>=0.31.0 <1.0.0` (required; prevents dual-singleton drift) | — | Optional peers per subpath (see Section 3) |
| **`@abeta.dev/india`** | None | Optional peer `>=0.31.0 <1.0.0` (`./react` only) | Optional `qrcode` (`^1.5.4`), `lucide-react`, `react`, `react-dom` (`./react` only) |
| **`@abeta.dev/talent`** | Transitive via `@abeta.dev/ui` | Dep `^0.32.0` | `lucide-react`, `react`, `react-dom`; optional `canvas-confetti` |
| **`@abeta.dev/auth`** | None | None | Optional `react`, `react-dom` (`./react` & `.`) |
| **`@abeta.dev/analytics`** | None | None | Optional `react`, `react-dom` (`./react`) |
| **`@abeta.dev/push`** | None | None | Optional `firebase` (`./fcm`), `react`, `react-dom` (`./react`) |
| **`@abeta.dev/mcp`** | None | None | None (zero runtime dependencies) |
| **`@abeta.dev/react-libs`** (deprecated omnibus) | Via `@abeta.dev/ui` | Re-exports | Pins `@abeta.dev/auth` to exact release version; sunset `v1.0.0` |

> **Breaking / behavioral note for `@abeta.dev/ui` (`v0.32.0`):**
> - `@abeta.dev/core` moved from `dependencies` (`^0.31.0`) to `peerDependencies` (`>=0.31.0 <1.0.0`) so host apps upgrading either package keep a **single shared instance** (critical for `useFocusTrap` ref-counted scroll locks and `usePWAInstall` capture state). npm 7+ and pnpm auto-install non-optional peers; `--legacy-peer-deps`, npm 6, and strict Yarn PnP consumers must list `@abeta.dev/core` explicitly.
> - All 27 `@radix-ui/react-*` packages, `sonner`, `date-fns`, `input-otp`, and `react-resizable-panels` moved from `@abeta.dev/ui` `dependencies` to optional `peerDependencies`. Consumers importing the `@abeta.dev/ui` **root barrel** (`.`) in a bundler must install the peers referenced by the barrel, while leaf-subpath consumers install only the peers for the subpaths they actually import.
> - `qrcode` moved from `@abeta.dev/india` `dependencies` to optional `peerDependencies` (used solely by `UpiQrCard` in `@abeta.dev/india/react`).

---

## 3. `@abeta.dev/ui` Subpath Optional-Peer Install Matrix

Only `class-variance-authority`, `clsx`, and `tailwind-merge` remain direct runtime dependencies of `@abeta.dev/ui` (plus required peer `@abeta.dev/core` and `react`/`react-dom`/`lucide-react` for UI components).

### A. Zero-Radix Subpaths (no `@radix-ui/*` required)

| Subpath(s) | Optional Peers Needed |
| :--- | :--- |
| `./utils` | None (RSC/Node-safe; re-exports `@abeta.dev/core/utils`) |
| `./hooks`, `./hooks/use-toast` | None (`react` only) |
| `./accessible-tab-bar`, `./badge`, `./card`, `./chip`, `./countdown-undo-toast`, `./data-table`, `./expiry-alert-strip`, `./info-tip`, `./input`, `./native-select`, `./rag-badge`, `./range-inputs`, `./responsive-dialog`, `./table` | None beyond `@abeta.dev/core`, `react`, `react-dom`, `lucide-react` |
| `./data-sheet` | `@tanstack/react-table` (`>=8.20.0 <9.0.0`) |

### B. Radix / Widget-Backed Leaf Subpaths

| Subpath(s) | Optional Peers Needed |
| :--- | :--- |
| `./button`, `./copy-button`, `./empty-state`, `./error-boundary`, `./input-group`, `./install-pwa-banner`, `./network-status-banner` | `@radix-ui/react-slot` |
| `./pdf-canvas` | `@radix-ui/react-slot`, `pdfjs-dist` (`>=4.0.0`, optional when injecting `pdfjsLib`) |
| `./pdf` | `@radix-ui/react-slot`, `pdfjs-dist` (`>=4.0.0`), `react-pdf` (`^10.0.0`) |
| `./field` | `@radix-ui/react-label`, `@radix-ui/react-separator` |
| `./dialog`, `./sheet` | `@radix-ui/react-dialog` |
| `./select` | `@radix-ui/react-select` |
| `./switch` | `@radix-ui/react-switch` |
| `./tabs` | `@radix-ui/react-tabs` |
| `./slider` | `@radix-ui/react-slider` |
| `./toast` | `@radix-ui/react-toast` |
| `./popover` | `@radix-ui/react-popover` |
| `./tooltip` | `@radix-ui/react-tooltip` |
| `./drawer` | `vaul` (`^1.1.2`) |
| `./command` | `@radix-ui/react-dialog`, `cmdk` (`^1.1.1`) |
| `./combobox` | `@radix-ui/react-dialog`, `@radix-ui/react-popover`, `@radix-ui/react-slot`, `cmdk` (`^1.1.1`) |
| `./async-select` | `@radix-ui/react-dialog`, `cmdk` (`^1.1.1`) |
| `./calendar` | `@radix-ui/react-popover`, `@radix-ui/react-slot`, `react-day-picker` (`^9.14.0`) |
| `./date-range-picker` | `@radix-ui/react-popover`, `@radix-ui/react-slot`, `date-fns` (`^4.1.0`), `react-day-picker` (`^9.14.0`) |
| `./form` | `@radix-ui/react-label`, `@radix-ui/react-slot`, `react-hook-form` (`^7.72.0`) |
| `./chart` | `@radix-ui/react-slot`, `recharts` (`>=3.0.0 <4.0.0`) |
| `./carousel` | `@radix-ui/react-slot`, `embla-carousel-react` (`^8.6.0`) |
| `./confetti` | `canvas-confetti` (`^1.9.4`) |
| `.` (root barrel) | All `@radix-ui/react-*` primitives listed in `packages/ui/package.json`, plus `sonner`, `input-otp`, `react-resizable-panels` (zero heavy peers like `recharts`/`cmdk`/`vaul`/`pdfjs-dist`/`@tanstack/react-table`) |

### C. Why Optional Peers Instead of a New `ui-primitives` Package in `0.x`?

Splitting into a brand-new `@abeta.dev/ui-primitives` package during `0.x` would break existing leaf import specifiers (`@abeta.dev/ui/chip`, `@abeta.dev/ui/info-tip`, etc.) and duplicate CSS `@source` paths. Making Radix/widget packages optional peers achieves **zero-Radix leaf installs today** with zero import-path churn, while keeping the option open to introduce a dedicated zero-Radix package alias in `v1.0.0` if demand warrants it.

---

## 4. `v1.0.0` Stabilization Plan

No breaking removals happen until every gate below is green across at least two consecutive minor releases:

| Milestone | Scope | Exit Gate |
| :--- | :--- | :--- |
| **Phase 1 — Packaging & Layer Stability (`v0.32.0`, this PR)** | Optional Radix/widget peers on `@abeta.dev/ui`, optional `qrcode` peer on `@abeta.dev/india`, `@abeta.dev/core` peer range alignment, Tailwind v4 `@layer components` fix in `tokens-base.css`/`theme.css`, `COMPATIBILITY.md`. | Zero-Radix Vite + Tailwind 4 + React 19 client & SSR build; Tailwind 4.3 layer-order & host-token fixture test green; pure backend zero-`qrcode` fixture green. |
| **Phase 2 — Compliance & Runtime Parity (`v0.33.0`, planned)** | Cross-repo golden tax vectors (`go-fintech-india` ↔ `@abeta.dev/india`), `core/utils/webview` helpers, `pdf-canvas` browser fixture & Vite `?url` `workerSrc` recipe. | 100% golden-vector parity test pass; headless browser PDF test verified or explicitly documented where Chromium is absent. |
| **Phase 3 — Sunset Audit & Deprecation Drain (`v0.34.0`+)** | Audit every active entry in [`deprecations.json`](./deprecations.json) (`@abeta.dev/react-libs`, `@abeta.dev/react-libs/analytics`, `AmountSummaryItem.tax_rate`, `transportCost`, `tdsPercentage`, `@abeta.dev/ui` `ImpersonationBanner`, `tokens-base.css` `@layer abeta-ui` placement). | Downstream consumer dry-run shows zero active uses of deprecated APIs; codemods or exact search/replace tables published in `MIGRATION.md`. |
| **Phase 4 — Release Candidate & `v1.0.0` Freeze** | Real-browser E2E matrix (390px mobile + desktop, Light/Dark contrast, screen-reader spot checks on `DataSheet`, `Dialog`, `NotificationBellInbox`), lockstep SemVer `1.0.0` peer ranges (`>=1.0.0 <2.0.0`), zero `--ignore-rules` `attw`, Sigstore provenance publish, and archive legacy omnibus `@abeta.dev/react-libs`. | 100% green CI + Playwright visual/a11y suite + 2-week RC soak with zero P0/P1 regressions across downstream apps. |
