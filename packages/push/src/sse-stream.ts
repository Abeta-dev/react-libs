import type { PushStreamInit, PushStreamInitOptions } from './types';
import {
  DEFAULT_MAX_SSE_RETRY_MS,
  DEFAULT_MIN_SSE_RETRY_MS,
  MAX_SSE_BUFFER_LENGTH,
  MAX_SSE_TIMER_DELAY_MS,
  clampSseRetryMs,
  createSseParser,
  parseSseBlock,
  resolveRetryBounds,
  type ParsedSseBlock,
  type ResolvedRetryBounds,
  type SseEvent,
  type SseParser,
  type SseParserOptions,
  type SseRetryClampOptions,
} from './sse-parser';

export {
  MAX_SSE_BUFFER_LENGTH,
  DEFAULT_MIN_SSE_RETRY_MS,
  DEFAULT_MAX_SSE_RETRY_MS,
  clampSseRetryMs,
  parseSseBlock,
  createSseParser,
};
export type {
  ParsedSseBlock,
  SseEvent,
  SseParser,
  SseParserOptions,
  SseRetryClampOptions,
};

const DEFAULT_MAX_BACKOFF_MS = 30_000;
const MIN_HEALTHY_STREAM_MS = 5_000;

/**
 * Context passed to `getInit` on each SSE connection attempt.
 */
export type SseInitContext = PushStreamInitOptions;

/**
 * Return type supported by `AuthenticatedSseOptions.getInit`.
 * Accepts either a standard `RequestInit` (when `url` is specified on options)
 * or a full `PushStreamInit` (including `url`, `headers`, `credentials`, and `fetchFn`).
 */
export type SseRequestInitResult = RequestInit | PushStreamInit;

/**
 * Provider function for the 2-argument `startAuthenticatedSseStream(getInit, handlers)` signature.
 */
export type PushStreamInitProvider = (
  options?: SseInitContext,
) => Promise<PushStreamInit> | PushStreamInit;

/**
 * Handlers & optional stream tuning for the 2-argument `startAuthenticatedSseStream` overload.
 */
export interface FetchSseHandlers extends SseRetryClampOptions {
  onOpen?: (() => void) | undefined;
  /** Invoked when a 2xx SSE stream reconnects after a prior open dropped or timed out. */
  onReconnect?: (() => void) | undefined;
  onEvent: (eventName: string, data: string, event?: SseEvent) => void;
  onError?: ((status?: number) => void) | undefined;
  onAuthError?: ((status: 401 | 403) => void) | undefined;
  onRetryChange?: ((retryMs: number) => void) | undefined;
  onHeartbeatTimeout?: (() => void) | undefined;
  /**
   * Perform a single forced-refresh retry (`getInit({ forceRefresh: true })`) on HTTP 401/403
   * before failing closed. Default: `true`.
   */
  retryOnUnauthorized?: boolean | undefined;
  /** Silent-socket heartbeat watchdog timeout in ms (aborts & reconnects on silence). */
  heartbeatTimeoutMs?: number | undefined;
  /** Maximum exponential backoff ceiling in ms when no server `retry:` is set (default: `30_000`). */
  maxBackoffMs?: number | undefined;
  /** Maximum buffered frame size in bytes/chars (default: `MAX_SSE_BUFFER_LENGTH`). */
  maxBufferLength?: number | undefined;
  /** Initial `Last-Event-ID` value to send on the first connection attempt. */
  lastEventId?: string | null | undefined;
}

/**
 * Options for `startAuthenticatedSseStream(options)`.
 */
