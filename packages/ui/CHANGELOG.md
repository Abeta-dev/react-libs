# Changelog

All notable changes to `@abeta.dev/ui` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this package adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.43.0] - 2026-12-29

### Fixed
- `PipelineKanban` cards are buttons (`role="button"`, focusable, Enter and Space) only when `onCardClick` is passed; otherwise they are plain content and stay out of the tab order.
- `PipelineKanban` accessibility and theming: the Add button is 44×44px below `sm` and 32×32px from `sm` up (was 22×22px); the empty-state and subtitle text use `text-muted-foreground` instead of `text-slate-400`/`text-slate-500`; the card title is a paragraph, not an `<h5>` inside `role="button"`; colours use theme tokens (`border`, `card`, `muted`, `secondary`, `abeta-accent-hover`, `primary`, and `success`/`warning`/`destructive`/`info` for the emerald/amber/rose/indigo tones; `purple` keeps its Tailwind hue because there is no matching token); focus rings use a transparent outline so they stay visible in forced-colors mode. Optional props and fields accept an explicit `undefined` under `exactOptionalPropertyTypes`.

### Changed
- Internal `@abeta.dev/core` peer range is capped at the next 0.x minor (`>=0.43.0 <0.44.0` for `0.43.0`, because any 0.x minor may break).

## [0.42.0] - 2026-12-28

### Security
- Sanitized string `file` URLs in `ImageViewer` before rendering `<img src>` or the Download `<a href>` (via `safeImageUrl`, permitting same-origin relative, same-origin `blob:`, and base64 raster `data:image/...` URLs while blocking `javascript:`, `vbscript:`, SVG/`data:`, protocol-relative `//host`, credentials, backslashes, and control characters with an `"Unsupported image URL."` state).

### Fixed
- Updated `ProofOfWorkCertificate` so it defaults `verified` to `false` (showing `"Not independently verified"` instead of an unverified green check and `"Verifiable Credential"` header, and `"—"` for a missing issue date); added `verified` and `verifiedLabel` props.
- Made the `@abeta.dev/ui` root barrel tree-shakeable via build-time `/* @__PURE__ */` annotations and `Object.assign(..., { displayName })` folding (reducing single-component imports such as `Button` from ~255 KB to ~8 KB minified, guarded by `npm run check:size`).
- Raised the `@abeta.dev/core` peer dependency floor to `>=0.42.0 <1.0.0`.

## [0.41.0] - 2026-12-24

### Changed
- Lockstep `0.41.0` minor release alignment for the `@abeta.dev/*` ecosystem alongside `@abeta.dev/analytics` GA4 Consent Mode v2 & `FirebaseAnalyticsAdapter`, `@abeta.dev/push/sw` FCM envelope parity, and `@abeta.dev/core` hooks/utilities hardening.

## [0.40.0] - 2026-12-24

### Added
- **`DataSheet` (`@abeta.dev/ui/data-sheet`):** Added `"accent"` row tone support (`DataSheetRowTone`, `SheetGrid`) with non-color border and screen-reader cues, plus independent optional `enableCopy?: boolean` (defaults to `enableExport`) and `enableDensityToggle?: boolean` (defaults to `true`) toolbar toggles on `DataSheet` and `SheetToolbar`.
- **`ChipGroup` (`@abeta.dev/ui/chip`):** Added optional `legendNode` and `srOnlyLegend` props (`ChipGroupProps`) and avoided nesting `<legend>` inside `<legend>` when a native `<legend>` element is passed via `legend`.
- **`InfoTip` (`@abeta.dev/ui/info-tip`):** Added optional `portal?: boolean` (default `false`) with fixed viewport positioning, automatic edge flipping, `ResizeObserver` / `content` re-measurement, and passive rAF-coalesced `scroll`/`resize` tracking to prevent clipping inside scrolling `<Sheet>` / `overflow-y-auto` ancestors.
- **`Card` (`@abeta.dev/ui/card`):** Added optional semantic landmark `as?: "div" | "section" | "article" | "aside" | "main" | "header" | "footer"` (default `"div"`) on `Card` (`CardElement`, `CardProps`, `CardComponent`) and `StandardCard` (`StandardCardComponent`).
- **`PdfCanvasViewer` & `PdfViewer` (`@abeta.dev/ui/pdf-canvas`, `@abeta.dev/ui/pdf`):** Added optional `isLoadingEngine?: boolean` (default `false`) so dynamic `pdfjs-dist` imports render `PdfLoadingState` instead of flashing the not-configured error state.

