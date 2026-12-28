import { describe, it, expect } from "vitest";
import {
  calculateGSTSplit,
  calculateGstTdsPaise,
  FY_2026_27_TDS_SECTIONS,
  SECTION_194R_THRESHOLD_PAISE,
  SECTION_206AA_194OQ_MIN_RATE_BPS,
  SECTION_206AA_MIN_RATE_BPS,
  type TdsSectionCode,
} from "../tax";

describe("@abeta.dev/india — FY 2026-27 Integer-Paise GST/TDS & Section 194R Engine", () => {
  it("computes intra-state GST + 194J TDS strictly on basePaise (never on GST) with exact integer paise", () => {
    const res = calculateGstTdsPaise({
      amountPaise: 10_000_000, // ₹1,00,000.00
      gstRatePercent: 18,
      isIntraState: true,
      tdsSection: "194J",
      asOfDate: "2026-06-15T10:00:00Z",
    });

    expect(res.basePaise).toBe(10_000_000);
    expect(res.gstRateBps).toBe(1800);
    expect(res.totalGstPaise).toBe(1_800_000);
    expect(res.cgstPaise).toBe(900_000);
    expect(res.sgstPaise).toBe(900_000);
    expect(res.igstPaise).toBe(0);
    expect(res.grossInvoicePaise).toBe(11_800_000);
    // CBDT Circular 23/2017: 10% TDS on ₹1,00,000 base = ₹10,000 (NOT ₹11,800)
    expect(res.tdsRateBps).toBe(1000);
    expect(res.cashTdsPaise).toBe(1_000_000);
    expect(res.totalTdsPaise).toBe(1_000_000);
    expect(res.netCashPayablePaise).toBe(10_800_000);
    expect(res.tdsShortfallPaise).toBe(0);
    expect(res.section194RTriggered).toBe(false);
    expect(res.challanCode).toBe("1027");
    expect(res.statutoryLabel).toBe("Section 393(1) (formerly Section 194J)");
  });

  it("conserves odd paise exactly in intra-state CGST + SGST split and tax-inclusive reverse calculation", () => {
    // Intra-state heads are each computed at half the rate: 105 paise at 2.5% = 2.625 -> 3 paise each
    // (rounding 5% once would give 5 paise split 2 + 3).
    const oddExclusive = calculateGstTdsPaise({
      amountPaise: 105,
      gstRatePercent: 5,
      isIntraState: true,
    });
    expect(oddExclusive.cgstPaise).toBe(3);
    expect(oddExclusive.sgstPaise).toBe(3);
    expect(oddExclusive.totalGstPaise).toBe(6);
    expect(oddExclusive.cgstPaise + oddExclusive.sgstPaise).toBe(oddExclusive.totalGstPaise);
    expect(oddExclusive.basePaise + oddExclusive.totalGstPaise).toBe(oddExclusive.grossInvoicePaise);

    // Tax-inclusive ₹1,18,000.01 (11_800_001 paise)
    const inclusive = calculateGstTdsPaise({
      amountPaise: 11_800_001,
      gstRatePercent: 18,
      isIntraState: false,
      isTaxInclusive: true,
      tdsSection: "194C",
    });
    expect(inclusive.basePaise + inclusive.totalGstPaise).toBe(11_800_001);
    expect(inclusive.grossInvoicePaise).toBe(11_800_001);
    expect(inclusive.igstPaise).toBe(inclusive.totalGstPaise);
    expect(inclusive.cgstPaise).toBe(0);
    expect(inclusive.sgstPaise).toBe(0);
    expect(inclusive.tdsRateBps).toBe(200);
    expect(inclusive.challanCode).toBe("1024");
  });

  it("supports verified FY 2026-27 ITNS 281N 4-digit TRACES codes and date-aware pre-2026-04-01 legacy challan codes", () => {
    expect(FY_2026_27_TDS_SECTIONS["194C_IND"].challanCode).toBe("1023");
    expect(FY_2026_27_TDS_SECTIONS["194C_IND"].legacyChallanCode).toBe("94C");
    expect(FY_2026_27_TDS_SECTIONS["194C"].challanCode).toBe("1024");
    expect(FY_2026_27_TDS_SECTIONS["194C"].legacyChallanCode).toBe("94C");
    expect(FY_2026_27_TDS_SECTIONS["194J_TECH"].challanCode).toBe("1026");
    expect(FY_2026_27_TDS_SECTIONS["194J_TECH"].legacyChallanCode).toBe("94J");
    expect(FY_2026_27_TDS_SECTIONS["194J"].challanCode).toBe("1027");
    expect(FY_2026_27_TDS_SECTIONS["194J"].legacyChallanCode).toBe("94J");
    expect(FY_2026_27_TDS_SECTIONS["194H"].challanCode).toBe("1006");
    expect(FY_2026_27_TDS_SECTIONS["194H"].legacyChallanCode).toBe("94H");
    expect(FY_2026_27_TDS_SECTIONS["194R"].challanCode).toBe("1033");
    expect(FY_2026_27_TDS_SECTIONS["194R"].legacyChallanCode).toBe("94R");

    // Pre-2026-04-01 IST -> legacy 3-char ITNS 281 codes & Income-tax Act, 1961 labels
    const indPre = calculateGstTdsPaise({
      amountPaise: 5_000_000,
      gstRatePercent: 0,
      tdsSection: "194C_IND",
      asOfDate: "2026-03-31T18:00:00Z", // 23:30 IST on 2026-03-31 (pre-ITA 2025)
    });
    expect(indPre.tdsRateBps).toBe(100);
    expect(indPre.cashTdsPaise).toBe(50_000);
    expect(indPre.statutoryLabel).toBe("Section 194C (Individual/HUF)");
    expect(indPre.challanCode).toBe("94C");

    // On/after 2026-04-01 IST -> 4-digit ITNS 281N TRACES codes & Section 393(1) labels
    const indPost = calculateGstTdsPaise({
      amountPaise: 5_000_000,
      gstRatePercent: 0,
      tdsSection: "194C_IND",
      asOfDate: "2026-03-31T18:30:00Z", // 00:00 IST on 2026-04-01 (ITA 2025 effective)
    });
    expect(indPost.statutoryLabel).toBe("Section 393(1) (formerly Section 194C (Individual/HUF))");
    expect(indPost.challanCode).toBe("1023");

    const tech = calculateGstTdsPaise({
      amountPaise: 5_000_000,
      gstRatePercent: 18,
      tdsSection: "194J_TECH",
    });
    expect(tech.tdsRateBps).toBe(200);
    expect(tech.cashTdsPaise).toBe(100_000);
    expect(tech.challanCode).toBe("1026");

    const techPre = calculateGstTdsPaise({
      amountPaise: 5_000_000,
      gstRatePercent: 18,
      tdsSection: "194J_TECH",
      asOfDate: "2026-03-15",
    });
    expect(techPre.challanCode).toBe("94J");

    const comm = calculateGstTdsPaise({
      amountPaise: 5_000_000,
      gstRatePercent: 18,
      tdsSection: "194H",
    });
    expect(comm.tdsRateBps).toBe(200);
    expect(comm.cashTdsPaise).toBe(100_000);
    expect(comm.challanCode).toBe("1006");

    const commPre = calculateGstTdsPaise({
      amountPaise: 5_000_000,
      gstRatePercent: 18,
      tdsSection: "194H",
      asOfDate: "2026-03-15",
    });
    expect(commPre.challanCode).toBe("94H");
  });

  it("enforces Section 206AA 20% floor when hasPan is false", () => {
    const noPan = calculateGstTdsPaise({
      amountPaise: 1_000_000,
      gstRatePercent: 18,
      tdsSection: "194C",
      hasPan: false,
    });
    expect(noPan.tdsRateBps).toBe(SECTION_206AA_MIN_RATE_BPS);
    expect(noPan.cashTdsPaise).toBe(200_000);
  });

  it("evaluates Section 194R ₹20,000 FY barter/benefit threshold (below, crossing catch-up, already above, standalone)", () => {
    expect(SECTION_194R_THRESHOLD_PAISE).toBe(2_000_000);

    // 1. At or below ₹20,000 -> not triggered
    const atCap = calculateGstTdsPaise({
      amountPaise: 5_000_000,
      gstRatePercent: 18,
      tdsSection: "194J",
      barterBenefitPaise: 2_000_000,
    });
    expect(atCap.section194RTriggered).toBe(false);
    expect(atCap.section194RTdsPaise).toBe(0);
    expect(atCap.totalTdsPaise).toBe(500_000);

    // 2. Crossing ₹20,000 mid-year -> catches up on full cumulative FY barter (₹15k prior + ₹10k new = ₹25k -> ₹2.5k TDS)
    const crossing = calculateGstTdsPaise({
      amountPaise: 5_000_000,
      gstRatePercent: 18,
      tdsSection: "194J",
      priorFYBarterBenefitPaise: 1_500_000,
      barterBenefitPaise: 1_000_000,
    });
    expect(crossing.section194RTriggered).toBe(true);
    expect(crossing.cumulativeFYBarterPaise).toBe(2_500_000);
    expect(crossing.section194RTaxablePaise).toBe(2_500_000);
    expect(crossing.section194RTdsPaise).toBe(250_000);
    expect(crossing.totalTdsPaise).toBe(750_000);

    // 3. Prior FY already exceeded ₹20,000 -> only incremental barter taxed; exposes tdsShortfallPaise when cash is ₹0
    const alreadyAbove = calculateGstTdsPaise({
      amountPaise: 0,
      gstRatePercent: 0,
      priorFYBarterBenefitPaise: 2_500_000,
      barterBenefitPaise: 1_000_000,
    });
    expect(alreadyAbove.section194RTriggered).toBe(true);
    expect(alreadyAbove.section194RTaxablePaise).toBe(1_000_000);
    expect(alreadyAbove.section194RTdsPaise).toBe(100_000);
    expect(alreadyAbove.netCashPayablePaise).toBe(0);
    expect(alreadyAbove.tdsShortfallPaise).toBe(100_000);
    expect(alreadyAbove.challanCode).toBe("1033");
    expect(alreadyAbove.statutoryLabel).toBe("Section 393(1) (formerly Section 194R)");

    // 3b. Pre-2026-04-01 Section 194R catch-up shortfall with small cash invoice
    const shortfallPre = calculateGstTdsPaise({
      amountPaise: 100_000, // ₹1,000 cash + 0 GST = ₹1,000 gross
      gstRatePercent: 0,
      priorFYBarterBenefitPaise: 1_800_000,
      barterBenefitPaise: 1_200_000, // ₹30,000 cumulative -> ₹3,000 TDS > ₹1,000 cash
      asOfDate: "2026-03-20",
    });
    expect(shortfallPre.totalTdsPaise).toBe(300_000);
    expect(shortfallPre.netCashPayablePaise).toBe(0);
    expect(shortfallPre.tdsShortfallPaise).toBe(200_000);
    expect(shortfallPre.challanCode).toBe("94R");

    // 4. Standalone tdsSection: "194R" using amountPaise as benefit value
    const standalone = calculateGstTdsPaise({
      amountPaise: 3_000_000,
      gstRatePercent: 0,
      tdsSection: "194R",
    });
    expect(standalone.cashTdsPaise).toBe(0);
    expect(standalone.section194RTriggered).toBe(true);
    expect(standalone.section194RTdsPaise).toBe(300_000);
    expect(standalone.totalTdsPaise).toBe(300_000);
    expect(standalone.netCashPayablePaise).toBe(2_700_000);
    expect(standalone.tdsShortfallPaise).toBe(0);
    expect(standalone.challanCode).toBe("1033");
  });

  it("defensively handles zero, negative, and non-finite inputs without NaN", () => {
    const res = calculateGstTdsPaise({
      amountPaise: Number.NaN,
      gstRatePercent: -5,
      tdsSection: "194J",
      barterBenefitPaise: -100,
    });
    expect(res.basePaise).toBe(0);
    expect(res.totalGstPaise).toBe(0);
    expect(res.totalTdsPaise).toBe(0);
    expect(res.netCashPayablePaise).toBe(0);
    expect(res.tdsShortfallPaise).toBe(0);
  });

  it("never deducts cash TDS or bypasses ₹20,000 threshold when tdsSection is 194R with barterBenefitPaise: 0", () => {
    const res = calculateGstTdsPaise({
      amountPaise: 1_000_000,
      gstRatePercent: 18,
      tdsSection: "194R",
      barterBenefitPaise: 0,
    });
    expect(res.tdsSection).toBe("194R");
    expect(res.tdsRateBps).toBe(0);
    expect(res.cashTdsPaise).toBe(0);
    expect(res.section194RTriggered).toBe(false);
    expect(res.section194RTdsPaise).toBe(0);
    expect(res.totalTdsPaise).toBe(0);
    expect(res.netCashPayablePaise).toBe(res.grossInvoicePaise);
  });

  it("matches go-fintech-india CGST Rule 35 tax-inclusive decomposition to the exact paisa", () => {
    // ₹100 @ 28% inclusive -> base 7812 paise, GST 2188 paise
    const r28 = calculateGstTdsPaise({
      amountPaise: 10_000,
      gstRatePercent: 28,
      isIntraState: false,
      isTaxInclusive: true,
    });
    expect(r28.basePaise).toBe(7_812);
    expect(r28.totalGstPaise).toBe(2_188);
    expect(r28.basePaise + r28.totalGstPaise).toBe(10_000);

    // ₹100.10 @ 12% inclusive intra-state -> each head extracted at 6%: 10010 * 600 / 11200 = 536.25 -> 536,
    // so base 8938 paise and GST 1072 paise (go-fintech-india CalculateGSTFromInclusiveByState parity)
    const r12 = calculateGstTdsPaise({
      amountPaise: 10_010,
      gstRatePercent: 12,
      isIntraState: true,
      isTaxInclusive: true,
    });
    expect(r12.basePaise).toBe(8_938);
    expect(r12.totalGstPaise).toBe(1_072);
    expect(r12.cgstPaise).toBe(536);
    expect(r12.sgstPaise).toBe(536);
    expect(r12.basePaise + r12.totalGstPaise).toBe(10_010);

    // Legacy rupee wrapper calculateGSTSplit routes through BigInt paise with identical parity
    const split28 = calculateGSTSplit(100, 28, false, true);
    expect(Math.round(split28.baseAmount * 100)).toBe(7_812);
    expect(Math.round(split28.totalTax * 100)).toBe(2_188);
    expect(Math.round(split28.totalPayable * 100)).toBe(10_000);

    const split12 = calculateGSTSplit(100.1, 12, true, true);
    expect(Math.round(split12.baseAmount * 100)).toBe(8_938);
    expect(Math.round(split12.totalTax * 100)).toBe(1_072);
    expect(Math.round(split12.cgstAmount * 100)).toBe(536);
    expect(Math.round(split12.sgstAmount * 100)).toBe(536);
    expect(Math.round(split12.totalPayable * 100)).toBe(10_010);
  });

  it("supports all go-fintech-india canonical TDS wire enums, 5% s.206AA cap for 194O/194Q, alias normalization, and fail-closed RangeError", () => {
    expect(SECTION_206AA_194OQ_MIN_RATE_BPS).toBe(500);

    // Aliases normalize to canonical Go wire enums
    const cAlias = calculateGstTdsPaise({ amountPaise: 1_000_000, gstRatePercent: 0, tdsSection: "194C" });
    expect(cAlias.tdsSection).toBe("194C_OTH");
    expect(cAlias.tdsRateBps).toBe(200);
    expect(cAlias.challanCode).toBe("1024");

    const jAlias = calculateGstTdsPaise({ amountPaise: 1_000_000, gstRatePercent: 0, tdsSection: "194J" });
    expect(jAlias.tdsSection).toBe("194J_PROF");
    expect(jAlias.tdsRateBps).toBe(1000);
    expect(jAlias.challanCode).toBe("1027");

    // 194I_PLANT (2% / 1008) & 194I_LAND (10% / 1009)
    const plant = calculateGstTdsPaise({ amountPaise: 1_000_000, gstRatePercent: 0, tdsSection: "194I_PLANT" });
    expect(plant.tdsRateBps).toBe(200);
    expect(plant.cashTdsPaise).toBe(20_000);
    expect(plant.challanCode).toBe("1008");

    const land = calculateGstTdsPaise({ amountPaise: 1_000_000, gstRatePercent: 0, tdsSection: "194I_LAND" });
    expect(land.tdsRateBps).toBe(1000);
    expect(land.cashTdsPaise).toBe(100_000);
    expect(land.challanCode).toBe("1009");

    // 194Q (0.1% / 1031) & 194O (0.1% / 1035) with 5% s.206AA non-PAN cap
    const qWithPan = calculateGstTdsPaise({ amountPaise: 10_000_000, gstRatePercent: 0, tdsSection: "194Q" });
    expect(qWithPan.tdsRateBps).toBe(10);
    expect(qWithPan.cashTdsPaise).toBe(10_000);
    expect(qWithPan.challanCode).toBe("1031");

    const qNoPan = calculateGstTdsPaise({
      amountPaise: 10_000_000,
      gstRatePercent: 0,
      tdsSection: "194Q",
      hasPan: false,
    });
    expect(qNoPan.tdsRateBps).toBe(500);
    expect(qNoPan.cashTdsPaise).toBe(500_000);

    const oNoPan = calculateGstTdsPaise({
      amountPaise: 10_000_000,
      gstRatePercent: 0,
      tdsSection: "194O",
      hasPan: false,
    });
    expect(oNoPan.tdsRateBps).toBe(500);
    expect(oNoPan.cashTdsPaise).toBe(500_000);
    expect(oNoPan.challanCode).toBe("1035");

    // Fail closed on unknown section strings instead of silently returning 0%
    expect(() =>
      calculateGstTdsPaise({
        amountPaise: 1_000_000,
        tdsSection: "UNKNOWN_SECTION" as TdsSectionCode,
      })
    ).toThrow(RangeError);
  });

  it("throws RangeError when calculated BigInt paise tax or summed totals overflow Number.MAX_SAFE_INTEGER", () => {
    expect(() =>
      calculateGstTdsPaise({
        amountPaise: Number.MAX_SAFE_INTEGER,
        gstRatePercent: 200,
      })
    ).toThrow(RangeError);

    // grossInvoicePaise = basePaise + totalGstPaise must also reject silent MAX_SAFE_INTEGER overflow
    expect(() =>
      calculateGstTdsPaise({
        amountPaise: Number.MAX_SAFE_INTEGER,
        gstRatePercent: 18,
      })
    ).toThrow(RangeError);

    // Cumulative 194R barter sum overflow must throw RangeError
    expect(() =>
      calculateGstTdsPaise({
        amountPaise: 0,
        gstRatePercent: 0,
        priorFYBarterBenefitPaise: Number.MAX_SAFE_INTEGER,
        barterBenefitPaise: 100,
      })
    ).toThrow(RangeError);
  });
});
