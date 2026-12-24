import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  buildCsv,
  buildTsv,
  copyTextSafe,
  createDebouncedCallback,
  createDebouncer,
  csvSafeCell,
  dateInputToEndOfDayISO,
  downloadCsv,
  formatMinorCurrency,
  formatScaled,
  formatUnitCost,
  fromMinor,
  isRangeTextInvalid,
  isoToDateInput,
  minorFactor,
  parseNonNeg,
  resolveSiblingBound,
  safeAllowedHostUrl,
  safeImageUrl,
  safeOAuthRedirectUrl,
  sameTimezone,
  sanitizeSpreadsheetValue,
  sanitizeTsvCell,
  syncRangeText,
  toISO,
  toMinor,
  toMinorStrict,
  utcHourLocal,
} from "../utils";

describe("numericInput (BigInt exact scaling)", () => {
  it("parses non-negative decimals accurately without floating-point drift", () => {
    expect(parseNonNeg("19.99", 100)).toBe(1999);
    expect(parseNonNeg("0.1", 100)).toBe(10);
    expect(parseNonNeg("12.", 100)).toBe(1200);
    expect(parseNonNeg(".5", 100)).toBe(50);
    expect(parseNonNeg("1,234.56", 100)).toBe(123456);
    expect(parseNonNeg("12,34,567.89", 100)).toBe(123456789);
    expect(parseNonNeg("10\u00A0000", 1)).toBe(10000);
    expect(parseNonNeg("10\u00A0000.5", 100)).toBe(1000050);
    expect(parseNonNeg("10\u202F000", 1)).toBe(10000);
    expect(parseNonNeg("\u00A010\u00A0000\u00A0", 1)).toBe(10000);
    expect(parseNonNeg("42", 1)).toBe(42);
    expect(parseNonNeg("0", 100)).toBe(0);
  });

  it("rejects negatives, scientific notation, malformed separators, excess precision, and overflow", () => {
    expect(parseNonNeg("", 100)).toBeNull();
    expect(parseNonNeg("-5", 100)).toBeNull();
    expect(parseNonNeg("1e5", 1)).toBeNull();
    expect(parseNonNeg("1,,000", 1)).toBeNull();
    expect(parseNonNeg(",500", 1)).toBeNull();
    expect(parseNonNeg("12,50", 100)).toBeNull();
    expect(parseNonNeg("1,234 567", 1)).toBeNull();
    expect(parseNonNeg("1 2 3", 1)).toBeNull();
    expect(parseNonNeg("10\u00A0\u00A0000", 1)).toBeNull();
    expect(parseNonNeg("10\u202F\u202F000", 1)).toBeNull();
    expect(parseNonNeg("10\u00A0\u202F000", 1)).toBeNull();
    expect(parseNonNeg("9".repeat(80), 1)).toBeNull();
    expect(parseNonNeg("12.345", 100)).toBeNull();
    expect(parseNonNeg("12.5", 1)).toBeNull();
    expect(parseNonNeg(".", 100)).toBeNull();
    expect(parseNonNeg("9999999999999999.99", 100)).toBeNull();
  });

  it("formats scaled integers cleanly, supports opt-in allowNonInteger, and preserves live user drafts in syncRangeText", () => {
    expect(formatScaled(1250, 100)).toBe("12.5");
    expect(formatScaled(1200, 100)).toBe("12");
    expect(formatScaled(1205, 100)).toBe("12.05");
    expect(formatScaled(0, 100)).toBe("0");
    expect(formatScaled(null, 100)).toBe("");
    // Default rejects non-integers; opt-in allowNonInteger formats without float drift
    expect(formatScaled(12.5, 1)).toBe("");
    expect(formatScaled(12.5, 1, { allowNonInteger: true })).toBe("12.5");
    expect(formatScaled(19.99, 100, { allowNonInteger: true })).toBe("0.1999");
    expect(formatScaled(1200.5, 100, { allowNonInteger: true })).toBe("12.005");
    expect(formatScaled(-1.5, 1, { allowNonInteger: true })).toBe("");
    expect(formatScaled(Number.NaN, 1, { allowNonInteger: true })).toBe("");
    expect(formatScaled(Number.POSITIVE_INFINITY, 1, { allowNonInteger: true })).toBe("");
    // Scientific notation tiny values emit fixed decimals (never "1e-7"), and > MAX_SAFE_INTEGER fails closed
    expect(formatScaled(1e-5, 100, { allowNonInteger: true })).toBe("0.0000001");
    expect(formatScaled(5e-7, 1, { allowNonInteger: true })).toBe("0.0000005");
    expect(formatScaled(1e23, 100, { allowNonInteger: true })).toBe("");
    // Non-power-of-10 scales also emit fixed decimal strings (never scientific notation)
    expect(formatScaled(1, 3_000_000)).toBe("0.00000033333333333333335");
    expect(formatScaled(1, 3_000_000)).not.toMatch(/[eE]/);
    expect(formatScaled(1, 2_000_000)).toBe("0.0000005");
    expect(formatScaled(1, 2)).toBe("0.5");
    expect(parseNonNeg(`${"1".repeat(65)}\u00A0000`, 1)).toBeNull();

    expect(syncRangeText("12.", 1200, 100)).toBe("12.");
    expect(syncRangeText("12.50", 1250, 100)).toBe("12.50");
    expect(syncRangeText("12.50", 1500, 100)).toBe("15");
    expect(syncRangeText("12", null, 100)).toBe("");
    expect(syncRangeText("abc", null, 100)).toBe("abc");
  });

  it("resolves sibling bounds and validates range ordering", () => {
    expect(resolveSiblingBound("10.5", 500, 100)).toBe(1050);
    expect(resolveSiblingBound("", 500, 100)).toBeNull();
    expect(resolveSiblingBound("bad", 500, 100)).toBe(500);

    expect(isRangeTextInvalid("10", "20", 1)).toEqual({
      minInvalid: false,
      maxInvalid: false,
      orderInvalid: false,
    });
    expect(isRangeTextInvalid("25", "20", 1)).toEqual({
      minInvalid: false,
      maxInvalid: false,
      orderInvalid: true,
    });
    expect(isRangeTextInvalid("abc", "20", 1).minInvalid).toBe(true);
  });
});