### Fixed
- **`DataSheet` (`@abeta.dev/ui/data-sheet`):** Added `isolate` stacking context on `SheetGrid` (`[data-slot="sheet-grid-scroll"]`) so sticky sheet headers and pinned cells stay contained inside the grid; scoped pinned header/body/footer/skeleton cell offsets via `--sheet-pin` + `sm:start-(--sheet-pin)` so `position: relative` headers and pinned cells never shift horizontally below `sm:` on mobile (`390×844`) viewports; made `SheetToolbar` column visibility popover mobile- and RTL-safe (`relative` toolbar, `static sm:relative` trigger wrapper, `end-3 sm:end-0 max-w-[calc(100vw-2rem)]`); omitted the visual `SheetToolbar` wrapper (keeping the `sr-only` live region mounted) when all toolbar controls are disabled; exposed `aria-pressed` and the visible density name on the density toggle button (WCAG 2.5.3); simplified `hasTopErrorState`; updated `compareSortValues` to treat empty and whitespace-only strings as missing consistently with `null`/`undefined`/`NaN` and handle equal infinite values cleanly; and improved WCAG 2.5.3 Label-in-Name, whitespace trimming, and unedited blur no-op handling on `EditableUrlCell` and `EditableMediaUrlCell`.
- **`CountdownUndoToast`, `Toast` & `ProofOfWorkCertificate`:** Fixed mobile `min-w-0` flex truncation, focus-disable deadlock recovery after failed async undo, 32-bit timer clamping, `motion-reduce:animate-none` spinner, and trimmed labels in `CountdownUndoToast` (plus `min-w-0` flex protection in `Toast`), and upgraded `ProofOfWorkCertificate` to semantic design tokens, `copyTextSafe`, and mount-guarded async clipboard/share handling.
- **`InfoTip` (`@abeta.dev/ui/info-tip`):** Gated dismissal and `useTipPointerGuard` on `tipVisible` and `shouldPortal` (fixing portaled `defaultOpen` and live `portal` toggles); listened for `Escape` on `window` capture with `stopImmediatePropagation()` and separate-modal pass-through (coordinating cleanly with `useFocusTrap`); widened hover bridges to `12px` (`h-3`/`w-3`, WCAG 1.4.13); added pre-layout `visibility: hidden` to eliminate `(0, 0)` flash; dismissed portaled tips when triggers scroll out of the viewport; removed redundant bubble `onBlur`; and checked `ownerDocument?.defaultView?.Node`.
- **`StandardCard` (`@abeta.dev/ui/card`):** Mirrored `CardComponent` with polymorphic `StandardCardComponent` so non-div landmark refs (e.g. `<StandardCard as="section" ref={sectionRef} />`) typecheck without casts.
- **`Input` (`@abeta.dev/ui/input`):** Normalized empty, whitespace-only, boolean, and recursive array `unitPrefix`/`unitSuffix` values so empty adornments render a bare `<input>`, and added `has-[:read-only]:focus-within:ring-0` on adorned wrappers.
- **`PdfCanvasViewer` & `PdfViewer` (`@abeta.dev/ui/pdf-canvas`, `@abeta.dev/ui/pdf`):** Prevented `PdfViewer` from mutating `react-pdf`'s global singleton `workerSrc` while `isLoadingEngine` is `true` without `pdfjsLib`, validated `isSafePdfUrl` upfront before showing `isLoadingEngine` loading state, and clamped non-finite / non-positive scales in `roundZoomScale`.
- **WCAG 2.2 Forced-Colors Focus Outlines:** Replaced bare `focus-visible:outline-none` / `focus:outline-none` / `outline-none` with `focus-visible:outline-2 focus-visible:outline-transparent` across `Button`, `Badge` (`focus-visible:ring-2`), `Chip`, `Switch`, `InfoTip`, `Input`, `Textarea`, `AccessibleTabBar`, `SheetToolbar` search & reset buttons, and PDF toolbar/pagination controls, while keeping `outline-none` on `RangeSlider`'s hidden `<input type="range">` so only the visible thumbs render forced-colors outlines (`outline-offset-2`).

## [0.39.1] - 2026-12-24

### Fixed
- Eliminated React 19 hydration mismatches in `SidebarProvider` (`@abeta.dev/ui/sidebar`) by initializing strictly from `defaultOpen` and syncing `document.cookie` post-hydration in `useEffect`; added RFC 6265bis (`__Host-`, `__Secure-`) prefix validation with null-safe dev warning, fail-closed invalid-config skip, and `exactOptionalPropertyTypes: true`-compatible `| undefined` on `defaultOpen`/`open`/`onOpenChange`.
- Adopted `Symbol.for(...)` shared contexts (`getSharedContext`) across `SidebarProvider`, `ToastProvider`, and `TooltipProvider` to prevent split contexts across bundler boundaries, hardened `isLocalHttpDevOrigin()` hostname type check in `pdf-viewer-actions.ts`, and refined `base-ui-dismiss.ts`.

## [0.39.0] - 2026-12-24

### Added
- Achieved **100% leaf export parity** (`132` standalone per-leaf micro-bundles under isolated `dist/leaves/<leaf>/` directories, `99` zero-dependency leaf subpaths, `21` `@base-ui/react`-only leaves, `142` total exports) so no consumer ever has to import the `@abeta.dev/ui` root barrel:
  - Added all 8 remaining Base UI overlay leaves (`./alert-dialog`, `./context-menu`, `./dropdown-menu`, `./hover-card`, `./menubar`, `./navigation-menu`, `./scroll-area`, `./sidebar`) plus 7 Base UI composite leaves (`./confirm-dialog`, `./create-entity-panel`, `./diagnostic-quiz`, `./filter-select`, `./language-toggle`, `./persona-dropdown`, `./role-empty-state`), each depending strictly on `@base-ui/react` with zero `sonner`, `input-otp`, or `react-resizable-panels` leakage.
  - Added isolated single-peer widget leaves `./input-otp` (`input-otp`), `./resizable` (`react-resizable-panels`), and `./sonner` (`sonner`, adding drop-in `SonnerToaster`, `Sonner`, and `SonnerToasterProps` aliases).
  - Added 40 zero-dependency UI component leaves (`./active-filter-badge`, `./alert`, `./amount-summary-card`, `./banner`, `./bilingual-tooltip`, `./detail-grid`, `./empty`, `./file-upload`, `./image-viewer`, `./info-list`, `./kbd`, `./kpi-card`, `./line-items-card`, `./loading-state`, `./metric-ticker`, `./multi-select`, `./onboarding-notice`, `./onboarding-panel`, `./page-header`, `./pagination`, `./payment-ledger`, `./progress-ring`, `./quota-card`, `./reaction-bar`, `./search-field`, `./skill-tag-cloud`, `./spinner`, `./status-badge`, `./stepper`, `./timeline`, `./toaster`, `./typography`, `./workspace-banner`, `./checkpoint-runner`, `./match-score-gauge`, `./pipeline-kanban`, `./proof-of-work-card`, `./proof-of-work-certificate`, `./radar-sweep`, `./salary-range-display`), expanding zero-dependency subpaths from 59 to 99.
- Added optional RFC 6265 validated `cookieName` and `cookiePath` props on `SidebarProvider` (`@abeta.dev/ui/sidebar`, with automatic HTTPS `; Secure`, `__Host-`/`__Secure-` guards, sandboxed `SecurityError` handling, and React 19 StrictMode-pure updates) for same-origin public/internal dual-portal isolation.
- Allowed loopback Vite dev PDF worker URLs (`http://localhost`, `127.0.0.1`, `[::1]`) with pre-trim control-char and triple-slash rejection in `isSafePdfWorkerSrc` (`./pdf` and `./pdf-canvas`).

## [0.38.0] - 2026-12-23

