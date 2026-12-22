import { describe, expect, it } from "vitest";
import gstFy2526 from "./fixtures/golden_gst_fy2025-26.json";
import tdsFy2526 from "./fixtures/golden_tds_fy2025-26.json";
import tdsFy2627 from "./fixtures/golden_tds_fy2026-27.json";
import {
  calculateGstAmountBigInt,
  calculateGstByStateBigInt,
  calculateTaxableFromInclusiveBigInt,
  calculateTdsWithThresholdBigInt,
  deducteeKindFromPAN,
  getTdsTableForTaxYear,
  MAX_INT64_PAISE,
  resolveTdsPaymentCode,
  roundToNearestRupeeBigInt,
  StatutoryCalculationError,
} from "../statutory-vectors";
import { FY_2026_27_TDS_SECTIONS } from "../tax";
import { validatePAN } from "../validators";
import * as legacyIndiaBarrel from "../../../../src/india";

interface GoldenVector {
  id: string;
  function: string;
  description: string;
  citation: { act: string; section: string; rule: string; notification: string; text: string };
  verification: string;
  input: Record<string, string | number>;
  expected: Record<string, string | number | boolean>;
}

interface GoldenFile {
  schema_version: number;
  domain: string;
  tax_year: string;
  vectors: GoldenVector[];
}

const FILES: GoldenFile[] = [gstFy2526, tdsFy2526, tdsFy2627] as GoldenFile[];

function assertExpectedError(fn: () => unknown, expectedErrName: string, id: string): void {
  let caught: unknown;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  expect(caught, `${id} should throw ${expectedErrName}`).toBeInstanceOf(StatutoryCalculationError);
  expect((caught as StatutoryCalculationError).code, `${id} error code`).toBe(expectedErrName);
}

function runVector(v: GoldenVector): void {
  const expErr = typeof v.expected.error === "string" ? v.expected.error : null;

  switch (v.function) {
    case "gst_amount": {
      const exec = () => calculateGstAmountBigInt(BigInt(v.input.taxable_paise), Number(v.input.rate_bps));
      if (expErr) return assertExpectedError(exec, expErr, v.id);
      expect(exec().toString(), v.id).toBe(String(v.expected.gst_paise));
      return;
    }
    case "gst_inclusive": {
      const exec = () =>
        calculateTaxableFromInclusiveBigInt(BigInt(v.input.gross_paise), Number(v.input.rate_bps));
      if (expErr) return assertExpectedError(exec, expErr, v.id);
      const res = exec();
      expect(res.taxablePaise.toString(), v.id).toBe(String(v.expected.taxable_paise));
      expect(res.gstPaise.toString(), v.id).toBe(String(v.expected.gst_paise));
      return;
    }
    case "gst_by_state": {
      const exec = () =>
        calculateGstByStateBigInt(
          BigInt(v.input.taxable_paise),
          Number(v.input.rate_bps),
          String(v.input.seller_state),
          String(v.input.buyer_state)
        );
      if (expErr) return assertExpectedError(exec, expErr, v.id);
      const res = exec();
      expect(res.supplyType, v.id).toBe(v.expected.supply_type);
      expect(res.cgstPaise.toString(), v.id).toBe(String(v.expected.cgst_paise));
      expect(res.sgstPaise.toString(), v.id).toBe(String(v.expected.sgst_paise));
      expect(res.igstPaise.toString(), v.id).toBe(String(v.expected.igst_paise));
      expect(res.totalTaxPaise.toString(), v.id).toBe(String(v.expected.total_tax_paise));
      expect(res.totalInvoicePaise.toString(), v.id).toBe(String(v.expected.total_invoice_paise));
      return;
    }
    case "round_to_nearest_rupee": {
      const exec = () => roundToNearestRupeeBigInt(BigInt(v.input.paise));
      if (expErr) return assertExpectedError(exec, expErr, v.id);
      expect(exec().toString(), v.id).toBe(String(v.expected.paise));
      return;
    }
    case "tds_threshold": {
      const exec = () =>
        calculateTdsWithThresholdBigInt({
          section: String(v.input.section),
          grossPaise: BigInt(v.input.gross_paise),
          priorFyTotalPaise: BigInt(v.input.prior_fy_total_paise),
          pan: String(v.input.pan),
          fyStartYear: Number(v.input.fy_start_year),
        });
      if (expErr) return assertExpectedError(exec, expErr, v.id);
      const res = exec();
      expect(res.thresholdExceeded, v.id).toBe(v.expected.threshold_exceeded);
      expect(res.cumulativeAmountPaise.toString(), v.id).toBe(String(v.expected.cumulative_amount_paise));
      expect(res.singleLimitPaise.toString(), v.id).toBe(String(v.expected.single_limit_paise));
      expect(res.monthlyLimitPaise.toString(), v.id).toBe(String(v.expected.monthly_limit_paise));
      expect(res.annualLimitPaise.toString(), v.id).toBe(String(v.expected.annual_limit_paise));
      expect(res.taxableBasePaise.toString(), v.id).toBe(String(v.expected.taxable_base_paise));
      expect(res.baseRateBps, v.id).toBe(v.expected.base_rate_bps);
      expect(res.effectiveRateBps, v.id).toBe(v.expected.effective_rate_bps);
      expect(res.section206aaApplied, v.id).toBe(v.expected.section_206aa_applied);
      expect(res.tdsPaise.toString(), v.id).toBe(String(v.expected.tds_paise));
      expect(res.netPayablePaise.toString(), v.id).toBe(String(v.expected.net_payable_paise));
      expect(res.statutoryCode, v.id).toBe(v.expected.statutory_code);
      return;
    }
    case "tds_payment_code": {
      const exec = () =>
        resolveTdsPaymentCode(
          String(v.input.section),
          String(v.input.deductee_kind),
          String(v.input.as_of)
        );
      if (expErr) return assertExpectedError(exec, expErr, v.id);
      const res = exec();
      expect(res.section, v.id).toBe(v.expected.section);
      expect(res.deducteeKind, v.id).toBe(v.expected.deductee_kind);
      expect(res.act, v.id).toBe(v.expected.act);
      expect(res.paymentCode, v.id).toBe(v.expected.payment_code);
      expect(res.challanCode, v.id).toBe(v.expected.challan_code);
      expect(res.citation, v.id).toBe(v.expected.citation);
      return;
    }
    default:
      throw new Error(`Unhandled golden vector function "${v.function}" in ${v.id}`);
  }
}

