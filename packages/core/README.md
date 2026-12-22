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
| `@abeta.dev/core` | Universal / RSC / Node | None | `cn`, formatters, masking, `safeHttpUrl`, `safeAllowedHostUrl`, `escapeHtml`, CWE-1236 `buildCsv` / `buildTsv` / `downloadCsv` / `buildXlsxBlob`, `copyTextSafe`, bounded RFC 4180 `parseCsv`, BigInt `numericInput` (`parseNonNeg`, `formatScaled`, `syncRangeText`, `resolveSiblingBound`), multi-currency `money` (`minorFactor`, `toMinor`, `fromMinor`, `formatMinorCurrency`, `formatUnitCost`), IANA `timezone` (`toISO`, `isoToDateInput`, `dateInputToEndOfDayISO`, `sameTimezone`, `utcHourLocal`), `createDebouncer` / `createDebouncedCallback`, `normalizeRagTone`, `evaluateExpiryItem`, HTTP helpers, `createOfflineRetryQueue`, `getPlatformInfo`, `printHtmlDocument`, SPA resilience (`isChunkLoadError`, `createChunkRecoveryHandler`, `importWithRetry`, `createVersionCacheEvictor`, `detectInAppWebView`, `buildAndroidIntentBreakoutUrl`, `normalizeDecodedDates`, `createServerClockOffsetTracker`) |
| `@abeta.dev/core/utils` | Universal / RSC / Node | None | Drop-in RSC-safe utility alias matching `@abeta.dev/ui/utils` |
| `@abeta.dev/core/hooks` | React Client | `'use client'` | Hydration-safe `useLocalStorage`, `usePWAInstall`, `initPwaInstallCapture`, `usePlatform`, `useOfflineQueue`, `useFocusTrap` (ref-counted `lockBodyScroll` + hidden/inert filter), `useKeyedAsyncResource`, `useMutationAction`, `useClickBackpressure`, `useDebounce` (`immediateEmpty`), `useDebouncedCallback`, `useIsMobile`, `useLocalFirstStore`, `lazyWithRetry`, `useConnectionQuality` (`SSR_DEFAULT_CONNECTION_QUALITY`), `useTableKeyboardNav` |
| `@abeta.dev/core/media` | Universal / RSC / Node / Worker | None | Zero-dep EXIF/GPS-stripping canvas image compressor (`readJpegExifOrientation`, `shouldFallbackWebpToPng`, `computeTargetDimensions`, `getExifOrientationTransform`, `compressImageBlob`, `createImageCompressWorkerHandler`) and compact ThumbHash codec (`rgbaToThumbHash`, `thumbHashToRgba`, `thumbHashToAverageRgba`, `thumbHashToApproximateAspectRatio`, `thumbHashToDataUrl`, `encodeThumbHashBase64`, `decodeThumbHashBase64`) |

## Usage

### Pure Server / RSC / Node Utilities

```ts
import { cn, safeHttpUrl, buildCsv, buildXlsxBlob } from "@abeta.dev/core";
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

### SPA Chunk-Load Recovery & Resilient Lazy Routes

```tsx
"use client";

import { createChunkRecoveryHandler, importWithRetry } from "@abeta.dev/core/utils";
import { lazyWithRetry } from "@abeta.dev/core/hooks";

// Share one recovery handler across global listeners and lazy routes:
// - Skips reload while `navigator.onLine === false` (`reason: "offline"`, opt out via `checkOnline: false`)
//   and auto-recovers once `"online"` fires (opt out via `recoverOnOnline: false`)
// - Falls back to bounded cross-reload `window.name` persistence (non-clobbering, fail-closed if occupied
//   on default `location.reload()`) and a bounded in-memory map when `sessionStorage` throws or is unavailable
const recoveryHandler = createChunkRecoveryHandler({ cooldownMs: 30_000 });
const detach = recoveryHandler.attachWindowListeners();

// Keeps React Suspense fallbacks mounted while browser navigation reloads (`hangOnReload: true` by default).
// Set `hangOnReload: false` to rethrow immediately after triggering reload (e.g. in unit tests).
const SettingsRoute = lazyWithRetry(() => import("./routes/settings"), {
  retries: 2,
  recoveryHandler,
});

// Or wrap arbitrary dynamic imports directly:
const mod = await importWithRetry(() => import("./heavy-module"), {
  recoveryHandler,
});
```

### EXIF-Stripping Image Compression & ThumbHash Placeholders

```ts
import {
  compressImageBlob,
  decodeThumbHashBase64,
  thumbHashToDataUrl,
} from "@abeta.dev/core/media";

// Strips EXIF/GPS via clean canvas redraw, guards Safari WebP fallback, and samples a ~28B ThumbHash:
const compressed = await compressImageBlob(file, {
  maxDimension: 1920,
  quality: 0.82,
  outputType: "image/webp",
  generateThumbHash: true,
});

// Pure PNG data URL works in SSR, Node, Edge, and browsers with zero canvas required:
const placeholderUrl = compressed.thumbHash
  ? thumbHashToDataUrl(decodeThumbHashBase64(compressed.thumbHash))
  : undefined;
```

```ts
// 3-line Web Worker file (compress.worker.ts):
import { createImageCompressWorkerHandler } from "@abeta.dev/core/media";
self.onmessage = createImageCompressWorkerHandler({ defaultOptions: { maxDimension: 1920 } });
```