### Changed
- **100% Zero `@radix-ui/*` (`@base-ui/react` Overlays & Native Zero-Dependency `Toast`):** Eliminated all 13 remaining `@radix-ui/react-*` optional peer dependencies (`0` Radix packages remain). Migrated `Dialog`, `Sheet`, `AlertDialog`, `Popover`, `Tooltip`, `HoverCard`, `DropdownMenu`, `ContextMenu`, `Menubar`, `NavigationMenu`, `Select`, `ScrollArea`, and `Slider` to a single optional `@base-ui/react` (`>=1.0.0 <2.0.0`) peer via backward-compatible `asChild` + `render` adapters (`packages/ui/src/internal/base-ui-compat.tsx`), preserving existing DOM, `data-state`, ARIA, keyboard, and single-argument callback parity.
- Replaced `@radix-ui/react-toast` with a zero-dependency accessible live-region `Toast` primitive, making `./toast` the 59th zero-dependency leaf subpath (requiring neither `@radix-ui/*` nor `@base-ui/react`) across 74 standalone UI micro-bundles, and decoupled `Command` and `Drawer` declaration outputs from `@radix-ui/react-dialog`.

## [0.37.0] - 2026-12-23

### Added
- Isolated all 74 standalone UI micro-bundles into per-leaf `dist/leaves/<leaf>/index.{js,cjs,d.ts,d.cts}` directories (zero relative JS sibling imports) for scoped Tailwind CSS v4 `@source` scanning.
- Added standalone zero-Radix `@abeta.dev/ui/error-state` leaf export (`ErrorState`, `ErrorStateProps`, bringing `@abeta.dev/ui` to 74 standalone micro-bundles and 58 zero-Radix leaves alongside the 14 native core primitive replacements).
- Added optional `minGap` and `summary` props to `@abeta.dev/ui/range-slider` (`RangeSlider`) with pointer, input, and LTR/RTL keyboard clamping and dynamic ARIA bounds.
- Re-exported `createSignOutStateWiper` `clearOpenStoresOnBlocked` open-store fallback types and behavior via `@abeta.dev/ui/utils`.

### Changed
- Replaced 14 core HTML/state `@radix-ui/react-*` packages (`slot`, `separator`, `label`, `aspect-ratio`, `progress`, `avatar`, `switch`, `checkbox`, `toggle`, `toggle-group`, `collapsible`, `accordion`, `tabs`, `radio-group`) with zero-dependency, React 18/19-safe, WCAG 2.2 AA native implementations (`packages/ui/src/internal/slot.tsx` + `packages/ui/src/lib/primitive-utils.ts`) preserving full DOM, ARIA, roving-keyboard, controlled/uncontrolled, and native `<form>` submission/reset parity while keeping the remaining 13 overlay/scroll/slider Radix optional peers intact; expanded zero-Radix leaf subpaths from 38 to 58 (newly zero-Radix `./button`, `./copy-button`, `./field`, `./input-group`, `./label`, `./switch`, `./tabs`, plus 13 new standalone zero-Radix leaf micro-bundles: `./accordion`, `./aspect-ratio`, `./avatar`, `./breadcrumb`, `./button-group`, `./checkbox`, `./collapsible`, `./item`, `./progress`, `./radio-group`, `./separator`, `./toggle`, `./toggle-group` — 74 standalone UI micro-bundles total), removed Radix peers from `./form` and `./carousel`, and dropped `@radix-ui/react-slot` from `./combobox`, `./calendar`, and `./date-range-picker`.

## [0.36.0] - 2026-12-22

### Added
- Added five zero-Radix, domain-agnostic WCAG 2.2 AA data & input leaf subpaths (exported from both their dedicated leaf subpaths and the `@abeta.dev/ui` root barrel):
  - `./country-picker` (`CountryPicker`, `CountryOption`, `CountryPickerLabels`, `DEFAULT_ISO_COUNTRY_CODES`, `getDefaultCountryOptions`, `resolveCountryName`): searchable WAI-ARIA 1.2 combobox/listbox with keyboard navigation, outside-click/focus-out dismissal, localized ISO-3166 defaults, and `labels` i18n.
  - `./percentage-split-editor` (`PercentageSplitEditor`, `PercentageSplitRow`, `PercentageSplitOption`, `PercentageSplitEditorLabels`, `computeSplitTotals`, `normalizePercentageSplits`): multi-row percentage allocation editor with add/remove rows, live `role="status"` total/remaining summary, `"warn"` / `"clamp"` validation, exact basis-point integer arithmetic, and `BigInt` largest-remainder normalization.
  - `./async-combobox` (`AsyncCombobox`, `AsyncComboboxOption`, `AsyncComboboxLabels`): debounced async search combobox with `AbortController` stale-request cancellation, loading/empty/error + retry states, keyboard navigation, `minChars`, and clearable selection.
  - `./delta-pill` (`DeltaPill`, `DeltaPillLabels`, `DeltaDirection`, `DeltaPolarity`, `DeltaPillSize`): accessible metric delta badge with `invertPolarity` support, directional icon + sign, semantic tokens, and descriptive `aria-label`.
  - `./sparkline` (`Sparkline`, `SparklineLabels`, `SparklineTone`): lightweight pure-SVG inline sparkline with semantic token tones, optional gradient area fill, last-point dot, NaN/empty resilience, and `role="img"` trend summary.
- Added five standalone zero-Radix WCAG 2.2 AA content/layout leaf subpaths (also exported from `@abeta.dev/ui`, bringing `@abeta.dev/ui` to 60 standalone UI micro-bundles and 37 zero-Radix leaves):
  - `@abeta.dev/ui/device-frame` (`DeviceFrame`, `DeviceFrameProps`, `DeviceFrameVariant`, `DeviceFrameOrientation`): accessible responsive phone/tablet preview bezel with optional status bar chrome, custom title/`aria-label`, keyboard-scrollable viewport, and semantic surface/border tokens.
  - `@abeta.dev/ui/markdown-inline` (`MarkdownInline`, `MarkdownInlineProps`, `MarkdownInlineToken`, `parseMarkdownInline`, `ParseMarkdownInlineOptions`): ReDoS-free linear-time inline Markdown React renderer supporting bold, italic, strikethrough, inline code, and `safeHttpUrl`-validated external links (`target="_blank"`, enforced `noopener noreferrer`) with zero `dangerouslySetInnerHTML`.
  - `@abeta.dev/ui/link-preview-card` (`LinkPreviewCard`, `LinkPreviewCardProps`): rich and `compact` URL unfurl card validating `url` via `safeHttpUrl` and `imageUrl`/`faviconUrl` via `safeImageUrl` (`https:`-only by default), falling back gracefully on image/favicon `onError`, with `>= 44px` dismiss button and semantic tokens.
  - `@abeta.dev/ui/composer-command-menu` (`ComposerCommandMenu`, `ComposerCommandMenuProps`, `ComposerCommandItem`, `getComposerCommandOptionId`): floating/inline slash-command and mention autocomplete `role="listbox"` with grouped/flat display, `ArrowUp`/`ArrowDown`/`Home`/`End`/`Enter`/`Escape` keyboard support, `emptyMessage`, and WCAG AA `bg-abeta-accent-hover` tokens.
  - `@abeta.dev/ui/section-anchor-bar` (`SectionAnchorBar`, `SectionAnchorBarProps`, `SectionAnchorItem`): sticky horizontal scrollable `<nav>` jump-link bar with `aria-current="location"`, optional `badge`, SSR-guarded IntersectionObserver scroll-spy, and `>= 44px` touch targets.

