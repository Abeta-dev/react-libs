/**
 * @file timeline-reconciler.ts — Generic monotonic-sequence timeline reconciler.
 *
 * Deduplicates historical pages, live stream frames, and optimistic local entries by
 * `id` and `clientId`, preserves monotonic `seq` ordering, and avoids redundant array
 * allocation when the reconciled output is unchanged.
 */

export interface TimelineEntry {
  /** Canonical entry ID (or temporary optimistic ID prior to server confirmation). */
  id: string;
  /** Monotonic sequence number used to order timeline entries. */
  seq: number;
  /** Optional client-generated idempotency key linking optimistic entries to server entries. */
  clientId?: string | undefined;
}

export interface ReconcileTimelineOptions<T extends TimelineEntry> {
  /**
   * Optional merge callback invoked whenever an incoming entry matches an existing entry
   * by `id` or `clientId`. Defaults to returning `incoming` while preserving `existing.clientId`
   * if `incoming.clientId` is omitted.
   */
  merge?: ((existing: T, incoming: T) => T) | undefined;
  /**
   * Optional equality predicate used to preserve existing object references and avoid
   * array churn on idempotent re-deliveries. Defaults to shallow own-property `Object.is` equality.
   */
  isEqual?: ((a: T, b: T) => boolean) | undefined;
  /**
   * Optional secondary tie-breaker when two distinct entries share the exact same `seq`.
   */
  compareTie?: ((a: T, b: T) => number) | undefined;
  /** Sequence sort direction: `"asc"` (default) or `"desc"`. */
  order?: "asc" | "desc" | undefined;
}

function shallowOwnEqual<T extends object>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    const descB = Object.getOwnPropertyDescriptor(b, key);
    if (!descB || !descB.enumerable) return false;
    const descA = Object.getOwnPropertyDescriptor(a, key);
    if (!Object.is(descA?.value, descB.value)) return false;
  }
  return true;
}

function defaultMergeEntry<T extends TimelineEntry>(existing: T, incoming: T): T {
  if (!incoming.clientId && existing.clientId) {
    return { ...incoming, clientId: existing.clientId };
  }
  return incoming;
}

function compareSeq(a: number, b: number, desc: boolean): number {
  const aFinite = Number.isFinite(a);
  const bFinite = Number.isFinite(b);
  if (aFinite && bFinite) {
    if (a === b) return 0;
    const diff = a < b ? -1 : 1;
    return desc ? -diff : diff;
  }
  if (!aFinite && !bFinite) return 0;
  return aFinite ? -1 : 1;
}

function isSameReferenceSequence<T>(prev: readonly T[], next: readonly T[]): boolean {
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i += 1) {
    if (!Object.is(prev.at(i), next.at(i))) return false;
  }
  return true;
}

function pruneReplacedEntryKeys<T extends TimelineEntry>(
  prev: T | undefined,
  resolved: T,
  byId: Map<string, T>,
  byClientId: Map<string, string>
): void {
  if (prev === undefined) return;
  if (prev.id !== resolved.id) {
    byId.delete(prev.id);
  }
  if (prev.clientId && prev.clientId !== resolved.clientId && byClientId.get(prev.clientId) === prev.id) {
    byClientId.delete(prev.clientId);
  }
}

function upsertEntry<T extends TimelineEntry>(
  entry: T,
  byId: Map<string, T>,
  byClientId: Map<string, string>,
  mergeFn: (existing: T, incoming: T) => T,
  equalFn: (a: T, b: T) => boolean
): void {
  let prev = byId.get(entry.id);
  const clientKey = entry.clientId;

  if (clientKey) {
    const mappedId = byClientId.get(clientKey);
    if (mappedId !== undefined && mappedId !== entry.id) {
      prev ??= byId.get(mappedId);
      byId.delete(mappedId);
    }
  }

  let resolved: T;
  if (prev === undefined) {
    resolved = entry;
  } else {
    const candidate = mergeFn(prev, entry);
    resolved = equalFn(prev, candidate) ? prev : candidate;
  }

  pruneReplacedEntryKeys(prev, resolved, byId, byClientId);
  byId.set(resolved.id, resolved);
  if (resolved.clientId) {
    byClientId.set(resolved.clientId, resolved.id);
  }
}

/**
 * Reconciles `existing` and `incoming` timeline entries into a deduplicated,
 * monotonic-`seq` sorted array.
 *
 * Matches entries by canonical `id` or optimistic `clientId`, replacing optimistic
 * placeholders in place when server-confirmed frames arrive. Returns the original
 * `existing` reference unchanged when reconciliation produces no net changes.
 */
export function reconcileTimeline<T extends TimelineEntry>(
  existing: readonly T[],
  incoming: readonly T[],
  options?: ReconcileTimelineOptions<T>
): T[] {
  const mergeFn = options?.merge ?? defaultMergeEntry;
  const equalFn = options?.isEqual ?? shallowOwnEqual;
  const desc = options?.order === "desc";
  const compareTie = options?.compareTie;

  const byId = new Map<string, T>();
  const byClientId = new Map<string, string>();

  for (const item of existing) {
    upsertEntry(item, byId, byClientId, mergeFn, equalFn);
  }
  for (const item of incoming) {
    upsertEntry(item, byId, byClientId, mergeFn, equalFn);
  }

  const next = Array.from(byId.values());
  next.sort((a, b) => {
    const seqCmp = compareSeq(a.seq, b.seq, desc);
    if (seqCmp !== 0) return seqCmp;
    return compareTie ? compareTie(a, b) : 0;
  });

  if (isSameReferenceSequence(existing, next)) {
    return existing as T[];
  }
  return next;
}