describe("Multi-currency minor-unit money utilities", () => {
  it("computes minorFactor, toMinor, and fromMinor across 0-, 2-, and 3-decimal currencies", () => {
    expect(minorFactor("USD")).toBe(100);
    expect(minorFactor("INR")).toBe(100);
    expect(minorFactor("JPY")).toBe(1);
    expect(minorFactor("KWD")).toBe(1000);

    expect(toMinor("19.99", "USD")).toBe(1999);
    expect(toMinor(19.99, "USD")).toBe(1999);
    expect(toMinor(1.00499, "USD")).toBe(100);
    expect(toMinor(1.005, "USD")).toBe(101);
    expect(toMinor(1e-7, "USD")).toBe(0);
    expect(toMinor(1e-20, "USD")).toBe(0);
    expect(toMinor(1e-65, "USD")).toBe(0);
    expect(toMinor(-1e-65, "USD")).toBe(0);
    expect(Object.is(toMinor(-1e-65, "USD"), -0)).toBe(false);
    expect(toMinor(Number.MIN_VALUE, "USD")).toBe(0);
    expect(Number.isNaN(toMinor(Number.POSITIVE_INFINITY, "USD"))).toBe(true);
    expect(Number.isNaN(toMinor(Number.NaN, "USD"))).toBe(true);
    expect(toMinor("1,234.56", "USD")).toBe(123456);
    expect(toMinor("12,34,567.50", "INR")).toBe(123456750);
    expect(toMinor(-10.25, "EUR")).toBe(-1025);
    expect(toMinor(500, "JPY")).toBe(500);
    expect(toMinor("1.255", "KWD")).toBe(1255);
    expect(Number.isNaN(toMinor("bad", "USD"))).toBe(true);
    expect(Number.isNaN(toMinor("12,50", "EUR"))).toBe(true);
    expect(Number.isNaN(toMinor("1,,,2.3,4", "USD"))).toBe(true);

    expect(fromMinor(1999, "USD")).toBeCloseTo(19.99, 6);
    expect(fromMinor(-0, "USD")).toBe(0);
    expect(Object.is(fromMinor(-0, "USD"), -0)).toBe(false);
    expect(fromMinor(500, "JPY")).toBe(500);
    expect(fromMinor(1255, "KWD")).toBeCloseTo(1.255, 6);
  });

  it("formats currency and unit costs cleanly without negative-zero artifacts", () => {
    expect(formatMinorCurrency(1999, "USD")).toBe("$19.99");
    expect(formatMinorCurrency(-0, "USD")).toBe("$0.00");
    expect(formatMinorCurrency(-49, "USD", { showDecimals: false })).toBe("$0");
    expect(formatMinorCurrency(-50, "USD", { showDecimals: false })).toBe("-$1");
    expect(formatMinorCurrency(-4, "USD", { compact: true })).toBe("$0");
    expect(formatMinorCurrency(500, "JPY")).toContain("500");
    expect(formatMinorCurrency(null, "USD")).toBe("—");

    expect(formatUnitCost(50000, 10000, "USD", { perUnits: 1000, unitSuffix: "CPM" })).toBe(
      "$50.00 CPM"
    );
    expect(formatUnitCost(-1, 10000, "USD")).toBe("$0.00");
    expect(formatUnitCost(50000, 0, "USD")).toBe("—");
    expect(formatUnitCost(1e15, 1e-308, "USD", { perUnits: 1e308 })).toBe("—");
  });

  it("strictly parses minor units with toMinorStrict without silent rounding or NaN", () => {
    // Valid string and number inputs across 0, 2, 3, and 6 decimal places
    expect(toMinorStrict("10.99")).toBe(1099);
    expect(toMinorStrict("10.99", 2)).toBe(1099);
    expect(toMinorStrict("10.5", 2)).toBe(1050);
    expect(toMinorStrict("10", 2)).toBe(1000);
    expect(toMinorStrict(".25", 2)).toBe(25);
    expect(toMinorStrict("+12.34", 2)).toBe(1234);
    expect(toMinorStrict("1,234.56", 2)).toBe(123456);
    expect(toMinorStrict("12,34,567.89", 2)).toBe(123456789);
    expect(toMinorStrict(19.99, 2)).toBe(1999);
    expect(toMinorStrict(0, 2)).toBe(0);
    expect(Object.is(toMinorStrict(-0, 2), -0)).toBe(false);
    expect(toMinorStrict("0.00", 2)).toBe(0);
    expect(toMinorStrict("500", 0)).toBe(500);
    expect(toMinorStrict(500, 0)).toBe(500);
    expect(toMinorStrict("1.255", 3)).toBe(1255);
    expect(toMinorStrict(1e-2, 2)).toBe(1);
    expect(toMinorStrict(1e-6, 6)).toBe(1);

    // Strictly rejects excess fractional digits (never silently rounds)
    expect(toMinorStrict("10.999", 2)).toBeNull();
    expect(toMinorStrict("10.500", 2)).toBeNull();
    expect(toMinorStrict(10.999, 2)).toBeNull();
    expect(toMinorStrict(1e-7, 2)).toBeNull();
    expect(toMinorStrict(Number.MIN_VALUE, 2)).toBeNull();
    expect(toMinorStrict("10.5", 0)).toBeNull();
    expect(toMinorStrict("10.", 0)).toBeNull();
    expect(toMinorStrict("10.", 2)).toBeNull();
    expect(toMinorStrict("12.34abc", 2)).toBeNull();
    expect(toMinorStrict("१२.३४", 2)).toBeNull();
    expect(toMinorStrict("90071992547409.91", 2)).toBe(Number.MAX_SAFE_INTEGER);
    expect(toMinorStrict("90071992547409.92", 2)).toBeNull();
    expect(toMinorStrict("1.2555", 3)).toBeNull();

    // Negative values rejected by default, permitted only when allowNegative: true
    expect(toMinorStrict("-10.50")).toBeNull();
    expect(toMinorStrict("-10.50", 2)).toBeNull();
    expect(toMinorStrict(-10.5, 2)).toBeNull();
    expect(toMinorStrict("-0", 2)).toBeNull();
    expect(toMinorStrict("-10.50", 2, { allowNegative: true })).toBe(-1050);
    expect(toMinorStrict("-10.50", { allowNegative: true })).toBe(-1050);
    expect(toMinorStrict("-1.255", { decimals: 3, allowNegative: true })).toBe(-1255);
    expect(toMinorStrict(-10.5, { allowNegative: true })).toBe(-1050);
    expect(toMinorStrict("-0.00", { allowNegative: true })).toBe(0);
    expect(Object.is(toMinorStrict("-0.00", { allowNegative: true }), -0)).toBe(false);
    expect(toMinorStrict("-10.999", { decimals: 2, allowNegative: true })).toBeNull();

    // Rejects non-numeric, NaN, Infinity, malformed separators, scientific strings, overflow, bad decimals
    expect(toMinorStrict("")).toBeNull();
    expect(toMinorStrict("   ")).toBeNull();
    expect(toMinorStrict(".")).toBeNull();
    expect(toMinorStrict("-")).toBeNull();
    expect(toMinorStrict("abc")).toBeNull();
    expect(toMinorStrict("1e2")).toBeNull();
    expect(toMinorStrict("12,50")).toBeNull();
    expect(toMinorStrict("1..2")).toBeNull();
    expect(toMinorStrict(Number.NaN)).toBeNull();
    expect(toMinorStrict(Number.POSITIVE_INFINITY)).toBeNull();
    expect(toMinorStrict(Number.NEGATIVE_INFINITY)).toBeNull();
    expect(toMinorStrict("9999999999999999.99", 2)).toBeNull();
    expect(toMinorStrict(1e21, 2)).toBeNull();
    expect(toMinorStrict("10.00", -1)).toBeNull();
    expect(toMinorStrict("10.00", 1.5)).toBeNull();
    expect(toMinorStrict("10.00", Number.NaN)).toBeNull();
    expect(toMinorStrict("10.00", 13)).toBeNull();
  });

  it("supports opt-in adaptivePrecision and minSignificantDigits in formatUnitCost while preserving defaults", () => {
    // 42 paise / 100 units = ₹0.0042 per unit
    // Default behavior remains 100% backward compatible (2 fraction digits -> ₹0.00)
    expect(formatUnitCost(42, 100, "INR", { locale: "en-IN" })).toBe("₹0.00");

    // Opt-in adaptivePrecision preserves 2 significant digits up to 6 fraction digits
    expect(
      formatUnitCost(42, 100, "INR", { locale: "en-IN", adaptivePrecision: true })
    ).toBe("₹0.0042");
    expect(
      formatUnitCost(42, 100, "INR", {
        locale: "en-IN",
        adaptivePrecision: true,
        unitSuffix: "/ msg",
      })
    ).toBe("₹0.0042 / msg");

    // Passing minSignificantDigits implicitly enables adaptive precision unless adaptivePrecision: false
    expect(
      formatUnitCost(42, 100, "INR", { locale: "en-IN", minSignificantDigits: 2 })
    ).toBe("₹0.0042");
    expect(
      formatUnitCost(425, 1000, "INR", { locale: "en-IN", minSignificantDigits: 3 })
    ).toBe("₹0.00425");
    expect(
      formatUnitCost(42, 100, "INR", {
        locale: "en-IN",
        adaptivePrecision: false,
        minSignificantDigits: 2,
      })
    ).toBe("₹0.00");

    // Caps at 6 fraction digits by default and respects custom maxFractionDigits
    expect(
      formatUnitCost(42, 100_000, "USD", { adaptivePrecision: true })
    ).toBe("$0.000004");
    expect(
      formatUnitCost(42, 100_000, "USD", { adaptivePrecision: true, maxFractionDigits: 7 })
    ).toBe("$0.0000042");

    // Zero, standard-scale rates, exact decimal ratios, and invalid perUnits fail closed
    expect(formatUnitCost(0, 100, "INR", { locale: "en-IN", adaptivePrecision: true })).toBe("₹0.00");
    expect(formatUnitCost(50000, 100, "USD", { adaptivePrecision: true })).toBe("$5.00");
    expect(formatUnitCost(-1, 100_000_000, "USD", { adaptivePrecision: true })).toBe("$0.00");
    // 3 cents / 3000 units = exact $0.00001 (must not overshoot due to 0.03 / 3000 float drift)
    expect(
      formatUnitCost(3, 3000, "USD", { adaptivePrecision: true, minSignificantDigits: 1 })
    ).toBe("$0.00001");
    expect(formatUnitCost(100, 10, "USD", { perUnits: 0 })).toBe("—");
    expect(formatUnitCost(100, 10, "USD", { perUnits: -10 })).toBe("—");
    expect(formatUnitCost(100, 10, "USD", { perUnits: Number.NaN })).toBe("—");
  });
});

