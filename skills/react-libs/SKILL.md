---
name: react-libs
description: Umbrella router and integration guide for the Abeta React Ecosystem (@abeta.dev/core, @abeta.dev/ui, @abeta.dev/india, @abeta.dev/talent, @abeta.dev/auth, @abeta.dev/analytics, @abeta.dev/push, @abeta.dev/mcp, v0.38.0). Use when selecting scoped React 19 packages, configuring Tailwind CSS v4 themes or collision-free tokens-base.css, preserving RSC vs 'use client' boundaries, or running react-libs CI truth gates.
---

# `react-libs` Umbrella Skill (`v0.38.0`)

Monorepo packages (`npm` `@abeta.dev/*` & GitHub Packages `@abeta-dev/*`, React `^18.2.0 || ^19.0.0`, Tailwind CSS v4, Node.js `>= 20.0.0`).

- **Live Storybook**: `https://abeta-dev.github.io/react-libs/`
- **AI Context Index**: `https://abeta-dev.github.io/react-libs/llms.txt` (`llms-full.txt`, `context-graph.json`, `rag-chunks.jsonl`, `registry.json`)
- **Mandatory Grounding Order**: `AGENTS.md → docs/architecture.md → docs/flows.md → docs/patterns.md → CodeGraph / @abeta.dev/mcp symbols → source reads only for verification`

## When to Use

- Choosing which of the 8 modular scoped packages (`@abeta.dev/core`, `@abeta.dev/ui`, `@abeta.dev/india`, `@abeta.dev/talent`, `@abeta.dev/auth`, `@abeta.dev/analytics`, `@abeta.dev/push`, `@abeta.dev/mcp`) fits a React 19 / Next.js App Router / Vite requirement
- Setting up Tailwind CSS v4 (`@abeta.dev/ui/theme.css` or collision-free `@abeta.dev/ui/tokens-base.css` + `@source`) or zero-Tailwind (`@abeta.dev/ui/style.css`) styling
- Maintaining strict RSC purity vs `'use client'` module boundaries
- Contributing to `Abeta-dev/react-libs` and passing all CI truth gates (`Checks A–I`)

## Subskill Routing

