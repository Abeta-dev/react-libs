/**
 * @file tds-registry.ts — Single canonical source of truth for Indian statutory TDS
 * section metadata, FY rate/threshold schedules (pre-FA2024, pre-FA2025, FY 2025-26,
 * FY 2026-27+), and Income-tax Act, 2025 Section 393(1) payment-code routes.
 *
 * Shared by both `tax.ts` and `statutory-vectors.ts` to eliminate multi-table drift
 * and guarantee 1:1 parity with `Abeta-dev/go-fintech-india`.
 *
 * Pure RSC/Node-safe module: zero React, zero DOM, exact BigInt arithmetic.
 */

export type VerificationLevel = "arithmetic" | "library" | "secondary";
export type DeducteeKind = "" | "INDIVIDUAL_HUF" | "OTHER";

export const BPS_DENOMINATOR = 10_000n;
export const ITA_2025_EFFECTIVE_IST = "2026-04-01";

/**
 * Annual aggregate threshold (`₹20,000` = `2,000,000` paise) above which
 * TDS @ 10% applies on business benefits/perquisites/barter under Section 194R
 * (Income-tax Act, 2025 Section 393(1)).
 */
export const SECTION_194R_THRESHOLD_PAISE = 2_000_000;

/** Statutory Section 206AA higher TDS rate (20% = 2,000 bps) when PAN is absent or invalid. */
export const SECTION_206AA_MIN_RATE_BPS = 2_000;

/**
 * Statutory Section 206AA(1) second-proviso reduced non-PAN TDS rate (5% = 500 bps)
 * for Sections 194O (e-commerce) and 194Q (purchase of goods).
 */
export const SECTION_206AA_194OQ_MIN_RATE_BPS = 500;

/**
 * Exact half-up integer division for non-negative BigInt numerators and positive denominators.
 * Shared across `tax.ts` and `statutory-vectors.ts` for zero floating-point drift.
 */
export function roundHalfUpDiv(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n || numerator <= 0n) return 0n;
  return (numerator + denominator / 2n) / denominator;
}

/** Canonical cross-repo TDS section wire enum aligned 1:1 with `go-fintech-india`. */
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

/** Accepted TDS section inputs, including backward-compatible aliases (`"194C"`, `"194J"`). */
export type TdsSectionCode = CanonicalTdsSectionCode | "194C" | "194J";

export type StatutoryThresholdSectionCode = Exclude<CanonicalTdsSectionCode, "none" | "194A">;

export interface TdsSectionMetadata {
  section: CanonicalTdsSectionCode;
  /** Rate in integer basis points (`1000` = 10%, `200` = 2%, `100` = 1%, `10` = 0.1%). */
  defaultRateBps: number;
  /** Section 206AA / ITA 2025 s.397(2) higher rate floor in bps when PAN is absent/invalid. */
  noPanMinRateBps: number;
  section1961: string;
  section2025: string;
  /** FY 2026-27 Income-tax Act, 2025 ITNS 281N 4-digit TRACES challan code (effective 2026-04-01 IST). */
  challanCode: string;
  /** Legacy Income-tax Act, 1961 ITNS 281 challan code (prior to 2026-04-01 IST). */
  legacyChallanCode: string;
}

export interface TdsSectionSpec {
  section: StatutoryThresholdSectionCode;
  baseRateBps: number;
  /** Historical base rate for `fyStartYear <= 2023` (pre-1 Oct 2024 Finance (No. 2) Act, 2024). */
  preFA2024RateBps?: number | undefined;
  noPanMinRateBps: number;
  singlePreFA2025Paise: bigint;
  annualPreFA2025Paise: bigint;
  singleFA2025Paise: bigint;
  monthlyFA2025Paise: bigint;
  annualFA2025Paise: bigint;
  /** When `true` (Section 194Q), TDS applies strictly to excess above `annualLimitPaise`. */
  excessOnly?: boolean | undefined;
  /** When `true` (Section 194O), annual exemption applies strictly to valid Individual (`P`) / HUF (`H`) PANs. */
  indHufOnlyThreshold?: boolean | undefined;
  statutoryCode1961: string;
  statutoryCode2025: string;
  challanCode: string;
  legacyChallanCode: string;
  labelSection1961: string;
  citation1961: string;
  citation2025: string;
  verification: VerificationLevel;
}

function extractChallanCode(ita2025Code: string): string {
  const dash = ita2025Code.indexOf("-");
  return dash >= 0 ? ita2025Code.slice(dash + 1) : "";
}

