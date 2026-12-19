/**
 * @file statutory-vectors.ts — Versioned FY 2025-26 / FY 2026-27 India GST & TDS
 * BigInt-paise engine with statutory citations and cross-repo golden-vector parity
 * with `Abeta-dev/go-fintech-india` (`schema_version: 1`, `v0.12.0`).
 *
 * Verification honesty:
 *   - No rate, threshold, or payment code here is tagged `"official"` because
 *     gazette/TRACES portal primary texts were not directly retrieved when authoring
 *     the shared fixtures. Verify against TRACES/CBDT before statutory filing.
 *
 * Pure RSC/Node-safe module: zero React, zero DOM, exact BigInt arithmetic.
 */

export type TaxYearKey = "FY2025-26" | "FY2026-27";
export type GoverningAct = "CGST_ACT_2017" | "ITA_1961" | "ITA_2025";
export type VerificationLevel = "arithmetic" | "library" | "secondary";
export type SupplyType = "INTRA_STATE" | "INTER_STATE";

export type StatutoryErrorCode =
  | "ErrNegativeTaxableAmount"
  | "ErrInvalidGSTRate"
  | "ErrGSTAmountOverflow"
  | "ErrNegativeTDSAmount"
  | "ErrUnsupportedTDSSection"
  | "ErrAmbiguousTDSSection"
  | "ErrDeducteeKindRequired"
  | "ErrUnknownTDSPaymentSection"
  | "ErrUnknownDeducteeKind";

/** Typed error matching canonical `go-fintech-india` error names via `.name` / `.code`. */
export class StatutoryCalculationError extends Error {
  public readonly code: StatutoryErrorCode;

  constructor(code: StatutoryErrorCode, message?: string) {
    super(message ?? code);
    this.name = code;
    this.code = code;
  }
}

export const MAX_INT64_PAISE = 9_223_372_036_854_775_807n;
const BPS_DENOMINATOR = 10_000n;
const ITA_2025_START_ISO = "2026-04-01";

/** Exact half-up integer division for non-negative BigInt numerators and positive denominators. */
function halfUpDiv(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator / 2n) / denominator;
}

function assertValidRateBps(rateBps: number): bigint {
  if (!Number.isInteger(rateBps) || rateBps < 0 || rateBps > 10_000) {
    throw new StatutoryCalculationError("ErrInvalidGSTRate", `Invalid GST rate in bps: ${rateBps}`);
  }
  return BigInt(rateBps);
}

/** Exact BigInt GST tax amount on a taxable base (half-up rounding to nearest paisa). */
export function calculateGstAmountBigInt(taxablePaise: bigint, rateBps: number): bigint {
  if (taxablePaise < 0n) {
    throw new StatutoryCalculationError("ErrNegativeTaxableAmount", "Taxable amount cannot be negative");
  }
  const rate = assertValidRateBps(rateBps);
  if (taxablePaise === 0n || rate === 0n) return 0n;
  return halfUpDiv(taxablePaise * rate, BPS_DENOMINATOR);
}

export interface GstInclusiveBigIntResult {
  taxablePaise: bigint;
  gstPaise: bigint;
}

/** Exact BigInt CGST Rule 35 reverse tax extraction from a tax-inclusive gross amount. */
export function calculateTaxableFromInclusiveBigInt(
  grossPaise: bigint,
  rateBps: number
): GstInclusiveBigIntResult {
  if (grossPaise < 0n) {
    throw new StatutoryCalculationError("ErrNegativeTaxableAmount", "Gross amount cannot be negative");
  }
  const rate = assertValidRateBps(rateBps);
  if (grossPaise === 0n || rate === 0n) {
    return { taxablePaise: grossPaise, gstPaise: 0n };
  }
  const gstPaise = halfUpDiv(grossPaise * rate, BPS_DENOMINATOR + rate);
  return { taxablePaise: grossPaise - gstPaise, gstPaise };
}

export interface GstByStateBigIntResult {
  supplyType: SupplyType;
  cgstPaise: bigint;
  sgstPaise: bigint;
  igstPaise: bigint;
  totalTaxPaise: bigint;
  totalInvoicePaise: bigint;
}