## [0.35.0] - 2026-12-22

### Added
- **`@abeta.dev/ui/data-sheet` (`DataSheet`, `SheetColumn`, `DataSheetProps`, `EditableMediaUrlCell`, `EditableCodeCell`, `EditableDateCell`, `EditableUrlCell`, `EditableTextCell`, `EditableMoneyCell`, `EditableCommitMode`, `computeFilledColumnWidths`, `compareSortValues`):** Added `defaultVisibility` / `defaultVisible` column defaults, SSR-safe ResizeObserver `fillWidth` proportional scaling, `excludeFromExport` + CWE-1236-safe `footerExport` + selection-scoped toolbar Export/Copy with count indicators, `isRowSelectable`, Shift+Click row-checkbox range selection, `sortValue` / `headerTitle` / `className` / `headerClassName`, async states & layout slots (`loading`, `skeletonRows`, `error`, `onRetry`, `empty`, `toolbarLeft`, `rowClassName`), `aria-haspopup="dialog"` on the column visibility trigger, and enhanced `Editable*Cell` primitives (`saving`, `error`, `commitMode`, `fallbackIso`, `overdue`, `linkLabel`, uppercase monospace `EditableCodeCell`, and `EditableMediaUrlCell`) while remaining 100% zero-Radix.
- Added standalone zero-Radix `@abeta.dev/ui/range-slider` leaf (`RangeSlider`, `RangeSliderProps`, `RangeSliderLabels`) with discrete non-linear stop-array mapping, `min <= max` clamping, full LTR/RTL keyboard and pointer-captured drag navigation, `id`/`aria-describedby` support, single-stop geometry, `>= 44px` touch targets, and WCAG 2.2 AA `axe-core` coverage (`27` zero-Radix leaf subpaths / `50` standalone UI micro-bundles).
- Added SSR-hydration-safe `expiresAtMs` absolute deadline stability and `isUndoing` async backpressure (`aria-busy="true"`, polite `sr-only` live-region announcement, paused countdown, and disabled Dismiss/Escape guard) to `@abeta.dev/ui/countdown-undo-toast` (`CountdownUndoToast`).
- Exported `@abeta.dev/ui/app-splash-screen` (`AppSplashScreen`, `AppSplashScreenProps`) as a standalone zero-Radix leaf subpath with `role="status"`, `aria-live="polite"`, `aria-busy="true"`, `motion-reduce:animate-none`, and standard HTML div attribute passthrough.
- Enhanced `InstallPwaBanner` (`@abeta.dev/ui/install-pwa-banner`) with full optional i18n `labels`, SSR-safe persistent TTL snooze (`storage: "session" | "local"`, `snoozeTtlMs`), inline `variant="compact"` trigger + `useFocusTrap` focus-trapped `role="dialog"` sheet, and async install backpressure (`aria-busy`).
- Enhanced `NetworkStatusBanner` (`@abeta.dev/ui/network-status-banner`) with `connectionQuality: "offline" | "slow" | "online"` alongside backward-compatible `isOnline`, state-aware `dismissible` + `onDismiss`, full optional i18n `labels`, and WCAG 2.2 AA semantic tokens across `NetworkStatusBanner` and `NetworkRetryState`.
- Widened `EmptyState` `headingAs` (`@abeta.dev/ui/empty-state`) to `"h1" | "h2" | "h3" | "h4" | "h5"` (default `"h3"`), exported `ErrorState` / `ErrorStateProps` on zero-Radix `@abeta.dev/ui/error-boundary`, and exported `SkeletonList` / `SkeletonListProps` on zero-Radix `@abeta.dev/ui/skeleton` using dark-mode-safe semantic design tokens.

### Changed
- Decoupled `ErrorState`, `ErrorBoundary`, `EmptyState`, `InstallPwaBanner`, `NetworkStatusBanner`, and `NetworkRetryState` from `@radix-ui/react-slot` via shared `buttonVariants` (`packages/ui/src/forms/button-variants.ts`), bringing `@abeta.dev/ui` to 50 standalone UI micro-bundles and 27 zero-Radix leaf subpaths (`./chart` now requires only `recharts`).