function makeSectionSpec(
  raw: Omit<TdsSectionSpec, "challanCode">
): Readonly<TdsSectionSpec> {
  return Object.freeze({
    ...raw,
    challanCode: extractChallanCode(raw.statutoryCode2025),
  });
}

export const CANONICAL_TDS_SECTION_SPECS: ReadonlyArray<Readonly<TdsSectionSpec>> = Object.freeze([
  makeSectionSpec({
    section: "194C_IND",
    baseRateBps: 100,
    noPanMinRateBps: SECTION_206AA_MIN_RATE_BPS,
    singlePreFA2025Paise: 3_000_000n,
    annualPreFA2025Paise: 10_000_000n,
    singleFA2025Paise: 3_000_000n,
    monthlyFA2025Paise: 0n,
    annualFA2025Paise: 10_000_000n,
    statutoryCode1961: "194C",
    statutoryCode2025: "393(1)-1023",
    legacyChallanCode: "94C",
    labelSection1961: "Section 194C (Individual/HUF)",
    citation1961: "Income-tax Act, 1961 — Section 194C(1)/(5) (Individual/HUF, 1%)",
    citation2025: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1023 (194C Individual/HUF, 1%)",
    verification: "secondary",
  }),
  makeSectionSpec({
    section: "194C_OTH",
    baseRateBps: 200,
    noPanMinRateBps: SECTION_206AA_MIN_RATE_BPS,
    singlePreFA2025Paise: 3_000_000n,
    annualPreFA2025Paise: 10_000_000n,
    singleFA2025Paise: 3_000_000n,
    monthlyFA2025Paise: 0n,
    annualFA2025Paise: 10_000_000n,
    statutoryCode1961: "194C",
    statutoryCode2025: "393(1)-1024",
    legacyChallanCode: "94C",
    labelSection1961: "Section 194C",
    citation1961: "Income-tax Act, 1961 — Section 194C(1)/(5) (Others, 2%)",
    citation2025: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1024 (194C Others, 2%)",
    verification: "secondary",
  }),
  makeSectionSpec({
    section: "194J_PROF",
    baseRateBps: 1_000,
    noPanMinRateBps: SECTION_206AA_MIN_RATE_BPS,
    singlePreFA2025Paise: 0n,
    annualPreFA2025Paise: 3_000_000n,
    singleFA2025Paise: 0n,
    monthlyFA2025Paise: 0n,
    annualFA2025Paise: 5_000_000n,
    statutoryCode1961: "194J(b)",
    statutoryCode2025: "393(1)-1027",
    legacyChallanCode: "94J",
    labelSection1961: "Section 194J",
    citation1961: "Income-tax Act, 1961 — Section 194J(1)(b) (Professional fees, 10%, Rs 50,000)",
    citation2025: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1027 (194J(b) Professional fees, 10%)",
    verification: "secondary",
  }),
  makeSectionSpec({
    section: "194J_TECH",
    baseRateBps: 200,
    noPanMinRateBps: SECTION_206AA_MIN_RATE_BPS,
    singlePreFA2025Paise: 0n,
    annualPreFA2025Paise: 3_000_000n,
    singleFA2025Paise: 0n,
    monthlyFA2025Paise: 0n,
    annualFA2025Paise: 5_000_000n,
    statutoryCode1961: "194J(a)",
    statutoryCode2025: "393(1)-1026",
    legacyChallanCode: "94J",
    labelSection1961: "Section 194J(1)(a)",
    citation1961: "Income-tax Act, 1961 — Section 194J(1)(a) (Technical services, 2%, Rs 50,000)",
    citation2025: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1026 (194J(a) Technical services, 2%)",
    verification: "secondary",
  }),
  makeSectionSpec({
    section: "194H",
    baseRateBps: 200,
    preFA2024RateBps: 500,
    noPanMinRateBps: SECTION_206AA_MIN_RATE_BPS,
    singlePreFA2025Paise: 0n,
    annualPreFA2025Paise: 1_500_000n,
    singleFA2025Paise: 0n,
    monthlyFA2025Paise: 0n,
    annualFA2025Paise: 2_000_000n,
    statutoryCode1961: "194H",
    statutoryCode2025: "393(1)-1006",
    legacyChallanCode: "94H",
    labelSection1961: "Section 194H",
    citation1961: "Income-tax Act, 1961 — Section 194H (Commission/brokerage, 2%, Rs 20,000)",
    citation2025: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1006 (194H Commission, 2%)",
    verification: "library",
  }),
  makeSectionSpec({
    section: "194I_PLANT",
    baseRateBps: 200,
    noPanMinRateBps: SECTION_206AA_MIN_RATE_BPS,
    singlePreFA2025Paise: 0n,
    annualPreFA2025Paise: 24_000_000n,
    singleFA2025Paise: 5_000_000n,
    monthlyFA2025Paise: 5_000_000n,
    annualFA2025Paise: 0n,
    statutoryCode1961: "194I(a)",
    statutoryCode2025: "393(1)-1008",
    legacyChallanCode: "94I",
    labelSection1961: "Section 194I(a)",
    citation1961: "Income-tax Act, 1961 — Section 194I(a) (Rent: plant/machinery, 2%, Rs 50,000/month)",
    citation2025: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1008 (194I(a) Plant/machinery, 2%)",
    verification: "library",
  }),
  makeSectionSpec({
    section: "194I_LAND",
    baseRateBps: 1_000,
    noPanMinRateBps: SECTION_206AA_MIN_RATE_BPS,
    singlePreFA2025Paise: 0n,
    annualPreFA2025Paise: 24_000_000n,
    singleFA2025Paise: 5_000_000n,
    monthlyFA2025Paise: 5_000_000n,
    annualFA2025Paise: 0n,
    statutoryCode1961: "194I(b)",
    statutoryCode2025: "393(1)-1009",
    legacyChallanCode: "94I",
    labelSection1961: "Section 194I(b)",
    citation1961: "Income-tax Act, 1961 — Section 194I(b) (Rent: land/building, 10%, Rs 50,000/month)",
    citation2025: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1009 (194I(b) Land/building, 10%)",
    verification: "library",
  }),
  makeSectionSpec({
    section: "194Q",
    baseRateBps: 10,
    noPanMinRateBps: SECTION_206AA_194OQ_MIN_RATE_BPS,
    singlePreFA2025Paise: 0n,
    annualPreFA2025Paise: 500_000_000n,
    singleFA2025Paise: 0n,
    monthlyFA2025Paise: 0n,
    annualFA2025Paise: 500_000_000n,
    excessOnly: true,
    statutoryCode1961: "194Q",
    statutoryCode2025: "393(1)-1031",
    legacyChallanCode: "94Q",
    labelSection1961: "Section 194Q",
    citation1961: "Income-tax Act, 1961 — Section 194Q (Purchase of goods, 0.1%, s.206AA 5% floor)",
    citation2025: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1031 (194Q Purchase of goods, 0.1%)",
    verification: "library",
  }),
  makeSectionSpec({
    section: "194O",
    baseRateBps: 10,
    preFA2024RateBps: 100,
    noPanMinRateBps: SECTION_206AA_194OQ_MIN_RATE_BPS,
    singlePreFA2025Paise: 0n,
    annualPreFA2025Paise: 50_000_000n,
    singleFA2025Paise: 0n,
    monthlyFA2025Paise: 0n,
    annualFA2025Paise: 50_000_000n,
    indHufOnlyThreshold: true,
    statutoryCode1961: "194O",
    statutoryCode2025: "393(1)-1035",
    legacyChallanCode: "94O",
    labelSection1961: "Section 194O",
    citation1961: "Income-tax Act, 1961 — Section 194O (E-commerce operator, 0.1%, s.206AA 5% floor)",
    citation2025: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1035 (194O E-commerce, 0.1%)",
    verification: "library",
  }),
  makeSectionSpec({
    section: "194R",
    baseRateBps: 1_000,
    noPanMinRateBps: SECTION_206AA_MIN_RATE_BPS,
    singlePreFA2025Paise: 0n,
    annualPreFA2025Paise: 2_000_000n,
    singleFA2025Paise: 0n,
    monthlyFA2025Paise: 0n,
    annualFA2025Paise: 2_000_000n,
    statutoryCode1961: "194R",
    statutoryCode2025: "393(1)-1033",
    legacyChallanCode: "94R",
    labelSection1961: "Section 194R",
    citation1961: "Income-tax Act, 1961 — Section 194R (Business benefit/perquisite, 10%, Rs 20,000)",
    citation2025: "Income-tax Act, 2025 — Section 393(1) code 393(1)-1033 (194R Benefit/perquisite, 10%)",
    verification: "library",
  }),
]);

