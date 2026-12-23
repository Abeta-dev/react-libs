# GitHub Copilot Instructions — @abeta.dev

> Guidelines for GitHub Copilot completions, code generation, and chat in the `@abeta.dev` monorepo.

---

## 0. Mandatory Grounding Before Generation

Follow the fixed repository grounding order before writing or editing code:
`AGENTS.md → docs/architecture.md → docs/flows.md → docs/patterns.md → CodeGraph / @abeta.dev/mcp symbols (public/context-graph.json) → source reads only for verification`.

---

## 1. Project Context & Package Architecture

This repository is an enterprise B2B React 19 design system and business engine organized as an npm workspace monorepo (8 modular scoped packages + legacy backward-compatible root omnibus):

* **`@abeta.dev/core` (`packages/core`)**: Zero-Radix, zero-Lucide, zero-optional-peer pure RSC utilities (`cn`, formatters, masking, `safeHttpUrl`, `escapeHtml`, `buildCsv`, `parseCsv`, `buildXlsxBlob`, `normalizeRagTone`, `evaluateExpiryItem`, `createOfflineRetryQueue`, `printHtmlDocument`) and SSR-hydration-safe React 18/19 hooks (`useLocalStorage`, `usePWAInstall` + `initPwaInstallCapture`, `usePlatform`, `useOfflineQueue`, `useKeyedAsyncResource`, `useMutationAction`, `useFocusTrap`, `useClickBackpressure`, `useDebounce`, `useIsMobile`).
* **`@abeta.dev/ui` (`packages/ui`)**: Zero-Radix Tailwind CSS v4 + native/Base UI design system with 100% leaf export parity (zero `@radix-ui/*` packages; single optional `@base-ui/react` peer across 21 overlay/menu/select/scroll-area/sidebar/slider leaves; isolated `./input-otp`, `./resizable`, `./sonner`; zero heavy optional peers in root `.`; 99 zero-dependency leaf subpaths), 132 standalone leaf subpaths (strictly isolating `cmdk`, `vaul`, `recharts`, `react-day-picker`, `react-hook-form`, `embla-carousel-react`, `canvas-confetti`, `@tanstack/react-table`), facade `./utils` & `./hooks` over `@abeta.dev/core`, collision-free `./tokens-base.css`, `./theme.css`, `./style.css`, and CSP-safe sandboxed `./pdf` & `./pdf-canvas`.
* **`@abeta.dev/india` (`packages/india`)**: Indian statutory tax/invoicing (ISO/IEC 7064 Mod-36 GSTIN checksum, PAN, IFSC, FSSAI), exact BigInt integer-paise FY 2026-27 GST/TDS & Section 194R calculator (`calculateGstTdsPaise`), Lakhs/Crores formatters, NPCI UPI payment URI/QR generation, and bilingual React FinTech cards.
* **`@abeta.dev/talent` (`packages/talent`)**: Candidate evaluation, diagnostic quizzes, checkpoint runners, and `ProofOfWorkCertificate` credential cards.
* **`@abeta.dev/auth` (`packages/auth`)**: Headless authentication client (`@abeta.dev/auth/core`) with HttpOnly cookie refresh, CSRF protection, browser-safe JWT helpers (`decodeJwtPayload`, `isTokenExpired`, `getTokenSecondsRemaining`), RBAC evaluator (`createPermissionEvaluator`), and React provider (`@abeta.dev/auth/react`).
* **`@abeta.dev/analytics` (`packages/analytics`)**: Pure RSC/Node behavioral analytics engine, offline queue, hardened `createRuntimeErrorWatchdog` (sleep-wake freeze guards, built-in secret scrubbing, re-entrancy & self-endpoint guards, `isEnabled` / `sanitizeText` / `beforeSend` hooks, sliding-window API loop detection), vendor adapters, and React bindings (`@abeta.dev/analytics/react`).
* **`@abeta.dev/push` (`packages/push`)**: Zero-dependency W3C Web Push (RFC 8291/8292 VAPID default), isolated optional Firebase FCM adapter (`@abeta.dev/push/fcm`), Service Worker helpers & templates (`@abeta.dev/push/sw`), BFF transport (`sdui-bff@v0.6.0`), and accessible React push + SSE inbox UI (`@abeta.dev/push/react`).
* **`@abeta.dev/mcp` (`packages/mcp`)**: Zero-dependency offline-first stdio MCP server (`npx -y @abeta.dev/mcp`) and SDK for AI agents, RAG chunks, and context-graph traversal.
* **`@abeta.dev/react-libs` (Root `.`)**: Legacy omnibus package providing 100% backward compatibility for all existing imports (scheduled sunset `v1.0.0`).

---

## 2. Preferred Code Patterns & Import Conventions

### Modular Package Imports (Recommended for Greenfield Code)
```tsx
// UI components & standalone primitives
import { Button } from "@abeta.dev/ui/button";
import { Card, CardHeader, CardTitle, CardContent } from "@abeta.dev/ui/card";
import { Dialog, DialogContent, DialogTrigger } from "@abeta.dev/ui/dialog";
import { cn } from "@abeta.dev/ui/utils";

// India statutory validation & FinTech
import { validateGSTIN, calculateGSTSplit, generateUpiPayUri } from "@abeta.dev/india";
import { UpiQrCard, AmountSummaryCardIndia } from "@abeta.dev/india/react";

// Talent & verification
import { ProofOfWorkCertificate, CheckpointRunner } from "@abeta.dev/talent";

// Auth & session lifecycle
import { AuthClientProvider, useAuthClientSnapshot } from "@abeta.dev/auth/react";
```

