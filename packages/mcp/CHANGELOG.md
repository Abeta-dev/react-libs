# Changelog — `@abeta.dev/mcp`

All notable changes to `@abeta.dev/mcp` are documented here.

## [0.43.0] - 2026-12-29

### Changed
- Re-bundled offline `registry.json`, `context-graph.json`, `rag-chunks.jsonl`, and `llms.txt` at `0.43.0` reflecting `v0.43.0` consent-by-default analytics, `OAuthButtonGroup` state/error hardening, `PipelineKanban` accessibility, and lockstep 0.x peer caps.

## [0.42.0] - 2026-12-28

### Fixed
- Removed the `<cwd>/public/registry.json` fallback from `loadBundledKnowledge` so `@abeta.dev/mcp` loads bundled knowledge strictly from package-relative locations and throws when missing.

### Changed
- Re-bundled offline `registry.json`, `context-graph.json`, `rag-chunks.jsonl`, and `llms.txt` at `0.42.0` reflecting `v0.42.0` security, Consent Mode v2 default-denied, statutory GST/UPI, tree-shaking, and lockstep peer-floor updates.

## [0.41.0] - 2026-12-24

### Changed
- Re-bundled offline `registry.json`, `context-graph.json`, `rag-chunks.jsonl`, and `llms.txt` at `0.41.0`, indexing GA4 Consent Mode v2 & `loadGtagScript`, zero-dependency `FirebaseAnalyticsAdapter`, structural `AnalyticsEngineLike`, `@abeta.dev/push/sw` `parsePushPayload` (`go-app-kit` FCM HTTP v1 WebPush envelope parity), and `@abeta.dev/core` dwell/caret/country hardening.

## [0.40.0] - 2026-12-24

### Changed
- Re-bundled offline `registry.json`, `context-graph.json`, `rag-chunks.jsonl`, and `llms.txt` at `0.40.0`, indexing the new `@abeta.dev/analytics` field observability primitives, `docs/recipes/frontend-observability-and-nextjs-architecture.md`, `@abeta.dev/push` cross-tab bus & raster-only SW asset guards, and `@abeta.dev/core`/`@abeta.dev/ui`/`@abeta.dev/auth`/`@abeta.dev/india`/`@abeta.dev/talent` `v0.40.0` updates.

### Fixed
- Guarded `NaN` and non-finite numeric limit/depth arguments across `lookupSymbol`, `searchRagChunks`, `traverseContextGraph`, and `createAbetaMcpHandler`, and validated `http:`/`https:` schemes in `loadRemoteKnowledge`.

## [0.39.1] - 2026-12-24

### Changed
- Re-bundled offline `registry.json`, `context-graph.json`, `rag-chunks.jsonl`, and `llms.txt` at `0.39.1` with updated Vite 5–8 dual-app push isolation, Vercel Multi-Zones recipe guidance, and `SidebarProvider` hydration/type hardening.

## [0.39.0] - 2026-12-24

### Changed
- Re-bundled offline `registry.json`, `context-graph.json`, `rag-chunks.jsonl`, and `llms.txt` at `0.39.0`, indexing 100% `@abeta.dev/ui` leaf export parity (`132` per-leaf micro-bundles / `99` zero-dep leaves), `@abeta.dev/core/vite` (`rsc-universal`, `14` symbols), and `docs/recipes/*.md` (`Recipe` nodes & RAG chunks for Vite 5–8 + Next.js dual-stack architecture).

## [0.38.0] - 2026-12-23

### Changed
- Lockstep `0.38.0` minor release alignment for `@abeta.dev/*` ecosystem (re-bundled offline `registry.json`, `context-graph.json`, `rag-chunks.jsonl`, and `llms.txt` reflecting the 100% zero-Radix `0.38.0` architecture: `0` `@radix-ui/*` peers, `1` optional `@base-ui/react` peer, `59` zero-dependency leaves across `74` standalone UI micro-bundles, native zero-dep `Toast`, and zero-cycle production imports).

## [0.37.0] - 2026-12-23

