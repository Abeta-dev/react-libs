import type { PushStreamInit, PushStreamInitOptions } from './types';

export const MAX_SSE_BUFFER_LENGTH = 256 * 1024;
export const DEFAULT_MIN_SSE_RETRY_MS = 500;
export const DEFAULT_MAX_SSE_RETRY_MS = 60_000;

const DEFAULT_MAX_BACKOFF_MS = 30_000;
const MIN_HEALTHY_STREAM_MS = 5_000;

/**
 * Context passed to `getInit` on each SSE connection attempt.
 */
export type SseInitContext = PushStreamInitOptions;

/**
 * Standard parsed Server-Sent Events (SSE) frame.
 */
export interface SseEvent {
  /** SSE event type (`event:` field, defaulting to `'message'`). */
  event: string;
  /** Event payload (`data:` lines joined with `'\n'`). */
  data: string;
  /** Event ID (`id:` field), or `null` if omitted. */
  id: string | null;
  /** Clamped `retry:` delay in milliseconds if supplied in the same frame block. */
  retry?: number | null | undefined;
}

/**
 * Bounds applied when clamping server-supplied SSE `retry: <ms>` directives.
 */
export interface SseRetryClampOptions {
  /** Minimum allowed reconnect delay in ms (default: `500`). */
  minRetryMs?: number | undefined;
  /** Maximum allowed reconnect delay in ms (default: `60_000`). */
  maxRetryMs?: number | undefined;
}

/**
 * Result of parsing a single normalized SSE frame block.
 */
export interface ParsedSseBlock {
  /** Parsed event when one or more `data:` lines were present; otherwise `null`. */
  event: SseEvent | null;
  /** Event ID (`id:` field without NUL) if present in the block; otherwise `null`. */
  id: string | null;
  /** Clamped `retry:` delay in ms if a valid ASCII-digit `retry:` directive was present; otherwise `null`. */
  retryMs: number | null;
  /** Comment lines (without leading `:`) encountered in the block. */
  comments: string[];
}

/**
 * Configuration for incremental `createSseParser`.
 */
export interface SseParserOptions extends SseRetryClampOptions {
  /** Maximum buffered frame size before throwing (default: `MAX_SSE_BUFFER_LENGTH`). */
  maxBufferLength?: number | undefined;
  /** Invoked for every parsed SSE event frame containing `data:`. */
  onEvent: (event: SseEvent) => void;
  /** Invoked whenever a valid `retry:` directive updates the reconnect delay. */
  onRetry?: ((retryMs: number) => void) | undefined;
  /** Invoked whenever a comment line (e.g. `: keepalive`) is parsed. */
  onComment?: ((comment: string) => void) | undefined;
}

/**
 * Stateful incremental Server-Sent Events parser.
 */
export interface SseParser {
  /** Feeds decoded text into the parser, dispatching complete frames immediately. */
  feed(chunk: string): void;
  /** Flushes trailing CR state at end-of-stream. */
  flush(): void;
  /** Clears buffered frame state without erasing `lastEventId` or `retryMs`. */
  reset(): void;
  /** Returns the most recently parsed `id:` value, or `null`. */
  getLastEventId(): string | null;
  /** Returns the most recently parsed clamped `retry:` delay in ms, or `null`. */
  getRetryMs(): number | null;
}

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

function resolveRetryBounds(options?: SseRetryClampOptions): { minMs: number; maxMs: number } {
  const rawMin = options?.minRetryMs;
  const rawMax = options?.maxRetryMs;
  const minMs =
    typeof rawMin === 'number' && Number.isFinite(rawMin) && rawMin >= 0
      ? Math.floor(rawMin)
      : DEFAULT_MIN_SSE_RETRY_MS;
  const candidateMax =
    typeof rawMax === 'number' && Number.isFinite(rawMax) && rawMax >= 0
      ? Math.floor(rawMax)
      : DEFAULT_MAX_SSE_RETRY_MS;
  return { minMs, maxMs: Math.max(minMs, candidateMax) };
}

/**
 * Clamps a numeric SSE `retry:` directive into `[minMs, maxMs]` (default `500ms..60000ms`).
 */
export function clampSseRetryMs(
  rawMs: number,
  minMs: number = DEFAULT_MIN_SSE_RETRY_MS,
  maxMs: number = DEFAULT_MAX_SSE_RETRY_MS,
): number {
  const bounds = resolveRetryBounds({ minRetryMs: minMs, maxRetryMs: maxMs });
  if (!Number.isFinite(rawMs)) {
    return rawMs > 0 ? bounds.maxMs : bounds.minMs;
  }
  const rounded = Math.floor(rawMs);
  return Math.min(bounds.maxMs, Math.max(bounds.minMs, rounded));
}