### Legacy Omnibus Imports (Supported for Backward Compatibility)
```tsx
import { Button, Card, Dialog } from "@abeta.dev/react-libs";
import { validateGSTIN } from "@abeta.dev/react-libs/india";
import { UpiQrCard } from "@abeta.dev/react-libs/india/react";
import { useToast, toast } from "@abeta.dev/react-libs/hooks/use-toast";
```

---

## 3. Styling & Tailwind CSS v4 Rules

* **CSS-First Configuration**: Tailwind v4 is configured via `@abeta.dev/ui/theme.css` (or collision-free `@abeta.dev/ui/tokens-base.css`) with `@source "../node_modules/@abeta.dev/ui";` (or zero-Tailwind `@abeta.dev/ui/style.css`). Never suggest `tailwind.config.js`.
* **AI Context & Skills**: Reference `llms.txt` (`public/llms-full.txt`) and `skills/react-libs*/SKILL.md` for canonical prop signatures (`upiId`, `calculateGSTSplit`, `PdfViewer` `file`).
* **Theme Tokens**: Use semantic tokens: `bg-background`, `text-foreground`, `bg-primary`, `text-primary-foreground`, `border-border`, `bg-muted`, `text-destructive`.
* **Class Merging**: Always use `cn(...)` (`clsx` + `tailwind-merge`):
  ```tsx
  <div className={cn("rounded-md border bg-card p-4 text-card-foreground shadow-sm", className)} />
  ```
* **No Inline Styles**: Never generate inline `style={{ ... }}` for static layout, spacing, or color.

---

## 4. Accessibility (WCAG 2.2 AA) Standards

* **Dynamic IDs**: Always use `const id = React.useId()` to link `<label htmlFor={id}>` with `<input id={id}>` and error messages via `aria-describedby={`${id}-error`}`.
* **Loading Spinners & Busy States**: When buttons or actions are pending, display a spinner and set `aria-busy="true"`.
* **Alert Roles**: Ensure form error messages have `role="alert"`.
* **Native `Slot` Polymorphism**: Interactive primitives should support `asChild` via our zero-dependency native `Slot` (`packages/ui/src/internal/slot.tsx`).

---

## 5. Directives & SSR Hydration Guardrails

* Put `'use client';` as the literal line 1 of any component that:
  - Uses React hooks (`useState`, `useEffect`, `useCallback`, etc.).
  - Accesses browser APIs (`window`, `document`, `navigator`).
  - Implements interactive native or Base UI (`@base-ui/react`) primitives.
* Never put `'use client';` in pure utilities, math functions, or statutory validation files.
* Guard browser API access inside `useEffect` or post-mount hydration flags to avoid SSR hydration mismatches.

---

## 6. GitHub Agents, Scoped Instructions & Fork-Safe Automation

* **Path-Scoped Instructions (`.github/instructions/`)**:
  - `react.instructions.md` (`{src/**,packages/**}`): `'use client'` vs. universal boundaries, SSR hydration safety, WCAG 2.2 AA, leaf-import isolation, bundle budgets, and zero-suppression `attw`.
  - `docs.instructions.md` (`{README.md,AGENTS.md,CHANGELOG.md,SECURITY.md,llms*.txt,docs/**}`): version/changelog lockstep, `llms.txt` parity, zero fabricated symbols/metrics, and AI/RAG sync.
  - `workflows.instructions.md` (`.github/workflows/**`): least-privilege permissions, Check D action pinning, zero `${{ github.event.* }}` interpolation in `run:`, and fork-safe workflow patterns.
* **Custom GitHub Agents (`.github/agents/`)**:
  - `pr-reviewer` (read-only): audits `'use client'` boundaries, SSR smoke, `attw` types matrix, bundle budgets, WCAG 2.2 AA, `check:truth`, and `check:ai-artifacts`.
  - `security-auditor` (read-only): audits XSS/DOM sanitization, `@abeta.dev/auth` session/CSRF/origin-lock flows, supply chain, CodeQL, and OpenSSF Scorecard hardening.
  - `docs-sync`: synchronizes docs, Storybook stories, `llms.txt`, `CHANGELOG.md`, and `public/{context-graph.json,rag-chunks.jsonl,registry.json}`.
  - `react-design-engineer`: builds and refines React 19 + Tailwind CSS v4 + native/Base UI components across `packages/{ui,india,talent,auth,analytics,push,mcp}` with WCAG 2.2 AA and Storybook coverage.
* **Copilot Coding Agent Setup (`.github/workflows/copilot-setup-steps.yml`)**: Bootstraps Node.js 24, runs `npm ci`, and verifies `npm run check:types` with `contents: read` and `persist-credentials: false`.
* **Fork-Safe AI PR Review & Issue Triage**:
  - Comment `/ai-review` on a PR (or dispatch `.github/workflows/ai-pr-review.yml`) as a maintainer with `admin`/`write` permission to run a read-only review from trusted `main` (supports `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, or `OPENAI_API_KEY`, and degrades cleanly with a sticky setup comment when unconfigured).
  - `.github/workflows/issue-triage.yml` performs zero-secret deterministic labeling (using existing repo labels only) and posts a sticky guidance comment referencing `AGENTS.md`, `llms.txt`, `PRODUCT.md`, and `SECURITY.md`.
