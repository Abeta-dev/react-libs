---
applyTo: "{README.md,AGENTS.md,CHANGELOG.md,SECURITY.md,llms*.txt,docs/**}"
---

# Documentation, Changelogs, AI Indexes & Truth-Gate Instructions

Every documentation surface in `@abeta.dev/react-libs` is machine-validated in CI by `scripts/docs-match-tree.mjs` (`npm run check:truth`), `scripts/verify-release-version.mjs`, and `scripts/generate-ai-artifacts.mjs --check`.

## 1. Mandatory Grounding Chain Parity (Check I)

- Preserve the fixed grounding sequence in `AGENTS.md`, `CLAUDE.md`, and `GEMINI.md`:
  `AGENTS.md → docs/architecture.md → docs/flows.md → docs/patterns.md → CodeGraph / @abeta.dev/mcp symbols (public/context-graph.json) → source reads only for verification`.
- Keep `docs/architecture.md`, `docs/flows.md`, and `docs/patterns.md` current whenever package boundaries, runtime flows, or CI gates change.

## 2. Version, Changelog & Release Lockstep (Check A & `verify:release`)

- Do not bump package versions unless shipping a coordinated release.
- For release updates, synchronize the exact `x.y.z` version across:
  - Root `package.json`, `README.md` version badge, `CHANGELOG.md`, `MIGRATION.md` (`## Upgrading to vx.y.z`), `WIKI.md`, `QUALITY_STANDARDS_AND_AUDIT_SCORECARD.md`
  - All 6 scoped manifests and Keep-a-Changelog files (`packages/{ui,india,talent,auth,analytics,mcp}/{package.json,CHANGELOG.md}`) with dated non-empty entries (`## [x.y.z] - YYYY-MM-DD`)
  - `llms.txt`, `public/llms.txt`, `public/llms-full.txt`, and all 8 Agent Skills (`skills/react-libs*/SKILL.md`, `.skills/react-libs/SKILL.md`).
- Keep `llms.txt` and `public/llms.txt` byte-for-byte identical (Check G).

## 3. Verifiable Truth Only (Checks D, E, F)

- **Zero fabricated symbols** (`scripts/inventory-symbols.mjs`): Every component listed in `README.md` and every bullet under `### Added` in `CHANGELOG.md` must match real exported TypeScript symbols.
- **Zero unmeasured metrics** (`scripts/measure-metrics.mjs`): Never hardcode volatile test counts (e.g. "N passing tests"), coverage percentages, or unverified bundle sizes in Markdown docs.
- **Accurate runtime specs**: Never claim support for Node `< 20.0.0` (`package.json` requires `>= 20.0.0`) or invalid GitHub Action versions.

## 4. AI / RAG / Context-Graph Sync & Path Hygiene

- After modifying packages, exports, ADRs (`docs/adr/`), skills, `PRODUCT.md`, `DESIGN.md`, `docs/{architecture,flows,patterns}.md`, or `public/llms-full.txt`, run:
  ```bash
  npm run generate:ai-artifacts
  npm run check:ai-artifacts
  ```
- Never write workstation-specific absolute filesystem paths or personal home-directory paths into any tracked document.
- Verify with `npm run verify:release && npm run check:ai-artifacts && npm run check:truth`.
