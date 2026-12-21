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

const MAX_TRACKED_KEYS = 500;

function stripQueryAndHash(url: string): string {
  const queryIdx = url.indexOf("?");
  const hashIdx = url.indexOf("#");
  let end = url.length;
  if (queryIdx !== -1 && queryIdx < end) end = queryIdx;
  if (hashIdx !== -1 && hashIdx < end) end = hashIdx;
  return url.slice(0, end);
}

function defaultNormalizeLoopKey(input: { method: string; url: string }): string {
  return `${input.method} ${stripQueryAndHash(input.url)}`;
}

const MAX_WATCHDOG_KEEPALIVE_BYTES = 60 * 1024;
const WATCHDOG_BASE_BACKOFF_MS = 1_000;
const WATCHDOG_MAX_BACKOFF_MS = 60_000;
const WATCHDOG_CIRCUIT_BREAKER_FAILURES = 5;

function getUtf8ByteLength(value: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(value).byteLength;
  }
  return value.length * 2;
}

function normalizeTrailingSlashes(path: string): string {
  if (path.length <= 1) return path;
  let end = path.length;
  while (end > 1 && path.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  return path.slice(0, end);
}

const WATCHDOG_SECRET_KEYS = new Set([
  "access_token",
  "refresh_token",
  "id_token",
  "api_key",
  "api-key",
  "apikey",
  "password",
  "passwd",
  "secret",
  "client_secret",
  "private_key",
  "authorization",
  "auth_token",
  "token",
]);

function scrubSensitiveKeyValues(value: string): string {
  const afterEq = value.replace(
    /(\b[A-Za-z][A-Za-z0-9_-]{2,24})=([^\s&#;]+)/g,
    (match, key: string) =>
      WATCHDOG_SECRET_KEYS.has(key.toLowerCase()) ? `${key}=[REDACTED]` : match
  );
  return afterEq.replace(
    /(["']?)([A-Za-z][A-Za-z0-9_-]{2,24})\1(\s*:\s*)(["'])[^"']*\4/g,
    (match, q1: string, key: string, sep: string, q2: string) =>
      WATCHDOG_SECRET_KEYS.has(key.toLowerCase())
        ? `${q1}${key}${q1}${sep}${q2}[REDACTED]${q2}`
        : match
  );
}

function defaultScrubSecrets(value: string): string {
  const redactedCreds = value
    // Redact Bearer / Basic authorization tokens (preserving already-redacted placeholders)
    .replace(/\b(Bearer|Basic)\s+(?!\[REDACTED\])[a-z0-9._~+/=-]{6,}/gi, "$1 [REDACTED]")
    // Redact compact JWS / JWT tokens
    .replace(/\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/g, "[REDACTED_JWT]")
    // Redact URL embedded credentials (https://user:pass@host)
    .replace(/(https?:\/\/)([^/\s:@]+):([^/\s@]+)@/gi, "$1[REDACTED]:[REDACTED]@");

  return scrubSensitiveKeyValues(redactedCreds)
    // Redact email addresses
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]")
    // Redact Indian PAN numbers (e.g. ABCDE1234F)
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/g, "[REDACTED_PAN]")
    // Redact Aadhaar-like 12-digit identifiers (4-4-4 grouped or contiguous starting with 2-9)
    .replace(/(?<![\dA-Za-z])[2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4}(?![\dA-Za-z])/g, "[REDACTED_AADHAAR]")
    // Redact international phone numbers (e.g. +91 98765 43210, +1-415-555-2671, +919876543210)
    .replace(/\+\d{10,15}\b/g, "[REDACTED_PHONE]")
    .replace(/\+\d{1,3}[\s.-]\d{3,5}[\s.-]\d{4,6}\b/g, "[REDACTED_PHONE]")
    .replace(/\+\d{1,3}-\d{3}-\d{3}-\d{4}\b/g, "[REDACTED_PHONE]")
    // Redact North American formatted & 10-digit Indian mobile numbers
    .replace(/\(\d{3}\)\s?\d{3}-\d{4}\b/g, "[REDACTED_PHONE]")
    .replace(/\b\d{3}-\d{3}-\d{4}\b/g, "[REDACTED_PHONE]")
    .replace(/(?<![\dA-Za-z])[6-9]\d{9}(?![\dA-Za-z])/g, "[REDACTED_PHONE]");
}

function isSameEndpoint(targetUrl: string, watchdogEndpoint: string): boolean {
  const normTarget = normalizeTrailingSlashes(stripQueryAndHash(targetUrl).trim());
  const normEndpoint = normalizeTrailingSlashes(stripQueryAndHash(watchdogEndpoint).trim());
  if (!normTarget || !normEndpoint) return false;
  if (normTarget === normEndpoint) return true;
  try {
    const base =
      typeof window !== "undefined" && window.location?.origin
        ? window.location.origin
        : "http://localhost";
    const a = new URL(normTarget, base);
    const b = new URL(normEndpoint, base);
    return (
      a.origin === b.origin &&
      normalizeTrailingSlashes(a.pathname) === normalizeTrailingSlashes(b.pathname)
    );
  } catch {
    return false;
  }
}

function safeJsonStringify(value: unknown): string {
  const seen = new WeakSet<object>();
  return JSON.stringify(value, (_key, val: unknown) => {
    if (typeof val === "bigint") {
      return val.toString();
    }
    if (val && typeof val === "object") {
      if (seen.has(val)) {
        return "[Circular]";
      }
      seen.add(val);
    }
    return val;
  });
}

function isDocumentHidden(): boolean {
  return typeof document !== "undefined" && document.hidden === true;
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
  const maxFreezeDriftMs = Math.max(freezeThresholdMs + 1, config.maxFreezeDriftMs ?? 30_000);
  const heartbeatIntervalMs = Math.max(50, config.heartbeatIntervalMs ?? 500);
  const transport = config.transport ?? "auto";
  const scrubSecrets = config.scrubSecrets ?? true;
  const ignoredStatuses = new Set<number>(config.ignoredStatuses ?? []);

  const loopEnabled = config.apiLoopDetection !== undefined && config.apiLoopDetection.enabled !== false;
  const loopWindowMs = Math.max(100, config.apiLoopDetection?.windowMs ?? 10_000);
  const loopThreshold = Math.max(2, config.apiLoopDetection?.threshold ?? 10);
  const normalizeLoopKey = config.apiLoopDetection?.normalizeKey ?? defaultNormalizeLoopKey;

  const queue: RuntimeErrorEvent[] = [];
  const throttleMap = new Map<string, ThrottleRecord>();
  const apiLoopMap = new Map<string, number[]>();

  let running = false;
  let isCapturing = false;
  let flushTimer: ReturnType<typeof setInterval> | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let lastHeartbeatAt = Date.now();
  let inFlightFlush: Promise<boolean> | null = null;
  let consecutiveFailures = 0;
  let nextAllowedFlushAt = 0;
  let circuitOpenUntil = 0;

  const hasCustomHeaders = Boolean(
    config.headers && Object.keys(config.headers).length > 0
  );

  let errorListener: ((event: ErrorEvent) => void) | null = null;
  let rejectionListener: ((event: PromiseRejectionEvent) => void) | null = null;
  let pageHideListener: (() => void) | null = null;
  let visibilityListener: (() => void) | null = null;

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

  const scrub = (value: string | undefined): string | undefined => {
    if (value === undefined) {
      return undefined;
    }
    let cleaned = value;
    if (config.sanitizeText) {
      try {
        cleaned = config.sanitizeText(cleaned);
      } catch (err) {
        reportInternalError(err);
        // Fail closed when user-supplied PII scrubber throws to prevent raw secret leakage.
        return "[REDACTED]";
      }
    }
    if (scrubSecrets) {
      cleaned = defaultScrubSecrets(cleaned);
    }
    return cleaned;
  };

  const scrubMetadataValue = (val: unknown, depth: number, seen: WeakSet<object>): unknown => {
    if (typeof val === "string") {
      return scrub(val) ?? val;
    }
    if (!val || typeof val !== "object" || depth <= 0) {
      return val;
    }
    if (seen.has(val)) {
      return "[Circular]";
    }
    seen.add(val);
    if (Array.isArray(val)) {
      return val.map((item) => scrubMetadataValue(item, depth - 1, seen));
    }
    const entries: Array<[string, unknown]> = [];
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") {
        continue;
      }
      if (/^(password|passwd|secret|token|authorization|cookie|api[_-]?key|access_token|refresh_token)$/i.test(k)) {
        entries.push([k, "[REDACTED]"]);
      } else {
        entries.push([k, scrubMetadataValue(v, depth - 1, seen)]);
      }
    }
    return Object.fromEntries(entries);
  };

  const scrubMetadata = (
    meta: Record<string, unknown> | undefined,
    sourceObjects: ReadonlyArray<Record<string, unknown> | undefined>
  ): Record<string, unknown> | undefined => {
    if (!meta) return undefined;
    if (!config.sanitizeText && !scrubSecrets) return meta;
    const seen = new WeakSet<object>();
    for (const src of sourceObjects) {
      if (src) seen.add(src);
    }
    return scrubMetadataValue(meta, 4, seen) as Record<string, unknown>;
  };

  const pruneThrottleMap = (now: number) => {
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
  };

  const pruneApiLoopMap = (now: number) => {
    if (apiLoopMap.size <= MAX_TRACKED_KEYS) return;
    const cutoff = now - loopWindowMs;
    for (const [key, timestamps] of apiLoopMap.entries()) {
      const recent = timestamps.filter((t) => t > cutoff);
      if (recent.length === 0) {
        apiLoopMap.delete(key);
      } else {
        apiLoopMap.set(key, recent);
      }
    }
    while (apiLoopMap.size > MAX_TRACKED_KEYS) {
      const oldestKey = apiLoopMap.keys().next().value;
      if (oldestKey === undefined) break;
      apiLoopMap.delete(oldestKey);
    }
  };

  const applySanitization = (
    event: Omit<RuntimeErrorEvent, "count" | "timestamp">
  ): Omit<RuntimeErrorEvent, "count" | "timestamp"> => {
    const cleanMessage = scrub(event.message) ?? event.message;
    const cleanStack = scrub(event.stack);
    const cleanSource = scrub(event.source);
    const cleanUrl = scrub(event.url);
    const cleanFingerprint = scrub(event.fingerprint) ?? event.fingerprint;

    return {
      ...event,
      message: cleanMessage,
      fingerprint: cleanFingerprint,
      ...(cleanStack !== undefined ? { stack: cleanStack } : {}),
      ...(cleanSource !== undefined ? { source: cleanSource } : {}),
      ...(cleanUrl !== undefined ? { url: cleanUrl } : {}),
    };
  };

  const runBeforeSend = (record: RuntimeErrorEvent): RuntimeErrorEvent | null => {
    if (!config.beforeSend) {
      return record;
    }
    try {
      return config.beforeSend(record) ?? null;
    } catch (err) {
      reportInternalError(err);
      return null;
    }
  };

  const trySuppressDuplicate = (fp: string, now: number): boolean => {
    const existing = throttleMap.get(fp);
    if (!existing || now - existing.lastEmittedAt >= throttleWindowMs) {
      return false;
    }
    const queuedMatch = queue.find((item) => item.fingerprint === fp);
    if (queuedMatch) {
      queuedMatch.count += 1;
    } else {
      existing.suppressedCount += 1;
    }
    return true;
  };

  const enqueueEvent = (
    rawEvent: Omit<RuntimeErrorEvent, "count" | "timestamp">,
    extraMeta?: Record<string, unknown>
  ) => {
    if (isCapturing) {
      return;
    }
    isCapturing = true;
    try {
      if (!checkEnabled()) {
        return;
      }

      const eventWithoutMeta = applySanitization(rawEvent);
      const now = Date.now();
      const fp = eventWithoutMeta.fingerprint;
      if (trySuppressDuplicate(fp, now)) {
        return;
      }

      const existing = throttleMap.get(fp);
      const carriedCount = existing ? existing.suppressedCount : 0;
      const mergedMeta =
        config.metadata || extraMeta
          ? scrubMetadata(
              { ...(config.metadata ?? {}), ...(extraMeta ?? {}) },
              [config.metadata, extraMeta]
            )
          : undefined;

      const candidate: RuntimeErrorEvent = {
        ...eventWithoutMeta,
        count: 1 + carriedCount,
        timestamp: new Date(now).toISOString(),
        ...(mergedMeta !== undefined ? { metadata: mergedMeta } : {}),
      };

      const record = runBeforeSend(candidate);
      if (!record) {
        return;
      }

      throttleMap.set(record.fingerprint, { lastEmittedAt: now, suppressedCount: 0 });
      pruneThrottleMap(now);

      if (queue.length >= maxQueueSize) {
        queue.shift();
      }
      queue.push(record);

      if (queue.length >= batchSize) {
        void flush();
      }
    } finally {
      isCapturing = false;
    }
  };

  const sendPayload = async (
    events: RuntimeErrorEvent[],
    preferBeacon: boolean
  ): Promise<boolean> => {
    let payload: string;
    try {
      payload = safeJsonStringify({ events });
    } catch (err) {
      reportInternalError(err);
      return false;
    }

    const payloadBytes = getUtf8ByteLength(payload);
    const canUseBeacon =
      !hasCustomHeaders &&
      payloadBytes <= MAX_WATCHDOG_KEEPALIVE_BYTES &&
      typeof navigator !== "undefined" &&
      typeof navigator.sendBeacon === "function";

    if (preferBeacon && canUseBeacon) {
      try {
        const body =
          typeof Blob !== "undefined"
            ? new Blob([payload], { type: "application/json" })
            : payload;
        const ok = navigator.sendBeacon(config.endpoint, body);
        if (ok) return true;
      } catch (err) {
        reportInternalError(err);
      }
    }

    if (typeof fetch !== "function") {
      return false;
    }

    try {
      const useKeepalive = payloadBytes <= MAX_WATCHDOG_KEEPALIVE_BYTES;
      const response = await fetch(config.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(config.headers ?? {}),
        },
        body: payload,
        ...(config.credentials !== undefined ? { credentials: config.credentials } : {}),
        ...(useKeepalive ? { keepalive: true } : {}),
      });

      if (!response.ok) {
        throw new Error(`Watchdog delivery failed: HTTP ${response.status}`);
      }
      return true;
    } catch (err) {
      reportInternalError(err);
      return false;
    }
  };

  const executeFlush = async (options?: { useBeacon?: boolean | undefined }): Promise<boolean> => {
    if (!checkEnabled()) {
      return false;
    }
    if (queue.length === 0) {
      return true;
    }
    const now = Date.now();
    if (now < circuitOpenUntil || now < nextAllowedFlushAt) {
      return false;
    }

    const batch = queue.splice(0, queue.length);
    const preferBeacon =
      options?.useBeacon === true || transport === "beacon";

    const ok = await sendPayload(batch, preferBeacon);
    if (ok) {
      consecutiveFailures = 0;
      nextAllowedFlushAt = 0;
      circuitOpenUntil = 0;
    } else {
      consecutiveFailures += 1;
      const backoffMs = Math.min(
        WATCHDOG_MAX_BACKOFF_MS,
        WATCHDOG_BASE_BACKOFF_MS * 2 ** Math.min(consecutiveFailures - 1, 10)
      );
      const failureTime = Date.now();
      nextAllowedFlushAt = failureTime + backoffMs;
      if (consecutiveFailures >= WATCHDOG_CIRCUIT_BREAKER_FAILURES) {
        circuitOpenUntil = failureTime + WATCHDOG_MAX_BACKOFF_MS;
      }

      const available = Math.max(0, maxQueueSize - queue.length);
      if (available > 0) {
        queue.unshift(...batch.slice(-available));
      }
    }
    return ok;
  };

  const flush = (options?: { useBeacon?: boolean | undefined }): Promise<boolean> => {
    if (inFlightFlush) {
      return inFlightFlush;
    }
    const flight = executeFlush(options).finally(() => {
      if (inFlightFlush === flight) {
        inFlightFlush = null;
      }
    });
    inFlightFlush = flight;
    return flight;
  };

  const recordApiRequest = (input: ApiRequestInput): boolean => {
    if (!loopEnabled || !checkEnabled() || isSameEndpoint(input.url, config.endpoint)) {
      return false;
    }

    const method = (input.method ?? "GET").toUpperCase();
    const now = Date.now();
    const cutoff = now - loopWindowMs;
    let key: string;
    try {
      key = normalizeLoopKey({ method, url: input.url });
    } catch (err) {
      reportInternalError(err);
      key = defaultNormalizeLoopKey({ method, url: input.url });
    }
    const previous = apiLoopMap.get(key) ?? [];
    const recent = previous.filter((ts) => ts > cutoff);
    recent.push(now);
    apiLoopMap.set(key, recent);
    pruneApiLoopMap(now);

    if (recent.length >= loopThreshold) {
      const countInWindow = recent.length;
      apiLoopMap.set(key, []);
      enqueueEvent(
        {
          kind: "api_loop",
          message: `API request loop detected: ${countInWindow} requests to ${key} within ${loopWindowMs}ms`,
          url: input.url,
          method,
          ...(input.status !== undefined ? { status: input.status } : {}),
          fingerprint: buildFingerprint(["api_loop", key]),
        },
        {
          ...(input.metadata ?? {}),
          requestCountInWindow: countInWindow,
          windowMs: loopWindowMs,
        }
      );
      return true;
    }

    return false;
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
    if (ignoredStatuses.has(input.status) || isSameEndpoint(input.url, config.endpoint)) {
      return;
    }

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

    if (loopEnabled) {
      recordApiRequest({
        url: input.url,
        method,
        status: input.status,
        metadata: input.metadata,
      });
    }
  };

  const start = () => {
    if (running) return;
    running = true;
    lastHeartbeatAt = Date.now();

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
        lastHeartbeatAt = Date.now();
        void flush({ useBeacon: transport !== "fetch" });
      };

      window.addEventListener("error", errorListener);
      window.addEventListener("unhandledrejection", rejectionListener);
      window.addEventListener("pagehide", pageHideListener);
    }

    if (typeof document !== "undefined") {
      visibilityListener = () => {
        lastHeartbeatAt = Date.now();
        if (document.hidden) {
          void flush({ useBeacon: transport !== "fetch" });
        }
      };
      document.addEventListener("visibilitychange", visibilityListener);
    }

    if (flushIntervalMs > 0) {
      flushTimer = setInterval(() => {
        void flush();
      }, flushIntervalMs);
    }

    if (detectFreeze) {
      heartbeatTimer = setInterval(() => {
        const now = Date.now();
        if (isDocumentHidden()) {
          lastHeartbeatAt = now;
          return;
        }
        const drift = now - lastHeartbeatAt - heartbeatIntervalMs;
        lastHeartbeatAt = now;
        if (drift > freezeThresholdMs && drift <= maxFreezeDriftMs) {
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

    if (typeof document !== "undefined" && visibilityListener) {
      document.removeEventListener("visibilitychange", visibilityListener);
    }

    errorListener = null;
    rejectionListener = null;
    pageHideListener = null;
    visibilityListener = null;
    apiLoopMap.clear();
    throttleMap.clear();
    consecutiveFailures = 0;
    nextAllowedFlushAt = 0;
    circuitOpenUntil = 0;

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
    recordApiRequest,
    captureError,
    flush,
    getPendingCount: () => queue.length,
    isRunning: () => running,
  };
}
