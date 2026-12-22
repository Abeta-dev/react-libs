export const DEFAULT_MAX_BACKOFF_MS = 30_000;
export const DEFAULT_MAX_TOMBSTONES = 500;
export const MAX_TIMER_DELAY_MS = 2_147_483_647;

export function normalizePositiveInt(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(1, Math.floor(value))
    : fallback;
}

export function normalizeNonNegativeMs(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

export function recordBoundedEpoch(
  map: Map<string, number>,
  key: string,
  epoch: number,
  maxSize: number
): void {
  if (map.has(key)) map.delete(key);
  map.set(key, epoch);
  while (map.size > maxSize) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

export interface EpochTombstoneCheck {
  clearEpoch: number;
  flightClearEpoch: number;
  tombstones: ReadonlyMap<string, number>;
  scopeClearEpochs: ReadonlyMap<string, number>;
  id: string;
  scope: string | undefined;
  flightEpoch: number;
}

/**
 * Checks whether an in-flight entry was discarded or scope-cleared *after* its flight began.
 * Strictly greater-than (`>`) ensures pre-existing tombstones from earlier operations never
 * match a newly arrived entry at `tombEpoch === flightEpoch`.
 */
export function isEpochTombstoned(check: EpochTombstoneCheck): boolean {
  if (check.clearEpoch !== check.flightClearEpoch) return true;
  const idTomb = check.tombstones.get(check.id);
  if (idTomb !== undefined && idTomb > check.flightEpoch) return true;
  if (check.scope !== undefined) {
    const scopeTomb = check.scopeClearEpochs.get(check.scope);
    if (scopeTomb !== undefined && scopeTomb > check.flightEpoch) return true;
  }
  return false;
}

export interface RetrySchedulableItem {
  status?: string | undefined;
  nextRetryAt?: number | undefined;
  scope?: string | undefined;
}

export function isPendingItemEligible(
  item: RetrySchedulableItem,
  scope: string | undefined,
  ignoreBackoff: boolean,
  currentNow: number
): boolean {
  if (scope !== undefined && item.scope !== scope) return false;
  if (item.status === "failed" || item.status === "sending") return false;
  return ignoreBackoff || item.nextRetryAt === undefined || item.nextRetryAt <= currentNow;
}

export function findEarliestPendingRetryAt(items: ReadonlyArray<RetrySchedulableItem>): number | null {
  let earliest: number | null = null;
  for (const item of items) {
    if (item.status === "failed" || item.status === "sending") continue;
    if (typeof item.nextRetryAt === "number" && Number.isFinite(item.nextRetryAt)) {
      if (earliest === null || item.nextRetryAt < earliest) earliest = item.nextRetryAt;
    }
  }
  return earliest;
}
