/**
 * @file tax.ts — India GST and statutory TDS calculation utilities.
 *
 * Includes backward-compatible rupee calculators (`calculateGSTSplit`, `calculateTDS`)
 * and exact integer-paise FY 2026-27 GST/TDS + Section 194R barter/benefit engine
 * (`calculateGstTdsPaise`) with zero floating-point drift and zero React/DOM deps.
 */

import {
  paiseToRupees,
  resolveIncomeTaxActLabel,
  rupeesToPaise,
  todayIST,
  type IstDateInput,
} from "./datetime-money";
import {
  BPS_DENOMINATOR,
  FY_2026_27_TDS_SECTIONS,
  ITA_2025_EFFECTIVE_IST,
  roundHalfUpDiv,
  SECTION_194R_THRESHOLD_PAISE,
  SECTION_206AA_194OQ_MIN_RATE_BPS,
  SECTION_206AA_MIN_RATE_BPS,
  type CanonicalTdsSectionCode,
  type TdsSectionCode,
  type TdsSectionMetadata,
} from "./tds-registry";

export {
  FY_2026_27_TDS_SECTIONS,
  SECTION_194R_THRESHOLD_PAISE,
  SECTION_206AA_194OQ_MIN_RATE_BPS,
  SECTION_206AA_MIN_RATE_BPS,
  type CanonicalTdsSectionCode,
  type TdsSectionCode,
  type TdsSectionMetadata,
};

export interface GSTCalculationResult {
  baseAmount: number;
  totalTax: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalPayable: number;
}

/**
 * Calculates GST components based on rate, tax inclusivity, and intra vs inter-state trade.
 *
 * @param amount - Base cost (or tax-inclusive price)
 * @param taxRate - GST rate percentage (e.g. 18 for 18%)
 * @param isIntraState - True if intra-state (split CGST 50% / SGST 50%), false for inter-state (100% IGST)
 * @param isTaxInclusive - True if the provided amount already includes GST
 */
export function calculateGSTSplit(
  amount: number,
  taxRate: number = 18,
  isIntraState: boolean = true,
  isTaxInclusive: boolean = false
): GSTCalculationResult {
  const rawAmountPaise = Math.max(0, rupeesToPaise(amount));
  const gstRateBps = percentToBps(taxRate);
  const gst = decomposeGstPaise(rawAmountPaise, gstRateBps, isIntraState, isTaxInclusive);

  return {
    baseAmount: paiseToRupees(gst.basePaise),
    totalTax: paiseToRupees(gst.totalGstPaise),
    cgstAmount: paiseToRupees(gst.cgstPaise),
    sgstAmount: paiseToRupees(gst.sgstPaise),
    igstAmount: paiseToRupees(gst.igstPaise),
    totalPayable: paiseToRupees(gst.grossInvoicePaise),
  };
}

/**
 * Calculates Tax Deducted at Source (TDS) on base amount using exact BigInt paise arithmetic.
 */
export function calculateTDS(baseAmount: number, tdsPercentage: number): number {
  const basePaise = Math.max(0, rupeesToPaise(baseAmount));
  const rateBps = percentToBps(tdsPercentage);
  if (basePaise <= 0 || rateBps <= 0) return 0;
  return paiseToRupees(computeBpsTaxPaise(basePaise, rateBps));
}

// ─── Exact Integer-Paise FY 2026-27 GST / TDS & Section 194R Engine ─────────

export interface CalculateGstTdsPaiseInput {
  /** Monetary cash consideration in integer paise (exclusive base or inclusive gross). */
  amountPaise: number;
  /** GST rate percentage (e.g. `18`, `12`, `5`, `0`). Defaults to `18`. */
  gstRatePercent?: number | undefined;
  /** `true` splits CGST/SGST (50/50 exact paise); `false` assigns 100% IGST. Defaults to `true`. */
  isIntraState?: boolean | undefined;
  /** `true` if `amountPaise` already includes GST. Defaults to `false`. */
  isTaxInclusive?: boolean | undefined;
  /** FY 2026-27 statutory TDS section. Defaults to `"none"`. */
  tdsSection?: TdsSectionCode | undefined;
  /** Optional explicit TDS rate percentage override (e.g. lower deduction certificate). */
  tdsRatePercentOverride?: number | undefined;
  /** Set `false` when recipient has not furnished a valid PAN (enforces Section 206AA 20% floor). Defaults to `true`. */
  hasPan?: boolean | undefined;
  /** Non-monetary barter / benefit / perquisite fair market value in integer paise. Defaults to `0`. */
  barterBenefitPaise?: number | undefined;
  /** Cumulative FY barter benefits already given to the same recipient in integer paise. Defaults to `0`. */
  priorFYBarterBenefitPaise?: number | undefined;
  /** Settlement date in IST for resolving Income-tax Act, 1961 vs. 2025 labels. Defaults to `"2026-04-01"`. */
  asOfDate?: IstDateInput | undefined;
}

