---
name: react-libs-india
description: Implementation guide for @abeta.dev/india (v0.39.1) — zero-bloat RSC-safe India statutory validators (ISO/IEC 7064 Mod-36 GSTIN checksum, PAN, IFSC, FSSAI, Pincode, Phone, Bank), exact BigInt integer-paise FY 2026-27 GST/TDS & Section 194R calculator (calculateGstTdsPaise), timezone-safe IST dates, exact-paise INR formatting, 80G/ITA 2025 helpers, Lakhs/Crores formatting, NPCI UPI URIs, and @abeta.dev/india/react FinTech UI cards.
---

# `@abeta.dev/india` Skill (`v0.39.1`)

## Installation

```bash
# Pure Node.js / RSC / Server Actions (zero UI/React bloat):
npm install @abeta.dev/india

# Adding interactive FinTech React components (@abeta.dev/india/react, zero qrcode needed):
npm install @abeta.dev/india @abeta.dev/ui @abeta.dev/core lucide-react
# Only when rendering <UpiQrCard /> via @abeta.dev/india/upi-qr:
npm install qrcode
```

## Entrypoints & Boundaries

1. **`@abeta.dev/india` (Zero-DOM, RSC & Server-Safe, Zero `'use client'`)**:
   - **Statutory Validators** (return `undefined` when valid, or localized `string` error message when invalid): `validateGSTIN` (enforces ISO/IEC 7064 Mod-36 check digit by default via `computeGSTINCheckDigit` / `isValidGSTINChecksum`; opt out with `{ verifyChecksum: false }`), `validatePAN`, `validateIFSC`, `validateFSSAI`, `validatePincode`, `validatePhoneIN`, `validateBankAccountIN`. Accept `{ language?: "en" | "hi" }`.
   - **Tax, Statutory Vectors, IST Dates & Exact-Paise INR**: `calculateGstTdsPaise` (exact BigInt integer-paise FY 2026-27 GST, TDS `194J`/`194J_TECH`/`194C`/`194C_IND`/`194H`/`194R`, Sec 206AA 20% missing-PAN floor, Sec 194R ₹20,000 FY cumulative catch-up, CBDT Circular 23/2017 TDS-never-on-GST, ITA 2025 `Section 393(1)` labels, safe-integer overflow check); `calculateGstAmountBigInt` / `calculateTaxableFromInclusiveBigInt` / `calculateGstByStateBigInt` / `roundToNearestRupeeBigInt` / `calculateTdsWithThresholdBigInt` / `resolveTdsPaymentCode` (bare `"194A"` fails closed; conflicting pre-qualified `194C_IND`/`194C(IND)` vs `"OTHER"` or `194C_OTH`/`194C(OTH)` vs `"INDIVIDUAL_HUF"` fail closed with `"ErrConflictingDeducteeKind"`; uniform hyphen/underscore/whitespace normalization so `194A(BANK-SENIOR)`/`194A(BANK_SENIOR)`/`194A_BANK_SENIOR`→`1020`, `194A(BANK)`→`1021`, `194A(OTHER)`→`1022`, `194J(DIRECTOR)`→`1028`, `194R(KIND)`/`194R(INKIND)`→`1034`) / `deducteeKindFromPAN` / `getTdsTableForTaxYear` / `TAX_YEAR_TABLES` / `StatutoryCalculationError` (110 byte-identical `go-fintech-india` golden vectors); `calculateGSTSplit`; `calculateTDS`; `todayIST`; `formatISTDate` (`en-IN` / `hi-IN`, parsing naive ISO datetimes explicitly as IST `+05:30`); `rupeesToPaise`; `paiseToRupees`; `formatPaiseInr` (`number | bigint`, exact Indian `3-2-2` grouping without precision loss beyond `Number.MAX_SAFE_INTEGER`); `formatInrCompact`; `CASH_80G_LIMIT_PAISE` (`200_000`); `isCashDonationOver80GCap`; `resolveIncomeTaxActLabel` (`2026-04-01` IST cutoff); `formatLakhs`; `formatCrores`.
   - **NPCI UPI**: `generateUpiPayUri({ upiId, payeeName, amount, transactionNote })`, `validateUpiId(upiId)` → `{ isValid, error? }`, `parseUpiPayUri(uri)`.
   - **Regional Data & WhatsApp**: `INDIA_STATES`, `INDIA_CITIES`, `INDIAN_LANGUAGES`, WhatsApp deep-link builders.

2. **`@abeta.dev/india/react` (`'use client'`, zero static `qrcode` import)**:
   - `AmountSummaryCardIndia` — Interactive GST breakdown card with CGST/SGST vs IGST display.
   - `LanguageToggle` & `BilingualTooltip` — English/Hindi regional UX helpers.
   - `UpiQrCard` — Also re-exported for backward compatibility with injectable `qrEngine` prop and graceful accessible fallback when `qrcode` is not installed.

3. **`@abeta.dev/india/upi-qr` (`'use client'`, dedicated QR leaf)**:
   - `UpiQrCard` — Retail/portal UPI counter standee card statically bound to optional peer `qrcode` for Vite/Next.js/Webpack bundling, accepting `upiId`, `payeeName`, `amount`, `transactionNote`, and optional `qrEngine`.

## Common Pitfalls to Avoid

- Pass `upiId` (NOT `payeeVpa`) to `generateUpiPayUri` and `UpiQrCard`.
- `validateGSTIN` returns `undefined` on success (form-validator convention), whereas `validateUpiId` returns `{ isValid: boolean, error?: string }`.
- Never import `@abeta.dev/india/react` inside React Server Components or Node-only workers; keep pure server logic on `@abeta.dev/india`.
- **Upcoming ergonomics *(unreleased / next minor)***: `formatInrCompact` accepts `{ space?: boolean }` (default `true`; `false` emits `"₹35K"`) and preserves scientific-notation exponents on extreme magnitudes.