export const TDS_SECTION_SPEC_MAP: ReadonlyMap<string, Readonly<TdsSectionSpec>> = new Map(
  CANONICAL_TDS_SECTION_SPECS.map((spec) => [spec.section, spec])
);

function mustGetSpec(code: StatutoryThresholdSectionCode): Readonly<TdsSectionSpec> {
  const spec = TDS_SECTION_SPEC_MAP.get(code);
  if (!spec) {
    throw new Error(`Missing canonical TDS section spec for "${code}"`);
  }
  return spec;
}

function toLegacyMetadata(spec: Readonly<TdsSectionSpec>): Readonly<TdsSectionMetadata> {
  return Object.freeze({
    section: spec.section,
    defaultRateBps: spec.baseRateBps,
    noPanMinRateBps: spec.noPanMinRateBps,
    section1961: spec.labelSection1961,
    section2025: "Section 393(1)",
    challanCode: spec.challanCode,
    legacyChallanCode: spec.legacyChallanCode,
  });
}

const META_194C_OTH = toLegacyMetadata(mustGetSpec("194C_OTH"));
const META_194J_PROF = toLegacyMetadata(mustGetSpec("194J_PROF"));

/**
 * Canonical FY 2026-27 TDS section metadata derived directly from `CANONICAL_TDS_SECTION_SPECS`.
 * Note: For ITA 2025 Section 393(1) payment-code routing, `resolveTdsPaymentCode` fails closed
 * on bare `"194A"` and requires explicit `"194A(BANK_SENIOR)"` (`1020`), `"194A(BANK)"` (`1021`),
 * or `"194A(OTHER)"` (`1022`).
 */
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
  "194C_IND": toLegacyMetadata(mustGetSpec("194C_IND")),
  "194C_OTH": META_194C_OTH,
  "194C": META_194C_OTH,
  "194J_TECH": toLegacyMetadata(mustGetSpec("194J_TECH")),
  "194J_PROF": META_194J_PROF,
  "194J": META_194J_PROF,
  "194H": toLegacyMetadata(mustGetSpec("194H")),
  "194I_PLANT": toLegacyMetadata(mustGetSpec("194I_PLANT")),
  "194I_LAND": toLegacyMetadata(mustGetSpec("194I_LAND")),
  "194Q": toLegacyMetadata(mustGetSpec("194Q")),
  "194O": toLegacyMetadata(mustGetSpec("194O")),
  "194R": toLegacyMetadata(mustGetSpec("194R")),
});