export interface GstTdsPaiseResult {
  basePaise: number;
  gstRateBps: number;
  totalGstPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  /** Always strictly equals `basePaise + totalGstPaise`. */
  grossInvoicePaise: number;
  tdsSection: CanonicalTdsSectionCode;
  /** Effective cash TDS rate in integer basis points (never applied to GST). */
  tdsRateBps: number;
  /** TDS deducted strictly on `basePaise` (CBDT Circular 23/2017 invariant). */
  cashTdsPaise: number;
  barterBenefitPaise: number;
  cumulativeFYBarterPaise: number;
  /** `true` when `cumulativeFYBarterPaise > SECTION_194R_THRESHOLD_PAISE` (`₹20,000`). */
  section194RTriggered: boolean;
  section194RTaxablePaise: number;
  section194RTdsPaise: number;
  /** Always strictly equals `cashTdsPaise + section194RTdsPaise`. */
  totalTdsPaise: number;
  /** Net cash payable after withholding (`Math.max(0, grossInvoicePaise - totalTdsPaise)`). */
  netCashPayablePaise: number;
  /** Unrecovered TDS shortfall when `totalTdsPaise > grossInvoicePaise` (e.g. Section 194R catch-up exceeding cash payout). */
  tdsShortfallPaise: number;
  statutoryLabel: string;
  /** Date-aware challan code (4-digit ITNS 281N TRACES code on/after `2026-04-01` IST, legacy ITNS 281 code prior). */
  challanCode: string;
}

const MAX_SAFE_BIGINT = 9007199254740991n;

function assertSafePaise(value: bigint): number {
  if (value > MAX_SAFE_BIGINT || value < -MAX_SAFE_BIGINT) {
    throw new RangeError(`Paise overflow: ${value}`);
  }
  return Number(value);
}

function toNonNegIntPaise(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0;
  return assertSafePaise(BigInt(Math.trunc(value)));
}

function percentToBps(percent: number | undefined): number {
  if (typeof percent !== "number" || !Number.isFinite(percent) || percent <= 0) return 0;
  return Math.round(percent * 100);
}

function safeAddPaise(a: number, b: number): number {
  return assertSafePaise(BigInt(a) + BigInt(b));
}

function roundDivBigInt(numerator: bigint, denominator: bigint): number {
  return assertSafePaise(roundHalfUpDiv(numerator, denominator));
}

function resolveChallanCode(
  asOfDate: IstDateInput,
  meta: Readonly<TdsSectionMetadata>
): string {
  const istDate = todayIST(asOfDate);
  if (!istDate || istDate < ITA_2025_EFFECTIVE_IST) {
    return meta.legacyChallanCode;
  }
  return meta.challanCode;
}

const TDS_SECTION_REGISTRY: ReadonlyMap<string, Readonly<TdsSectionMetadata>> = new Map(
  Object.entries(FY_2026_27_TDS_SECTIONS)
);

function resolveTdsSectionMetadata(section: TdsSectionCode): Readonly<TdsSectionMetadata> {
  const meta = TDS_SECTION_REGISTRY.get(section);
  if (!meta) {
    throw new RangeError(`Unsupported TDS section: "${String(section)}"`);
  }
  return meta;
}

interface DecomposedGstPaise {
  basePaise: number;
  totalGstPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  grossInvoicePaise: number;
}

