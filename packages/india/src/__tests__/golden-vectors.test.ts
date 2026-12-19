import { describe, expect, it } from "vitest";
import gstFy2526 from "./fixtures/golden_gst_fy2025-26.json";
import tdsFy2526 from "./fixtures/golden_tds_fy2025-26.json";
import tdsFy2627 from "./fixtures/golden_tds_fy2026-27.json";
import {
  calculateGstAmountBigInt,
  calculateGstByStateBigInt,
  calculateTaxableFromInclusiveBigInt,
  calculateTdsWithThresholdBigInt,
  getTdsTableForTaxYear,
  resolveTdsPaymentCode,
  roundToNearestRupeeBigInt,
  StatutoryCalculationError,
} from "../statutory-vectors";
import { FY_2026_27_TDS_SECTIONS } from "../tax";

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
      expect(res.act, v.id).toBe(v.expected.act);
      expect(res.paymentCode, v.id).toBe(v.expected.payment_code);
      expect(res.challanCode, v.id).toBe(v.expected.challan_code);
      return;
    }
    default:
      throw new Error(`Unhandled golden vector function "${v.function}" in ${v.id}`);
  }
}

describe("@abeta.dev/india — go-fintech-india shared golden vectors (UP-17)", () => {
  it("loads all 82 canonical vectors (30 GST + 18 TDS FY25-26 + 34 TDS FY26-27) without falsely claiming official verification", () => {
    const counts = FILES.map((f) => f.vectors.length);
    expect(counts).toEqual([30, 18, 34]);
    for (const file of FILES) {
      expect(file.schema_version).toBe(1);
      for (const v of file.vectors) {
        expect(v.verification).not.toBe("official");
        expect(["arithmetic", "library", "secondary"]).toContain(v.verification);
        expect(v.citation.act.length).toBeGreaterThan(0);
        expect(v.citation.text.length).toBeGreaterThan(0);
      }
    }
  });

  it("aligns FY_2026_27_TDS_SECTIONS codes for 194C_IND (1023), 194C_OTH (1024), and 194A (1021)", () => {
    expect(FY_2026_27_TDS_SECTIONS["194C_IND"].challanCode).toBe("1023");
    expect(FY_2026_27_TDS_SECTIONS["194C_OTH"].challanCode).toBe("1024");
    expect(FY_2026_27_TDS_SECTIONS["194A"].challanCode).toBe("1021");
    expect(getTdsTableForTaxYear("FY2025-26").governingAct).toBe("ITA_1961");
    expect(getTdsTableForTaxYear("FY2026-27").governingAct).toBe("ITA_2025");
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
});
