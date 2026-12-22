export type EphemeralBlobEvictionReason = "max_entries" | "max_total_bytes";

export interface EphemeralBlobRegistryOptions<T extends Blob = Blob> {
  /** Maximum number of entries retained in memory (default: 50). Oldest entries are evicted FIFO when exceeded. */
  maxEntries?: number | undefined;
  /**
   * Optional maximum aggregate byte budget across all stored entries.
   * Oldest entries are evicted FIFO until the incoming blob fits.
   * A single blob larger than `maxTotalBytes` is rejected (`put` returns `false`) without evicting existing entries.
   */
  maxTotalBytes?: number | undefined;
  /** Optional callback invoked after an entry is evicted due to `maxEntries` or `maxTotalBytes`. */
  onEvict?: ((id: string, blob: T, reason: EphemeralBlobEvictionReason) => void) | undefined;
}

export interface EphemeralBlobRegistry<T extends Blob = Blob> {
  /** Stores or replaces a `File`/`Blob` keyed by queue item ID. Returns `true` if stored, `false` if rejected. */
  put: (id: string, blob: T) => boolean;
  /** Retrieves the stored `File`/`Blob` for `id`, or `undefined` if missing or evicted. */
  get: (id: string) => T | undefined;
  /** Returns `true` when an entry is stored for `id`. */
  has: (id: string) => boolean;
  /** Deletes the entry for `id` if present. Returns `true` if an entry was removed. */
  delete: (id: string) => boolean;
  /** Removes all entries and resets total byte tracking to `0`. */
  clear: () => void;
  /** Returns the current number of stored entries. */
  size: () => number;
  /** Returns the current aggregate byte size of all stored entries. */
  totalBytes: () => number;
  /** Returns a snapshot of stored entry IDs in oldest-to-newest order. */
  keys: () => string[];
}

interface StoredBlobRecord<T extends Blob> {
  blob: T;
  byteSize: number;
}

interface PendingEviction<T extends Blob> {
  id: string;
  blob: T;
  reason: EphemeralBlobEvictionReason;
}

function normalizeMaxEntries(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 50;
  }
  return Math.max(1, Math.floor(value));
}

function normalizeMaxTotalBytes(value: number | undefined): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return undefined;
  }
  return Math.max(0, Math.floor(value));
}

function extractValidByteSize(blob: unknown): number | null {
  if (!blob || typeof blob !== "object") {
    return null;
  }
  const rawSize = (blob as { size?: unknown }).size;
  if (typeof rawSize !== "number" || !Number.isFinite(rawSize) || rawSize < 0) {
    return null;
  }
  return Math.floor(rawSize);
}

/**
 * Creates a bounded, session-only in-memory registry for non-serializable `File`/`Blob`
 * attachments keyed by offline queue item ID.
 *
 * Designed to pair with `localStorage`/`IndexedDB`-backed offline queues so binary uploads
 * can be retried within the active tab session without failing JSON serialization or growing
 * memory without bound.
 */
export function createEphemeralBlobRegistry<T extends Blob = Blob>(
  options: EphemeralBlobRegistryOptions<T> = {}
): EphemeralBlobRegistry<T> {
  const maxEntries = normalizeMaxEntries(options.maxEntries);
  const maxTotalBytes = normalizeMaxTotalBytes(options.maxTotalBytes);
  const onEvict = options.onEvict;

  const entries = new Map<string, StoredBlobRecord<T>>();
  let currentBytes = 0;

  const evictOldest = (
    reason: EphemeralBlobEvictionReason,
    collected: PendingEviction<T>[]
  ): boolean => {
    const oldestKey = entries.keys().next().value;
    if (oldestKey === undefined) {
      return false;
    }
    const oldest = entries.get(oldestKey);
    entries.delete(oldestKey);
    if (oldest) {
      currentBytes = Math.max(0, currentBytes - oldest.byteSize);
      collected.push({ id: oldestKey, blob: oldest.blob, reason });
    }
    return true;
  };

  const put = (id: string, blob: T): boolean => {
    if (typeof id !== "string" || id.length === 0) {
      return false;
    }
    const byteSize = extractValidByteSize(blob);
    if (byteSize === null) {
      return false;
    }
    if (maxTotalBytes !== undefined && byteSize > maxTotalBytes) {
      return false;
    }

    const existing = entries.get(id);
    if (existing) {
      entries.delete(id);
      currentBytes = Math.max(0, currentBytes - existing.byteSize);
    }

    const evicted: PendingEviction<T>[] = [];
    while (entries.size >= maxEntries) {
      if (!evictOldest("max_entries", evicted)) break;
    }
    while (
      maxTotalBytes !== undefined &&
      currentBytes + byteSize > maxTotalBytes &&
      entries.size > 0
    ) {
      if (!evictOldest("max_total_bytes", evicted)) break;
    }

    entries.set(id, { blob, byteSize });
    currentBytes += byteSize;

    if (onEvict) {
      for (const item of evicted) {
        onEvict(item.id, item.blob, item.reason);
      }
    }
    return true;
  };

  const get = (id: string): T | undefined => entries.get(id)?.blob;

  const has = (id: string): boolean => entries.has(id);

  const remove = (id: string): boolean => {
    const existing = entries.get(id);
    if (!existing) {
      return false;
    }
    entries.delete(id);
    currentBytes = Math.max(0, currentBytes - existing.byteSize);
    return true;
  };

  const clear = (): void => {
    entries.clear();
    currentBytes = 0;
  };

  return {
    put,
    get,
    has,
    delete: remove,
    clear,
    size: () => entries.size,
    totalBytes: () => currentBytes,
    keys: () => Array.from(entries.keys()),
  };
}