function decomposeGstPaise(
  rawAmountPaise: number,
  gstRateBps: number,
  isIntraState: boolean,
  isTaxInclusive: boolean
): DecomposedGstPaise {
  let basePaise = rawAmountPaise;
  let totalGstPaise = 0;

  if (gstRateBps > 0 && rawAmountPaise > 0 && isIntraState) {
    // Intra-state CGST and SGST are each levied at half the rate and rounded separately
    // (parity with go-fintech-india), so both heads are always equal.
    const halfRateDenominator = isTaxInclusive
      ? 2n * (BPS_DENOMINATOR + BigInt(gstRateBps))
      : 2n * BPS_DENOMINATOR;
    const headPaise = roundDivBigInt(BigInt(rawAmountPaise) * BigInt(gstRateBps), halfRateDenominator);
    totalGstPaise = safeAddPaise(headPaise, headPaise);
    if (isTaxInclusive) {
      basePaise = rawAmountPaise - totalGstPaise;
    }
    return {
      basePaise,
      totalGstPaise,
      cgstPaise: headPaise,
      sgstPaise: headPaise,
      igstPaise: 0,
      grossInvoicePaise: safeAddPaise(basePaise, totalGstPaise),
    };
  }

  if (gstRateBps > 0 && rawAmountPaise > 0) {
    if (isTaxInclusive) {
      // CGST Rule 35 parity with go-fintech-india CalculateTaxableFromInclusive:
      // totalGstPaise = round_half_up(gross * rateBps / (10000 + rateBps)), base = gross - totalGstPaise
      totalGstPaise = roundDivBigInt(
        BigInt(rawAmountPaise) * BigInt(gstRateBps),
        BPS_DENOMINATOR + BigInt(gstRateBps)
      );
      basePaise = rawAmountPaise - totalGstPaise;
    } else {
      totalGstPaise = roundDivBigInt(
        BigInt(rawAmountPaise) * BigInt(gstRateBps),
        BPS_DENOMINATOR
      );
    }
  }

  const cgstPaise = isIntraState ? Math.floor(totalGstPaise / 2) : 0;
  const sgstPaise = isIntraState ? totalGstPaise - cgstPaise : 0;
  const igstPaise = isIntraState ? 0 : totalGstPaise;

  return {
    basePaise,
    totalGstPaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    grossInvoicePaise: safeAddPaise(basePaise, totalGstPaise),
  };
}

function applySection206AAFloor(
  rateBps: number,
  hasPan: boolean,
  noPanMinRateBps: number = SECTION_206AA_MIN_RATE_BPS
): number {
  if (hasPan) {
    return rateBps;
  }
  return Math.max(rateBps, noPanMinRateBps);
}

function resolveEffectiveCashTdsBps(
  tdsSection: CanonicalTdsSectionCode,
  configuredBps: number,
  hasPan: boolean,
  noPanMinRateBps: number
): number {
  if (tdsSection === "none" || tdsSection === "194R") {
    return 0;
  }
  return applySection206AAFloor(configuredBps, hasPan, noPanMinRateBps);
}

function computeBpsTaxPaise(taxablePaise: number, rateBps: number): number {
  if (taxablePaise <= 0 || rateBps <= 0) {
    return 0;
  }
  return roundDivBigInt(BigInt(taxablePaise) * BigInt(rateBps), BPS_DENOMINATOR);
}

interface Section194RCalculation {
  barterBenefitPaise: number;
  cumulativeFYBarterPaise: number;
  section194RTriggered: boolean;
  section194RTaxablePaise: number;
  section194RRateBps: number;
  section194RTdsPaise: number;
}

function calculateSection194RPaise(
  input: CalculateGstTdsPaiseInput,
  basePaise: number,
  tdsSection: CanonicalTdsSectionCode,
  isStandalone194R: boolean,
  configuredBps: number,
  hasPan: boolean
): Section194RCalculation {
  const barterBenefitPaise = isStandalone194R
    ? basePaise
    : toNonNegIntPaise(input.barterBenefitPaise);
  const priorFYBarterBenefitPaise = toNonNegIntPaise(input.priorFYBarterBenefitPaise);
  const cumulativeFYBarterPaise = safeAddPaise(priorFYBarterBenefitPaise, barterBenefitPaise);
  const section194RTriggered =
    barterBenefitPaise > 0 && cumulativeFYBarterPaise > SECTION_194R_THRESHOLD_PAISE;

  const base194RBps =
    tdsSection === "194R" && input.tdsRatePercentOverride !== undefined
      ? configuredBps
      : FY_2026_27_TDS_SECTIONS["194R"].defaultRateBps;
  const section194RRateBps = applySection206AAFloor(base194RBps, hasPan);

  let section194RTaxablePaise = 0;
  if (section194RTriggered) {
    // Under CBDT Circular 12/2022, crossing ₹20,000 mid-FY taxes the aggregate FY benefit;
    // once prior FY benefits already exceeded ₹20,000, only the incremental benefit is taxed.
    section194RTaxablePaise =
      priorFYBarterBenefitPaise > SECTION_194R_THRESHOLD_PAISE
        ? barterBenefitPaise
        : cumulativeFYBarterPaise;
  }

  return {
    barterBenefitPaise,
    cumulativeFYBarterPaise,
    section194RTriggered,
    section194RTaxablePaise,
    section194RRateBps,
    section194RTdsPaise: computeBpsTaxPaise(section194RTaxablePaise, section194RRateBps),
  };
}

