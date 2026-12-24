# CLAUDE.md — Claude Code Developer Guide

> **Developer Guidelines & Operational Procedures for Claude Code CLI (`v0.39.1`)**  
> **Repository:** `@abeta.dev/react-libs` (Omnibus) & `@abeta.dev/*` Workspace Monorepo  
> **Technologies:** React 19 / 18, TypeScript (Strict), Tailwind CSS v4, Native Primitives + Base UI (`@base-ui/react`), Vitest, Turborepo

---

## 0. Mandatory Grounding Before Generation (Fixed Analysis Order)

Before writing or editing code, follow the repository's fixed grounding sequence:

`AGENTS.md → docs/architecture.md → docs/flows.md → docs/patterns.md → CodeGraph / @abeta.dev/mcp symbols (public/context-graph.json, graphify-out/graph.json) → source reads only for verification`

1. Read [`AGENTS.md`](./AGENTS.md) for package boundaries, CI invariants, and operational gates.
2. Read [`docs/architecture.md`](./docs/architecture.md), [`docs/flows.md`](./docs/flows.md), and [`docs/patterns.md`](./docs/patterns.md) before touching implementation code.
3. Resolve exact symbols, subpaths, and RSC/client boundaries via [`public/context-graph.json`](./public/context-graph.json) or `@abeta.dev/mcp` (`abeta_lookup_symbol`, `abeta_check_rsc_boundary`, `abeta_traverse_context_graph`, `abeta_search_rag`) — and local `graphify-out/graph.json` if present.
4. Perform targeted **source reads only for verification** of exact lines before applying edits.

---

## 1. Quick Commands Reference

### Building & Compiling
```bash
# Build root omnibus library and compile Tailwind CSS v4
npm run build

# Build all eight scoped workspace packages (@abeta.dev/{core,ui,india,talent,auth,analytics,push,mcp})
npm run build:packages

# Rebuild only Tailwind CSS v4 theme and utility bundle
npm run build:css
```

### Testing & Verification
```bash
# Run full Vitest suite with coverage
npm run test

# Run a specific test file
npx vitest run src/components/ui/forms/__tests__/button.test.tsx

# Run SSR hydration smoke tests
npm run check:ssr

# Run visual snapshot/smoke tests
npm run test:visual

# Run performance benchmarking (P95 latency enforcement <= 750ms)
npm run perf
```

### Linting & Quality Truth Gates
```bash
# Typecheck root codebase
npm run check:types

# Typecheck auth package
npm run --prefix packages/auth check:types

# Lint with zero warnings tolerated
npm run lint

# Auto-fix linting issues
npm run lint:fix

# Run CI Truth Gate (Checks A–I: versions, attw without ignore-rules, directives, symbol inventory, AI/RAG drift, leaf-imports, deprecations, examples, mandatory grounding)
npm run check:truth

# Check bundle size budgets against built artifacts
npm run check:size

# Verify 'use client' directives and universal module cleanliness
npm run check:directives
```

### Storybook
```bash
# Start Storybook development server on http://localhost:6006
npm run storybook

# Build static Storybook site
npm run build-storybook
```

---

## 2. Monorepo Architecture & Package Mapping

When writing new features, components, or bugfixes, always identify the appropriate package boundary:

