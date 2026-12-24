/**
 * BigInt-exact non-negative decimal-to-scaled-integer numeric input utilities.
 *
 * Designed for financial minor units, percentage basis points, and paired range filters
 * without IEEE-754 floating-point drift while preserving live user text drafts (e.g. `"12."`).
 * 100% pure RSC/Node-safe with zero DOM or React dependencies.
 */

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const MAX_INPUT_LENGTH = 64;

function getPowerOfTenDecimals(scale: number): number | null {
  if (!Number.isSafeInteger(scale) || scale < 1) return null;
  let rem = scale;
  let decimals = 0;
  while (rem > 1) {
    if (rem % 10 !== 0) return null;
    rem = Math.floor(rem / 10);
    decimals += 1;
  }
  return decimals;
}

function isAsciiDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

function areAllAsciiDigits(segment: string): boolean {
  for (let i = 0; i < segment.length; i += 1) {
    if (!isAsciiDigit(segment.charCodeAt(i))) {
      return false;
    }
  }
  return true;
}

function stripValidGrouping(segment: string): string | null {
  const hasComma = segment.includes(",");
  const hasSpace = segment.includes(" ");
  if (hasComma && hasSpace) return null;
  if (!hasComma && !hasSpace) {
    return areAllAsciiDigits(segment) ? segment : null;
  }

  const sep = hasComma ? "," : " ";
  const groups = segment.split(sep);
  if (groups.some((g) => g.length === 0 || !areAllAsciiDigits(g))) {
    return null;
  }
  const last = groups.at(-1);
  if (!last || last.length !== 3) {
    return null;
  }
  const first = groups.at(0) ?? "";
  const middle = groups.slice(1, -1);
  const isWestern = first.length <= 3 && middle.every((g) => g.length === 3);
  const isIndian =
    hasComma && first.length <= 2 && middle.length > 0 && middle.every((g) => g.length === 2);
  return isWestern || isIndian ? groups.join("") : null;
}

function parseDecimalParts(
  trimmed: string
): { intDigits: string; fracRaw: string; hasDot: boolean } | null {
  const dotIdx = trimmed.indexOf(".");
  if (dotIdx !== -1 && trimmed.indexOf(".", dotIdx + 1) !== -1) {
    return null;
  }

  const intRaw = dotIdx === -1 ? trimmed : trimmed.slice(0, dotIdx);
  const fracRaw = dotIdx === -1 ? "" : trimmed.slice(dotIdx + 1);
  const intDigits = intRaw.length === 0 ? "" : stripValidGrouping(intRaw);
  if (intDigits === null || !areAllAsciiDigits(fracRaw)) {
    return null;
  }
  if (intDigits.length === 0 && fracRaw.length === 0) {
    return null;
  }
  return { intDigits, fracRaw, hasDot: dotIdx !== -1 };
}

/**
 * Parses a non-negative decimal text string into an exact scaled safe integer using `BigInt`.
 *
 * - Returns `null` for empty strings, negatives, scientific notation (`1e5`),
 *   malformed separators (`1,,000`, `,5`, `12,50`), excess fractional precision, or `> MAX_SAFE_INTEGER`.
 * - Preserves trailing decimal drafts (`"12."` with `scale = 100` parses cleanly to `1200`).
 */
export function parseNonNeg(raw: string, scale = 1): number | null {
  if (typeof raw !== "string" || !Number.isSafeInteger(scale) || scale < 1) {
    return null;
  }
  const trimmedRaw = raw.trim();
  if (trimmedRaw.length === 0 || trimmedRaw.length > MAX_INPUT_LENGTH) return null;
  const trimmed = trimmedRaw.replaceAll("\u00A0", " ").replaceAll("\u202F", " ");

  const parts = parseDecimalParts(trimmed);
  if (!parts) return null;

  const decimals = getPowerOfTenDecimals(scale);
  if (parts.hasDot && (decimals === null || decimals === 0)) return null;
  if (decimals !== null && parts.fracRaw.length > decimals) return null;

  const scaledInt = BigInt(parts.intDigits || "0") * BigInt(scale);
  const fracScaled =
    decimals !== null && decimals > 0
      ? BigInt(parts.fracRaw.padEnd(decimals, "0"))
      : 0n;
  const total = scaledInt + fracScaled;

  return total > MAX_SAFE_BIGINT ? null : Number(total);
}

const MAX_DECIMAL_SHIFT_EXPONENT = 100;

export interface FormatScaledOptions {
  /**
   * When `true`, formats finite non-negative non-integer numbers within
   * `[0, Number.MAX_SAFE_INTEGER]` cleanly as fixed decimal strings (never scientific
   * notation) instead of returning `""` (default: `false`, strict safe-integer only).
   */
  allowNonInteger?: boolean | undefined;
}

function parsePositiveDecimalString(raw: string): { digits: string; exp: number } | null {
  const lower = raw.toLowerCase();
  const eIdx = lower.indexOf("e");
  const mantissa = eIdx === -1 ? lower : lower.slice(0, eIdx);
  const expPart = eIdx === -1 ? 0 : Number.parseInt(lower.slice(eIdx + 1), 10);
  if (!Number.isSafeInteger(expPart)) return null;

  const dotIdx = mantissa.indexOf(".");
  const intPart = dotIdx === -1 ? mantissa : mantissa.slice(0, dotIdx);
  const fracPart = dotIdx === -1 ? "" : mantissa.slice(dotIdx + 1);
  const digits = `${intPart}${fracPart}`;
  if (digits.length === 0 || !areAllAsciiDigits(digits)) return null;
  return { digits, exp: expPart - fracPart.length };
}

