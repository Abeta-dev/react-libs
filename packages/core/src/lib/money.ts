/**
 * Multi-currency integer minor-unit money utilities.
 *
 * Performs exact minor-unit conversions (`toMinor`, `toMinorStrict`, `fromMinor`, `minorFactor`)
 * and locale-aware currency / unit-cost formatting (`formatMinorCurrency`, `formatUnitCost`)
 * with zero floating-point drift and zero DOM/React dependencies.
 */

const ZERO_DECIMAL_CURRENCIES = new Set([
  "BIF",
  "CLP",
  "DJF",
  "GNF",
  "ISK",
  "JPY",
  "KMF",
  "KRW",
  "PYG",
  "RWF",
  "UGX",
  "VND",
  "VUV",
  "XAF",
  "XOF",
  "XPF",
]);

const THREE_DECIMAL_CURRENCIES = new Set([
  "BHD",
  "IQD",
  "JOD",
  "KWD",
  "LYD",
  "OMR",
  "TND",
]);

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const MAX_INPUT_LENGTH = 64;

function normalizeCurrencyCode(currency: string): string {
  const code = typeof currency === "string" ? currency.trim().toUpperCase() : "";
  return /^[A-Z]{3}$/.test(code) ? code : "USD";
}

function getCurrencyDecimals(currency: string): number {
  const code = normalizeCurrencyCode(currency);
  if (ZERO_DECIMAL_CURRENCIES.has(code)) return 0;
  if (THREE_DECIMAL_CURRENCIES.has(code)) return 3;
  try {
    const resolved = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
    }).resolvedOptions();
    if (typeof resolved.maximumFractionDigits === "number") {
      return resolved.maximumFractionDigits;
    }
  } catch {
    // Fallback to standard 2-decimal currency minor units
  }
  return 2;
}

/**
 * Returns the integer minor-unit multiplier for an ISO-4217 currency code
 * (`1` for JPY/KRW/VND, `1000` for KWD/BHD/OMR, `100` for USD/EUR/GBP/INR/AED/etc.).
 */
export function minorFactor(currency: string): number {
  const decimals = getCurrencyDecimals(currency);
  if (decimals === 0) return 1;
  if (decimals === 3) return 1000;
  return 10 ** decimals;
}

function isOnlyAsciiDigits(segment: string): boolean {
  for (let i = 0; i < segment.length; i += 1) {
    const code = segment.charCodeAt(i);
    if (code < 48 || code > 57) return false;
  }
  return true;
}

function stripValidCommaGrouping(intPart: string): string | null {
  if (!intPart.includes(",")) {
    return isOnlyAsciiDigits(intPart) ? intPart : null;
  }
  const groups = intPart.split(",");
  if (groups.some((g) => g.length === 0 || !isOnlyAsciiDigits(g))) {
    return null;
  }
  const last = groups.at(-1);
  if (!last || last.length !== 3) {
    return null;
  }
  const first = groups.at(0) ?? "";
  const middle = groups.slice(1, -1);
  const isWestern = first.length <= 3 && middle.every((g) => g.length === 3);
  const isIndian = first.length <= 2 && middle.length > 0 && middle.every((g) => g.length === 2);
  return isWestern || isIndian ? groups.join("") : null;
}

function expandFiniteNumberString(value: number): string {
  if (value === 0) return "0";
  const str = String(value);
  const expIdx = str.search(/[eE]/);
  if (expIdx === -1) return str;

  const sign = str.startsWith("-") ? "-" : "";
  const mantissa = sign ? str.slice(1, expIdx) : str.slice(0, expIdx);
  const exp = Number.parseInt(str.slice(expIdx + 1), 10);
  const dotIdx = mantissa.indexOf(".");
  const digits = dotIdx === -1 ? mantissa : mantissa.slice(0, dotIdx) + mantissa.slice(dotIdx + 1);
  const intLen = dotIdx === -1 ? mantissa.length : dotIdx;
  const newPoint = intLen + exp;

  if (newPoint <= 0) {
    return `${sign}0.${"0".repeat(-newPoint)}${digits}`;
  }
  if (newPoint >= digits.length) {
    return `${sign}${digits}${"0".repeat(newPoint - digits.length)}`;
  }
  return `${sign}${digits.slice(0, newPoint)}.${digits.slice(newPoint)}`;
}

interface ParsedDecimalTokens {
  sign: bigint;
  intDigits: string;
  fracPart: string;
  hasDot: boolean;
}

