export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export type OfflineRetryDecision = "ok" | "retry" | "drop";

/**
 * Explicit outcome returned by a flush processor:
 * - `'ok'` / `true` / `{ status: 'ok' }`: succeeded — remove from queue.
 * - `'drop'` / `{ status: 'drop', reason? }`: non-retryable failure (e.g. HTTP 4xx) — remove immediately, or transition to `status: 'failed'` when `retainFailed: true`.
 * - `'retry'` / `false` / `{ status: 'retry', error? }`: transient failure (e.g. HTTP 5xx / network) — keep and increment `attempts` until `maxAttempts` (then remove, or transition to `status: 'failed'` when `retainFailed: true`).
 */
export type OfflineRetryOutcome =
  | "ok"
  | "retry"
  | "drop"
  | boolean
  | { status: "ok" }
  | { status: "retry"; error?: string | undefined }
  | { status: "drop"; reason?: string | undefined };

export const DEFAULT_MAX_BACKOFF_MS = 30_000;
export const DEFAULT_MAX_TOMBSTONES = 500;
export const MAX_TIMER_DELAY_MS = 2_147_483_647;
const MAX_BACKOFF_EXPONENT = 53;

export function normalizeError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err));
}

function extractNumericStatus(err: unknown): number | null {
  if (!err || typeof err !== "object") return null;
  const status = (err as { status?: unknown }).status;
  return typeof status === "number" && Number.isFinite(status) ? status : null;
}

/**
 * Standard HTTP status retry classification:
 * - 2xx -> `'ok'`
 * - 408 (Request Timeout), 429 (Too Many Requests), 5xx, 0 (offline/network) -> `'retry'`
 * - Other 4xx client errors (400, 401, 403, 404, 409, 422, etc.) -> `'drop'`
 */
export function classifyHttpRetryStatus(status: number): OfflineRetryDecision {
  if (status >= 200 && status < 300) return "ok";
  if (status === 0 || status === 408 || status === 429 || status >= 500) return "retry";
  if (status >= 400 && status < 500) return "drop";
  return "retry";
}

/**
 * Computes capped exponential backoff in milliseconds:
 * `min(maxBackoffMs, baseBackoffMs * 2^attempts)`, clamped to finite safe integers.
 */
export function computeOfflineBackoffMs(
  attempts: number,
  baseBackoffMs: number,
  maxBackoffMs: number
): number {
  if (!Number.isFinite(baseBackoffMs) || baseBackoffMs <= 0) return 0;
  const safeAttempts = Number.isFinite(attempts) ? Math.max(0, Math.floor(attempts)) : 0;
  const safeMax =
    Number.isFinite(maxBackoffMs) && maxBackoffMs >= 0 ? maxBackoffMs : Number.MAX_SAFE_INTEGER;
  const raw = baseBackoffMs * Math.pow(2, Math.min(safeAttempts, MAX_BACKOFF_EXPONENT));
  const finiteRaw = Number.isFinite(raw) ? raw : Number.MAX_SAFE_INTEGER;
  return Math.min(safeMax, finiteRaw);
}

export function normalizeOfflineOutcome(outcome: OfflineRetryOutcome): {
  status: OfflineRetryDecision;
  detail?: string | undefined;
} {
  if (outcome === true || outcome === "ok") return { status: "ok" };
  if (outcome === false || outcome === "retry") return { status: "retry" };
  if (outcome === "drop") return { status: "drop" };
  if (outcome.status === "ok") return { status: "ok" };
  if (outcome.status === "drop") return { status: "drop", detail: outcome.reason };
  return { status: "retry", detail: outcome.error };
}

export function classifyThrownOfflineError(
  err: unknown,
  classifyStatus: (status: number) => OfflineRetryDecision = classifyHttpRetryStatus
): { status: "retry" | "drop"; detail: string } {
  const detail = normalizeError(err).message;
  const httpStatus = extractNumericStatus(err);
  const decision = httpStatus !== null ? classifyStatus(httpStatus) : "retry";
  return { status: decision === "drop" ? "drop" : "retry", detail };
}

export function resolveQueueStorage(explicit: StorageLike | null | undefined): StorageLike | null {
  if (explicit !== undefined) return explicit;
  try {
    const candidate = globalThis.localStorage;
    return candidate && typeof candidate.getItem === "function" && typeof candidate.setItem === "function"
      ? candidate
      : null;
  } catch {
    return null;
  }
}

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
