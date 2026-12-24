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
| `@abeta.dev/core` | Universal / RSC / Node | None | `cn`, formatters, masking, `safeHttpUrl`, `safeAllowedHostUrl`, `safeImageUrl`, `safeOAuthRedirectUrl` (`allowSubdomains` / `allowNonDefaultPort` — unreleased / next minor), `escapeHtml`, CWE-1236 `buildCsv` / `buildTsv` / `downloadCsv` / `buildXlsxBlob` (opt-in `quoteSignedNumbers`), `copyTextSafe`, bounded RFC 4180 `parseCsv`, BigInt `numericInput` (`parseNonNeg`, `formatScaled` with opt-in `allowNonInteger`, `syncRangeText`, `resolveSiblingBound`), multi-currency `money` (`minorFactor`, `toMinor`, `toMinorStrict`, `fromMinor`, `formatMinorCurrency`, `formatUnitCost` with opt-in `adaptivePrecision`), IANA `timezone` (`toISO`, `isoToDateInput`, `dateInputToEndOfDayISO`, `sameTimezone`, `utcHourLocal`), `createDebouncer` / `createDebouncedCallback`, `normalizeRagTone`, `evaluateExpiryItem`, HTTP helpers, `createOfflineRetryQueue` (FSM, backoff `computeOfflineBackoffMs`, discard tombstones, multi-scope), `createEphemeralBlobRegistry`, `getPlatformInfo`, `printHtmlDocument`, SPA resilience (`isChunkLoadError`, `createChunkRecoveryHandler`, `importWithRetry`, `createVersionCacheEvictor`, `parseCacheEpochHeader`, `createLiveCacheInvalidator`, `createApiVersionStore`, `createSignOutStateWiper`, `createScopedHeaderStore`, `detectInAppWebView`, `buildAndroidIntentBreakoutUrl`, `normalizeDecodedDates` with Map traversal, `invalidDateValue`, & opt-in `preserveCycles`, `createServerClockOffsetTracker` with `deadbandMs`), `createDualTransportClient`, `DualTransportApiError`, `parseRetryAfterHeader`, `uploadBlobToSlot`, `UploadSlotError`, `parseS3XmlError`, `parseSafeMarkdown`, template engine & composer navigation (`extractTemplateVariables`, `interpolateTemplate`, `findNextPillRange`, `findPreviousPillRange`, `resolvePillNavigationKey`, `findTriggerAtCaret`), `reconcileTimeline`, `createDwellTracker`, ISO-3166 countries (`ISO_COUNTRY_CODES`, `EXTENDED_ISO_COUNTRY_CODES`, `IsoCountryOptions` with `includeKosovo`, `isValidIsoCountryCode`, `getCountryName`, `listIsoCountries`), and `extractFirstSafeUrl` |
| `@abeta.dev/core/utils` | Universal / RSC / Node | None | Drop-in RSC-safe utility alias matching `@abeta.dev/ui/utils` (includes `createOfflineRetryQueue`, `computeOfflineBackoffMs`, `createEphemeralBlobRegistry`, `parseCacheEpochHeader`, `createLiveCacheInvalidator`, `createApiVersionStore`, `createSignOutStateWiper`, `createScopedHeaderStore`, `createDualTransportClient`, `uploadBlobToSlot`, `parseSafeMarkdown`, `extractTemplateVariables`, `interpolateTemplate`, `reconcileTimeline`, `createDwellTracker`, `ISO_COUNTRY_CODES`, `EXTENDED_ISO_COUNTRY_CODES`, and `extractFirstSafeUrl`) |
| `@abeta.dev/core/media` | Universal / RSC / Node / Worker | None | Zero-dep EXIF/GPS-stripping canvas image compressor (`readJpegExifOrientation`, `shouldFallbackWebpToPng`, `computeTargetDimensions`, `getExifOrientationTransform`, `compressImageBlob`, `createImageCompressWorkerHandler` with fail-closed SVG/XML rejection & pre-decode image-bomb DoS caps) and compact ThumbHash codec (`rgbaToThumbHash`, `thumbHashToRgba`, `thumbHashToAverageRgba`, `thumbHashToApproximateAspectRatio`, `thumbHashToDataUrl`, `encodeThumbHashBase64`, `decodeThumbHashBase64`) |
| `@abeta.dev/core/vite` | Universal / RSC / Node | None | Zero-dependency Vite 5/6/7/8 plugin and warning-filter helpers (`abetaVitePlugin`, `createUseClientOnWarn`, `createUseClientOnLog`, `isUseClientDirectiveWarning`) that silence benign React client-boundary `MODULE_LEVEL_DIRECTIVE` bundler warnings across Rollup (`build.rollupOptions.onwarn`) and Vite 8 Rolldown (`build.rolldownOptions.onLog`) while chaining existing handlers |
| `@abeta.dev/core/hooks` | React Client | `'use client'` | Hydration-safe `useLocalStorage`, `usePWAInstall`, `initPwaInstallCapture`, `usePlatform`, `useOfflineQueue` (opt-in `retainFailed` FSM, scheduled exponential backoff timer, in-flight discard tombstones, `retryItem`/`discardItem`, and `scope`/`clearScope`/`clearAll`), `useFocusTrap` (ref-counted `lockBodyScroll` + hidden/inert filter), `useKeyedAsyncResource`, `useMutationAction`, `useClickBackpressure`, `useDebounce` (`immediateEmpty`), `useDebouncedCallback`, `useIsMobile`, `useLocalFirstStore`, `lazyWithRetry`, `useConnectionQuality` (`SSR_DEFAULT_CONNECTION_QUALITY`), `useTableKeyboardNav` (roving tabindex + optional global `listenOnWindow` shortcuts; `initialIndex: -1` & `onSelect` — unreleased / next minor), `useSignedUrlCache`, `useLinkPreviewExtractor`, `useDwellReadObserver`, `useReverseScrollAnchor` |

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

