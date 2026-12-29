# Changelog

All notable changes to `@abeta.dev/talent` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this package adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.43.0] - 2026-12-29

### Fixed
- `PipelineKanban`, `PipelineKanbanProps`, `KanbanCardItem` and `KanbanColumn` are now re-exported from `@abeta.dev/ui/pipeline-kanban` instead of a copy, so talent gets the same accessibility fixes: cards are buttons only when `onCardClick` is passed, a 44px Add button, passing-contrast text, no heading inside a clickable card, and forced-colors focus rings. The API is unchanged. If you scan per leaf with Tailwind CSS v4 `@source`, add `@source "../node_modules/@abeta.dev/ui/dist/leaves/pipeline-kanban";` next to `@source "../node_modules/@abeta.dev/talent/dist";`, because the board's classes now ship in that ui leaf.

### Changed
- Internal `@abeta.dev/core` and `@abeta.dev/ui` peer and dev ranges are capped at the next 0.x minor (`>=0.43.0 <0.44.0` for `0.43.0`, because any 0.x minor may break), and starter examples are updated to `^0.43.0`.

## [0.42.0] - 2026-12-28

### Fixed
- Inherited `@abeta.dev/ui` `ProofOfWorkCertificate` hardening (`verified` default `false`, `verifiedLabel` opt-in, and `"—"` missing-date fallback instead of `"Verified"`).
- Raised internal `@abeta.dev/core` and `@abeta.dev/ui` peer/dev floors to `>=0.42.0 <1.0.0` and updated starter examples to `^0.42.0`.

## [0.41.0] - 2026-12-24

### Changed
- Lockstep `0.41.0` minor release alignment for the `@abeta.dev/*` ecosystem and updated starter examples to `^0.41.0`.

## [0.40.0] - 2026-12-24

### Added
- Enabled `packages/talent` test discovery and V8 coverage tracking in `vitest.config.ts` and added comprehensive Vitest + React Testing Library + `axe-core` tests covering `MatchScoreGauge`, `SalaryRangeDisplay`, `ProofOfWorkCard`, `ProofOfWorkCertificate`, `RadarSweep`, `PipelineKanban`, `DiagnosticQuiz`, and `CheckpointRunner`.

### Fixed
- Deduplicated `ProofOfWorkCertificate` into an external single-source re-export over `@abeta.dev/ui/proof-of-work-certificate` (eliminating inlined `@abeta.dev/ui` / CVA bundle duplication, matching `RadarSweep`, inheriting the `copyTextSafe` and WCAG AA semantic token upgrades, and raising the `@abeta.dev/ui` peer range to `>=0.39.0 <1.0.0`).

## [0.39.1] - 2026-12-24

### Changed
- Verified lockstep `0.39.1` compatibility across Vite 5/6/7/8 + Next.js App Router consumers and updated starter examples to `^0.39.1`.

## [0.39.0] - 2026-12-24

### Changed
- Verified zero unguarded browser `process` accesses across compiled bundles via the AST browser-runtime safety gate, updated Vite 8 + Tailwind v4 starter integration, and synchronized lockstep `0.39.0` release alignment.

## [0.38.0] - 2026-12-23

### Changed
- Replaced `@radix-ui/react-dialog` with `@base-ui/react` (`>=1.0.0 <2.0.0`) in `peerDependencies` and `devDependencies` (`0` `@radix-ui/*` dependencies remain), aligned with `@abeta.dev/ui@0.38.0`.
- Lockstep `0.38.0` minor release alignment for `@abeta.dev/*` ecosystem publication.

## [0.37.0] - 2026-12-23

### Changed
- Removed `@radix-ui/react-slot` from `peerDependencies` and `devDependencies` after `@abeta.dev/ui/button` adopted the zero-dependency internal slot primitive; `@abeta.dev/talent` now requires only `@radix-ui/react-dialog` as a Radix peer.
- Lockstep `0.37.0` minor release alignment for `@abeta.dev/*` ecosystem publication.

## [0.36.0] - 2026-12-22

### Changed
- Lockstep `0.36.0` minor release alignment for `@abeta.dev/*` ecosystem publication.

## [0.35.0] - 2026-12-22

### Fixed
- Deduplicated `RadarSweep` into a single-source re-export over `@abeta.dev/ui` with semantic `tokens-base.css` Tailwind v4 shadow/color token compatibility and lockstep `0.35.0` ecosystem alignment.

## [0.34.0] - 2026-12-21

### Changed
- Lockstep `0.34.0` minor release alignment for `@abeta.dev/*` ecosystem cross-entry `.d.ts` and `pdfjs-dist` v4/v5/v6 compatibility hardening.

## [0.33.1] - 2026-12-21

### Changed
- Lockstep `0.33.1` patch release alignment for `@abeta.dev/*` npm and GitHub Packages publication.

## [0.33.0] - 2026-12-19

