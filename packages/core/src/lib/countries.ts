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
const FALLBACK_EXTENDED_COUNTRY_NAMES: ReadonlyMap<string, string> = new Map([["XK", "Kosovo"]]);

const MAX_FORMATTER_CACHE = 32;
let cachedDisplayNamesCtor: unknown = null;
let cachedCollatorCtor: unknown = null;
const displayNamesCache = new Map<string, Intl.DisplayNames | null>();
const collatorCache = new Map<string, Intl.Collator | null>();

function normalizeCountryCode(code: string | null | undefined): string {
  return typeof code === "string" ? code.trim().toUpperCase() : "";
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

function normalizeLocale(locale: unknown): string {
  if (typeof locale !== "string") return "en";
  const trimmed = locale.trim();
  if (trimmed.length === 0 || trimmed.length > 64 || hasControlChar(trimmed)) {
    return "en";
  }
  return trimmed;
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

function getCachedIntlFormatter<T>(
  cache: Map<string, T | null>,
  locale: string,
  create: (tag: string) => T
): T | null {
  const key = normalizeLocale(locale);
  const cached = readLruCache(cache, key);
  if (cached.hit) return cached.value;

  try {
    const instance = create(key);
    writeLruCache(cache, key, instance);
    return instance;
  } catch {
    // Do not pollute the LRU cache with invalid locale tags; share the "en" fallback.
    if (key === "en") {
      writeLruCache(cache, "en", null);
      return null;
    }
    const cachedEn = readLruCache(cache, "en");
    if (cachedEn.hit) return cachedEn.value;
    let fallback: T | null = null;
    try {
      fallback = create("en");
    } catch {
      fallback = null;
    }
    writeLruCache(cache, "en", fallback);
    return fallback;
  }
}

function getDisplayNames(locale: string): Intl.DisplayNames | null {
  if (typeof Intl === "undefined" || typeof Intl.DisplayNames !== "function") {
    return null;
  }
  if (cachedDisplayNamesCtor !== Intl.DisplayNames) {
    displayNamesCache.clear();
    cachedDisplayNamesCtor = Intl.DisplayNames;
  }
  return getCachedIntlFormatter(
    displayNamesCache,
    locale,
    (tag) => new Intl.DisplayNames([tag], { type: "region" })
  );
}

function getCollator(locale: string): Intl.Collator | null {
  if (typeof Intl === "undefined" || typeof Intl.Collator !== "function") {
    return null;
  }
  if (cachedCollatorCtor !== Intl.Collator) {
    collatorCache.clear();
    cachedCollatorCtor = Intl.Collator;
  }
  return getCachedIntlFormatter(
    collatorCache,
    locale,
    (tag) => new Intl.Collator(tag, { sensitivity: "base" })
  );
}

function resolveCountryDisplayName(code: string, formatter: Intl.DisplayNames | null): string {
  const fallbackName = FALLBACK_EXTENDED_COUNTRY_NAMES.get(code) ?? code;
  if (!formatter) return fallbackName;
  try {
    const resolved = formatter.of(code);
    const trimmed = typeof resolved === "string" ? resolved.trim() : "";
    if (!trimmed || trimmed.toUpperCase() === code) {
      return fallbackName;
    }
    return trimmed;
  } catch {
    return fallbackName;
  }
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
 * Pass `{ includeKosovo: true }` to resolve `"XK"` (`"Kosovo"` guaranteed even under minimal-ICU
 * or missing `Intl.DisplayNames`).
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

  return resolveCountryDisplayName(normalized, getDisplayNames(locale));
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
  const countries: IsoCountry[] = codes.map((code) => ({
    code,
    name: resolveCountryDisplayName(code, formatter),
  }));
  countries.sort(createCountryComparator(locale));
  return countries;
}