export interface PaymentCodeSpec {
  paymentCode: string;
  challanCode: string;
  citation2025: string;
}

export interface PaymentCodeRoute {
  canonical: string;
  citation1961: string;
  direct?: Readonly<PaymentCodeSpec> | undefined;
  ind?: Readonly<PaymentCodeSpec> | undefined;
  impliedKind: DeducteeKind;
  ambiguous: boolean;
  byKind: boolean;
  verification: VerificationLevel;
}

interface PaymentCodeDef {
  aliases: ReadonlyArray<string>;
  canonical: string;
  directSec?: StatutoryThresholdSectionCode | undefined;
  indSec?: StatutoryThresholdSectionCode | undefined;
  directCode?: string | undefined;
  impliedKind?: DeducteeKind | undefined;
  ambiguous?: boolean | undefined;
  byKind?: boolean | undefined;
  verification?: VerificationLevel | undefined;
}

function makePaymentCodeSpec(canonical: string, paymentCode: string): Readonly<PaymentCodeSpec> {
  return Object.freeze({
    paymentCode,
    challanCode: extractChallanCode(paymentCode),
    citation2025: `Section 393(1) (${canonical} of the 1961 Act), Income-tax Act, 2025, payment code ${paymentCode}`,
  });
}

const MAX_NORMALIZED_SECTION_LEN = 32;
const MAX_RAW_SECTION_LEN = 128;

/**
 * Normalizes a TDS payment section label for route lookup by stripping ASCII
 * whitespace, hyphens (`-`), and underscores (`_`) and uppercasing ASCII letters —
 * matching `go-fintech-india` `lookupPaymentCodeRoute` (bounded to 32 normalized ASCII bytes).
 */
