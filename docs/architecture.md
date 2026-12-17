# Architecture — `@abeta.dev` React Monorepo

> **Grounding Step 2 of 6:** Read immediately after [`AGENTS.md`](../AGENTS.md) and before [`docs/flows.md`](./flows.md).  
> **Scope:** 7 domain-scoped workspace packages (`packages/*`) + 1 legacy omnibus root package (`@abeta.dev/react-libs`).

---

## 1. Monorepo Package Topology & Dependency Graph

The repository is an npm workspace + Turborepo monorepo publishing **8 packages** under `@abeta.dev/*` (npm with Sigstore OIDC provenance) and `@abeta-dev/*` (GitHub Packages).

```mermaid
flowchart TD
  UI["@abeta.dev/ui\n(packages/ui)\nDesign system, CSS, 18 leaf bundles, ./pdf"]
  INDIA["@abeta.dev/india\n(packages/india)\nPure GST/PAN/IFSC/UPI + ./react cards"]
  TALENT["@abeta.dev/talent\n(packages/talent)\nCertificates, quizzes, hiring pipeline UI"]
  AUTH["@abeta.dev/auth\n(packages/auth)\nZero-React ./core + ./react + Auth UI"]
  ANALYTICS["@abeta.dev/analytics\n(packages/analytics)\nPure Node/RSC engine + ./react trackers"]
  PUSH["@abeta.dev/push\n(packages/push)\nW3C VAPID + ./fcm + ./sw + ./react SSE Inbox"]
  MCP["@abeta.dev/mcp\n(packages/mcp)\nZero-dep offline stdio MCP server + SDK"]
  ROOT["@abeta.dev/react-libs\n(root '.')\nDeprecated omnibus compatibility barrel"]

  INDIA -. "optional peer (./react)" .-> UI
  TALENT --> UI
  ROOT --> AUTH
  ROOT -. "re-exports legacy subpaths" .-> UI
  ROOT -. "re-exports legacy subpaths" .-> INDIA
  ROOT -. "re-exports legacy subpaths" .-> TALENT
  ROOT -. "re-exports legacy subpaths" .-> ANALYTICS
```

### Package Boundaries & Entrypoints