/** Exact BigInt intra-state (CGST/SGST) vs inter-state (IGST) split with int64 overflow guard. */
export function calculateGstByStateBigInt(
  taxablePaise: bigint,
  rateBps: number,
  sellerState: string,
  buyerState: string
): GstByStateBigIntResult {
  const totalTaxPaise = calculateGstAmountBigInt(taxablePaise, rateBps);
  const totalInvoicePaise = taxablePaise + totalTaxPaise;
  if (totalInvoicePaise > MAX_INT64_PAISE) {
    throw new StatutoryCalculationError("ErrGSTAmountOverflow", "Total invoice amount exceeds int64 paise range");
  }

  const isIntra = sellerState.trim().toUpperCase() === buyerState.trim().toUpperCase();
  if (isIntra) {
    const cgstPaise = totalTaxPaise / 2n;
    const sgstPaise = totalTaxPaise - cgstPaise;
    return {
      supplyType: "INTRA_STATE",
      cgstPaise,
      sgstPaise,
      igstPaise: 0n,
      totalTaxPaise,
      totalInvoicePaise,
    };
  }
  return {
    supplyType: "INTER_STATE",
    cgstPaise: 0n,
    sgstPaise: 0n,
    igstPaise: totalTaxPaise,
    totalTaxPaise,
    totalInvoicePaise,
  };
}

/** Exact BigInt CGST Section 170 half-up rounding to the nearest whole rupee (100 paise). */
export function roundToNearestRupeeBigInt(paise: bigint): bigint {
  if (paise < 0n) {
    throw new StatutoryCalculationError("ErrNegativeTaxableAmount", "Amount cannot be negative");
  }
  return halfUpDiv(paise, 100n) * 100n;
}

export interface StatutoryTdsSectionEntry {
  section: string;
  baseRateBps: number;
  noPanMinRateBps: number;
  singleLimitPaise: bigint | null;
  aggregateLimitPaise: bigint;
  /** When `true` (e.g. Section 194Q), TDS applies only to the excess above `aggregateLimitPaise`. */
  excessOnly?: boolean;
  statutoryCode1961: string;
  statutoryCode2025: string;
  citation1961: string;
  citation2025: string;
  verification: VerificationLevel;
}

export interface TaxYearTable {
  taxYear: TaxYearKey;
  taxYearStart: string;
  taxYearEnd: string;
  governingAct: GoverningAct;
  verification: VerificationLevel;
  note: string;
  sections: ReadonlyArray<Readonly<StatutoryTdsSectionEntry>>;
}