### Live Cache-Epoch Invalidation, API Version Tracking, Sign-Out Wiping & Scoped Request Headers

```ts
import {
  createVersionCacheEvictor,
  createLiveCacheInvalidator,
  createApiVersionStore,
  createSignOutStateWiper,
  createScopedHeaderStore,
} from "@abeta.dev/core/utils";

const evictor = createVersionCacheEvictor({
  appVersion: "1.0.0",
  cachePrefixes: ["app-api-"],
});

const invalidator = createLiveCacheInvalidator({
  currentVersion: "1.0.0",
  evictor,
  onInvalidate: ({ reason, next }) => {
    console.info("cache invalidated:", reason, next);
  },
});
invalidator.startDeployPoll();

const apiVersion = createApiVersionStore({ expectedVersion: "1.0.0" });
const workspaceHeader = createScopedHeaderStore({
  headerName: "X-Workspace-Id",
  storage: typeof localStorage !== "undefined" ? localStorage : null,
});

const signOutWiper = createSignOutStateWiper({
  localStorage: { prefixes: ["app.user."] },
  sessionStorage: { prefixes: ["app."], preserveKeys: ["abeta:chunk-recovery-ts"] },
  indexedDBDatabases: ["app.outbox.v1"],
  cachePrefixes: ["app-api-"],
  onClear: [() => workspaceHeader.clear(), () => invalidator.resetUserEpoch()],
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

### Dual-Transport JSON / Binary HTTP Client & Presigned Slot Uploads

```ts
import {
  createDualTransportClient,
  createServerClockOffsetTracker,
  uploadBlobToSlot,
} from "@abeta.dev/core/utils";

const clockSkew = createServerClockOffsetTracker();
const api = createDualTransportClient({
  baseUrl: "https://api.example.com",
  clockSkewTracker: clockSkew,
  timeoutMs: 15_000,
  // Optional zero-dependency binary codec injection (e.g. MessagePack or CBOR):
  // binaryCodec: { mediaType: "application/msgpack", encode, decode },
});

const slot = await api.post<{ method: "PUT"; url: string; headers?: Record<string, string> }>(
  "/v1/uploads",
  { contentType: "image/webp" }
);

await uploadBlobToSlot(slot, fileBlob, {
  timeoutMs: 30_000,
  onProgress: (loaded, total) => {
    // Report monotonic upload byte progress cleanly
  },
});
```

### Vite 5/6/7/8 Bundler Directive Warning Filter

```ts
import { defineConfig } from "vite";
import {
  abetaVitePlugin,
  createUseClientOnLog,
  createUseClientOnWarn,
  isUseClientDirectiveWarning,
} from "@abeta.dev/core/vite";

// Recommended: drop-in `enforce: "post"` plugin auto-detecting Vite 8 Rolldown vs Vite 5/6/7 Rollup
export default defineConfig({
  plugins: [abetaVitePlugin()],
});

// Or compose manually with an existing bundler handler:
// - Vite 5/6/7 (Rollup): `build.rollupOptions.onwarn = createUseClientOnWarn(previousOnWarn)`
// - Vite 8 (Rolldown):   `build.rolldownOptions.onLog = createUseClientOnLog(previousOnLog)`
// - Custom predicate:    `if (isUseClientDirectiveWarning(log)) return;`
```