### Changed
- Lockstep `0.33.0` alignment and updated `@abeta.dev/ui` dependency range to `^0.33.0`.

## [0.32.0] - 2026-12-19

### Changed
- Migrated all 8 `@abeta.dev/talent` components from `@abeta.dev/ui` root barrel to explicit `@abeta.dev/ui` leaf subpaths (`./utils`, `./button`, `./badge`, `./card`, `./dialog`) and declared exact minimal required peers (`@abeta.dev/core`, `@abeta.dev/ui`, `@radix-ui/react-slot`, `@radix-ui/react-dialog`, `lucide-react`, `react`, `react-dom`) so standalone `@abeta.dev/talent` builds never require the rest of `@abeta.dev/ui`'s optional peers (see `COMPATIBILITY.md`).

## [0.31.0] - 2026-12-18

### Changed
- Synchronized lockstep release to `0.31.0` (no functional changes in this package).

## [0.30.0] - 2026-12-17

### Changed
- Synchronized lockstep monorepo release to `0.30.0` alongside `@abeta.dev/core` SPA resilience & in-app WebView kit, `@abeta.dev/ui` standalone secondary leaf primitives (`./info-tip`, `./chip`, `./native-select`, `./countdown-undo-toast`), and `@abeta.dev/push/react` full i18n `labels` & popover focus trap.

## [0.29.0] - 2026-12-17

### Changed
- Synchronized monorepo release to `0.29.0` and updated `@abeta.dev/ui` dependency to `^0.29.0`.

## [0.28.0] - 2026-12-17

### Changed
- Moved `lucide-react` (`>=0.450.0`) from `dependencies` to `peerDependencies` to prevent duplicate icon runtime copies across React 18/19 consumer apps, updated `@abeta.dev/ui` dependency range to `^0.28.0`, and synchronized lockstep monorepo release to `0.28.0`.

## [0.27.0] - 2026-12-17

### Changed
- Synchronized lockstep monorepo release to `0.27.0` and updated `@abeta.dev/ui` dependency range to `^0.27.0`.

## [0.26.0] - 2026-12-16

### Changed
- Synchronized lockstep monorepo release to `0.26.0` and updated `@abeta.dev/ui` dependency range to `^0.26.0`.

## [0.25.0] - 2026-12-15

### Changed
- Synchronized lockstep monorepo release to `0.25.0` and updated `@abeta.dev/ui` dependency range to `^0.25.0`.

## [0.24.0] - 2026-12-14

### Changed
- Synchronized lockstep monorepo release to `0.24.0` and updated `@abeta.dev/ui` dependency range to `^0.24.0`.

## [0.23.2] - 2026-12-10

### Changed
- Synchronized lockstep monorepo release to `0.23.2` and updated `@abeta.dev/ui` dependency range to `^0.23.2`.

## [0.23.1] - 2026-12-10

### Changed
- Synchronized lockstep monorepo release to `0.23.1` and updated `@abeta.dev/ui` dependency range to `^0.23.1`.

## [0.23.0] - 2026-12-09

### Changed
- Synchronized lockstep monorepo release to `0.23.0` and updated `@abeta.dev/ui` dependency range to `^0.23.0`.

## [0.22.1] - 2026-11-29

### Changed
- Synchronized lockstep monorepo release to `0.22.1` alongside updated repo grounding docs and AI/RAG artifacts.

## [0.22.0] - 2026-11-23

### Added
- Added optional configurable `thresholds` prop (`MatchScoreThresholds`) on `MatchScoreGauge` with backward-compatible defaults (`{ aPlus: 85, a: 70, b: 50 }`).

## [0.21.0] - 2026-11-20

### Changed
- Updated `@abeta.dev/ui` dependency to `^0.21.0` and synchronized version to `0.21.0`.
- Added high-intent npm discovery keywords, `homepage`, `bugs`, `engines` (`node >=20.0.0`), `LICENSE`, and excluded sourcemaps from published tarballs.
- Expanded `README.md` with Tailwind CSS v4 styling setup, component overview table, and copy-pasteable React examples for all exported talent and assessment widgets.

## [0.20.0] - 2026-11-10

### Changed
- Domain and author metadata transition to `abeta-dev <contact@abeta.dev>`.
- Updated `@abeta.dev/ui` dependency to `^0.20.0`.
- Version bumped to 0.20.0 in synchronization with the monorepo release.

## [0.1.0] - 2026-09-24

### Added
- Initial standalone release of `@abeta.dev/talent` providing career telemetry, assessment, and candidate verification UI.
- Components include CheckpointRunner, DiagnosticQuiz, ProofOfWorkCard, ProofOfWorkCertificate, PipelineKanban, MatchScoreGauge, RadarSweep, and SalaryRangeDisplay.
- Dual ESM and CommonJS bundles with TypeScript declarations and sourcemaps.
