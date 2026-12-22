export interface PercentageSplitRow {
  /** Stable unique identifier for the allocation entry (e.g., region code or channel key). */
  key: string;
  /** Optional display label override if `key` is not present in `options`. */
  label?: string | undefined;
  /** Numeric percentage allocation (`0`–`maxTotal`), or `null` when left blank. */
  percentage: number | null;
}

export interface PercentageSplitTotals {
  total: number;
  remaining: number;
  isOverLimit: boolean;
}

const MAX_DECIMALS = 2;
const MAX_SAFE_PERCENTAGE = 1_000_000;
const BIG_WEIGHT_SCALE = 1_000_000n;
const LARGE_WEIGHT_GRID = 1_000_000_000_000;

function clampDecimals(decimals: number): number {
  if (!Number.isFinite(decimals)) return 0;
  return Math.min(MAX_DECIMALS, Math.max(0, Math.floor(decimals)));
}

function toExactScaledUnits(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return 0;
  const safeDecimals = clampDecimals(decimals);
  const scale = 10 ** safeDecimals;
  const scaled = value * scale;
  if (!Number.isFinite(scaled)) return 0;
  if (safeDecimals === 0) return Math.round(value);
  const shifted = Math.abs(value) < 1e12 ? Number(`${value}e${safeDecimals}`) : scaled;
  return Math.round(Number.isFinite(shifted) ? shifted : scaled);
}

/**
 * Rounds a numeric percentage value cleanly to `decimals` fractional digits (clamped to `0`–`2`)
 * using decimal-shifted integer scaling to avoid binary float ULP drift.
 */
export function roundSplitPrecision(value: number, decimals: number): number {
  const safeDecimals = clampDecimals(decimals);
  const scale = 10 ** safeDecimals;
  return toExactScaledUnits(value, safeDecimals) / scale;
}

/**
 * Computes exact scaled-integer total, remaining budget, and over-limit state for split rows
 * with zero IEEE-754 floating-point drift.
 */
export function computeSplitTotals(
  rows: ReadonlyArray<PercentageSplitRow>,
  maxTotal = 100,
  decimals = 2
): PercentageSplitTotals {
  const safeDecimals = clampDecimals(decimals);
  const scale = 10 ** safeDecimals;
  const safeMax = Number.isFinite(maxTotal) && maxTotal > 0 ? maxTotal : 100;
  const maxUnits = toExactScaledUnits(safeMax, safeDecimals);

  let totalUnits = 0;
  for (const row of rows) {
    const val = row.percentage;
    if (typeof val === "number" && Number.isFinite(val) && val > 0) {
      totalUnits += toExactScaledUnits(val, safeDecimals);
    }
  }

  const remainingUnits = Math.max(0, maxUnits - totalUnits);
  return {
    total: totalUnits / scale,
    remaining: remainingUnits / scale,
    isOverLimit: totalUnits > maxUnits,
  };
}

function toBigIntWeights(rawValues: ReadonlyArray<number>): bigint[] {
  let maxVal = 0;
  let minPos = Number.POSITIVE_INFINITY;
  for (const val of rawValues) {
    if (val > maxVal) maxVal = val;
    if (val > 0 && val < minPos) minPos = val;
  }
  if (maxVal <= 0) return rawValues.map(() => 0n);

  const useDirectScale = maxVal <= 1e9 && minPos >= 1e-4;
  return rawValues.map((val) => {
    if (val <= 0) return 0n;
    if (useDirectScale) {
      const scaled = Number(`${val}e6`);
      const rounded = Math.round(Number.isFinite(scaled) ? scaled : val * Number(BIG_WEIGHT_SCALE));
      return BigInt(Math.max(1, rounded));
    }
    const normalized = Math.round((val / maxVal) * LARGE_WEIGHT_GRID);
    return BigInt(Math.max(1, normalized));
  });
}

/**
 * Proportionally scales positive percentage rows to sum cleanly to `targetTotal`
 * using an exact `BigInt` largest-remainder (Hamilton) method so totals are strictly
 * conserved without floating-point drift or overflow anomalies.
 */
