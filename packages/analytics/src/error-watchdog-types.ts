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
