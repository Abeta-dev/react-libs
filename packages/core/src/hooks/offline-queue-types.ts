export type OfflineQueueItemStatus = "queued" | "sending" | "failed";

export interface BaseQueuedMutation {
  id: string;
  timestamp?: number | undefined;
  retryCount?: number | undefined;
  attempts?: number | undefined;
  status?: OfflineQueueItemStatus | undefined;
  lastError?: string | undefined;
  nextRetryAt?: number | undefined;
  scope?: string | undefined;
  dedupeKey?: string | undefined;
}

export type SyncOutcome =
  | boolean
  | "ok"
  | "retry"
  | "drop"
  | { status: "ok" }
  | { status: "retry"; error?: string | undefined }
  | { status: "drop"; reason?: string | undefined };

export interface OfflineQueueFlushResult {
  successCount: number;
  failedCount: number;
  retriedCount: number;
  droppedCount: number;
  skippedCount?: number | undefined;
  retainedFailedCount?: number | undefined;
}

export type OfflineQueueDropReason = "non_retryable" | "max_retries" | "max_items";
export type OfflineQueueFailureReason = "non_retryable" | "max_retries";

export interface UseOfflineQueueOptions<T extends BaseQueuedMutation> {
  dbName?: string | undefined;
  storeName?: string | undefined;
  syncHandler?: ((item: T) => Promise<SyncOutcome> | SyncOutcome) | undefined;
  maxRetries?: number | undefined;
  maxItems?: number | undefined;
  dedupeKey?: ((item: T) => string | undefined) | undefined;
  autoSyncOnOnline?: boolean | undefined;
  retainFailed?: boolean | undefined;
  baseBackoffMs?: number | undefined;
  maxBackoffMs?: number | undefined;
  scope?: string | undefined;
  maxTombstones?: number | undefined;
  now?: (() => number) | undefined;
  onStorageError?: ((error: Error) => void) | undefined;
  onItemDropped?: ((item: T, reason: OfflineQueueDropReason, detail?: string) => void) | undefined;
  onItemFailed?: ((item: T, reason: OfflineQueueFailureReason, detail?: string) => void) | undefined;
}

export interface OfflineQueueState<T extends BaseQueuedMutation> {
  isOnline: boolean;
  pendingCount: number;
  failedCount: number;
  isSyncing: boolean;
  queue: T[];
  storageError: Error | null;
  enqueue: (item: Omit<T, "timestamp" | "retryCount"> & Partial<BaseQueuedMutation>) => Promise<void>;
  remove: (id: string) => Promise<void>;
  retryItem: (id: string) => Promise<boolean>;
  discardItem: (id: string) => Promise<void>;
  clear: () => Promise<void>;
  clearScope: (scope: string) => Promise<void>;
  clearAll: () => Promise<void>;
  flushQueue: () => Promise<OfflineQueueFlushResult>;
  syncQueue?: (() => Promise<OfflineQueueFlushResult>) | undefined;
}
