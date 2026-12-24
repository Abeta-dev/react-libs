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

export interface IsoCountryOptions {
  /**
   * Include the widely used CLDR/EU/SWIFT user-assigned code `"XK"` (Kosovo) alongside
   * the 249 officially assigned ISO-3166-1 alpha-2 codes (default: `false`).
   */
  includeKosovo?: boolean | undefined;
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

function compareStringsAsc(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** All 249 officially assigned ISO-3166-1 alpha-2 country codes (sorted A–Z). */
export const ISO_COUNTRY_CODES: readonly string[] = unpackIsoCodes(PACKED_ISO_COUNTRY_CODES);

/** Extended 250-code ISO-3166-1 alpha-2 list including user-assigned `"XK"` (Kosovo), sorted A–Z. */
export const EXTENDED_ISO_COUNTRY_CODES: readonly string[] = Object.freeze(
  [...ISO_COUNTRY_CODES, "XK"].sort(compareStringsAsc)
);

const ISO_COUNTRY_CODE_SET: ReadonlySet<string> = new Set(ISO_COUNTRY_CODES);
const EXTENDED_ISO_COUNTRY_CODE_SET: ReadonlySet<string> = new Set(EXTENDED_ISO_COUNTRY_CODES);

const MAX_FORMATTER_CACHE = 32;
let cachedDisplayNamesCtor: unknown = null;
let cachedCollatorCtor: unknown = null;
const displayNamesCache = new Map<string, Intl.DisplayNames | null>();
const collatorCache = new Map<string, Intl.Collator | null>();

function normalizeCountryCode(code: string | null | undefined): string {
  return typeof code === "string" ? code.trim().toUpperCase() : "";
}

function normalizeLocale(locale: unknown): string {
  if (typeof locale !== "string") return "en";
  const trimmed = locale.trim();
  return trimmed.length > 0 && trimmed.length <= 64 ? trimmed : "en";
}

function readLruCache<V>(cache: Map<string, V>, key: string): { hit: true; value: V } | { hit: false } {
  if (!cache.has(key)) return { hit: false };
  const value = cache.get(key) as V;
  cache.delete(key);
  cache.set(key, value);
  return { hit: true, value };
}

function writeLruCache<V>(cache: Map<string, V>, key: string, value: V): void {
  if (cache.has(key)) cache.delete(key);
  if (cache.size >= MAX_FORMATTER_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

function getDisplayNames(locale: string): Intl.DisplayNames | null {
  if (typeof Intl === "undefined" || typeof Intl.DisplayNames !== "function") {
    return null;
  }
  if (cachedDisplayNamesCtor !== Intl.DisplayNames) {
    displayNamesCache.clear();
    cachedDisplayNamesCtor = Intl.DisplayNames;
  }
  const key = normalizeLocale(locale);
  const cached = readLruCache(displayNamesCache, key);
  if (cached.hit) return cached.value;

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

  writeLruCache(displayNamesCache, key, instance);
  return instance;
}

function getCollator(locale: string): Intl.Collator | null {
  if (typeof Intl === "undefined" || typeof Intl.Collator !== "function") {
    return null;
  }
  if (cachedCollatorCtor !== Intl.Collator) {
    collatorCache.clear();
    cachedCollatorCtor = Intl.Collator;
  }
  const key = normalizeLocale(locale);
  const cached = readLruCache(collatorCache, key);
  if (cached.hit) return cached.value;

  let instance: Intl.Collator | null = null;
  try {
    instance = new Intl.Collator(key, { sensitivity: "base" });
  } catch {
    instance = null;
  }
  writeLruCache(collatorCache, key, instance);
  return instance;
}

function createCountryComparator(locale: string): (a: IsoCountry, b: IsoCountry) => number {
  const collator = getCollator(locale);
  if (collator) {
    return (a, b) => collator.compare(a.name, b.name) || compareStringsAsc(a.code, b.code);
  }
  return (a, b) => compareStringsAsc(a.name, b.name) || compareStringsAsc(a.code, b.code);
}

/**
 * Returns `true` if `code` is an officially assigned ISO-3166-1 alpha-2 country code
 * (case-insensitive, trimmed). Pass `{ includeKosovo: true }` to also accept `"XK"`.
 */
export function isValidIsoCountryCode(
  code: string | null | undefined,
  options?: IsoCountryOptions
): boolean {
  const normalized = normalizeCountryCode(code);
  if (normalized.length !== 2) return false;
  return options?.includeKosovo === true
    ? EXTENDED_ISO_COUNTRY_CODE_SET.has(normalized)
    : ISO_COUNTRY_CODE_SET.has(normalized);
}

/**
 * Resolves the localized display name for an ISO-3166-1 alpha-2 country code using
 * `Intl.DisplayNames`. Falls back deterministically to the uppercase code when
 * `Intl.DisplayNames` is unavailable or `code` is not a recognized ISO-3166-1 alpha-2 code.
 * Pass `{ includeKosovo: true }` to resolve `"XK"` (`"Kosovo"`).
 */
export function getCountryName(
  code: string,
  locale = "en",
  options?: IsoCountryOptions
): string {
  const normalized = normalizeCountryCode(code);
  if (!normalized) return "";
  const allowed =
    options?.includeKosovo === true ? EXTENDED_ISO_COUNTRY_CODE_SET : ISO_COUNTRY_CODE_SET;
  if (!allowed.has(normalized)) return normalized;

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
 * Lists all 249 officially assigned ISO-3166-1 alpha-2 countries (or 250 with `{ includeKosovo: true }`)
 * with localized names, sorted deterministically by display name (or code when `Intl.DisplayNames` is unavailable).
 */
export function listIsoCountries(
  locale = "en",
  options?: IsoCountryOptions
): IsoCountry[] {
  const formatter = getDisplayNames(locale);
  const codes =
    options?.includeKosovo === true ? EXTENDED_ISO_COUNTRY_CODES : ISO_COUNTRY_CODES;
  const countries: IsoCountry[] = codes.map((code) => {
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
