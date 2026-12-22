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
| `@abeta.dev/core` | Universal / RSC / Node | None | `cn`, formatters, masking, `safeHttpUrl`, `safeAllowedHostUrl`, `escapeHtml`, CWE-1236 `buildCsv` / `buildTsv` / `downloadCsv` / `buildXlsxBlob`, `copyTextSafe`, bounded RFC 4180 `parseCsv`, BigInt `numericInput` (`parseNonNeg`, `formatScaled`, `syncRangeText`, `resolveSiblingBound`), multi-currency `money` (`minorFactor`, `toMinor`, `fromMinor`, `formatMinorCurrency`, `formatUnitCost`), IANA `timezone` (`toISO`, `isoToDateInput`, `dateInputToEndOfDayISO`, `sameTimezone`, `utcHourLocal`), `createDebouncer` / `createDebouncedCallback`, `normalizeRagTone`, `evaluateExpiryItem`, HTTP helpers, `createOfflineRetryQueue` (FSM, backoff `computeOfflineBackoffMs`, discard tombstones, multi-scope), `createEphemeralBlobRegistry`, `getPlatformInfo`, `printHtmlDocument`, SPA resilience (`isChunkLoadError`, `createChunkRecoveryHandler`, `importWithRetry`, `createVersionCacheEvictor`, `detectInAppWebView`, `buildAndroidIntentBreakoutUrl`, `normalizeDecodedDates`, `createServerClockOffsetTracker`) |
| `@abeta.dev/core/utils` | Universal / RSC / Node | None | Drop-in RSC-safe utility alias matching `@abeta.dev/ui/utils` (includes `createOfflineRetryQueue`, `computeOfflineBackoffMs`, and `createEphemeralBlobRegistry`) |
| `@abeta.dev/core/hooks` | React Client | `'use client'` | Hydration-safe `useLocalStorage`, `usePWAInstall`, `initPwaInstallCapture`, `usePlatform`, `useOfflineQueue` (opt-in `retainFailed` FSM, scheduled exponential backoff timer, in-flight discard tombstones, `retryItem`/`discardItem`, and `scope`/`clearScope`/`clearAll`), `useFocusTrap` (ref-counted `lockBodyScroll` + hidden/inert filter), `useKeyedAsyncResource`, `useMutationAction`, `useClickBackpressure`, `useDebounce` (`immediateEmpty`), `useDebouncedCallback`, `useIsMobile`, `useLocalFirstStore`, `lazyWithRetry`, `useConnectionQuality` (`SSR_DEFAULT_CONNECTION_QUALITY`), `useTableKeyboardNav` |

## Usage

### Pure Server / RSC / Node Utilities

```ts
import {
  cn,
  safeHttpUrl,
  buildCsv,
  buildXlsxBlob,
  createOfflineRetryQueue,
  createEphemeralBlobRegistry,
} from "@abeta.dev/core";

const blobs = createEphemeralBlobRegistry<File>({ maxEntries: 25, maxTotalBytes: 25 * 1024 * 1024 });
const queue = createOfflineRetryQueue<{ filename: string }>({
  storageKey: "app_uploads",
  retainFailed: true,
  baseBackoffMs: 1000,
  maxBackoffMs: 30_000,
  scope: "tenant-1",
});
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

// Inspectable offline queue with backoff, discard tombstones, and multi-tenant scoping:
// const { queue, pendingCount, failedCount, retryItem, discardItem, clearScope, clearAll } =
//   useOfflineQueue({ retainFailed: true, baseBackoffMs: 1000, maxBackoffMs: 30_000, scope: tenantId, syncHandler });
```
