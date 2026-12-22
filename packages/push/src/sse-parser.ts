export const MAX_SSE_BUFFER_LENGTH = 256 * 1024;
export const DEFAULT_MIN_SSE_RETRY_MS = 500;
export const DEFAULT_MAX_SSE_RETRY_MS = 60_000;
export const MAX_SSE_TIMER_DELAY_MS = 2_147_483_647;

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
  /** Maximum buffered frame/line size before throwing (default: `MAX_SSE_BUFFER_LENGTH`). */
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

export interface ResolvedRetryBounds {
  minMs: number;
  maxMs: number;
}

export function resolveRetryBounds(options?: SseRetryClampOptions): ResolvedRetryBounds {
  const rawMin = options?.minRetryMs;
  const rawMax = options?.maxRetryMs;
  const minMs =
    typeof rawMin === 'number' && Number.isFinite(rawMin) && rawMin >= 0
      ? Math.min(MAX_SSE_TIMER_DELAY_MS, Math.floor(rawMin))
      : DEFAULT_MIN_SSE_RETRY_MS;
  const candidateMax =
    typeof rawMax === 'number' && Number.isFinite(rawMax) && rawMax >= 0
      ? Math.min(MAX_SSE_TIMER_DELAY_MS, Math.floor(rawMax))
      : DEFAULT_MAX_SSE_RETRY_MS;
  return { minMs, maxMs: Math.max(minMs, candidateMax) };
}

/**
 * Clamps a numeric SSE `retry:` directive into `[minMs, maxMs]` (default `500ms..60000ms`),
 * capped safely at the 32-bit `setTimeout` maximum (`2_147_483_647` ms).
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

function parseRetryDirective(value: string, bounds: ResolvedRetryBounds): number | null {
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

function parseFieldLine(rawLine: string): { field: string; value: string } {
  const colonIdx = rawLine.indexOf(':');
  const field = colonIdx === -1 ? rawLine : rawLine.slice(0, colonIdx);
  const rawValue = colonIdx === -1 ? '' : rawLine.slice(colonIdx + 1);
  const value = rawValue.startsWith(' ') ? rawValue.slice(1) : rawValue;
  return { field, value };
}

function applySseLine(rawLine: string, state: BlockParseState, bounds: ResolvedRetryBounds): void {
  if (!rawLine) return;
  if (rawLine.startsWith(':')) {
    const commentBody = rawLine.slice(1);
    state.comments.push(commentBody.startsWith(' ') ? commentBody.slice(1) : commentBody);
    return;
  }
  const { field, value } = parseFieldLine(rawLine);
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
 * Parses a single Server-Sent Events frame block into its event payload,
 * `id:`, clamped `retry:` directive, and comment lines.
 */