function isAsciiDigits(value: string): boolean {
  if (value.length === 0) return false;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 48 || code > 57) return false;
  }
  return true;
}

function parseRetryDirective(value: string, bounds: { minMs: number; maxMs: number }): number | null {
  if (!isAsciiDigits(value)) return null;
  if (value.length > 12) return bounds.maxMs;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return bounds.maxMs;
  return clampSseRetryMs(parsed, bounds.minMs, bounds.maxMs);
}

interface BlockParseState {
  eventName: string;
  id: string | null;
  retryMs: number | null;
  dataLines: string[];
  comments: string[];
}

function applySseLine(
  rawLine: string,
  state: BlockParseState,
  bounds: { minMs: number; maxMs: number },
): void {
  if (!rawLine) return;
  if (rawLine.startsWith(':')) {
    const commentBody = rawLine.slice(1);
    state.comments.push(commentBody.startsWith(' ') ? commentBody.slice(1) : commentBody);
    return;
  }

  const colonIdx = rawLine.indexOf(':');
  const field = colonIdx === -1 ? rawLine : rawLine.slice(0, colonIdx);
  const rawValue = colonIdx === -1 ? '' : rawLine.slice(colonIdx + 1);
  const value = rawValue.startsWith(' ') ? rawValue.slice(1) : rawValue;

  if (field === 'event') {
    state.eventName = value || 'message';
  } else if (field === 'data') {
    state.dataLines.push(value);
  } else if (field === 'id' && !value.includes('\0')) {
    state.id = value;
  } else if (field === 'retry') {
    const parsedRetry = parseRetryDirective(value, bounds);
    if (parsedRetry !== null) state.retryMs = parsedRetry;
  }
}

/**
 * Parses a single normalized (`\n`-delimited) Server-Sent Events frame block into its event payload,
 * `id:`, clamped `retry:` directive, and comment lines.
 */
export function parseSseBlock(
  block: string,
  options?: SseRetryClampOptions,
): ParsedSseBlock | null {
  const bounds = resolveRetryBounds(options);
  const state: BlockParseState = {
    eventName: 'message',
    id: null,
    retryMs: null,
    dataLines: [],
    comments: [],
  };

  for (const rawLine of block.split('\n')) {
    applySseLine(rawLine, state, bounds);
  }

  const event: SseEvent | null =
    state.dataLines.length > 0
      ? {
          event: state.eventName,
          data: state.dataLines.join('\n'),
          id: state.id,
          ...(state.retryMs !== null ? { retry: state.retryMs } : {}),
        }
      : null;

  if (event === null && state.id === null && state.retryMs === null && state.comments.length === 0) {
    return null;
  }

  return { event, id: state.id, retryMs: state.retryMs, comments: state.comments };
}

function drainSseBuffer(
  buffer: string,
  onBlock: (block: ParsedSseBlock) => void,
  maxFrameLength: number,
  retryBounds: SseRetryClampOptions,
): string {
  let remaining = buffer;
  for (;;) {
    const splitIdx = remaining.indexOf('\n\n');
    if (splitIdx === -1) {
      break;
    }
    if (splitIdx > maxFrameLength) {
      throw new Error('SSE frame exceeded maximum allowed buffer size.');
    }

    const rawBlock = remaining.slice(0, splitIdx);
    remaining = remaining.slice(splitIdx + 2);
    const parsed = parseSseBlock(rawBlock, retryBounds);
    if (parsed) onBlock(parsed);
  }
  return remaining;
}

function computeFirstFrameLength(buffer: string, normalized: string): number {
  if (buffer.endsWith('\n') && normalized.startsWith('\n')) {
    return buffer.length - 1;
  }
  const firstSep = normalized.indexOf('\n\n');
  if (firstSep === -1) {
    return buffer.length + normalized.length;
  }
  return buffer.length + firstSep;
}

function appendNormalizedSseChunk(
  buffer: string,
  normalized: string,
  onBlock: (block: ParsedSseBlock) => void,
  maxBufferLength: number,
  retryBounds: SseRetryClampOptions,
): string {
  if (!normalized) return buffer;
  if (
    buffer.length + normalized.length > maxBufferLength &&
    computeFirstFrameLength(buffer, normalized) > maxBufferLength
  ) {
    throw new Error('SSE buffer exceeded maximum allowed size.');
  }
  const next = drainSseBuffer(buffer + normalized, onBlock, maxBufferLength, retryBounds);
  if (next.length > maxBufferLength) {
    throw new Error('SSE buffer exceeded maximum allowed size.');
  }
  return next;
}

/**
 * Creates a stateful, bounded Server-Sent Events incremental parser handling split `\r\n`,
 * `\r\r`, multi-line `data:`, `id:`, clamped `retry:`, and comment heartbeats.
 */
