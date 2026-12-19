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

/**
 * Annual aggregate threshold (`₹20,000` = `2,000,000` paise) above which
 * TDS @ 10% applies on business benefits/perquisites/barter under Section 194R
 * (Income-tax Act, 2025 Section 393(1)).
 */
export const SECTION_194R_THRESHOLD_PAISE = 2_000_000;

/** Statutory Section 206AA higher TDS rate (20% = 2,000 bps) when PAN is absent. */
export const SECTION_206AA_MIN_RATE_BPS = 2_000;

/**
 * Statutory Section 206AA(1) second-proviso reduced non-PAN TDS rate (5% = 500 bps)
 * for Sections 194O (e-commerce) and 194Q (purchase of goods).
 */
export const SECTION_206AA_194OQ_MIN_RATE_BPS = 500;

/**
 * Canonical cross-repo TDS section wire enum aligned 1:1 with `go-fintech-india`.
 */
export type CanonicalTdsSectionCode =
  | "none"
  | "194A"
  | "194C_IND"
  | "194C_OTH"
  | "194J_TECH"
  | "194J_PROF"
  | "194H"
  | "194I_PLANT"
  | "194I_LAND"
  | "194Q"
  | "194O"
  | "194R";

/**
 * Accepted TDS section inputs, including backward-compatible aliases
 * (`"194C"` -> `"194C_OTH"`, `"194J"` -> `"194J_PROF"`).
 */
export type TdsSectionCode = CanonicalTdsSectionCode | "194C" | "194J";

export interface TdsSectionMetadata {
  section: CanonicalTdsSectionCode;
  /** Rate in integer basis points (`1000` = 10%, `200` = 2%, `100` = 1%, `10` = 0.1%). */
  defaultRateBps: number;
  /** Section 206AA / ITA 2025 s.397(2) higher rate floor in bps when PAN is absent (`500` for 194O/194Q, `2000` for others). */
  noPanMinRateBps: number;
  section1961: string;
  section2025: string;
  /** FY 2026-27 Income-tax Act, 2025 ITNS 281N 4-digit TRACES challan code (effective 2026-04-01 IST). */
  challanCode: string;
  /** Legacy Income-tax Act, 1961 ITNS 281 challan code (prior to 2026-04-01 IST). */
  legacyChallanCode: string;
}

const META_194C_OTH: Readonly<TdsSectionMetadata> = Object.freeze({
  section: "194C_OTH",
  defaultRateBps: 200,
  noPanMinRateBps: SECTION_206AA_MIN_RATE_BPS,
  section1961: "Section 194C",
  section2025: "Section 393(1)",
  challanCode: "1024",
  legacyChallanCode: "94C",
});

const META_194J_PROF: Readonly<TdsSectionMetadata> = Object.freeze({
  section: "194J_PROF",
  defaultRateBps: 1_000,
  noPanMinRateBps: SECTION_206AA_MIN_RATE_BPS,
  section1961: "Section 194J",
  section2025: "Section 393(1)",
  challanCode: "1027",
  legacyChallanCode: "94J",
});

export const FY_2026_27_TDS_SECTIONS: Readonly<
  Record<TdsSectionCode, Readonly<TdsSectionMetadata>>
> = Object.freeze({
  none: Object.freeze({
    section: "none",
    defaultRateBps: 0,
    noPanMinRateBps: 0,
    section1961: "",
    section2025: "",
    challanCode: "",
    legacyChallanCode: "",
  }),
  "194A": Object.freeze({
    section: "194A",
    defaultRateBps: 1_000,
    noPanMinRateBps: SECTION_206AA_MIN_RATE_BPS,
    section1961: "Section 194A",
    section2025: "Section 393(1)",
    challanCode: "1021",
    legacyChallanCode: "94A",
  }),
  "194C_IND": Object.freeze({
    section: "194C_IND",
    defaultRateBps: 100,
    noPanMinRateBps: SECTION_206AA_MIN_RATE_BPS,
    section1961: "Section 194C (Individual/HUF)",
    section2025: "Section 393(1)",
    challanCode: "1023",
    legacyChallanCode: "94C",
  }),
  "194C_OTH": META_194C_OTH,
  "194C": META_194C_OTH,
  "194J_TECH": Object.freeze({
    section: "194J_TECH",
    defaultRateBps: 200,
    noPanMinRateBps: SECTION_206AA_MIN_RATE_BPS,
    section1961: "Section 194J(1)(a)",
    section2025: "Section 393(1)",
    challanCode: "1026",
    legacyChallanCode: "94J",
  }),
  "194J_PROF": META_194J_PROF,
  "194J": META_194J_PROF,
  "194H": Object.freeze({
    section: "194H",
    defaultRateBps: 200,
    noPanMinRateBps: SECTION_206AA_MIN_RATE_BPS,
    section1961: "Section 194H",
    section2025: "Section 393(1)",
    challanCode: "1006",
    legacyChallanCode: "94H",
  }),
  "194I_PLANT": Object.freeze({
    section: "194I_PLANT",
    defaultRateBps: 200,
    noPanMinRateBps: SECTION_206AA_MIN_RATE_BPS,
    section1961: "Section 194I(a)",
    section2025: "Section 393(1)",
    challanCode: "1008",
    legacyChallanCode: "94I",
  }),
  "194I_LAND": Object.freeze({
    section: "194I_LAND",
    defaultRateBps: 1_000,
    noPanMinRateBps: SECTION_206AA_MIN_RATE_BPS,
    section1961: "Section 194I(b)",
    section2025: "Section 393(1)",
    challanCode: "1009",
    legacyChallanCode: "94I",
  }),
  "194Q": Object.freeze({
    section: "194Q",
    defaultRateBps: 10,
    noPanMinRateBps: SECTION_206AA_194OQ_MIN_RATE_BPS,
    section1961: "Section 194Q",
    section2025: "Section 393(1)",
    challanCode: "1031",
    legacyChallanCode: "94Q",
  }),
  "194O": Object.freeze({
    section: "194O",
    defaultRateBps: 10,
    noPanMinRateBps: SECTION_206AA_194OQ_MIN_RATE_BPS,
    section1961: "Section 194O",
    section2025: "Section 393(1)",
    challanCode: "1035",
    legacyChallanCode: "94O",
  }),
  "194R": Object.freeze({
    section: "194R",
    defaultRateBps: 1_000,
    noPanMinRateBps: SECTION_206AA_MIN_RATE_BPS,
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
    grossInvoicePaise: basePaise + totalGstPaise,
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