### Changed
- Lockstep `0.37.0` minor release alignment for `@abeta.dev/*` ecosystem (re-bundled offline `registry.json`, `context-graph.json`, `rag-chunks.jsonl`, and `llms.txt` covering `74` `@abeta.dev/ui` per-leaf micro-bundles in `dist/leaves/<leaf>/` / `58` zero-Radix leaves / `13` remaining optional Radix peers after native zero-Radix replacement of 14 core primitives, `@abeta.dev/push` pre-logout device revocation, SW window-client relay, and scoped SSE reconnect reconciliation, `@abeta.dev/core` `clearOpenStoresOnBlocked` & `isCompressibleRasterMime` / `passthroughOnDecodeError`, and `@abeta.dev/auth` `createSessionHint` source metadata & `crossTabOnly`).

## [0.36.0] - 2026-12-22

### Changed
- Lockstep `0.36.0` minor release alignment for `@abeta.dev/*` ecosystem (re-bundled offline `registry.json`, `context-graph.json`, `rag-chunks.jsonl`, and `llms.txt` covering 60 `@abeta.dev/ui` leaf micro-bundles / 37 zero-Radix leaves, `@abeta.dev/core/media` EXIF-stripping compressor & ThumbHash codec, `@abeta.dev/core` cache-epoch/session stores, dual-transport HTTP & slot uploader, safe inline Markdown / template engine / timeline reconciler / dwell tracker / ISO countries, 4 SSR-safe core hooks, `@abeta.dev/auth` `createOAuthStateStore` / `createSessionHint`, and `@abeta.dev/analytics/react` `useThrottledRoutePing`).

## [0.35.0] - 2026-12-22

### Changed
- Lockstep `0.35.0` minor release alignment for `@abeta.dev/*` ecosystem (re-bundled offline `registry.json`, `context-graph.json`, `rag-chunks.jsonl`, and `llms.txt` covering 50 `@abeta.dev/ui` leaf micro-bundles / 27 zero-Radix leaves, `@abeta.dev/auth/impersonation-banner` + core PKCE, `@abeta.dev/push` authenticated SSE & leader election, `@abeta.dev/ui/data-sheet` enterprise parity props, and `@abeta.dev/core` offline-queue FSM, money/date/clock/url helpers & ephemeral blob registry).

## [0.34.0] - 2026-12-21

### Changed
- Lockstep `0.34.0` minor release alignment for `@abeta.dev/*` ecosystem cross-entry `.d.ts` and `pdfjs-dist` v4/v5/v6 compatibility hardening (re-bundled offline `registry.json`, `context-graph.json`, `rag-chunks.jsonl`, and `llms.txt`).

## [0.33.1] - 2026-12-21

### Changed
- Lockstep `0.33.1` patch release alignment for `@abeta.dev/*` npm and GitHub Packages publication.

## [0.33.0] - 2026-12-19

### Changed
- Lockstep `0.33.0` release alignment.

## [0.32.0] - 2026-12-19

### Changed
- Lockstep `0.32.0` release alignment with monorepo compatibility matrix (`COMPATIBILITY.md`).

## [0.31.0] - 2026-12-18

### Changed
- Synchronized lockstep release to `0.31.0` (no functional changes in this package).

## [0.30.0] - 2026-12-17

### Changed
- Synchronized lockstep monorepo release to `0.30.0` alongside `@abeta.dev/core` SPA resilience & in-app WebView kit, `@abeta.dev/ui` standalone secondary leaf primitives (`./info-tip`, `./chip`, `./native-select`, `./countdown-undo-toast`), and `@abeta.dev/push/react` full i18n `labels` & popover focus trap.

## [0.29.0] - 2026-12-17

### Changed
- Rebuilt bundled offline knowledge artifacts (`context-graph.json`, `rag-chunks.jsonl`, `registry.json`, `llms.txt`) for `v0.29.0` including `@abeta.dev/ui/data-sheet`, `@abeta.dev/ui/range-inputs`, and expanded `@abeta.dev/core` utilities.

## [0.28.0] - 2026-12-17

### Changed
- Updated bundled offline `context-graph.json`, `rag-chunks.jsonl`, `registry.json`, and `llms.txt` to `0.28.0`, indexing the new 8th scoped package `@abeta.dev/core`, 19 new `@abeta.dev/ui` leaf subpaths, `@abeta.dev/ui/tokens-base.css`, `@abeta.dev/ui/pdf-canvas`, `initPwaInstallCapture`, GSTIN Mod-36 checksum helpers, and `calculateGstTdsPaise`.