describe("IANA timezone utilities", () => {
  it("normalizes ISO strings and converts ISO <-> YYYY-MM-DD in target timezones", () => {
    expect(toISO("2026-06-15T12:00:00Z")).toBe("2026-06-15T12:00:00.000Z");
    expect(toISO("not-a-date")).toBeNull();

    // 2026-03-15T20:00:00Z is 2026-03-16 01:30 in Asia/Kolkata (UTC+05:30)
    expect(isoToDateInput("2026-03-15T20:00:00Z", "Asia/Kolkata")).toBe("2026-03-16");
    expect(isoToDateInput("2026-03-15T20:00:00Z", "UTC")).toBe("2026-03-15");

    // End of day in Asia/Kolkata (23:59:59.999 IST) = 18:29:59.999 UTC
    expect(dateInputToEndOfDayISO("2026-03-15", "Asia/Kolkata")).toBe(
      "2026-03-15T18:29:59.999Z"
    );
    expect(dateInputToEndOfDayISO("2026-03-15", "UTC")).toBe("2026-03-15T23:59:59.999Z");
    // Midnight DST fall-back day (America/Santiago 2026-04-04 ends at 2026-04-05T03:59:59.999Z, not 02:59:59.999Z)
    const santiagoFallbackEnd = dateInputToEndOfDayISO("2026-04-04", "America/Santiago");
    expect(santiagoFallbackEnd).toBe("2026-04-05T03:59:59.999Z");
    expect(isoToDateInput(santiagoFallbackEnd, "America/Santiago")).toBe("2026-04-04");
    expect(isoToDateInput(new Date(Date.parse(santiagoFallbackEnd!) + 1), "America/Santiago")).toBe("2026-04-05");
    // Midnight DST spring-forward next-day gap (America/Santiago 2026-09-05 -> 2026-09-06 skips 00:00)
    const santiagoSpringEnd = dateInputToEndOfDayISO("2026-09-05", "America/Santiago");
    expect(santiagoSpringEnd).toBe("2026-09-06T03:59:59.999Z");
    expect(isoToDateInput(santiagoSpringEnd, "America/Santiago")).toBe("2026-09-05");
    expect(isoToDateInput(new Date(Date.parse(santiagoSpringEnd!) + 1), "America/Santiago")).toBe("2026-09-06");
    // Rollover invalid date rejected
    expect(dateInputToEndOfDayISO("2026-02-30", "UTC")).toBeNull();
  });

  it("compares IANA timezones and maps UTC hours to local hours", () => {
    expect(sameTimezone("Asia/Calcutta", "Asia/Kolkata")).toBe(true);
    expect(sameTimezone("UTC", "Asia/Kolkata")).toBe(false);
    expect(sameTimezone("America/Phoenix", "America/Denver")).toBe(false);
    expect(sameTimezone("Africa/Cairo", "Europe/Athens")).toBe(false);
    expect(sameTimezone("Asia/Jerusalem", "Europe/Athens")).toBe(false);
    expect(sameTimezone("Asia/Gaza", "Asia/Jerusalem")).toBe(false);
    expect(sameTimezone("UTC", "Etc/UTC", new Date("invalid"))).toBe(false);
    expect(sameTimezone("Invalid/Zone", "UTC")).toBe(false);

    expect(utcHourLocal(10, "Asia/Kolkata")).toBe(15);
    expect(utcHourLocal(23, "UTC")).toBe(23);
    expect(Number.isNaN(utcHourLocal(25, "UTC"))).toBe(true);
    expect(Number.isNaN(utcHourLocal(10.5, "UTC"))).toBe(true);
    expect(Number.isNaN(utcHourLocal(10, "UTC", new Date("invalid")))).toBe(true);
  });
});

