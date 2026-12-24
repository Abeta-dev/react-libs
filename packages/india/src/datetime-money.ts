/**
 * @file datetime-money.ts — Pure timezone-safe IST date, exact-paise INR formatting,
 * and Indian statutory threshold helpers.
 *
 * 100% Pure: Zero React, zero DOM, and zero runtime locale/timezone drift.
 */

const IST_OFFSET_MS = 19_800_000; // UTC+05:30 (fixed; India observes no DST)
const ITA_2025_EFFECTIVE_IST = "2026-04-01";
const ISO_DATE_PREFIX_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ]|$)/;
const TIME_HM_RE = /^\d{2}:\d{2}$/;
const TIME_HMS_RE = /^\d{2}:\d{2}:\d{2}$/;
const TIME_FRAC_RE = /^(\d{2}:\d{2}:\d{2})\.(\d{1,9})$/;

function normalizeNaiveIstDateTime(s: string): string | null {
  const p = ISO_DATE_PREFIX_RE.exec(s);
  if (!p) return s;
  const y = Number(p[1]), m = Number(p[2]) - 1, d = Number(p[3]);
  const c = new Date(Date.UTC(y, m, d));
  if (c.getUTCFullYear() !== y || c.getUTCMonth() !== m || c.getUTCDate() !== d) return null;
  if (s.length <= 10) return s;
  const ymd = s.slice(0, 10), tail = s.slice(11);
  if (TIME_HM_RE.test(tail) || TIME_HMS_RE.test(tail)) return `${ymd}T${tail}+05:30`;
  const f = TIME_FRAC_RE.exec(tail);
  return f ? `${ymd}T${f[1]}.${f[2]!.slice(0, 3)}+05:30` : s;
}

const MONTHS_EN = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const MONTHS_HI = [
  "जनवरी",
  "फ़रवरी",
  "मार्च",
  "अप्रैल",
  "मई",
  "जून",
  "जुलाई",
  "अगस्त",
  "सितंबर",
  "अक्तूबर",
  "नवंबर",
  "दिसंबर",
] as const;

/**
 * Statutory cash donation ceiling (`₹2,000` = `200,000` paise) eligible for
 * deduction under Income-tax Act, 1961 s.80G(5D) / Income-tax Act, 2025 s.133.
 */
export const CASH_80G_LIMIT_PAISE = 200_000;

export type IstDateInput = Date | number | string;

export type IndianLocale = "en-IN" | "hi-IN";

export interface FormatPaiseInrOptions {
  /** Include `.00` for whole-rupee amounts. Default: `false`. */
  showZeroDecimals?: boolean | undefined;
}

export interface FormatInrCompactOptions {
  /** Output script for unit suffixes (`en-IN` -> `Cr`/`L`/`K`, `hi-IN` -> `करोड़`/`लाख`/`हज़ार`). */
  locale?: IndianLocale | undefined;
  /** Maximum fraction digits (0–6). Default: `2`. */
  decimals?: number | undefined;
  /**
   * Insert a space between the numeric value and the unit suffix (`"₹35 K"` when `true`,
   * `"₹35K"` when `false`). Default: `true` for backward compatibility.
   */
  space?: boolean | undefined;
}

function parseDateInput(input?: IstDateInput): Date | null {
  if (input === undefined) {
    return new Date();
  }
  if (input instanceof Date) {
    return Number.isFinite(input.getTime()) ? input : null;
  }
  if (typeof input === "number") {
    return Number.isFinite(input) ? new Date(input) : null;
  }
  if (typeof input === "string") {
    const trimmed = input.trim();
    const normalized = trimmed ? normalizeNaiveIstDateTime(trimmed) : null;
    if (!normalized) return null;
    const parsed = new Date(normalized);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  }
  return null;
}

function toIstParts(date: Date): { year: number; month: number; day: number } {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
  };
}

function groupIndianDigits(digits: string): string {
  if (digits.length <= 3) {
    return digits;
  }
  const lastThree = digits.slice(-3);
  const head = digits.slice(0, -3);
  const groups: string[] = [];
  for (let i = head.length; i > 0; i -= 2) {
    groups.push(head.slice(Math.max(0, i - 2), i));
  }
  groups.reverse();
  groups.push(lastThree);
  return groups.join(",");
}

function formatTrimmedNumber(value: number, maxDecimals: number): string {
  if (maxDecimals === 0) {
    return String(Math.round(value));
  }
  const fixed = value.toFixed(maxDecimals);
  if (!fixed.includes(".") || fixed.includes("e") || fixed.includes("E")) {
    return fixed;
  }
  let end = fixed.length;
  while (end > 0 && fixed.charCodeAt(end - 1) === 48) {
    end -= 1;
  }
  if (end > 0 && fixed.charCodeAt(end - 1) === 46) {
    end -= 1;
  }
  return fixed.slice(0, end);
}

/**
 * Returns the exact `YYYY-MM-DD` calendar date in India Standard Time (`UTC+05:30`),
 * independent of the host or browser local timezone.
 * Returns `""` if an explicitly supplied `referenceDate` is invalid.
 */
