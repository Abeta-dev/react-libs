import {
  buildFingerprint,
  createWatchdogScrubber,
  defaultNormalizeLoopKey,
  extractErrorDetails,
  isSameEndpoint,
  type WatchdogScrubber,
} from "./error-watchdog-scrub";
import { createWatchdogFlusher, type WatchdogFlusher } from "./error-watchdog-transport";

export type RuntimeErrorKind =
  | "runtime"
  | "unhandled_rejection"
  | "api_error"
  | "api_loop"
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

export interface ApiRequestInput {
  url: string;
  method?: string | undefined;
  status?: number | undefined;
  metadata?: Record<string, unknown> | undefined;
}

export interface ApiLoopDetectorConfig {
  /** Enable sliding-window API loop detection (default: `true` when config object is supplied). */
  enabled?: boolean | undefined;
  /** Sliding window duration in ms (default: 10000). */
  windowMs?: number | undefined;
  /** Request count within `windowMs` that triggers an `api_loop` event (default: 10). */
  threshold?: number | undefined;
  /** Optional custom key normalizer (defaults to `${method} ${pathname}`). */
  normalizeKey?: ((input: { method: string; url: string }) => string) | undefined;
}

export interface RuntimeErrorWatchdogConfig {
  /** Destination HTTP endpoint receiving batched JSON error payloads. */
  endpoint: string;
  /** Optional static headers included with `fetch` requests. */
  headers?: Record<string, string> | undefined;
  /**
   * Optional dynamic header resolver evaluated on every flush and merged on top of static
   * `headers` (e.g. rotating Bearer tokens or CSRF headers). Bypasses `sendBeacon` in favor
   * of `fetch` because `sendBeacon` cannot attach custom headers.
   */
  getHeaders?: (() => Record<string, string> | Promise<Record<string, string>>) | undefined;
  /**
   * Optional custom payload envelope formatter transforming a batch of `RuntimeErrorEvent`s
   * into any JSON-serializable body (defaults to `{ events }`).
   */
  formatPayload?: ((events: RuntimeErrorEvent[]) => unknown) | undefined;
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
  /**
   * Maximum plausible main-thread freeze drift in ms (default: 30000).
   * Larger gaps are ignored as OS sleep/wake or background tab suspension jumps.
   */
  maxFreezeDriftMs?: number | undefined;
  /** Heartbeat interval in ms when `detectFreeze` is enabled (default: 500). */
  heartbeatIntervalMs?: number | undefined;
  /** Transport selection: `'auto'` uses `fetch` normally and `sendBeacon` on unload, `'beacon'` prefers `sendBeacon`, `'fetch'` forces `fetch`. */
  transport?: "auto" | "fetch" | "beacon" | undefined;
  /** Global metadata attached to every captured event. */
  metadata?: Record<string, unknown> | undefined;
  /** HTTP status codes ignored by `recordApiError` (e.g. `[401, 404]`). */
  ignoredStatuses?: readonly number[] | undefined;
  /** Optional consent / feature flag check evaluated before capturing or flushing events. */
  isEnabled?: (() => boolean) | undefined;
  /** Optional text scrubber applied to `message`, `stack`, `source`, and `url` before enqueueing. */
  sanitizeText?: ((text: string) => string) | undefined;
  /**
   * Enable built-in credential/token redaction (Bearer tokens, JWTs, URL userinfo, sensitive query params)
   * on captured messages, URLs, stack traces, and metadata strings (default: `true`).
   */
  scrubSecrets?: boolean | undefined;
  /** Optional hook to mutate or drop (`null`/`undefined`) an event prior to queueing. */
  beforeSend?: ((event: RuntimeErrorEvent) => RuntimeErrorEvent | null | undefined) | undefined;
  /** Optional sliding-window API loop detector catching runaway polling or retry storms. */
  apiLoopDetection?: ApiLoopDetectorConfig | undefined;
  /** Callback invoked if transport delivery or a hook fails. */
  onError?: ((error: unknown) => void) | undefined;
}