export function createSseParser(options: SseParserOptions): SseParser {
  const maxBufferLength =
    typeof options.maxBufferLength === 'number' &&
    Number.isFinite(options.maxBufferLength) &&
    options.maxBufferLength > 0
      ? Math.floor(options.maxBufferLength)
      : MAX_SSE_BUFFER_LENGTH;
  const retryBounds: SseRetryClampOptions = {
    minRetryMs: options.minRetryMs,
    maxRetryMs: options.maxRetryMs,
  };

  let buffer = '';
  let pendingCr = false;
  let lastEventId: string | null = null;
  let retryMs: number | null = null;

  const handleBlock = (parsed: ParsedSseBlock) => {
    for (const comment of parsed.comments) {
      options.onComment?.(comment);
    }
    if (parsed.retryMs !== null) {
      retryMs = parsed.retryMs;
      options.onRetry?.(parsed.retryMs);
    }
    if (parsed.id !== null) {
      lastEventId = parsed.id;
    }
    if (parsed.event !== null) {
      options.onEvent(parsed.event);
    }
  };

  const consumeText = (decoded: string, isEof: boolean) => {
    let chunk = pendingCr ? `\r${decoded}` : decoded;
    pendingCr = false;
    if (!isEof && chunk.endsWith('\r')) {
      pendingCr = true;
      chunk = chunk.slice(0, -1);
    }
    const normalized = chunk.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    buffer = appendNormalizedSseChunk(
      buffer,
      normalized,
      handleBlock,
      maxBufferLength,
      retryBounds,
    );
  };

  return {
    feed: (chunk: string) => consumeText(chunk, false),
    flush: () => consumeText('', true),
    reset: () => {
      buffer = '';
      pendingCr = false;
    },
    getLastEventId: () => lastEventId,
    getRetryMs: () => retryMs,
  };
}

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
  return (
    typeof value === 'object' &&
    value !== null &&
    'url' in value &&
    typeof (value as { url?: unknown }).url === 'string'
  );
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

function computeJitteredBackoffMs(attempt: number, maxBackoffMs: number): number {
  const maxDelayMs = Math.min(maxBackoffMs, 1_000 * 2 ** Math.min(attempt, 5));
  return Math.max(50, Math.floor(Math.random() * maxDelayMs));
}

function computeReconnectDelayMs(
  attempt: number,
  serverRetryMs: number | null,
  maxRetryMs: number,
  maxBackoffMs: number,
): number {
  if (serverRetryMs !== null) {
    if (attempt <= 0) return serverRetryMs;
    return Math.min(maxRetryMs, serverRetryMs * 2 ** Math.min(attempt, 5));
  }
  return computeJitteredBackoffMs(attempt, maxBackoffMs);
}

function resolveNextAttempt(
  attempt: number,
  openedAt: number | null,
  receivedActivity: boolean,
  timedOut: boolean,
): number {
  if (timedOut && !receivedActivity) {
    return attempt;
  }
  const stayedHealthy =
    receivedActivity || (openedAt !== null && Date.now() - openedAt >= MIN_HEALTHY_STREAM_MS);
  return stayedHealthy ? 0 : attempt;
}

function linkExternalSignal(
  externalSignal: AbortSignal | null | undefined,
  attemptController: AbortController,
): () => void {
  if (!externalSignal) return () => undefined;
  if (externalSignal.aborted) {
    attemptController.abort();
    return () => undefined;
  }
  const onExternalAbort = () => attemptController.abort();
  externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  return () => externalSignal.removeEventListener('abort', onExternalAbort);
}