| Domain | Subskill | Package & Scope |
| :--- | :--- | :--- |
| **Pure Utilities & SSR-Safe Hooks** | [`react-libs-core`](../react-libs-core/SKILL.md) | `@abeta.dev/core` — Zero-Radix, zero-Lucide pure RSC `./utils` (universal validators `isValidEmail`–`validatePassword`, `buildXlsxBlob`, `buildCsv`, `parseCsv`, `normalizeRagTone`, `evaluateExpiryItem`, `safeHttpUrl`, `escapeHtml`, `createOfflineRetryQueue`, `printHtmlDocument`, `createChunkRecoveryHandler`, `createVersionCacheEvictor`, `detectInAppWebView`, `normalizeDecodedDates`, `createServerClockOffsetTracker`) and SSR-hydration-safe `./hooks` (`useLocalStorage`, `usePWAInstall` + `initPwaInstallCapture`, `usePlatform`, `useOfflineQueue`, `useKeyedAsyncResource`, `useMutationAction`, `useFocusTrap`, `lazyWithRetry`, `useConnectionQuality`, `useTableKeyboardNav`) |
| **Core UI Design System** | [`react-libs-ui`](../react-libs-ui/SKILL.md) | `@abeta.dev/ui` — Zero-Radix Tailwind v4 + native/Base UI design system (zero `@radix-ui/*` packages; single optional `@base-ui/react` peer for floating overlays/menus/select/scroll-area/slider; zero heavy optional peers in root `.`; 59 zero-dependency leaf subpaths), 74 standalone UI micro-bundles in isolated `dist/leaves/<leaf>/` dirs for per-leaf Tailwind v4 `@source` (incl. native zero-dependency `./accordion`, `./aspect-ratio`, `./avatar`, `./breadcrumb`, `./button`, `./button-group`, `./checkbox`, `./collapsible`, `./item`, `./progress`, `./radio-group`, `./separator`, `./switch`, `./tabs`, `./toast`, `./toggle`, `./toggle-group`, `./app-splash-screen`, `./empty-state`, `./error-boundary` [`ErrorBoundary`, `PanelErrorBoundary`, `ErrorState`], `./error-state` [`ErrorState`], `./install-pwa-banner`, `./network-status-banner`, `./range-slider`, `./country-picker`, `./percentage-split-editor`, `./async-combobox`, `./delta-pill`, `./sparkline`, `./device-frame`, `./markdown-inline`, `./link-preview-card`, `./composer-command-menu`, `./section-anchor-bar`, `./info-tip`, `./chip`, `./native-select`, `./countdown-undo-toast`, `./mobile-bottom-nav`, `./skeleton` [`Skeleton`, `SkeletonList`], `./label`, `./textarea`, flagship `./data-sheet`, `./range-inputs`, and optional-peer leaves isolating `@base-ui/react`, `cmdk`, `vaul`, `recharts`, `react-day-picker`, `react-hook-form`, `embla-carousel-react`, `canvas-confetti`), collision-free `./tokens-base.css`, `./theme.css`, `./style.css`, CSP-safe sandboxed `./pdf` & `./pdf-canvas` |
| **India Statutory & FinTech** | [`react-libs-india`](../react-libs-india/SKILL.md) | `@abeta.dev/india`, `./react`, `./upi-qr` — Zero-bloat RSC ISO/IEC 7064 Mod-36 GSTIN/PAN/IFSC/FSSAI/Pincode validators, exact BigInt integer-paise `calculateGstTdsPaise` (FY 2026-27 GST/TDS & Sec 194R), `calculateGSTSplit`, `calculateTDS`, IST dates, exact-paise INR, NPCI UPI URIs, `AmountSummaryCardIndia`, isolated `UpiQrCard` (`./upi-qr`) |
| **Talent & Verifiable Credentials** | [`react-libs-talent`](../react-libs-talent/SKILL.md) | `@abeta.dev/talent` — `ProofOfWorkCertificate`, `CheckpointRunner`, `DiagnosticQuiz`, `PipelineKanban`, `ProofOfWorkCard`, `MatchScoreGauge`, `RadarSweep`, `SalaryRangeDisplay` |
| **Headless & UI Authentication** | [`react-libs-auth`](../react-libs-auth/SKILL.md) | `@abeta.dev/auth/core`, `@abeta.dev/auth/react`, `@abeta.dev/auth/impersonation-banner`, `@abeta.dev/auth` — Cookie-backed `AuthClient`, `AuthRefreshError`, single-flight refresh mutex, CSRF, epoch invalidation, zero-React RFC 7636 PKCE (`generateOAuthState`, `generateCodeVerifier`, `generateCodeChallenge`, `isValidRedirectUrl`), `decodeJwtPayload` / `isTokenExpired` / `getTokenSecondsRemaining`, `createPermissionEvaluator`, feature flags (`isFeatureEnabled`, `normalizeFeatureFlagMap`, `FeatureFlagProvider`, `useFeatureFlags`, `useFeatureFlag`, `FeatureDisabledGuard`), RFC 8693 impersonation (`parseImpersonationClaim`, `isImpersonationExpired`, `getImpersonationRemainingMs`, standalone zero-Radix `ImpersonationBanner` leaf), `AuthCard`, `LoginForm`, `OAuthButtonGroup` |
| **Behavioral Analytics & Watchdog** | [`react-libs-analytics`](../react-libs-analytics/SKILL.md) | `@abeta.dev/analytics` & `@abeta.dev/analytics/react` — Pure RSC/Node `AnalyticsEngine`, offline `AnalyticsQueue`, `createRuntimeErrorWatchdog`, vendor adapters (`HttpAdapter`, `GoogleAnalyticsAdapter`, `MixpanelAdapter`, `ConsoleAdapter`), `AnalyticsProvider`, `PageViewTracker`, `TrackArea` |
| **Web Push & SSE Inbox** | [`react-libs-push`](../react-libs-push/SKILL.md) | `@abeta.dev/push`, `./fcm`, `./sw`, `./react` — Zero-dep W3C Web Push (VAPID), isolated optional FCM adapter, hardened Service Worker helpers with IndexedDB device identity, `createBffPushTransport` (`sdui-bff@v0.6.0`, authenticated `fetch`-SSE fallback), `PushPermissionBanner`, `NotificationPreferencesCard`, `NotificationBellInbox` |
| **Offline-First MCP & AI Discovery** | [`react-libs-mcp`](../react-libs-mcp/SKILL.md) | `@abeta.dev/mcp` — Zero-dependency offline-first stdio MCP server (`npx -y @abeta.dev/mcp` / `--remote`) & SDK exposing 5 tools and 4 resources |

## Universal Styling Setup

- **Tailwind CSS v4 apps**:
  ```css
  @import "tailwindcss";
  @import "@abeta.dev/ui/theme.css";
  /* Per-leaf @source (recommended for leaf-only consumers): */
  @source "../node_modules/@abeta.dev/ui/dist/leaves/pdf-canvas";
  /* Or full-package @source when importing from the root barrel: */
  @source "../node_modules/@abeta.dev/ui";
  @source "../node_modules/@abeta.dev/india";
  @source "../node_modules/@abeta.dev/talent";
  @source "../node_modules/@abeta.dev/auth";
  @source "../node_modules/@abeta.dev/push";
  ```
- **Zero-Tailwind apps**:
  ```tsx
  import "@abeta.dev/ui/style.css";
  ```

## CI Truth Gates & Verification

- `npm run build:packages && npm run build` — Build all 8 scoped packages + legacy omnibus + CSS bundles
- `npm run check:types && npm run --prefix packages/auth check:types` — Zero TypeScript errors
- `npm run lint` — ESLint with `--max-warnings 0`
- `npm run check:truth && npm run check:types-packages` — Checks A–I (version parity, directives, symbol inventory, metrics, AI/RAG drift, leaf-import isolation, deprecation windows, examples, mandatory grounding) and `@arethetypeswrong/cli` across root and all 8 scoped packages (**zero `--ignore-rules`**)
- `npm run check:directives && npm run check:size` — Directive boundaries, SSR `hydrateRoot` smoke tests, and bundle size budgets
- `npm run verify:packed-consumers` — Packed tarball verification across 5 external fixtures: pure backend `@abeta.dev/{core,india,analytics,push,mcp}`, full 9-package consumer, zero-dependency (zero `@radix-ui/*` and zero `@base-ui/*`) Vite + SSR + `tsc --skipLibCheck false`, `@abeta.dev/india/react` without `qrcode` (Node ESM + Vite SSR + esbuild), and standalone `@abeta.dev/talent` Vite + SSR
- `npm run test` & `npm run build-storybook` — Full Vitest suite + Storybook static build