### Fixed
- Fixed `@abeta.dev/ui/pdf-canvas` `pdfjs-dist` 5.0–5.3 `canvasContext` crash (gating canvas-only render strictly to `>= 5.4` and v6+), wired localized `labels.unsafeUrlMessage` live updates, hardened `SANDBOXED_PDF_DOCUMENT_OPTIONS` (`disableStream`, `enableXfa`, `useSystemFonts`, `withCredentials`, external resource URL sanitization), and tightened `isSafePdfUrl` / `isSafePdfWorkerSrc`.
- Applied full-row `getRowTone` tinting and tone-preserving hover/range compositing across pinned and unpinned cells in `DataSheet`, removed outer `overflow-hidden` toolbar clipping, and enforced WAI-ARIA roving `tabIndex`.
- Replaced undefined bare CSS variables (`var(--border)`, `var(--primary)`, `var(--radius)`, `--spacing-4`, etc.) with semantic Tailwind v4 tokens (`shadow-border`, `shadow-primary`, `--color-primary`, `--radius-lg`, `--spacing`) compatible with `tokens-base.css`, `theme.css`, and scoped `.dark` containers.
- Updated `@media (prefers-reduced-motion: reduce)` across `tokens-base.css` and `theme.css` to exclude `.animate-spin` from the `0.01ms` freeze while slowing `.animate-spin` to a calm `2.5s` cadence, enforcing `transition-duration: 0.01ms !important` and `scroll-behavior: auto !important`, and preserving `motion-reduce:animate-none` opt-outs.
- Preserved `aria-disabled` styles in `buttonVariants` and `Button` disabled `asChild` guards, added `"use client"` to `mobile-bottom-nav.tsx`, aligned `NetworkStatusBanner` dismissal key priority with active banner status transitions, clamped non-negative integer `pendingCount`, and raised dismiss button icon contrast to `>= 5.27:1` WCAG AA across light and dark themes.
- Added `--color-abeta-accent-hover` and `--color-abeta-accent-hover-foreground` mappings to `theme.css` (matching `tokens-base.css`) and migrated hover, focus, active, and selected surface classes across `Calendar` (and `DatePickerWithRange`), `CommandItem` (and `AsyncSelect` / `Combobox`), `ContextMenu`, `Dialog`, `DropdownMenu`, `ExpiryAlertStrip`, `Item`, `Menubar`, `MultiSelect`, `NavigationMenu`, `Select`, and `Toggle` from `bg-accent` / `text-accent-foreground` to `bg-abeta-accent-hover` / `text-abeta-accent-hover-foreground` so host applications defining a saturated `--color-accent` never suffer WCAG AA contrast regressions.

## [0.34.0] - 2026-12-21

### Added
- Exported `PdfJsDocumentInitParameters` and `PdfJsRenderParams` from `@abeta.dev/ui/pdf-canvas` (and `@abeta.dev/ui/pdf`).
- Added standalone leaf subpaths `./mobile-bottom-nav` (`MobileBottomNav`, zero-Radix), `./skeleton` (`Skeleton`, zero-Radix), `./textarea` (`Textarea`, zero-Radix), and `./label` (`Label`, `@radix-ui/react-label` only), bringing `@abeta.dev/ui` to 48 standalone UI micro-bundles (21 zero-Radix leaf subpaths).

### Security & Fixed
- Fixed `PdfJsLike` / `PdfJsPageProxy` structural TypeScript compatibility with `pdfjs-dist` v4, v5, and v6 (`import * as pdfjsLib from "pdfjs-dist"` now passes directly into `<PdfCanvasViewer pdfjsLib={pdfjsLib} />` with zero casts under `strict: true` and `exactOptionalPropertyTypes: true`), adding optional `PdfJsLike.version`.
- Updated `usePdfCanvasRender` to adapt `page.render(...)` by `pdfjsLib.version`: on `pdfjs-dist` v5/v6 (`version >= 5`), skips upfront `canvas.getContext("2d")` and passes `{ canvas, viewport }` without `canvasContext` so pdf.js retains `alpha: false` / `willReadFrequently` optimization and v6 worker rendering; on v4 and unversioned mocks, acquires `{ alpha: false, willReadFrequently: true }` and passes `{ canvas, canvasContext, viewport }`.
- Decoupled `pdf-controls.tsx` toolbar and pagination buttons from `@radix-ui/react-slot` (and removed conflicting `text-sm`/`text-xs` utility classes on pagination buttons), making `@abeta.dev/ui/pdf-canvas` 100% zero-Radix with zero `.d.ts` or static runtime optional-peer imports (`21` zero-Radix leaves in `ZERO_RADIX_LEAVES` and Fixture 3).
- Hoisted all `@property` declarations to top-level CSS before `@layer abeta-ui` / `@layer react-libs` in standalone CSS builds and updated `tokens-base.css` to `@theme default inline` so host semantic `@theme` tokens always win regardless of import order.
- Made `EditableUrlCell` fail closed on `allowedHosts: []`; hardened `isSafePdfUrl`, `configurePdfWorker` (`isSafePdfWorkerSrc`), and async `triggerPdfPrint` (`application/pdf` MIME + `%PDF-` magic-byte check); zeroed GPU canvas backing store on every PDF `file` change as well as unmount.

## [0.33.1] - 2026-12-21

### Fixed
- Updated the release workflow (`publish.yml` + `scripts/verify-release-version.mjs`) to validate `peerDependencies['@abeta.dev/core']` (`>=0.31.0 <1.0.0`), enabling clean lockstep publication of `@abeta.dev/ui@0.33.1` to npm and GitHub Packages.

## [0.33.0] - 2026-12-19

### Added
- `PdfViewerLabels`, `DEFAULT_PDF_VIEWER_LABELS`, `resolvePdfViewerLabels`, and `computeClampedCanvasBacking` (4096px / 16.7 MP iOS Safari backing-store clamp) on `PdfCanvasViewer` / `PdfViewer` (`./pdf-canvas` & `./pdf`), serialized async `renderTask.cancel()`, `page.cleanup()` + unmount GPU canvas zeroing, upfront `isSafePdfUrl` validation before `pdfjsLib.getDocument` / `<Document>`, docked `role="toolbar"`, `role="region"` keyboard navigation, 44px mobile pagination targets, injected `Dialog` shell + `axe-core` parity tests, real compiled `verify-pdf-browser.mjs` Chromium check, and Vite `?url` `workerSrc` documentation.

## [0.32.0] - 2026-12-19

### Changed
- Moved all 27 `@radix-ui/react-*` packages, `sonner`, `date-fns`, `input-otp`, and `react-resizable-panels` to optional `peerDependencies` (`peerDependenciesMeta.optional = true`); only `class-variance-authority`, `clsx`, and `tailwind-merge` remain direct dependencies.
- Decoupled `@abeta.dev/ui/hooks/use-toast` `.d.ts` from `@radix-ui/react-toast` via pure structural types so all 17 zero-Radix leaf subpaths pass `tsc --noEmit --skipLibCheck false`.
- Moved `@abeta.dev/core` to required `peerDependencies` (`>=0.31.0 <1.0.0`) to prevent dual-singleton drift.
- Hardened Tailwind v4 `@layer` precedence in `tokens-base.css` and `theme.css`: emitted clean `@layer theme, base, components, utilities;` (no post-`utilities` custom layers), wrapped `:root`/`.dark`/`.theme-orange` in `@layer base` in `theme.css`, and placed elevation/Radix rules in `@layer components`.
- Documented compiled-dist-verified per-subpath optional-peer install matrix in `COMPATIBILITY.md` and `packages/ui/README.md`.