export function normalizePaymentCodeSectionKey(section: string): string {
  if (section.length > MAX_RAW_SECTION_LEN) {
    return "";
  }
  let out = "";
  for (let i = 0; i < section.length; i += 1) {
    const code = section.charCodeAt(i);
    if (
      code === 32 ||
      (code >= 9 && code <= 13) ||
      code === 45 ||
      code === 95
    ) {
      continue;
    }
    if (code > 127 || out.length >= MAX_NORMALIZED_SECTION_LEN) {
      return "";
    }
    out += code >= 97 && code <= 122 ? String.fromCharCode(code - 32) : section.charAt(i);
  }
  return out;
}

function buildPaymentCodeRoutes(): ReadonlyMap<string, Readonly<PaymentCodeRoute>> {
  const defs: ReadonlyArray<PaymentCodeDef> = [
    { aliases: ["194A"], canonical: "194A", ambiguous: true, verification: "secondary" },
    { aliases: ["194A(BANK_SENIOR)", "194A_BANK_SENIOR"], canonical: "194A(BANK_SENIOR)", directCode: "393(1)-1020", verification: "secondary" },
    { aliases: ["194A(BANK)", "194A_BANK"], canonical: "194A(BANK)", directCode: "393(1)-1021", verification: "secondary" },
    { aliases: ["194A(OTHER)", "194A_OTHER"], canonical: "194A(OTHER)", directCode: "393(1)-1022", verification: "secondary" },
    { aliases: ["194C"], canonical: "194C", indSec: "194C_IND", directSec: "194C_OTH", byKind: true },
    { aliases: ["194C_IND", "194C(IND)"], canonical: "194C", directSec: "194C_IND", impliedKind: "INDIVIDUAL_HUF" },
    { aliases: ["194C_OTH", "194C(OTH)"], canonical: "194C", directSec: "194C_OTH", impliedKind: "OTHER" },
    { aliases: ["194H"], canonical: "194H", directSec: "194H" },
    { aliases: ["194I"], canonical: "194I", ambiguous: true, verification: "library" },
    { aliases: ["194I(A)", "194I_PLANT"], canonical: "194I(a)", directSec: "194I_PLANT" },
    { aliases: ["194I(B)", "194I_LAND"], canonical: "194I(b)", directSec: "194I_LAND" },
    { aliases: ["194J"], canonical: "194J", ambiguous: true, verification: "secondary" },
    { aliases: ["194J(A)", "194J_TECH"], canonical: "194J(a)", directSec: "194J_TECH" },
    { aliases: ["194J(B)", "194J_PROF"], canonical: "194J(b)", directSec: "194J_PROF" },
    { aliases: ["194J(BA)", "194J(DIRECTOR)", "194J_DIRECTOR"], canonical: "194J(ba)", directCode: "393(1)-1028", verification: "secondary" },
    { aliases: ["194O"], canonical: "194O", directSec: "194O" },
    { aliases: ["194Q"], canonical: "194Q", directSec: "194Q" },
    { aliases: ["194R"], canonical: "194R", directSec: "194R" },
    { aliases: ["194R(INKIND)", "194R_INKIND", "194R(KIND)", "194R_KIND"], canonical: "194R(INKIND)", directCode: "393(1)-1034", verification: "library" },
  ];

  const routes = new Map<string, Readonly<PaymentCodeRoute>>();
  for (const def of defs) {
    const directSectionSpec = def.directSec ? mustGetSpec(def.directSec) : undefined;
    const indSectionSpec = def.indSec ? mustGetSpec(def.indSec) : undefined;
    const directCode = def.directCode ?? directSectionSpec?.statutoryCode2025;
    const verification = def.verification ?? directSectionSpec?.verification ?? "library";

    const route: Readonly<PaymentCodeRoute> = Object.freeze({
      canonical: def.canonical,
      citation1961: `Section ${def.canonical}, Income-tax Act, 1961`,
      direct: !def.ambiguous && directCode ? makePaymentCodeSpec(def.canonical, directCode) : undefined,
      ind: !def.ambiguous && def.byKind && indSectionSpec
        ? makePaymentCodeSpec(def.canonical, indSectionSpec.statutoryCode2025)
        : undefined,
      impliedKind: def.impliedKind ?? "",
      ambiguous: Boolean(def.ambiguous),
      byKind: Boolean(def.byKind),
      verification,
    });

    for (const alias of def.aliases) {
      routes.set(normalizePaymentCodeSectionKey(alias), route);
    }
  }
  return routes;
}

export const PAYMENT_CODE_ROUTES: ReadonlyMap<string, Readonly<PaymentCodeRoute>> =
  /*#__PURE__*/ buildPaymentCodeRoutes();
