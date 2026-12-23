# Contributing to Abeta React Ecosystem (`@abeta.dev/*`) 🧱

> Production-grade React 19 / React 18 monorepo (`@abeta.dev/ui`, `@abeta.dev/india`, `@abeta.dev/talent`, `@abeta.dev/auth`, `@abeta.dev/analytics`, `@abeta.dev/mcp`, plus backward-compatible omnibus `@abeta.dev/react-libs`) with Tailwind CSS v4, zero-dependency native primitives & Base UI (`@base-ui/react`).

---

## 1. Local Setup

### Prerequisites

| Tool | Version |
|---|---|
| Node.js | `>= 20.0.0` (CI runs Node 24) |
| Package manager | `npm` (workspaces) |
| Browser (interaction tests) | Chromium — auto-installed via Playwright |

### Installation

```bash
git clone https://github.com/Abeta-dev/react-libs.git && cd react-libs
npm ci
```

### Verifying Setup

```bash
npm run build:packages && npm run build  # Build all 6 scoped packages + legacy omnibus & CSS
npm run test                             # Run full Vitest suite with V8 coverage
npm run storybook                        # Opens http://localhost:6006
npm run check:types                      # Zero TypeScript errors (root + packages/auth)
npm run lint                             # Zero ESLint warnings (--max-warnings 0)
npm run check:truth && npm run check:types-packages  # CI truth gates (Checks A–I) + 7-package ATTW
```

---

## 2. Directory Structure & Semantic Domains

Components are organized by **semantic domain** — not by feature or page. This prevents bloated flat lists and makes the component tree predictable.

```
src/
  components/
    ui/
      forms/            ← Interactive input logic
      data-display/     ← Read-only visualization
      layout/           ← Spatial boundaries & containers
      navigation/       ← Routing & wayfinding
      overlays/         ← Popups, modals, drawers
      feedback/         ← Non-blocking context (toasts, skeletons)
  stories/              ← Storybook entries (one per component)
  lib/                  ← Utilities & formatters
    __tests__/
  hooks/                ← Shared React hooks
  styles/               ← Design tokens (theme.css)
  test/
    setup.ts            ← Global JSDOM mocks
```

### Domain Rules

| Domain | Contains | Does NOT contain |
|---|---|---|
| `forms/` | `button`, `input`, `select`, `checkbox`, `switch`, `slider` | Read-only display |
| `data-display/` | `badge`, `table`, `chart`, `avatar`, `accordion` | Interactive inputs |
| `layout/` | `card`, `separator`, `page-header`, `scroll-area` | Navigation logic |
| `navigation/` | `sidebar`, `tabs`, `breadcrumb`, `pagination`, `menubar` | Content display |
| `overlays/` | `dialog`, `tooltip`, `popover`, `sheet`, `dropdown-menu` | Inline content |
| `feedback/` | `toast`, `skeleton`, `spinner`, `progress`, `empty-state` | Structural layout |

---

## 3. How to Add a New Component

Follow these steps **in order**:

### Step A — Create the File

Place the component in its semantic domain:

```bash
# Example: adding a Gauge visualization
touch src/components/ui/data-display/gauge.tsx
```

### Step B — Build with Native Primitives / Base UI + CVA

- Use **zero-dependency native primitives** for core HTML/state controls and **Base UI** (`@base-ui/react`) for floating overlays, menus, select, scroll-area, and slider (never introduce `@radix-ui/*`)
- Use **`cva`** (class-variance-authority) for variant props
- Use **`cn`** utility for class merging — never use string template literals for classes

```tsx
import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../../../lib/utils"

const gaugeVariants = cva("relative flex items-center justify-center rounded-full", {
  variants: {
    size: {
      sm: "h-12 w-12",
      default: "h-20 w-20",
      lg: "h-32 w-32",
    },
  },
  defaultVariants: { size: "default" },
})

export interface GaugeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof gaugeVariants> {
  value: number
  max?: number
}

const Gauge = React.forwardRef<HTMLDivElement, GaugeProps>(
  ({ className, size, value, max = 100, ...props }, ref) => (
    <div ref={ref} className={cn(gaugeVariants({ size }), className)} {...props}>
      {/* implementation */}
    </div>
  )
)
Gauge.displayName = "Gauge"

export { Gauge }
```

### Step C — Export from Barrel

Add the named export to `src/index.ts`:

```typescript
export * from "./components/ui/data-display/gauge"
```

### Step D — Write the Storybook Story

Create `src/stories/gauge.stories.tsx` covering **every variant** and the primary `play()` interaction:

```tsx
import type { Meta, StoryObj } from '@storybook/react';
import { expect, within } from 'storybook/test';
import { Gauge } from '../components/ui/data-display/gauge';

const meta = {
  title: 'Data Display/Gauge',
  component: Gauge,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
} satisfies Meta<typeof Gauge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { value: 75 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Assert the component rendered
    expect(canvas.getByRole('presentation')).toBeInTheDocument();
  },
};

export const Small: Story = { args: { value: 40, size: 'sm' } };
export const Large: Story = { args: { value: 92, size: 'lg' } };
```

### Step E — Write Unit Tests

Create `src/components/ui/data-display/__tests__/gauge.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { Gauge } from '../gauge';

describe('Gauge', () => {
  it('renders without crashing', () => {
    const { container } = render(<Gauge value={75} />);
    expect(container.firstChild).toBeInTheDocument();
  });

  it('applies size variant', () => {
    const { container } = render(<Gauge value={50} size="lg" />);
    expect(container.firstChild).toHaveClass('h-32');
  });
});
```

### Step F — Verify

```bash
npm run test                # All tests including new ones pass
npx tsc --noEmit           # Zero TypeScript errors
npm run storybook           # Component visible in Storybook
```

---

## 4. Pull Requests & CI Quality Gates

All PRs against `main` trigger **`ci.yml`** automatically:

| CI Step | Failure means |
|---|---|
| `npx tsc --noEmit` | TypeScript type error introduced |
| `npm run lint` | ESLint rule violation (including strict `react-hooks/exhaustive-deps`) |
| `npm run test` | Unit test, a11y test (`axe-core`), or SSR smoke test failed |
| `npx @arethetypeswrong/cli --pack .` | Dual-package export type resolution error |
| `npm run build-storybook` | JSX parse error or broken story import |

### PR Requirements

- All CI checks green (Type check, lint, tests, attw).
- Automated accessibility (`axe-core`) tests passing with 0 violations for new or modified interactive components.
- SSR smoke test (`src/__tests__/ssr-smoke.test.tsx`) renders without throwing.
- New components have both a story in `src/stories/` and a `__tests__/` file.
- Clean separation: core components and `/utils` must be 100% domain-neutral; Indian regional compliance logic belongs in `src/india/`.
- New exports added to `src/index.ts` (or `src/india/index.ts` for India compliance).

---

## 5. Code Style & Testing Rules

### Imports in Stories

```tsx
// ✅ Always use storybook/test — never @testing-library directly
import { expect, within, userEvent, waitFor } from 'storybook/test';
```

### Package Imports & Local Development

Consumers install the modular scoped packages (`@abeta.dev/ui`, `@abeta.dev/india`, `@abeta.dev/talent`, `@abeta.dev/auth`, `@abeta.dev/analytics`, `@abeta.dev/mcp`) and import components and utilities directly:

```tsx
import { Button, Card, Dialog, NetworkStatusBanner, useFocusTrap } from "@abeta.dev/ui";
import { cn, formatCurrency } from "@abeta.dev/ui/utils";
import { validateGSTIN, calculateGSTSplit, INDIA_STATES } from "@abeta.dev/india";
import { UpiQrCard, AmountSummaryCardIndia } from "@abeta.dev/india/react";
import { ProofOfWorkCertificate } from "@abeta.dev/talent";
import { AuthClient, createPermissionEvaluator } from "@abeta.dev/auth/core";
import { initAnalytics, createRuntimeErrorWatchdog } from "@abeta.dev/analytics";
```

Within the library source code, use relative paths:

```tsx
// Inside packages/ui/src or src/components/ui
import { Button } from "../forms/button";
```

### Dialog Rule

**Never build custom modals.** Always use `Dialog` from `@abeta.dev/ui` — it manages portal, overlay, animation, and focus trap via Base UI.

### Portal Testing Rule

When testing components that use portals (`Tooltip`, `Popover`, `Sheet`, `Dialog`, etc.), always query via `within(document.body)` — never via `within(canvasElement)` because portaled elements mount to document body.

### Accessibility Testing Rule

Every interactive component should be tested with `axe-core`:

```tsx
import { render } from "@testing-library/react";
import axe from "axe-core";

it("has no accessibility violations", async () => {
  const { container } = render(<MyComponent />);
  const results = await axe.run(container);
  expect(results.violations).toHaveLength(0);
});
```

---

## 6. Publishing & Release Process

Releases are triggered automatically by pushing an annotated version tag (`v*`). **Do not run `npm publish` manually**.

### Standard Release Protocol ("Going Forward")

Follow this sequential checklist for every release:

#### 1. Version Manifests, Docs & AI Context
- Update `"version"` in root `package.json`, all 6 workspace manifests (`packages/{ui,india,talent,auth,analytics,mcp}/package.json`), pin inter-workspace dependencies in root `package.json`, and run `npm install --package-lock-only --ignore-scripts`.
- Add release notes at the top of `CHANGELOG.md` and each `packages/*/CHANGELOG.md` under `## [x.y.z] - YYYY-MM-DD`.
- Update the version badge and migration guide link in `README.md`, add `## Upgrading to vx.y.z` in `MIGRATION.md`, update `llms.txt` / `public/llms.txt` / `public/llms-full.txt`, `WIKI.md`, `skills/react-libs*/SKILL.md`, `.skills/react-libs/SKILL.md`, `QUALITY_STANDARDS_AND_AUDIT_SCORECARD.md`, Storybook version badges, and run `npm run generate:ai-artifacts` to refresh `public/{context-graph.json,rag-chunks.jsonl,registry.json}`.

#### 2. Pre-Flight Verification Gates
Run all gates locally to ensure CI will pass without regressions:
```bash
npm run build:packages && npm run build
npm run check:truth && npm run check:types-packages  # Version alignment, Checks A–I, 7-package ATTW, directives, llms.txt & skills parity
node scripts/verify-release-version.mjs
node scripts/check-exports.mjs
npm run verify:ci-gate
npm run verify:packed-consumers                      # All 7 tarballs in isolated backend, analytics, MCP & React consumer fixtures
npm run check:size
npm run check:directives
npm run lint                                         # ESLint with --max-warnings 0
npm run check:types && npm run --prefix packages/auth check:types
npm run test                                         # Full Vitest test suite
npm run build-storybook
```

#### 3. Pull Request & Merge
- Create a release branch: `git checkout -b release/vx.y.z`
- Commit: `git commit -m "chore(release): prepare vx.y.z ..."`
- Push and create a Pull Request against `main`.
- Merge the Pull Request into `main`.

#### 4. Tag & Automated Release
Once merged into `main`:
```bash
git checkout main && git pull origin main
git tag -a vx.y.z -m "Release vx.y.z: <Summary>"
git push origin vx.y.z
```

### What `.github/workflows/publish.yml` Executes Automatically

When a `v*` tag is pushed:
1. **Pre-Publish CI Gate (`gate-ci` job)**: Queries the GitHub check-runs API (`repos/${{ github.repository }}/commits/${{ github.sha }}/check-runs`) for the release commit. If any non-publish check-run has `conclusion: failure`, it immediately terminates with exit code 1. Downstream `publish` is automatically skipped, preventing accidental publishing during red CI windows.
2. **Quality Verification**: Executes all 26 verification and truth gates (truth gate, ATTW matrix, directives, ESLint, TypeScript, tests).
3. **Build Pipeline**: Compiles root package, CSS bundle, and Storybook.
4. **Release Notes Extraction**: Automatically extracts version notes from `CHANGELOG.md` via `node scripts/extract-release-notes.mjs --output dist/release-notes.md`.
5. **npm Publish**: Publishes to npmjs.org with `--provenance`.
6. **GitHub Release**: Automatically creates the GitHub Release with title, tag, and extracted markdown release notes (`gh release create "$TAG" --notes-file dist/release-notes.md --title "$TAG"`).
7. **GitHub Packages**: Dual-publishes packages to `npm.pkg.github.com`.

### After Publishing

Consume the new release in downstream applications:

```bash
# From npm (recommended modular packages)
npm install @abeta.dev/ui@latest @abeta.dev/india@latest @abeta.dev/talent@latest @abeta.dev/auth@latest @abeta.dev/analytics@latest
# Offline-first MCP server for AI coding agents
npx -y @abeta.dev/mcp

# From GitHub Packages (@abeta-dev scope)
npm install @abeta-dev/ui@latest --registry=https://npm.pkg.github.com
```
