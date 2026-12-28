/**
 * @file statutory-vectors.ts — Versioned FY 2025-26 / FY 2026-27 India GST & TDS
 * BigInt-paise engine with statutory citations and cross-repo golden-vector parity
 * with `Abeta-dev/go-fintech-india` (`schema_version: 1`, `v0.13.0`).
 *
 * Verification honesty:
 *   - No rate, threshold, or payment code here is tagged `"official"` because
 *     gazette/TRACES portal primary texts were not directly retrieved when authoring
 *     the shared fixtures. Verify against TRACES/CBDT before statutory filing.
 *
 * Pure RSC/Node-safe module: zero React, zero DOM, exact BigInt arithmetic.
 */

import { todayIST } from "./datetime-money";
import {
  BPS_DENOMINATOR,
  CANONICAL_TDS_SECTION_SPECS,
  ITA_2025_EFFECTIVE_IST,
  normalizePaymentCodeSectionKey,
  PAYMENT_CODE_ROUTES,
  roundHalfUpDiv,
  TDS_SECTION_SPEC_MAP,
  type DeducteeKind,
  type TdsSectionSpec,
  type VerificationLevel,
} from "./tds-registry";
import { isValidGSTINStateCode, validatePAN } from "./validators";

export type { DeducteeKind, VerificationLevel };
export type TaxYearKey = "FY2025-26" | "FY2026-27";
export type GoverningAct = "CGST_ACT_2017" | "ITA_1961" | "ITA_2025";
export type SupplyType = "INTRA_STATE" | "INTER_STATE";

export type StatutoryErrorCode =
  | "ErrNegativeTaxableAmount"
  | "ErrInvalidGSTRate"
  | "ErrGSTAmountOverflow"
  | "ErrInvalidStateCode"
  | "ErrNegativeTDSAmount"
  | "ErrTDSAmountOverflow"
  | "ErrInvalidFinancialYear"
  | "ErrInvalidDate"
  | "ErrInvalidPAN"
  | "ErrUnsupportedTDSSection"
  | "ErrAmbiguousTDSSection"
  | "ErrDeducteeKindRequired"
  | "ErrConflictingDeducteeKind"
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
const GST_CENTRE_JURISDICTION_CODE = "99";
const ISO_DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_TIMESTAMP_PREFIX_RE = /^(\d{4})-(\d{2})-(\d{2})T/;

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
  return roundHalfUpDiv(taxablePaise * rate, BPS_DENOMINATOR);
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
  const gstPaise = roundHalfUpDiv(grossPaise * rate, BPS_DENOMINATOR + rate);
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

/**
 * Exact BigInt intra-state (CGST/SGST) vs inter-state (IGST) split with state-code
 * validation and int64 overflow guard. Centre Jurisdiction (`"99"`) supplies are
 * always `INTER_STATE` (IGST), including `"99" -> "99"`. Intra-state CGST and SGST are
 * each computed at half the rate and rounded separately (parity with go-fintech-india),
 * so the two heads are always equal.
 */