export interface RuntimeErrorWatchdog {
  start: () => void;
  stop: () => void;
  recordApiError: (input: ApiErrorInput) => void;
  /** Records any API request into the sliding-window loop detector. Returns `true` if a loop was detected. */
  recordApiRequest: (input: ApiRequestInput) => boolean;
  captureError: (error: unknown, metadata?: Record<string, unknown>) => void;
  flush: (options?: { useBeacon?: boolean | undefined }) => Promise<boolean>;
  getPendingCount: () => number;
  isRunning: () => boolean;
}

interface ThrottleRecord {
  lastEmittedAt: number;
  suppressedCount: number;
}

const MAX_TRACKED_KEYS = 500;

function isDocumentHidden(): boolean {
  return typeof document !== "undefined" && document.hidden === true;
}

function pruneThrottleMap(throttleMap: Map<string, ThrottleRecord>, throttleWindowMs: number, now: number): void {
  if (throttleMap.size <= MAX_TRACKED_KEYS) return;
  for (const [key, entry] of throttleMap.entries()) {
    if (now - entry.lastEmittedAt >= throttleWindowMs) {
      throttleMap.delete(key);
    }
  }
  while (throttleMap.size > MAX_TRACKED_KEYS) {
    const oldestKey = throttleMap.keys().next().value;
    if (oldestKey === undefined) break;
    throttleMap.delete(oldestKey);
  }
}

function pruneApiLoopMap(apiLoopMap: Map<string, number[]>, loopWindowMs: number, now: number): void {
  if (apiLoopMap.size <= MAX_TRACKED_KEYS) return;
  const cutoff = now - loopWindowMs;
  for (const [key, timestamps] of apiLoopMap.entries()) {
    const recent = timestamps.filter((t) => t > cutoff);
    if (recent.length === 0) apiLoopMap.delete(key);
    else apiLoopMap.set(key, recent);
  }
  while (apiLoopMap.size > MAX_TRACKED_KEYS) {
    const oldestKey = apiLoopMap.keys().next().value;
    if (oldestKey === undefined) break;
    apiLoopMap.delete(oldestKey);
  }
}

type EnqueueEventFn = (
  rawEvent: Omit<RuntimeErrorEvent, "count" | "timestamp">,
  extraMeta?: Record<string, unknown>
) => void;

interface EventPipelineDeps {
  config: RuntimeErrorWatchdogConfig;
  queue: RuntimeErrorEvent[];
  throttleMap: Map<string, ThrottleRecord>;
  throttleWindowMs: number;
  batchSize: number;
  maxQueueSize: number;
  scrubber: WatchdogScrubber;
  flusher: WatchdogFlusher;
  checkEnabled: () => boolean;
  reportInternalError: (err: unknown) => void;
}

function createEventEnqueuer(deps: EventPipelineDeps): EnqueueEventFn {
  let isCapturing = false;

  const trySuppressDuplicate = (fp: string, now: number): boolean => {
    const existing = deps.throttleMap.get(fp);
    if (!existing || now - existing.lastEmittedAt >= deps.throttleWindowMs) return false;
    const queuedMatch = deps.queue.find((q) => q.fingerprint === fp);
    if (queuedMatch) queuedMatch.count += 1;
    else existing.suppressedCount += 1;
    return true;
  };

  const runBeforeSend = (record: RuntimeErrorEvent): RuntimeErrorEvent | null => {
    if (!deps.config.beforeSend) return record;
    try {
      return deps.config.beforeSend(record) ?? null;
    } catch (err) {
      deps.reportInternalError(err);
      return null;
    }
  };

  return (rawEvent, extraMeta) => {
    if (isCapturing) return;
    isCapturing = true;
    try {
      if (!deps.checkEnabled()) return;
      const clean = deps.scrubber.applySanitization(rawEvent);
      const now = Date.now();
      if (trySuppressDuplicate(clean.fingerprint, now)) return;

      const carriedCount = deps.throttleMap.get(clean.fingerprint)?.suppressedCount ?? 0;
      const mergedMeta =
        deps.config.metadata || extraMeta
          ? deps.scrubber.scrubMetadata(
              { ...(deps.config.metadata ?? {}), ...(extraMeta ?? {}) },
              [deps.config.metadata, extraMeta]
            )
          : undefined;

      const record = runBeforeSend({
        ...clean,
        count: 1 + carriedCount,
        timestamp: new Date(now).toISOString(),
        ...(mergedMeta !== undefined ? { metadata: mergedMeta } : {}),
      });
      if (!record) return;

      deps.throttleMap.set(record.fingerprint, { lastEmittedAt: now, suppressedCount: 0 });
      pruneThrottleMap(deps.throttleMap, deps.throttleWindowMs, now);
      if (deps.queue.length >= deps.maxQueueSize) deps.queue.shift();
      deps.queue.push(record);
      if (deps.queue.length >= deps.batchSize) void deps.flusher.flush();
    } finally {
      isCapturing = false;
    }
  };
}