export function normalizePercentageSplits(
  rows: ReadonlyArray<PercentageSplitRow>,
  targetTotal = 100,
  decimals = 0
): PercentageSplitRow[] {
  const safeTarget = Number.isFinite(targetTotal) && targetTotal > 0 ? targetTotal : 100;
  const safeDecimals = clampDecimals(decimals);
  const scale = 10 ** safeDecimals;
  const targetUnits = BigInt(toExactScaledUnits(safeTarget, safeDecimals));

  const rawValues = rows.map((row) =>
    typeof row.percentage === "number" && Number.isFinite(row.percentage) && row.percentage > 0
      ? row.percentage
      : 0
  );
  const weights = toBigIntWeights(rawValues);
  const totalWeight = weights.reduce((acc, w) => acc + w, 0n);
  if (totalWeight <= 0n) return rows.map((row) => ({ ...row }));

  const floors: bigint[] = [];
  const eligible: Array<{ idx: number; rem: bigint }> = [];
  let floorSum = 0n;

  for (let idx = 0; idx < weights.length; idx += 1) {
    const weight = weights.at(idx) ?? 0n;
    if (weight <= 0n) {
      floors.push(0n);
      continue;
    }
    const numerator = weight * targetUnits;
    const floor = numerator / totalWeight;
    const rem = numerator % totalWeight;
    floors.push(floor);
    floorSum += floor;
    eligible.push({ idx, rem });
  }

  let remainder = targetUnits - floorSum;
  eligible.sort((a, b) => {
    if (b.rem > a.rem) return 1;
    if (b.rem < a.rem) return -1;
    return a.idx - b.idx;
  });

  for (const item of eligible) {
    if (remainder <= 0n) break;
    floors.splice(item.idx, 1, (floors.at(item.idx) ?? 0n) + 1n);
    remainder -= 1n;
  }

  return rows.map((row, idx) => ({ ...row, percentage: Number(floors.at(idx) ?? 0n) / scale }));
}

/**
 * Sanitizes raw user text for controlled percentage draft display while preserving
 * in-progress decimal typing (e.g. `"12."`, `"12.0"`). Clamps negative inputs to `"0"`.
 */
export function sanitizePercentageDraft(raw: string, allowDecimals: boolean): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const isNegative = trimmed.startsWith("-");
  const cleaned = allowDecimals ? trimmed.replace(/[^0-9.]/g, "") : trimmed.replace(/\D/g, "");
  if (!cleaned) return "";
  if (isNegative) return "0";
  const firstDot = cleaned.indexOf(".");
  if (allowDecimals && firstDot !== -1) {
    return `${cleaned.slice(0, firstDot + 1)}${cleaned.slice(firstDot + 1).replace(/\./g, "").slice(0, MAX_DECIMALS)}`;
  }
  return cleaned;
}

export function parsePercentageInput(raw: string, allowDecimals: boolean): number | null {
  const sanitized = sanitizePercentageDraft(raw, allowDecimals);
  if (!sanitized || sanitized === ".") return null;
  const parsed = Number(sanitized);
  if (!Number.isFinite(parsed)) return MAX_SAFE_PERCENTAGE;
  return Math.min(Math.max(0, parsed), MAX_SAFE_PERCENTAGE);
}

export function clampRowPercentage(
  rows: ReadonlyArray<PercentageSplitRow>,
  key: string,
  parsed: number,
  maxTotal: number,
  decimals: number
): number {
  const safeDecimals = clampDecimals(decimals);
  const scale = 10 ** safeDecimals;
  const safeMax = Number.isFinite(maxTotal) && maxTotal > 0 ? maxTotal : 100;
  const maxUnits = toExactScaledUnits(safeMax, safeDecimals);

  let otherUnits = 0;
  for (const r of rows) {
    if (r.key === key) continue;
    const p = r.percentage;
    if (typeof p === "number" && Number.isFinite(p) && p > 0) {
      otherUnits += toExactScaledUnits(p, safeDecimals);
    }
  }

  const maxAllowedUnits = Math.max(0, maxUnits - otherUnits);
  const parsedUnits = Math.max(0, toExactScaledUnits(parsed, safeDecimals));
  return Math.min(parsedUnits, maxAllowedUnits) / scale;
}
