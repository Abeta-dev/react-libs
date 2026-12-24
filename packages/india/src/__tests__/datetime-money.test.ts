import { describe, it, expect } from "vitest";
import {
  CASH_80G_LIMIT_PAISE,
  formatInrCompact,
  formatISTDate,
  formatPaiseInr,
  isCashDonationOver80GCap,
  paiseToRupees,
  resolveIncomeTaxActLabel,
  rupeesToPaise,
  todayIST,
} from "../index";

describe("@abeta.dev/india — IST date, exact-paise INR & statutory helpers", () => {
  describe("todayIST & formatISTDate", () => {
    it("computes IST YYYY-MM-DD across UTC midnight rollover boundaries", () => {
      // 2026-03-31 18:29:59.999 UTC === 2026-03-31 23:59:59.999 IST
      expect(todayIST("2026-03-31T18:29:59.999Z")).toBe("2026-03-31");
      // 2026-03-31 18:30:00.000 UTC === 2026-04-01 00:00:00.000 IST
      expect(todayIST("2026-03-31T18:30:00.000Z")).toBe("2026-04-01");
      expect(todayIST(new Date("2026-03-31T18:30:00.000Z"))).toBe("2026-04-01");
      expect(todayIST(Date.UTC(2026, 2, 31, 18, 30, 0))).toBe("2026-04-01");
      expect(todayIST()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it("returns empty string for invalid date inputs", () => {
      expect(todayIST("not-a-date")).toBe("");
      expect(todayIST("")).toBe("");
      expect(todayIST(Number.NaN)).toBe("");
      expect(todayIST(new Date("invalid"))).toBe("");
      expect(formatISTDate("not-a-date")).toBe("");
      expect(formatISTDate(Number.POSITIVE_INFINITY)).toBe("");
    });

    it("formats IST dates deterministically in en-IN and hi-IN", () => {
      expect(formatISTDate("2026-03-31T18:30:00.000Z")).toBe("01 Apr 2026");
      expect(formatISTDate("2026-03-31T18:30:00.000Z", "en-IN")).toBe("01 Apr 2026");
      expect(formatISTDate("2026-03-31T18:30:00.000Z", "hi-IN")).toBe("01 अप्रैल 2026");
      expect(formatISTDate("2026-12-25T10:00:00.000Z", "hi-IN")).toBe("25 दिसंबर 2026");
    });

    it("parses naive ISO datetimes explicitly as IST (+05:30) so non-IST hosts never drift by +-1 day", () => {
      expect(todayIST("2026-04-01T00:05:00")).toBe("2026-04-01");
      expect(todayIST("2026-04-01T23:55:00")).toBe("2026-04-01");
      expect(todayIST("2026-03-31T23:59:59.999")).toBe("2026-03-31");
      expect(todayIST("2026-04-01 00:30:00")).toBe("2026-04-01");
      expect(formatISTDate("2026-04-01T00:15:00", "en-IN")).toBe("01 Apr 2026");
      expect(resolveIncomeTaxActLabel("2026-03-31T23:59:00", "80G(5D)", "ITA 2025 s.133")).toBe(
        "80G(5D)"
      );
      expect(resolveIncomeTaxActLabel("2026-04-01T00:00:00", "80G(5D)", "ITA 2025 s.133")).toBe(
        "ITA 2025 s.133 (formerly 80G(5D))"
      );
      // Lowercase RFC 3339 't', >3 fractional digits (WebKit-safe), and impossible calendar dates
      expect(todayIST("2026-04-01t00:15:00")).toBe("2026-04-01");
      expect(todayIST("2026-04-01T00:15:00.123456789")).toBe("2026-04-01");
      expect(todayIST("2026-02-30T10:00:00")).toBe("");
      expect(todayIST("2026-02-30")).toBe("");
      expect(formatISTDate("2026-02-30T10:00:00")).toBe("");
    });
  });

  describe("rupeesToPaise & paiseToRupees", () => {
    it("converts safely without float drift and normalizes -0 / non-finite values", () => {
      expect(rupeesToPaise(123.45)).toBe(12_345);
      expect(rupeesToPaise(19.99)).toBe(1_999);
      expect(rupeesToPaise(0.1 + 0.2)).toBe(30);
      expect(rupeesToPaise(-500.25)).toBe(-50_025);
      expect(Object.is(rupeesToPaise(-0.001), 0)).toBe(true);
      expect(rupeesToPaise(Number.NaN)).toBe(0);
      expect(rupeesToPaise(Number.POSITIVE_INFINITY)).toBe(0);

      expect(paiseToRupees(12_345)).toBeCloseTo(123.45, 5);
      expect(paiseToRupees(200_000)).toBe(2_000);
      expect(paiseToRupees(-50_050)).toBeCloseTo(-500.5, 5);
      expect(Object.is(paiseToRupees(-0.9), 0)).toBe(true);
      expect(paiseToRupees(Number.NaN)).toBe(0);
      expect(paiseToRupees(Number.NEGATIVE_INFINITY)).toBe(0);
    });
  });

  describe("formatPaiseInr", () => {
    it("formats Indian 3-2-2 grouped INR purely in integer arithmetic", () => {
      expect(formatPaiseInr(123_456_789)).toBe("₹12,34,567.89");
      expect(formatPaiseInr(-50_000)).toBe("-₹500");
      expect(formatPaiseInr(2_399_950)).toBe("₹23,999.50");
      expect(formatPaiseInr(100_000_000_000)).toBe("₹1,00,00,00,000");
      expect(formatPaiseInr(5)).toBe("₹0.05");
      expect(formatPaiseInr(-50)).toBe("-₹0.50");
      expect(formatPaiseInr(0)).toBe("₹0");
      expect(formatPaiseInr(50_000, { showZeroDecimals: true })).toBe("₹500.00");
      expect(formatPaiseInr(Number.NaN)).toBe("₹0");
      expect(formatPaiseInr(Number.NaN, { showZeroDecimals: true })).toBe("₹0.00");
    });

    it("formats bigint paise natively with exact Indian 3-2-2 grouping and zero precision loss beyond Number.MAX_SAFE_INTEGER", () => {
      expect(formatPaiseInr(0n)).toBe("₹0");
      expect(formatPaiseInr(0n, { showZeroDecimals: true })).toBe("₹0.00");
      expect(formatPaiseInr(100_000n)).toBe("₹1,000");
      expect(formatPaiseInr(100_000n, { showZeroDecimals: true })).toBe("₹1,000.00");
      expect(formatPaiseInr(123_456_789n)).toBe("₹12,34,567.89");
      expect(formatPaiseInr(12_345_678_900n, { showZeroDecimals: true })).toBe("₹12,34,56,789.00");
      expect(formatPaiseInr(-50_000n)).toBe("-₹500");
      expect(formatPaiseInr(-105n)).toBe("-₹1.05");
      expect(formatPaiseInr(-50n)).toBe("-₹0.50");
      expect(formatPaiseInr(5n)).toBe("₹0.05");
      expect(formatPaiseInr(100_000_000_000n)).toBe("₹1,00,00,00,000");
      // Exact int64 max (9_223_372_036_854_775_807n) & min (-9_223_372_036_854_775_808n)
      expect(formatPaiseInr(9_223_372_036_854_775_807n)).toBe("₹92,23,37,20,36,85,47,758.07");
      expect(formatPaiseInr(-9_223_372_036_854_775_808n)).toBe("-₹92,23,37,20,36,85,47,758.08");
      // Beyond Number.MAX_SAFE_INTEGER where IEEE-754 float conversion would drop the least-significant paisa
      expect(formatPaiseInr(10_000_000_000_000_000_001n)).toBe("₹1,00,00,00,00,00,00,00,000.01");
      expect(formatPaiseInr(-10_000_000_000_000_000_001n)).toBe("-₹1,00,00,00,00,00,00,00,000.01");
      expect(formatPaiseInr(10_000_000_000_000_000_000n, { showZeroDecimals: true })).toBe(
        "₹1,00,00,00,00,00,00,00,000.00"
      );
      // Non-integer / negative-zero / non-finite / large-integer number edge cases unified on BigInt math
      expect(formatPaiseInr(-0.5)).toBe("₹0");
      expect(formatPaiseInr(105.9)).toBe("₹1.05");
      expect(formatPaiseInr(-105.9)).toBe("-₹1.05");
      expect(formatPaiseInr(Number.POSITIVE_INFINITY)).toBe("₹0");
      expect(formatPaiseInr(Number.NEGATIVE_INFINITY, { showZeroDecimals: true })).toBe("₹0.00");
      expect(formatPaiseInr(1e23)).toBe("₹99,99,99,99,99,99,99,99,16,113.92");
      // Defensive runtime check for non-number / non-bigint inputs
      expect(formatPaiseInr(null as unknown as number)).toBe("₹0");
      expect(formatPaiseInr("100000" as unknown as number, { showZeroDecimals: true })).toBe("₹0.00");
    });
  });

  describe("formatInrCompact", () => {
    it("formats Crore, Lakh, Thousand, and sub-thousand amounts in en-IN and hi-IN", () => {
      expect(formatInrCompact(12_500_000)).toBe("₹1.25 Cr");
      expect(formatInrCompact(450_000)).toBe("₹4.5 L");
      expect(formatInrCompact(12_000)).toBe("₹12 K");
      expect(formatInrCompact(750)).toBe("₹750");
      expect(formatInrCompact(-450_000)).toBe("-₹4.5 L");
      expect(formatInrCompact(12_500_000, { locale: "hi-IN" })).toBe("₹1.25 करोड़");
      expect(formatInrCompact(450_000, { locale: "hi-IN" })).toBe("₹4.5 लाख");
      expect(formatInrCompact(12_000, { locale: "hi-IN" })).toBe("₹12 हज़ार");
      expect(formatInrCompact(12_567_000, { decimals: 1 })).toBe("₹1.3 Cr");
      expect(formatInrCompact(12_567_000, { decimals: 0 })).toBe("₹1 Cr");
      expect(formatInrCompact(Number.NaN)).toBe("₹0");
      // Boundary rollover and negative-zero suppression
      expect(formatInrCompact(999.999, { decimals: 2 })).toBe("₹1 K");
      expect(formatInrCompact(99_999.99, { decimals: 2 })).toBe("₹1 L");
      expect(formatInrCompact(9_999_999, { decimals: 2 })).toBe("₹1 Cr");
      expect(formatInrCompact(-0.001, { decimals: 2 })).toBe("₹0");
      // Optional { space: false } compact output without breaking default { space: true }
      expect(formatInrCompact(35_000)).toBe("₹35 K");
      expect(formatInrCompact(35_000, { space: true })).toBe("₹35 K");
      expect(formatInrCompact(35_000, { space: false })).toBe("₹35K");
      expect(formatInrCompact(450_000, { space: false })).toBe("₹4.5L");
      expect(formatInrCompact(12_500_000, { space: false })).toBe("₹1.25Cr");
      expect(formatInrCompact(-35_000, { space: false })).toBe("-₹35K");
      expect(formatInrCompact(750, { space: false })).toBe("₹750");
      expect(formatInrCompact(12_500_000, { locale: "hi-IN", space: false })).toBe("₹1.25करोड़");
      expect(formatInrCompact(999.999, { decimals: 2, space: false })).toBe("₹1K");
      // Extreme finite magnitudes serialized in scientific notation must never corrupt exponents
      expect(formatInrCompact(1.2e107)).toBe("₹1.2e+100 Cr");
      expect(formatInrCompact(1.2e107, { space: false })).toBe("₹1.2e+100Cr");
    });
  });

  describe("80G cash cap & Income-tax Act label resolution", () => {
    it("enforces the ₹2,000 (200,000 paise) cash donation cap", () => {
      expect(CASH_80G_LIMIT_PAISE).toBe(200_000);
      expect(isCashDonationOver80GCap("cash", 200_000)).toBe(false);
      expect(isCashDonationOver80GCap("cash", 200_001)).toBe(true);
      expect(isCashDonationOver80GCap("  CASH ", 300_000)).toBe(true);
      expect(isCashDonationOver80GCap("upi", 500_000)).toBe(false);
      expect(isCashDonationOver80GCap("neft", 1_000_000)).toBe(false);
      expect(isCashDonationOver80GCap("cash", Number.NaN)).toBe(false);
    });

    it("resolves Income-tax Act, 1961 vs 2025 section labels at the 2026-04-01 IST boundary", () => {
      expect(resolveIncomeTaxActLabel("2026-03-31T18:29:59.999Z", "80G(5D)", "ITA 2025 s.133")).toBe(
        "80G(5D)"
      );
      expect(resolveIncomeTaxActLabel("2026-03-31T18:30:00.000Z", "80G(5D)", "ITA 2025 s.133")).toBe(
        "ITA 2025 s.133 (formerly 80G(5D))"
      );
      expect(resolveIncomeTaxActLabel("2026-04-01", "80G(5D)", "ITA 2025 s.133")).toBe(
        "ITA 2025 s.133 (formerly 80G(5D))"
      );
      expect(resolveIncomeTaxActLabel("2026-04-01", "80G", "s.133 (80G)")).toBe("s.133 (80G)");
      expect(resolveIncomeTaxActLabel("invalid", "80G(5D)", "ITA 2025 s.133")).toBe("80G(5D)");
    });
  });
});