| Package | Path | Role | Primary Subpaths |
| :--- | :--- | :--- | :--- |
| **`@abeta.dev/ui`** | `packages/ui` | Accessible React 18/19 + Tailwind CSS v4 + Radix UI design system primitives (`AccessibleTabBar`, `ResponsiveDialog`, `PanelErrorBoundary`, `RagBadge`, `ExpiryAlertStrip`, `NetworkStatusBanner`, `NetworkRetryState`), lightweight pure `./hooks` subpath (`useKeyedAsyncResource`, `useMutationAction`, `useOfflineQueue`, `useFocusTrap`, `useClickBackpressure`), RSC-safe `./utils` (`safeHttpUrl`, `escapeHtml`, CWE-1236 `buildCsv` & zero-dep `buildXlsxBlob`, bounded RFC 4180 `parseCsv` & `normalizeCsvHeader`, `normalizeRagTone`, `evaluateExpiryItem`, `extractErrorMessage`, `buildQueryString`, `parseContentDispositionFilename`, headless `createOfflineRetryQueue`), `printHtmlDocument`, dual CSS delivery, isolated PDF viewer, and 18 micro-bundles. | `.`, `./utils`, `./hooks`, `./pdf`, `./hooks/use-toast`, `./theme.css`, `./style.css`, `./button`, `./card`, `./dialog`, `./data-table`, `./chart`, `./command`, `./form`, `./calendar`, `./date-range-picker`, etc. |
| **`@abeta.dev/india`** | `packages/india` | Offline Indian statutory validators (GSTIN, PAN, IFSC, FSSAI, Pincode, Phone, Bank Account), GST split & TDS calculators, timezone-safe IST dates & exact-paise INR formatting (`todayIST`, `formatISTDate`, `rupeesToPaise`, `paiseToRupees`, `formatPaiseInr`, `formatInrCompact`, `CASH_80G_LIMIT_PAISE`, `isCashDonationOver80GCap`, `resolveIncomeTaxActLabel`), Lakhs/Crores formatting, NPCI UPI URIs, regional datasets, and bilingual FinTech cards. | `.` (RSC/Node), `./react` (Client) |
| **`@abeta.dev/talent`** | `packages/talent` | `ProofOfWorkCertificate` (print-optimized), `CheckpointRunner`, `DiagnosticQuiz`, `PipelineKanban`, `ProofOfWorkCard`, `MatchScoreGauge`, `RadarSweep`, `SalaryRangeDisplay`. | `.` (Client) |
| **`@abeta.dev/auth`** | `packages/auth` | Headless `AuthClient` (HttpOnly refresh mutex, CSRF, cross-tab invalidation), `createAuthenticatedFetch`, browser-safe JWT payload helpers (`decodeJwtPayload`, `isTokenExpired`, `getTokenSecondsRemaining`), RBAC `createPermissionEvaluator`, feature-flag & RFC 8693 impersonation primitives (`isFeatureEnabled`, `normalizeFeatureFlagMap`, `parseImpersonationClaim`, `isImpersonationExpired`, `FeatureFlagProvider`, `useFeatureFlags`, `useFeatureFlag`, `FeatureDisabledGuard`, `ImpersonationBanner`), `TokenManager`, PKCE helpers, React bindings, and semantic-token auth forms. | `./core` (Zero-React), `./react` (Client), `.` (Full client + UI) |
| **`@abeta.dev/analytics`** | `packages/analytics` | Behavioral `AnalyticsEngine`, offline-persisted `AnalyticsQueue`, `SessionManager`, `DomTracker`, `createRuntimeErrorWatchdog` (burst-throttled runtime/API/freeze telemetry), pluggable vendor adapters (`ConsoleAdapter`, `HttpAdapter`, `GoogleAnalyticsAdapter`, `MixpanelAdapter`), and React hooks/wrappers. | `.` (RSC/Node), `./react` (Client) |
| **`@abeta.dev/push`** | `packages/push` | Zero-dependency W3C Web Push (RFC 8291/8292 VAPID default), isolated optional Firebase FCM adapter (`./fcm`), Service Worker lifecycle helpers (`./sw` + root templates), `createBffPushTransport` (`sdui-bff@v0.6.0`), and accessible React push + SSE inbox UI (`PushPermissionBanner`, `NotificationPreferencesCard`, `NotificationBellInbox`). | `.` (Universal), `./fcm` (Isolated FCM), `./sw` (Service Worker), `./react` (Client) |
| **`@abeta.dev/mcp`** | `packages/mcp` | Zero-dependency offline-first stdio MCP server (`abeta-mcp`) and programmatic SDK over `registry.json`, `context-graph.json`, `rag-chunks.jsonl`, and `llms.txt`. | `.` (Node SDK), `bin: abeta-mcp` |
| **`@abeta.dev/react-libs`** | `.` (root) | Backward-compatible omnibus re-export package formally tracked in [`deprecations.json`](../deprecations.json) (sunset `v1.0.0`). | `.`, `./utils`, `./india`, `./india/react`, `./analytics`, `./analytics/react`, `./pdf`, `./hooks/use-toast`, `./auth`, leaf micro-bundles |

---

## 2. Three-Tier Runtime Boundary Architecture

Every compiled ESM/CJS artifact belongs to exactly one runtime tier, enforced automatically in CI by `scripts/verify-directives.mjs` and `scripts/check-leaf-imports.mjs`:

1. **Universal / RSC / Node-Safe Tier (Zero `'use client'`, Zero DOM/React leaks):**
   - `@abeta.dev/ui/utils`, `@abeta.dev/india`, `@abeta.dev/auth/core`, `@abeta.dev/analytics`, `@abeta.dev/push` (`.`, `./fcm`, `./sw`), `@abeta.dev/mcp`, and legacy `@abeta.dev/react-libs/{utils,india,analytics}`.
   - Guaranteed free of `'use client'` anywhere in the compiled body and free of `@abeta.dev/ui` imports so backend/RSC services pay zero UI bloat.
2. **React Client Component Tier (`'use client';` required within first 40 bytes):**
   - `@abeta.dev/ui` (root + lightweight `./hooks` + 18 leaf micro-bundles + `./hooks/use-toast`), `@abeta.dev/india/react`, `@abeta.dev/talent`, `@abeta.dev/auth` & `@abeta.dev/auth/react`, `@abeta.dev/analytics/react`, `@abeta.dev/push/react`.