describe("TSV, CSV download, clipboard, host-allowlist URL, and pure debounce factories", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("sanitizes TSV cells against CWE-1236 formula injection (including quoted payloads) and tabs/newlines", () => {
    expect(sanitizeTsvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(sanitizeTsvCell("hello\tworld\nnext")).toBe("hello world next");
    expect(buildTsv(["Name", "Formula"], [["Alice", "=1+1"]])).toBe(
      "Name\tFormula\nAlice\t'=1+1"
    );

    // Excel / Google Sheets unquote leading `"` in TSV paste -> must neutralize
    expect(sanitizeTsvCell('"=1+1"')).toBe('\'"=1+1"');
    expect(sanitizeTsvCell('"+cmd|\' /C calc\'!A0"')).toBe('\'"+cmd|\' /C calc\'!A0"');
    expect(sanitizeTsvCell('"-2+3"')).toBe('\'"-2+3"');
    expect(sanitizeTsvCell('"@SUM(1,2)"')).toBe('\'"@SUM(1,2)"');
    expect(sanitizeTsvCell('  "=1+1"')).toBe('\'  "=1+1"');
    expect(buildTsv(["Formula"], [['"=1+1"'], ['"+1+1"'], ['"-1+1"'], ['"@SUM(1,1)"']])).toBe(
      'Formula\n\'"=1+1"\n\'"+1+1"\n\'"-1+1"\n\'"@SUM(1,1)"'
    );
    // Vertical tab, form feed, NEL, and Unicode line/paragraph separators must collapse into spaces
    expect(sanitizeTsvCell("safe\u2028=1+1")).toBe("safe =1+1");
    expect(sanitizeTsvCell("safe\u2029+1+1")).toBe("safe +1+1");
    expect(sanitizeTsvCell("a\x0b=1+1")).toBe("a =1+1");
    expect(sanitizeTsvCell("a\x0c-1+1")).toBe("a -1+1");
    expect(sanitizeTsvCell('\u2028"=1+1"')).toBe('\' "=1+1"');

    // Opt-in quoteSignedNumbers strictly neutralizes "-1", "-42.5", "+1", and negative JS numbers
    expect(sanitizeSpreadsheetValue("-1")).toBe("-1");
    expect(sanitizeSpreadsheetValue("-1", { quoteSignedNumbers: true })).toBe("'-1");
    expect(sanitizeSpreadsheetValue("-42.5", { quoteSignedNumbers: true })).toBe("'-42.5");
    expect(sanitizeSpreadsheetValue("+1", { quoteSignedNumbers: true })).toBe("'+1");
    expect(sanitizeSpreadsheetValue(-1, { quoteSignedNumbers: true })).toBe("'-1");
    expect(sanitizeSpreadsheetValue(42, { quoteSignedNumbers: true })).toBe(42);
    expect(sanitizeSpreadsheetValue("42.5", { quoteSignedNumbers: true })).toBe("42.5");
    expect(csvSafeCell("-1")).toBe('"-1"');
    expect(csvSafeCell("-1", { quoteSignedNumbers: true })).toBe(`"'-1"`);
    expect(csvSafeCell("+1", { quoteSignedNumbers: true })).toBe(`"'+1"`);
    expect(buildCsv(["Delta"], [["-1"], ["+1"], ["42"]], { quoteSignedNumbers: true })).toBe(
      `"Delta"\n"'-1"\n"'+1"\n"42"`
    );
    expect(sanitizeTsvCell("-1", { quoteSignedNumbers: true })).toBe("'-1");
    expect(buildTsv(["Delta"], [["-1"], ["42"]], { quoteSignedNumbers: true })).toBe(
      "Delta\n'-1\n42"
    );
  });

  it("enforces exact hostname allowlist and rejects userinfo credentials in safeHttpUrl and safeAllowedHostUrl", async () => {
    const { safeHttpUrl } = await import("../utils");
    expect(safeHttpUrl("https://trusted.com@evil.com/")).toBeNull();
    expect(safeHttpUrl("https://user:pass@example.com/a")).toBeNull();
    expect(safeHttpUrl("https://@example.com/")).toBeNull();
    expect(safeHttpUrl("https://example.com/path?email=a@b.com")).toBe(
      "https://example.com/path?email=a@b.com"
    );

    expect(safeAllowedHostUrl("https://evil.com@example.com/", ["example.com"])).toBeNull();
    expect(safeAllowedHostUrl("https://user:secret@cdn.example.com/a.png", ["cdn.example.com"])).toBeNull();
    expect(safeAllowedHostUrl("https://cdn.example.com/a.png", ["cdn.example.com"])).toBe(
      "https://cdn.example.com/a.png"
    );
    expect(safeAllowedHostUrl("https://evil.example.com/a.png", ["cdn.example.com"])).toBeNull();
    expect(
      safeAllowedHostUrl("https://cdn.example.com.evil.org/a.png", ["example.com"], {
        allowSubdomains: true,
      })
    ).toBeNull();
    expect(
      safeAllowedHostUrl("https://media.example.com/img.webp", ["example.com"], {
        allowSubdomains: true,
      })
    ).toBe("https://media.example.com/img.webp");
    expect(safeAllowedHostUrl("http://cdn.example.com/a.png", ["cdn.example.com"])).toBeNull();
    expect(
      safeAllowedHostUrl("https://evil.com/a.png", ["com"], { allowSubdomains: true })
    ).toBeNull();
    expect(
      safeAllowedHostUrl("http://cdn.example.com/a.png", ["cdn.example.com"], {
        httpsOnly: false,
      })
    ).toBe("http://cdn.example.com/a.png");
  });

  it("validates image URLs and optional hex expiry timestamps in safeImageUrl", () => {
    expect(safeImageUrl("https://cdn.example.com/avatar.webp")).toBe(
      "https://cdn.example.com/avatar.webp"
    );
    expect(safeImageUrl("http://cdn.example.com/photo.jpg")).toBe(
      "http://cdn.example.com/photo.jpg"
    );
    expect(safeImageUrl("http://cdn.example.com/photo.jpg", { httpsOnly: true })).toBeNull();

    // Rejects dangerous schemes, control chars, userinfo, and relative URLs
    expect(safeImageUrl(null)).toBeNull();
    expect(safeImageUrl(undefined)).toBeNull();
    expect(safeImageUrl("")).toBeNull();
    expect(safeImageUrl("javascript:alert(1)")).toBeNull();
    expect(safeImageUrl("data:image/svg+xml,<svg/>")).toBeNull();
    expect(safeImageUrl("https://user:pass@cdn.example.com/a.png")).toBeNull();
    expect(safeImageUrl("https://cdn.example.com/a.png\r\nX-Inject: 1")).toBeNull();
    expect(safeImageUrl("//cdn.example.com/a.png")).toBeNull();

    // Hex Unix-seconds expiry checks (0x6775c480 === 1735771264)
    const expSec = 0x6775c480;
    const signedUrl = "https://scontent.example.net/v/img.jpg?oe=6775c480";
    // Without checkHexExpiryParam, expiry param is not enforced
    expect(safeImageUrl(signedUrl)).toBe(signedUrl);
    // Unexpired (expSec > nowSec and expSec === nowSec)
    expect(safeImageUrl(signedUrl, { checkHexExpiryParam: "oe", nowSec: expSec - 1 })).toBe(
      signedUrl
    );
    expect(safeImageUrl(signedUrl, { checkHexExpiryParam: "oe", nowSec: expSec })).toBe(signedUrl);
    // Expired (expSec < nowSec)
    expect(
      safeImageUrl(signedUrl, { checkHexExpiryParam: "oe", nowSec: expSec + 1 })
    ).toBeNull();
    // Unsigned URL without the expiry query param remains allowed
    expect(
      safeImageUrl("https://cdn.example.com/static.png", {
        checkHexExpiryParam: "oe",
        nowSec: expSec + 1000,
      })
    ).toBe("https://cdn.example.com/static.png");
    // Parameter pollution (expired + future) and malformed hex values fail closed
    expect(
      safeImageUrl("https://scontent.example.net/v/img.jpg?oe=00000001&oe=ffffffff", {
        checkHexExpiryParam: "oe",
        nowSec: expSec,
      })
    ).toBeNull();
    expect(
      safeImageUrl("https://scontent.example.net/v/img.jpg?oe=not-hex", {
        checkHexExpiryParam: "oe",
        nowSec: expSec,
      })
    ).toBeNull();
    expect(
      safeImageUrl("https://scontent.example.net/v/img.jpg?oe=", {
        checkHexExpiryParam: "oe",
        nowSec: expSec,
      })
    ).toBeNull();
    expect(
      safeImageUrl(signedUrl, { checkHexExpiryParam: "oe", nowSec: Number.NaN })
    ).toBeNull();
    expect(
      safeImageUrl(signedUrl, { checkHexExpiryParam: "oe", nowSec: -10 })
    ).toBeNull();
    // Case-insensitive expiry param matching & whitespace rejection
    expect(
      safeImageUrl("https://scontent.example.net/v/img.jpg?OE=00000001", {
        checkHexExpiryParam: "oe",
        nowSec: expSec,
      })
    ).toBeNull();
    expect(
      safeImageUrl("https://scontent.example.net/v/img.jpg?oe=%206775c480%20", {
        checkHexExpiryParam: "oe",
        nowSec: expSec - 1,
      })
    ).toBeNull();
    // Preserves signed HMAC query parameter encodings verbatim & rejects backslashes
    const hmacSigned =
      "https://cdn.example.net/img.webp?sig=abc%2Bdef%2F123%3D&oe=6775c480";
    expect(
      safeImageUrl(hmacSigned, {
        checkHexExpiryParam: "oe",
        nowSec: expSec - 1,
        allowedHosts: ["example.net"],
        allowSubdomains: true,
      })
    ).toBe(hmacSigned);
    expect(safeImageUrl("https://cdn.example.net/img\\a.webp")).toBeNull();
    expect(safeImageUrl(hmacSigned, { allowedHosts: [] })).toBeNull();
    expect(safeImageUrl(hmacSigned, { allowedHosts: ["other.org"] })).toBeNull();
    expect(
      safeImageUrl("https://evil.com/img.png", { allowedHosts: ["com"], allowSubdomains: true })
    ).toBeNull();
  });

  it("strictly validates OAuth redirect URLs with host allowlisting in safeOAuthRedirectUrl", () => {
    const allowed = ["accounts.example.com", "auth.provider.org"];

    // Exact host and dot-delimited subdomain matches over HTTPS
    expect(
      safeOAuthRedirectUrl("https://accounts.example.com/oauth/authorize?client_id=1", allowed)
    ).toBe("https://accounts.example.com/oauth/authorize?client_id=1");
    expect(
      safeOAuthRedirectUrl("https://eu.auth.provider.org/callback", allowed)
    ).toBe("https://eu.auth.provider.org/callback");
    expect(
      safeOAuthRedirectUrl("https://ACCOUNTS.EXAMPLE.COM/login", allowed)
    ).toBe("https://accounts.example.com/login");
    // Leading/trailing dot hostnames are rejected so they cannot bypass exact-host origin pinning
    expect(safeOAuthRedirectUrl("https://ACCOUNTS.EXAMPLE.COM./login", allowed)).toBeNull();
    expect(safeOAuthRedirectUrl("https://.accounts.example.com/login", allowed)).toBeNull();

    // Rejects lookalike hosts, suffix spoofing, empty allowlist, non-HTTPS
    expect(safeOAuthRedirectUrl("https://evil-accounts.example.com/auth", allowed)).toBeNull();
    expect(safeOAuthRedirectUrl("https://accounts.example.com.evil.net/auth", allowed)).toBeNull();
    expect(safeOAuthRedirectUrl("https://accounts.example.com/auth", [])).toBeNull();
    expect(safeOAuthRedirectUrl("http://accounts.example.com/auth", allowed)).toBeNull();
    expect(
      safeOAuthRedirectUrl("http://accounts.example.com/auth", allowed, {
        allowLocalhostHttp: true,
      })
    ).toBeNull();

    // Rejects userinfo, backslashes anywhere, control chars, and unsafe schemes
    expect(safeOAuthRedirectUrl("https://user:pass@accounts.example.com/auth", allowed)).toBeNull();
    expect(safeOAuthRedirectUrl("https://accounts.example.com@evil.com/auth", allowed)).toBeNull();
    expect(safeOAuthRedirectUrl("https://accounts.example.com\\@evil.com/auth", allowed)).toBeNull();
    expect(safeOAuthRedirectUrl("https://accounts.example.com/path\\inject", allowed)).toBeNull();
    expect(safeOAuthRedirectUrl("https://accounts.example.com/auth\n", allowed)).toBeNull();
    expect(safeOAuthRedirectUrl("javascript:alert(1)", allowed)).toBeNull();
    expect(safeOAuthRedirectUrl("//accounts.example.com/auth", allowed)).toBeNull();

    // Localhost HTTP allowed ONLY when explicitly enabled AND loopback host is allowlisted
    expect(safeOAuthRedirectUrl("http://localhost:3000/callback", ["localhost"])).toBeNull();
    expect(
      safeOAuthRedirectUrl("http://localhost:3000/callback", ["localhost"], {
        allowLocalhostHttp: true,
      })
    ).toBe("http://localhost:3000/callback");
    expect(
      safeOAuthRedirectUrl("http://localhost:3000/callback", allowed, {
        allowLocalhostHttp: true,
      })
    ).toBeNull();
    expect(
      safeOAuthRedirectUrl("http://127.0.0.1:8080/cb", ["127.0.0.1"], {
        allowLocalhostHttp: true,
      })
    ).toBe("http://127.0.0.1:8080/cb");
    expect(
      safeOAuthRedirectUrl("http://evil.localhost:3000/cb", ["localhost"], {
        allowLocalhostHttp: true,
      })
    ).toBeNull();
    expect(
      safeOAuthRedirectUrl("https://evil.localhost/cb", ["localhost"])
    ).toBeNull();
    // Wildcard, single-label TLD, and malformed entries in allowlist are rejected safely
    expect(safeOAuthRedirectUrl("https://anything.com/cb", ["*"])).toBeNull();
    expect(safeOAuthRedirectUrl("https://evil.com/cb", ["com"])).toBeNull();
    expect(safeOAuthRedirectUrl("https://foo.bar/cb", ["foo..bar"])).toBeNull();
    expect(safeOAuthRedirectUrl("https://example.com/cb", ["user@example.com"])).toBeNull();

    // Strict exact-host pinning (allowSubdomains: false) & default-port pinning (allowNonDefaultPort: false)
    expect(
      safeOAuthRedirectUrl("https://auth.provider.org/callback", allowed, {
        allowSubdomains: false,
      })
    ).toBe("https://auth.provider.org/callback");
    expect(
      safeOAuthRedirectUrl("https://eu.auth.provider.org/callback", allowed, {
        allowSubdomains: false,
      })
    ).toBeNull();
    expect(
      safeOAuthRedirectUrl("https://accounts.example.com:8443/callback", allowed)
    ).toBe("https://accounts.example.com:8443/callback");
    expect(
      safeOAuthRedirectUrl("https://accounts.example.com:8443/callback", allowed, {
        allowNonDefaultPort: false,
      })
    ).toBeNull();
    expect(
      safeOAuthRedirectUrl("https://accounts.example.com:443/callback", allowed, {
        allowNonDefaultPort: false,
      })
    ).toBe("https://accounts.example.com/callback");
    expect(
      safeOAuthRedirectUrl("https://accounts.example.com:80/callback", allowed, {
        allowNonDefaultPort: false,
      })
    ).toBeNull();
    expect(
      safeOAuthRedirectUrl("http://localhost:3000/callback", ["localhost"], {
        allowLocalhostHttp: true,
        allowNonDefaultPort: false,
      })
    ).toBeNull();
    expect(
      safeOAuthRedirectUrl("http://localhost:80/callback", ["localhost"], {
        allowLocalhostHttp: true,
        allowNonDefaultPort: false,
      })
    ).toBe("http://localhost/callback");
    expect(
      safeOAuthRedirectUrl("https://eu.auth.provider.org:8443/cb", allowed, {
        allowSubdomains: false,
        allowNonDefaultPort: false,
      })
    ).toBeNull();
  });

  it("runs downloadCsv with BOM and defers object URL revocation for Safari/Firefox", () => {
    const createObjectURL = vi.fn(() => "blob:mock-csv");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL,
      revokeObjectURL,
    });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    expect(downloadCsv("report", "a,b\n1,2")).toBe(true);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    // Must NOT revoke synchronously (breaks Safari/Firefox downloads)
    expect(revokeObjectURL).not.toHaveBeenCalled();

    vi.advanceTimersByTime(999);
    expect(revokeObjectURL).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-csv");
  });

  it("copies text via navigator.clipboard or execCommand fallback without throwing", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    expect(await copyTextSafe("alpha\tbeta")).toBe(true);
    expect(writeText).toHaveBeenCalledWith("alpha\tbeta");
  });

  it("supports createDebouncer (including immediateEmpty) and createDebouncedCallback", () => {
    const emitted: string[] = [];
    const debouncer = createDebouncer<string>((val) => emitted.push(val), 300, {
      immediateEmpty: true,
    });

    debouncer.schedule("he");
    debouncer.schedule("hello");
    expect(debouncer.isPending()).toBe(true);
    expect(emitted).toEqual([]);

    vi.advanceTimersByTime(300);
    expect(emitted).toEqual(["hello"]);
    expect(debouncer.isPending()).toBe(false);

    // immediateEmpty emits synchronously without waiting
    debouncer.schedule("world");
    debouncer.schedule("");
    expect(emitted).toEqual(["hello", ""]);
    expect(debouncer.isPending()).toBe(false);

    const spy = vi.fn();
    const cb = createDebouncedCallback(spy, 200);
    cb("a", 1);
    cb("b", 2);
    expect(cb.isPending()).toBe(true);
    cb.flush();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith("b", 2);
    cb("c", 3);
    cb.cancel();
    vi.advanceTimersByTime(500);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