## [0.31.0] - 2026-12-18

### Added
- Added to `@abeta.dev/ui/data-sheet` (additive, fully backward compatible): `loadMore` / `hasMore` / `isLoadingMore` / `onLoadMoreError` append-on-demand (focus-safe `aria-disabled` + `aria-busy` button with `min-h-11 sm:min-h-9 pointer-coarse:min-h-11`, `aria-busy` grid, persistently mounted polite live region, explicit `SheetLoadMoreStatus` state machine, once-only unfiltered ArrowDown / PageDown / Ctrl+End on the last row), `getRowTone` (`DataSheetRowTone`; opaque desktop pinned `color-mix` compositing + border-style cue + first-data-cell screen-reader text, never color alone), the `selection` shorthand (`DataSheetSelection`, `resolveSelectionProps`), the `createSheetColumns` / `defineSheetColumn` adapter with `SheetColumn<T, TValue>` (`exportHeader`, explicit validated `id`, prototype-safe own-property lookup), versioned persisted prefs (`{ v: 1, ... }`, future `v >= 2` schemas preserved untouched) and the `migrateLegacyPrefs` / `normalizeSheetPrefs` / `parseSheetPrefs` / `parseSheetPrefsDetailed` / `serializeSheetPrefs` helpers, plus new `DataSheetLabels` keys (`loadMore`, `loadingMore`, `rowsLoaded`, `allRowsLoaded`, `loadMoreError`, `rowTone`).

## [0.30.0] - 2026-12-17

### Added
- Added 4 standalone zero-optional-peer WCAG 2.2 AA leaf subpaths (keeping the `@abeta.dev/ui` root barrel lean):
  - `@abeta.dev/ui/info-tip` (`InfoTip`, `InfoTipProps`): hover, keyboard focus, and mobile tap (`min-h-11 min-w-11`) tooltip/popover with `Escape` dismiss and focus return.
  - `@abeta.dev/ui/chip` (`Chip`, `ChipGroup`, `ChipProps`, `ChipGroupProps`): selectable/removable semantic pill chips with `Delete`/`Backspace` removal, `removeLabel`, non-nested interactive controls, and mobile touch sizing.
  - `@abeta.dev/ui/native-select` (`NativeSelect`, `NativeSelectProps`): zero-portal styled native `<select>` with semantic tokens, `aria-hidden` custom chevron, `h-11 sm:h-9` mobile height, and `React.useId()` label/description/error wiring.
  - `@abeta.dev/ui/countdown-undo-toast` (`CountdownUndoToast`, `CountdownUndoToastProps`, `CountdownUndoToastLabels`): `role="status"` / `aria-live="polite"` timed undo bar with hover/focus pause, `motion-reduce:transition-none` progress bar, `onUndo` / `onCommit` / `onExpire` callbacks, and full i18n `labels`.
- Transparently re-exported all new `v0.30.0` SPA resilience utilities (`@abeta.dev/ui/utils`) and SSR-safe hooks (`@abeta.dev/ui/hooks`) from `@abeta.dev/core`.

### Changed
- Split `packages/ui/tsup.config.ts` into balanced DTS build batches to keep worker heap usage bounded across all 44 standalone UI micro-bundles, and synchronized lockstep release to `0.30.0`.

## [0.29.0] - 2026-12-17

### Added
- Added flagship Excel-like interactive grid leaf subpath `@abeta.dev/ui/data-sheet` (`DataSheet`, `SheetGrid`, `SheetToolbar`, `SheetCheckbox`, `useSheetState`, `useSheetKeyboard`, `extractSheetMatrix`, `exportSheetCsv`, `copySheetTsv`, `formatSelectionTsv`, `EditableTextCell`, `EditableMoneyCell`, `EditableDateCell`, `EditableUrlCell`, `EditableCodeCell`) backed by optional peer `@tanstack/react-table` (`>=8.20.0 <9.0.0`), keeping `@abeta.dev/ui` root barrel 100% zero-optional-peer.
- Added BigInt draft-safe paired numeric filter component `RangeInputs` as standalone leaf subpath `@abeta.dev/ui/range-inputs` (and root re-export).
- Upgraded `ResponsiveDialog` (`variant="modal" | "drawer"`, `titlePrefix`, `titleBadge`, `titleAs`), `AccessibleTabBar` (`mobileLayout`, active tab `scrollIntoView`, optional `controlsPanels` preventing dangling `aria-controls`), `EmptyState` (`align`, `headingAs`, custom `action` slot), `Input` (`h-11 sm:h-9`, `unitPrefix`/`unitSuffix`), and `DataTable` (relaxed `<T>` generic, `labels` i18n map, accessible clickable row trigger replacing invalid `<tr role="button">`, `min-h-10` pagination, `aria-hidden` sort icons).

### Changed
- Changed `Button` default `debounceSec` from `1` to `false` (opt-in double-click backpressure), raised mobile touch targets (`min-h-10 sm:min-h-9`, `sm: min-h-10 sm:min-h-8`, `icon: min-h-10 min-w-10`), replaced primary/destructive `disabled:opacity-50` with solid WCAG AA muted disabled surfaces, added `aria-hidden="true"` + `motion-reduce:animate-none` to the loading spinner, and omitted `aria-busy` when idle.
- Raised close button touch targets on `DialogContent`, `SheetContent`, `ToastClose`, and `InstallPwaBanner` to `min-h-11 min-w-11 sm:min-h-8 sm:min-w-8` with `closeLabel` i18n props.

### Deprecated
- Deprecated duplicate `ImpersonationBanner` in `@abeta.dev/ui` (registered in `deprecations.json`, scheduled removal `v1.0.0`) in favor of RFC 8693 `ImpersonationBanner` from `@abeta.dev/auth`.

## [0.28.0] - 2026-12-17