function parseDecimalTokens(raw: string, allowNegative: boolean): ParsedDecimalTokens | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_INPUT_LENGTH) return null;

  let sign = 1n;
  let body = trimmed;
  const first = trimmed.charAt(0);
  if (first === "-") {
    if (!allowNegative) return null;
    sign = -1n;
    body = trimmed.slice(1);
  } else if (first === "+") {
    body = trimmed.slice(1);
  }

  const dotIdx = body.indexOf(".");
  if (dotIdx !== -1 && body.indexOf(".", dotIdx + 1) !== -1) {
    return null;
  }

  const intRaw = dotIdx === -1 ? body : body.slice(0, dotIdx);
  const fracPart = dotIdx === -1 ? "" : body.slice(dotIdx + 1);
  const intDigits = intRaw.length === 0 ? "" : stripValidCommaGrouping(intRaw);
  if (
    intDigits === null ||
    (intDigits.length === 0 && fracPart.length === 0) ||
    !isOnlyAsciiDigits(fracPart)
  ) {
    return null;
  }

  return { sign, intDigits, fracPart, hasDot: dotIdx !== -1 };
}

function parseMajorStringToMinor(raw: string, decimals: number): number {
  const tokens = parseDecimalTokens(raw, true);
  if (!tokens) return Number.NaN;

  const scale = 10n ** BigInt(decimals);
  const baseMinor = BigInt(tokens.intDigits || "0") * scale;
  const keptFrac = tokens.fracPart.slice(0, decimals).padEnd(decimals, "0");
  const nextDigit =
    tokens.fracPart.length > decimals ? tokens.fracPart.charCodeAt(decimals) - 48 : 0;
  const roundUp = nextDigit >= 5 ? 1n : 0n;
  const magnitude = baseMinor + (decimals > 0 ? BigInt(keptFrac) : 0n) + roundUp;

  if (magnitude > MAX_SAFE_BIGINT) {
    return Number.NaN;
  }
  const signed = tokens.sign * magnitude;
  return signed === 0n ? 0 : Number(signed);
}

/**
 * Converts a major-unit currency amount (`number` or decimal `string`) to an exact
 * integer minor-unit value (e.g. `toMinor("19.99", "USD") === 1999`, `toMinor(500, "JPY") === 500`).
 */
export function toMinor(major: number | string, currency = "USD"): number {
  const decimals = getCurrencyDecimals(currency);
  if (typeof major === "number") {
    if (!Number.isFinite(major)) return Number.NaN;
    const halfMinor = 0.5 / (decimals === 0 ? 1 : 10 ** decimals);
    if (Math.abs(major) < halfMinor) {
      return 0;
    }
    return parseMajorStringToMinor(expandFiniteNumberString(major), decimals);
  }
  if (typeof major === "string") {
    return parseMajorStringToMinor(major, decimals);
  }
  return Number.NaN;
}

export interface ToMinorStrictOptions {
  /** Number of fractional decimal places allowed (integer in `0..12`, default: `2`). */
  decimals?: number | undefined;
  /** Permit negative amounts (default: `false`). */
  allowNegative?: boolean | undefined;
}

const MAX_STRICT_DECIMALS = 12;

function resolveStrictConfig(
  decimalsOrOptions: number | ToMinorStrictOptions | undefined,
  options: Omit<ToMinorStrictOptions, "decimals"> | undefined
): { decimals: number; allowNegative: boolean } | null {
  let rawDecimals: number;
  let allowNegative: boolean;
  if (typeof decimalsOrOptions === "object" && decimalsOrOptions !== null) {
    rawDecimals = decimalsOrOptions.decimals ?? 2;
    allowNegative = Boolean(decimalsOrOptions.allowNegative);
  } else {
    rawDecimals = decimalsOrOptions ?? 2;
    allowNegative = Boolean(options?.allowNegative);
  }
  if (!Number.isSafeInteger(rawDecimals) || rawDecimals < 0 || rawDecimals > MAX_STRICT_DECIMALS) {
    return null;
  }
  return { decimals: rawDecimals, allowNegative };
}

