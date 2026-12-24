import type { AnalyticsAdapter, AnalyticsEvent } from "./types";

export interface AnalyticsQueueOptions {
  adapters: AnalyticsAdapter[];
  batchSize?: number | undefined;
  flushIntervalMs?: number | undefined;
  maxOfflineQueue?: number | undefined;
  maxMemoryQueue?: number | undefined;
  storagePrefix?: string | undefined;
  /** Optional consent/flush gate evaluated before persisting or dispatching events (default: `() => true`). */
  canFlush?: (() => boolean) | undefined;
  onError?: ((err: unknown) => void) | undefined;
}

function resolvePositiveInt(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 1
    ? Math.floor(value)
    : fallback;
}

export class AnalyticsQueue {
  private adapters: AnalyticsAdapter[];
  private batchSize: number;
  private flushIntervalMs: number;
  private maxOfflineQueue: number;
  private maxMemoryQueue: number;
  private storageKey: string;
  private canFlush: () => boolean;
  private onError?: ((err: unknown) => void) | undefined;

  private memoryQueue: AnalyticsEvent[] = [];
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private isFlushing = false;

  constructor(options: AnalyticsQueueOptions) {
    this.adapters = options.adapters;
    this.batchSize = resolvePositiveInt(options.batchSize, 10);
    this.flushIntervalMs =
      typeof options.flushIntervalMs === "number" && Number.isFinite(options.flushIntervalMs)
        ? options.flushIntervalMs
        : 5000;
    this.maxOfflineQueue = resolvePositiveInt(options.maxOfflineQueue, 1000);
    this.maxMemoryQueue = resolvePositiveInt(options.maxMemoryQueue, this.maxOfflineQueue);
    this.storageKey = `${options.storagePrefix ?? "va_analytics"}_offline_queue`;
    this.canFlush = options.canFlush ?? (() => true);
    this.onError = options.onError;

    this.startPeriodicFlush();
    this.registerLifecycleListeners();
  }

  private startPeriodicFlush(): void {
    if (typeof window === "undefined" || this.flushIntervalMs <= 0) return;
    this.flushTimer = setInterval(() => {
      this.flush().catch((err) => this.onError?.(err));
    }, this.flushIntervalMs);
  }

  private handleOnline = (): void => {
    this.flush().catch((err) => this.onError?.(err));
  };

  private handleUnload = (): void => {
    this.persistMemoryQueueToStorage();
  };

  private handleVisibilityChange = (): void => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      this.flush().catch((err) => this.onError?.(err));
    }
  };

  private registerLifecycleListeners(): void {
    if (typeof window === "undefined") return;

    window.addEventListener("online", this.handleOnline);
    window.addEventListener("pagehide", this.handleUnload);
    window.addEventListener("beforeunload", this.handleUnload);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.handleVisibilityChange);
    }
  }

  public enqueue(event: AnalyticsEvent): void {
    if (!this.canFlush()) return;
    if (this.memoryQueue.length >= this.maxMemoryQueue) {
      this.memoryQueue.shift();
      const overflowErr = new Error(
        `AnalyticsQueue memory cap (${this.maxMemoryQueue}) reached; dropped oldest event.`
      );
      if (this.onError) {
        this.onError(overflowErr);
      } else if (typeof console !== "undefined" && typeof console.warn === "function") {
        console.warn(`[AnalyticsQueue] ${overflowErr.message}`);
      }
    }
    this.memoryQueue.push(event);

    if (this.memoryQueue.length >= this.batchSize) {
      this.flush().catch((err) => this.onError?.(err));
    }
  }

  private readStorageQueue(): AnalyticsEvent[] {
    if (typeof window === "undefined" || !window.localStorage) return [];
    try {
      const raw = window.localStorage.getItem(this.storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private writeStorageQueue(events: AnalyticsEvent[]): void {
    if (typeof window === "undefined" || !window.localStorage) return;
    try {
      // FIFO eviction to adhere to maxOfflineQueue limit
      const trimmed = events.slice(-this.maxOfflineQueue);
      window.localStorage.setItem(this.storageKey, JSON.stringify(trimmed));
    } catch {
      // Quota exceeded or private mode
    }
  }

  private clearStorageQueue(): void {
    if (typeof window === "undefined" || !window.localStorage) return;
    try {
      window.localStorage.removeItem(this.storageKey);
    } catch {
      // Safe swallow
    }
  }

  private persistMemoryQueueToStorage(): void {
    if (!this.canFlush() || this.memoryQueue.length === 0) return;
    const existing = this.readStorageQueue();
    const combined = [...existing, ...this.memoryQueue];
    this.memoryQueue = [];
    this.writeStorageQueue(combined);
  }

  public clear(): void {
    this.memoryQueue = [];
    this.clearStorageQueue();
  }

  private pendingFlushPromise: Promise<void> | null = null;

  public async flush(): Promise<void> {
    if (!this.canFlush()) return;
    if (this.isFlushing) {
      return this.pendingFlushPromise ?? Promise.resolve();
    }
    this.isFlushing = true;
    this.pendingFlushPromise = this.executeDrainLoop();
    try {
      await this.pendingFlushPromise;
    } finally {
      this.isFlushing = false;
      this.pendingFlushPromise = null;
    }
  }

  private async dispatchToAdapters(
    events: AnalyticsEvent[],
    activeAdapters: readonly AnalyticsAdapter[]
  ): Promise<number> {
    let failedCount = 0;
    await Promise.all(
      activeAdapters.map(async (adapter) => {
        try {
          if (typeof adapter.trackBatch === "function") {
            await adapter.trackBatch(events);
          } else {
            await Promise.all(events.map((e) => adapter.track(e)));
          }
        } catch (err) {
          failedCount += 1;
          this.onError?.(err);
        }
      })
    );
    return failedCount;
  }

  private async executeDrainLoop(): Promise<void> {
    while (
      this.canFlush() &&
      this.adapters.length > 0 &&
      (this.memoryQueue.length > 0 || this.readStorageQueue().length > 0)
    ) {
      const storedEvents = this.readStorageQueue();
      const eventsToFlush = [...storedEvents, ...this.memoryQueue];
      this.memoryQueue = [];
      this.clearStorageQueue();

      if (!this.canFlush() || eventsToFlush.length === 0) {
        return;
      }

      const isOnline = typeof navigator === "undefined" || navigator.onLine !== false;
      if (!isOnline) {
        if (this.canFlush()) {
          this.writeStorageQueue(eventsToFlush);
        }
        return;
      }

      const activeAdapters = [...this.adapters];
      const failedCount = await this.dispatchToAdapters(eventsToFlush, activeAdapters);

      if (failedCount === activeAdapters.length && activeAdapters.length > 0) {
        if (this.canFlush()) {
          this.writeStorageQueue(eventsToFlush);
        }
        return;
      }
    }
  }

  public getPendingCount(): number {
    return this.memoryQueue.length + this.readStorageQueue().length;
  }

  public destroy(): void {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.handleOnline);
      window.removeEventListener("pagehide", this.handleUnload);
      window.removeEventListener("beforeunload", this.handleUnload);
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    }
    this.persistMemoryQueueToStorage();
  }
}