export function parseSseBlock(
  block: string,
  options?: SseRetryClampOptions,
): ParsedSseBlock | null {
  const bounds = resolveRetryBounds(options);
  const cleaned = block.startsWith('\uFEFF') ? block.slice(1) : block;
  const normalized = cleaned.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const state: BlockParseState = {
    eventName: 'message',
    id: null,
    retryMs: null,
    dataLines: [],
    comments: [],
  };

  for (const rawLine of normalized.split('\n')) {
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

interface IncrementalParserState {
  lineBuffer: string;
  pendingCr: boolean;
  consumedStart: boolean;
  eventName: string;
  blockId: string | null;
  blockRetryMs: number | null;
  dataLines: string[];
  pendingFrameChars: number;
  lastEventId: string | null;
  retryMs: number | null;
}

function createInitialParserState(): IncrementalParserState {
  return {
    lineBuffer: '',
    pendingCr: false,
    consumedStart: false,
    eventName: 'message',
    blockId: null,
    blockRetryMs: null,
    dataLines: [],
    pendingFrameChars: 0,
    lastEventId: null,
    retryMs: null,
  };
}

function resetPendingBlock(state: IncrementalParserState): void {
  state.eventName = 'message';
  state.blockId = null;
  state.blockRetryMs = null;
  state.dataLines = [];
  state.pendingFrameChars = 0;
}

function dispatchPendingBlock(state: IncrementalParserState, options: SseParserOptions): void {
  if (state.dataLines.length === 0) {
    resetPendingBlock(state);
    return;
  }
  const event: SseEvent = {
    event: state.eventName,
    data: state.dataLines.join('\n'),
    id: state.blockId,
    ...(state.blockRetryMs !== null ? { retry: state.blockRetryMs } : {}),
  };
  resetPendingBlock(state);
  options.onEvent(event);
}

function applyIncrementalField(
  field: string,
  value: string,
  state: IncrementalParserState,
  options: SseParserOptions,
  bounds: ResolvedRetryBounds,
  maxBufferLength: number,
): void {
  if (field === 'event') {
    state.eventName = value || 'message';
    return;
  }
  if (field === 'data') {
    state.pendingFrameChars += value.length + 1;
    if (state.pendingFrameChars > maxBufferLength) {
      resetPendingBlock(state);
      throw new Error('SSE frame exceeded maximum allowed buffer size.');
    }
    state.dataLines.push(value);
    return;
  }
  if (field === 'id' && !value.includes('\0')) {
    state.blockId = value;
    state.lastEventId = value;
    return;
  }
  if (field === 'retry') {
    const parsedRetry = parseRetryDirective(value, bounds);
    if (parsedRetry !== null) {
      state.retryMs = parsedRetry;
      state.blockRetryMs = parsedRetry;
      options.onRetry?.(parsedRetry);
    }
  }
}

function processIncrementalLine(
  line: string,
  state: IncrementalParserState,
  options: SseParserOptions,
  bounds: ResolvedRetryBounds,
  maxBufferLength: number,
): void {
  if (line.length === 0) {
    dispatchPendingBlock(state, options);
    return;
  }
  if (line.startsWith(':')) {
    const commentBody = line.slice(1);
    options.onComment?.(commentBody.startsWith(' ') ? commentBody.slice(1) : commentBody);
    return;
  }
  const { field, value } = parseFieldLine(line);
  applyIncrementalField(field, value, state, options, bounds, maxBufferLength);
}

function feedNormalizedLines(
  text: string,
  state: IncrementalParserState,
  options: SseParserOptions,
  bounds: ResolvedRetryBounds,
  maxBufferLength: number,
): void {
  let offset = 0;
  while (offset < text.length) {
    const nlIdx = text.indexOf('\n', offset);
    if (nlIdx === -1) {
      const tail = text.slice(offset);
      if (state.lineBuffer.length + tail.length > maxBufferLength) {
        state.lineBuffer = '';
        throw new Error('SSE buffer exceeded maximum allowed size.');
      }
      state.lineBuffer += tail;
      return;
    }

    const segment = text.slice(offset, nlIdx);
    if (state.lineBuffer.length + segment.length > maxBufferLength) {
      state.lineBuffer = '';
      throw new Error('SSE frame exceeded maximum allowed buffer size.');
    }
    const line = state.lineBuffer.length > 0 ? state.lineBuffer + segment : segment;
    state.lineBuffer = '';
    offset = nlIdx + 1;
    processIncrementalLine(line, state, options, bounds, maxBufferLength);
  }
}

/**
 * Creates a stateful, linear-time (`O(N)`), bounded WHATWG §9.2.6 Server-Sent Events parser
 * handling split `\r\n`, `\r\r`, leading UTF-8 BOM, multi-line `data:`, `id:`, clamped `retry:`,
 * and non-buffering comment heartbeats (`: keepalive\n`).
 */
export function createSseParser(options: SseParserOptions): SseParser {
  const maxBufferLength =
    typeof options.maxBufferLength === 'number' &&
    Number.isFinite(options.maxBufferLength) &&
    options.maxBufferLength > 0
      ? Math.floor(options.maxBufferLength)
      : MAX_SSE_BUFFER_LENGTH;
  const bounds = resolveRetryBounds(options);
  const state = createInitialParserState();

  const consumeText = (decoded: string, isEof: boolean) => {
    let raw = decoded;
    if (!state.consumedStart && raw.length > 0) {
      state.consumedStart = true;
      if (raw.startsWith('\uFEFF')) raw = raw.slice(1);
    }
    let chunk = state.pendingCr ? `\r${raw}` : raw;
    state.pendingCr = false;
    if (!isEof && chunk.endsWith('\r')) {
      state.pendingCr = true;
      chunk = chunk.slice(0, -1);
    }
    if (chunk.length === 0) return;
    const normalized = chunk.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    feedNormalizedLines(normalized, state, options, bounds, maxBufferLength);
  };

  return {
    feed: (chunk: string) => consumeText(chunk, false),
    flush: () => consumeText('', true),
    reset: () => {
      state.lineBuffer = '';
      state.pendingCr = false;
      state.consumedStart = false;
      resetPendingBlock(state);
    },
    getLastEventId: () => state.lastEventId,
    getRetryMs: () => state.retryMs,
  };
}