/**
 * Pure integer-paise FY 2026-27 GST/TDS & Section 194R barter/benefit calculator.
 *
 * Guarantees:
 * - Zero floating-point drift (BigInt half-up rounding in basis points).
 * - Exact paise conservation: `basePaise + totalGstPaise === grossInvoicePaise`
 *   and `cgstPaise + sgstPaise + igstPaise === totalGstPaise`.
 * - TDS-never-on-GST invariant (CBDT Circular 23/2017): cash TDS applies strictly
 *   to `basePaise`, never to GST.
 * - Section 194R ₹20,000 (`2,000,000` paise) annual cumulative barter threshold
 *   with automatic catch-up when crossing the FY threshold mid-year.
 */
export function calculateGstTdsPaise(input: CalculateGstTdsPaiseInput): GstTdsPaiseResult {
  const rawAmountPaise = toNonNegIntPaise(input.amountPaise);
  const gstRateBps = percentToBps(input.gstRatePercent ?? 18);
  const isIntraState = input.isIntraState ?? true;
  const isTaxInclusive = input.isTaxInclusive ?? false;
  const rawTdsSection: TdsSectionCode = input.tdsSection ?? "none";
  const hasPan = input.hasPan ?? true;
  const asOfDate: IstDateInput = input.asOfDate ?? "2026-04-01";

  const gst = decomposeGstPaise(rawAmountPaise, gstRateBps, isIntraState, isTaxInclusive);
  const meta = resolveTdsSectionMetadata(rawTdsSection);
  const tdsSection: CanonicalTdsSectionCode = meta.section;
  const configuredBps =
    input.tdsRatePercentOverride !== undefined
      ? percentToBps(input.tdsRatePercentOverride)
      : meta.defaultRateBps;

  const isStandalone194R = tdsSection === "194R" && input.barterBenefitPaise === undefined;
  const effectiveCashTdsBps = resolveEffectiveCashTdsBps(
    tdsSection,
    configuredBps,
    hasPan,
    meta.noPanMinRateBps
  );
  const cashTdsPaise = computeBpsTaxPaise(gst.basePaise, effectiveCashTdsBps);

  const sec194R = calculateSection194RPaise(
    input,
    gst.basePaise,
    tdsSection,
    isStandalone194R,
    configuredBps,
    hasPan
  );

  const totalTdsPaise = safeAddPaise(cashTdsPaise, sec194R.section194RTdsPaise);
  const netCashPayablePaise = Math.max(0, gst.grossInvoicePaise - totalTdsPaise);
  const tdsShortfallPaise = Math.max(0, totalTdsPaise - gst.grossInvoicePaise);

  const labelMeta =
    tdsSection === "none" && sec194R.section194RTriggered
      ? FY_2026_27_TDS_SECTIONS["194R"]
      : meta;
  const statutoryLabel = labelMeta.section1961
    ? resolveIncomeTaxActLabel(asOfDate, labelMeta.section1961, labelMeta.section2025)
    : "";

  let reportedTdsRateBps = effectiveCashTdsBps;
  if (tdsSection === "194R") {
    reportedTdsRateBps = sec194R.section194RTriggered ? sec194R.section194RRateBps : 0;
  }

  return {
    basePaise: gst.basePaise,
    gstRateBps,
    totalGstPaise: gst.totalGstPaise,
    cgstPaise: gst.cgstPaise,
    sgstPaise: gst.sgstPaise,
    igstPaise: gst.igstPaise,
    grossInvoicePaise: gst.grossInvoicePaise,
    tdsSection,
    tdsRateBps: reportedTdsRateBps,
    cashTdsPaise,
    barterBenefitPaise: sec194R.barterBenefitPaise,
    cumulativeFYBarterPaise: sec194R.cumulativeFYBarterPaise,
    section194RTriggered: sec194R.section194RTriggered,
    section194RTaxablePaise: sec194R.section194RTaxablePaise,
    section194RTdsPaise: sec194R.section194RTdsPaise,
    totalTdsPaise,
    netCashPayablePaise,
    tdsShortfallPaise,
    statutoryLabel,
    challanCode: resolveChallanCode(asOfDate, labelMeta),
  };
}