const TDS_SECTIONS_CORE: ReadonlyArray<Readonly<StatutoryTdsSectionEntry>> = Object.freeze([
  Object.freeze({
    section: "194C_IND",
    baseRateBps: 100,
    noPanMinRateBps: 2_000,
    singleLimitPaise: 3_000_000n,
    aggregateLimitPaise: 10_000_000n,
    statutoryCode1961: "194C",
    statutoryCode2025: "393(1)-1023",
    citation1961: "Income-tax Act, 1961 — Section 194C(1)/(5) (Individual/HUF, 1%)",
    citation2025: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1023 (194C Individual/HUF, 1%)",
    verification: "secondary",
  }),
  Object.freeze({
    section: "194C_OTH",
    baseRateBps: 200,
    noPanMinRateBps: 2_000,
    singleLimitPaise: 3_000_000n,
    aggregateLimitPaise: 10_000_000n,
    statutoryCode1961: "194C",
    statutoryCode2025: "393(1)-1024",
    citation1961: "Income-tax Act, 1961 — Section 194C(1)/(5) (Others, 2%)",
    citation2025: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1024 (194C Others, 2%)",
    verification: "secondary",
  }),
  Object.freeze({
    section: "194J_PROF",
    baseRateBps: 1_000,
    noPanMinRateBps: 2_000,
    singleLimitPaise: null,
    aggregateLimitPaise: 5_000_000n,
    statutoryCode1961: "194J(b)",
    statutoryCode2025: "393(1)-1027",
    citation1961: "Income-tax Act, 1961 — Section 194J(1)(b) (Professional fees, 10%, Rs 50,000)",
    citation2025: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1027 (194J(b) Professional fees, 10%)",
    verification: "secondary",
  }),
  Object.freeze({
    section: "194J_TECH",
    baseRateBps: 200,
    noPanMinRateBps: 2_000,
    singleLimitPaise: null,
    aggregateLimitPaise: 5_000_000n,
    statutoryCode1961: "194J(a)",
    statutoryCode2025: "393(1)-1026",
    citation1961: "Income-tax Act, 1961 — Section 194J(1)(a) (Technical services, 2%, Rs 50,000)",
    citation2025: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1026 (194J(a) Technical services, 2%)",
    verification: "secondary",
  }),
  Object.freeze({
    section: "194H",
    baseRateBps: 200,
    noPanMinRateBps: 2_000,
    singleLimitPaise: null,
    aggregateLimitPaise: 2_000_000n,
    statutoryCode1961: "194H",
    statutoryCode2025: "393(1)-1006",
    citation1961: "Income-tax Act, 1961 — Section 194H (Commission/brokerage, 2%, Rs 20,000)",
    citation2025: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1006 (194H Commission, 2%)",
    verification: "library",
  }),
  Object.freeze({
    section: "194I_PLANT",
    baseRateBps: 200,
    noPanMinRateBps: 2_000,
    singleLimitPaise: null,
    aggregateLimitPaise: 5_000_000n,
    statutoryCode1961: "194I(a)",
    statutoryCode2025: "393(1)-1008",
    citation1961: "Income-tax Act, 1961 — Section 194I(a) (Rent: plant/machinery, 2%, Rs 50,000)",
    citation2025: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1008 (194I(a) Plant/machinery, 2%)",
    verification: "library",
  }),
  Object.freeze({
    section: "194I_LAND",
    baseRateBps: 1_000,
    noPanMinRateBps: 2_000,
    singleLimitPaise: null,
    aggregateLimitPaise: 5_000_000n,
    statutoryCode1961: "194I(b)",
    statutoryCode2025: "393(1)-1009",
    citation1961: "Income-tax Act, 1961 — Section 194I(b) (Rent: land/building, 10%, Rs 50,000)",
    citation2025: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1009 (194I(b) Land/building, 10%)",
    verification: "library",
  }),
  Object.freeze({
    section: "194Q",
    baseRateBps: 10,
    noPanMinRateBps: 500,
    singleLimitPaise: null,
    aggregateLimitPaise: 500_000_000n,
    excessOnly: true,
    statutoryCode1961: "194Q",
    statutoryCode2025: "393(1)-1031",
    citation1961: "Income-tax Act, 1961 — Section 194Q (Purchase of goods, 0.1%, s.206AA 5% floor)",
    citation2025: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1031 (194Q Purchase of goods, 0.1%)",
    verification: "library",
  }),
  Object.freeze({
    section: "194O",
    baseRateBps: 10,
    noPanMinRateBps: 500,
    singleLimitPaise: null,
    aggregateLimitPaise: 50_000_000n,
    statutoryCode1961: "194O",
    statutoryCode2025: "393(1)-1035",
    citation1961: "Income-tax Act, 1961 — Section 194O (E-commerce operator, 0.1%, s.206AA 5% floor)",
    citation2025: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1035 (194O E-commerce, 0.1%)",
    verification: "library",
  }),
  Object.freeze({
    section: "194R",
    baseRateBps: 1_000,
    noPanMinRateBps: 2_000,
    singleLimitPaise: null,
    aggregateLimitPaise: 2_000_000n,
    statutoryCode1961: "194R",
    statutoryCode2025: "393(1)-1033",
    citation1961: "Income-tax Act, 1961 — Section 194R (Business benefit/perquisite, 10%, Rs 20,000)",
    citation2025: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1033 (194R Benefit/perquisite, 10%)",
    verification: "library",
  }),
]);

const SECTION_LOOKUP = new Map<string, Readonly<StatutoryTdsSectionEntry>>(
  TDS_SECTIONS_CORE.map((entry) => [entry.section, entry])
);

export const TAX_YEAR_TABLES: ReadonlyMap<TaxYearKey, Readonly<TaxYearTable>> = new Map<
  TaxYearKey,
  Readonly<TaxYearTable>
>([
  [
    "FY2025-26",
    Object.freeze<TaxYearTable>({
      taxYear: "FY2025-26",
      taxYearStart: "2025-04-01",
      taxYearEnd: "2026-03-31",
      governingAct: "ITA_1961",
      verification: "secondary",
      note: "Reflects Finance Act, 2025 and Finance (No. 2) Act, 2024; secondary/library verification only.",
      sections: TDS_SECTIONS_CORE,
    }),
  ],
  [
    "FY2026-27",
    Object.freeze<TaxYearTable>({
      taxYear: "FY2026-27",
      taxYearStart: "2026-04-01",
      taxYearEnd: "2027-03-31",
      governingAct: "ITA_2025",
      verification: "secondary",
      note: "Under Income-tax Act, 2025, Section 393(1)-xxxx payment codes apply; verify against TRACES/CBDT before filing.",
      sections: TDS_SECTIONS_CORE,
    }),
  ],
]);

/** Returns the versioned statutory TDS table for the requested financial year. */
export function getTdsTableForTaxYear(taxYear: TaxYearKey): Readonly<TaxYearTable> {
  const table = TAX_YEAR_TABLES.get(taxYear);
  if (!table) {
    throw new StatutoryCalculationError("ErrUnsupportedTDSSection", `Unsupported tax year: ${String(taxYear)}`);
  }
  return table;
}

