'use client';

import type { PushStreamInit } from '../types';

export interface FetchSseHandlers {
  onOpen?: () => void;
  onEvent: (eventName: string, data: string) => void;
  onError?: () => void;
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
      buffer += decoder.decode(value, { stream: true });
      buffer = drainSseBuffer(buffer, onFrame);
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
    const delayMs = Math.min(30_000, 1_000 * 2 ** Math.min(attempt, 5));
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
      if (!res.ok || !res.body) {
        handlers.onError?.();
        scheduleReconnect(attempt);
        return;
      }

      handlers.onOpen?.();
      await readSseBody(res.body, controller.signal, () => stopped, (frame) => {
        if (frame.id !== null) lastEventId = frame.id;
        handlers.onEvent(frame.eventName, frame.data);
      });

      if (!stopped && !controller.signal.aborted) {
        handlers.onError?.();
        scheduleReconnect(0);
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
