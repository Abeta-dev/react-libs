---
name: react-libs-core
description: Implementation guide for @abeta.dev/core (v0.29.0) — zero-Radix, zero-Lucide, zero-optional-peer pure RSC utilities (. and ./utils) and SSR-hydration-safe React 18/19 hooks (./hooks) including useLocalStorage, usePWAInstall + initPwaInstallCapture, usePlatform, useOfflineQueue, useKeyedAsyncResource, useMutationAction, and useFocusTrap.
---

# `@abeta.dev/core` Skill (`v0.29.0`)

## Installation

```bash
npm install @abeta.dev/core
```

## Entrypoints & RSC Boundaries

| Subpath | Directive | Contents |
| :--- | :--- | :--- |
| `@abeta.dev/core` & `@abeta.dev/core/utils` | **RSC / Server-Safe (Zero React, Zero DOM)** | `cn`, formatters, masking, `safeHttpUrl`, `safeAllowedHostUrl`, `escapeHtml`, `sanitizeSpreadsheetValue`, `csvSafeCell`, `buildCsv`, `sanitizeTsvCell`, `buildTsv`, `downloadCsv`, `copyTextSafe`, `parseCsv`, `normalizeCsvHeader`, BigInt `parseNonNeg` / `formatScaled` / `syncRangeText` / `resolveSiblingBound`, multi-currency `minorFactor` / `toMinor` / `fromMinor` / `formatMinorCurrency` / `formatUnitCost`, IANA TZ `toISO` / `isoToDateInput` / `dateInputToEndOfDayISO` / `sameTimezone` / `utcHourLocal`, `createDebouncer` / `createDebouncedCallback`, `normalizeRagTone`, `evaluateExpiryItem`, zero-dep `buildXlsxBlob` / `buildXlsxBytes`, `extractErrorMessage`, `buildQueryString`, `parseContentDispositionFilename`, `createOfflineRetryQueue`, `classifyHttpRetryStatus`, `printHtmlDocument` / `buildPrintDocumentHtml` |
| `@abeta.dev/core/hooks` | `'use client'` | SSR-hydration-safe React 18/19 hooks (`useLocalStorage`, `usePWAInstall`, `initPwaInstallCapture`, `usePlatform`, `SSR_DEFAULT_PLATFORM_INFO`, `useOfflineQueue`, `useKeyedAsyncResource`, `useMutationAction`, `useFocusTrap` with ref-counted `lockBodyScroll`, `useClickBackpressure`, `useDebounce` with `immediateEmpty`, `useDebouncedCallback`, `useIsMobile`) with zero Radix UI, Recharts, or Lucide bloat |

## SSR Hydration & Early PWA Capture Patterns

- **Pre-mount PWA capture**: Call `initPwaInstallCapture()` once in your client entry module (`src/main.tsx`) before React mounts so early `beforeinstallprompt` events are buffered and consumed by `usePWAInstall()`.
- **Zero `hydrateRoot` mismatches**: `useLocalStorage`, `usePWAInstall`, `usePlatform`, and `useOfflineQueue` return deterministic server-matching initial snapshots and sync browser state inside post-mount `useEffect` hooks.
- **Backward-compatible UI facade**: `@abeta.dev/ui/utils` and `@abeta.dev/ui/hooks` transparently re-export `@abeta.dev/core/utils` and `@abeta.dev/core/hooks`.
