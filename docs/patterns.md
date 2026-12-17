# Engineering Patterns & Guardrails

> **Grounding Step 4 of 6:** Read immediately after [`docs/flows.md`](./flows.md) and before querying CodeGraph / `@abeta.dev/mcp` symbols.  
> **Rule:** Every code change must conform to these patterns; CI gates reject violations automatically.

---

## 1. RSC & `'use client'` Directive Discipline (ADR-0003, ADR-0006)

- **Client modules** (hooks, DOM APIs, Radix UI primitives) MUST start with `'use client';` at line 1 (verified in the first 40 bytes of compiled `dist/*.js` and `dist/*.cjs` by `scripts/verify-directives.mjs`).
- **Universal / server modules** (`@abeta.dev/ui/utils`, `@abeta.dev/india`, `@abeta.dev/auth/core`, `@abeta.dev/analytics`, `@abeta.dev/push` `.`/`./fcm`/`./sw`, `@abeta.dev/mcp`, root `./utils`, `./india`, `./analytics`) MUST NEVER contain `'use client'` anywhere in source or compiled output — including inside prose strings or tool descriptions (use `"React client boundary"` / `"useClientRequired: true"` in docs/metadata strings emitted into universal bundles).
- **Heavy browser workers** (`pdfjs-dist` in `PdfViewer`) MUST stay isolated in `./pdf` subpaths (`@abeta.dev/ui/pdf`, `@abeta.dev/react-libs/pdf`).

---

## 2. Leaf-Import Isolation & Optional Peer Purity (ADR-0002)

- **No omnibus self-imports:** Files inside `packages/*` and `examples/*` MUST NOT import from `@abeta.dev/react-libs`.
- **No UI barrel leaks in server bundles:** Universal/server bundles (`packages/india/dist/index.*`, `packages/auth/dist/core.*`, `packages/analytics/dist/index.*`, `packages/push/dist/index.*`, `packages/push/dist/fcm/index.*`, `packages/push/dist/sw/index.*`, `packages/mcp/dist/index.*`) MUST NOT import React, DOM packages, or `@abeta.dev/ui`. And `packages/push/dist/index.*` MUST NOT import `firebase`.
- **Heavy optional peers stay on leaf subpaths:** `recharts`, `pdfjs-dist`, `cmdk`, `vaul`, and `react-day-picker` must never bleed into lightweight primitives (`./button`, `./card`, `./badge`, `./input`, `./dialog`, etc.). Pure React hooks live in `@abeta.dev/ui/hooks` with zero Radix UI, Recharts, or Lucide overhead, and `.xlsx` export is built-in zero-dependency (`buildXlsxBlob`) with zero `xlsx` peer dependency.
- **Enforcement:** `npm run check:leaf-imports` (`scripts/check-leaf-imports.mjs`) + ESLint `no-restricted-imports` in `eslint.config.mjs`.

---

## 3. Tailwind CSS v4 & Semantic Design Token Pattern (`DESIGN.md`)

- **CSS-first v4 only:** Never introduce `tailwind.config.js` or `tailwind.config.ts`. Define variables in [`src/styles/theme.css`](../src/styles/theme.css) using `@theme inline`.
- **Semantic tokens over raw palette shades:** Use `bg-primary`, `text-primary`, `bg-card`, `text-foreground`, `text-muted-foreground`, `border-input`, `ring-ring`, `bg-destructive` rather than hardcoded Tailwind colors (`indigo-*`, `blue-*`, `violet-*`). Official third-party brand buttons (e.g., LinkedIn `#0A66C2`, GitHub `#24292F`) must carry an explicit inline guideline comment when using brand colors.
- **Class merging:** Always merge `className` overrides via `cn(...)` (`clsx` + `tailwind-merge`).
- **Enforcement:** ESLint `design-tokens` rules (covering `src/` and `packages/auth/src/components/`) and `impeccable detect` (must return `[]`).

---

## 4. Dual ESM/CJS Packaging & Strict TypeScript (ADR-0001, ADR-0007)

- **Dual outputs:** Every package compiles ESM (`.js`, `.d.ts`) and CJS (`.cjs`, `.d.cts`) via `tsup` with explicit `exports` and `typesVersions` maps in `package.json`.
- **Zero `--ignore-rules` in `attw`:** `@arethetypeswrong/cli` must pass with zero rule suppressions across root and all 7 scoped packages (`npm run check:types-packages` and `docs-match-tree.mjs` Check C). Never add `--ignore-rules`.
- **`exactOptionalPropertyTypes: true` safety (ADR-0007):** Explicitly type optional fields that may receive `undefined` (e.g., `prop?: T | undefined`) or omit keys conditionally instead of spreading `{ key: undefined }`.
- **Security ESLint hygiene:** Never leave `eslint` warnings (`--max-warnings 0`). Avoid dynamic bracket indexing (`obj[key]`, `arr[idx]`) where `Map`, `Array.prototype.at()`, or explicit switches prevent `security/detect-object-injection`.

---

## 5. Accessibility (WCAG 2.2 AA) & Component API Conventions (ADR-0004, ADR-0005)