function shiftDecimalLeft(raw: string, decimals: number): string {
  const parsed = parsePositiveDecimalString(raw);
  if (!parsed) return "";
  const netExp = parsed.exp - decimals;
  const pos = parsed.digits.length + netExp;
  if (Math.abs(pos) > MAX_DECIMAL_SHIFT_EXPONENT || Math.abs(netExp) > MAX_DECIMAL_SHIFT_EXPONENT) {
    return "";
  }

  let whole: string;
  let frac: string;
  if (pos <= 0) {
    whole = "0";
    frac = `${"0".repeat(-pos)}${parsed.digits}`;
  } else if (pos >= parsed.digits.length) {
    whole = `${parsed.digits}${"0".repeat(pos - parsed.digits.length)}`.replace(/^0+(?=\d)/, "") || "0";
    frac = "";
  } else {
    whole = parsed.digits.slice(0, pos).replace(/^0+(?=\d)/, "") || "0";
    frac = parsed.digits.slice(pos);
  }

  let end = frac.length;
  while (end > 0 && frac.charCodeAt(end - 1) === 48) {
    end -= 1;
  }
  return end === 0 ? whole : `${whole}.${frac.slice(0, end)}`;
}

function formatNonIntegerScaled(value: number, scale: number): string {
  if (value === 0) return "0";
  if (value > Number.MAX_SAFE_INTEGER) return "";
  const decimals = getPowerOfTenDecimals(scale);
  if (decimals !== null) {
    return shiftDecimalLeft(String(value), decimals);
  }
  const scaled = scale === 1 ? value : value / scale;
  if (!Number.isFinite(scaled)) return "";
  return scaled === 0 ? "0" : shiftDecimalLeft(String(scaled), 0);
}

/**
 * Formats a scaled non-negative integer back into a clean decimal string using exact `BigInt` math.
 * Trailing fractional zeros are trimmed (`1250` at `scale = 100` -> `"12.5"`, `1200` -> `"12"`).
 * Pass `{ allowNonInteger: true }` to also format finite non-negative non-integer numbers.
 */
export function formatScaled(
  value: number | null | undefined,
  scale = 1,
  options?: FormatScaledOptions
): string {
  if (
    value == null ||
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    !Number.isSafeInteger(scale) ||
    scale < 1
  ) {
    return "";
  }

  if (!Number.isSafeInteger(value)) {
    return options?.allowNonInteger === true ? formatNonIntegerScaled(value, scale) : "";
  }

  const big = BigInt(value);
  if (scale === 1) {
    return big.toString();
  }

  const decimals = getPowerOfTenDecimals(scale);
  const scaleBig = BigInt(scale);
  const whole = big / scaleBig;
  const remainder = big % scaleBig;

  if (remainder === 0n) {
    return whole.toString();
  }
  if (decimals === null) {
    return shiftDecimalLeft(String(value / scale), 0);
  }

  const fracPadded = remainder.toString().padStart(decimals, "0");
  let end = fracPadded.length;
  while (end > 0 && fracPadded.charCodeAt(end - 1) === 48) {
    end -= 1;
  }
  return `${whole.toString()}.${fracPadded.slice(0, end)}`;
}

/**
 * Synchronizes controlled numeric range text without clobbering live user drafts
 * (such as `"12."`, `"12.50"`, or `"1,000"`) when the external numeric prop already
 * equals the parsed draft value.
 */
export function syncRangeText(
  prevText: string,
  externalValue: number | null | undefined,
  scale = 1
): string {
  if (externalValue == null) {
    const parsedPrev = parseNonNeg(prevText, scale);
    if (prevText.trim().length > 0 && parsedPrev === null) {
      return prevText;
    }
    return "";
  }
  if (parseNonNeg(prevText, scale) === externalValue) {
    return prevText;
  }
  return formatScaled(externalValue, scale);
}

/**
 * Resolves the effective numeric bound of a sibling range field, preferring its live
 * parsed draft over stale controlled props so paired updates remain consistent.
 */
export function resolveSiblingBound(
  siblingText: string,
  siblingProp: number | null | undefined,
  scale = 1
): number | null {
  if (siblingText.trim().length === 0) {
    return null;
  }
  const parsed = parseNonNeg(siblingText, scale);
  if (parsed !== null) {
    return parsed;
  }
  return siblingProp ?? null;
}

export interface RangeTextValidation {
  minInvalid: boolean;
  maxInvalid: boolean;
  orderInvalid: boolean;
}

/**
 * Evaluates whether min/max numeric draft texts are syntactically invalid or out of order (`min > max`).
 */
export function isRangeTextInvalid(
  minText: string,
  maxText: string,
  scale = 1
): RangeTextValidation {
  const minTrimmed = minText.trim();
  const maxTrimmed = maxText.trim();
  const parsedMin = minTrimmed.length === 0 ? null : parseNonNeg(minTrimmed, scale);
  const parsedMax = maxTrimmed.length === 0 ? null : parseNonNeg(maxTrimmed, scale);

  const minInvalid = minTrimmed.length > 0 && parsedMin === null;
  const maxInvalid = maxTrimmed.length > 0 && parsedMax === null;
  const orderInvalid =
    !minInvalid &&
    !maxInvalid &&
    parsedMin !== null &&
    parsedMax !== null &&
    parsedMin > parsedMax;

  return { minInvalid, maxInvalid, orderInvalid };
}