export interface AuthenticatedSseOptions extends SseRetryClampOptions {
  /** Target SSE URL. Required unless `getInit` returns a `PushStreamInit` carrying `url`. */
  url?: string | undefined;
  /**
   * Optional per-attempt `RequestInit` / `PushStreamInit` builder.
   * Receives `{ forceRefresh: true }` on a single 401/403 retry; 100% compatible with 0-arg callbacks.
   */
  getInit?:
    | ((options?: SseInitContext) => Promise<SseRequestInitResult> | SseRequestInitResult)
    | undefined;
  /** Optional static headers merged before per-attempt `getInit()` headers. */
  headers?: HeadersInit | undefined;
  /** Fetch credentials mode (default: `'include'`). */
  credentials?: RequestCredentials | undefined;
  /** Optional custom `fetch` implementation (defaults to `globalThis.fetch`). */
  fetchFn?: typeof fetch | undefined;
  /** Initial `Last-Event-ID` header value for stream resume. */
  lastEventId?: string | null | undefined;
  /**
   * Perform a single forced-refresh retry (`getInit({ forceRefresh: true })`) on HTTP `401` / `403`
   * before stopping fail-closed. Defaults to `true` when `getInit` is provided, and `false` otherwise.
   */
  retryOnUnauthorized?: boolean | undefined;
  /**
   * Silent-socket heartbeat watchdog timeout in milliseconds (e.g. `65_000`).
   * If no bytes, comments, or events arrive on an open stream within this window, the stalled
   * socket is aborted and reconnected with exponential backoff.
   */
  heartbeatTimeoutMs?: number | undefined;
  /** Maximum exponential backoff ceiling in ms when no server `retry:` is set (default: `30_000`). */
  maxBackoffMs?: number | undefined;
  /** Maximum buffered frame length before aborting (default: `MAX_SSE_BUFFER_LENGTH`). */
  maxBufferLength?: number | undefined;
  /** Invoked when a 2xx SSE connection opens cleanly. */
  onOpen?: (() => void) | undefined;
  /** Invoked when a 2xx SSE connection re-opens after a drop, server close, or timeout (not on initial connect). */
  onReconnect?: (() => void) | undefined;
  /** Invoked for every parsed SSE event frame. */
  onEvent: (event: SseEvent) => void;
  /** Invoked on network, stream, timeout, or non-2xx HTTP errors. */
  onError?: ((status?: number) => void) | undefined;
  /** Invoked on terminal `401` / `403` authentication failure. */
  onAuthError?: ((status: 401 | 403) => void) | undefined;
  /** Invoked when the server sends a valid `retry: <ms>` directive (clamped value). */
  onRetryChange?: ((retryMs: number) => void) | undefined;
  /** Invoked when the silent-socket heartbeat watchdog aborts a stalled stream. */
  onHeartbeatTimeout?: (() => void) | undefined;
}

/**
 * Control handle returned by `startAuthenticatedSseStream`.
 */
export interface SseStreamHandle {
  /** Permanently stops the SSE stream, clears timers, and aborts any active request. */
  stop: () => void;
  /** Alias for `stop()` for parity with `EventSource.close()`. */
  close: () => void;
  /** Returns `true` once the stream has stopped (via `stop()` or terminal auth failure). */
  isStopped: () => boolean;
  /** Returns the most recently received SSE `id:` value, or `null`. */
  getLastEventId: () => string | null;
}

/**
 * Callable cleanup function with attached `SseStreamHandle` methods so callers can both
 * return it directly from `React.useEffect` (`() => void`) and inspect `.stop()` / `.getLastEventId()`.
 */
export type SseStreamStopFn = (() => void) & SseStreamHandle;

function normalizeHeadersToMap(
  target: Map<string, [string, string]>,
  source: HeadersInit | undefined,
): void {
  if (!source) return;
  const setEntry = (rawKey: string, value: string) => {
    target.set(rawKey.toLowerCase(), [rawKey, value]);
  };
  if (typeof Headers !== 'undefined' && source instanceof Headers) {
    source.forEach((value, key) => setEntry(key, value));
    return;
  }
  if (Array.isArray(source)) {
    for (const pair of source) {
      const key = pair[0];
      const value = pair[1];
      if (typeof key === 'string' && typeof value === 'string') {
        setEntry(key, value);
      }
    }
    return;
  }
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === 'string') {
      setEntry(key, value);
    }
  }
}

function mergeRequestHeaders(
  staticHeaders: HeadersInit | undefined,
  initHeaders: HeadersInit | undefined,
  lastEventId: string | null,
): Record<string, string> {
  const map = new Map<string, [string, string]>();
  map.set('accept', ['Accept', 'text/event-stream']);
  normalizeHeadersToMap(map, staticHeaders);
  normalizeHeadersToMap(map, initHeaders);
  if (lastEventId) {
    map.set('last-event-id', ['Last-Event-ID', lastEventId]);
  }
  return Object.fromEntries(map.values());
}

function isPushStreamInit(value: SseRequestInitResult): value is PushStreamInit {
  return 'url' in value && typeof value.url === 'string';
}