export interface TdsThresholdBigIntInput {
  section: string;
  grossPaise: bigint;
  priorFyTotalPaise: bigint;
  pan: string;
  fyStartYear: number;
}

export interface TdsThresholdBigIntResult {
  thresholdExceeded: boolean;
  taxableBasePaise: bigint;
  baseRateBps: number;
  effectiveRateBps: number;
  section206aaApplied: boolean;
  tdsPaise: bigint;
  netPayablePaise: bigint;
  statutoryCode: string;
  citation: string;
  verification: VerificationLevel;
}

function resolveTaxableBasePaise(
  entry: Readonly<StatutoryTdsSectionEntry>,
  grossPaise: bigint,
  priorFyTotalPaise: bigint,
  cumulative: bigint,
  singleExceeded: boolean,
  aggregateExceeded: boolean
): bigint {
  // Section 194Q taxes strictly the excess above ₹50,00,000 (capped at current invoice gross).
  // Other sections catch up on the full cumulative FY total when crossing the aggregate threshold,
  // or tax the current invoice when already above the threshold (or exceeding a single-bill limit).
  if (entry.excessOnly) {
    const excess = cumulative - entry.aggregateLimitPaise;
    return excess < grossPaise ? excess : grossPaise;
  }
  return priorFyTotalPaise > entry.aggregateLimitPaise || (singleExceeded && !aggregateExceeded)
    ? grossPaise
    : cumulative;
}

/**
 * Exact BigInt TDS threshold calculation matching `go-fintech-india`
 * `CalculateTDSWithThreshold` across FY 2025-26 (`ITA_1961`) and FY 2026-27 (`ITA_2025`).
 */
export function calculateTdsWithThresholdBigInt({
  section,
  grossPaise,
  priorFyTotalPaise,
  pan,
  fyStartYear,
}: TdsThresholdBigIntInput): TdsThresholdBigIntResult {
  if (grossPaise < 0n || priorFyTotalPaise < 0n) {
    throw new StatutoryCalculationError("ErrNegativeTDSAmount", "TDS gross or prior total cannot be negative");
  }
  const entry = SECTION_LOOKUP.get(section.trim().toUpperCase());
  if (!entry) {
    throw new StatutoryCalculationError("ErrUnsupportedTDSSection", `Unsupported TDS section: ${section}`);
  }

  const isIta2025 = fyStartYear >= 2026;
  const statutoryCode = isIta2025 ? entry.statutoryCode2025 : entry.statutoryCode1961;
  const citation = isIta2025 ? entry.citation2025 : entry.citation1961;

  const cumulative = priorFyTotalPaise + grossPaise;
  const singleExceeded = entry.singleLimitPaise !== null && grossPaise > entry.singleLimitPaise;
  const aggregateExceeded = cumulative > entry.aggregateLimitPaise;
  const thresholdExceeded = grossPaise > 0n && (singleExceeded || aggregateExceeded);

  if (!thresholdExceeded) {
    return {
      thresholdExceeded: false,
      taxableBasePaise: 0n,
      baseRateBps: entry.baseRateBps,
      effectiveRateBps: 0,
      section206aaApplied: false,
      tdsPaise: 0n,
      netPayablePaise: grossPaise,
      statutoryCode,
      citation,
      verification: entry.verification,
    };
  }

  const taxableBasePaise = resolveTaxableBasePaise(
    entry,
    grossPaise,
    priorFyTotalPaise,
    cumulative,
    singleExceeded,
    aggregateExceeded
  );

  const hasPan = pan.trim().length > 0;
  const effectiveRateBps = hasPan ? entry.baseRateBps : Math.max(entry.baseRateBps, entry.noPanMinRateBps);
  const section206aaApplied = !hasPan && effectiveRateBps > entry.baseRateBps;
  const tdsPaise = halfUpDiv(taxableBasePaise * BigInt(effectiveRateBps), BPS_DENOMINATOR);

  return {
    thresholdExceeded: true,
    taxableBasePaise,
    baseRateBps: entry.baseRateBps,
    effectiveRateBps,
    section206aaApplied,
    tdsPaise,
    netPayablePaise: grossPaise - tdsPaise,
    statutoryCode,
    citation,
    verification: entry.verification,
  };
}

interface PaymentCodeSpec {
  canonicalSection: string;
  challanCode: string;
  citation: string;
  verification: VerificationLevel;
}