function parseStrictMajorStringToMinor(
  raw: string,
  decimals: number,
  allowNegative: boolean
): number | null {
  const tokens = parseDecimalTokens(raw, allowNegative);
  if (!tokens) return null;
  if (
    (tokens.hasDot && tokens.fracPart.length === 0) ||
    (decimals === 0 && tokens.hasDot) ||
    tokens.fracPart.length > decimals
  ) {
    return null;
  }

  const scale = 10n ** BigInt(decimals);
  const baseMinor = BigInt(tokens.intDigits || "0") * scale;
  const fracMinor = decimals > 0 ? BigInt(tokens.fracPart.padEnd(decimals, "0")) : 0n;
  const magnitude = baseMinor + fracMinor;
  if (magnitude > MAX_SAFE_BIGINT) {
    return null;
  }
  const signed = tokens.sign * magnitude;
  return signed === 0n ? 0 : Number(signed);
}

/**
 * Strictly converts a major-unit amount (`string` or finite `number`) to an exact integer
 * minor-unit value without silent rounding.
 *
 * Returns `null` for excess fractional digits (e.g. `"10.999"` with `decimals = 2`),
 * non-numeric input, `NaN`, `Infinity`, overflow past `Number.MAX_SAFE_INTEGER`, or
 * negative values unless `allowNegative: true` is explicitly configured.
 */
export function toMinorStrict(
  input: string | number,
  decimalsOrOptions?: number | ToMinorStrictOptions,
  options?: Omit<ToMinorStrictOptions, "decimals">
): number | null {
  const cfg = resolveStrictConfig(decimalsOrOptions, options);
  if (!cfg) return null;

  if (typeof input === "number") {
    if (!Number.isFinite(input)) return null;
    if (input === 0) return 0;
    if (input < 0 && !cfg.allowNegative) return null;
    if (Math.abs(input) < 0.5 * 10 ** -cfg.decimals) return null;
    return parseStrictMajorStringToMinor(
      expandFiniteNumberString(input),
      cfg.decimals,
      cfg.allowNegative
    );
  }
  if (typeof input === "string") {
    return parseStrictMajorStringToMinor(input, cfg.decimals, cfg.allowNegative);
  }
  return null;
}

/**
 * Converts an integer minor-unit amount back to major currency units
 * (e.g. `fromMinor(1999, "USD") === 19.99`, `fromMinor(500, "JPY") === 500`).
 */
export function fromMinor(minor: number, currency = "USD"): number {
  if (!Number.isFinite(minor)) return Number.NaN;
  const result = minor / minorFactor(currency);
  return result === 0 ? 0 : result;
}

export interface FormatMinorCurrencyOptions {
  /** BCP-47 locale string (default: `"en-US"`). */
  locale?: string | undefined;
  /** Compact notation e.g. `$1.2K` (default: `false`). */
  compact?: boolean | undefined;
  /** Force showing or hiding fractional decimals (defaults to currency standard). */
  showDecimals?: boolean | undefined;
}

function normalizeDisplayZero(value: number, maxFractionDigits: number): number {
  if (value === 0) return 0;
  const halfStep = 0.5 / (maxFractionDigits === 0 ? 1 : 10 ** maxFractionDigits);
  return Math.abs(value) < halfStep ? 0 : value;
}

/**
 * Formats an integer minor-unit amount as a localized currency string.
 * Returns `"—"` for null, undefined, or non-finite inputs.
 */
export function formatMinorCurrency(
  minor: number | null | undefined,
  currency = "USD",
  options?: FormatMinorCurrencyOptions
): string {
  if (minor == null || !Number.isFinite(minor)) {
    return "—";
  }

  const code = normalizeCurrencyCode(currency);
  const locale = options?.locale ?? "en-US";
  const decimals = getCurrencyDecimals(code);
  const rawMajor = minor / (decimals === 0 ? 1 : 10 ** decimals);

  const fmtOptions: Intl.NumberFormatOptions = {
    style: "currency",
    currency: code,
  };

  let targetMaxFractionDigits = decimals;
  if (options?.compact) {
    fmtOptions.notation = "compact";
    // Newer ICU (Node 22+) applies the currency's default minimum fraction digits
    // to compact notation, which turned 0 into "$0.0"; pin the minimum to 0.
    fmtOptions.minimumFractionDigits = 0;
    fmtOptions.maximumFractionDigits = 1;
    targetMaxFractionDigits = 1;
  } else if (options?.showDecimals === false) {
    fmtOptions.minimumFractionDigits = 0;
    fmtOptions.maximumFractionDigits = 0;
    targetMaxFractionDigits = 0;
  } else if (options?.showDecimals === true) {
    fmtOptions.minimumFractionDigits = decimals;
    fmtOptions.maximumFractionDigits = decimals;
  }

  const major = normalizeDisplayZero(rawMajor, targetMaxFractionDigits);

  try {
    return new Intl.NumberFormat(locale, fmtOptions).format(major);
  } catch {
    return `${code} ${major.toFixed(targetMaxFractionDigits)}`;
  }
}

