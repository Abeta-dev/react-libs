export type RuntimeErrorKind =
  | "runtime"
  | "unhandled_rejection"
  | "api_error"
  | "main_thread_freeze";

export interface RuntimeErrorEvent {
  kind: RuntimeErrorKind;
  message: string;
  fingerprint: string;
  count: number;
  timestamp: string;
  stack?: string | undefined;
  source?: string | undefined;
  line?: number | undefined;
  column?: number | undefined;
  status?: number | undefined;
  url?: string | undefined;
  method?: string | undefined;
  freezeDurationMs?: number | undefined;
  metadata?: Record<string, unknown> | undefined;
}

export interface ApiErrorInput {
  url: string;
  status: number;
  method?: string | undefined;
  message?: string | undefined;
  metadata?: Record<string, unknown> | undefined;
}

export interface RuntimeErrorWatchdogConfig {
  /** Destination HTTP endpoint receiving batched JSON error payloads. */
  endpoint: string;
  /** Optional static headers included with `fetch` requests. */
  headers?: Record<string, string> | undefined;
  /** Optional Fetch API credentials mode. */
  credentials?: RequestCredentials | undefined;
  /** Deduplication window in ms for identical error fingerprints (default: 5000). */
  throttleWindowMs?: number | undefined;
  /** Automatic flush interval in ms while running (default: 5000). */
  flushIntervalMs?: number | undefined;
  /** Queue length threshold triggering an immediate flush (default: 10). */
  batchSize?: number | undefined;
  /** Maximum queued events retained in memory before dropping oldest (default: 50). */
  maxQueueSize?: number | undefined;
  /** Enable main-thread freeze detection via heartbeat drift (default: false). */
  detectFreeze?: boolean | undefined;
  /** Drift threshold in ms before reporting a main-thread freeze (default: 1500). */
  freezeThresholdMs?: number | undefined;
  /** Heartbeat interval in ms when `detectFreeze` is enabled (default: 500). */
  heartbeatIntervalMs?: number | undefined;
  /** Transport selection: `'auto'` uses `fetch` normally and `sendBeacon` on unload, `'beacon'` prefers `sendBeacon`, `'fetch'` forces `fetch`. */
  transport?: "auto" | "fetch" | "beacon" | undefined;
  /** Global metadata attached to every captured event. */
  metadata?: Record<string, unknown> | undefined;
  /** Callback invoked if transport delivery fails. */
  onError?: ((error: unknown) => void) | undefined;
}

export interface RuntimeErrorWatchdog {
  start: () => void;
  stop: () => void;
  recordApiError: (input: ApiErrorInput) => void;
  captureError: (error: unknown, metadata?: Record<string, unknown>) => void;
  flush: (options?: { useBeacon?: boolean | undefined }) => Promise<boolean>;
  getPendingCount: () => number;
  isRunning: () => boolean;
}

interface ThrottleRecord {
  lastEmittedAt: number;
  suppressedCount: number;
}

function buildFingerprint(parts: Array<string | number | undefined>): string {
  return parts
    .map((p) => (p === undefined ? "" : String(p)))
    .join("|");
}

function extractErrorDetails(error: unknown): { message: string; stack?: string | undefined } {
  if (error instanceof Error) {
    return {
      message: error.message || error.name || "Unknown error",
      stack: error.stack,
    };
  }
  if (typeof error === "string") {
    return { message: error };
  }
  try {
    return { message: JSON.stringify(error) };
  } catch {
    return { message: String(error) };
  }
}

