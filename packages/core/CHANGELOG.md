# Changelog — `@abeta.dev/core`

All notable changes to `@abeta.dev/core` are documented in this file.

## [0.43.0] - 2026-12-29

### Changed
- Synchronized lockstep `0.43.0` workspace release for the `@abeta.dev/*` ecosystem.

## [0.42.0] - 2026-12-28

### Fixed
- Pinned `minimumFractionDigits` to `0` for compact notation in `formatMinorCurrency` so Node 22 ICU no longer prints `$0.0` or `$1.0K` for compact currency values.
- Marked module-level validator factories (`validators.ts`) and the shared `TextEncoder` (`xlsx-writer.ts`) with `/* @__PURE__ */` annotations so unused utilities tree-shake cleanly.

## [0.41.0] - 2026-12-24

### Fixed
- Refreshed focus state via fail-closed `try/catch`-wrapped `document.hasFocus()` on `visibilitychange` and `pageshow` in `useDwellReadObserver` and `createDwellTracker` (clearing `visibleOverride`/`focusedOverride` when `targetDocument` is `null`) so background-tab mounts and bfcache restores (`pagehide` -> `pageshow`) never permanently suppress read receipts.
- Replaced ASCII-only whitespace detection in `findTriggerAtCaret` with Unicode whitespace matching (`/\s/`, covering NBSP `\u00A0`, EM space `\u2003`, ideographic space `\u3000`, and narrow NBSP `\u202F`) while preserving URL and email rejection.
- Hardened `getCountryName` and `listIsoCountries` (`countries.ts`) to guarantee `"Kosovo"` fallback for `"XK"` under minimal-ICU, unavailable `Intl.DisplayNames`, or invalid/whitespace locales while caching `Intl.DisplayNames` / `Intl.Collator` safely without crashing or evicting valid locales on bad locale tags.

## [0.40.0] - 2026-12-24

### Added
- Added optional `preserveCycles?: boolean` on `normalizeDecodedDates` (`NormalizeDecodedDatesOptions`, default `false`) using a `WeakMap` to preserve cloned circular reference identity immutably.
- Added opt-in `allowNonInteger?: boolean` (`FormatScaledOptions`) on `formatScaled` for exact non-integer formatting without float drift.
- Exported `EXTENDED_ISO_COUNTRY_CODES` (250 codes including Kosovo `"XK"`) and `IsoCountryOptions` (`{ includeKosovo?: boolean }`) on `isValidIsoCountryCode`, `getCountryName`, and `listIsoCountries` while keeping the default 249 officially assigned ISO-3166-1 alpha-2 codes unchanged.
- Added opt-in `quoteSignedNumbers?: boolean` (`SanitizeSpreadsheetOptions`) on `sanitizeSpreadsheetValue`, `csvSafeCell`, `buildCsv`, `sanitizeTsvCell`, and `buildTsv` for strict OWASP CWE-1236 quoting of signed numeric values (`"-1"`, `"+1"`, negative JS numbers).
- Added optional `allowSubdomains?: boolean` and `allowNonDefaultPort?: boolean` options (default `true` for backward compatibility) to `SafeOAuthRedirectUrlOptions` / `safeOAuthRedirectUrl` for strict exact-host and default-port pinning.
- Updated `useTableKeyboardNav` to honor `initialIndex: -1` (and `setActiveIndex(-1)` / controlled `activeIndex: -1`) as an unengaged state until the first navigation key while keeping row `0` keyboard-tabbable, and added optional `onSelect` support for `Enter` when `activeIndex >= 0` in global `window` shortcut mode.

### Fixed
- Normalized Unicode NBSP (`\u00A0`) and narrow NBSP (`\u202F`) grouping spaces to ASCII `" "` in `parseNonNeg` while continuing to reject repeated spaces, and routed non-power-of-10 `formatScaled` fractions through fixed-decimal shifting so scientific notation is never emitted.
- Added delimiter-bounded Meta Messenger fallback (`Messenger`, `MessengerLite`, `MessengerKids`, `MessengerDesktop`) mapping to `"facebook"` in `detectInAppWebView` placed strictly after WeChat (`MicroMessenger`) so WeChat and unrelated `*Messenger*` / `*-Messenger*` user agents are never misclassified.
- Rejected leading and trailing dot hostnames in `safeOAuthRedirectUrl` so dot-padded URLs cannot bypass exact-host origin pinning.
- Hardened `useTableKeyboardNav` global `window` `Enter` `onSelect` to ignore nested ARIA widgets (`treeitem`, `listbox`, `menu`, `menuitemcheckbox`, `menuitemradio`, `area[href]`), open dialogs/drawers (`drawerOpen`, `<dialog open>`, `[role="dialog"]`, `[role="alertdialog"]`), `Shift+Enter`, and key repeat, and clamped empty-table `setActiveIndex` updates consistently.

## [0.39.1] - 2026-12-24