| Package | Path | Responsibility | Primary Entrypoints |
| :--- | :--- | :--- | :--- |
| **`@abeta.dev/core`** | `packages/core` | Zero-Radix, zero-Lucide, zero-optional-peer pure RSC utilities (`cn`, formatters, masking, `safeHttpUrl`, `safeAllowedHostUrl`, `escapeHtml`, CWE-1236 `buildCsv`/`buildTsv`/`buildXlsxBlob`, bounded `parseCsv`, BigInt `numericInput` & multi-currency `money`, IANA `timezone`, `createOfflineRetryQueue`, `printHtmlDocument`, SPA resilience `createChunkRecoveryHandler`/`importWithRetry`, `createVersionCacheEvictor`, `detectInAppWebView`/`buildAndroidIntentBreakoutUrl`, `normalizeDecodedDates`, `createServerClockOffsetTracker`), SSR-hydration-safe React 18/19 hooks (`useLocalStorage`, `usePWAInstall`, `usePlatform`, `useOfflineQueue`, `useFocusTrap`, `lazyWithRetry`, `useConnectionQuality`, `useTableKeyboardNav`), browser media helpers (`./media`), and zero-dep Vite 5/6/7/8 Rollup/Rolldown plugin (`abetaVitePlugin()` on `./vite`). | `@abeta.dev/core`, `./utils` (RSC/Node), `./hooks` (Client), `./media` (Browser), `./vite` (Vite 5/6/7/8) |
| **`@abeta.dev/ui`** | `packages/ui` | Zero-Radix Tailwind v4 + native/Base UI design system with 100% leaf export parity (zero heavy optional peers in root `.`; 99 zero-dependency leaf subpaths; single optional `@base-ui/react` peer across 21 overlay/menu/select/scroll-area/sidebar/slider leaves incl. `./alert-dialog`, `./context-menu`, `./dropdown-menu`, `./hover-card`, `./menubar`, `./navigation-menu`, `./scroll-area`, `./sidebar`; isolated `./input-otp`, `./resizable`, `./sonner`), 132 standalone leaf micro-bundles in isolated `dist/leaves/<leaf>/` dirs (flagship `./data-sheet`, CSP-safe sandboxed `./pdf` & `./pdf-canvas`, and every non-deprecated root UI component), facade `./utils` & `./hooks` over `@abeta.dev/core`, and triple CSS delivery (`./theme.css`, `./tokens-base.css`, `./style.css`). | `@abeta.dev/ui`, `./utils`, `./hooks`, `./pdf`, `./pdf-canvas`, `./hooks/use-toast`, `./theme.css`, `./tokens-base.css`, `./style.css`, 132 leaf micro-bundles |
| **`@abeta.dev/india`** | `packages/india` | Zero-bloat India statutory tax (`calculateGSTSplit`, `calculateTDS`), GSTIN/PAN/IFSC/FSSAI validators, NPCI UPI URIs, and regional cards. | `@abeta.dev/india` (RSC/Server), `@abeta.dev/india/react` (Client) |
| **`@abeta.dev/talent`** | `packages/talent` | `ProofOfWorkCertificate`, `CheckpointRunner`, `DiagnosticQuiz`, `PipelineKanban`, `ProofOfWorkCard`, `MatchScoreGauge`, `RadarSweep`, `SalaryRangeDisplay`. | `@abeta.dev/talent` |
| **`@abeta.dev/auth`** | `packages/auth` | Headless `AuthClient`, `AuthRefreshError`, `createAuthenticatedFetch`, RFC 7636 PKCE (`generateOAuthState`, `generateCodeVerifier`, `generateCodeChallenge`, `isValidRedirectUrl`), `decodeJwtPayload` / `isTokenExpired` / `getTokenSecondsRemaining`, `createPermissionEvaluator`, HttpOnly cookie refresh, CSRF protection, React providers, standalone zero-Radix `ImpersonationBanner` leaf, and semantic-token Auth UI (`AuthCard`, `LoginForm`, etc.). | `@abeta.dev/auth/core` (Zero-React), `@abeta.dev/auth/react`, `@abeta.dev/auth/impersonation-banner` (Zero-Radix), `@abeta.dev/auth` |
| **`@abeta.dev/analytics`** | `packages/analytics` | Pure Node/RSC behavioral `AnalyticsEngine`, offline `AnalyticsQueue`, `SessionManager`, `DomTracker`, `createRuntimeErrorWatchdog`, vendor adapters (`ConsoleAdapter`, `HttpAdapter`, `GoogleAnalyticsAdapter`, `MixpanelAdapter`), React hooks/trackers, plus *(unreleased / next minor)* field observability primitives (`createConsentController`, `defineAnalyticsTaxonomy`, `createTypedTracker`, `observeWebVitals`, `createWebVitalsAnalyticsReporter`, `createErrorBoundaryReporter`, `createTraceparent`, `parseTraceparent`, `createObservabilityHeaders`). | `@abeta.dev/analytics` (RSC/Node), `@abeta.dev/analytics/react` (Client) |
| **`@abeta.dev/push`** | `packages/push` | Zero-dependency W3C Web Push (VAPID default), isolated optional Firebase FCM adapter (`./fcm`), Service Worker lifecycle helpers with IndexedDB device identity (`./sw` + hardened root templates), `createBffPushTransport` (`sdui-bff@v0.6.0`, authenticated `fetch`-SSE fallback), and accessible i18n-ready React push + SSE inbox UI (`PushPermissionBanner`, `NotificationPreferencesCard`, `NotificationBellInbox`). | `@abeta.dev/push` (Universal), `./fcm` (Isolated FCM), `./sw` (Service Worker), `./react` (Client) |
| **`@abeta.dev/mcp`** | `packages/mcp` | Zero-dependency offline-first stdio MCP server (`abeta-mcp`) and SDK exposing 5 tools (`abeta_list_packages`, `abeta_lookup_symbol`, `abeta_check_rsc_boundary`, `abeta_search_rag`, `abeta_traverse_context_graph`) and 4 resources. | `@abeta.dev/mcp` (Node SDK), `npx @abeta.dev/mcp` (stdio CLI) |
| **`@abeta.dev/react-libs`** | `.` (root) | Omnibus umbrella package preserving 100% backward compatibility for all legacy consumer imports (formal sunset tracked in `deprecations.json`). | `@abeta.dev/react-libs`, `@abeta.dev/react-libs/*` |

