# GEMINI.md — Gemini CLI & Antigravity Agent Guidelines

> **Operational Guidelines for Google Gemini CLI, Antigravity, and Autonomous DeepMind Agents (`v0.39.1`)**  
> **Repository:** `@abeta.dev/react-libs` (Monorepo Workspace)  
> **Key Capabilities:** React 19 Design System, India Statutory Compliance, Talent Assessment, Headless Auth, Analytics, Web Push Notifications & MCP

---

## 0. Mandatory Grounding Before Generation (Fixed Analysis Order)

Every Gemini CLI and Antigravity session MUST complete grounding in this exact order before generating code or opening source files:

`AGENTS.md → docs/architecture.md → docs/flows.md → docs/patterns.md → CodeGraph / @abeta.dev/mcp symbols (public/context-graph.json, graphify-out/graph.json) → source reads only for verification`

1. Ground in [`AGENTS.md`](./AGENTS.md), [`docs/architecture.md`](./docs/architecture.md), [`docs/flows.md`](./docs/flows.md), and [`docs/patterns.md`](./docs/patterns.md).
2. Resolve target exports, subpaths, and runtime tiers via [`public/context-graph.json`](./public/context-graph.json), `@abeta.dev/mcp` (`abeta_lookup_symbol`, `abeta_check_rsc_boundary`, `abeta_traverse_context_graph`), or local `graphify-out/graph.json`.
3. Use targeted **source reads only for verification** of exact lines and types immediately before editing.

---

## 1. System Execution Model & Behavioral Rules

As a Gemini CLI or Antigravity agent operating in this repository, you must observe the following core principles:

### Reactive Wakeup & Non-Polling Architecture
* **Do NOT poll in a loop**: When launching asynchronous background commands (`run_command` with backgrounding), long builds, or subagents (`invoke_subagent`), do NOT poll task status or sleep in a loop.
* **Reactive Resumption**: The Antigravity runtime automatically resumes agent execution when background tasks finish or when messages arrive from subagents.
* **Stop Calling Tools When Waiting**: Once an asynchronous task or subagent is launched, conclude your turn without further tool calls if you have no other independent tasks to perform. The system will wake you up immediately upon task completion.
* **No Shell Sleep Timers**: Never execute `sleep 5` or similar bash sleep commands to wait. If a delay or scheduled wake-up is required, use the designated `schedule` tool.

### Parallel Subagent Coordination
* When assigned large, multi-domain tasks (such as simultaneously refactoring `@abeta.dev/ui` components and running `@abeta.dev/india` statutory test suites), delegate isolated scopes to specialized subagents.
* Communicate results back to parent agents using `send_message` targeting the parent conversation ID.

### Strict File Editing Discipline
* When modifying existing files with `edit_file`, ensure the `Target` string matches the exact character sequence, indentation, and whitespace of the file.
* Keep edits targeted and avoid sweeping reformats of unrelated code to preserve git blame integrity and documentation comments.

---

## 2. Monorepo Structure & Package Invariants

The repository consists of 8 domain packages under `packages/*` and an omnibus root package (9 published packages total):

```
react-libs/
├── packages/
│   ├── core/      # @abeta.dev/core (Zero-Radix, zero-Lucide pure RSC ./utils + SSR-hydration-safe ./hooks)
│   ├── ui/        # @abeta.dev/ui (Zero-Radix UI: 99 zero-dep leaves + single optional @base-ui/react peer, 132 leaf micro-bundles = 100% leaf parity, ./tokens-base.css, ./theme.css, ./style.css, CSP-safe sandboxed ./pdf & ./pdf-canvas)
│   ├── india/     # @abeta.dev/india (Zero-bloat Mod-36 GSTIN/PAN/IFSC/UPI domain, exact-paise calculateGstTdsPaise & FinTech React cards)
│   ├── talent/    # @abeta.dev/talent (ProofOfWorkCertificate, CheckpointRunner, DiagnosticQuiz, MatchScoreGauge, PipelineKanban)
│   ├── auth/      # @abeta.dev/auth (Headless AuthClient, ./core PKCE/JWT/RBAC/impersonation, ./react, zero-Radix ./impersonation-banner, CSRF, semantic-token AuthCard)
│   ├── analytics/ # @abeta.dev/analytics (Pure Node/RSC AnalyticsEngine, createRuntimeErrorWatchdog, field observability [unreleased / next minor] + 'use client' ./react hooks/trackers)
│   ├── push/      # @abeta.dev/push (Zero-dep W3C Web Push VAPID + isolated ./fcm + ./sw + 'use client' ./react SSE Inbox UI)
│   └── mcp/       # @abeta.dev/mcp (Zero-dependency offline-first stdio MCP server & SDK: abeta-mcp)
├── examples/
│   ├── nextjs-app-router/ # Next.js App Router + Tailwind v4 (@abeta.dev/ui/theme.css) + RSC @abeta.dev/india
│   └── vite-react-19/     # Vite 8 + React 19 + Tailwind CSS v4 (@tailwindcss/vite, @abeta.dev/core/vite, with zero-Tailwind @abeta.dev/ui/style.css fallback) + @abeta.dev/india + @abeta.dev/talent
├── public/        # Static Storybook assets: llms.txt, llms-full.txt, context-graph.json, rag-chunks.jsonl, registry.json
├── skills/        # 9 modular package Agent Skills + 2 review skills (+ .skills/react-libs/SKILL.md)
├── src/           # Root omnibus implementation (100% backward compatibility surface)
├── scripts/       # Truth gates, leaf-import gate, deprecation window gate, starter check, & AI artifact generator
└── dist/          # Production build artifacts (ESM, CJS, DTS, CSS)
```