### Fixed
- Widened `AbetaVitePlugin`, `ViteUserConfigInputLike`, `ViteEnvironmentOptionsLike`, and `VitePluginHookContext` structural typing in `@abeta.dev/core/vite` so `abetaVitePlugin()` passes strict `exactOptionalPropertyTypes` and `defineConfig` typing cleanly across Vite 5, 6, 7, and 8.
- Added Rollup `build.rollupOptions.onLog` chaining alongside `onwarn` and Vite 6–8 `configEnvironment` per-environment SSR/multi-environment hook support.

## [0.39.0] - 2026-12-24

### Added
- Launched zero-dependency universal subpath `@abeta.dev/core/vite` exporting `abetaVitePlugin`, `createUseClientOnWarn`, `createUseClientOnLog`, and `isUseClientDirectiveWarning` (`enforce: "post"`, auto-detecting Vite 8 Rolldown `build.rolldownOptions.onLog` vs Vite 5–7 Rollup `build.rollupOptions.onwarn` with zero conflict warnings and strict `exactOptionalPropertyTypes` compatibility).

## [0.38.0] - 2026-12-23

### Changed
- Extracted `useOfflineQueue` shared TypeScript interfaces into internal sibling `src/hooks/offline-queue-types.ts` with 100% identical public type re-exports from `use-offline-queue.ts`, eliminating the `import type` cycle among `use-offline-queue.ts`, `offline-queue-engine.ts`, and `offline-queue-storage.ts` (`0` runtime and `0` type-only import cycles).
- Lockstep `0.38.0` minor release alignment for `@abeta.dev/*` ecosystem publication.

## [0.37.0] - 2026-12-23

### Added
- **`createSignOutStateWiper` (`clearOpenStoresOnBlocked`):** Added optional `clearOpenStoresOnBlocked?: Readonly<Record<string, readonly string[]>>` on `SignOutStateWiperOptions`, structural IndexedDB open/transaction types (`SignOutIDBObjectStoreLike`, `SignOutIDBTransactionLike`, `SignOutIDBObjectStoreNamesLike`, `SignOutIDBDatabaseLike`, `SignOutIDBOpenRequestLike`), `"cleared_open_stores"` on `SignOutIndexedDBStatus`, and `clearedStores` on `SignOutIndexedDBOutcome` so blocked or timed-out database deletions fall back cleanly to clearing matching existing object stores in a `'readwrite'` transaction and closing the handle without throwing.
- **`@abeta.dev/core/media` (`isCompressibleRasterMime` & `passthroughOnDecodeError`):** Exported `isCompressibleRasterMime(mime)` (`image/jpeg`, `image/jpg`, `image/png`, `image/webp`, `image/bmp` vs non-compressible/animated/vector/mobile-raw types) and added opt-in `passthroughOnDecodeError?: boolean` to `CompressImageOptions` so `compressImageBlob` safely returns the original blob (`reencoded: false`) on non-compressible raster types or decode failures while keeping SVG/XML/HTML XSS guards, `maxInputBytes`, decompression-bomb limits, and `AbortSignal` fail-closed.
- **`createOfflineRetryQueue` defensive defaults:** Added safe zero-arg / omitted-`storageKey` defaults and SSR partial-storage guards.

## [0.36.0] - 2026-12-22