const FIXED_PAYMENT_CODES = new Map<string, Readonly<PaymentCodeSpec>>([
  [
    "194A",
    Object.freeze({
      canonicalSection: "194A",
      challanCode: "1021",
      citation: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1021 (194A Interest other than securities)",
      verification: "secondary",
    }),
  ],
  [
    "194J(A)",
    Object.freeze({
      canonicalSection: "194J(a)",
      challanCode: "1026",
      citation: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1026 (194J(a) Technical services)",
      verification: "secondary",
    }),
  ],
  [
    "194J(B)",
    Object.freeze({
      canonicalSection: "194J(b)",
      challanCode: "1027",
      citation: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1027 (194J(b) Professional fees)",
      verification: "secondary",
    }),
  ],
  [
    "194R",
    Object.freeze({
      canonicalSection: "194R",
      challanCode: "1033",
      citation: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1033 (194R Benefit/perquisite)",
      verification: "library",
    }),
  ],
  [
    "194H",
    Object.freeze({
      canonicalSection: "194H",
      challanCode: "1006",
      citation: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1006 (194H Commission/brokerage)",
      verification: "library",
    }),
  ],
  [
    "194I(A)",
    Object.freeze({
      canonicalSection: "194I(a)",
      challanCode: "1008",
      citation: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1008 (194I(a) Rent: plant/machinery)",
      verification: "library",
    }),
  ],
  [
    "194I(B)",
    Object.freeze({
      canonicalSection: "194I(b)",
      challanCode: "1009",
      citation: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1009 (194I(b) Rent: land/building)",
      verification: "library",
    }),
  ],
  [
    "194Q",
    Object.freeze({
      canonicalSection: "194Q",
      challanCode: "1031",
      citation: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1031 (194Q Purchase of goods)",
      verification: "library",
    }),
  ],
  [
    "194O",
    Object.freeze({
      canonicalSection: "194O",
      challanCode: "1035",
      citation: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1035 (194O E-commerce)",
      verification: "library",
    }),
  ],
]);

export interface TdsPaymentCodeResult {
  section: string;
  act: "ITA_1961" | "ITA_2025";
  paymentCode: string;
  challanCode: string;
  citation: string;
  verification: VerificationLevel;
}

/**
 * Resolves the FY 2026-27 Income-tax Act, 2025 `393(1)-xxxx` TDS payment code
 * (or empty code under `ITA_1961` prior to `2026-04-01`), matching `go-fintech-india`
 * `TDSPaymentCode` semantics and error names.
 */
export function resolveTdsPaymentCode(
  rawSection: string,
  deducteeKind: string,
  asOfDate: string
): TdsPaymentCodeResult {
  const normalized = rawSection.trim().toUpperCase();
  const kind = deducteeKind.trim().toUpperCase();

  if (normalized === "194J" || normalized === "194I") {
    throw new StatutoryCalculationError(
      "ErrAmbiguousTDSSection",
      `Section ${normalized} requires an explicit sub-clause (${normalized === "194J" ? "194J(a)/194J(b)" : "194I(a)/194I(b)"})`
    );
  }

  let spec: Readonly<PaymentCodeSpec> | undefined;
  if (normalized === "194C") {
    if (!kind) {
      throw new StatutoryCalculationError(
        "ErrDeducteeKindRequired",
        "Section 194C requires deducteeKind (INDIVIDUAL_HUF or OTHER)"
      );
    }
    if (kind === "INDIVIDUAL_HUF") {
      spec = {
        canonicalSection: "194C",
        challanCode: "1023",
        citation: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1023 (194C Individual/HUF)",
        verification: "secondary",
      };
    } else if (kind === "OTHER") {
      spec = {
        canonicalSection: "194C",
        challanCode: "1024",
        citation: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1024 (194C Others)",
        verification: "secondary",
      };
    } else {
      throw new StatutoryCalculationError("ErrUnknownDeducteeKind", `Unknown deductee kind: ${deducteeKind}`);
    }
  } else {
    spec = FIXED_PAYMENT_CODES.get(normalized);
  }

  if (!spec) {
    throw new StatutoryCalculationError("ErrUnknownTDSPaymentSection", `Unknown TDS payment section: ${rawSection}`);
  }

  const dateKey = asOfDate.trim().slice(0, 10);
  if (dateKey < ITA_2025_START_ISO) {
    return {
      section: spec.canonicalSection,
      act: "ITA_1961",
      paymentCode: "",
      challanCode: "",
      citation: `Income-tax Act, 1961 — Section ${spec.canonicalSection} (pre-2026-04-01; no 393(1) payment code)`,
      verification: "library",
    };
  }

  return {
    section: spec.canonicalSection,
    act: "ITA_2025",
    paymentCode: `393(1)-${spec.challanCode}`,
    challanCode: spec.challanCode,
    citation: spec.citation,
    verification: spec.verification,
  };
}