describe("@abeta.dev/india — go-fintech-india shared golden vectors", () => {
  it("loads all 110 canonical vectors (33 GST + 26 TDS FY25-26 + 51 TDS FY26-27) with valid PANs and zero placeholder/official claims", () => {
    const counts = FILES.map((f) => f.vectors.length);
    expect(counts).toEqual([33, 26, 51]);
    for (const file of FILES) {
      expect(file.schema_version).toBe(1);
      for (const v of file.vectors) {
        expect(v.verification).not.toBe("official");
        expect(["arithmetic", "library", "secondary"]).toContain(v.verification);
        expect(v.citation.act.length).toBeGreaterThan(0);
        expect(v.citation.text.length).toBeGreaterThan(0);
        expect(v.citation.text.startsWith("Statutory basis for:")).toBe(false);
        if (v.function === "tds_threshold" && v.expected.section_206aa_applied === false) {
          const pan = String(v.input.pan ?? "");
          if (pan.length > 0) {
            expect(validatePAN(pan), `${v.id} valid-PAN fixture ${pan}`).toBeUndefined();
          }
        }
      }
    }
  });

  it("aligns FY_2026_27_TDS_SECTIONS and legacy src/india re-exports with canonical single-source registry", () => {
    expect(FY_2026_27_TDS_SECTIONS["194C_IND"].challanCode).toBe("1023");
    expect(FY_2026_27_TDS_SECTIONS["194C_OTH"].challanCode).toBe("1024");
    expect(FY_2026_27_TDS_SECTIONS["194A"].challanCode).toBe("1021");
    expect(getTdsTableForTaxYear("FY2025-26").governingAct).toBe("ITA_1961");
    expect(getTdsTableForTaxYear("FY2026-27").governingAct).toBe("ITA_2025");
    expect(legacyIndiaBarrel.calculateTdsWithThresholdBigInt).toBe(calculateTdsWithThresholdBigInt);
    expect(legacyIndiaBarrel.resolveTdsPaymentCode).toBe(resolveTdsPaymentCode);
    expect(legacyIndiaBarrel.deducteeKindFromPAN).toBe(deducteeKindFromPAN);
  });

  for (const file of FILES) {
    describe(`${file.domain.toUpperCase()} ${file.tax_year}`, () => {
      for (const vector of file.vectors) {
        it(`${vector.id}: ${vector.description}`, () => {
          runVector(vector);
        });
      }
    });
  }

  describe("statutory PoC regression guards (194I monthly, 194O entity, 206AA strict PAN, 99->99, dates & history)", () => {
    it("enforces Finance Act 2025 194I Rs 50,000 monthly limit without annual catch-up, while preserving pre-FA2025 Rs 2.4L annual schedule", () => {
      // FY 2025-26: Rs 40k prior + Rs 40k current -> Rs 0 TDS (monthly limit Rs 50k not exceeded)
      const fy25NoTds = calculateTdsWithThresholdBigInt({
        section: "194I_LAND",
        grossPaise: 4_000_000n,
        priorFyTotalPaise: 4_000_000n,
        pan: "ABCCE1234F",
        fyStartYear: 2025,
      });
      expect(fy25NoTds.thresholdExceeded).toBe(false);
      expect(fy25NoTds.tdsPaise).toBe(0n);
      expect(fy25NoTds.monthlyLimitPaise).toBe(5_000_000n);
      expect(fy25NoTds.annualLimitPaise).toBe(0n);

      // FY 2026-27: Rs 60k current + Rs 40k prior -> taxes ONLY Rs 60k (no annual catch-up on Rs 1L!)
      const fy26SingleMonth = calculateTdsWithThresholdBigInt({
        section: "194I_LAND",
        grossPaise: 6_000_000n,
        priorFyTotalPaise: 4_000_000n,
        pan: "ABCCE1234F",
        fyStartYear: 2026,
      });
      expect(fy26SingleMonth.thresholdExceeded).toBe(true);
      expect(fy26SingleMonth.taxableBasePaise).toBe(6_000_000n);
      expect(fy26SingleMonth.tdsPaise).toBe(600_000n);

      // Historical FY 2024-25: Rs 2,40,000 annual aggregate limit with catch-up
      const fy24Rent = calculateTdsWithThresholdBigInt({
        section: "194I_LAND",
        grossPaise: 5_000_000n,
        priorFyTotalPaise: 20_000_000n,
        pan: "ABCCE1234F",
        fyStartYear: 2024,
      });
      expect(fy24Rent.annualLimitPaise).toBe(24_000_000n);
      expect(fy24Rent.monthlyLimitPaise).toBe(0n);
      expect(fy24Rent.thresholdExceeded).toBe(true);
      expect(fy24Rent.taxableBasePaise).toBe(25_000_000n);

      // Historical FY 2023-24: pre-FA2024 194H 5% rate & Rs 15k limit; 194J Rs 30k limit
      const fy23Comm = calculateTdsWithThresholdBigInt({
        section: "194H",
        grossPaise: 1_600_000n,
        priorFyTotalPaise: 0n,
        pan: "ABCCE1234F",
        fyStartYear: 2023,
      });
      expect(fy23Comm.baseRateBps).toBe(500);
      expect(fy23Comm.annualLimitPaise).toBe(1_500_000n);
      expect(fy23Comm.tdsPaise).toBe(80_000n);
    });

    it("restricts Section 194O Rs 5,00,000 exemption strictly to valid Individual (P) and HUF (H) PANs", () => {
      for (const pan of ["ABCPE1234F", "ABCHE1234F"]) {
        const res = calculateTdsWithThresholdBigInt({
          section: "194O",
          grossPaise: 10_000_000n,
          priorFyTotalPaise: 0n,
          pan,
          fyStartYear: 2026,
        });
        expect(res.thresholdExceeded).toBe(false);
        expect(res.annualLimitPaise).toBe(50_000_000n);
        expect(res.tdsPaise).toBe(0n);
      }

      // Company (C) / Firm (F) -> Rs 0 threshold, 0.1% from Rupee 1
      for (const pan of ["ABCCE1234F", "ABCFE1234F"]) {
        const res = calculateTdsWithThresholdBigInt({
          section: "194O",
          grossPaise: 10_000_000n,
          priorFyTotalPaise: 0n,
          pan,
          fyStartYear: 2026,
        });
        expect(res.thresholdExceeded).toBe(true);
        expect(res.annualLimitPaise).toBe(0n);
        expect(res.effectiveRateBps).toBe(10);
        expect(res.section206aaApplied).toBe(false);
        expect(res.tdsPaise).toBe(10_000n);
      }

      // Missing or invalid PAN -> Rs 0 threshold + 5% Section 206AA floor
      for (const pan of ["", "INVALID", "ABCDE1234F"]) {
        const res = calculateTdsWithThresholdBigInt({
          section: "194O",
          grossPaise: 10_000_000n,
          priorFyTotalPaise: 0n,
          pan,
          fyStartYear: 2026,
        });
        expect(res.thresholdExceeded).toBe(true);
        expect(res.annualLimitPaise).toBe(0n);
        expect(res.effectiveRateBps).toBe(500);
        expect(res.section206aaApplied).toBe(true);
        expect(res.tdsPaise).toBe(500_000n);
      }
    });

    it("enforces strict validatePAN for Section 206AA across malformed and invalid-entity PAN strings", () => {
      for (const badPan of ["INVALID", "N/A", "1234", "ABCDE1234F", "   "]) {
        const res = calculateTdsWithThresholdBigInt({
          section: "194C_OTH",
          grossPaise: 3_000_100n,
          priorFyTotalPaise: 0n,
          pan: badPan,
          fyStartYear: 2026,
        });
        expect(res.section206aaApplied, badPan).toBe(true);
        expect(res.effectiveRateBps, badPan).toBe(2_000);
      }
    });

    it("validates GST state codes, classifies 99->99 as INTER_STATE, rounds negative paise, and guards FY/overflow", () => {
      const centre = calculateGstByStateBigInt(100_000n, 1800, "99", "99");
      expect(centre.supplyType).toBe("INTER_STATE");
      expect(centre.igstPaise).toBe(18_000n);
      expect(centre.cgstPaise).toBe(0n);

      assertExpectedError(() => calculateGstByStateBigInt(100_000n, 1800, "00", "27"), "ErrInvalidStateCode", "bad seller");
      assertExpectedError(() => calculateGstByStateBigInt(100_000n, 1800, "27", "XX"), "ErrInvalidStateCode", "bad buyer");

      expect(roundToNearestRupeeBigInt(-12_350n)).toBe(-12_400n);
      expect(roundToNearestRupeeBigInt(-12_349n)).toBe(-12_300n);

      assertExpectedError(
        () =>
          calculateTdsWithThresholdBigInt({
            section: "194C_IND",
            grossPaise: 100n,
            priorFyTotalPaise: 0n,
            pan: "ABCPE1234F",
            fyStartYear: 0,
          }),
        "ErrInvalidFinancialYear",
        "fy=0"
      );
      assertExpectedError(
        () =>
          calculateTdsWithThresholdBigInt({
            section: "194C_IND",
            grossPaise: 1n,
            priorFyTotalPaise: MAX_INT64_PAISE,
            pan: "ABCPE1234F",
            fyStartYear: 2026,
          }),
        "ErrTDSAmountOverflow",
        "int64 overflow"
      );
    });

    it("enforces fail-closed bare 194A, hyphen/space normalization, upfront deducteeKind validation, strict IST asOfDate, and deducteeKindFromPAN", () => {
      assertExpectedError(() => resolveTdsPaymentCode("194A", "", "2026-04-01"), "ErrAmbiguousTDSSection", "bare 194A");
      assertExpectedError(() => resolveTdsPaymentCode(" 194 A ", "", "2026-04-01"), "ErrAmbiguousTDSSection", "spaced 194 A");
      assertExpectedError(() => resolveTdsPaymentCode("194R", "BOGUS", "2026-04-01"), "ErrUnknownDeducteeKind", "bogus kind on 194R");
      assertExpectedError(() => resolveTdsPaymentCode("194R", "", "not-a-date"), "ErrInvalidDate", "invalid asOfDate");
      assertExpectedError(() => resolveTdsPaymentCode("194R", "", "2026-02-31"), "ErrInvalidDate", "impossible date");

      // IST timestamp boundary consistency with tax.ts (18:00Z = 23:30 IST Mar 31 vs 18:30Z = 00:00 IST Apr 1)
      expect(resolveTdsPaymentCode("194C_IND", "", "2026-03-31T18:00:00Z").act).toBe("ITA_1961");
      expect(resolveTdsPaymentCode("194C_IND", "", "2026-03-31T18:30:00Z").act).toBe("ITA_2025");
      expect(resolveTdsPaymentCode("194C_IND", "", "2026-03-31T18:30:00Z").paymentCode).toBe("393(1)-1023");
      expect(resolveTdsPaymentCode(" 194-A (BANK_SENIOR) ", "", "2026-04-01").challanCode).toBe("1020");
      expect(resolveTdsPaymentCode("194-J(DIRECTOR)", "", "2026-04-01").challanCode).toBe("1028");
      expect(resolveTdsPaymentCode("194R_INKIND", "", "2026-04-01").challanCode).toBe("1034");

      expect(deducteeKindFromPAN("ABCPE1234F")).toBe("INDIVIDUAL_HUF");
      expect(deducteeKindFromPAN("ABCHE1234F")).toBe("INDIVIDUAL_HUF");
      for (const entity of ["A", "B", "C", "F", "G", "J", "L", "T"]) {
        expect(deducteeKindFromPAN(`ABC${entity}E1234F`)).toBe("OTHER");
      }
      assertExpectedError(() => deducteeKindFromPAN("ABCDE1234F"), "ErrInvalidPAN", "invalid entity D");
      assertExpectedError(() => deducteeKindFromPAN("INVALID"), "ErrInvalidPAN", "malformed PAN");
    });

    it("fails closed with ErrConflictingDeducteeKind when pre-qualified sections conflict with explicit deducteeKind", () => {
      const conflictCases: ReadonlyArray<[string, string]> = [
        ["194C_IND", "OTHER"],
        ["194C(IND)", "OTHER"],
        ["194C-IND", "OTHER"],
        ["194C_OTH", "INDIVIDUAL_HUF"],
        ["194C(OTH)", "INDIVIDUAL_HUF"],
        ["194C-OTH", "INDIVIDUAL_HUF"],
        ["194C_IND", "  other "],
        ["194C_OTH", " individual_huf "],
      ];

      for (const [section, kind] of conflictCases) {
        for (const asOf of ["2026-03-31", "2026-04-02"]) {
          assertExpectedError(
            () => resolveTdsPaymentCode(section, kind, asOf),
            "ErrConflictingDeducteeKind",
            `${section} vs ${kind} on ${asOf}`
          );
        }
      }

      // Matching or unspecified deducteeKind still resolves cleanly
      for (const section of ["194C_IND", "194C(IND)", "194C-IND"]) {
        for (const kind of ["", "INDIVIDUAL_HUF"]) {
          const res = resolveTdsPaymentCode(section, kind, "2026-04-02");
          expect(res.section).toBe("194C");
          expect(res.deducteeKind).toBe("INDIVIDUAL_HUF");
          expect(res.paymentCode).toBe("393(1)-1023");
          expect(res.challanCode).toBe("1023");
        }
      }
      for (const section of ["194C_OTH", "194C(OTH)", "194C-OTH"]) {
        for (const kind of ["", "OTHER"]) {
          const res = resolveTdsPaymentCode(section, kind, "2026-04-02");
          expect(res.section).toBe("194C");
          expect(res.deducteeKind).toBe("OTHER");
          expect(res.paymentCode).toBe("393(1)-1024");
          expect(res.challanCode).toBe("1024");
        }
      }

      // PAN-derived deducteeKind conflict parity (PAN 4th char vs pre-qualified section)
      assertExpectedError(
        () => resolveTdsPaymentCode("194C_IND", deducteeKindFromPAN("ABCCE1234F"), "2026-04-02"),
        "ErrConflictingDeducteeKind",
        "194C_IND vs Company PAN"
      );
      assertExpectedError(
        () => resolveTdsPaymentCode("194C_OTH", deducteeKindFromPAN("ABCPE1234F"), "2026-04-02"),
        "ErrConflictingDeducteeKind",
        "194C_OTH vs Individual PAN"
      );
      expect(
        resolveTdsPaymentCode("194C_IND", deducteeKindFromPAN("ABCHE1234F"), "2026-04-02").paymentCode
      ).toBe("393(1)-1023");

      // ErrInvalidDate takes precedence before section/kind/conflict checks (go-fintech-india parity)
      assertExpectedError(
        () => resolveTdsPaymentCode("195", "BOGUS", ""),
        "ErrInvalidDate",
        "invalid date precedes unknown section"
      );
      assertExpectedError(
        () => resolveTdsPaymentCode("194C_IND", "OTHER", "not-a-date"),
        "ErrInvalidDate",
        "invalid date precedes conflicting deductee kind"
      );

      // Non-ASCII whitespace and overlong section strings fail closed (bounded ASCII normalizer)
      assertExpectedError(
        () => resolveTdsPaymentCode("194A\u00A0(BANK)", "", "2026-04-02"),
        "ErrUnknownTDSPaymentSection",
        "non-ASCII whitespace rejected"
      );
      assertExpectedError(
        () => resolveTdsPaymentCode("194C".repeat(20), "OTHER", "2026-04-02"),
        "ErrUnknownTDSPaymentSection",
        "overlong section rejected"
      );

      // Unknown deducteeKind still takes precedence over conflict check
      assertExpectedError(
        () => resolveTdsPaymentCode("194C_IND", "BOGUS", "2026-04-02"),
        "ErrUnknownDeducteeKind",
        "194C_IND vs BOGUS"
      );

      // Defensive runtime guards for non-string inputs
      assertExpectedError(
        () => resolveTdsPaymentCode(null as unknown as string, "", "2026-04-02"),
        "ErrUnknownTDSPaymentSection",
        "non-string section"
      );
      assertExpectedError(
        () => resolveTdsPaymentCode("194C_IND", null as unknown as string, "2026-04-02"),
        "ErrUnknownDeducteeKind",
        "non-string deducteeKind"
      );
      assertExpectedError(
        () =>
          calculateTdsWithThresholdBigInt({
            section: null as unknown as string,
            grossPaise: 100n,
            priorFyTotalPaise: 0n,
            pan: "ABCPE1234F",
            fyStartYear: 2026,
          }),
        "ErrUnsupportedTDSSection",
        "non-string threshold section"
      );
    });

    it("normalizes hyphens, underscores, and whitespace uniformly across 194A(BANK-SENIOR) and 194R(KIND) aliases", () => {
      for (const section of [
        "194A(BANK-SENIOR)",
        "194A(BANK_SENIOR)",
        "194A_BANK_SENIOR",
        "194A-BANK-SENIOR",
        "194-A(BANK-SENIOR)",
        "194A(BANK SENIOR)",
        " 194-a (bank-senior) ",
      ]) {
        const res = resolveTdsPaymentCode(section, "", "2026-04-02");
        expect(res.section, section).toBe("194A(BANK_SENIOR)");
        expect(res.act, section).toBe("ITA_2025");
        expect(res.paymentCode, section).toBe("393(1)-1020");
        expect(res.challanCode, section).toBe("1020");
      }

      for (const section of [
        "194R(KIND)",
        "194R_KIND",
        "194R-KIND",
        "194-R (kind)",
        "194R(INKIND)",
        "194R_INKIND",
        "194R(IN-KIND)",
        "194R(IN_KIND)",
        "194R(IN KIND)",
      ]) {
        const post = resolveTdsPaymentCode(section, "", "2026-04-02");
        expect(post.section, section).toBe("194R(INKIND)");
        expect(post.act, section).toBe("ITA_2025");
        expect(post.paymentCode, section).toBe("393(1)-1034");
        expect(post.challanCode, section).toBe("1034");

        const pre = resolveTdsPaymentCode(section, "", "2026-03-31");
        expect(pre.section, `${section} pre`).toBe("194R(INKIND)");
        expect(pre.act, `${section} pre`).toBe("ITA_1961");
        expect(pre.paymentCode, `${section} pre`).toBe("");
        expect(pre.challanCode, `${section} pre`).toBe("");
      }
    });
  });
});
