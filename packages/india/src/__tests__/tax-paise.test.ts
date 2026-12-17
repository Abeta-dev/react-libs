import { describe, it, expect } from "vitest";
import {
  calculateGstTdsPaise,
  FY_2026_27_TDS_SECTIONS,
  SECTION_194R_THRESHOLD_PAISE,
  SECTION_206AA_MIN_RATE_BPS,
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
    expect(res.section194RTriggered).toBe(false);
    expect(res.challanCode).toBe("1027");
    expect(res.statutoryLabel).toBe("Section 393(1) (formerly Section 194J)");
  });

  it("conserves odd paise exactly in intra-state CGST + SGST split and tax-inclusive reverse calculation", () => {
    // Odd total GST: 333 paise at 18% -> 60 paise? Try 105 paise at 5% = 5.25 -> 5 paise (odd!)
    const oddExclusive = calculateGstTdsPaise({
      amountPaise: 105,
      gstRatePercent: 5,
      isIntraState: true,
    });
    expect(oddExclusive.totalGstPaise).toBe(5);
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
    expect(inclusive.challanCode).toBe("1021");
  });

  it("supports 194C_IND (1%), 194J_TECH (2%), 194H (2%), and pre-2026-04-01 Income-tax Act 1961 labels", () => {
    const ind = calculateGstTdsPaise({
      amountPaise: 5_000_000,
      gstRatePercent: 0,
      tdsSection: "194C_IND",
      asOfDate: "2026-03-31T18:00:00Z", // 23:30 IST on 2026-03-31 (pre-ITA 2025)
    });
    expect(ind.tdsRateBps).toBe(100);
    expect(ind.cashTdsPaise).toBe(50_000);
    expect(ind.statutoryLabel).toBe("Section 194C (Individual/HUF)");

    const tech = calculateGstTdsPaise({
      amountPaise: 5_000_000,
      gstRatePercent: 18,
      tdsSection: "194J_TECH",
    });
    expect(tech.tdsRateBps).toBe(200);
    expect(tech.cashTdsPaise).toBe(100_000);

    const comm = calculateGstTdsPaise({
      amountPaise: 5_000_000,
      gstRatePercent: 18,
      tdsSection: "194H",
    });
    expect(comm.tdsRateBps).toBe(200);
    expect(comm.cashTdsPaise).toBe(100_000);
    expect(FY_2026_27_TDS_SECTIONS["194H"].challanCode).toBe("94H");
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

    // 3. Prior FY already exceeded ₹20,000 -> only incremental barter taxed
    const alreadyAbove = calculateGstTdsPaise({
      amountPaise: 0,
      gstRatePercent: 0,
      priorFYBarterBenefitPaise: 2_500_000,
      barterBenefitPaise: 1_000_000,
    });
    expect(alreadyAbove.section194RTriggered).toBe(true);
    expect(alreadyAbove.section194RTaxablePaise).toBe(1_000_000);
    expect(alreadyAbove.section194RTdsPaise).toBe(100_000);
    expect(alreadyAbove.statutoryLabel).toBe("Section 393(1) (formerly Section 194R)");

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
  });
});