- **Dynamic ID pairing:** Always generate element IDs with `React.useId()` (never hardcoded IDs) to link `<label htmlFor>`, `<input id>`, and `aria-describedby`.
- **Accessible async, live-region & focus states:** Invalid fields set `aria-invalid={!!error}`; offline/error banners declare `role="alert"` + `aria-live="assertive"` + `aria-atomic="true"`, while non-blocking sync/retry banners use `role="status"` + `aria-live="polite"`; static table status pills (`RagBadge`) deliberately omit `role="status"` so large tables never spam screen-reader live regions; `AccessibleTabBar` badges carry `data-slot="tab-badge"` + `data-active` and use `bg-current/15 text-current` when selected to preserve WCAG AA contrast on custom dark active tabs; `ExpiryAlertStrip` exposes `role="progressbar"` with `aria-valuenow` / `aria-valuemin` / `aria-valuemax`, a polite `sr-only` `role="status"` urgent summary, and full `labels` i18n overrides; loading/retrying buttons render a spinner with `motion-reduce:animate-none` and set `aria-busy="true"` (`NetworkStatusBanner`, `NetworkRetryState`). Custom modals/drawers without Radix Dialog should trap keyboard focus via `useFocusTrap(containerRef, active, onEscape)` so focus wraps on `Tab`/`Shift+Tab` and restores on close.
- **Defensive HTML, URL, spreadsheet, feature-flag & client JWT/impersonation security:** Print helpers (`buildPrintDocumentHtml` / `printHtmlDocument`) escape `<title>` via pure `escapeHtml` (`@abeta.dev/ui/utils`) and neutralize `</style` sequences before writing into detached (`opener = null`) popups or hidden iframe fallbacks. Untrusted external links MUST pass through `safeHttpUrl(raw)` (strict `http:`/`https:` only). Spreadsheet exports (`buildCsv`, `buildXlsxBlob`, `exportData`) neutralize CWE-1236 triggers and control/zero-width numeric bypasses (`Number("\t123") === 123`) via `sanitizeSpreadsheetValue`, and CSV imports (`parseCsv`) enforce `maxBytes` (5 MiB), `maxRows` (25,000), and `maxColumns` (1,000) DoS caps plus prototype-pollution key filtering. Browser-safe JWT helpers (`decodeJwtPayload`, `isTokenExpired`, `getTokenSecondsRemaining` in `@abeta.dev/auth/core`) inspect Base64URL claims without cryptographic verification and MUST NEVER substitute for backend JWT verification; RBAC checks (`createPermissionEvaluator`) and feature-flag normalization (`normalizeFeatureFlagMap`, `isFeatureEnabled`) use `Map`/own-property lookups with prototype-pollution guards; RFC 8693 impersonation parsing (`parseImpersonationClaim`) always fails closed to `"read_only"` mode unless `"full"` is explicitly present and clamps `expiresAt` to the tighter of `act.exp` and outer JWT `exp`. Exact Indian currency math (`formatPaiseInr`, `rupeesToPaise`, `paiseToRupees` in `@abeta.dev/india`) uses pure integer arithmetic without float drift, and `todayIST` / `formatISTDate` / `resolveIncomeTaxActLabel` apply fixed `UTC+05:30` offset math independent of host locale/timezone.
- **Controlled & uncontrolled symmetry (ADR-0005):** Stateful inputs/widgets accept both controlled (`value` / `onValueChange`) and uncontrolled (`defaultValue`) modes cleanly, and support configurable domain thresholds with safe defaults (e.g. `MatchScoreGauge` `thresholds?: MatchScoreThresholds`, default `85 / 70 / 50`).
- **SSR hydration safety:** Never call non-deterministic `new Date()`, `Math.random()`, or `window.*` during initial render; defer client-only measurements to `useEffect` or accept deterministic props (e.g. `issueDate` on `ProofOfWorkCertificate`, `now` on `ExpiryAlertStrip` and `evaluateExpiryItem`, `nowMs` on `ImpersonationBanner`).

---

## 6. Strict Deprecation Windows & Backward Compatibility

- **100% backward compatibility on root:** Never break existing `@abeta.dev/react-libs` exports or prop signatures. Any synced UI component change in `packages/ui` or `packages/talent` must preserve re-exports in `src/index.ts`.
- **Formal sunset registry:** Every `@deprecated` JSDoc annotation in source MUST have a matching entry in [`deprecations.json`](../deprecations.json) with `deprecatedSince`, `removeIn`, `status`, `replacement`, and `migrationDoc`.
- **Enforcement:** `npm run check:deprecations` (`scripts/check-deprecations.mjs`).

---

## 7. Zero-Drift Docs, Starter Templates & AI Artifacts

- **No unmeasured metrics:** Never hardcode volatile test counts, coverage percentages, or unverified bundle sizes in Markdown docs (`scripts/measure-metrics.mjs` verifies docs against measured output).
- **No fabricated symbols:** Every component or symbol listed in `README.md` or `CHANGELOG.md` `### Added` must exist in real TypeScript exports (`scripts/inventory-symbols.mjs`).
- **Mandatory Changelog & Release Parity Guardrail:** Every release MUST include a dated, non-empty Keep-a-Changelog entry (`## [x.y.z] - YYYY-MM-DD` with at least one bullet) in root `CHANGELOG.md` AND all 7 `packages/*/CHANGELOG.md` files, plus matching sections in `MIGRATION.md` (`## Upgrading to vx.y.z`), `WIKI.md`, `QUALITY_STANDARDS_AND_AUDIT_SCORECARD.md`, `README.md`, `llms*.txt`, and all 9 `SKILL.md` files — enforced automatically in both `scripts/verify-release-version.mjs` and `scripts/docs-match-tree.mjs` (Check A).
- **Keep starter templates valid:** Every `@abeta.dev/*` import specifier in `examples/*` must resolve against workspace `package.json` `exports` (`npm run check:examples`).
- **Keep RAG & Context Graph synchronized:** After changing packages, exports, ADRs, skills, or grounding docs, run `npm run generate:ai-artifacts` and verify `npm run check:truth`.
- **Next Grounding Step:** Query symbols and runtime boundaries via [`public/context-graph.json`](../public/context-graph.json) / `@abeta.dev/mcp` (and local `graphify-out/graph.json` if present), then open exact source files **only for verification** before editing.