function resolveFetchCandidate(
  primary: typeof fetch | undefined,
  secondary: typeof fetch | undefined,
): typeof fetch {
  const fn = primary ?? secondary ?? globalThis.fetch;
  if (typeof fn !== 'function') {
    throw new Error('Fetch API is unavailable in this environment.');
  }
  return fn;
}

function resolveOptionalPositiveMs(raw: number | undefined): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.min(MAX_SSE_TIMER_DELAY_MS, Math.floor(raw));
  }
  return undefined;
}

function computeJitteredBackoffMs(attempt: number, maxBackoffMs: number): number {
  const maxDelayMs = Math.min(maxBackoffMs, 1_000 * 2 ** Math.min(attempt, 5));
  return Math.min(MAX_SSE_TIMER_DELAY_MS, Math.max(50, Math.floor(Math.random() * maxDelayMs)));
}

function computeReconnectDelayMs(
  attempt: number,
  serverRetryMs: number | null,
  maxRetryMs: number,
  maxBackoffMs: number,
): number {
  if (serverRetryMs !== null) {
    if (attempt <= 0) return Math.min(MAX_SSE_TIMER_DELAY_MS, serverRetryMs);
    return Math.min(MAX_SSE_TIMER_DELAY_MS, maxRetryMs, serverRetryMs * 2 ** Math.min(attempt, 5));
  }
  return computeJitteredBackoffMs(attempt, maxBackoffMs);
}

function resolveNextAttempt(
  attempt: number,
  openedAt: number | null,
  receivedActivity: boolean,
  timedOut: boolean,
): number {
  if (timedOut && !receivedActivity) return attempt;
  const stayedHealthy =
    receivedActivity || (openedAt !== null && Date.now() - openedAt >= MIN_HEALTHY_STREAM_MS);
  return stayedHealthy ? 0 : attempt;
}

function linkExternalSignal(
  externalSignal: AbortSignal | null | undefined,
  attemptController: AbortController,
  onExternalAbort: () => void,
): () => void {
  if (!externalSignal) return () => undefined;
  const handleAbort = () => {
    onExternalAbort();
    attemptController.abort();
  };
  if (externalSignal.aborted) {
    handleAbort();
    return () => undefined;
  }
  externalSignal.addEventListener('abort', handleAbort, { once: true });
  return () => externalSignal.removeEventListener('abort', handleAbort);
}

interface OpenedSseResponse {
  response: Response | null;
  unlinkSignal: () => void;
}

async function openSseResponse(
  options: AuthenticatedSseOptions,
  lastEventId: string | null,
  forceRefresh: boolean,
  attemptController: AbortController,
  onExternalAbort: () => void,
): Promise<OpenedSseResponse> {
  const initCtx: SseInitContext | undefined = forceRefresh ? { forceRefresh: true } : undefined;
  const initResult = options.getInit ? await options.getInit(initCtx) : undefined;
  if (attemptController.signal.aborted) {
    return { response: null, unlinkSignal: () => undefined };
  }

  let url = options.url ?? '';
  let fetchFn: typeof fetch;
  let credentials = options.credentials ?? 'include';
  let requestInitHeaders: HeadersInit | undefined;
  let extraRequestInit: RequestInit = {};
  let externalSignal: AbortSignal | null | undefined;

  if (initResult && isPushStreamInit(initResult)) {
    url = initResult.url || url;
    fetchFn = resolveFetchCandidate(initResult.fetchFn, options.fetchFn);
    credentials = initResult.credentials ?? credentials;
    requestInitHeaders = initResult.headers;
  } else {
    fetchFn = resolveFetchCandidate(options.fetchFn, undefined);
    if (initResult) {
      const { headers, credentials: initCreds, signal: initSignal, ...rest } = initResult;
      requestInitHeaders = headers;
      if (initCreds !== undefined) credentials = initCreds;
      externalSignal = initSignal;
      extraRequestInit = rest;
    }
  }

  if (!url) {
    throw new Error('SSE stream URL is required.');
  }

  const unlinkSignal = linkExternalSignal(externalSignal, attemptController, onExternalAbort);
  if (attemptController.signal.aborted) {
    unlinkSignal();
    return { response: null, unlinkSignal: () => undefined };
  }

  const response = await fetchFn(url, {
    method: 'GET',
    ...extraRequestInit,
    headers: mergeRequestHeaders(options.headers, requestInitHeaders, lastEventId),
    credentials,
    signal: attemptController.signal,
  });

  return { response, unlinkSignal };
}

