import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  buildTsv,
  copyTextSafe,
  createDebouncedCallback,
  createDebouncer,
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
  sameTimezone,
  sanitizeTsvCell,
  syncRangeText,
  toISO,
  toMinor,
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
    expect(parseNonNeg("9".repeat(80), 1)).toBeNull();
    expect(parseNonNeg("12.345", 100)).toBeNull();
    expect(parseNonNeg("12.5", 1)).toBeNull();
    expect(parseNonNeg(".", 100)).toBeNull();
    expect(parseNonNeg("9999999999999999.99", 100)).toBeNull();
  });

  it("formats scaled integers cleanly and preserves live user drafts in syncRangeText", () => {
    expect(formatScaled(1250, 100)).toBe("12.5");
    expect(formatScaled(1200, 100)).toBe("12");
    expect(formatScaled(1205, 100)).toBe("12.05");
    expect(formatScaled(0, 100)).toBe("0");
    expect(formatScaled(null, 100)).toBe("");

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
      safeAllowedHostUrl("http://cdn.example.com/a.png", ["cdn.example.com"], {
        httpsOnly: false,
      })
    ).toBe("http://cdn.example.com/a.png");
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
