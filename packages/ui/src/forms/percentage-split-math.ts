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

export function roundSplitPrecision(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/**
 * Computes exact rounded total, remaining budget, and over-limit state for split rows.
 */
export function computeSplitTotals(
  rows: ReadonlyArray<PercentageSplitRow>,
  maxTotal = 100,
  decimals = 2
): PercentageSplitTotals {
  const safeMax = Number.isFinite(maxTotal) && maxTotal > 0 ? maxTotal : 100;
  const rawSum = rows.reduce((sum, row) => {
    const val = row.percentage;
    return sum + (typeof val === "number" && Number.isFinite(val) && val > 0 ? val : 0);
  }, 0);
  const total = roundSplitPrecision(rawSum, decimals);
  const remaining = roundSplitPrecision(Math.max(0, safeMax - total), decimals);
  return { total, remaining, isOverLimit: total > safeMax };
}

/**
 * Proportionally scales positive percentage rows to sum cleanly to `targetTotal`
 * using the largest-remainder method so totals never drift due to floating-point rounding.
 */
export function normalizePercentageSplits(
  rows: ReadonlyArray<PercentageSplitRow>,
  targetTotal = 100,
  decimals = 0
): PercentageSplitRow[] {
  const safeTarget = Number.isFinite(targetTotal) && targetTotal > 0 ? targetTotal : 100;
  const safeDecimals = Math.min(2, Math.max(0, Math.floor(decimals)));
  const scale = 10 ** safeDecimals;
  const targetUnits = Math.round(safeTarget * scale);

  const rawValues = rows.map((row) =>
    typeof row.percentage === "number" && Number.isFinite(row.percentage) && row.percentage > 0
      ? row.percentage
      : 0
  );
  const sum = rawValues.reduce((acc, v) => acc + v, 0);
  if (sum <= 0) return rows.map((row) => ({ ...row }));

  const exactUnits = rawValues.map((val) => (val / sum) * targetUnits);
  const floors = exactUnits.map((u) => Math.floor(u));
  let remainder = targetUnits - floors.reduce((acc, f) => acc + f, 0);

  const ranked = exactUnits
    .map((u, idx) => ({ idx, frac: u - (floors.at(idx) ?? 0) }))
    .sort((a, b) => b.frac - a.frac || a.idx - b.idx);

  for (const item of ranked) {
    if (remainder <= 0) break;
    floors.splice(item.idx, 1, (floors.at(item.idx) ?? 0) + 1);
    remainder -= 1;
  }

  return rows.map((row, idx) => ({ ...row, percentage: (floors.at(idx) ?? 0) / scale }));
}

export function parsePercentageInput(raw: string, allowDecimals: boolean): number | null {
  const cleaned = allowDecimals ? raw.replace(/[^0-9.]/g, "") : raw.replace(/\D/g, "");
  if (!cleaned) return null;
  const firstDot = cleaned.indexOf(".");
  const normalized =
    allowDecimals && firstDot !== -1
      ? `${cleaned.slice(0, firstDot + 1)}${cleaned.slice(firstDot + 1).replace(/\./g, "").slice(0, 2)}`
      : cleaned;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

export function clampRowPercentage(
  rows: ReadonlyArray<PercentageSplitRow>,
  key: string,
  parsed: number,
  maxTotal: number,
  decimals: number
): number {
  const otherSum = rows.reduce((sum, r) => {
    if (r.key === key) return sum;
    const p = r.percentage;
    return sum + (typeof p === "number" && Number.isFinite(p) && p > 0 ? p : 0);
  }, 0);
  const maxAllowed = roundSplitPrecision(Math.max(0, maxTotal - otherSum), decimals);
  return Math.min(Math.max(0, parsed), maxAllowed);
}
