'use client';

import type { PushStreamInit } from '../types';

export const MAX_SSE_BUFFER_LENGTH = 256 * 1024;
const MIN_HEALTHY_STREAM_MS = 5_000;

export interface FetchSseHandlers {
  onOpen?: () => void;
  onEvent: (eventName: string, data: string) => void;
  onError?: (status?: number) => void;
  onAuthError?: (status: 401 | 403) => void;
}

interface ParsedSseFrame {
  eventName: string;
  data: string;
  id: string | null;
}

function parseSseBlock(block: string): ParsedSseFrame | null {
  let eventName = 'message';
  let id: string | null = null;
  const dataLines: string[] = [];

  for (const rawLine of block.split('\n')) {
    if (!rawLine || rawLine.startsWith(':')) continue;
    const colonIdx = rawLine.indexOf(':');
    const field = colonIdx === -1 ? rawLine : rawLine.slice(0, colonIdx);
    let value = colonIdx === -1 ? '' : rawLine.slice(colonIdx + 1);
    if (value.startsWith(' ')) value = value.slice(1);

    if (field === 'event') {
      eventName = value || 'message';
    } else if (field === 'data') {
      dataLines.push(value);
    } else if (field === 'id' && !value.includes('\0')) {
      id = value;
    }
  }

  if (dataLines.length === 0) return null;
  return { eventName, data: dataLines.join('\n'), id };
}

function drainSseBuffer(
  buffer: string,
  onFrame: (frame: ParsedSseFrame) => void,
  maxFrameLength: number = MAX_SSE_BUFFER_LENGTH,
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

    const block = remaining.slice(0, splitIdx);
    remaining = remaining.slice(splitIdx + 2);
    const frame = parseSseBlock(block);
    if (frame) onFrame(frame);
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
  onFrame: (frame: ParsedSseFrame) => void,
): string {
  if (!normalized) return buffer;
  if (
    buffer.length + normalized.length > MAX_SSE_BUFFER_LENGTH &&
    computeFirstFrameLength(buffer, normalized) > MAX_SSE_BUFFER_LENGTH
  ) {
    throw new Error('SSE buffer exceeded maximum allowed size.');
  }
  const next = drainSseBuffer(buffer + normalized, onFrame, MAX_SSE_BUFFER_LENGTH);
  if (next.length > MAX_SSE_BUFFER_LENGTH) {
    throw new Error('SSE buffer exceeded maximum allowed size.');
  }
  return next;
}

async function readSseBody(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  isStopped: () => boolean,
  onFrame: (frame: ParsedSseFrame) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let pendingCr = false;

  const consumeText = (decoded: string, isEof: boolean) => {
    let chunk = pendingCr ? `\r${decoded}` : decoded;
    pendingCr = false;
    if (!isEof && chunk.endsWith('\r')) {
      pendingCr = true;
      chunk = chunk.slice(0, -1);
    }
    const normalized = chunk.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    buffer = appendNormalizedSseChunk(buffer, normalized, onFrame);
  };

  try {
    while (!isStopped() && !signal.aborted) {
      const { done, value } = await reader.read();
      if (done) {
        consumeText(decoder.decode(), true);
        break;
      }
      consumeText(decoder.decode(value, { stream: true }), false);
    }
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

function computeJitteredBackoffMs(attempt: number): number {
  const maxDelayMs = Math.min(30_000, 1_000 * 2 ** Math.min(attempt, 5));
  return Math.max(50, Math.floor(Math.random() * maxDelayMs));
}

function resolveNextAttempt(attempt: number, openedAt: number | null, receivedEvent: boolean): number {
  const stayedHealthy =
    receivedEvent || (openedAt !== null && Date.now() - openedAt >= MIN_HEALTHY_STREAM_MS);
  return stayedHealthy ? 0 : attempt;
}

async function openSseResponse(
  getInit: () => Promise<PushStreamInit>,
  lastEventId: string | null,
  signal: AbortSignal,
): Promise<Response | null> {
  const init = await getInit();
  if (signal.aborted) return null;
  return init.fetchFn(init.url, {
    method: 'GET',
    headers: {
      Accept: 'text/event-stream',
      ...init.headers,
      ...(lastEventId ? { 'Last-Event-ID': lastEventId } : {}),
    },
    credentials: init.credentials,
    signal,
  });
}

/**
 * Opens an authenticated `fetch`-based SSE stream (sending custom `Authorization`,
 * `X-Tenant-ID`, `X-User-ID`, and `Last-Event-ID` headers that native `EventSource`
 * cannot transmit) and returns a cleanup abort function.
 */
export function startAuthenticatedSseStream(
  getInit: () => Promise<PushStreamInit>,
  handlers: FetchSseHandlers,
): () => void {
  const controller = new AbortController();
  let stopped = false;
  let lastEventId: string | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const isActive = () => !stopped && !controller.signal.aborted;

  const scheduleReconnect = (attempt: number) => {
    if (!isActive()) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void connect(attempt + 1);
    }, computeJitteredBackoffMs(attempt));
  };

  const connect = async (attempt: number): Promise<void> => {
    if (!isActive()) return;
    let openedAt: number | null = null;
    let receivedEvent = false;
    try {
      const res = await openSseResponse(getInit, lastEventId, controller.signal);
      if (!res || !isActive()) return;

      if (res.status === 401 || res.status === 403) {
        void res.body?.cancel().catch(() => undefined);
        stopped = true;
        handlers.onAuthError?.(res.status);
        handlers.onError?.(res.status);
        return;
      }
      if (!res.ok || !res.body) {
        void res.body?.cancel().catch(() => undefined);
        handlers.onError?.(res.status);
        scheduleReconnect(attempt);
        return;
      }

      openedAt = Date.now();
      handlers.onOpen?.();
      await readSseBody(res.body, controller.signal, () => stopped, (frame) => {
        receivedEvent = true;
        if (frame.id !== null) lastEventId = frame.id;
        handlers.onEvent(frame.eventName, frame.data);
      });
      if (isActive()) {
        handlers.onError?.();
        scheduleReconnect(resolveNextAttempt(attempt, openedAt, receivedEvent));
      }
    } catch {
      if (isActive()) {
        handlers.onError?.();
        scheduleReconnect(resolveNextAttempt(attempt, openedAt, receivedEvent));
      }
    }
  };

  void connect(0);

  return () => {
    stopped = true;
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    controller.abort();
  };
}
