/**
 * @file tax.ts — India GST and statutory TDS calculation utilities.
 *
 * Includes backward-compatible rupee calculators (`calculateGSTSplit`, `calculateTDS`)
 * and exact integer-paise FY 2026-27 GST/TDS + Section 194R barter/benefit engine
 * (`calculateGstTdsPaise`) with zero floating-point drift and zero React/DOM deps.
 */

import { resolveIncomeTaxActLabel, todayIST, type IstDateInput } from "./datetime-money";

const ITA_2025_EFFECTIVE_IST = "2026-04-01";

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
  const rate = Math.max(0, taxRate);
  let baseAmount = 0;
  let totalTax = 0;

  if (isTaxInclusive) {
    baseAmount = amount / (1 + rate / 100);
    totalTax = amount - baseAmount;
  } else {
    baseAmount = amount;
    totalTax = amount * (rate / 100);
  }

  let cgstAmount = 0;
  let sgstAmount = 0;
  let igstAmount = 0;

  if (isIntraState) {
    cgstAmount = totalTax / 2;
    sgstAmount = totalTax / 2;
  } else {
    igstAmount = totalTax;
  }

  return {
    baseAmount,
    totalTax,
    cgstAmount,
    sgstAmount,
    igstAmount,
    totalPayable: baseAmount + totalTax,
  };
}

/**
 * Calculates Tax Deducted at Source (TDS) on base amount.
 */
export function calculateTDS(baseAmount: number, tdsPercentage: number): number {
  if (tdsPercentage <= 0) return 0;
  return baseAmount * (tdsPercentage / 100);
}

// ─── Exact Integer-Paise FY 2026-27 GST / TDS & Section 194R Engine ─────────

/**
 * Annual aggregate threshold (`₹20,000` = `2,000,000` paise) above which
 * TDS @ 10% applies on business benefits/perquisites/barter under Section 194R
 * (Income-tax Act, 2025 Section 393(1)).
 */
export const SECTION_194R_THRESHOLD_PAISE = 2_000_000;

/** Statutory Section 206AA higher TDS rate (20% = 2,000 bps) when PAN is absent. */
export const SECTION_206AA_MIN_RATE_BPS = 2_000;

export type TdsSectionCode =
  | "none"
  | "194J"
  | "194J_TECH"
  | "194C"
  | "194C_IND"
  | "194H"
  | "194R";

export interface TdsSectionMetadata {
  section: TdsSectionCode;
  /** Rate in integer basis points (`1000` = 10%, `200` = 2%, `100` = 1%). */
  defaultRateBps: number;
  section1961: string;
  section2025: string;
  /** FY 2026-27 Income-tax Act, 2025 ITNS 281N 4-digit TRACES challan code (effective 2026-04-01 IST). */
  challanCode: string;
  /** Legacy Income-tax Act, 1961 ITNS 281 challan code (prior to 2026-04-01 IST). */
  legacyChallanCode: string;
}

export const FY_2026_27_TDS_SECTIONS: Readonly<
  Record<TdsSectionCode, Readonly<TdsSectionMetadata>>
> = Object.freeze({
  none: Object.freeze({
    section: "none",
    defaultRateBps: 0,
    section1961: "",
    section2025: "",
    challanCode: "",
    legacyChallanCode: "",
  }),
  "194J": Object.freeze({
    section: "194J",
    defaultRateBps: 1_000,
    section1961: "Section 194J",
    section2025: "Section 393(1)",
    challanCode: "1027",
    legacyChallanCode: "94J",
  }),
  "194J_TECH": Object.freeze({
    section: "194J_TECH",
    defaultRateBps: 200,
    section1961: "Section 194J(1)(a)",
    section2025: "Section 393(1)",
    challanCode: "1026",
    legacyChallanCode: "94J",
  }),
  "194C": Object.freeze({
    section: "194C",
    defaultRateBps: 200,
    section1961: "Section 194C",
    section2025: "Section 393(1)",
    challanCode: "1024",
    legacyChallanCode: "94C",
  }),
  "194C_IND": Object.freeze({
    section: "194C_IND",
    defaultRateBps: 100,
    section1961: "Section 194C (Individual/HUF)",
    section2025: "Section 393(1)",
    challanCode: "1023",
    legacyChallanCode: "94C",
  }),
  "194H": Object.freeze({
    section: "194H",
    defaultRateBps: 200,
    section1961: "Section 194H",
    section2025: "Section 393(1)",
    challanCode: "1006",
    legacyChallanCode: "94H",
  }),
  "194R": Object.freeze({
    section: "194R",
    defaultRateBps: 1_000,
    section1961: "Section 194R",
    section2025: "Section 393(1)",
    challanCode: "1033",
    legacyChallanCode: "94R",
  }),
});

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
  tdsSection: TdsSectionCode;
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

