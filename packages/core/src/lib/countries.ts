/**
 * @file countries.ts — Zero-bloat ISO-3166-1 alpha-2 country lookup and
 * `Intl.DisplayNames` localized formatter with deterministic fallback.
 *
 * Pure RSC/Node-safe utility with zero external dependencies.
 */

export interface IsoCountry {
  /** Uppercase ISO-3166-1 alpha-2 country code (e.g. `"US"`, `"IN"`, `"DE"`). */
  code: string;
  /** Localized display name (or deterministic uppercase ISO code when `Intl.DisplayNames` is unavailable). */
  name: string;
}

/**
 * Compact packed string of all 249 officially assigned ISO-3166-1 alpha-2 country codes
 * sorted lexicographically (498 bytes).
 */
const PACKED_ISO_COUNTRY_CODES =
  "ADAEAFAGAIALAMAOAQARASATAUAWAXAZBABBBDBEBFBGBHBIBJBLBMBNBOBQBRBSBTBVBWBYBZ" +
  "CACCCDCFCGCHCICKCLCMCNCOCRCUCVCWCXCYCZDEDJDKDMDODZECEEEGEHERESETFIFJFKFMFO" +
  "FRGAGBGDGEGFGGGHGIGLGMGNGPGQGRGSGTGUGWGYHKHMHNHRHTHUIDIEILIMINIOIQIRISITJE" +
  "JMJOJPKEKGKHKIKMKNKPKRKWKYKZLALBLCLILKLRLSLTLULVLYMAMCMDMEMFMGMHMKMLMMMNMOM" +
  "PMQMRMSMTMUMVMWMXMYMZNANCNENFNGNINLNONPNRNUNZOMPAPEPFPGPHPKPLPMPNPRPSPTPWPY" +
  "QARERORSRURWSASBSCSDSESGSHSISJSKSLSMSNSOSRSSSTSVSXSYSZTCTDTFTGTHTJTKTLTMTNT" +
  "OTRTTTVTWTZUAUGUMUSUYUZVAVCVEVGVIVNVUWFWSYEYTZAZMZW";

function unpackIsoCodes(packed: string): readonly string[] {
  const codes: string[] = [];
  for (let i = 0; i < packed.length; i += 2) {
    codes.push(packed.slice(i, i + 2));
  }
  return Object.freeze(codes);
}

/** All 249 officially assigned ISO-3166-1 alpha-2 country codes (sorted A–Z). */
export const ISO_COUNTRY_CODES: readonly string[] = unpackIsoCodes(PACKED_ISO_COUNTRY_CODES);

const ISO_COUNTRY_CODE_SET: ReadonlySet<string> = new Set(ISO_COUNTRY_CODES);

const MAX_FORMATTER_CACHE = 32;
let cachedDisplayNamesCtor: unknown = null;
const displayNamesCache = new Map<string, Intl.DisplayNames | null>();

function normalizeCountryCode(code: string | null | undefined): string {
  return typeof code === "string" ? code.trim().toUpperCase() : "";
}

function getDisplayNames(locale: string): Intl.DisplayNames | null {
  if (typeof Intl === "undefined" || typeof Intl.DisplayNames !== "function") {
    return null;
  }
  if (cachedDisplayNamesCtor !== Intl.DisplayNames) {
    displayNamesCache.clear();
    cachedDisplayNamesCtor = Intl.DisplayNames;
  }
  const key = locale.trim() || "en";
  if (displayNamesCache.has(key)) {
    return displayNamesCache.get(key) ?? null;
  }

  let instance: Intl.DisplayNames | null = null;
  try {
    instance = new Intl.DisplayNames([key], { type: "region" });
  } catch {
    if (key !== "en") {
      try {
        instance = new Intl.DisplayNames(["en"], { type: "region" });
      } catch {
        instance = null;
      }
    }
  }

  if (displayNamesCache.size >= MAX_FORMATTER_CACHE) {
    const oldest = displayNamesCache.keys().next().value;
    if (oldest !== undefined) displayNamesCache.delete(oldest);
  }
  displayNamesCache.set(key, instance);
  return instance;
}

function compareStringsAsc(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function createCountryComparator(locale: string): (a: IsoCountry, b: IsoCountry) => number {
  if (typeof Intl !== "undefined" && typeof Intl.Collator === "function") {
    try {
      const collator = new Intl.Collator(locale.trim() || "en", { sensitivity: "base" });
      return (a, b) => collator.compare(a.name, b.name) || compareStringsAsc(a.code, b.code);
    } catch {
      // Fall back to deterministic lexicographical comparison below
    }
  }
  return (a, b) => compareStringsAsc(a.name, b.name) || compareStringsAsc(a.code, b.code);
}

/**
 * Returns `true` if `code` is an officially assigned ISO-3166-1 alpha-2 country code
 * (case-insensitive, trimmed).
 */
export function isValidIsoCountryCode(code: string | null | undefined): boolean {
  const normalized = normalizeCountryCode(code);
  return normalized.length === 2 && ISO_COUNTRY_CODE_SET.has(normalized);
}

/**
 * Resolves the localized display name for an ISO-3166-1 alpha-2 country code using
 * `Intl.DisplayNames`. Falls back deterministically to the uppercase code when
 * `Intl.DisplayNames` is unavailable or `code` is not a recognized ISO-3166-1 alpha-2 code.
 */
export function getCountryName(code: string, locale = "en"): string {
  const normalized = normalizeCountryCode(code);
  if (!normalized) return "";
  if (!ISO_COUNTRY_CODE_SET.has(normalized)) return normalized;

  const formatter = getDisplayNames(locale);
  if (!formatter) return normalized;
  try {
    const resolved = formatter.of(normalized);
    return resolved && resolved.trim().length > 0 ? resolved : normalized;
  } catch {
    return normalized;
  }
}

/**
 * Lists all 249 officially assigned ISO-3166-1 alpha-2 countries with localized names,
 * sorted deterministically by display name (or code when `Intl.DisplayNames` is unavailable).
 */
export function listIsoCountries(locale = "en"): IsoCountry[] {
  const formatter = getDisplayNames(locale);
  const countries: IsoCountry[] = ISO_COUNTRY_CODES.map((code) => {
    if (!formatter) return { code, name: code };
    try {
      const resolved = formatter.of(code);
      return { code, name: resolved && resolved.trim().length > 0 ? resolved : code };
    } catch {
      return { code, name: code };
    }
  });
  countries.sort(createCountryComparator(locale));
  return countries;
}