## [0.27.0] - 2026-12-17

### Changed
- Updated bundled offline `context-graph.json`, `rag-chunks.jsonl`, `registry.json`, and `llms.txt` to `0.27.0`, indexing the new `@abeta.dev/auth` feature-flag & RFC 8693 impersonation exports and `@abeta.dev/india` IST date & exact-paise INR helpers.

## [0.26.0] - 2026-12-16

### Changed
- Updated bundled offline `context-graph.json`, `rag-chunks.jsonl`, `registry.json`, and `llms.txt` to `0.26.0`, indexing the new 8th workspace package `@abeta.dev/push` (`.`, `./fcm`, `./sw`, `./react`) and `docs/push-notifications-architecture.md`.

## [0.25.0] - 2026-12-15

### Changed
- Updated bundled offline `context-graph.json`, `rag-chunks.jsonl`, `registry.json`, and `llms.txt` to `0.25.0`, indexing `parseCsv`, `normalizeCsvHeader`, `normalizeRagTone`, `evaluateExpiryItem`, `RagBadge`, and `ExpiryAlertStrip`.

## [0.24.0] - 2026-12-14

### Changed
- Updated bundled offline `context-graph.json`, `rag-chunks.jsonl`, `registry.json`, and `llms.txt` to `0.24.0`, indexing the new `@abeta.dev/ui/hooks` subpath, expanded RSC-safe `@abeta.dev/ui/utils` exports (`buildXlsxBlob`, `createOfflineRetryQueue`, `safeHttpUrl`, etc.), `AccessibleTabBar`, `ResponsiveDialog`, `PanelErrorBoundary`, and hardened `createRuntimeErrorWatchdog`.

## [0.23.2] - 2026-12-10

### Changed
- Eliminated a latent multi-entry `tsup` `clean: true` race condition in `packages/mcp/tsup.config.ts` and updated bundled offline `context-graph.json` (`807` nodes, `883` edges), `rag-chunks.jsonl` (`112` records including updated changelog guardrail pattern), `registry.json`, and `llms.txt` to `0.23.2`.

## [0.23.1] - 2026-12-10

### Changed
- Bundled the expanded offline `rag-chunks.jsonl` (`112` pre-chunked records including all `public/llms-full.txt` verified recipes for `useFocusTrap`, `printHtmlDocument`, `NetworkStatusBanner`, `NetworkRetryState`, `createRuntimeErrorWatchdog`, `decodeJwtPayload`, and `createPermissionEvaluator`), `context-graph.json` (`807` nodes, `883` edges), `registry.json`, and `llms.txt` at `0.23.1`.

## [0.23.0] - 2026-12-09

### Changed
- Updated bundled offline `context-graph.json`, `rag-chunks.jsonl`, `registry.json`, and `llms.txt` to `0.23.0` indexing all new `@abeta.dev/ui`, `@abeta.dev/analytics`, and `@abeta.dev/auth` exports.

## [0.22.1] - 2026-11-29

### Changed
- Updated bundled offline `dist/data/{context-graph.json,rag-chunks.jsonl,registry.json,llms.txt}` to include the mandatory grounding order (`AGENTS.md` -> `docs/architecture.md` -> `docs/flows.md` -> `docs/patterns.md`), 4 grounding-doc nodes (`789` nodes, `858` edges), and `110` pre-chunked RAG records.

## [0.22.0] - 2026-11-23

### Added
- Initial release of `@abeta.dev/mcp` — zero-dependency stdio Model Context Protocol (MCP) server and programmatic query SDK for the `@abeta.dev/*` ecosystem.
- Ships bundled version-matched `registry.json`, `context-graph.json`, `rag-chunks.jsonl`, and `llms.txt` for `<25ms` offline startup, plus `--remote` live refresh from `https://abeta-dev.github.io/react-libs/`.
- Exposes 5 MCP tools (`abeta_list_packages`, `abeta_lookup_symbol`, `abeta_check_rsc_boundary`, `abeta_search_rag`, `abeta_traverse_context_graph`) and 4 MCP resources (`abeta://llms.txt`, `abeta://registry.json`, `abeta://context-graph.json`, `abeta://rag-chunks.jsonl`).