function readChunkWithAbort(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal: AbortSignal,
  setAbortReject: (fn: ((err: Error) => void) | null) => void,
): Promise<ReadableStreamReadResult<Uint8Array>> {
  if (signal.aborted) {
    return Promise.reject(new Error('SSE stream aborted.'));
  }
  return new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
    let settled = false;
    const finish = (cb: () => void) => {
      if (settled) return;
      settled = true;
      setAbortReject(null);
      cb();
    };
    setAbortReject((err) => finish(() => reject(err)));
    reader.read().then(
      (result) => finish(() => resolve(result)),
      (err) => finish(() => reject(err)),
    );
  });
}

async function readSseBody(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  isStopped: () => boolean,
  parser: SseParser,
  heartbeatTimeoutMs: number | undefined,
  onHeartbeatTimeout: () => void,
  onActivity: () => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let heartbeatTimer: ReturnType<typeof setTimeout> | null = null;
  let abortReject: ((err: Error) => void) | null = null;

  const clearHeartbeat = () => {
    if (heartbeatTimer !== null) {
      clearTimeout(heartbeatTimer);
      heartbeatTimer = null;
    }
  };

  const armHeartbeat = () => {
    clearHeartbeat();
    if (heartbeatTimeoutMs === undefined) return;
    heartbeatTimer = setTimeout(() => {
      heartbeatTimer = null;
      if (isStopped() || signal.aborted) return;
      onHeartbeatTimeout();
    }, heartbeatTimeoutMs);
  };

  const onAbort = () => {
    clearHeartbeat();
    void reader.cancel().catch(() => undefined);
    const pendingReject = abortReject;
    abortReject = null;
    pendingReject?.(new Error('SSE stream aborted.'));
  };

  if (signal.aborted) {
    onAbort();
    return;
  }
  signal.addEventListener('abort', onAbort, { once: true });

  try {
    armHeartbeat();
    while (!isStopped() && !signal.aborted) {
      const { done, value } = await readChunkWithAbort(reader, signal, (fn) => {
        abortReject = fn;
      });
      if (done) {
        parser.feed(decoder.decode());
        parser.flush();
        break;
      }
      if (value && value.byteLength > 0) {
        onActivity();
        armHeartbeat();
      }
      parser.feed(decoder.decode(value, { stream: true }));
    }
  } finally {
    abortReject = null;
    clearHeartbeat();
    signal.removeEventListener('abort', onAbort);
    void reader.cancel().catch(() => undefined);
  }
}

function normalizeStartArgs(
  arg1: AuthenticatedSseOptions | PushStreamInitProvider,
  arg2?: FetchSseHandlers,
): AuthenticatedSseOptions {
  if (typeof arg1 !== 'function') {
    return arg1;
  }
  const handlers = arg2 as FetchSseHandlers;
  return {
    getInit: arg1,
    onOpen: handlers.onOpen,
    onReconnect: handlers.onReconnect,
    onEvent: (event) => handlers.onEvent(event.event, event.data, event),
    onError: handlers.onError,
    onAuthError: handlers.onAuthError,
    onRetryChange: handlers.onRetryChange,
    onHeartbeatTimeout: handlers.onHeartbeatTimeout,
    retryOnUnauthorized: handlers.retryOnUnauthorized,
    heartbeatTimeoutMs: handlers.heartbeatTimeoutMs,
    minRetryMs: handlers.minRetryMs,
    maxRetryMs: handlers.maxRetryMs,
    maxBackoffMs: handlers.maxBackoffMs,
    maxBufferLength: handlers.maxBufferLength,
    lastEventId: handlers.lastEventId,
  };
}

interface SseStreamRuntime {
  options: AuthenticatedSseOptions;
  retryBounds: ResolvedRetryBounds;
  maxBackoffMs: number;
  heartbeatTimeoutMs: number | undefined;
  retryOnUnauthorized: boolean;
  stopped: boolean;
  hasOpenedOnce: boolean;
  lastEventId: string | null;
  serverRetryMs: number | null;
  retryTimer: ReturnType<typeof setTimeout> | null;
  activeAttemptController: AbortController | null;
  authRetriedConsecutively: boolean;
  stop: () => void;
  failClosedAuth: (status: 401 | 403) => void;
  scheduleReconnect: (attempt: number) => void;
}

