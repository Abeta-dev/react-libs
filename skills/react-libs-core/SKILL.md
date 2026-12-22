---
name: react-libs-core
description: Implementation guide for @abeta.dev/core (v0.35.0) — zero-Radix, zero-Lucide, zero-optional-peer pure RSC utilities (. and ./utils, incl. SPA chunk recovery, version cache eviction, in-app WebView/Android intent breakout, date normalization, HTTP clock skew) and SSR-hydration-safe React 18/19 hooks (./hooks, incl. lazyWithRetry, useConnectionQuality, useTableKeyboardNav, useLocalStorage, usePWAInstall + initPwaInstallCapture, usePlatform, useOfflineQueue, useFocusTrap).
---

# `@abeta.dev/core` Skill (`v0.35.0`)

## Installation

```bash
npm install @abeta.dev/core
```

## Entrypoints & RSC Boundaries

| Subpath | Directive | Contents |
| :--- | :--- | :--- |
| `@abeta.dev/core` & `@abeta.dev/core/utils` | **RSC / Server-Safe (Zero React, Zero DOM)** | `cn`, formatters, masking, universal validators (`isValidEmail`, `isValidPhone`, `validateRequired`, `validatePositiveNumber`, `validateDateRange`, `validateTimeRange`, `validatePassword`, `cleanPhoneNumber`, `ValidationResult`, `ValidationLanguage`), `safeHttpUrl`, `safeAllowedHostUrl`, `safeImageUrl`, `safeOAuthRedirectUrl`, `escapeHtml`, `sanitizeSpreadsheetValue`, `csvSafeCell`, `buildCsv`, `sanitizeTsvCell`, `buildTsv`, `downloadCsv`, `copyTextSafe`, `parseCsv`, `normalizeCsvHeader`, BigInt `parseNonNeg` / `formatScaled` / `syncRangeText` / `resolveSiblingBound`, multi-currency `minorFactor` / `toMinor` / `toMinorStrict` / `fromMinor` / `formatMinorCurrency` / `formatUnitCost` (with opt-in `adaptivePrecision`), IANA TZ `toISO` / `isoToDateInput` / `dateInputToEndOfDayISO` / `sameTimezone` / `utcHourLocal`, `createDebouncer` / `createDebouncedCallback`, `normalizeRagTone`, `evaluateExpiryItem`, zero-dep `buildXlsxBlob` / `buildXlsxBytes`, `extractErrorMessage`, `buildQueryString`, `parseContentDispositionFilename`, `createOfflineRetryQueue` (opt-in `retainFailed` FSM, `computeOfflineBackoffMs`, discard tombstones, multi-scope `clearScope`/`clearAll`/`listAll`), `createEphemeralBlobRegistry`, `classifyHttpRetryStatus`, `printHtmlDocument` / `buildPrintDocumentHtml`, SPA resilience `isChunkLoadError` / `createChunkRecoveryHandler` / `importWithRetry`, `createVersionCacheEvictor`, `parseCacheEpochHeader` / `createLiveCacheInvalidator`, `createApiVersionStore`, `createSignOutStateWiper`, `createScopedHeaderStore`, `detectInAppWebView` (with `standalone` iOS PWA exclusion) / `buildAndroidIntentBreakoutUrl` / `isSafeAndroidIntentBreakoutUrl` / `externalLinkProps` / `openUrlSameView` / `getExternalBrowserHandoffUrl` / `openExternalBrowserHandoff` / `externalBrowserHandoffLinkProps` (fail-closed HTTPS-only & `allowedHosts: []`), `normalizeDecodedDates` (recursive Map traversal & `invalidDateValue`), `createServerClockOffsetTracker` (`deadbandMs`), `createDualTransportClient` / `DualTransportApiError` / `parseRetryAfterHeader`, `uploadBlobToSlot` / `UploadSlotError` / `parseS3XmlError` |
| `@abeta.dev/core/media` | **RSC / Server & Worker-Safe (Zero Dependencies)** | EXIF/GPS-stripping canvas image compressor (`readJpegExifOrientation`, `shouldFallbackWebpToPng`, `computeTargetDimensions`, `getExifOrientationTransform`, `compressImageBlob`, `createImageCompressWorkerHandler`, `DEFAULT_MAX_INPUT_DIMENSION`, `DEFAULT_MAX_INPUT_PIXELS` with fail-closed SVG/XML rejection & pre-decode image-bomb DoS caps) and compact ~28-byte ThumbHash codec (`rgbaToThumbHash`, `thumbHashToRgba`, `thumbHashToAverageRgba`, `thumbHashToApproximateAspectRatio`, `thumbHashToDataUrl` pure PNG data URL encoder without canvas, `encodeThumbHashBase64`, `decodeThumbHashBase64`) |
| `@abeta.dev/core/hooks` | `'use client'` | SSR-hydration-safe React 18/19 hooks (`useLocalStorage`, `usePWAInstall`, `initPwaInstallCapture`, `usePlatform`, `SSR_DEFAULT_PLATFORM_INFO`, `useOfflineQueue` with opt-in `retainFailed` FSM, exponential backoff wake timer, in-flight discard tombstones, `retryItem`/`discardItem`, `scope`/`clearScope`/`clearAll`, and version-guarded superseding deletes, `useKeyedAsyncResource`, `useMutationAction`, `useFocusTrap` with cross-bundle `globalThis` ref-counted `lockBodyScroll`, `useClickBackpressure`, `useDebounce` with `immediateEmpty`, `useDebouncedCallback`, `useIsMobile`, `lazyWithRetry`, `useConnectionQuality`, `SSR_DEFAULT_CONNECTION_QUALITY`, `useTableKeyboardNav` with single-fire transitions and optional global `listenOnWindow` shortcuts) with zero Radix UI, Recharts, or Lucide bloat |

## SSR Hydration & Early PWA Capture Patterns

- **Pre-mount PWA capture**: Call `initPwaInstallCapture()` once in your client entry module (`src/main.tsx`) before React mounts so early `beforeinstallprompt` events are buffered and consumed by `usePWAInstall()`.
- **Zero `hydrateRoot` mismatches**: `useLocalStorage`, `usePWAInstall`, `usePlatform`, and `useOfflineQueue` return deterministic server-matching initial snapshots and sync browser state inside post-mount `useEffect` hooks.
- **Backward-compatible UI facade**: `@abeta.dev/ui/utils` and `@abeta.dev/ui/hooks` transparently re-export `@abeta.dev/core/utils` and `@abeta.dev/core/hooks`.
