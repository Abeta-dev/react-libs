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

interface BlobRegistryState<T extends Blob> {
  maxEntries: number;
  maxTotalBytes: number | undefined;
  onEvict: ((id: string, blob: T, reason: EphemeralBlobEvictionReason) => void) | undefined;
  entries: Map<string, StoredBlobRecord<T>>;
  currentBytes: number;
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

function evictOldestBlob<T extends Blob>(
  state: BlobRegistryState<T>,
  reason: EphemeralBlobEvictionReason,
  collected: PendingEviction<T>[]
): boolean {
  const oldestKey = state.entries.keys().next().value;
  if (oldestKey === undefined) return false;
  const oldest = state.entries.get(oldestKey);
  state.entries.delete(oldestKey);
  if (oldest) {
    state.currentBytes = Math.max(0, state.currentBytes - oldest.byteSize);
    collected.push({ id: oldestKey, blob: oldest.blob, reason });
  }
  return true;
}

function dispatchBlobEvictions<T extends Blob>(
  onEvict: ((id: string, blob: T, reason: EphemeralBlobEvictionReason) => void) | undefined,
  evicted: ReadonlyArray<PendingEviction<T>>
): void {
  if (!onEvict || evicted.length === 0) return;
  for (const item of evicted) {
    try {
      onEvict(item.id, item.blob, item.reason);
    } catch {
      // Isolate individual eviction callback failures so remaining entries still get notified.
    }
  }
}

function putBlobEntry<T extends Blob>(state: BlobRegistryState<T>, id: string, blob: T): boolean {
  if (typeof id !== "string" || id.length === 0) return false;
  const byteSize = extractValidByteSize(blob);
  if (byteSize === null) return false;
  if (state.maxTotalBytes !== undefined && byteSize > state.maxTotalBytes) return false;

  const existing = state.entries.get(id);
  if (existing) {
    state.entries.delete(id);
    state.currentBytes = Math.max(0, state.currentBytes - existing.byteSize);
  }

  const evicted: PendingEviction<T>[] = [];
  while (state.entries.size >= state.maxEntries) {
    if (!evictOldestBlob(state, "max_entries", evicted)) break;
  }
  while (
    state.maxTotalBytes !== undefined &&
    state.currentBytes + byteSize > state.maxTotalBytes &&
    state.entries.size > 0
  ) {
    if (!evictOldestBlob(state, "max_total_bytes", evicted)) break;
  }

  state.entries.set(id, { blob, byteSize });
  state.currentBytes += byteSize;
  dispatchBlobEvictions(state.onEvict, evicted);
  return true;
}

function deleteBlobEntry<T extends Blob>(state: BlobRegistryState<T>, id: string): boolean {
  const existing = state.entries.get(id);
  if (!existing) return false;
  state.entries.delete(id);
  state.currentBytes = Math.max(0, state.currentBytes - existing.byteSize);
  return true;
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
  const state: BlobRegistryState<T> = {
    maxEntries: normalizeMaxEntries(options.maxEntries),
    maxTotalBytes: normalizeMaxTotalBytes(options.maxTotalBytes),
    onEvict: options.onEvict,
    entries: new Map<string, StoredBlobRecord<T>>(),
    currentBytes: 0,
  };

  return {
    put: (id: string, blob: T) => putBlobEntry(state, id, blob),
    get: (id: string) => state.entries.get(id)?.blob,
    has: (id: string) => state.entries.has(id),
    delete: (id: string) => deleteBlobEntry(state, id),
    clear: () => {
      state.entries.clear();
      state.currentBytes = 0;
    },
    size: () => state.entries.size,
    totalBytes: () => state.currentBytes,
    keys: () => Array.from(state.entries.keys()),
  };
}
