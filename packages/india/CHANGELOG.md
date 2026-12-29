# Changelog

All notable changes to `@abeta.dev/india` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this package adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.43.0] - 2026-12-29

### Changed
- Raised the `@abeta.dev/ui` optional peer/dev dependency range to `>=0.43.0 <0.44.0` (0.x minor cap) and synchronized lockstep `0.43.0` release (updated starter examples to `^0.43.0`).

## [0.42.0] - 2026-12-28

### Fixed
- Updated `calculateGstTdsPaise`, `calculateGSTSplit`, `calculateGstByStateBigInt`, and `AmountSummaryCardIndia` to compute intra-state CGST and SGST separately at half the GST rate so both heads always match (matching `go-fintech-india` and updated golden vector `gst-by-state-02`), with tax-inclusive amounts absorbing the difference in the base so `base + tax === gross`.
- Updated `generateUpiPayUri` to validate `upiId` via `validateUpiId` and throw a range error on zero, negative, sub-paisa (`< 0.01`), or overflowing `amount` values instead of dropping `am` into an open-amount QR (omit `amount` for open-amount requests); updated `UpiQrCard` to display an invalid-amount alert when `amount <= 0`.
- Raised the `@abeta.dev/ui` optional peer/dev dependency floor to `>=0.42.0 <1.0.0` and updated starter examples to `^0.42.0`.

## [0.41.0] - 2026-12-24

### Changed
- Lockstep `0.41.0` minor release alignment for the `@abeta.dev/*` ecosystem and updated starter examples to `^0.41.0`.

## [0.40.0] - 2026-12-24

### Added
- Added optional `space?: boolean` (default `true` for 100% backward compatibility) on `FormatInrCompactOptions` / `formatInrCompact` so callers can emit compact currency strings without a separator space (e.g. `formatInrCompact(35_000, { space: false })` → `"₹35K"`).

### Fixed
- Guarded `formatTrimmedNumber` in `formatInrCompact` against stripping trailing zeros from scientific-notation exponents on extreme finite magnitudes (e.g. `1.2e107` → `"₹1.2e+100 Cr"`).

## [0.39.1] - 2026-12-24

### Changed
- Verified lockstep `0.39.1` compatibility across Vite 5/6/7/8 + Next.js App Router consumers and updated starter examples to `^0.39.1`.

## [0.39.0] - 2026-12-24

### Changed
- Verified zero unguarded browser `process` accesses across compiled `.`, `./react`, and `./upi-qr` bundles via the AST browser-runtime safety gate and synchronized lockstep `0.39.0` release alignment.

## [0.38.0] - 2026-12-23

### Changed
- Lockstep `0.38.0` minor release alignment for `@abeta.dev/*` ecosystem publication.

## [0.37.0] - 2026-12-23

### Changed
- Lockstep `0.37.0` minor release alignment for `@abeta.dev/*` ecosystem publication.

## [0.36.0] - 2026-12-22

### Changed
- Lockstep `0.36.0` minor release alignment for `@abeta.dev/*` ecosystem publication.

## [0.35.0] - 2026-12-22

### Fixed
- Enforced fail-closed `"ErrConflictingDeducteeKind"` errors on `StatutoryCalculationError` when pre-qualified TDS sections (`"194C_IND"`, `"194C(IND)"`, `"194C_OTH"`, `"194C(OTH)"`) are paired with a conflicting `deducteeKind`; normalized hyphens, underscores, and whitespace uniformly across TDS payment-code lookups (`"194A(BANK-SENIOR)"`, `"194A(BANK_SENIOR)"`, `"194A_BANK_SENIOR"` → `"393(1)-1020"`); added `"194R(KIND)"` / `"194R_KIND"` aliases resolving to `"393(1)-1034"`; and added native `bigint` support to `formatPaiseInr(paise: number | bigint, options?)` for exact Indian `3-2-2` INR formatting without precision loss beyond `Number.MAX_SAFE_INTEGER`.
- Parsed naive ISO datetimes (`YYYY-MM-DDTHH:mm:ss` without offset) explicitly as IST (`+05:30`) in `formatISTDate` so non-IST hosts never drift by a day, and added safe-integer overflow validation in `roundDivBigInt`.

## [0.34.0] - 2026-12-21