async function consumeOpenStream(
  runtime: SseStreamRuntime,
  body: ReadableStream<Uint8Array>,
  attemptController: AbortController,
  onActivity: () => void,
  onTimeout: () => void,
): Promise<void> {
  const parser = createSseParser({
    maxBufferLength: runtime.options.maxBufferLength,
    minRetryMs: runtime.retryBounds.minMs,
    maxRetryMs: runtime.retryBounds.maxMs,
    onEvent: (event) => {
      onActivity();
      if (event.id !== null) runtime.lastEventId = event.id;
      runtime.options.onEvent(event);
    },
    onRetry: (nextRetryMs) => {
      runtime.serverRetryMs = nextRetryMs;
      runtime.options.onRetryChange?.(nextRetryMs);
    },
  });

  try {
    await readSseBody(
      body,
      attemptController.signal,
      () => runtime.stopped,
      parser,
      runtime.heartbeatTimeoutMs,
      onTimeout,
      onActivity,
    );
  } finally {
    const parsedId = parser.getLastEventId();
    if (parsedId !== null) runtime.lastEventId = parsedId;
  }
}

async function handleUnauthorizedAttempt(
  runtime: SseStreamRuntime,
  status: 401 | 403,
  attempt: number,
  attemptController: AbortController,
  releaseSignal: () => void,
): Promise<void> {
  if (runtime.retryOnUnauthorized && !runtime.authRetriedConsecutively) {
    runtime.authRetriedConsecutively = true;
    releaseSignal();
    if (runtime.activeAttemptController === attemptController) {
      runtime.activeAttemptController = null;
    }
    await runSseConnect(runtime, attempt, true, status);
    return;
  }
  runtime.failClosedAuth(status);
}

function invokeCallbackSafe(fn: (() => void) | undefined): void {
  if (!fn) return;
  try {
    fn();
  } catch {
    // Isolate synchronous callback errors so SSE connection lifecycle stays resilient.
  }
}

function notifySseOpen(runtime: SseStreamRuntime): void {
  const isReconnect = runtime.hasOpenedOnce;
  runtime.hasOpenedOnce = true;
  invokeCallbackSafe(runtime.options.onOpen);
  if (isReconnect && !runtime.stopped) {
    invokeCallbackSafe(runtime.options.onReconnect);
  }
}

async function consumeOpenedSseResponse(
  runtime: SseStreamRuntime,
  body: ReadableStream<Uint8Array>,
  attemptController: AbortController,
  attempt: number,
  state: { openedAt: number | null; receivedActivity: boolean; timedOut: boolean },
): Promise<void> {
  runtime.authRetriedConsecutively = false;
  state.openedAt = Date.now();
  notifySseOpen(runtime);
  if (runtime.stopped) {
    void body.cancel().catch(() => undefined);
    return;
  }
  await consumeOpenStream(
    runtime,
    body,
    attemptController,
    () => {
      state.receivedActivity = true;
    },
    () => {
      state.timedOut = true;
      invokeCallbackSafe(runtime.options.onHeartbeatTimeout);
      attemptController.abort();
    },
  );
  if (!runtime.stopped) {
    runtime.options.onError?.();
    runtime.scheduleReconnect(
      resolveNextAttempt(attempt, state.openedAt, state.receivedActivity, state.timedOut),
    );
  }
}

function isValidSseContentType(headers: Headers | undefined): boolean {
  if (!headers || typeof headers.get !== 'function') return true;
  const raw = headers.get('content-type');
  if (raw === null) return true;
  const normalized = raw.trim().toLowerCase();
  if (normalized.length === 0) return true;
  if (!normalized.startsWith('text/event-stream')) return false;
  const boundary = normalized.charAt('text/event-stream'.length);
  return boundary === '' || boundary === ';' || boundary === ' ' || boundary === '\t';
}