export function createRuntimeErrorWatchdog(
  config: RuntimeErrorWatchdogConfig
): RuntimeErrorWatchdog {
  const throttleWindowMs = config.throttleWindowMs ?? 5000;
  const flushIntervalMs = config.flushIntervalMs ?? 5000;
  const batchSize = Math.max(1, config.batchSize ?? 10);
  const maxQueueSize = Math.max(1, config.maxQueueSize ?? 50);
  const detectFreeze = config.detectFreeze ?? false;
  const freezeThresholdMs = config.freezeThresholdMs ?? 1500;
  const heartbeatIntervalMs = Math.max(50, config.heartbeatIntervalMs ?? 500);
  const transport = config.transport ?? "auto";

  const queue: RuntimeErrorEvent[] = [];
  const throttleMap = new Map<string, ThrottleRecord>();

  let running = false;
  let flushTimer: ReturnType<typeof setInterval> | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let lastHeartbeatAt = Date.now();

  let errorListener: ((event: ErrorEvent) => void) | null = null;
  let rejectionListener: ((event: PromiseRejectionEvent) => void) | null = null;
  let pageHideListener: (() => void) | null = null;

  const pruneThrottleMap = (now: number) => {
    if (throttleMap.size <= 200) return;
    for (const [key, entry] of throttleMap.entries()) {
      if (now - entry.lastEmittedAt >= throttleWindowMs) {
        throttleMap.delete(key);
      }
    }
  };

  const enqueueEvent = (
    eventWithoutMeta: Omit<RuntimeErrorEvent, "count" | "timestamp">,
    extraMeta?: Record<string, unknown>
  ) => {
    const now = Date.now();
    const fp = eventWithoutMeta.fingerprint;
    const existing = throttleMap.get(fp);

    if (existing && now - existing.lastEmittedAt < throttleWindowMs) {
      const queuedMatch = queue.find((item) => item.fingerprint === fp);
      if (queuedMatch) {
        queuedMatch.count += 1;
      } else {
        existing.suppressedCount += 1;
      }
      return;
    }

    const carriedCount = existing ? existing.suppressedCount : 0;
    throttleMap.set(fp, { lastEmittedAt: now, suppressedCount: 0 });
    pruneThrottleMap(now);

    const mergedMeta =
      config.metadata || extraMeta
        ? { ...(config.metadata ?? {}), ...(extraMeta ?? {}) }
        : undefined;

    const record: RuntimeErrorEvent = {
      ...eventWithoutMeta,
      count: 1 + carriedCount,
      timestamp: new Date(now).toISOString(),
      ...(mergedMeta !== undefined ? { metadata: mergedMeta } : {}),
    };

    if (queue.length >= maxQueueSize) {
      queue.shift();
    }
    queue.push(record);

    if (queue.length >= batchSize) {
      void flush();
    }
  };

  const sendPayload = async (
    events: RuntimeErrorEvent[],
    preferBeacon: boolean
  ): Promise<boolean> => {
    const payload = JSON.stringify({ events });

    const canUseBeacon =
      typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function";

    if (preferBeacon && canUseBeacon) {
      try {
        const body =
          typeof Blob !== "undefined"
            ? new Blob([payload], { type: "application/json" })
            : payload;
        const ok = navigator.sendBeacon(config.endpoint, body);
        if (ok) return true;
      } catch (err) {
        config.onError?.(err);
      }
    }

    if (typeof fetch !== "function") {
      return false;
    }

    try {
      const response = await fetch(config.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(config.headers ?? {}),
        },
        body: payload,
        ...(config.credentials !== undefined ? { credentials: config.credentials } : {}),
        keepalive: true,
      });

      if (!response.ok) {
        throw new Error(`Watchdog delivery failed: HTTP ${response.status}`);
      }
      return true;
    } catch (err) {
      config.onError?.(err);
      return false;
    }
  };

  const flush = async (options?: { useBeacon?: boolean | undefined }): Promise<boolean> => {
    if (queue.length === 0) {
      return true;
    }

    const batch = queue.splice(0, queue.length);
    const preferBeacon =
      options?.useBeacon === true || transport === "beacon";

    const ok = await sendPayload(batch, preferBeacon);
    if (!ok) {
      // Re-queue failed batch up to maxQueueSize (newest preserved)
      const available = Math.max(0, maxQueueSize - queue.length);
      if (available > 0) {
        queue.unshift(...batch.slice(-available));
      }
    }
    return ok;
  };

  const captureError = (error: unknown, metadata?: Record<string, unknown>) => {
    const details = extractErrorDetails(error);
    enqueueEvent(
      {
        kind: "runtime",
        message: details.message,
        stack: details.stack,
        fingerprint: buildFingerprint(["runtime", details.message]),
      },
      metadata
    );
  };

  const recordApiError = (input: ApiErrorInput) => {
    const method = (input.method ?? "GET").toUpperCase();
    const message = input.message ?? `HTTP ${input.status} ${method} ${input.url}`;
    enqueueEvent(
      {
        kind: "api_error",
        message,
        status: input.status,
        url: input.url,
        method,
        fingerprint: buildFingerprint(["api_error", input.status, method, input.url]),
      },
      input.metadata
    );
  };

  const start = () => {
    if (running) return;
    running = true;

    if (typeof window !== "undefined") {
      errorListener = (event: ErrorEvent) => {
        const details = event.error
          ? extractErrorDetails(event.error)
          : { message: event.message || "Uncaught runtime error", stack: undefined };

        enqueueEvent({
          kind: "runtime",
          message: details.message,
          stack: details.stack,
          source: event.filename || undefined,
          line: event.lineno || undefined,
          column: event.colno || undefined,
          fingerprint: buildFingerprint([
            "runtime",
            details.message,
            event.filename,
            event.lineno,
          ]),
        });
      };

      rejectionListener = (event: PromiseRejectionEvent) => {
        const details = extractErrorDetails(event.reason);
        enqueueEvent({
          kind: "unhandled_rejection",
          message: details.message,
          stack: details.stack,
          fingerprint: buildFingerprint(["unhandled_rejection", details.message]),
        });
      };

      pageHideListener = () => {
        void flush({ useBeacon: transport !== "fetch" });
      };

      window.addEventListener("error", errorListener);
      window.addEventListener("unhandledrejection", rejectionListener);
      window.addEventListener("pagehide", pageHideListener);
    }

    if (flushIntervalMs > 0) {
      flushTimer = setInterval(() => {
        void flush();
      }, flushIntervalMs);
    }

    if (detectFreeze) {
      lastHeartbeatAt = Date.now();
      heartbeatTimer = setInterval(() => {
        const now = Date.now();
        const drift = now - lastHeartbeatAt - heartbeatIntervalMs;
        lastHeartbeatAt = now;
        if (drift > freezeThresholdMs) {
          const message = `Main-thread freeze detected (${drift}ms drift)`;
          enqueueEvent({
            kind: "main_thread_freeze",
            message,
            freezeDurationMs: drift,
            fingerprint: buildFingerprint(["main_thread_freeze"]),
          });
        }
      }, heartbeatIntervalMs);
    }
  };

  const stop = () => {
    if (!running) return;
    running = false;

    if (typeof window !== "undefined") {
      if (errorListener) window.removeEventListener("error", errorListener);
      if (rejectionListener) window.removeEventListener("unhandledrejection", rejectionListener);
      if (pageHideListener) window.removeEventListener("pagehide", pageHideListener);
    }

    errorListener = null;
    rejectionListener = null;
    pageHideListener = null;

    if (flushTimer) {
      clearInterval(flushTimer);
      flushTimer = null;
    }
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  };

  return {
    start,
    stop,
    recordApiError,
    captureError,
    flush,
    getPendingCount: () => queue.length,
    isRunning: () => running,
  };
}