### Security & Fixed
- Removed raw `dangerouslySetInnerHTML` SVG injection in `UpiQrCard`, rendering validated `data:image/png;base64,` images only, validating download data URLs, replacing raw developer install text with i18n `UpiQrCardLabels`, and wrapping clipboard writes in `try/catch`.

## [0.33.1] - 2026-12-21

### Changed
- Lockstep `0.33.1` patch release alignment for `@abeta.dev/*` npm and GitHub Packages publication.

## [0.33.0] - 2026-12-19

### Added
- Cross-repo `go-fintech-india` golden-vector conformance (`110` byte-identical vectors across `FY2025-26` & `FY2026-27`), `StatutoryCalculationError`, unified `tds-registry.ts`, `deducteeKindFromPAN`, BigInt GST/TDS primitives (`calculateGstAmountBigInt`, `calculateTaxableFromInclusiveBigInt`, `calculateGstByStateBigInt`, `roundToNearestRupeeBigInt`, `calculateTdsWithThresholdBigInt`, `resolveTdsPaymentCode`), versioned `TAX_YEAR_TABLES`, fail-closed bare `"194A"` (`194A(BANK_SENIOR)`→`1020`, `194A(BANK)`→`1021`, `194A(OTHER)`→`1022`), `194J(DIRECTOR)`→`1028`, `194R(KIND)`→`1034`, strict `194I` monthly/single rent limit, strict `194O` Individual/HUF + valid-PAN exemption, strict `isValidPAN` for `206AA`, and GST `"99"`→`"99"` `INTER_STATE`.

## [0.32.0] - 2026-12-19

### Added
- Dedicated `@abeta.dev/india/upi-qr` leaf subpath (`UpiQrCard`, `UpiQrCardProps`, `UpiQrEngine`) statically bound to optional peer `qrcode`, plus injectable `qrEngine` prop and accessible fallback UI on `UpiQrCard`.

### Changed
- Moved `qrcode` (`^1.5.4`) to optional `peerDependencies` and removed the top-level static `qrcode` import from `@abeta.dev/india/react` so non-QR consumers work cleanly in Node ESM, Vite SSR, and esbuild without `qrcode`.
- Widened optional `@abeta.dev/ui` peer range to `>=0.31.0 <1.0.0` (see `COMPATIBILITY.md`).

## [0.31.0] - 2026-12-18

### Changed
- Synchronized lockstep release to `0.31.0` (no functional changes in this package).

## [0.30.0] - 2026-12-17

### Changed
- Synchronized lockstep monorepo release to `0.30.0` alongside `@abeta.dev/core` SPA resilience & in-app WebView kit, `@abeta.dev/ui` standalone secondary leaf primitives (`./info-tip`, `./chip`, `./native-select`, `./countdown-undo-toast`), and `@abeta.dev/push/react` full i18n `labels` & popover focus trap.

## [0.29.0] - 2026-12-17

### Changed
- Synchronized monorepo release to `0.29.0` and updated `@abeta.dev/ui` optional peer alignment (`^0.29.0`).

## [0.28.0] - 2026-12-17

### Added
- Added ISO/IEC 7064 Mod-36 GSTIN check-digit helpers (`GSTIN_ALPHABET`, `computeGSTINCheckDigit`, `isValidGSTINChecksum`) and enabled real Mod-36 checksum verification by default in `validateGSTIN` (with `{ verifyChecksum: false }` opt-out).
- Added exact BigInt integer-paise FY 2026-27 GST/TDS & Section 194R barter/benefit calculator (`calculateGstTdsPaise`, `FY_2026_27_TDS_SECTIONS`, `SECTION_194R_THRESHOLD_PAISE`, `SECTION_206AA_MIN_RATE_BPS`) guaranteeing zero float drift, CBDT Circular 23/2017 TDS-never-on-GST separation, Section 206AA 20% no-PAN floor, Section 194R ₹20,000 FY cumulative catch-up, and Income-tax Act 2025 `Section 393(1)` labeling.

### Fixed
- Removed the cross-root `../../../src/lib/validators` import inside `packages/india/src/validators.ts` so `@abeta.dev/india` is 100% self-contained.

### Changed
- Updated `@abeta.dev/ui` optional peer range to `^0.28.0`, widened `lucide-react` optional peer to `>=0.450.0`, and synchronized lockstep release to `0.28.0`.