### Added
- Added 19 standalone leaf subpaths: `./responsive-dialog`, `./accessible-tab-bar`, `./error-boundary`, `./empty-state`, `./rag-badge`, `./switch`, `./tabs`, `./slider`, `./copy-button`, `./install-pwa-banner`, `./network-status-banner`, `./expiry-alert-strip`, `./toast`, `./field`, `./input-group`, `./combobox`, `./async-select`, `./confetti`, and `./pdf-canvas`.
- Added collision-free `@abeta.dev/ui/tokens-base.css` (and `./styles/tokens-base.css`) CSS token adapter exposing `--abeta-*` alias variables while preserving 100% backward-compatible `@abeta.dev/ui/theme.css` (extended with `--success`, `--warning`, and `--info` tokens).
- Added CSP-safe zero-`react-pdf` `@abeta.dev/ui/pdf-canvas` (`PdfCanvasViewer`, `PdfCanvasDocument`, `PdfViewerFrame`, `SANDBOXED_PDF_DOCUMENT_OPTIONS`, `getSandboxedPdfOptions`, `configurePdfWorker`) supporting direct `pdfjs-dist` v4/v5/v6 and local `workerSrc`.
- Backed `@abeta.dev/ui/utils` and `@abeta.dev/ui/hooks` via facade re-exports over `@abeta.dev/core` with SSR-hydration-safe `useLocalStorage`, `usePWAInstall` (with `initPwaInstallCapture` & iPadOS detection), `usePlatform` (`SSR_DEFAULT_PLATFORM_INFO`), and `useOfflineQueue`.

### Security
- Removed hardcoded `unpkg.com` CDN worker URL from `PdfViewer`, enabled `sandboxed = true` by default (`enableScripting: false`, `isEvalSupported: false`, `disableAutoFetch: true`, `disableRange: true`), and added injectable `workerSrc`, `pdfjsLib`, and `rendererAdapter` props.

### Fixed
- Replaced hardcoded white/slate palette utilities in `SheetContent`, `Toast`, and `CommandDialog` with semantic design tokens.

### Changed
- Decoupled all optional peers from `@abeta.dev/ui` root barrel (`Toaster` uses a zero-`next-themes` theme adapter; optional-peer modules live strictly on dedicated leaf subpaths `./command`, `./combobox`, `./async-select`, `./drawer`, `./calendar`, `./date-range-picker`, `./chart`, `./carousel`, `./form`, `./confetti`, `./pdf`, `./pdf-canvas`).
- Moved `lucide-react` (`>=0.450.0`) to `peerDependencies`, dropped unused `qrcode` and `next-themes`, widened `recharts` to `>=3.0.0 <4.0.0`, added optional `pdfjs-dist` (`>=4.0.0`), and synchronized lockstep release to `0.28.0`.

## [0.27.0] - 2026-12-17

### Changed
- Synchronized lockstep monorepo release to `0.27.0` alongside `@abeta.dev/auth` feature flags / RFC 8693 impersonation primitives and `@abeta.dev/india` IST date & exact-paise INR helpers.

## [0.26.0] - 2026-12-16

### Changed
- Synchronized lockstep monorepo release to `0.26.0` alongside new `@abeta.dev/push` multi-platform Web Push & durable Notification Inbox package.

## [0.25.0] - 2026-12-15

### Fixed
- Fixed `AccessibleTabBar` active tab badge contrast by adding `data-slot="tab-badge"` and `data-active` attributes and replacing `bg-primary/10 text-primary` with `bg-current/15 text-current` so badges remain WCAG AA legible on both light and dark selected tabs.

### Added
- Added pure RSC/Node-safe `parseCsv` and `normalizeCsvHeader` (bounded RFC 4180 CSV parser with UTF-8 BOM stripping, NFC header normalization, O(N) slice scanning, `maxBytes`/`maxRows`/`maxColumns` DoS caps, prototype-pollution key filtering, and O(1) alias mapping) plus `normalizeRagTone` and `evaluateExpiryItem` (with invalid-date/threshold guards and zero-allocation tone lookup) to `@abeta.dev/ui/utils` and `@abeta.dev/ui`.
- Added `RagBadge` (WCAG 2.2 AA 5-tone status pill with `React.forwardRef`, WCAG 1.4.11 >=3:1 indicator dots, and no live-region spam) and `ExpiryAlertStrip` (accessible expiry/SLA progress tracker strip with `React.forwardRef`, `role="progressbar"`, polite `sr-only` `role="status"` urgent summary, deterministic locale-independent sorting, SSR-safe `now` validation, and `labels` i18n overrides), backed by Vitest + `axe-core` tests and Storybook 10 stories.

## [0.24.0] - 2026-12-14

### Security
- Removed orphaned `xlsx`, `jspdf`, and `jspdf-autotable` optional peer dependencies from `package.json` and `tsup.config.ts`.
- Added zero-dependency OOXML + CRC32 store-ZIP `.xlsx` writer (`buildXlsxBlob`, `buildXlsxBytes`) with valid PKWARE DOS headers, ZIP32 bounds checks, surrogate-safe 31-char sheet sanitization, and XML 1.0 illegal control/non-character/unpaired-surrogate stripping; hardened `sanitizeSpreadsheetValue` against full ASCII/C1/Unicode-whitespace CWE-1236 bypasses, `safeHttpUrl` against control-char & extra-slash authorities, `parseContentDispositionFilename` against parameter & RLO spoofing, and `printHtmlDocument` against popup `SecurityError` & timer/iframe leaks.

### Added
- Expanded RSC/Node-safe `@abeta.dev/ui/utils` with `safeHttpUrl`, pure `escapeHtml`, `sanitizeSpreadsheetValue`, `csvSafeCell`, `buildCsv`, `buildXlsxBlob`, `buildXlsxBytes`, `extractErrorMessage`, `buildQueryString`, `parseContentDispositionFilename`, `createOfflineRetryQueue`, and `classifyHttpRetryStatus`.
- Exposed lightweight `@abeta.dev/ui/hooks` leaf subpath exporting 10 pure hooks (`useFocusTrap`, `useKeyedAsyncResource`, `useMutationAction`, `useOfflineQueue`, `usePWAInstall`, `useClickBackpressure`, `useDebounce`, `useLocalStorage`, `useIsMobile`, `usePlatform`) with zero Radix UI, Recharts, or Lucide bloat.
- Added `useKeyedAsyncResource` (with truthful `resolvedKey` tracking across `keepPreviousData`) and `useMutationAction` (with exception-safe `getBusyId` locking) async lifecycle hooks.
- Added `AccessibleTabBar` + `getTabPanelProps` (LTR/RTL keyboard nav preserving modifier shortcuts, accessible pills badge contrast), `ResponsiveDialog` (LIFO focus trap, ref-counted scroll lock, dark-mode safe scrim, hydration-safe portal), `ErrorBoundary` `variant` (`"page" | "panel" | "inline"`), `labels`, `showErrorDetails`, and non-`Error` throw normalization, plus `PanelErrorBoundary` convenience wrapper, backed by Vitest + `axe-core` tests and Storybook 10 stories.