interface LoopDetectorDeps {
  endpoint: string;
  enabled: boolean;
  windowMs: number;
  threshold: number;
  normalizeKey: (input: { method: string; url: string }) => string;
  apiLoopMap: Map<string, number[]>;
  checkEnabled: () => boolean;
  reportInternalError: (err: unknown) => void;
  enqueueEvent: EnqueueEventFn;
}

function createLoopDetector(deps: LoopDetectorDeps): (input: ApiRequestInput) => boolean {
  return (input) => {
    if (!deps.enabled || !deps.checkEnabled() || isSameEndpoint(input.url, deps.endpoint)) {
      return false;
    }
    const method = (input.method ?? "GET").toUpperCase();
    const now = Date.now();
    const cutoff = now - deps.windowMs;
    let key: string;
    try {
      key = deps.normalizeKey({ method, url: input.url });
    } catch (err) {
      deps.reportInternalError(err);
      key = defaultNormalizeLoopKey({ method, url: input.url });
    }

    const recent = (deps.apiLoopMap.get(key) ?? []).filter((ts) => ts > cutoff);
    recent.push(now);
    deps.apiLoopMap.set(key, recent);
    pruneApiLoopMap(deps.apiLoopMap, deps.windowMs, now);

    if (recent.length < deps.threshold) return false;
    const countInWindow = recent.length;
    deps.apiLoopMap.set(key, []);
    deps.enqueueEvent(
      {
        kind: "api_loop",
        message: `API request loop detected: ${countInWindow} requests to ${key} within ${deps.windowMs}ms`,
        url: input.url,
        method,
        ...(input.status !== undefined ? { status: input.status } : {}),
        fingerprint: buildFingerprint(["api_loop", key]),
      },
      { ...(input.metadata ?? {}), requestCountInWindow: countInWindow, windowMs: deps.windowMs }
    );
    return true;
  };
}

interface LifecycleDeps {
  flushIntervalMs: number;
  detectFreeze: boolean;
  freezeThresholdMs: number;
  maxFreezeDriftMs: number;
  heartbeatIntervalMs: number;
  transport: "auto" | "fetch" | "beacon";
  apiLoopMap: Map<string, number[]>;
  throttleMap: Map<string, ThrottleRecord>;
  flusher: WatchdogFlusher;
  enqueueEvent: EnqueueEventFn;
}

function buildWindowErrorPayload(event: ErrorEvent): Omit<RuntimeErrorEvent, "count" | "timestamp"> {
  const details = event.error
    ? extractErrorDetails(event.error)
    : { message: event.message || "Uncaught runtime error", stack: undefined };
  return {
    kind: "runtime",
    message: details.message,
    stack: details.stack,
    source: event.filename || undefined,
    line: event.lineno || undefined,
    column: event.colno || undefined,
    fingerprint: buildFingerprint(["runtime", details.message, event.filename, event.lineno]),
  };
}