async function runSseConnect(
  runtime: SseStreamRuntime,
  attempt: number,
  forceRefresh: boolean,
  pendingAuthStatus: 401 | 403 | null,
): Promise<void> {
  if (runtime.stopped) return;
  const attemptController = new AbortController();
  runtime.activeAttemptController = attemptController;

  const state = { openedAt: null as number | null, receivedActivity: false, timedOut: false };
  let unlinkSignal: () => void = () => undefined;

  try {
    const opened = await openSseResponse(
      runtime.options,
      runtime.lastEventId,
      forceRefresh,
      attemptController,
      () => runtime.stop(),
    );
    unlinkSignal = opened.unlinkSignal;
    const res = opened.response;
    if (!res || runtime.stopped) return;

    if (res.status === 401 || res.status === 403) {
      void res.body?.cancel().catch(() => undefined);
      await handleUnauthorizedAttempt(runtime, res.status, attempt, attemptController, () => {
        unlinkSignal();
        unlinkSignal = () => undefined;
      });
      return;
    }

    if (!res.ok || !res.body || !isValidSseContentType(res.headers)) {
      void res.body?.cancel().catch(() => undefined);
      runtime.options.onError?.(res.status);
      runtime.scheduleReconnect(attempt);
      return;
    }

    await consumeOpenedSseResponse(runtime, res.body, attemptController, attempt, state);
  } catch {
    if (runtime.stopped) return;
    if (forceRefresh && pendingAuthStatus !== null) {
      runtime.failClosedAuth(pendingAuthStatus);
      return;
    }
    runtime.options.onError?.();
    runtime.scheduleReconnect(
      resolveNextAttempt(attempt, state.openedAt, state.receivedActivity, state.timedOut),
    );
  } finally {
    unlinkSignal();
    if (runtime.activeAttemptController === attemptController) {
      runtime.activeAttemptController = null;
    }
  }
}

function createSseStreamRuntime(options: AuthenticatedSseOptions): SseStreamRuntime {
  const retryBounds = resolveRetryBounds(options);
  const maxBackoffMs = resolveOptionalPositiveMs(options.maxBackoffMs) ?? DEFAULT_MAX_BACKOFF_MS;
  const heartbeatTimeoutMs = resolveOptionalPositiveMs(options.heartbeatTimeoutMs);
  const retryOnUnauthorized = options.retryOnUnauthorized ?? Boolean(options.getInit);

  const runtime: SseStreamRuntime = {
    options,
    retryBounds,
    maxBackoffMs,
    heartbeatTimeoutMs,
    retryOnUnauthorized,
    stopped: false,
    hasOpenedOnce: false,
    lastEventId: options.lastEventId ?? null,
    serverRetryMs: null,
    retryTimer: null,
    activeAttemptController: null,
    authRetriedConsecutively: false,
    stop: () => {
      runtime.stopped = true;
      if (runtime.retryTimer !== null) {
        clearTimeout(runtime.retryTimer);
        runtime.retryTimer = null;
      }
      if (runtime.activeAttemptController) {
        runtime.activeAttemptController.abort();
        runtime.activeAttemptController = null;
      }
    },
    failClosedAuth: (status) => {
      runtime.stop();
      options.onAuthError?.(status);
      options.onError?.(status);
    },
    scheduleReconnect: (attempt) => {
      if (runtime.stopped) return;
      if (runtime.retryTimer !== null) {
        clearTimeout(runtime.retryTimer);
      }
      const delayMs = computeReconnectDelayMs(
        attempt,
        runtime.serverRetryMs,
        retryBounds.maxMs,
        maxBackoffMs,
      );
      runtime.retryTimer = setTimeout(() => {
        runtime.retryTimer = null;
        void runSseConnect(runtime, attempt + 1, false, null);
      }, delayMs);
    },
  };

  return runtime;
}

/**
 * Opens an authenticated `fetch`-based SSE stream (sending custom `Authorization`,
 * `X-Tenant-ID`, `X-User-ID`, and `Last-Event-ID` headers that native `EventSource`
 * cannot transmit), supporting a single 401/403 forced token-refresh retry,
 * clamped `retry:` directives, and an optional silent-socket heartbeat watchdog.
 */
export function startAuthenticatedSseStream(options: AuthenticatedSseOptions): SseStreamStopFn;
export function startAuthenticatedSseStream(
  getInit: PushStreamInitProvider,
  handlers: FetchSseHandlers,
): SseStreamStopFn;
export function startAuthenticatedSseStream(
  arg1: AuthenticatedSseOptions | PushStreamInitProvider,
  arg2?: FetchSseHandlers,
): SseStreamStopFn {
  const options = normalizeStartArgs(arg1, arg2);
  const runtime = createSseStreamRuntime(options);
  void runSseConnect(runtime, 0, false, null);

  return Object.assign(runtime.stop, {
    stop: runtime.stop,
    close: runtime.stop,
    isStopped: () => runtime.stopped,
    getLastEventId: () => runtime.lastEventId,
  });
}
