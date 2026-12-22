import { describe, it, expect, afterEach } from "vitest";
import {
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
});
