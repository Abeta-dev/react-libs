---
name: react-libs-india
description: Implementation guide for @abeta.dev/india (v0.28.0) — zero-bloat RSC-safe India statutory validators (ISO/IEC 7064 Mod-36 GSTIN checksum, PAN, IFSC, FSSAI, Pincode, Phone, Bank), exact BigInt integer-paise FY 2026-27 GST/TDS & Section 194R calculator (calculateGstTdsPaise), timezone-safe IST dates, exact-paise INR formatting, 80G/ITA 2025 helpers, Lakhs/Crores formatting, NPCI UPI URIs, and @abeta.dev/india/react FinTech UI cards.
---

# `@abeta.dev/india` Skill (`v0.28.0`)

## Installation

```bash
# Pure Node.js / RSC / Server Actions (zero UI/React bloat):
npm install @abeta.dev/india

# Adding interactive FinTech React components (@abeta.dev/india/react):
npm install @abeta.dev/india @abeta.dev/ui lucide-react
```

## Entrypoints & Boundaries

1. **`@abeta.dev/india` (Zero-DOM, RSC & Server-Safe, Zero `'use client'`)**:
   - **Statutory Validators** (return `undefined` when valid, or localized `string` error message when invalid): `validateGSTIN` (enforces ISO/IEC 7064 Mod-36 check digit by default via `computeGSTINCheckDigit` / `isValidGSTINChecksum`; opt out with `{ verifyChecksum: false }`), `validatePAN`, `validateIFSC`, `validateFSSAI`, `validatePincode`, `validatePhoneIN`, `validateBankAccountIN`. Accept `{ language?: "en" | "hi" }`.
   - **Tax, IST Dates & Exact-Paise INR**: `calculateGstTdsPaise` (exact BigInt integer-paise FY 2026-27 GST, TDS `194J`/`194J_TECH`/`194C`/`194C_IND`/`194H`/`194R`, Sec 206AA 20% missing-PAN floor, Sec 194R ₹20,000 FY cumulative catch-up, CBDT Circular 23/2017 TDS-never-on-GST, ITA 2025 `Section 393(1)` labels); `calculateGSTSplit`; `calculateTDS`; `todayIST`; `formatISTDate` (`en-IN` / `hi-IN`); `rupeesToPaise`; `paiseToRupees`; `formatPaiseInr`; `formatInrCompact`; `CASH_80G_LIMIT_PAISE` (`200_000`); `isCashDonationOver80GCap`; `resolveIncomeTaxActLabel` (`2026-04-01` IST cutoff); `formatLakhs`; `formatCrores`.
   - **NPCI UPI**: `generateUpiPayUri({ upiId, payeeName, amount, transactionNote })`, `validateUpiId(upiId)` → `{ isValid, error? }`, `parseUpiPayUri(uri)`.
   - **Regional Data & WhatsApp**: `INDIA_STATES`, `INDIA_CITIES`, `INDIAN_LANGUAGES`, WhatsApp deep-link builders.

2. **`@abeta.dev/india/react` (`'use client'`)**:
   - `AmountSummaryCardIndia` — Interactive GST breakdown card with CGST/SGST vs IGST display.
   - `UpiQrCard` — Retail/portal UPI counter standee card accepting `upiId`, `payeeName`, `amount`, `transactionNote`.
   - `LanguageToggle` & `BilingualTooltip` — English/Hindi regional UX helpers.

## Common Pitfalls to Avoid

- Pass `upiId` (NOT `payeeVpa`) to `generateUpiPayUri` and `UpiQrCard`.
- `validateGSTIN` returns `undefined` on success (form-validator convention), whereas `validateUpiId` returns `{ isValid: boolean, error?: string }`.
- Never import `@abeta.dev/india/react` inside React Server Components or Node-only workers; keep pure server logic on `@abeta.dev/india`.