### Added
- Added `parseCacheEpochHeader` (`g:<uint>:u:<uint>`) and `createLiveCacheInvalidator` (monotonic global/user cache-epoch tracking, `createVersionCacheEvictor` composition, and `AbortController`-backed deadband-throttled `visibilitychange` deploy polling with clean `stop()`/`dispose()`).
- Added `createApiVersionStore` tracking `X-App-Version` / `X-API-Version` response headers with mismatch detection and cached frozen snapshots compatible with React `useSyncExternalStore`.
- Added `createSignOutStateWiper` for deterministic allowlisted `localStorage`/`sessionStorage` cleanup (with `preserveKeys`), bounded-timeout IndexedDB deletion, Cache Storage prefix eviction, and `onClear` hooks returning structured `SignOutWipeReport`.
- Added `createScopedHeaderStore` for validated active tenant/workspace/org HTTP request headers with optional storage persistence, cross-tab `storage` sync, and non-bypassable ASCII/CRLF header-injection protection.
- Added zero-dependency universal `@abeta.dev/core/media` subpath exporting EXIF-stripping canvas image compression (`compressImageBlob`, `createImageCompressWorkerHandler`, `readJpegExifOrientation`, `shouldFallbackWebpToPng`, `computeTargetDimensions`, `getExifOrientationTransform`, `DEFAULT_MAX_INPUT_DIMENSION`, `DEFAULT_MAX_INPUT_PIXELS` with fail-closed SVG/XML/HTML rejection, pre-decode image-bomb dimension/pixel caps, and GPU canvas buffer release) and compact ThumbHash codecs (`rgbaToThumbHash`, `thumbHashToRgba`, `thumbHashToAverageRgba`, `thumbHashToApproximateAspectRatio`, `thumbHashToDataUrl`, `encodeThumbHashBase64`, `decodeThumbHashBase64`).
- Added dual-transport HTTP client (`createDualTransportClient`, `DualTransportApiError`, `isDualTransportApiError`, `BinaryCodec`, `parseRetryAfterHeader`) and presigned direct-to-storage uploader (`uploadBlobToSlot`, `UploadSlotError`, `isUploadSlotError`, `PresignedUploadSlot`, `parseS3XmlError`).
- Added linear-time ReDoS-free inline Markdown tokenizer (`parseSafeMarkdown`), code-span-aware template variable & composer trigger engine (`extractTemplateVariables`, `interpolateTemplate`, `escapeTemplateMarkdownValue`, `findNextPillRange`, `findPreviousPillRange`, `resolvePillNavigationKey`, `findTriggerAtCaret`), monotonic timeline reconciler (`reconcileTimeline`), visibility/focus-gated dwell tracker (`createDwellTracker`), and zero-bloat ISO-3166-1 alpha-2 country helpers (`ISO_COUNTRY_CODES`, `isValidIsoCountryCode`, `getCountryName`, `listIsoCountries`).
- Added SSR-hydration-safe React 18/19 hooks `useSignedUrlCache`, `useLinkPreviewExtractor`, `useDwellReadObserver`, and `useReverseScrollAnchor` (`@abeta.dev/core/hooks`), plus linear-time `extractFirstSafeUrl` and shared `trimTrailingUrlPunctuation` URL helpers (`@abeta.dev/core`, `@abeta.dev/core/utils`).

## [0.35.0] - 2026-12-22

### Added
- Migrated pure universal zero-DOM validators (`isValidEmail`, `isValidPhone`, `validateRequired`, `validatePositiveNumber`, `validateDateRange`, `validateTimeRange`, `validatePassword`, `cleanPhoneNumber`, `validateEmail`, `validatePhone`, `validatePostalCode`, `validateTaxId`, `validateBankAccount`, `validateRoutingCode`, `validateUrl`, `ValidationResult`, `ValidationLanguage`, `ValidationOptions`) into `@abeta.dev/core` and `@abeta.dev/core/utils`.
- Added strict integer minor-unit parser `toMinorStrict` (`ToMinorStrictOptions`) and opt-in adaptive precision (`adaptivePrecision`, `minSignificantDigits`, `maxFractionDigits`) on `formatUnitCost` (`FormatUnitCostOptions`).
- Added recursive genuine Map traversal and configurable `invalidDateValue` (`null`, `""`, or `undefined`) to `normalizeDecodedDates`, `deadbandMs` jitter deadband + finite-delta overflow guards to `createServerClockOffsetTracker`, `safeImageUrl` (`SafeImageUrlOptions`) + `safeOAuthRedirectUrl` (`SafeOAuthRedirectUrlOptions`), and opt-in global window keyboard shortcuts (`listenOnWindow`, `searchInputRef`, `drawerOpen`, `onDrawerPrev`, `onDrawerNext`) on `useTableKeyboardNav`.
- Enhanced `createOfflineRetryQueue` and `useOfflineQueue` with opt-in inspectable `queued | sending | failed` FSM (`retainFailed`, `status`, `attempts`, `lastError`, `retryItem`, `discardItem`, `onItemFailed`), capped exponential backoff (`computeOfflineBackoffMs`, `baseBackoffMs`, `maxBackoffMs`, `nextRetryAt`, `getNextRetryAt`, automatic unmount-safe wake timer in `useOfflineQueue`), strictly-monotonic bounded in-flight discard tombstones (`maxTombstones`), and multi-scope isolation (`scope`, `clearScope`, `clearAll`, `listAll`).
- Added pure, zero-dependency, session-only binary retry registry `createEphemeralBlobRegistry` (`put`, `get`, `has`, `delete`, `clear`, `size`, `totalBytes`, `keys`) with bounded FIFO `maxEntries`, optional `maxTotalBytes` byte-budget eviction, and exception-isolated `onEvict` callbacks.

### Fixed
- Hardened `createChunkRecoveryHandler`, `importWithRetry`, and `lazyWithRetry` with default-on `navigator.onLine` offline guard (`checkOnline`, `isOnline`, `recoverOnOnline`), non-clobbering cross-reload `window.name` persistence + bounded in-memory fallback, re-entrancy / throwing-clock / throwing-reload / 32-bit `setTimeout` guards, stale-SPA MIME-type detection, and `hangOnReload` (default `true`).
- Fixed `useTableKeyboardNav` single-fire keyboard index transitions, guarded `useOfflineQueue` deletion against stale superseding settlements, and unified `useFocusTrap` ref-counted scroll-lock state on `globalThis[Symbol.for('@abeta.dev/core/focus-trap-state')]`.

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