export function todayIST(referenceDate?: IstDateInput): string {
  const date = parseDateInput(referenceDate);
  if (!date) {
    return "";
  }
  const { year, month, day } = toIstParts(date);
  return `${String(year).padStart(4, "0")}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Deterministically formats a date in IST (`UTC+05:30`) for `en-IN` (`"01 Apr 2026"`)
 * or `hi-IN` (`"01 अप्रैल 2026"`). Returns `""` on invalid input.
 */
export function formatISTDate(
  input: IstDateInput,
  locale: IndianLocale = "en-IN"
): string {
  const date = parseDateInput(input);
  if (!date) {
    return "";
  }
  const { year, month, day } = toIstParts(date);
  const months = locale === "hi-IN" ? MONTHS_HI : MONTHS_EN;
  const monthLabel = months.at(month) ?? "";
  return `${String(day).padStart(2, "0")} ${monthLabel} ${String(year).padStart(4, "0")}`;
}

/**
 * Converts a rupee amount into integer paise (`Math.round(rupees * 100)`).
 * Returns `0` for non-finite inputs and normalizes `-0` to `0`.
 */
export function rupeesToPaise(rupees: number): number {
  if (typeof rupees !== "number" || !Number.isFinite(rupees)) {
    return 0;
  }
  const paise = Math.round(rupees * 100);
  return paise === 0 ? 0 : paise;
}

/**
 * Converts integer paise into rupees (`Math.trunc(paise) / 100`).
 * Returns `0` for non-finite inputs and normalizes `-0` to `0`.
 */
export function paiseToRupees(paise: number): number {
  if (typeof paise !== "number" || !Number.isFinite(paise)) {
    return 0;
  }
  const rupees = Math.trunc(paise) / 100;
  return rupees === 0 ? 0 : rupees;
}

/**
 * Formats integer paise (`number` or `bigint`) into Indian `3-2-2` grouped INR strings
 * (`₹12,34,567.89`, `-₹500`, `₹23,999.50`) using pure integer arithmetic with zero
 * floating-point drift (including exact `bigint` amounts beyond `Number.MAX_SAFE_INTEGER`).
 */
export function formatPaiseInr(
  paise: number | bigint,
  options?: FormatPaiseInrOptions
): string {
  const showZero = options?.showZeroDecimals === true;
  let intPaise: bigint;
  if (typeof paise === "bigint") {
    intPaise = paise;
  } else if (typeof paise === "number" && Number.isFinite(paise)) {
    intPaise = BigInt(Math.trunc(paise));
  } else {
    return showZero ? "₹0.00" : "₹0";
  }
  const sign = intPaise < 0n ? "-" : "";
  const absPaise = intPaise < 0n ? -intPaise : intPaise;
  const wholeRupees = absPaise / 100n;
  const remPaise = absPaise % 100n;
  const decimals =
    remPaise > 0n || showZero ? `.${remPaise.toString().padStart(2, "0")}` : "";
  return `${sign}₹${groupIndianDigits(wholeRupees.toString())}${decimals}`;
}

function resolveCompactUnit(
  abs: number,
  decimals: number,
  isHindi: boolean,
  separator: string
): { scaled: number; suffix: string } {
  const factor = 10 ** decimals;
  const roundTo = (v: number): number => Math.round(v * factor) / factor;

  if (abs >= 10_000_000 || roundTo(abs / 100_000) >= 100) {
    return { scaled: abs / 10_000_000, suffix: `${separator}${isHindi ? "करोड़" : "Cr"}` };
  }
  if (abs >= 100_000 || roundTo(abs / 1_000) >= 100) {
    return { scaled: abs / 100_000, suffix: `${separator}${isHindi ? "लाख" : "L"}` };
  }
  if (abs >= 1_000 || roundTo(abs) >= 1_000) {
    return { scaled: abs / 1_000, suffix: `${separator}${isHindi ? "हज़ार" : "K"}` };
  }
  return { scaled: abs, suffix: "" };
}

/**
 * Formats a rupee amount using compact Indian magnitudes (`Cr`, `L`, `K` in `en-IN`
 * or `करोड़`, `लाख`, `हज़ार` in `hi-IN`).
 */
export function formatInrCompact(rupees: number, options?: FormatInrCompactOptions): string {
  if (typeof rupees !== "number" || !Number.isFinite(rupees)) {
    return "₹0";
  }
  const isHindi = options?.locale === "hi-IN";
  const decimals =
    typeof options?.decimals === "number" && Number.isFinite(options.decimals)
      ? Math.min(6, Math.max(0, Math.trunc(options.decimals)))
      : 2;
  const separator = options?.space === false ? "" : " ";
  const { scaled, suffix } = resolveCompactUnit(Math.abs(rupees), decimals, isHindi, separator);

  const formatted = formatTrimmedNumber(scaled, decimals);
  const effectiveSign = rupees < 0 && formatted !== "0" ? "-" : "";
  return `${effectiveSign}₹${formatted}${suffix}`;
}

/**
 * Returns `true` when `mode` is cash (case-insensitive) and `amountPaise` strictly
 * exceeds `CASH_80G_LIMIT_PAISE` (`₹2,000`).
 */
export function isCashDonationOver80GCap(mode: string, amountPaise: number): boolean {
  if (typeof mode !== "string" || typeof amountPaise !== "number" || !Number.isFinite(amountPaise)) {
    return false;
  }
  return mode.trim().toLowerCase() === "cash" && amountPaise > CASH_80G_LIMIT_PAISE;
}

/**
 * Resolves the applicable Indian Income-tax Act statutory section label for `asOfDate` in IST.
 * On or after `2026-04-01` IST (Income-tax Act, 2025 commencement), returns `section2025`
 * referencing `section1961`; prior to `2026-04-01` IST (or on invalid input), returns `section1961`.
 */
export function resolveIncomeTaxActLabel(
  asOfDate: IstDateInput,
  section1961: string,
  section2025: string
): string {
  const istDate = todayIST(asOfDate);
  if (!istDate || istDate < ITA_2025_EFFECTIVE_IST) {
    return section1961;
  }
  if (section1961.trim().length > 0 && !section2025.includes(section1961)) {
    return `${section2025} (formerly ${section1961})`;
  }
  return section2025;
}
