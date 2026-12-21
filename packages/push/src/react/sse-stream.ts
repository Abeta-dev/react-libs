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

  for (const rawLine of block.split(/\r?\n/)) {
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
    const crlfIdx = remaining.indexOf('\r\n\r\n');
    const lfIdx = remaining.indexOf('\n\n');
    let splitIdx = -1;
    let sepLen = 0;

    if (crlfIdx !== -1 && (lfIdx === -1 || crlfIdx < lfIdx)) {
      splitIdx = crlfIdx;
      sepLen = 4;
    } else if (lfIdx !== -1) {
      splitIdx = lfIdx;
      sepLen = 2;
    } else {
      break;
    }

    if (splitIdx > maxFrameLength) {
      throw new Error('SSE frame exceeded maximum allowed buffer size.');
    }

    const block = remaining.slice(0, splitIdx);
    remaining = remaining.slice(splitIdx + sepLen);
    const frame = parseSseBlock(block);
    if (frame) onFrame(frame);
  }
  return remaining;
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
  try {
    while (!isStopped() && !signal.aborted) {
      const { done, value } = await reader.read();
      if (done) break;
      const decoded = decoder.decode(value, { stream: true });
      if (
        buffer.length + decoded.length > MAX_SSE_BUFFER_LENGTH &&
        !decoded.includes('\n') &&
        !buffer.endsWith('\n') &&
        !buffer.endsWith('\r')
      ) {
        throw new Error('SSE buffer exceeded maximum allowed size.');
      }
      buffer += decoded;
      buffer = drainSseBuffer(buffer, onFrame, MAX_SSE_BUFFER_LENGTH);
      if (buffer.length > MAX_SSE_BUFFER_LENGTH) {
        throw new Error('SSE buffer exceeded maximum allowed size.');
      }
    }
  } finally {
    void reader.cancel().catch(() => undefined);
  }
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

  const scheduleReconnect = (attempt: number) => {
    if (stopped || controller.signal.aborted) return;
    const maxDelayMs = Math.min(30_000, 1_000 * 2 ** Math.min(attempt, 5));
    // Randomized full jitter in [50, maxDelayMs) to avoid thundering-herd reconnect storms
    const delayMs = Math.max(50, Math.floor(Math.random() * maxDelayMs));
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void connect(attempt + 1);
    }, delayMs);
  };

  const connect = async (attempt: number): Promise<void> => {
    if (stopped || controller.signal.aborted) return;
    try {
      const init = await getInit();
      if (stopped || controller.signal.aborted) return;
      const res = await init.fetchFn(init.url, {
        method: 'GET',
        headers: {
          Accept: 'text/event-stream',
          ...init.headers,
          ...(lastEventId ? { 'Last-Event-ID': lastEventId } : {}),
        },
        credentials: init.credentials,
        signal: controller.signal,
      });
      if (res.status === 401 || res.status === 403) {
        stopped = true;
        handlers.onAuthError?.(res.status);
        handlers.onError?.(res.status);
        return;
      }
      if (!res.ok || !res.body) {
        handlers.onError?.(res.status);
        scheduleReconnect(attempt);
        return;
      }

      const openedAt = Date.now();
      let receivedEvent = false;
      handlers.onOpen?.();
      await readSseBody(res.body, controller.signal, () => stopped, (frame) => {
        receivedEvent = true;
        if (frame.id !== null) lastEventId = frame.id;
        handlers.onEvent(frame.eventName, frame.data);
      });

      if (!stopped && !controller.signal.aborted) {
        handlers.onError?.();
        const stayedHealthy = receivedEvent || Date.now() - openedAt >= MIN_HEALTHY_STREAM_MS;
        scheduleReconnect(stayedHealthy ? 0 : attempt);
      }
    } catch {
      if (!stopped && !controller.signal.aborted) {
        handlers.onError?.();
        scheduleReconnect(attempt);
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
