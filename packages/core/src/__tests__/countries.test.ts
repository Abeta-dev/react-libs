import { describe, it, expect, afterEach } from "vitest";
import {
  EXTENDED_ISO_COUNTRY_CODES,
  getCountryName,
  ISO_COUNTRY_CODES,
  isValidIsoCountryCode,
  listIsoCountries,
} from "../index";
import {
  getCountryName as getCountryNameFromUtils,
  isValidIsoCountryCode as isValidFromUtils,
  listIsoCountries as listFromUtils,
} from "../utils";

describe("countries — ISO-3166-1 alpha-2 & Intl.DisplayNames helper", () => {
  const originalDisplayNames = Intl.DisplayNames;
  const originalCollator = Intl.Collator;

  afterEach(() => {
    Object.defineProperty(Intl, "DisplayNames", {
      value: originalDisplayNames,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(Intl, "Collator", {
      value: originalCollator,
      configurable: true,
      writable: true,
    });
  });

  it("is exported identically from root and ./utils with all 249 official ISO-3166-1 alpha-2 codes", () => {
    expect(getCountryNameFromUtils).toBe(getCountryName);
    expect(listFromUtils).toBe(listIsoCountries);
    expect(isValidFromUtils).toBe(isValidIsoCountryCode);
    expect(ISO_COUNTRY_CODES).toHaveLength(249);
    expect(new Set(ISO_COUNTRY_CODES).size).toBe(249);
  });

  it("validates ISO-3166-1 alpha-2 codes case-insensitively and rejects invalid or retired codes", () => {
    expect(isValidIsoCountryCode("US")).toBe(true);
    expect(isValidIsoCountryCode("in")).toBe(true);
    expect(isValidIsoCountryCode(" gb ")).toBe(true);
    expect(isValidIsoCountryCode("AQ")).toBe(true);
    expect(isValidIsoCountryCode("UM")).toBe(true);

    expect(isValidIsoCountryCode("ZZ")).toBe(false);
    expect(isValidIsoCountryCode("XX")).toBe(false);
    expect(isValidIsoCountryCode("EU")).toBe(false);
    expect(isValidIsoCountryCode("UK")).toBe(false);
    expect(isValidIsoCountryCode("USA")).toBe(false);
    expect(isValidIsoCountryCode("")).toBe(false);
    expect(isValidIsoCountryCode(null)).toBe(false);
    expect(isValidIsoCountryCode(undefined)).toBe(false);
  });

  it("resolves localized names via Intl.DisplayNames and handles unknown codes deterministically", () => {
    expect(getCountryName("US", "en")).toBe("United States");
    expect(getCountryName(" in ", "en")).toBe("India");
    expect(getCountryName("DE", "fr")).toBe("Allemagne");
    expect(getCountryName("ZZ", "en")).toBe("ZZ");
    expect(getCountryName("", "en")).toBe("");
    expect(getCountryName("   ")).toBe("");
    // Invalid or nullish locale tag falls back safely without throwing
    expect(getCountryName("IN", "invalid_locale_tag!!!")).toBe("India");
    expect(getCountryName("IN", null as unknown as string)).toBe("India");
    expect(listIsoCountries(undefined as unknown as string)).toHaveLength(249);
  });

  it("lists all 249 countries sorted by localized name with fresh array isolation", () => {
    const en = listIsoCountries("en");
    expect(en).toHaveLength(249);
    expect(en.find((c) => c.code === "IN")).toEqual({ code: "IN", name: "India" });
    expect(en[0]?.code).toBe("AF"); // Afghanistan

    const fr = listIsoCountries("fr");
    expect(fr.find((c) => c.code === "DE")).toEqual({ code: "DE", name: "Allemagne" });

    // Mutating returned array does not corrupt subsequent calls
    en.pop();
    expect(listIsoCountries("en")).toHaveLength(249);
  });

  it("degrades deterministically to uppercase ISO codes when Intl.DisplayNames is unavailable", () => {
    // Warm the cache first to confirm fallback ignores stale cached formatters
    expect(getCountryName("US", "en")).toBe("United States");

    Object.defineProperty(Intl, "DisplayNames", {
      value: undefined,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(Intl, "Collator", {
      value: undefined,
      configurable: true,
      writable: true,
    });

    expect(getCountryName("us", "en")).toBe("US");
    expect(getCountryName("IN", "fr")).toBe("IN");

    const fallbackList = listIsoCountries("en");
    expect(fallbackList).toHaveLength(249);
    expect(fallbackList[0]).toEqual({ code: "AD", name: "AD" });
    expect(fallbackList[fallbackList.length - 1]).toEqual({ code: "ZW", name: "ZW" });
  });

  it("handles throwing Intl.DisplayNames.of() and Intl.Collator gracefully", () => {
    class ThrowingDisplayNames {
      of(): string {
        throw new RangeError("simulated ICU error");
      }
    }
    Object.defineProperty(Intl, "DisplayNames", {
      value: ThrowingDisplayNames,
      configurable: true,
      writable: true,
    });

    expect(getCountryName("US", "en")).toBe("US");
    const list = listIsoCountries("invalid_locale_tag!!!");
    expect(list).toHaveLength(249);
    expect(list[0]).toEqual({ code: "AD", name: "AD" });
  });

  it("supports opt-in Kosovo (XK) as the 250th code without breaking default 249 official ISO counts", () => {
    expect(ISO_COUNTRY_CODES).toHaveLength(249);
    expect(EXTENDED_ISO_COUNTRY_CODES).toHaveLength(250);
    expect(EXTENDED_ISO_COUNTRY_CODES).toContain("XK");
    expect(new Set(EXTENDED_ISO_COUNTRY_CODES).size).toBe(250);

    // Default strict ISO-3166-1 officially assigned set excludes XK
    expect(isValidIsoCountryCode("XK")).toBe(false);
    expect(getCountryName("XK", "en")).toBe("XK");
    expect(listIsoCountries("en")).toHaveLength(249);

    // Opt-in includeKosovo includes XK and resolves localized display name
    expect(isValidIsoCountryCode("xk", { includeKosovo: true })).toBe(true);
    expect(getCountryName("XK", "en", { includeKosovo: true })).toBe("Kosovo");
    const extended = listIsoCountries("en", { includeKosovo: true });
    expect(extended).toHaveLength(250);
    expect(extended.find((c) => c.code === "XK")).toEqual({ code: "XK", name: "Kosovo" });

    // Guarantees "Kosovo" fallback even when Intl.DisplayNames is unavailable
    Object.defineProperty(Intl, "DisplayNames", {
      value: undefined,
      configurable: true,
      writable: true,
    });
    expect(getCountryName("xk", "en", { includeKosovo: true })).toBe("Kosovo");
    const fallbackExtended = listIsoCountries("en", { includeKosovo: true });
    expect(fallbackExtended).toHaveLength(250);
    expect(fallbackExtended.find((c) => c.code === "XK")).toEqual({
      code: "XK",
      name: "Kosovo",
    });

    // Guarantees "Kosovo" fallback under minimal-ICU returning raw "XK" or undefined
    class MinimalIcuDisplayNames {
      of(code: string): string | undefined {
        if (code === "XK") return "XK";
        if (code === "US") return "United States";
        return undefined;
      }
    }
    Object.defineProperty(Intl, "DisplayNames", {
      value: MinimalIcuDisplayNames,
      configurable: true,
      writable: true,
    });
    expect(getCountryName("XK", "en", { includeKosovo: true })).toBe("Kosovo");
    expect(getCountryName("XK", "   ", { includeKosovo: true })).toBe("Kosovo");
    expect(getCountryName("XK", "bad_locale!!!", { includeKosovo: true })).toBe("Kosovo");
    expect(getCountryName("US", "en", { includeKosovo: true })).toBe("United States");
    expect(
      listIsoCountries("en", { includeKosovo: true }).find((c) => c.code === "XK")
    ).toEqual({ code: "XK", name: "Kosovo" });

    // Invalid locales do not crash or evict valid cached formatters
    Object.defineProperty(Intl, "DisplayNames", {
      value: originalDisplayNames,
      configurable: true,
      writable: true,
    });
    expect(getCountryName("DE", "fr")).toBe("Allemagne");
    for (let i = 0; i < 40; i += 1) {
      expect(getCountryName("XK", `bad_locale_${i}!!!`, { includeKosovo: true })).toBe("Kosovo");
      expect(getCountryName("XK", "   \t\n ", { includeKosovo: true })).toBe("Kosovo");
    }
    expect(getCountryName("DE", "fr")).toBe("Allemagne");
    expect(getCountryName("XK", "sr", { includeKosovo: true })).toBe("Косово");
  });
});