export function calculateGstByStateBigInt(
  taxablePaise: bigint,
  rateBps: number,
  sellerState: string,
  buyerState: string
): GstByStateBigIntResult {
  if (taxablePaise < 0n) {
    throw new StatutoryCalculationError("ErrNegativeTaxableAmount", "Taxable amount cannot be negative");
  }
  const rate = assertValidRateBps(rateBps);
  const seller = sellerState.trim();
  const buyer = buyerState.trim();
  if (!isValidGSTINStateCode(seller) || !isValidGSTINStateCode(buyer)) {
    throw new StatutoryCalculationError(
      "ErrInvalidStateCode",
      `Invalid GST state code(s): seller="${sellerState}", buyer="${buyerState}"`
    );
  }
  const isIntra = seller === buyer && seller !== GST_CENTRE_JURISDICTION_CODE;
  let headPaise = 0n;
  let totalTaxPaise = 0n;
  if (taxablePaise > 0n && rate > 0n) {
    if (isIntra) {
      headPaise = roundHalfUpDiv(taxablePaise * rate, 2n * BPS_DENOMINATOR);
      totalTaxPaise = 2n * headPaise;
    } else {
      totalTaxPaise = roundHalfUpDiv(taxablePaise * rate, BPS_DENOMINATOR);
    }
  }
  const totalInvoicePaise = taxablePaise + totalTaxPaise;
  if (totalInvoicePaise > MAX_INT64_PAISE) {
    throw new StatutoryCalculationError("ErrGSTAmountOverflow", "Total invoice amount exceeds int64 paise range");
  }

  if (isIntra) {
    return {
      supplyType: "INTRA_STATE",
      cgstPaise: headPaise,
      sgstPaise: headPaise,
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

/**
 * Exact BigInt CGST Section 170 half-away-from-zero rounding to the nearest whole rupee (100 paise).
 * Supports both positive and negative amounts (e.g. `-12350n -> -12400n`, `-12349n -> -12300n`).
 */
export function roundToNearestRupeeBigInt(paise: bigint): bigint {
  let rupees = paise / 100n;
  const rem = paise % 100n;
  if (rem >= 50n) {
    rupees += 1n;
  } else if (rem <= -50n) {
    rupees -= 1n;
  }
  return rupees * 100n;
}

/**
 * Derives canonical `DeducteeKind` from the 4th (entity) character of a strictly validated PAN:
 * Individual (`'P'`) and HUF (`'H'`) map to `"INDIVIDUAL_HUF"`; all other valid ITD entity
 * codes (`'A'`, `'B'`, `'C'`, `'F'`, `'G'`, `'J'`, `'L'`, `'T'`) map to `"OTHER"`.
 */
export function deducteeKindFromPAN(pan: string): Exclude<DeducteeKind, ""> {
  if (typeof pan !== "string" || validatePAN(pan) !== undefined) {
    throw new StatutoryCalculationError("ErrInvalidPAN", `Invalid PAN: ${String(pan)}`);
  }
  const entityChar = pan.trim().toUpperCase().charAt(3);
  return entityChar === "P" || entityChar === "H" ? "INDIVIDUAL_HUF" : "OTHER";
}

export interface StatutoryTdsSectionEntry {
  section: string;
  baseRateBps: number;
  noPanMinRateBps: number;
  singleLimitPaise: bigint | null;
  monthlyLimitPaise: bigint | null;
  singleOrMonthlyLimitPaise: bigint;
  annualAggregateLimitPaise: bigint;
  /** Alias for `annualAggregateLimitPaise` retained for callers reading `aggregateLimitPaise`. */
  aggregateLimitPaise: bigint;
  /** When `true` (e.g. Section 194Q), TDS applies strictly to the excess above `annualAggregateLimitPaise`. */
  excessOnly?: boolean | undefined;
  /** When `true` (e.g. Section 194O), annual exemption applies strictly to valid Individual/HUF PANs. */
  indHufOnlyThreshold?: boolean | undefined;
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

function toStatutorySectionEntry(spec: Readonly<TdsSectionSpec>): Readonly<StatutoryTdsSectionEntry> {
  const singleOrMonthlyLimitPaise =
    spec.singleFA2025Paise > spec.monthlyFA2025Paise
      ? spec.singleFA2025Paise
      : spec.monthlyFA2025Paise;
  return Object.freeze({
    section: spec.section,
    baseRateBps: spec.baseRateBps,
    noPanMinRateBps: spec.noPanMinRateBps,
    singleLimitPaise: spec.singleFA2025Paise > 0n ? spec.singleFA2025Paise : null,
    monthlyLimitPaise: spec.monthlyFA2025Paise > 0n ? spec.monthlyFA2025Paise : null,
    singleOrMonthlyLimitPaise,
    annualAggregateLimitPaise: spec.annualFA2025Paise,
    aggregateLimitPaise: spec.annualFA2025Paise,
    ...(spec.excessOnly ? { excessOnly: true } : {}),
    ...(spec.indHufOnlyThreshold ? { indHufOnlyThreshold: true } : {}),
    statutoryCode1961: spec.statutoryCode1961,
    statutoryCode2025: spec.statutoryCode2025,
    citation1961: spec.citation1961,
    citation2025: spec.citation2025,
    verification: spec.verification,
  });
}

const TDS_SECTIONS_FA2025: ReadonlyArray<Readonly<StatutoryTdsSectionEntry>> = Object.freeze(
  CANONICAL_TDS_SECTION_SPECS.map(toStatutorySectionEntry)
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
      sections: TDS_SECTIONS_FA2025,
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
      sections: TDS_SECTIONS_FA2025,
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
  cumulativeAmountPaise: bigint;
  singleLimitPaise: bigint;
  monthlyLimitPaise: bigint;
  annualLimitPaise: bigint;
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

function resolveThresholdLimits(
  spec: Readonly<TdsSectionSpec>,
  fyStartYear: number,
  hasValidPan: boolean,
  normalizedPan: string
): { singleLimitPaise: bigint; monthlyLimitPaise: bigint; annualLimitPaise: bigint } {
  const isFA2025 = fyStartYear >= 2025;
  const singleLimitPaise = isFA2025 ? spec.singleFA2025Paise : spec.singlePreFA2025Paise;
  const monthlyLimitPaise = isFA2025 ? spec.monthlyFA2025Paise : 0n;
  let annualLimitPaise = isFA2025 ? spec.annualFA2025Paise : spec.annualPreFA2025Paise;

  if (spec.indHufOnlyThreshold) {
    const entityChar = hasValidPan ? normalizedPan.charAt(3) : "";
    if (entityChar !== "P" && entityChar !== "H") {
      annualLimitPaise = 0n;
    }
  }
  return { singleLimitPaise, monthlyLimitPaise, annualLimitPaise };
}

function resolveTaxableBasePaise(
  spec: Readonly<TdsSectionSpec>,
  grossPaise: bigint,
  priorFyTotalPaise: bigint,
  cumulativePaise: bigint,
  annualLimitPaise: bigint,
  annualExceeded: boolean
): bigint {
  if (spec.excessOnly) {
    const excess = cumulativePaise - annualLimitPaise;
    return excess < grossPaise ? excess : grossPaise;
  }
  if (annualExceeded && priorFyTotalPaise <= annualLimitPaise) {
    return cumulativePaise;
  }
  return grossPaise;
}

function validateTdsThresholdArgs(input: TdsThresholdBigIntInput): {
  spec: TdsSectionSpec;
  cumulativeAmountPaise: bigint;
} {
  if (input.grossPaise < 0n || input.priorFyTotalPaise < 0n) {
    throw new StatutoryCalculationError("ErrNegativeTDSAmount", "TDS gross or prior total cannot be negative");
  }
  if (!Number.isInteger(input.fyStartYear) || input.fyStartYear <= 0) {
    throw new StatutoryCalculationError("ErrInvalidFinancialYear", `Invalid financial year: ${String(input.fyStartYear)}`);
  }
  const normalizedSection =
    typeof input.section === "string" ? input.section.trim().toUpperCase() : "";
  const spec = TDS_SECTION_SPEC_MAP.get(normalizedSection);
  if (!spec) {
    throw new StatutoryCalculationError(
      "ErrUnsupportedTDSSection",
      `Unsupported TDS section: ${String(input.section)}`
    );
  }
  const cumulativeAmountPaise = input.priorFyTotalPaise + input.grossPaise;
  if (cumulativeAmountPaise > MAX_INT64_PAISE) {
    throw new StatutoryCalculationError("ErrTDSAmountOverflow", "Cumulative TDS amount exceeds int64 paise range");
  }
  return { spec, cumulativeAmountPaise };
}

function evaluateTdsThreshold(
  grossPaise: bigint,
  cumulativeAmountPaise: bigint,
  singleLimitPaise: bigint,
  monthlyLimitPaise: bigint,
  annualLimitPaise: bigint
): { thresholdExceeded: boolean; annualExceeded: boolean } {
  const periodLimitPaise = singleLimitPaise > monthlyLimitPaise ? singleLimitPaise : monthlyLimitPaise;
  const periodExceeded = periodLimitPaise > 0n && grossPaise > periodLimitPaise;
  const annualExceeded = grossPaise > 0n && annualLimitPaise > 0n && cumulativeAmountPaise > annualLimitPaise;
  const noLimitTriggered = grossPaise > 0n && periodLimitPaise === 0n && annualLimitPaise === 0n;
  return {
    thresholdExceeded: periodExceeded || annualExceeded || noLimitTriggered,
    annualExceeded,
  };
}

/**
 * Exact BigInt TDS threshold calculation matching `go-fintech-india`
 * `CalculateTDSWithThreshold` across pre-FA2024, FY 2024-25, FY 2025-26 (`ITA_1961`),
 * and FY 2026-27+ (`ITA_2025`).
 */
export function calculateTdsWithThresholdBigInt(
  input: TdsThresholdBigIntInput
): TdsThresholdBigIntResult {
  const { grossPaise, priorFyTotalPaise, pan, fyStartYear } = input;
  const { spec, cumulativeAmountPaise } = validateTdsThresholdArgs(input);

  const normalizedPan = typeof pan === "string" ? pan.trim().toUpperCase() : "";
  const hasValidPan = typeof pan === "string" && validatePAN(pan) === undefined;
  const { singleLimitPaise, monthlyLimitPaise, annualLimitPaise } = resolveThresholdLimits(
    spec,
    fyStartYear,
    hasValidPan,
    normalizedPan
  );

  const isIta2025 = fyStartYear >= 2026;
  const statutoryCode = isIta2025 ? spec.statutoryCode2025 : spec.statutoryCode1961;
  const citation = isIta2025 ? spec.citation2025 : spec.citation1961;
  const baseRateBps =
    spec.preFA2024RateBps !== undefined && fyStartYear <= 2023 ? spec.preFA2024RateBps : spec.baseRateBps;

  const { thresholdExceeded, annualExceeded } = evaluateTdsThreshold(
    grossPaise,
    cumulativeAmountPaise,
    singleLimitPaise,
    monthlyLimitPaise,
    annualLimitPaise
  );

  if (!thresholdExceeded) {
    return {
      thresholdExceeded: false,
      cumulativeAmountPaise,
      singleLimitPaise,
      monthlyLimitPaise,
      annualLimitPaise,
      taxableBasePaise: 0n,
      baseRateBps,
      effectiveRateBps: 0,
      section206aaApplied: false,
      tdsPaise: 0n,
      netPayablePaise: grossPaise,
      statutoryCode,
      citation,
      verification: spec.verification,
    };
  }

  const taxableBasePaise = resolveTaxableBasePaise(
    spec,
    grossPaise,
    priorFyTotalPaise,
    cumulativeAmountPaise,
    annualLimitPaise,
    annualExceeded
  );
  const effectiveRateBps = hasValidPan ? baseRateBps : Math.max(baseRateBps, spec.noPanMinRateBps);
  const section206aaApplied = !hasValidPan;
  const tdsPaise = roundHalfUpDiv(taxableBasePaise * BigInt(effectiveRateBps), BPS_DENOMINATOR);

  return {
    thresholdExceeded: true,
    cumulativeAmountPaise,
    singleLimitPaise,
    monthlyLimitPaise,
    annualLimitPaise,
    taxableBasePaise,
    baseRateBps,
    effectiveRateBps,
    section206aaApplied,
    tdsPaise,
    netPayablePaise: grossPaise - tdsPaise,
    statutoryCode,
    citation,
    verification: spec.verification,
  };
}

export interface TdsPaymentCodeResult {
  section: string;
  deducteeKind: DeducteeKind;
  act: "ITA_1961" | "ITA_2025";
  paymentCode: string;
  challanCode: string;
  citation: string;
  verification: VerificationLevel;
}

function isRealCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

function parseStrictAsOfDateIst(asOfDate: string | Date): string {
  if (asOfDate instanceof Date) {
    if (!Number.isFinite(asOfDate.getTime())) {
      throw new StatutoryCalculationError("ErrInvalidDate", "Invalid Date instance for asOfDate");
    }
    return todayIST(asOfDate);
  }
  if (typeof asOfDate !== "string") {
    throw new StatutoryCalculationError("ErrInvalidDate", `Invalid asOfDate: ${String(asOfDate)}`);
  }
  const trimmed = asOfDate.trim();
  const dateOnlyMatch = ISO_DATE_ONLY_RE.exec(trimmed);
  if (dateOnlyMatch) {
    const [, yStr, mStr, dStr] = dateOnlyMatch;
    if (!isRealCalendarDate(Number(yStr), Number(mStr), Number(dStr))) {
      throw new StatutoryCalculationError("ErrInvalidDate", `Invalid calendar date: ${asOfDate}`);
    }
    return trimmed;
  }
  const tsPrefix = ISO_TIMESTAMP_PREFIX_RE.exec(trimmed);
  if (tsPrefix) {
    const [, yStr, mStr, dStr] = tsPrefix;
    if (!isRealCalendarDate(Number(yStr), Number(mStr), Number(dStr))) {
      throw new StatutoryCalculationError("ErrInvalidDate", `Invalid calendar date in timestamp: ${asOfDate}`);
    }
    const resolvedIst = todayIST(trimmed);
    if (resolvedIst) {
      return resolvedIst;
    }
  }
  throw new StatutoryCalculationError("ErrInvalidDate", `Invalid asOfDate format: ${asOfDate}`);
}

function isValidDeducteeKind(kind: string): kind is DeducteeKind {
  return kind === "" || kind === "INDIVIDUAL_HUF" || kind === "OTHER";
}

/**
 * Resolves the FY 2026-27 Income-tax Act, 2025 `393(1)-xxxx` TDS payment code
 * (or empty code under `ITA_1961` prior to `2026-04-01` IST), matching `go-fintech-india`
 * `TDSPaymentCode` semantics, route table, citations, and error codes.
 */
export function resolveTdsPaymentCode(
  rawSection: string,
  deducteeKind: string,
  asOfDate: string | Date
): TdsPaymentCodeResult {
  const dateKey = parseStrictAsOfDateIst(asOfDate);

  if (typeof rawSection !== "string") {
    throw new StatutoryCalculationError(
      "ErrUnknownTDSPaymentSection",
      `Unknown TDS payment section: ${String(rawSection)}`
    );
  }
  const normalizedSection = normalizePaymentCodeSectionKey(rawSection);
  const route = PAYMENT_CODE_ROUTES.get(normalizedSection);
  if (!route) {
    throw new StatutoryCalculationError("ErrUnknownTDSPaymentSection", `Unknown TDS payment section: ${rawSection}`);
  }

  if (typeof deducteeKind !== "string") {
    throw new StatutoryCalculationError(
      "ErrUnknownDeducteeKind",
      `Unknown deductee kind: ${String(deducteeKind)}`
    );
  }
  const normalizedKind = deducteeKind.trim().toUpperCase();
  if (!isValidDeducteeKind(normalizedKind)) {
    throw new StatutoryCalculationError("ErrUnknownDeducteeKind", `Unknown deductee kind: ${deducteeKind}`);
  }
  if (route.ambiguous) {
    throw new StatutoryCalculationError(
      "ErrAmbiguousTDSSection",
      `Section ${route.canonical} requires an explicit sub-clause`
    );
  }
  if (route.byKind && normalizedKind === "") {
    throw new StatutoryCalculationError(
      "ErrDeducteeKindRequired",
      `Section ${route.canonical} requires deducteeKind (INDIVIDUAL_HUF or OTHER)`
    );
  }
  if (route.impliedKind !== "" && normalizedKind !== "" && normalizedKind !== route.impliedKind) {
    throw new StatutoryCalculationError(
      "ErrConflictingDeducteeKind",
      `Section ${rawSection} implies deducteeKind ${route.impliedKind}, conflicting with ${normalizedKind}`
    );
  }

  const resolvedKind: DeducteeKind = route.impliedKind || normalizedKind;

  if (dateKey < ITA_2025_EFFECTIVE_IST) {
    return {
      section: route.canonical,
      deducteeKind: resolvedKind,
      act: "ITA_1961",
      paymentCode: "",
      challanCode: "",
      citation: route.citation1961,
      verification: "library",
    };
  }

  const spec = route.byKind && resolvedKind === "INDIVIDUAL_HUF" ? route.ind : route.direct;
  if (!spec) {
    throw new StatutoryCalculationError("ErrUnknownTDSPaymentSection", `Unconfigured payment code route: ${rawSection}`);
  }
  return {
    section: route.canonical,
    deducteeKind: resolvedKind,
    act: "ITA_2025",
    paymentCode: spec.paymentCode,
    challanCode: spec.challanCode,
    citation: spec.citation2025,
    verification: route.verification,
  };
}