const BPS_DENOMINATOR = 10_000n;

function toNonNegIntPaise(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.trunc(value);
}

function percentToBps(percent: number | undefined): number {
  if (typeof percent !== "number" || !Number.isFinite(percent) || percent <= 0) {
    return 0;
  }
  return Math.round(percent * 100);
}

/** Exact half-up integer division using BigInt — zero IEEE-754 floating-point drift. */
function roundDivBigInt(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n || numerator <= 0n) return 0;
  return Number((numerator + denominator / 2n) / denominator);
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

function resolveTdsSectionMetadata(section: TdsSectionCode): Readonly<TdsSectionMetadata> {
  switch (section) {
    case "194J":
      return FY_2026_27_TDS_SECTIONS["194J"];
    case "194J_TECH":
      return FY_2026_27_TDS_SECTIONS["194J_TECH"];
    case "194C":
      return FY_2026_27_TDS_SECTIONS["194C"];
    case "194C_IND":
      return FY_2026_27_TDS_SECTIONS["194C_IND"];
    case "194H":
      return FY_2026_27_TDS_SECTIONS["194H"];
    case "194R":
      return FY_2026_27_TDS_SECTIONS["194R"];
    default:
      return FY_2026_27_TDS_SECTIONS.none;
  }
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

  if (gstRateBps > 0 && rawAmountPaise > 0) {
    if (isTaxInclusive) {
      basePaise = roundDivBigInt(
        BigInt(rawAmountPaise) * BPS_DENOMINATOR,
        BPS_DENOMINATOR + BigInt(gstRateBps)
      );
      totalGstPaise = rawAmountPaise - basePaise;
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
    grossInvoicePaise: basePaise + totalGstPaise,
  };
}

function applySection206AAFloor(rateBps: number, hasPan: boolean): number {
  if (hasPan) {
    return rateBps;
  }
  return Math.max(rateBps, SECTION_206AA_MIN_RATE_BPS);
}

function resolveEffectiveCashTdsBps(
  tdsSection: TdsSectionCode,
  isStandalone194R: boolean,
  configuredBps: number,
  hasPan: boolean
): number {
  if (tdsSection === "none" || isStandalone194R) {
    return 0;
  }
  return applySection206AAFloor(configuredBps, hasPan);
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
  tdsSection: TdsSectionCode,
  isStandalone194R: boolean,
  configuredBps: number,
  hasPan: boolean
): Section194RCalculation {
  const barterBenefitPaise = isStandalone194R
    ? basePaise
    : toNonNegIntPaise(input.barterBenefitPaise);
  const priorFYBarterBenefitPaise = toNonNegIntPaise(input.priorFYBarterBenefitPaise);
  const cumulativeFYBarterPaise = priorFYBarterBenefitPaise + barterBenefitPaise;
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
  const tdsSection: TdsSectionCode = input.tdsSection ?? "none";
  const hasPan = input.hasPan ?? true;
  const asOfDate: IstDateInput = input.asOfDate ?? "2026-04-01";

  const gst = decomposeGstPaise(rawAmountPaise, gstRateBps, isIntraState, isTaxInclusive);
  const meta = resolveTdsSectionMetadata(tdsSection);
  const configuredBps =
    input.tdsRatePercentOverride !== undefined
      ? percentToBps(input.tdsRatePercentOverride)
      : meta.defaultRateBps;

  const isStandalone194R = tdsSection === "194R" && input.barterBenefitPaise === undefined;
  const effectiveCashTdsBps = resolveEffectiveCashTdsBps(
    tdsSection,
    isStandalone194R,
    configuredBps,
    hasPan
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

  const totalTdsPaise = cashTdsPaise + sec194R.section194RTdsPaise;
  const netCashPayablePaise = Math.max(0, gst.grossInvoicePaise - totalTdsPaise);
  const tdsShortfallPaise = Math.max(0, totalTdsPaise - gst.grossInvoicePaise);

  const labelMeta =
    tdsSection === "none" && sec194R.section194RTriggered
      ? FY_2026_27_TDS_SECTIONS["194R"]
      : meta;
  const statutoryLabel = labelMeta.section1961
    ? resolveIncomeTaxActLabel(asOfDate, labelMeta.section1961, labelMeta.section2025)
    : "";

  return {
    basePaise: gst.basePaise,
    gstRateBps,
    totalGstPaise: gst.totalGstPaise,
    cgstPaise: gst.cgstPaise,
    sgstPaise: gst.sgstPaise,
    igstPaise: gst.igstPaise,
    grossInvoicePaise: gst.grossInvoicePaise,
    tdsSection,
    tdsRateBps: isStandalone194R ? sec194R.section194RRateBps : effectiveCashTdsBps,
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