export interface FormatUnitCostOptions {
  /** BCP-47 locale string (default: `"en-US"`). */
  locale?: string | undefined;
  /** Batch denominator (e.g. `1` for per-unit cost, `1000` for cost per 1,000 units). Default: `1`. */
  perUnits?: number | undefined;
  /** Optional suffix appended to the formatted currency (e.g. `"/ 1K"` or `"/ unit"`). */
  unitSuffix?: string | undefined;
  /**
   * Expand fraction digits automatically for small non-zero unit costs (e.g. `0.0042` renders
   * `"₹0.0042"` instead of collapsing to `"₹0.00"`). Default: `false` for backward compatibility.
   */
  adaptivePrecision?: boolean | undefined;
  /**
   * Minimum significant digits preserved for sub-unit rates when adaptive precision is active
   * (passing this option implicitly enables adaptive precision unless `adaptivePrecision: false`).
   * Clamped to `1..6`; default: `2`.
   */
  minSignificantDigits?: number | undefined;
  /**
   * Maximum fraction digits permitted when adaptive precision is active.
   * Clamped to `Math.max(decimals, 2)..10`; default: `6`.
   */
  maxFractionDigits?: number | undefined;
}

function resolveUnitCostMaxFractionDigits(
  rawMajorPerBatch: number,
  decimals: number,
  options: FormatUnitCostOptions | undefined
): number {
  const baseMaxFrac = Math.max(decimals, 2);
  const useAdaptive =
    options?.adaptivePrecision === true ||
    (options?.adaptivePrecision !== false && options?.minSignificantDigits !== undefined);
  if (!useAdaptive || rawMajorPerBatch === 0) {
    return baseMaxFrac;
  }

  const rawSig = options?.minSignificantDigits;
  const sigDigits =
    typeof rawSig === "number" && Number.isFinite(rawSig)
      ? Math.min(6, Math.max(1, Math.floor(rawSig)))
      : 2;
  const rawCap = options?.maxFractionDigits;
  const maxCap =
    typeof rawCap === "number" && Number.isFinite(rawCap)
      ? Math.min(10, Math.max(baseMaxFrac, Math.floor(rawCap)))
      : Math.max(baseMaxFrac, 6);

  const magnitude = Math.floor(Math.log10(Math.abs(rawMajorPerBatch)));
  const needed = -magnitude + (sigDigits - 1);
  return Math.min(maxCap, Math.max(baseMaxFrac, needed));
}

/**
 * Computes and formats unit cost from an integer minor-unit total and positive unit count.
 * Returns `"—"` when total or units are missing, non-finite, or `units <= 0`.
 */
export function formatUnitCost(
  totalMinor: number | null | undefined,
  units: number | null | undefined,
  currency = "USD",
  options?: FormatUnitCostOptions
): string {
  if (
    totalMinor == null ||
    units == null ||
    !Number.isFinite(totalMinor) ||
    !Number.isFinite(units) ||
    units <= 0
  ) {
    return "—";
  }

  const code = normalizeCurrencyCode(currency);
  const locale = options?.locale ?? "en-US";
  if (options?.perUnits !== undefined) {
    if (!Number.isFinite(options.perUnits) || options.perUnits <= 0) {
      return "—";
    }
  }
  const perUnits = options?.perUnits ?? 1;
  const decimals = getCurrencyDecimals(code);
  const factor = minorFactor(code);
  const numerator = totalMinor * perUnits;
  const denominator = factor * units;
  const rawMajorPerBatch =
    Number.isFinite(numerator) && Number.isFinite(denominator) && denominator > 0
      ? numerator / denominator
      : (totalMinor / units) * (perUnits / factor);
  if (!Number.isFinite(rawMajorPerBatch)) {
    return "—";
  }
  const maxFrac = resolveUnitCostMaxFractionDigits(rawMajorPerBatch, decimals, options);
  const majorPerBatch = normalizeDisplayZero(rawMajorPerBatch, maxFrac);

  let formatted: string;
  try {
    formatted = new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
      minimumFractionDigits: decimals,
      maximumFractionDigits: maxFrac,
    }).format(majorPerBatch);
  } catch {
    formatted = `${code} ${majorPerBatch.toFixed(maxFrac)}`;
  }

  return options?.unitSuffix ? `${formatted} ${options.unitSuffix}` : formatted;
}