### Module Directives, CSS Delivery & Universal Packaging
* **Client Boundaries**: Every client component in `src/components/ui/` or `packages/ui/src/` that uses hooks (`useState`, `useEffect`, `useRef`), browser APIs, or Base UI / interactive primitives must start with `'use client';` at byte 0. Browser-only workers (`PdfViewer`, `PdfCanvasViewer`) live in isolated `./pdf` and `./pdf-canvas` subpaths (`@abeta.dev/ui/pdf`, `@abeta.dev/ui/pdf-canvas`, `@abeta.dev/react-libs/pdf`).
* **Universal Purity**: Modules exported as server/RSC-safe (`packages/core/src/utils.ts`, `packages/india/src/validators.ts`, `packages/ui/src/utils.ts`, `src/utils.ts`, `packages/auth/src/core/`) must NEVER contain `'use client'` anywhere in their source or compiled bundle.
* **CSS Delivery**: Consumers import `@abeta.dev/ui/theme.css` (or collision-free `@abeta.dev/ui/tokens-base.css` with `@source "../node_modules/@abeta.dev/ui";` in Tailwind CSS v4) or `@abeta.dev/ui/style.css` (precompiled `@layer abeta-ui` bundle for non-Tailwind apps).
* **Verification**: Run `npm run check:directives` and `npm run check:ssr` to verify SSR hydration safety and directive boundaries.

---

## 3. CI Invariants & Truth Gate Enforcement

Gemini and Antigravity agents must never bypass or disable CI truth gates. The following gates are enforced in GitHub Actions and local scripts:

### 1. Zero `--ignore-rules` Gate
* `@arethetypeswrong/cli` (`attw`) checks type definitions across all exported package subpaths.
* Agents must NEVER introduce `--ignore-rules` to bypass type definition issues in `package.json`, `.github/workflows/`, or `.attw.json`. Fix the underlying `.d.ts` or export mapping instead.

### 2. CI Truth Gate (`npm run check:truth`)
* Runs `scripts/docs-match-tree.mjs`.
* Checks:
  * Version synchronization across `package.json`, `README.md`, `CHANGELOG.md`, and git tags.
  * Directives check (head -c 40 includes `'use client'` on client modules, zero `'use client'` in universal modules).
  * Static workflow check: action versions must use pinned major tags (e.g. `actions/checkout@v7`, `actions/setup-node@v7`).
  * Symbol inventory gate: Every component referenced in documentation must exist in code.

### 3. P95 Performance SLA Gate (`npm run perf`)
* Enforces that 95% of synthetic component mount/render benchmarks complete in `<= 750ms` (`PERF_P95_THRESHOLD=750`).

### 4. Bundle Size Gate (`npm run check:size`)
* Protects client bundle budgets:
  * `dist/index.js` <= 540 KB raw (116 KB gzip)
  * `dist/utils.js` <= 20 KB raw (6 KB gzip)
  * `dist/india/index.js` <= 25 KB raw (8 KB gzip)
  * Standalone components (`button`, `card`, `dialog`, `badge`, `input`) <= 6-15 KB raw (2-5 KB gzip)

---

## 4. Key Agent Commands

```bash
# Build packages
npm run build:packages    # Build all 8 scoped workspace packages
npm run build             # Build root omnibus package and compile Tailwind v4 CSS

# Test & Validate
npm run test              # Run full Vitest suite with coverage
npm run check:truth       # Run CI Truth Gate (Checks A–I: versions, directives, attw, inventory, RAG/graph, leaf-imports, deprecations, examples, mandatory grounding)
npm run check:types-packages # Verify zero-ignore-rules attw across all 8 scoped packages
npm run check:leaf-imports# Verify leaf-import isolation & zero heavy-peer/UI server leaks
npm run check:deprecations# Verify deprecations.json sunset windows
npm run check:examples    # Verify examples/* deps & @abeta.dev/* import specifiers
npm run check:size        # Verify bundle size limits
npm run check:directives  # Verify 'use client' boundaries
npm run check:ssr         # Run SSR smoke tests
npm run lint              # Run ESLint (zero warnings allowed)
npm run check:types       # Run TypeScript type check
```

---

## 5. Backward Compatibility Guarantee

* `@abeta.dev/react-libs` is the legacy omnibus package. Even though developers are encouraged to use scoped packages (`@abeta.dev/ui`, etc.), **zero breaking changes are permitted in root exports**.
* When modifying or adding UI components, ensure that re-exports are updated in `src/index.ts` alongside any updates to `packages/ui`.