async function openSseResponse(
  options: AuthenticatedSseOptions,
  lastEventId: string | null,
  forceRefresh: boolean,
  attemptController: AbortController,
): Promise<{ response: Response | null; unlinkSignal: () => void }> {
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

  const unlinkSignal = linkExternalSignal(externalSignal, attemptController);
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

  let triggerAbort: (() => void) | null = null;
  const abortPromise = new Promise<never>((_resolve, reject) => {
    triggerAbort = () => reject(new Error('SSE stream aborted.'));
  });
  void abortPromise.catch(() => undefined);

  const onAbort = () => {
    clearHeartbeat();
    void reader.cancel().catch(() => undefined);
    triggerAbort?.();
  };

  if (signal.aborted) {
    onAbort();
    return;
  }
  signal.addEventListener('abort', onAbort, { once: true });

  try {
    armHeartbeat();
    while (!isStopped() && !signal.aborted) {
      const { done, value } = await Promise.race([reader.read(), abortPromise]);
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

function resolveOptionalPositiveMs(raw: number | undefined): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.floor(raw);
  }
  return undefined;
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
  const retryBounds = resolveRetryBounds(options);
  const maxBackoffMs =
    resolveOptionalPositiveMs(options.maxBackoffMs) ?? DEFAULT_MAX_BACKOFF_MS;
  const heartbeatTimeoutMs = resolveOptionalPositiveMs(options.heartbeatTimeoutMs);
  const retryOnUnauthorized =
    options.retryOnUnauthorized ?? Boolean(options.getInit);

  let stopped = false;
  let lastEventId: string | null = options.lastEventId ?? null;
  let serverRetryMs: number | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let activeAttemptController: AbortController | null = null;
  let authRetriedConsecutively = false;

  const isActive = () => !stopped;

  const stop = () => {
    stopped = true;
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (activeAttemptController) {
      activeAttemptController.abort();
      activeAttemptController = null;
    }
  };

  const failClosedAuth = (status: 401 | 403) => {
    stop();
    options.onAuthError?.(status);
    options.onError?.(status);
  };

  const scheduleReconnect = (attempt: number) => {
    if (!isActive()) return;
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
    }
    const delayMs = computeReconnectDelayMs(
      attempt,
      serverRetryMs,
      retryBounds.maxMs,
      maxBackoffMs,
    );
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void connect(attempt + 1, false, null);
    }, delayMs);
  };

  const consumeOpenStream = async (
    body: ReadableStream<Uint8Array>,
    attemptController: AbortController,
    onActivity: () => void,
    onTimeout: () => void,
  ): Promise<void> => {
    const parser = createSseParser({
      maxBufferLength: options.maxBufferLength,
      minRetryMs: retryBounds.minMs,
      maxRetryMs: retryBounds.maxMs,
      onEvent: (event) => {
        onActivity();
        if (event.id !== null) lastEventId = event.id;
        options.onEvent(event);
      },
      onRetry: (nextRetryMs) => {
        serverRetryMs = nextRetryMs;
        options.onRetryChange?.(nextRetryMs);
      },
    });

    await readSseBody(
      body,
      attemptController.signal,
      () => stopped,
      parser,
      heartbeatTimeoutMs,
      onTimeout,
      onActivity,
    );

    const parsedId = parser.getLastEventId();
    if (parsedId !== null) lastEventId = parsedId;
  };

  const handleUnauthorizedResponse = async (
    status: 401 | 403,
    attempt: number,
    attemptController: AbortController,
    releaseAttempt: () => void,
  ): Promise<void> => {
    if (retryOnUnauthorized && !authRetriedConsecutively) {
      authRetriedConsecutively = true;
      releaseAttempt();
      if (activeAttemptController === attemptController) {
        activeAttemptController = null;
      }
      await connect(attempt, true, status);
      return;
    }
    failClosedAuth(status);
  };

  const connect = async (
    attempt: number,
    forceRefresh: boolean,
    pendingAuthStatus: 401 | 403 | null,
  ): Promise<void> => {
    if (!isActive()) return;
    const attemptController = new AbortController();
    activeAttemptController = attemptController;

    let openedAt: number | null = null;
    let receivedActivity = false;
    let timedOut = false;
    let unlinkSignal: () => void = () => undefined;

    try {
      const opened = await openSseResponse(options, lastEventId, forceRefresh, attemptController);
      unlinkSignal = opened.unlinkSignal;
      const res = opened.response;
      if (!res || !isActive()) return;

      if (res.status === 401 || res.status === 403) {
        void res.body?.cancel().catch(() => undefined);
        await handleUnauthorizedResponse(res.status, attempt, attemptController, () => {
          unlinkSignal();
          unlinkSignal = () => undefined;
        });
        return;
      }

      if (!res.ok || !res.body) {
        void res.body?.cancel().catch(() => undefined);
        options.onError?.(res.status);
        scheduleReconnect(attempt);
        return;
      }

      authRetriedConsecutively = false;
      openedAt = Date.now();
      options.onOpen?.();

      await consumeOpenStream(
        res.body,
        attemptController,
        () => {
          receivedActivity = true;
        },
        () => {
          timedOut = true;
          options.onHeartbeatTimeout?.();
          attemptController.abort();
        },
      );

      if (isActive()) {
        options.onError?.();
        scheduleReconnect(resolveNextAttempt(attempt, openedAt, receivedActivity, timedOut));
      }
    } catch {
      if (!isActive()) return;
      if (forceRefresh && pendingAuthStatus !== null) {
        failClosedAuth(pendingAuthStatus);
        return;
      }
      options.onError?.();
      scheduleReconnect(resolveNextAttempt(attempt, openedAt, receivedActivity, timedOut));
    } finally {
      unlinkSignal();
      if (activeAttemptController === attemptController) {
        activeAttemptController = null;
      }
    }
  };

  void connect(0, false, null);

  return Object.assign(stop, {
    stop,
    close: stop,
    isStopped: () => stopped,
    getLastEventId: () => lastEventId,
  });
}
