---
name: react-libs
description: Umbrella router and integration guide for the Abeta React Ecosystem (@abeta.dev/ui, @abeta.dev/india, @abeta.dev/talent, @abeta.dev/auth, @abeta.dev/analytics, @abeta.dev/push, @abeta.dev/mcp, v0.27.0). Use when selecting scoped React 19 packages, configuring Tailwind CSS v4 themes, preserving RSC vs 'use client' boundaries, or running react-libs CI truth gates.
---

# `react-libs` Umbrella Skill (`v0.27.0`)

Monorepo packages (`npm` `@abeta.dev/*` & GitHub Packages `@abeta-dev/*`, React `^18.2.0 || ^19.0.0`, Tailwind CSS v4, Node.js `>= 20.0.0`).

- **Live Storybook**: `https://abeta-dev.github.io/react-libs/`
- **AI Context Index**: `https://abeta-dev.github.io/react-libs/llms.txt` (`llms-full.txt`, `context-graph.json`, `rag-chunks.jsonl`, `registry.json`)
- **Mandatory Grounding Order**: `AGENTS.md → docs/architecture.md → docs/flows.md → docs/patterns.md → CodeGraph / @abeta.dev/mcp symbols → source reads only for verification`

## When to Use

- Choosing which of the 7 modular scoped packages (`@abeta.dev/ui`, `@abeta.dev/india`, `@abeta.dev/talent`, `@abeta.dev/auth`, `@abeta.dev/analytics`, `@abeta.dev/push`, `@abeta.dev/mcp`) fits a React 19 / Next.js App Router / Vite requirement
- Setting up Tailwind CSS v4 (`@abeta.dev/ui/theme.css` + `@source`) or zero-Tailwind (`@abeta.dev/ui/style.css`) styling
- Maintaining strict RSC purity vs `'use client'` module boundaries
- Contributing to `Abeta-dev/react-libs` and passing all CI truth gates (`Checks A–I`)

## Subskill Routing

| Domain | Subskill | Package & Scope |
| :--- | :--- | :--- |
| **Core UI Design System** | [`react-libs-ui`](../react-libs-ui/SKILL.md) | `@abeta.dev/ui` — Accessible Radix UI + Tailwind v4 component modules (`AccessibleTabBar`, `ResponsiveDialog`, `PanelErrorBoundary`, `RagBadge`, `ExpiryAlertStrip`, `NetworkStatusBanner`, `NetworkRetryState`), lightweight pure `./hooks` subpath (`useKeyedAsyncResource`, `useMutationAction`, `useOfflineQueue`, `useFocusTrap`), zero-dep RSC `./utils` (`buildXlsxBlob`, `buildCsv`, `parseCsv`, `normalizeCsvHeader`, `normalizeRagTone`, `evaluateExpiryItem`, `safeHttpUrl`, `escapeHtml`, `createOfflineRetryQueue`), A4 print (`printHtmlDocument`), isolated `./pdf`, `./theme.css`, `./style.css`, 18 micro-bundles |
| **India Statutory & FinTech** | [`react-libs-india`](../react-libs-india/SKILL.md) | `@abeta.dev/india` & `@abeta.dev/india/react` — Zero-bloat RSC GSTIN/PAN/IFSC/FSSAI/Pincode validators, `calculateGSTSplit`, `calculateTDS`, IST dates (`todayIST`, `formatISTDate`), exact-paise INR (`rupeesToPaise`, `paiseToRupees`, `formatPaiseInr`, `formatInrCompact`), `CASH_80G_LIMIT_PAISE`, `isCashDonationOver80GCap`, `resolveIncomeTaxActLabel`, NPCI UPI URIs, `UpiQrCard`, `AmountSummaryCardIndia` |
| **Talent & Verifiable Credentials** | [`react-libs-talent`](../react-libs-talent/SKILL.md) | `@abeta.dev/talent` — `ProofOfWorkCertificate`, `CheckpointRunner`, `DiagnosticQuiz`, `PipelineKanban`, `ProofOfWorkCard`, `MatchScoreGauge`, `RadarSweep`, `SalaryRangeDisplay` |
| **Headless & UI Authentication** | [`react-libs-auth`](../react-libs-auth/SKILL.md) | `@abeta.dev/auth/core`, `@abeta.dev/auth/react`, `@abeta.dev/auth` — Cookie-backed `AuthClient`, single-flight refresh mutex, CSRF, epoch invalidation, `decodeJwtPayload` / `isTokenExpired` / `getTokenSecondsRemaining`, `createPermissionEvaluator`, feature flags (`isFeatureEnabled`, `normalizeFeatureFlagMap`, `FeatureFlagProvider`, `useFeatureFlags`, `useFeatureFlag`, `FeatureDisabledGuard`), RFC 8693 impersonation (`parseImpersonationClaim`, `isImpersonationExpired`, `ImpersonationBanner`), `AuthCard`, `LoginForm`, `OAuthButtonGroup` |
| **Behavioral Analytics & Watchdog** | [`react-libs-analytics`](../react-libs-analytics/SKILL.md) | `@abeta.dev/analytics` & `@abeta.dev/analytics/react` — Pure RSC/Node `AnalyticsEngine`, offline `AnalyticsQueue`, `createRuntimeErrorWatchdog`, vendor adapters (`HttpAdapter`, `GoogleAnalyticsAdapter`, `MixpanelAdapter`, `ConsoleAdapter`), `AnalyticsProvider`, `PageViewTracker`, `TrackArea` |
| **Web Push & SSE Inbox** | [`react-libs-push`](../react-libs-push/SKILL.md) | `@abeta.dev/push`, `./fcm`, `./sw`, `./react` — Zero-dep W3C Web Push (VAPID), isolated optional FCM adapter, hardened Service Worker helpers/templates, `createBffPushTransport` (`sdui-bff@v0.6.0`), `PushPermissionBanner`, `NotificationPreferencesCard`, `NotificationBellInbox` |
| **Offline-First MCP & AI Discovery** | [`react-libs-mcp`](../react-libs-mcp/SKILL.md) | `@abeta.dev/mcp` — Zero-dependency offline-first stdio MCP server (`npx -y @abeta.dev/mcp` / `--remote`) & SDK exposing 5 tools and 4 resources |

## Universal Styling Setup

- **Tailwind CSS v4 apps**:
  ```css
  @import "tailwindcss";
  @import "@abeta.dev/ui/theme.css";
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

- `npm run build:packages && npm run build` — Build all 7 scoped packages + legacy omnibus + CSS bundles
- `npm run check:types && npm run --prefix packages/auth check:types` — Zero TypeScript errors
- `npm run lint` — ESLint with `--max-warnings 0`
- `npm run check:truth && npm run check:types-packages` — Checks A–I (version parity, directives, symbol inventory, metrics, AI/RAG drift, leaf-import isolation, deprecation windows, examples, mandatory grounding) and `@arethetypeswrong/cli` across root and all 7 scoped packages (**zero `--ignore-rules`**)
- `npm run check:directives && npm run check:size` — Directive boundaries, SSR smoke tests, and bundle size budgets
- `npm run verify:packed-consumers` — Packed tarball verification across pure backend `@abeta.dev/india`, standalone `@abeta.dev/analytics`, `@abeta.dev/push`, offline `@abeta.dev/mcp`, and full 8-package consumer fixtures
- `npm run test` & `npm run build-storybook` — Full Vitest suite + Storybook static build