3. **Isolated Browser Worker Tier:**
   - `@abeta.dev/ui/pdf` and `@abeta.dev/react-libs/pdf` isolate `pdfjs-dist` worker code away from both SSR bundles and default UI barrels.

---

## 3. Dual CSS Delivery Architecture

- **Tailwind CSS v4 Consumers:** Import `@abeta.dev/ui/theme.css` (defining `@theme inline` tokens and cascade layer order) and declare `@source "../node_modules/@abeta.dev/ui";` (plus other installed `@abeta.dev/*` UI packages). No `tailwind.config.*` file is used.
- **Zero-Tailwind Consumers:** Import `@abeta.dev/ui/style.css` once at the application entry point. Compiled utility classes and variables are encapsulated inside `@layer abeta-ui` (and `@layer react-libs` for root) to prevent host stylesheet collisions.
- **Token Authority:** [`src/styles/theme.css`](../src/styles/theme.css) and [`DESIGN.md`](../DESIGN.md) own all semantic variables (`--background`, `--foreground`, `--primary`, `--destructive`, `--border`, `--ring`, `--radius`, Okabe-Ito `--chart-1..5`).

---

## 4. Knowledge Graph, RAG & AI Discovery Layer

| Artifact | Location | Consumer Role |
| :--- | :--- | :--- |
| **Machine Context Graph** | [`public/context-graph.json`](../public/context-graph.json) | Committed, CI-verified JSON-LD graph mapping Ecosystem → Packages → Subpaths → Symbols → Deprecations → ADRs → Skills → Grounding Docs. |
| **RAG Corpus** | [`public/rag-chunks.jsonl`](../public/rag-chunks.jsonl) | Pre-chunked, URN-linked, SHA-256-stamped JSONL records for vector/hybrid retrieval. |
| **Package Registry** | [`public/registry.json`](../public/registry.json) | Structured catalog of all 8 packages, subpaths, runtime flags, peers, and URLs. |
| **LLM Indexes & Skills** | [`llms.txt`](../llms.txt), [`public/llms-full.txt`](../public/llms-full.txt), `skills/react-libs*/SKILL.md` | Compact and full `llmstxt.org` indexes + 9 portable Agent Skills. |
| **MCP Server** | [`packages/mcp`](../packages/mcp/README.md) | Offline-first stdio MCP server (`npx -y @abeta.dev/mcp`) exposing 5 query tools and 4 resources. |
| **Local AST CodeGraph** | `graphify-out/graph.json`, `graphify-out/GRAPH_REPORT.md` | Gitignored local call/import AST graph for deep intra-file impact tracing when present. |

---

## 5. Authoritative References & ADRs

- **Product & Design Authorities:** [`PRODUCT.md`](../PRODUCT.md) (product truth), [`DESIGN.md`](../DESIGN.md) (visual tokens & accessibility craft), [`docs/analytics-architecture.md`](./analytics-architecture.md), [`docs/push-notifications-architecture.md`](./push-notifications-architecture.md).
- **Architecture Decision Records (`docs/adr/`):**
  - [`0001-tsup-and-dual-module-publishing.md`](./adr/0001-tsup-and-dual-module-publishing.md) — Dual ESM/CJS + DTS build architecture
  - [`0002-peer-vs-optional-dependencies.md`](./adr/0002-peer-vs-optional-dependencies.md) — Optional peer dependency strategy
  - [`0003-ssr-and-react-server-components-architecture.md`](./adr/0003-ssr-and-react-server-components-architecture.md) — RSC & `'use client'` boundaries
  - [`0004-accessibility-baseline-and-wcag-compliance.md`](./adr/0004-accessibility-baseline-and-wcag-compliance.md) — WCAG 2.1/2.2 AA baseline
  - [`0005-controlled-and-uncontrolled-component-convention.md`](./adr/0005-controlled-and-uncontrolled-component-convention.md) — State ownership conventions
  - [`0006-domain-subpath-isolation-architecture.md`](./adr/0006-domain-subpath-isolation-architecture.md) — Domain subpath isolation
  - [`0007-exact-optional-property-types-compatibility.md`](./adr/0007-exact-optional-property-types-compatibility.md) — Strict `exactOptionalPropertyTypes` compatibility
- **Next Grounding Step:** Continue to [`docs/flows.md`](./flows.md).
