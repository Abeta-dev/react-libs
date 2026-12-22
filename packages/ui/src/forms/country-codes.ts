/**
 * Standard ISO-3166-1 alpha-2 country codes for zero-dependency `CountryPicker` defaults.
 * Localized display names are resolved lazily via `Intl.DisplayNames` with deterministic fallback.
 */
export const DEFAULT_ISO_COUNTRY_CODES = [
  "AD", "AE", "AF", "AG", "AI", "AL", "AM", "AO", "AQ", "AR", "AS", "AT", "AU", "AW", "AX", "AZ",
  "BA", "BB", "BD", "BE", "BF", "BG", "BH", "BI", "BJ", "BL", "BM", "BN", "BO", "BQ", "BR", "BS",
  "BT", "BV", "BW", "BY", "BZ", "CA", "CC", "CD", "CF", "CG", "CH", "CI", "CK", "CL", "CM", "CN",
  "CO", "CR", "CU", "CV", "CW", "CX", "CY", "CZ", "DE", "DJ", "DK", "DM", "DO", "DZ", "EC", "EE",
  "EG", "EH", "ER", "ES", "ET", "FI", "FJ", "FK", "FM", "FO", "FR", "GA", "GB", "GD", "GE", "GF",
  "GG", "GH", "GI", "GL", "GM", "GN", "GP", "GQ", "GR", "GS", "GT", "GU", "GW", "GY", "HK", "HM",
  "HN", "HR", "HT", "HU", "ID", "IE", "IL", "IM", "IN", "IO", "IQ", "IR", "IS", "IT", "JE", "JM",
  "JO", "JP", "KE", "KG", "KH", "KI", "KM", "KN", "KP", "KR", "KW", "KY", "KZ", "LA", "LB", "LC",
  "LI", "LK", "LR", "LS", "LT", "LU", "LV", "LY", "MA", "MC", "MD", "ME", "MF", "MG", "MH", "MK",
  "ML", "MM", "MN", "MO", "MP", "MQ", "MR", "MS", "MT", "MU", "MV", "MW", "MX", "MY", "MZ", "NA",
  "NC", "NE", "NF", "NG", "NI", "NL", "NO", "NP", "NR", "NU", "NZ", "OM", "PA", "PE", "PF", "PG",
  "PH", "PK", "PL", "PM", "PN", "PR", "PS", "PT", "PW", "PY", "QA", "RE", "RO", "RS", "RU", "RW",
  "SA", "SB", "SC", "SD", "SE", "SG", "SH", "SI", "SJ", "SK", "SL", "SM", "SN", "SO", "SR", "SS",
  "ST", "SV", "SX", "SY", "SZ", "TC", "TD", "TF", "TG", "TH", "TJ", "TK", "TL", "TM", "TN", "TO",
  "TR", "TT", "TV", "TW", "TZ", "UA", "UG", "UM", "US", "UY", "UZ", "VA", "VC", "VE", "VG", "VI",
  "VN", "VU", "WF", "WS", "YE", "YT", "ZA", "ZM", "ZW",
] as const;

export interface CountryOption {
  /** ISO-3166 alpha-2 country code (e.g. `"US"`, `"IN"`, `"DE"`). */
  code: string;
  /** Localized display name (e.g. `"United States"`, `"India"`). */
  name: string;
  /** Optional extra search terms (aliases, native names, dial codes). */
  keywords?: ReadonlyArray<string> | undefined;
  /** Prevents selection when `true`. */
  disabled?: boolean | undefined;
}

const MAX_LOCALE_CACHE = 16;
const displayNamesCache = new Map<string, Intl.DisplayNames>();
const optionsCache = new Map<string, ReadonlyArray<CountryOption>>();

function getRegionDisplayNames(locale: string): Intl.DisplayNames | null {
  const cached = displayNamesCache.get(locale);
  if (cached) return cached;

  if (typeof Intl === "undefined" || typeof Intl.DisplayNames !== "function") {
    return null;
  }

  try {
    const formatter = new Intl.DisplayNames([locale], { type: "region" });
    if (displayNamesCache.size >= MAX_LOCALE_CACHE) {
      const oldestKey = displayNamesCache.keys().next().value;
      if (oldestKey !== undefined) {
        displayNamesCache.delete(oldestKey);
      }
    }
    displayNamesCache.set(locale, formatter);
    return formatter;
  } catch {
    return null;
  }
}

/**
 * Resolves a localized country display name for an ISO-3166 alpha-2 code.
 * Defaults to `"en"` for deterministic SSR/client hydration parity.
 */
export function resolveCountryName(code: string, locale = "en"): string {
  const normalized = code.trim().toUpperCase();
  if (!normalized) return "";
  const formatter = getRegionDisplayNames(locale);
  try {
    return formatter?.of(normalized) ?? normalized;
  } catch {
    return normalized;
  }
}

/**
 * Returns a cached, locale-sorted list of default ISO-3166 country options.
 */
export function getDefaultCountryOptions(locale = "en"): ReadonlyArray<CountryOption> {
  const key = locale.trim() || "en";
  const cached = optionsCache.get(key);
  if (cached) return cached;

  const list: CountryOption[] = DEFAULT_ISO_COUNTRY_CODES.map((code) => ({
    code,
    name: resolveCountryName(code, key),
  })).sort((a, b) => a.name.localeCompare(b.name, key));

  if (optionsCache.size >= MAX_LOCALE_CACHE) {
    const oldestKey = optionsCache.keys().next().value;
    if (oldestKey !== undefined) {
      optionsCache.delete(oldestKey);
    }
  }
  optionsCache.set(key, list);
  return list;
}