## [0.27.0] - 2026-12-17

### Added
- Added pure RSC/Node-safe IST date, exact-paise integer INR formatting, and Indian statutory helpers: `todayIST`, `formatISTDate` (`en-IN` / `hi-IN`), `rupeesToPaise`, `paiseToRupees`, `formatPaiseInr` (exact Indian `3-2-2` integer grouping), `formatInrCompact` (Crore / Lakh / Thousand in English & Hindi), `CASH_80G_LIMIT_PAISE` (`200_000`), `isCashDonationOver80GCap`, and `resolveIncomeTaxActLabel` (`2026-04-01` IST cutoff).

### Changed
- Updated `@abeta.dev/ui` optional peer range to `^0.27.0` and synchronized lockstep monorepo release to `0.27.0`.

## [0.26.0] - 2026-12-16

### Changed
- Synchronized lockstep monorepo release to `0.26.0` and updated `@abeta.dev/ui` optional peer range to `^0.26.0`.

## [0.25.0] - 2026-12-15

### Changed
- Synchronized lockstep monorepo release to `0.25.0` and updated `@abeta.dev/ui` optional peer range to `^0.25.0`.

## [0.24.0] - 2026-12-14

### Changed
- Synchronized lockstep monorepo release to `0.24.0` and updated `@abeta.dev/ui` optional peer range to `^0.24.0`.

## [0.23.2] - 2026-12-10

### Changed
- Switched `AmountSummaryCardIndia` and `UpiQrCard` (`@abeta.dev/india/react`) from the full `@abeta.dev/ui` barrel to leaf subpaths (`@abeta.dev/ui/card`, `@abeta.dev/ui/badge`, `@abeta.dev/ui/utils`), eliminated a multi-entry `tsup` clean race condition, enabled direct `packages/india` Vitest + V8 coverage runs, and bumped `@abeta.dev/ui` peer range to `^0.23.2`.

## [0.23.1] - 2026-12-10

### Changed
- Synchronized lockstep monorepo release to `0.23.1` and updated `@abeta.dev/ui` peer range to `^0.23.1`.

## [0.23.0] - 2026-12-09

### Changed
- Synchronized lockstep monorepo release to `0.23.0` and updated `@abeta.dev/ui` peer range to `^0.23.0`.

## [0.22.1] - 2026-11-29

### Changed
- Synchronized lockstep monorepo release to `0.22.1` alongside updated repo grounding docs and AI/RAG artifacts.

## [0.22.0] - 2026-11-23

### Changed
- Verified pure server-safe packaging under the new Leaf-Import & Bundle-Isolation CI Gate (`scripts/check-leaf-imports.mjs`) and synchronized monorepo release version to `0.22.0`.

## [0.21.0] - 2026-11-20

### Changed
- Eliminated UI dependency bloat for pure Node.js/RSC installs by moving `@abeta.dev/ui` (`^0.21.0`) and `lucide-react` (`^0.577.0`) from `dependencies` to optional `peerDependencies` alongside optional `react` and `react-dom` peers.
- Updated package JSDoc headers in `src/index.ts` and `src/react/index.ts` to reference `@abeta.dev/india` and `@abeta.dev/india/react`.
- Added high-intent npm discovery keywords, `homepage`, `bugs`, `engines` (`node >=20.0.0`), `LICENSE`, and excluded sourcemaps from published tarballs.
- Expanded `README.md` with installation matrices, Tailwind CSS v4 setup, full statutory/tax/UPI/WhatsApp/location API tables, and runnable examples.

## [0.20.0] - 2026-11-10

### Changed
- Domain and author metadata transition to `abeta-dev <contact@abeta.dev>`.
- Updated `@abeta.dev/ui` dependency to `^0.20.0`.
- Version bumped to 0.20.0 in synchronization with the monorepo release.

## [0.1.0] - 2026-09-24

### Added
- Initial standalone release of `@abeta.dev/india` providing zero-DOM India statutory validation (GSTIN, PAN, IFSC), Lakhs/Crores currency formatters, and WhatsApp deep links.
- `@abeta.dev/india/react` subpath containing AmountSummaryCardIndia and UpiQrCard components.
- Dual ESM and CommonJS bundles with TypeScript declarations and sourcemaps.
