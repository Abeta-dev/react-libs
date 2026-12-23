---
applyTo: "{src/**,packages/**}"
---

# React, TypeScript & Monorepo Package Instructions (`@abeta.dev/*`)

Follow the repository grounding order before editing any source file:
`AGENTS.md → docs/architecture.md → docs/flows.md → docs/patterns.md → public/context-graph.json / @abeta.dev/mcp → targeted source reads for verification`.

## 1. `'use client'` vs. Pure Server / Universal Boundaries (ADR-0003, ADR-0006)

- **Client modules** (hooks, DOM/browser globals, Base UI / interactive primitives) MUST place `'use client';` on literal line 1 (verified within the first 40 bytes of compiled `dist/*.js` and `dist/*.cjs` by `scripts/verify-directives.mjs`):
  - `@abeta.dev/ui` (root barrel, 18 leaf micro-bundles, `./hooks`, `./hooks/use-toast`, `./pdf`)
  - `@abeta.dev/india/react`
  - `@abeta.dev/talent`
  - `@abeta.dev/auth` (root UI barrel) and `@abeta.dev/auth/react`
  - `@abeta.dev/analytics/react`
  - Root `@abeta.dev/react-libs` client entrypoints
- **Universal / RSC / Node-safe modules** MUST NEVER contain `'use client'` anywhere in source or compiled output (not even in string literals) and MUST NEVER import `react`, `react-dom`, or `@abeta.dev/ui`:
  - `@abeta.dev/ui/utils` (`packages/ui/src/utils.ts`, `src/utils.ts`)
  - `@abeta.dev/india` (`packages/india/src/index.ts`, root `./india`)
  - `@abeta.dev/auth/core` (`packages/auth/src/core/index.ts`)
  - `@abeta.dev/analytics` (`packages/analytics/src/index.ts`, root `./analytics`)
  - `@abeta.dev/mcp` (`packages/mcp/src/index.ts`)
- **Browser workers**: Keep `pdfjs-dist` / `react-pdf` strictly isolated to `./pdf` subpaths (`@abeta.dev/ui/pdf`, `@abeta.dev/react-libs/pdf`).

## 2. SSR Hydration Safety

- Never read `window`, `document`, `navigator`, `localStorage`, or `sessionStorage` during initial render; guard access inside `useEffect` or explicit `typeof window !== 'undefined'` runtime checks.
- Never call non-deterministic `new Date()` or `Math.random()` during initial render; accept deterministic props (e.g. `issueDate`) or defer to client effects.
- Verify SSR compatibility with `npm run check:ssr` (`src/__tests__/ssr-smoke.test.tsx`).

## 3. Leaf-Import Isolation & Backward Compatibility

- Never import deprecated `@abeta.dev/react-libs` inside `packages/*` or `examples/*`.
- Never re-enter package barrels (`./index`, `../index`, `../../index`) from sibling files inside `packages/ui/src/`.
- Never leak heavy optional peers (`recharts`, `pdfjs-dist`, `react-pdf`, `cmdk`, `vaul`, `react-day-picker`, `jspdf`, `canvas-confetti`, `embla-carousel`) into lightweight leaf bundles (`./button`, `./card`, `./badge`, `./input`, `./dialog`, `./hooks`, etc.). Note: `.xlsx` export is zero-dependency via `buildXlsxBlob`.
- Maintain 100% backward compatibility on root `@abeta.dev/react-libs` exports; register every `@deprecated` symbol in `deprecations.json` (`npm run check:deprecations`).

## 4. Tailwind CSS v4 & WCAG 2.2 AA Accessibility (ADR-0004, ADR-0005)

- Use CSS-first Tailwind CSS v4 tokens from `src/styles/theme.css` (`bg-background`, `text-foreground`, `bg-primary`, `bg-card`, `text-muted-foreground`, `border-input`, `ring-ring`, `bg-destructive`) and merge classes with `cn(...)`. Never add `tailwind.config.*` or raw hex/rgb/hsl color literals (enforced by ESLint `design-tokens/*`).
- Pair form controls and errors with `React.useId()` (`htmlFor`, `id`, `aria-describedby`), set `aria-invalid`, mark error banners with `role="alert"` (`aria-live="assertive"`), non-blocking status banners with `role="status"` (`aria-live="polite"`), async pending buttons with `aria-busy="true"` + `motion-reduce:animate-none` spinners, and trap focus in custom overlays via `useFocusTrap`.
- Support controlled (`value` / `onValueChange`) and uncontrolled (`defaultValue`) symmetry and `asChild` / Base UI `render` polymorphism where appropriate.

## 5. Strict TypeScript, Bundle Budgets & Verification

- Keep public types compatible with `exactOptionalPropertyTypes: true` (ADR-0007), avoid `any`, and use `React.ComponentRef<typeof X>` instead of deprecated `React.ElementRef`.
- Maintain dual ESM/CJS + `.d.ts`/`.d.cts` builds (`exports` + `typesVersions` in lockstep) with zero `--ignore-rules` in `@arethetypeswrong/cli` (`npm run check:types-packages` and `npm run check:truth`).
- Respect bundle budgets (`npm run check:size`) and P95 render SLA (`<= 750ms`, `npm run perf`).
- Ship Vitest unit + `axe-core` accessibility tests and Storybook stories alongside UI changes (`npm run check:types && npm run lint && npm run test`).
