# Changelog — `@abeta.dev/core`

All notable changes to `@abeta.dev/core` are documented in this file.

## [Unreleased]

### Added
- Added `parseCacheEpochHeader` (`g:<uint>:u:<uint>`) and `createLiveCacheInvalidator` (monotonic global/user cache-epoch tracking, `createVersionCacheEvictor` composition, and deadband-throttled `visibilitychange` deploy polling with clean `stop()`/`dispose()`).
- Added `createApiVersionStore` tracking `X-App-Version` / `X-API-Version` response headers with mismatch detection and `useSyncExternalStore`-compatible subscriptions.
- Added `createSignOutStateWiper` for deterministic allowlisted `localStorage`/`sessionStorage` cleanup (with `preserveKeys`), bounded-timeout IndexedDB deletion, Cache Storage prefix eviction, and `onClear` hooks returning structured `SignOutWipeReport`.
- Added `createScopedHeaderStore` for validated active tenant/workspace/org HTTP request headers with optional storage persistence, cross-tab `storage` sync, and non-bypassable CRLF/control-character header-injection protection.

## [0.34.0] - 2026-12-21

### Security & Fixed
- Prevented infinite chunk-recovery reload loops when `sessionStorage` writes fail (`writeTimestamp` fails closed without calling reload) and guarded backward clock skew in cooldown checks.
- Hardened `sanitizeTsvCell` / `buildTsv` against CWE-1236 quoted formula injection (`"=..."`, `"+..."`, `"-..."`, `"@..."`).

## [0.33.1] - 2026-12-21

### Changed
- Lockstep `0.33.1` patch release alignment for `@abeta.dev/*` npm and GitHub Packages publication.

## [0.33.0] - 2026-12-19

### Added
- SSR-safe, fail-closed HTTPS-only `externalLinkProps`, `openUrlSameView`, `getExternalBrowserHandoffUrl`, `openExternalBrowserHandoff`, `externalBrowserHandoffLinkProps`, and `isSafeAndroidIntentBreakoutUrl` in `webview.ts` (re-exported from `.` and `./utils`) delegating hostname allowlisting to `safeAllowedHostUrl` (`allowedHosts: []` fails closed, trailing FQDN dot normalization, installed iOS PWA `standalone` exclusion, `; wv;` Android WebView detection, and `Twitterbot` exclusion).

## [0.32.0] - 2026-12-19

### Changed
- Lockstep `0.32.0` release alignment alongside `@abeta.dev/ui` switching to `peerDependencies: { "@abeta.dev/core": ">=0.31.0 <1.0.0" }` (see `COMPATIBILITY.md`).

## [0.31.0] - 2026-12-18

### Changed
- Synchronized lockstep release to `0.31.0` (no functional changes in this package).

## [0.30.0] - 2026-12-17

### Added
- Added pure RSC/Node-safe SPA resilience and WebView utilities to `@abeta.dev/core` and `@abeta.dev/core/utils`: `isChunkLoadError`, `createChunkRecoveryHandler` (storage + in-memory throttled hard-reload recovery with injectable adapters), `importWithRetry`, `createVersionCacheEvictor` (version-gated Cache Storage, storage prefix, and Service Worker eviction), `detectInAppWebView`, `buildAndroidIntentBreakoutUrl` (strict `https:`-only `new URL(...)` validated Android Chrome `intent://` builder), `normalizeDecodedDates` (recursive immutable cycle-safe & `maxDepth`-bounded ISO/Date normalizer), and `createServerClockOffsetTracker` (HTTP `Date` EMA clock-skew tracker with outlier clamping).
- Added SSR-hydration-safe SPA hooks to `@abeta.dev/core/hooks`: `lazyWithRetry`, `useConnectionQuality` (`SSR_DEFAULT_CONNECTION_QUALITY`), and `useTableKeyboardNav`.

### Fixed
- Hardened `createVersionCacheEvictor` (serialize differing concurrent versions, isolate per-item deletion failures, skip persisting `targetVersion` on partial failure), `createChunkRecoveryHandler` / `importWithRetry` (independent in-memory/persisted cooldown checks, finite option guards, cyclic/cross-realm `.cause` traversal, `preventDefault()` before reload), `normalizeDecodedDates` (unspoofable internal-slot Date check, DAG memoization, fail-closed depth/node exhaustion), `createServerClockOffsetTracker` (strict RFC 9110 / RFC 850 / asctime / ISO-8601 validation), `detectInAppWebView` (generic iOS WKWebView & iPadOS desktop-mode detection), `useConnectionQuality` (high-RTT classification & guarded `navigator.connection`), and `useTableKeyboardNav` (conditional Space/Enter `preventDefault`, expanded nested interactive selectors, finite row clamping, cached `onFocus` & ref-stabilized `handleKeyDown`).

## [0.29.0] - 2026-12-17

### Added
- Added BigInt-exact non-negative scaled numeric input utilities (`parseNonNeg`, `formatScaled`, `syncRangeText`, `resolveSiblingBound`, `isRangeTextInvalid`) to `@abeta.dev/core` and `@abeta.dev/core/utils`.
- Added multi-currency integer minor-unit money utilities (`minorFactor`, `toMinor`, `fromMinor`, `formatMinorCurrency`, `formatUnitCost`), IANA timezone date utilities (`toISO`, `isoToDateInput`, `dateInputToEndOfDayISO`, `sameTimezone`, `utcHourLocal`), CWE-1236-safe TSV & CSV download utilities (`sanitizeTsvCell`, `buildTsv`, `downloadCsv`), universal clipboard helper (`copyTextSafe`), exact hostname-allowlist validator (`safeAllowedHostUrl`), and pure debounce factories (`createDebouncer`, `createDebouncedCallback`).
- Upgraded `useFocusTrap` with ref-counted `lockBodyScroll`, `stopEscapePropagation`, and hidden/`[inert]` ancestor visibility checks, and upgraded `useDebounce` with `{ immediateEmpty?: boolean }` plus `useDebouncedCallback`.

## [0.28.0] - 2026-12-17

### Added
- Initial release of `@abeta.dev/core` extracting pure RSC/Node-safe utilities (`.`, `./utils`) and SSR-hydration-safe React 18/19 hooks (`./hooks`) with only `clsx` + `tailwind-merge` runtime dependencies and zero Radix UI, Lucide, or optional-peer bloat.
- Added `initPwaInstallCapture()` pre-mount event capture and iPadOS (`MacIntel` + `maxTouchPoints > 1`) detection to `usePWAInstall`.
- Exported deterministic `SSR_DEFAULT_PLATFORM_INFO` snapshot for `usePlatform`.

### Fixed
- Fixed React 19 / Vite SSR hydration mismatches in `useLocalStorage`, `usePWAInstall`, `usePlatform`, and `useOfflineQueue` by returning deterministic server-matching initial snapshots and synchronizing browser state post-mount in `useEffect`.