### Changed
- Upgraded `useOfflineQueue` and `createOfflineRetryQueue` backward-compatibly with serialized/reconciled concurrent `flush()`, `SyncOutcome` (4xx drop vs 5xx retry), `dedupeKey`, bounded FIFO `maxItems`, IDB handle cleanup, and storage quota error surfacing (`storageError`, `onStorageError`, `onItemDropped`) with in-memory flush fallback.

## [0.23.2] - 2026-12-10

### Changed
- Added collocated Storybook 10 story (`network-status-banner.stories.tsx`) with `storybook/test` interaction assertions for `NetworkStatusBanner` and `NetworkRetryState`, added `vitest.config.ts` V8 coverage enforcement for `network-status-banner.tsx`, `use-focus-trap.ts`, and `print.ts`, and synchronized lockstep release to `0.23.2`.

## [0.23.1] - 2026-12-10

### Changed
- Synchronized lockstep monorepo release to `0.23.1` alongside expanded `llms-full.txt` / `WIKI.md` recipes and updated offline `@abeta.dev/mcp` RAG artifacts.

## [0.23.0] - 2026-12-09

### Added
- Added `useFocusTrap` hook for accessible Tab/Shift+Tab focus cycling, Escape handling, and focus restoration.
- Added `printHtmlDocument` (with `buildPrintDocumentHtml` and `escapeHtml`) for clean A4 `@media print` document printing with automatic popup/iframe fallback and defensive `</style` escaping.
- Added `NetworkStatusBanner` and `NetworkRetryState` offline/reconnecting resilience UI with `>= 44px` retry controls, WCAG 2.2 AA `aria-busy` & `aria-live`, `motion-reduce:animate-none`, and `tabular-nums` pending counts.

### Changed
- Removed 2 unused `sonarjs/pseudo-random` lint directives and synchronized monorepo release to `0.23.0`.

## [0.22.1] - 2026-11-29

### Changed
- Synchronized lockstep monorepo release to `0.22.1` alongside updated repo grounding docs (`docs/architecture.md`, `docs/flows.md`, `docs/patterns.md`) and AI/RAG artifacts.

## [0.22.0] - 2026-11-23

### Added
- Added optional configurable `thresholds` prop (`MatchScoreThresholds`) to `MatchScoreGauge` (defaulting to `{ aPlus: 85, a: 70, b: 50 }`).

### Changed
- Enforced leaf-import hygiene and bundle-isolation CI checks (`scripts/check-leaf-imports.mjs`) and strict deprecation sunset registry (`deprecations.json`).

## [0.21.0] - 2026-11-20

### Added
- Complete component barrel export in `@abeta.dev/ui`: all 110 client UI component modules (forms, layout, data-display, navigation, overlays, feedback, core), all 9 client hooks (`use-mobile`, `use-debounce`, `use-local-storage`, `use-toast`, `use-platform`, `use-pwa-install`, `use-offline-queue`, `use-click-backpressure`, `use-local-first-store`), and utility/platform helpers.
- Dedicated client-only `@abeta.dev/ui/pdf` subpath exporting `PdfViewer` cleanly isolated from SSR bundles (`pdfjs-dist` / `react-pdf` workers).
- Dedicated `@abeta.dev/ui/hooks/use-toast` subpath exporting `useToast`, `toast`, and `reducer` without shared hashed DTS chunks.
- First-class CSS and design token delivery:
  - `@abeta.dev/ui/theme.css` (and `./styles/theme.css` alias) for Tailwind CSS v4 `@theme inline` consumers.
  - `@abeta.dev/ui/style.css` (and `./dist/style.css` alias) precompiled standalone stylesheet encapsulated in `@layer abeta-ui` for zero-Tailwind applications.
- Expanded RSC-safe `@abeta.dev/ui/utils` subpath exporting `cn`, all formatters (`./lib/formatters`), and sensitive data masking (`./lib/masking`) with zero `'use client'` directive.
- Added `LICENSE`, rich npm `keywords`, `homepage`, `bugs`, `engines`, and clean `files` globs excluding sourcemaps from published tarballs.
- Comprehensive npm landing page documentation in `README.md` with Tailwind v4 and zero-Tailwind setup guides, Dark Mode examples, Next.js App Router & Vite quick starts, micro-bundle reference table, and `llms.txt` links.

### Changed
- Aliased Sonner toaster exports as `SonnerToaster` and `Sonner` to prevent export collisions with Radix `Toaster`.
- Exported named pagination primitives from `./navigation/pagination` to avoid `DataTablePaginationProps` collision with `./data-display/data-table`.
- Updated `tsup.config.ts` to cleanly clear `dist/` prior to parallel builds and deduplicate `'use client'` directives in standalone micro-bundles (`select`, `sheet`, `popover`, `tooltip`).

## [0.20.0] - 2026-11-10

### Changed
- Domain and author metadata transition to `abeta-dev <contact@abeta.dev>`.
- Refined design tokens documentation and audited color palettes to eliminate AI-slop color selections.
- Version bumped to 0.20.0 in synchronization with the monorepo release.

## [0.1.0] - 2026-09-24

### Added
- Initial standalone release of `@abeta.dev/ui` providing accessible Tailwind CSS v4 & Radix UI primitives.
- Subpath exports for Button, Dialog, Card, Badge, Input, DataTable, Table, Select, Form, Sheet, Drawer, Popover, Tooltip, Calendar, DateRangePicker, Command, Chart, Carousel, and pure headless utilities.
- Dual ESM and CommonJS bundles with TypeScript declarations and sourcemaps.