function createBrowserListeners(deps: LifecycleDeps, onActivity: () => void) {
  const errorListener = (event: ErrorEvent) => deps.enqueueEvent(buildWindowErrorPayload(event));
  const rejectionListener = (event: PromiseRejectionEvent) => {
    const details = extractErrorDetails(event.reason);
    deps.enqueueEvent({
      kind: "unhandled_rejection",
      message: details.message,
      stack: details.stack,
      fingerprint: buildFingerprint(["unhandled_rejection", details.message]),
    });
  };
  const pageHideListener = () => {
    onActivity();
    void deps.flusher.flush({ useBeacon: deps.transport !== "fetch" });
  };
  const visibilityListener = () => {
    onActivity();
    if (typeof document !== "undefined" && document.hidden) {
      void deps.flusher.flush({ useBeacon: deps.transport !== "fetch" });
    }
  };
  return { errorListener, rejectionListener, pageHideListener, visibilityListener };
}

function createWatchdogLifecycle(deps: LifecycleDeps) {
  let running = false;
  let flushTimer: ReturnType<typeof setInterval> | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let lastHeartbeatAt = Date.now();
  let listeners: ReturnType<typeof createBrowserListeners> | null = null;

  const checkHeartbeatDrift = () => {
    const now = Date.now();
    if (isDocumentHidden()) {
      lastHeartbeatAt = now;
      return;
    }
    const drift = now - lastHeartbeatAt - deps.heartbeatIntervalMs;
    lastHeartbeatAt = now;
    if (drift > deps.freezeThresholdMs && drift <= deps.maxFreezeDriftMs) {
      deps.enqueueEvent({
        kind: "main_thread_freeze",
        message: `Main-thread freeze detected (${drift}ms drift)`,
        freezeDurationMs: drift,
        fingerprint: buildFingerprint(["main_thread_freeze"]),
      });
    }
  };

  const start = () => {
    if (running) return;
    running = true;
    lastHeartbeatAt = Date.now();
    listeners = createBrowserListeners(deps, () => {
      lastHeartbeatAt = Date.now();
    });
    if (typeof window !== "undefined") {
      window.addEventListener("error", listeners.errorListener);
      window.addEventListener("unhandledrejection", listeners.rejectionListener);
      window.addEventListener("pagehide", listeners.pageHideListener);
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", listeners.visibilityListener);
    }
    if (deps.flushIntervalMs > 0) {
      flushTimer = setInterval(() => void deps.flusher.flush(), deps.flushIntervalMs);
    }
    if (deps.detectFreeze) {
      heartbeatTimer = setInterval(checkHeartbeatDrift, deps.heartbeatIntervalMs);
    }
  };

  const stop = () => {
    if (!running) return;
    running = false;
    if (listeners && typeof window !== "undefined") {
      window.removeEventListener("error", listeners.errorListener);
      window.removeEventListener("unhandledrejection", listeners.rejectionListener);
      window.removeEventListener("pagehide", listeners.pageHideListener);
    }
    if (listeners && typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", listeners.visibilityListener);
    }
    listeners = null;
    deps.apiLoopMap.clear();
    deps.throttleMap.clear();
    deps.flusher.resetBackoff();
    if (flushTimer) clearInterval(flushTimer);
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    flushTimer = heartbeatTimer = null;
  };

  return { start, stop, isRunning: () => running };
}

function createSafeWatchdogHooks(config: RuntimeErrorWatchdogConfig) {
  const reportInternalError = (err: unknown) => {
    if (!config.onError) return;
    try {
      config.onError(err);
    } catch {
      // Never allow an onError hook to throw or trigger recursive window.onerror capture.
    }
  };
  const checkEnabled = (): boolean => {
    if (!config.isEnabled) return true;
    try {
      return Boolean(config.isEnabled());
    } catch (err) {
      reportInternalError(err);
      return false;
    }
  };
  return { reportInternalError, checkEnabled };
}

