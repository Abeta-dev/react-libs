# `@abeta.dev/core`

Zero-bloat RSC/Node-safe utilities and SSR-hydration-safe React 18/19 hooks with zero Radix UI, icon, or chart dependencies.

## Installation

```bash
npm install @abeta.dev/core
```

- **Pure runtime dependencies:** `clsx`, `tailwind-merge` (zero Radix UI, zero Lucide, zero optional peers).
- **Optional peer dependency:** `react` (`^18.2.0 || ^19.0.0`, optional — not required for Node.js, Edge, or RSC utility usage).

## Subpaths & Runtime Boundaries

| Subpath | Runtime Tier | Directive | Contents |
| :--- | :--- | :--- | :--- |
| `@abeta.dev/core` | Universal / RSC / Node | None | `cn`, formatters, masking, `safeHttpUrl`, `safeAllowedHostUrl`, `safeImageUrl`, `safeOAuthRedirectUrl`, `escapeHtml`, CWE-1236 `buildCsv` / `buildTsv` / `downloadCsv` / `buildXlsxBlob`, `copyTextSafe`, bounded RFC 4180 `parseCsv`, BigInt `numericInput` (`parseNonNeg`, `formatScaled`, `syncRangeText`, `resolveSiblingBound`), multi-currency `money` (`minorFactor`, `toMinor`, `toMinorStrict`, `fromMinor`, `formatMinorCurrency`, `formatUnitCost` with opt-in `adaptivePrecision`), IANA `timezone` (`toISO`, `isoToDateInput`, `dateInputToEndOfDayISO`, `sameTimezone`, `utcHourLocal`), `createDebouncer` / `createDebouncedCallback`, `normalizeRagTone`, `evaluateExpiryItem`, HTTP helpers, `createOfflineRetryQueue`, `getPlatformInfo`, `printHtmlDocument`, SPA resilience (`isChunkLoadError`, `createChunkRecoveryHandler`, `importWithRetry`, `createVersionCacheEvictor`, `detectInAppWebView`, `buildAndroidIntentBreakoutUrl`, `normalizeDecodedDates` with Map traversal & `invalidDateValue`, `createServerClockOffsetTracker` with `deadbandMs`) |
| `@abeta.dev/core/utils` | Universal / RSC / Node | None | Drop-in RSC-safe utility alias matching `@abeta.dev/ui/utils` |
| `@abeta.dev/core/hooks` | React Client | `'use client'` | Hydration-safe `useLocalStorage`, `usePWAInstall`, `initPwaInstallCapture`, `usePlatform`, `useOfflineQueue`, `useFocusTrap` (ref-counted `lockBodyScroll` + hidden/inert filter), `useKeyedAsyncResource`, `useMutationAction`, `useClickBackpressure`, `useDebounce` (`immediateEmpty`), `useDebouncedCallback`, `useIsMobile`, `useLocalFirstStore`, `lazyWithRetry`, `useConnectionQuality` (`SSR_DEFAULT_CONNECTION_QUALITY`), `useTableKeyboardNav` (roving tabindex + optional global `listenOnWindow` shortcuts) |

## Usage

### Pure Server / RSC / Node Utilities

```ts
import {
  cn,
  safeHttpUrl,
  safeImageUrl,
  safeOAuthRedirectUrl,
  toMinorStrict,
  formatUnitCost,
  normalizeDecodedDates,
  createServerClockOffsetTracker,
  buildCsv,
  buildXlsxBlob,
} from "@abeta.dev/core";
```

### SSR-Hydration-Safe Hooks (React 18/19 + Vite SSR / Next.js)

```tsx
"use client";

import {
  initPwaInstallCapture,
  usePWAInstall,
  useLocalStorage,
  usePlatform,
  useOfflineQueue,
} from "@abeta.dev/core/hooks";

// Call once in your client entrypoint before hydrateRoot / createRoot:
initPwaInstallCapture();
```