### AI Discovery, RAG, Context Graph & Starter Templates
- **`public/llms.txt` & `public/llms-full.txt`**: Machine-readable LLM indexes published alongside Storybook (`https://abeta-dev.github.io/react-libs/llms.txt`).
- **`public/context-graph.json`, `public/rag-chunks.jsonl`, & `public/registry.json`**: Zero-drift context graph, RAG JSONL corpus, and package registry regenerated via `npm run generate:ai-artifacts`.
- **`examples/nextjs-app-router`**: Minimal Next.js App Router + Tailwind v4 starter (`@abeta.dev/ui/theme.css`, RSC `@abeta.dev/india`, client `@abeta.dev/ui`).
- **`examples/vite-react-19`**: Runnable Vite 8 + React 19 + Tailwind CSS v4 starter (`@tailwindcss/vite`, `@abeta.dev/core/vite`, per-leaf `@abeta.dev/ui` `@source` with zero-Tailwind `@abeta.dev/ui/style.css` fallback, `@abeta.dev/india/react`, `@abeta.dev/talent`).

---

## 3. Strict Coding Standards & Conventions

### React 19 & Directive Placement
1. **Client Components**:
   - Any component utilizing React hooks (`useState`, `useEffect`, `useCallback`, etc.), browser globals (`window`, `document`, `navigator`), or Base UI / interactive primitives must include `'use client';` as the literal first line.
   - Never place comments or imports above `'use client';`.
2. **Universal / Server Modules**:
   - Utility functions, mathematical algorithms, string formatters, and statutory validators (`packages/india/src/validators.ts`, `src/utils.ts`) must NEVER include `'use client';`.
   - Keep universal modules pure, zero-DOM, and safe for Next.js React Server Components (RSC) and Node/Edge runtimes.
3. **Dedicated Subpaths for Heavy Peers**:
   - Heavy or optional dependencies (`recharts`, `pdfjs-dist`, `cmdk`, `vaul`, `react-day-picker`) must be encapsulated within dedicated subpaths (e.g. `@abeta.dev/ui/chart`, `@abeta.dev/ui/command`, `@abeta.dev/ui/pdf`, `@abeta.dev/ui/hooks/use-toast`) to avoid pulling unused peer dependencies into minimal bundles.

### Tailwind CSS v4 & Styling
1. **No `tailwind.config.js`**:
   - This project uses pure Tailwind CSS v4 with CSS-first configuration.
   - Consumers import `@abeta.dev/ui/theme.css` (with `@source "../node_modules/@abeta.dev/ui";` for Tailwind v4) or `@abeta.dev/ui/style.css` (precompiled zero-Tailwind bundle).
   - Design tokens and variables are defined in `src/styles/theme.css` (`--background`, `--foreground`, `--primary`, `--border`, `--radius`, etc.).
2. **Class Merging**:
   - Always merge Tailwind classes using the `cn(...)` utility helper (`clsx` + `tailwind-merge`):
     ```tsx
     import { cn } from "@/utils"; // or from "@abeta.dev/ui/utils"
     
     export function CustomCard({ className, ...props }: CardProps) {
       return <div className={cn("rounded-lg border bg-card p-6 text-card-foreground shadow-sm", className)} {...props} />;
     }
     ```
3. **No Inline CSS Styles**:
   - Avoid `style={{ ... }}` for layout or colors unless dynamically interpolating arbitrary user coordinates or CSS custom properties.

### Accessibility (WCAG 2.2 AA)
1. **Dynamic IDs with `React.useId()`**:
   - Never hardcode element IDs. Use `const id = React.useId()` to pair `<label htmlFor={id}>` with `<input id={id}>` and error descriptions via `aria-describedby={`${id}-error`}`.
2. **Accessible States**:
   - Set `aria-invalid={!!error}` on invalid inputs.
   - Render error messages with `role="alert"`.
   - Interactive buttons in asynchronous pending states must render a loading spinner and announce `aria-busy="true"`.
3. **Base UI / Native Primitives & Polymorphism**:
   - Support both `asChild` and Base UI `render` prop polymorphism on interactive primitives to enable flexible component composition without invalid nested DOM elements (e.g. nested buttons or links).

---

## 4. 100% Backward Compatibility Mandate

* **Never Break Legacy Root Exports**:
  When introducing or refactoring a component in `@abeta.dev/ui`, ensure that it is exported in `src/index.ts` and that existing prop types, subpaths, and naming conventions remain completely intact.
* **Keep Subpath Maps Synced**:
  Both `package.json` `exports` and `typesVersions` must be updated in lockstep whenever an entry point is added or modified.
* **Dual ESM/CJS Output**:
  Every build must emit both ESM (`.js`, `.d.ts`) and CommonJS (`.cjs`, `.d.cts`) files.

---

## 5. Pre-Commit / Pre-PR Verification Workflow

Before concluding any Claude Code session or submitting a pull request, run the following sequence:

1. `npm run check:types` — Verify root TypeScript types cleanly.
2. `npm run lint` — Confirm zero ESLint errors and warnings.
3. `npm run test` — Run unit and component test suites.
4. `npm run build` — Verify ESM/CJS generation and Tailwind CSS compilation.
5. `npm run check:truth` — Run the CI Truth Gate:
   - Validates version alignment between `package.json`, `README.md`, and `CHANGELOG.md`.
   - Validates zero `--ignore-rules` in `@arethetypeswrong/cli`.
   - Validates `'use client'` presence and purity across all build artifacts.
   - Validates symbol inventory between docs and code.
6. `npm run check:size` — Ensure bundle sizes remain within defined limits.