function createErrorRecorders(
  config: RuntimeErrorWatchdogConfig,
  ignoredStatuses: Set<number>,
  loopEnabled: boolean,
  enqueueEvent: EnqueueEventFn,
  recordApiRequest: (input: ApiRequestInput) => boolean
) {
  return {
    recordApiError: (input: ApiErrorInput) => {
      if (ignoredStatuses.has(input.status) || isSameEndpoint(input.url, config.endpoint)) return;
      const method = (input.method ?? "GET").toUpperCase();
      enqueueEvent(
        {
          kind: "api_error",
          message: input.message ?? `HTTP ${input.status} ${method} ${input.url}`,
          status: input.status,
          url: input.url,
          method,
          fingerprint: buildFingerprint(["api_error", input.status, method, input.url]),
        },
        input.metadata
      );
      if (loopEnabled) {
        recordApiRequest({ url: input.url, method, status: input.status, metadata: input.metadata });
      }
    },
    captureError: (error: unknown, metadata?: Record<string, unknown>) => {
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
    },
  };
}

export function createRuntimeErrorWatchdog(
  config: RuntimeErrorWatchdogConfig
): RuntimeErrorWatchdog {
  const maxQueueSize = Math.max(1, config.maxQueueSize ?? 50);
  const freezeThresholdMs = config.freezeThresholdMs ?? 1500;
  const transport = config.transport ?? "auto";
  const ignoredStatuses = new Set<number>(config.ignoredStatuses ?? []);
  const loopEnabled = config.apiLoopDetection !== undefined && config.apiLoopDetection.enabled !== false;

  const queue: RuntimeErrorEvent[] = [];
  const throttleMap = new Map<string, ThrottleRecord>();
  const apiLoopMap = new Map<string, number[]>();
  const { reportInternalError, checkEnabled } = createSafeWatchdogHooks(config);

  const scrubber = createWatchdogScrubber({
    scrubSecrets: config.scrubSecrets ?? true,
    sanitizeText: config.sanitizeText,
    reportInternalError,
  });
  const flusher = createWatchdogFlusher({
    endpoint: config.endpoint,
    headers: config.headers,
    getHeaders: config.getHeaders,
    formatPayload: config.formatPayload,
    credentials: config.credentials,
    transport,
    maxQueueSize,
    queue,
    checkEnabled,
    reportInternalError,
  });
  const enqueueEvent = createEventEnqueuer({
    config,
    queue,
    throttleMap,
    throttleWindowMs: config.throttleWindowMs ?? 5000,
    batchSize: Math.max(1, config.batchSize ?? 10),
    maxQueueSize,
    scrubber,
    flusher,
    checkEnabled,
    reportInternalError,
  });
  const recordApiRequest = createLoopDetector({
    endpoint: config.endpoint,
    enabled: loopEnabled,
    windowMs: Math.max(100, config.apiLoopDetection?.windowMs ?? 10_000),
    threshold: Math.max(2, config.apiLoopDetection?.threshold ?? 10),
    normalizeKey: config.apiLoopDetection?.normalizeKey ?? defaultNormalizeLoopKey,
    apiLoopMap,
    checkEnabled,
    reportInternalError,
    enqueueEvent,
  });
  const lifecycle = createWatchdogLifecycle({
    flushIntervalMs: config.flushIntervalMs ?? 5000,
    detectFreeze: config.detectFreeze ?? false,
    freezeThresholdMs,
    maxFreezeDriftMs: Math.max(freezeThresholdMs + 1, config.maxFreezeDriftMs ?? 30_000),
    heartbeatIntervalMs: Math.max(50, config.heartbeatIntervalMs ?? 500),
    transport,
    apiLoopMap,
    throttleMap,
    flusher,
    enqueueEvent,
  });
  const recorders = createErrorRecorders(config, ignoredStatuses, loopEnabled, enqueueEvent, recordApiRequest);

  return {
    start: lifecycle.start,
    stop: lifecycle.stop,
    recordApiRequest,
    ...recorders,
    flush: flusher.flush,
    getPendingCount: () => queue.length,
    isRunning: lifecycle.isRunning,
  };
}
