import { describe, it, expect, vi, afterEach } from 'vitest';
import * as PushRoot from '../index';
import * as PushReact from '../react/index';
import {
  DEFAULT_MAX_SSE_RETRY_MS,
  DEFAULT_MIN_SSE_RETRY_MS,
  MAX_SSE_BUFFER_LENGTH,
  clampSseRetryMs,
  createSseParser,
  createTabLeaderElection,
  parseSseBlock,
  startAuthenticatedSseStream,
  startLeaderElectedSseStream,
  type AuthenticatedSseOptions,
  type SseEvent,
  type SseStreamHandle,
} from '../react/index';

/**
 * Deterministic in-memory BroadcastChannel double that delivers messages across all
 * sibling instances opened on the same channel name (excluding the sender, matching the W3C spec).
 */
function createMockBroadcastChannelRegistry() {
  const channelsByName = new Map<string, Set<MockChannel>>();

  class MockChannel {
    readonly name: string;
    onmessage: ((event: MessageEvent) => void) | null = null;
    onmessageerror: ((event: MessageEvent) => void) | null = null;
    closed = false;

    constructor(name: string) {
      this.name = name;
      let group = channelsByName.get(name);
      if (!group) {
        group = new Set();
        channelsByName.set(name, group);
      }
      group.add(this);
    }

    postMessage(data: unknown): void {
      if (this.closed) throw new Error('Channel is closed');
      const group = channelsByName.get(this.name);
      if (!group) return;
      const cloned = structuredClone(data);
      for (const peer of Array.from(group)) {
        if (peer !== this && !peer.closed) {
          peer.onmessage?.({ data: cloned } as MessageEvent);
        }
      }
    }

    close(): void {
      this.closed = true;
      channelsByName.get(this.name)?.delete(this);
    }

    addEventListener(): void {
      // Unused in tests
    }
    removeEventListener(): void {
      // Unused in tests
    }
    dispatchEvent(): boolean {
      return true;
    }
  }

  return {
    BroadcastChannelCtor: MockChannel as unknown as new (name: string) => BroadcastChannel,
    channelsByName,
  };
}

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('@abeta.dev/push SSE exports & parser helpers', () => {
  it('exports startAuthenticatedSseStream, parser helpers, and leader election from both @abeta.dev/push and @abeta.dev/push/react', () => {
    for (const mod of [PushRoot, PushReact]) {
      expect(typeof mod.startAuthenticatedSseStream).toBe('function');
      expect(typeof mod.parseSseBlock).toBe('function');
      expect(typeof mod.createSseParser).toBe('function');
      expect(typeof mod.clampSseRetryMs).toBe('function');
      expect(typeof mod.createTabLeaderElection).toBe('function');
      expect(typeof mod.startLeaderElectedSseStream).toBe('function');
      expect(mod.MAX_SSE_BUFFER_LENGTH).toBe(256 * 1024);
      expect(mod.DEFAULT_MIN_SSE_RETRY_MS).toBe(500);
      expect(mod.DEFAULT_MAX_SSE_RETRY_MS).toBe(60_000);
    }
  });

  it('parses retry:, id:, event:, multiline data:, and comment lines and clamps retry bounds safely', () => {
    expect(clampSseRetryMs(10)).toBe(DEFAULT_MIN_SSE_RETRY_MS);
    expect(clampSseRetryMs(2_500)).toBe(2_500);
    expect(clampSseRetryMs(120_000)).toBe(DEFAULT_MAX_SSE_RETRY_MS);
    expect(clampSseRetryMs(Number.POSITIVE_INFINITY)).toBe(DEFAULT_MAX_SSE_RETRY_MS);
    expect(clampSseRetryMs(Number.NaN)).toBe(DEFAULT_MIN_SSE_RETRY_MS);

    // Retry-only control block (no data:) still extracts clamped retryMs
    const retryOnly = parseSseBlock('retry: 2500');
    expect(retryOnly).toEqual({
      event: null,
      id: null,
      retryMs: 2_500,
      comments: [],
    });

    // Out-of-range and huge retry directives clamp safely; non-digit values are ignored per WHATWG SSE
    expect(parseSseBlock('retry: 50')?.retryMs).toBe(500);
    expect(parseSseBlock('retry: 999999999999999999999')?.retryMs).toBe(60_000);
    expect(parseSseBlock('retry: -100')).toBeNull();
    expect(parseSseBlock('retry: abc')).toBeNull();
    expect(parseSseBlock('retry:  2000')).toBeNull();

    // Full block with comments, event, id, retry, and multiline data
    const full = parseSseBlock(
      ': keepalive\nid: evt-7\nevent: alert\nretry: 4200\ndata: line-1\ndata: line-2',
    );
    expect(full).toEqual({
      event: {
        event: 'alert',
        data: 'line-1\nline-2',
        id: 'evt-7',
        retry: 4_200,
      },
      id: 'evt-7',
      retryMs: 4_200,
      comments: ['keepalive'],
    });

    // Incremental parser tracks id, retry, comments, and events across split chunks
    const events: SseEvent[] = [];
    const retries: number[] = [];
    const comments: string[] = [];
    const parser = createSseParser({
      onEvent: (e) => events.push(e),
      onRetry: (ms) => retries.push(ms),
      onComment: (c) => comments.push(c),
    });

    parser.feed(': ping\r\n\r\nretry: 1800\n\nid: 99\ndata: hi\r');
    parser.feed('\n\r\n');
    parser.flush();

    expect(comments).toEqual(['ping']);
    expect(retries).toEqual([1_800]);
    expect(events).toEqual([{ event: 'message', data: 'hi', id: '99' }]);
    expect(parser.getLastEventId()).toBe('99');
    expect(parser.getRetryMs()).toBe(1_800);
    expect(MAX_SSE_BUFFER_LENGTH).toBe(256 * 1024);
  });
});

describe('startAuthenticatedSseStream 401/403 forced refresh, retry: directive, and heartbeat watchdog', () => {
  it('retries once with getInit({ forceRefresh: true }) on 401, succeeds with fresh token, and resets consecutive retry budget after 200', async () => {
    vi.useFakeTimers();
    const encoder = new TextEncoder();
    let tokenVersion = 1;
    let fetchAttempt = 0;
    const seenAuthHeaders: Array<string | undefined> = [];
    const receivedEvents: SseEvent[] = [];
    const onAuthError = vi.fn();
    const onOpen = vi.fn();

    const getInit = vi.fn(async (ctx?: { forceRefresh?: boolean }): Promise<RequestInit> => {
      if (ctx?.forceRefresh) {
        tokenVersion += 1;
      }
      return {
        headers: { Authorization: `Bearer token-v${tokenVersion}` },
      };
    });

    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
      fetchAttempt += 1;
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seenAuthHeaders.push(headers['Authorization']);

      // Attempt 1: expired token-v1 -> 401
      if (fetchAttempt === 1) {
        return new Response('Unauthorized', { status: 401 });
      }
      // Attempt 2: refreshed token-v2 -> 200 OK, delivers event and closes cleanly
      if (fetchAttempt === 2) {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode('id: e1\nevent: notification\ndata: first\n\n'));
            controller.close();
          },
        });
        return new Response(stream, { status: 200 });
      }
      // Attempt 3: reconnect hits another 401 (token-v2 expired) -> budget was reset on 200!
      if (fetchAttempt === 3) {
        return new Response('Unauthorized', { status: 401 });
      }
      // Attempt 4: refreshed token-v3 -> 200 OK, delivers second event
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode('id: e2\nevent: notification\ndata: second\n\n'));
        },
      });
      return new Response(stream, { status: 200 });
    });

    const options: AuthenticatedSseOptions = {
      url: 'https://bff.example/api/v1/notifications/stream',
      getInit,
      fetchFn: fetchMock,
      onOpen,
      onEvent: (event) => receivedEvents.push(event),
      onAuthError,
    };

    const handle: SseStreamHandle = startAuthenticatedSseStream(options);

    // First 401 -> immediate forced refresh -> 200 OK
    await vi.advanceTimersByTimeAsync(10);
    expect(receivedEvents).toEqual([{ event: 'notification', data: 'first', id: 'e1' }]);
    expect(handle.getLastEventId()).toBe('e1');
    expect(onAuthError).not.toHaveBeenCalled();

    // Advance past jittered reconnect backoff so attempt 3 triggers 401 -> attempt 4 refreshes to token-v3 -> 200 OK
    await vi.advanceTimersByTimeAsync(1_500);
    expect(receivedEvents).toEqual([
      { event: 'notification', data: 'first', id: 'e1' },
      { event: 'notification', data: 'second', id: 'e2' },
    ]);
    expect(seenAuthHeaders).toEqual([
      'Bearer token-v1',
      'Bearer token-v2',
      'Bearer token-v2',
      'Bearer token-v3',
    ]);
    expect(getInit).toHaveBeenNthCalledWith(1, undefined);
    expect(getInit).toHaveBeenNthCalledWith(2, { forceRefresh: true });
    expect(getInit).toHaveBeenNthCalledWith(3, undefined);
    expect(getInit).toHaveBeenNthCalledWith(4, { forceRefresh: true });
    expect(onAuthError).not.toHaveBeenCalled();
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(handle.isStopped()).toBe(false);

    handle.stop();
    expect(handle.isStopped()).toBe(true);
  });

  it('stops fail-closed on consecutive 401/403 responses or failed forced refresh and notifies onAuthError', async () => {
    vi.useFakeTimers();

    // Case 1: consecutive 403 -> initial + 1 forced refresh -> stop fail-closed
    const fetch403 = vi.fn<typeof fetch>(async () => new Response('Forbidden', { status: 403 }));
    const onAuthError = vi.fn();
    const onError = vi.fn();
    const getInit = vi.fn(async () => ({ headers: { Authorization: 'Bearer stale' } }));

    const handle403 = startAuthenticatedSseStream({
      url: 'https://bff.example/stream',
      getInit,
      fetchFn: fetch403,
      onEvent: vi.fn(),
      onAuthError,
      onError,
    });

    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetch403).toHaveBeenCalledTimes(2);
    expect(getInit).toHaveBeenNthCalledWith(2, { forceRefresh: true });
    expect(onAuthError).toHaveBeenCalledTimes(1);
    expect(onAuthError).toHaveBeenCalledWith(403);
    expect(onError).toHaveBeenCalledWith(403);
    expect(handle403.isStopped()).toBe(true);

    // Case 2: getInit({ forceRefresh: true }) throws -> stops fail-closed and reports initial 401
    const fetch401 = vi.fn<typeof fetch>(async () => new Response('Unauthorized', { status: 401 }));
    const onThrowAuthErr = vi.fn();
    const failingRefreshInit = vi.fn(async (ctx?: { forceRefresh?: boolean }) => {
      if (ctx?.forceRefresh) throw new Error('Refresh token revoked');
      return { headers: { Authorization: 'Bearer expired' } };
    });

    const handleThrow = startAuthenticatedSseStream({
      url: 'https://bff.example/stream',
      getInit: failingRefreshInit,
      fetchFn: fetch401,
      onEvent: vi.fn(),
      onAuthError: onThrowAuthErr,
    });

    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetch401).toHaveBeenCalledTimes(1);
    expect(failingRefreshInit).toHaveBeenCalledTimes(2);
    expect(onThrowAuthErr).toHaveBeenCalledTimes(1);
    expect(onThrowAuthErr).toHaveBeenCalledWith(401);
    expect(handleThrow.isStopped()).toBe(true);

    // Case 3: createBffPushTransport forwards { forceRefresh: true } into getHeaders
    const observedContexts: Array<{ forceRefresh?: boolean } | undefined> = [];
    const bffFetch = vi.fn<typeof fetch>(async () => new Response('', { status: 401 }));
    const transport = PushRoot.createBffPushTransport({
      baseUrl: 'https://bff.example',
      fetchFn: bffFetch,
      getHeaders: async (ctx) => {
        observedContexts.push(ctx);
        return { Authorization: ctx?.forceRefresh ? 'Bearer fresh' : 'Bearer stale' };
      },
    });
    const stopBff = startAuthenticatedSseStream(transport.getStreamInit!, {
      onEvent: vi.fn(),
      onAuthError: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(observedContexts).toEqual([undefined, { forceRefresh: true }]);
    stopBff();
  });

  it('honors clamped server retry: directive for reconnect delay', async () => {
    vi.useFakeTimers();
    const encoder = new TextEncoder();
    let connections = 0;
    const onRetryChange = vi.fn();

    const fetchMock = vi.fn<typeof fetch>(async () => {
      connections += 1;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          if (connections === 1) {
            // Send retry: 2400 directive and close cleanly
            controller.enqueue(encoder.encode('retry: 2400\ndata: hello\n\n'));
            controller.close();
          } else if (connections === 2) {
            // Send retry below minimum (50ms -> clamped to 500ms) in retry-only block and close
            controller.enqueue(encoder.encode('retry: 50\n\n'));
            controller.close();
          }
        },
      });
      return new Response(stream, { status: 200 });
    });

    const stop = startAuthenticatedSseStream({
      url: 'https://bff.example/stream',
      fetchFn: fetchMock,
      onEvent: vi.fn(),
      onRetryChange,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(connections).toBe(1);
    expect(onRetryChange).toHaveBeenCalledWith(2_400);

    // Before 2400ms elapses, must NOT reconnect
    await vi.advanceTimersByTimeAsync(2_399);
    expect(connections).toBe(1);

    // At 2400ms, reconnect #2 opens and receives retry: 50 (clamped to 500ms)
    await vi.advanceTimersByTimeAsync(1);
    expect(connections).toBe(2);
    expect(onRetryChange).toHaveBeenCalledWith(500);

    // Wait 499ms -> still 2; at 500ms -> reconnect #3 opens
    await vi.advanceTimersByTimeAsync(499);
    expect(connections).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(connections).toBe(3);

    stop();
  });

  it('aborts a stalled silent socket after heartbeatTimeoutMs and reconnects with exponential backoff, while comments reset the watchdog', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const encoder = new TextEncoder();
    const abortedSignals: boolean[] = [];
    const seenLastEventIds: Array<string | undefined> = [];
    const onHeartbeatTimeout = vi.fn();
    let stream2Controller: ReadableStreamDefaultController<Uint8Array> | null = null;
    let attempt = 0;

    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
      attempt += 1;
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seenLastEventIds.push(headers['Last-Event-ID']);
      const signal = init?.signal;
      signal?.addEventListener('abort', () => {
        abortedSignals.push(true);
      });

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          if (attempt === 2) {
            stream2Controller = controller;
            controller.enqueue(encoder.encode('id: evt-10\ndata: alive\n\n'));
          }
          // Attempts 1 and 3 stay silently stalled with zero bytes
        },
      });
      return new Response(stream, { status: 200 });
    });

    const handle = startAuthenticatedSseStream({
      url: 'https://bff.example/stream',
      fetchFn: fetchMock,
      heartbeatTimeoutMs: 5_000,
      onEvent: vi.fn(),
      onHeartbeatTimeout,
    });

    // Attempt 1 opens and stays completely silent
    await vi.advanceTimersByTimeAsync(4_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onHeartbeatTimeout).not.toHaveBeenCalled();

    // At 5_000ms, watchdog aborts attempt 1 and schedules reconnect (attempt 0 -> 0.5 * 1000 = 500ms)
    await vi.advanceTimersByTimeAsync(1);
    expect(onHeartbeatTimeout).toHaveBeenCalledTimes(1);
    expect(abortedSignals).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(500);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Attempt 2 sends comment keepalive at +3000ms -> resets watchdog timer!
    await vi.advanceTimersByTimeAsync(3_000);
    stream2Controller!.enqueue(encoder.encode(': keepalive\n\n'));

    // At +4000ms after keepalive (total 7000ms on attempt 2 > 5000ms!), still alive because comment reset watchdog!
    await vi.advanceTimersByTimeAsync(4_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(onHeartbeatTimeout).toHaveBeenCalledTimes(1);

    // +1000ms more (5000ms after last keepalive) -> watchdog fires on attempt 2
    await vi.advanceTimersByTimeAsync(1_000);
    expect(onHeartbeatTimeout).toHaveBeenCalledTimes(2);
    expect(abortedSignals).toHaveLength(2);

    // Reconnect attempt 3 carries Last-Event-ID: evt-10 from attempt 2
    await vi.advanceTimersByTimeAsync(500);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(seenLastEventIds[2]).toBe('evt-10');

    // Attempt 3 stalls silently -> backoff escalates (attempt 1 -> 0.5 * 2000 = 1000ms)
    await vi.advanceTimersByTimeAsync(5_000);
    expect(onHeartbeatTimeout).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(500);
    expect(fetchMock).toHaveBeenCalledTimes(3); // Not yet at 500ms
    await vi.advanceTimersByTimeAsync(500);
    expect(fetchMock).toHaveBeenCalledTimes(4); // Reconnected at 1000ms

    handle.close();
  });
});

describe('createTabLeaderElection & startLeaderElectedSseStream', () => {
  it('elects a single leader, promotes follower immediately on leader close, promotes on lease expiry, and resolves simultaneous claims', async () => {
    vi.useFakeTimers();
    const { BroadcastChannelCtor } = createMockBroadcastChannelRegistry();
    const storage = createMemoryStorage();
    let clock = 1_000;
    const now = () => clock;

    const tabAChanges: boolean[] = [];
    const tabBChanges: boolean[] = [];

    const tabA = createTabLeaderElection({
      channelName: 'sse-test-election',
      leaseMs: 3_000,
      heartbeatMs: 1_000,
      tabId: 'tab-a',
      onLeaderChange: (v) => tabAChanges.push(v),
      broadcastChannelCtor: BroadcastChannelCtor,
      storage,
      now,
    });
    const tabB = createTabLeaderElection({
      channelName: 'sse-test-election',
      leaseMs: 3_000,
      heartbeatMs: 1_000,
      tabId: 'tab-b',
      onLeaderChange: (v) => tabBChanges.push(v),
      broadcastChannelCtor: BroadcastChannelCtor,
      storage,
      now,
    });

    expect(tabA.isLeader()).toBe(true);
    expect(tabA.isFallbackMode).toBe(false);
    expect(tabB.isLeader()).toBe(false);
    expect(tabAChanges).toEqual([true]);
    expect(tabBChanges).toEqual([]);

    // Leader resigns gracefully -> Tab B promotes immediately without waiting for leaseMs
    tabA.stop();
    expect(tabA.isLeader()).toBe(false);
    expect(tabB.isLeader()).toBe(true);
    expect(tabAChanges).toEqual([true, false]);
    expect(tabBChanges).toEqual([true]);

    // Simulate Tab B crashing without resigning: open Tab C, advance clock past leaseMs
    const tabCChanges: boolean[] = [];
    const tabC = createTabLeaderElection({
      channelName: 'sse-test-election',
      leaseMs: 3_000,
      heartbeatMs: 1_000,
      tabId: 'tab-c',
      onLeaderChange: (v) => tabCChanges.push(v),
      broadcastChannelCtor: BroadcastChannelCtor,
      storage,
      now,
    });
    expect(tabC.isLeader()).toBe(false);

    // Freeze Tab B by overwriting lease as expired without calling tabB.stop()
    storage.setItem(
      'abeta_tab_leader:sse-test-election',
      JSON.stringify({ leaderId: 'tab-b', expiresAt: clock - 1 }),
    );
    tabB.destroy(); // Stop Tab B timers after simulating expiry
    clock += 4_000;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(tabC.isLeader()).toBe(true);
    expect(tabCChanges).toEqual([true]);
    tabC.stop();
  });

  it('fans out SSE events from the sole leader socket to followers and resumes Last-Event-ID on leader failover', async () => {
    vi.useFakeTimers();
    const encoder = new TextEncoder();
    const { BroadcastChannelCtor } = createMockBroadcastChannelRegistry();
    const storage = createMemoryStorage();

    const leaderEvents: SseEvent[] = [];
    const followerEvents: SseEvent[] = [];
    const followerOpen = vi.fn();
    const seenLastEventIds: Array<string | undefined> = [];
    const streamControllers: Array<ReadableStreamDefaultController<Uint8Array>> = [];

    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seenLastEventIds.push(headers['Last-Event-ID']);
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          streamControllers.push(controller);
        },
      });
      return new Response(stream, { status: 200 });
    });

    const tab1 = startLeaderElectedSseStream({
      url: 'https://bff.example/api/v1/notifications/stream',
      channelName: 'notifications-fanout',
      leaseMs: 3_000,
      heartbeatMs: 1_000,
      tabId: 'tab-1',
      fetchFn: fetchMock,
      broadcastChannelCtor: BroadcastChannelCtor,
      storage,
      onEvent: (e) => leaderEvents.push(e),
    });

    const tab2 = startLeaderElectedSseStream({
      url: 'https://bff.example/api/v1/notifications/stream',
      channelName: 'notifications-fanout',
      leaseMs: 3_000,
      heartbeatMs: 1_000,
      tabId: 'tab-2',
      fetchFn: fetchMock,
      broadcastChannelCtor: BroadcastChannelCtor,
      storage,
      onOpen: followerOpen,
      onEvent: (e) => followerEvents.push(e),
    });

    await vi.advanceTimersByTimeAsync(10);

    // Only Tab 1 (the leader) opened an HTTP socket!
    expect(tab1.isLeader()).toBe(true);
    expect(tab2.isLeader()).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(followerOpen).toHaveBeenCalledTimes(1);

    // Server emits an event -> both Tab 1 (leader) and Tab 2 (follower) receive it!
    streamControllers[0]!.enqueue(
      encoder.encode('id: evt-101\nevent: notification\ndata: {"unread_count":4}\n\n'),
    );
    await vi.advanceTimersByTimeAsync(10);

    expect(leaderEvents).toEqual([
      { event: 'notification', data: '{"unread_count":4}', id: 'evt-101' },
    ]);
    expect(followerEvents).toEqual([
      { event: 'notification', data: '{"unread_count":4}', id: 'evt-101' },
    ]);
    expect(tab2.getLastEventId()).toBe('evt-101');

    // Close Tab 1 -> Tab 2 promotes seamlessly and opens the SSE stream with Last-Event-ID: evt-101
    tab1.stop();
    await vi.advanceTimersByTimeAsync(10);

    expect(tab1.isLeader()).toBe(false);
    expect(tab2.isLeader()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(seenLastEventIds).toEqual([undefined, 'evt-101']);

    // New event on Tab 2's socket is received cleanly
    streamControllers[1]!.enqueue(
      encoder.encode('id: evt-102\nevent: notification\ndata: {"unread_count":5}\n\n'),
    );
    await vi.advanceTimersByTimeAsync(10);
    expect(followerEvents).toHaveLength(2);
    expect(followerEvents[1]).toEqual({
      event: 'notification',
      data: '{"unread_count":5}',
      id: 'evt-102',
    });

    tab2.stop();
  });

  it('fans out SSE_ERROR / SSE_AUTH_ERROR to followers, answers late-joining SSE_STATUS_QUERY, and resolves simultaneous split-brain claims deterministically', async () => {
    vi.useFakeTimers();
    const { BroadcastChannelCtor, channelsByName } = createMockBroadcastChannelRegistry();
    const storage = createMemoryStorage();

    // 1. Simultaneous split-brain: tab-z claims first while tab-a sends a competing LEADER_CLAIM
    const tabZ = createTabLeaderElection({
      channelName: 'split-brain-ch',
      leaseMs: 5_000,
      heartbeatMs: 2_000,
      tabId: 'tab-z',
      broadcastChannelCtor: BroadcastChannelCtor,
      storage,
    });
    expect(tabZ.isLeader()).toBe(true);

    // Simulate competing LEADER_CLAIM from lexicographically smaller tab-a -> tab-z must step down
    const peerChannel = new BroadcastChannelCtor('split-brain-ch');
    peerChannel.postMessage({
      type: 'LEADER_CLAIM',
      leaderId: 'tab-a',
      expiresAt: Date.now() + 5_000,
    });
    expect(tabZ.isLeader()).toBe(false);
    peerChannel.close();
    tabZ.stop();

    // 2. Late-joining follower receives SSE_OPEN via SSE_STATUS_QUERY, and receives fanned-out SSE_AUTH_ERROR
    const lateOpen = vi.fn();
    const lateAuthErr = vi.fn();
    const lateErr = vi.fn();
    let call = 0;
    const fetchMock = vi.fn<typeof fetch>(async () => {
      call += 1;
      if (call === 1) {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            // Close after 500ms so next reconnect hits 401
            setTimeout(() => controller.close(), 500);
          },
        });
        return new Response(stream, { status: 200 });
      }
      return new Response('Unauthorized', { status: 401 });
    });

    const leader = startLeaderElectedSseStream({
      url: 'https://bff.example/stream',
      channelName: 'late-join-fanout',
      tabId: 'tab-1',
      getInit: () => ({ headers: new Headers([['Authorization', 'Bearer tok']]) }),
      fetchFn: fetchMock,
      broadcastChannelCtor: BroadcastChannelCtor,
      storage,
      onEvent: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(10);
    expect(leader.isLeader()).toBe(true);

    // Tab 2 joins AFTER leader is already open -> receives SSE_OPEN via SSE_STATUS_QUERY
    const follower = startLeaderElectedSseStream({
      url: 'https://bff.example/stream',
      channelName: 'late-join-fanout',
      tabId: 'tab-2',
      fetchFn: fetchMock,
      broadcastChannelCtor: BroadcastChannelCtor,
      storage,
      onOpen: lateOpen,
      onError: lateErr,
      onAuthError: lateAuthErr,
      onEvent: vi.fn(),
    });
    expect(lateOpen).toHaveBeenCalledTimes(1);

    // Leader stream closes -> reconnect hits 401 -> forced refresh hits 401 -> fans out SSE_AUTH_ERROR to follower
    await vi.advanceTimersByTimeAsync(5_000);
    expect(lateErr).toHaveBeenCalled();
    expect(lateAuthErr).toHaveBeenCalledWith(401);
    expect(channelsByName.get('late-join-fanout')?.size).toBe(2);

    leader.stop();
    follower.stop();
  });

  it('falls back cleanly to single-tab mode when BroadcastChannel is unavailable and stays SSR-safe when window is undefined', async () => {
    const originalWindow = globalThis.window;
    const originalBroadcastChannel = globalThis.BroadcastChannel;

    // 1. Browser without BroadcastChannel -> single-tab fallback mode elects leader immediately
    Object.defineProperty(globalThis, 'BroadcastChannel', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    try {
      const changes: boolean[] = [];
      const fallback = createTabLeaderElection({
        channelName: 'fallback-ch',
        onLeaderChange: (v) => changes.push(v),
      });
      expect(fallback.isFallbackMode).toBe(true);
      expect(fallback.isLeader()).toBe(true);
      expect(changes).toEqual([true]);
      fallback.stop();
      expect(fallback.isLeader()).toBe(false);
      expect(changes).toEqual([true, false]);

      const fetchFallback = vi.fn<typeof fetch>(async () => {
        const stream = new ReadableStream<Uint8Array>({ start() {} });
        return new Response(stream, { status: 200 });
      });
      const fallbackStream = startLeaderElectedSseStream({
        url: 'https://bff.example/stream',
        fetchFn: fetchFallback,
        onEvent: vi.fn(),
      });
      expect(fallbackStream.isLeader()).toBe(true);
      await Promise.resolve();
      expect(fetchFallback).toHaveBeenCalledTimes(1);
      fallbackStream.stop();
    } finally {
      Object.defineProperty(globalThis, 'BroadcastChannel', {
        configurable: true,
        writable: true,
        value: originalBroadcastChannel,
      });
    }

    // 2. SSR (typeof window === 'undefined') -> zero BroadcastChannel, zero fetch, zero timers
    const bcSpy = vi.fn();
    const fetchSsr = vi.fn<typeof fetch>();
    Object.defineProperty(globalThis, 'BroadcastChannel', {
      configurable: true,
      writable: true,
      value: bcSpy,
    });
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    try {
      const ssrElection = createTabLeaderElection({ channelName: 'ssr-ch' });
      expect(ssrElection.isFallbackMode).toBe(true);
      expect(ssrElection.isLeader()).toBe(false);
      expect(bcSpy).not.toHaveBeenCalled();
      ssrElection.stop();

      const ssrStream = startLeaderElectedSseStream({
        url: 'https://bff.example/stream',
        fetchFn: fetchSsr,
        onEvent: vi.fn(),
      });
      expect(ssrStream.isLeader()).toBe(false);
      expect(bcSpy).not.toHaveBeenCalled();
      expect(fetchSsr).not.toHaveBeenCalled();
      ssrStream.stop();
    } finally {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        writable: true,
        value: originalWindow,
      });
      Object.defineProperty(globalThis, 'BroadcastChannel', {
        configurable: true,
        writable: true,
        value: originalBroadcastChannel,
      });
    }
  });

  it('handles non-buffering single-newline keepalive comments, UTF-8 BOM, oversized frame bounds, and go-libs/sse wire frames', () => {
    const events: SseEvent[] = [];
    const comments: string[] = [];
    const retries: number[] = [];

    const parser = createSseParser({
      maxBufferLength: 64,
      onEvent: (ev) => events.push(ev),
      onComment: (c) => comments.push(c),
      onRetry: (ms) => retries.push(ms),
    });

    // Leading UTF-8 BOM + go-libs/sse initial retry handshake + 20 single-newline comments (> 64 bytes total!)
    parser.feed('\uFEFFretry: 3000\n\n');
    for (let i = 0; i < 20; i += 1) {
      parser.feed(': keepalive\n');
    }
    parser.feed('id: go-1\nevent: delta\ndata: line1\ndata: line2\n\n');

    expect(retries).toEqual([3_000]);
    expect(comments).toHaveLength(20);
    expect(comments[0]).toBe('keepalive');
    expect(events).toEqual([{ event: 'delta', data: 'line1\nline2', id: 'go-1' }]);
    expect(parser.getLastEventId()).toBe('go-1');

    // Oversized data frame still fails closed on maxBufferLength
    expect(() => parser.feed(`data: ${'x'.repeat(100)}\n\n`)).toThrow(/maximum allowed/i);
  });

  it('clamps 32-bit timer overflows, stops cleanly on external AbortSignal, and preserves id:-only cursors on timeout', async () => {
    vi.useFakeTimers();
    const encoder = new TextEncoder();

    // 32-bit setTimeout overflow cap in clampSseRetryMs
    expect(clampSseRetryMs(9_000_000_000, 500, 9_000_000_000)).toBe(2_147_483_647);

    // 1. Pre-aborted external AbortSignal stops the stream cleanly (isStopped() === true)
    const preAborted = new AbortController();
    preAborted.abort();
    const fetchNever = vi.fn<typeof fetch>();
    const abortedHandle = startAuthenticatedSseStream({
      url: 'https://bff.example/stream',
      getInit: () => ({ signal: preAborted.signal }),
      fetchFn: fetchNever,
      onEvent: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(10);
    expect(fetchNever).not.toHaveBeenCalled();
    expect(abortedHandle.isStopped()).toBe(true);

    // 2. id:-only block followed by heartbeat timeout preserves lastEventId on reconnect
    let attempt = 0;
    const seenIds: Array<string | undefined> = [];
    const fetchIdOnly = vi.fn<typeof fetch>(async (_url, init) => {
      attempt += 1;
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seenIds.push(headers['Last-Event-ID']);
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          if (attempt === 1) {
            controller.enqueue(encoder.encode('id: cursor-only-42\n\n'));
          }
        },
      });
      return new Response(stream, { status: 200 });
    });

    const idHandle = startAuthenticatedSseStream({
      url: 'https://bff.example/stream',
      fetchFn: fetchIdOnly,
      heartbeatTimeoutMs: 2_000,
      onEvent: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(idHandle.getLastEventId()).toBe('cursor-only-42');
    await vi.advanceTimersByTimeAsync(1_500);
    expect(seenIds[1]).toBe('cursor-only-42');
    idHandle.stop();
  });

  it('clamps heartbeatMs < leaseMs, steps down immediately on conflicting storage writes, and carries lastEventId to late-joining followers', async () => {
    vi.useFakeTimers();
    const encoder = new TextEncoder();
    const { BroadcastChannelCtor } = createMockBroadcastChannelRegistry();
    const storage = createMemoryStorage();
    let clock = 10_000;
    const now = () => clock;

    // 1. Misconfigured heartbeatMs >= leaseMs clamps below leaseMs so leader stays healthy
    const clampedLeader = createTabLeaderElection({
      channelName: 'clamped-hb-ch',
      leaseMs: 1_000,
      heartbeatMs: 5_000,
      tabId: 'tab-clamped',
      broadcastChannelCtor: BroadcastChannelCtor,
      storage,
      now,
    });
    expect(clampedLeader.isLeader()).toBe(true);
    clock += 600;
    await vi.advanceTimersByTimeAsync(600);
    // Heartbeat fired at <= 500ms and renewed lease past 10_600
    const renewed = JSON.parse(storage.getItem('abeta_tab_leader:clamped-hb-ch') ?? '{}') as {
      expiresAt: number;
    };
    expect(renewed.expiresAt).toBeGreaterThan(clock);

    // Conflicting storage event while leader immediately steps down without waiting for heartbeat
    const conflictingLease = JSON.stringify({ leaderId: 'tab-other', expiresAt: clock + 5_000 });
    storage.setItem('abeta_tab_leader:clamped-hb-ch', conflictingLease);
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: 'abeta_tab_leader:clamped-hb-ch',
        newValue: conflictingLease,
      }),
    );
    expect(clampedLeader.isLeader()).toBe(false);
    clampedLeader.stop();

    // 2. Late-joining follower receives leader's lastEventId on SSE_STATUS_QUERY -> SSE_OPEN
    const seenLastIds: Array<string | undefined> = [];
    const controllers: Array<ReadableStreamDefaultController<Uint8Array>> = [];
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seenLastIds.push(headers['Last-Event-ID']);
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controllers.push(controller);
        },
      });
      return new Response(stream, { status: 200 });
    });

    const leader = startLeaderElectedSseStream({
      url: 'https://bff.example/stream',
      channelName: 'late-cursor-ch',
      tabId: 'tab-1',
      fetchFn: fetchMock,
      broadcastChannelCtor: BroadcastChannelCtor,
      storage,
      onEvent: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(10);
    controllers[0]!.enqueue(encoder.encode('id: evt-500\ndata: before-join\n\n'));
    await vi.advanceTimersByTimeAsync(10);
    expect(leader.getLastEventId()).toBe('evt-500');

    // Tab 2 joins AFTER evt-500 was already delivered; leader then closes before any new event
    const lateFollower = startLeaderElectedSseStream({
      url: 'https://bff.example/stream',
      channelName: 'late-cursor-ch',
      tabId: 'tab-2',
      fetchFn: fetchMock,
      broadcastChannelCtor: BroadcastChannelCtor,
      storage,
      onEvent: vi.fn(),
    });
    expect(lateFollower.getLastEventId()).toBe('evt-500');

    leader.stop();
    await vi.advanceTimersByTimeAsync(10);
    expect(lateFollower.isLeader()).toBe(true);
    expect(seenLastIds).toEqual([undefined, 'evt-500']);
    lateFollower.stop();
  });

  it('isolates leader election and SSE fan-out across multi-tenant channelScope namespaces and fires onReconnect on drops and failover', async () => {
    vi.useFakeTimers();
    const encoder = new TextEncoder();
    const { BroadcastChannelCtor, channelsByName } = createMockBroadcastChannelRegistry();
    const storage = createMemoryStorage();

    const tenantAEvents: SseEvent[] = [];
    const tenantAFollowerEvents: SseEvent[] = [];
    const tenantBEvents: SseEvent[] = [];
    const leaderAReconnect = vi.fn();
    const followerAReconnect = vi.fn();
    const leaderBReconnect = vi.fn();
    const controllersByScope = new Map<string, ReadableStreamDefaultController<Uint8Array>[]>();

    const makeScopedFetch = (scopeLabel: string) =>
      vi.fn<typeof fetch>(async () => {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const list = controllersByScope.get(scopeLabel) ?? [];
            list.push(controller);
            controllersByScope.set(scopeLabel, list);
          },
        });
        return new Response(stream, { status: 200 });
      });

    const fetchA = makeScopedFetch('tenant-a');
    const fetchB = makeScopedFetch('tenant-b');

    const tabA1 = startLeaderElectedSseStream({
      url: 'https://bff.example/stream?t=a',
      channelScope: 'tenant-a:user-1',
      leaseMs: 3_000,
      heartbeatMs: 1_000,
      tabId: 'a-1',
      fetchFn: fetchA,
      broadcastChannelCtor: BroadcastChannelCtor,
      storage,
      onEvent: (e) => tenantAEvents.push(e),
      onReconnect: leaderAReconnect,
    });
    const tabA2 = startLeaderElectedSseStream({
      url: 'https://bff.example/stream?t=a',
      channelScope: 'tenant-a:user-1',
      leaseMs: 3_000,
      heartbeatMs: 1_000,
      tabId: 'a-2',
      fetchFn: fetchA,
      broadcastChannelCtor: BroadcastChannelCtor,
      storage,
      onEvent: (e) => tenantAFollowerEvents.push(e),
      onReconnect: followerAReconnect,
    });
    const tabB1 = startLeaderElectedSseStream({
      url: 'https://bff.example/stream?t=b',
      channelScope: 'tenant-b:user-2',
      leaseMs: 3_000,
      heartbeatMs: 1_000,
      tabId: 'b-1',
      fetchFn: fetchB,
      broadcastChannelCtor: BroadcastChannelCtor,
      storage,
      onEvent: (e) => tenantBEvents.push(e),
      onReconnect: leaderBReconnect,
    });

    await vi.advanceTimersByTimeAsync(10);

    // Distinct scopes elect independent leaders and use collision-free encoded BroadcastChannel + localStorage keys
    expect(tabA1.isLeader()).toBe(true);
    expect(tabA2.isLeader()).toBe(false);
    expect(tabB1.isLeader()).toBe(true);
    expect(channelsByName.has('abeta-push-sse:scope:tenant-a%3Auser-1')).toBe(true);
    expect(channelsByName.has('abeta-push-sse:scope:tenant-b%3Auser-2')).toBe(true);
    expect(storage.map.has('abeta_tab_leader:abeta-push-sse:leader:tenant-a%3Auser-1')).toBe(true);
    expect(storage.map.has('abeta_tab_leader:abeta-push-sse:leader:tenant-b%3Auser-2')).toBe(true);

    // Initial open MUST NOT invoke onReconnect
    expect(leaderAReconnect).not.toHaveBeenCalled();
    expect(followerAReconnect).not.toHaveBeenCalled();
    expect(leaderBReconnect).not.toHaveBeenCalled();

    // Events in tenant-a fan out to tabA2 ONLY and NEVER cross-bleed into tenant-b
    controllersByScope.get('tenant-a')![0]!.enqueue(
      encoder.encode('id: a-1\nevent: notification\ndata: {"scope":"a"}\n\n'),
    );
    await vi.advanceTimersByTimeAsync(10);
    expect(tenantAEvents).toHaveLength(1);
    expect(tenantAFollowerEvents).toHaveLength(1);
    expect(tenantBEvents).toHaveLength(0);

    // Simulate 25s edge close on tenant-a leader -> reconnects -> fires onReconnect on BOTH leader & follower (NOT tenant-b)
    controllersByScope.get('tenant-a')![0]!.close();
    await vi.advanceTimersByTimeAsync(1_500);
    expect(leaderAReconnect).toHaveBeenCalledTimes(1);
    expect(followerAReconnect).toHaveBeenCalledTimes(1);
    expect(leaderBReconnect).not.toHaveBeenCalled();

    // Closing tabA1 promotes tabA2 -> tabA2 opens a fresh socket and fires onReconnect for failover reconciliation
    tabA1.stop();
    await vi.advanceTimersByTimeAsync(10);
    expect(tabA2.isLeader()).toBe(true);
    expect(followerAReconnect).toHaveBeenCalledTimes(2);

    tabA2.stop();
    tabB1.stop();
  });

  it('fires onReconnect in startAuthenticatedSseStream only after initial 2xx open (not on first open or first 401 refresh)', async () => {
    vi.useFakeTimers();
    const encoder = new TextEncoder();
    let calls = 0;
    const onOpen = vi.fn();
    const onReconnect = vi.fn();

    const fetchMock = vi.fn<typeof fetch>(async () => {
      calls += 1;
      if (calls === 1) return new Response('Unauthorized', { status: 401 });
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode(`id: c-${calls}\ndata: ok\n\n`));
          if (calls === 2) controller.close();
        },
      });
      return new Response(stream, { status: 200 });
    });

    const stop = startAuthenticatedSseStream({
      url: 'https://bff.example/stream',
      getInit: async () => ({ headers: { Authorization: 'Bearer tok' } }),
      fetchFn: fetchMock,
      onOpen,
      onReconnect,
      onEvent: vi.fn(),
    });

    // Call 1 (401) -> Call 2 (200 OK, first open) -> onOpen=1, onReconnect=0
    await vi.advanceTimersByTimeAsync(10);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onReconnect).toHaveBeenCalledTimes(0);

    // Call 2 closed -> reconnects as Call 3 (200 OK) -> onOpen=2, onReconnect=1
    await vi.advanceTimersByTimeAsync(1_500);
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(onReconnect).toHaveBeenCalledTimes(1);

    stop();
  });

  it('prevents channelScope :leader collisions, scopes custom storageKey, strips control chars, and isolates throwing onOpen/onReconnect callbacks', async () => {
    vi.useFakeTimers();
    const encoder = new TextEncoder();
    const { BroadcastChannelCtor, channelsByName } = createMockBroadcastChannelRegistry();
    const storage = createMemoryStorage();

    const makeStreamFetch = () => {
      const controllers: ReadableStreamDefaultController<Uint8Array>[] = [];
      const fetchFn = vi.fn<typeof fetch>(async () => {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controllers.push(controller);
          },
        });
        return new Response(stream, { status: 200 });
      });
      return { fetchFn, controllers };
    };

    const s1 = makeStreamFetch();
    const s2 = makeStreamFetch();

    // Adversarial scope "foo:leader" MUST NOT collide with scope "foo"'s election channel,
    // and custom storageKey MUST be scoped per channelScope!
    const tabFoo = startLeaderElectedSseStream({
      url: 'https://bff.example/stream',
      channelName: 'ch',
      channelScope: 'foo',
      storageKey: 'custom_lease',
      tabId: 'tab-foo',
      fetchFn: s1.fetchFn,
      broadcastChannelCtor: BroadcastChannelCtor,
      storage,
      onEvent: vi.fn(),
    });
    const tabFooLeader = startLeaderElectedSseStream({
      url: 'https://bff.example/stream',
      channelName: 'ch',
      channelScope: 'foo:leader\u0000\u001f\u007f',
      storageKey: 'custom_lease',
      tabId: 'tab-foo-leader',
      fetchFn: s2.fetchFn,
      broadcastChannelCtor: BroadcastChannelCtor,
      storage,
      onEvent: vi.fn(),
    });

    await vi.advanceTimersByTimeAsync(10);
    expect(tabFoo.isLeader()).toBe(true);
    expect(tabFooLeader.isLeader()).toBe(true);
    expect(channelsByName.has('ch:scope:foo')).toBe(true);
    expect(channelsByName.has('ch:leader:foo')).toBe(true);
    expect(channelsByName.has('ch:scope:foo%3Aleader')).toBe(true);
    expect(channelsByName.has('ch:leader:foo%3Aleader')).toBe(true);
    expect(storage.map.has('custom_lease:scope:foo')).toBe(true);
    expect(storage.map.has('custom_lease:scope:foo%3Aleader')).toBe(true);
    tabFoo.stop();
    tabFooLeader.stop();

    // Throwing onOpen / onReconnect callbacks MUST NOT break SSE streaming, and stop() inside onOpen prevents onReconnect!
    const receivedEvents: SseEvent[] = [];
    let openCalls = 0;
    const onReconnectSpy = vi.fn(() => {
      throw new Error('user reconnect bug');
    });
    const s3 = makeStreamFetch();
    const resilientStop = startAuthenticatedSseStream({
      url: 'https://bff.example/stream',
      fetchFn: s3.fetchFn,
      onOpen: () => {
        openCalls += 1;
        throw new Error('user onOpen bug');
      },
      onReconnect: onReconnectSpy,
      onEvent: (ev) => receivedEvents.push(ev),
    });

    await vi.advanceTimersByTimeAsync(10);
    expect(openCalls).toBe(1);
    s3.controllers[0]!.enqueue(encoder.encode('id: e-1\ndata: alive\n\n'));
    await vi.advanceTimersByTimeAsync(10);
    expect(receivedEvents).toEqual([{ event: 'message', data: 'alive', id: 'e-1' }]);

    // Close stream -> reconnects -> throwing onOpen & onReconnect STILL allow events to flow
    s3.controllers[0]!.close();
    await vi.advanceTimersByTimeAsync(1_500);
    expect(openCalls).toBe(2);
    expect(onReconnectSpy).toHaveBeenCalledTimes(1);
    s3.controllers[1]!.enqueue(encoder.encode('id: e-2\ndata: still-alive\n\n'));
    await vi.advanceTimersByTimeAsync(10);
    expect(receivedEvents).toHaveLength(2);
    resilientStop();

    // Calling stop() synchronously inside onOpen on reconnect suppresses onReconnect
    const suppressedReconnect = vi.fn();
    let stopOnSecondOpen: SseStreamStopFn | null = null;
    let secondOpenCount = 0;
    const s4 = makeStreamFetch();
    stopOnSecondOpen = startAuthenticatedSseStream({
      url: 'https://bff.example/stream',
      fetchFn: s4.fetchFn,
      onOpen: () => {
        secondOpenCount += 1;
        if (secondOpenCount === 2) {
          stopOnSecondOpen?.();
        }
      },
      onReconnect: suppressedReconnect,
      onEvent: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(10);
    s4.controllers[0]!.close();
    await vi.advanceTimersByTimeAsync(1_500);
    expect(secondOpenCount).toBe(2);
    expect(suppressedReconnect).not.toHaveBeenCalled();

    // Leader throwing inside onOpen still broadcasts SSE_OPEN to follower tabs before throwing
    const order: string[] = [];
    const s5 = makeStreamFetch();
    const leader5 = startLeaderElectedSseStream({
      url: 'https://bff.example/stream',
      channelName: 'throw-open-fanout',
      tabId: 'tab-l5',
      fetchFn: s5.fetchFn,
      broadcastChannelCtor: BroadcastChannelCtor,
      storage,
      onOpen: () => {
        order.push('leader-open');
        throw new Error('leader onOpen error');
      },
      onEvent: vi.fn(),
    });
    const follower5 = startLeaderElectedSseStream({
      url: 'https://bff.example/stream',
      channelName: 'throw-open-fanout',
      tabId: 'tab-f5',
      fetchFn: s5.fetchFn,
      broadcastChannelCtor: BroadcastChannelCtor,
      storage,
      onOpen: () => order.push('follower-open'),
      onEvent: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(10);
    expect(order).toEqual(['follower-open', 'leader-open']);
    leader5.stop();
    follower5.stop();
  });

  it('supports typed post/onMessage cross-tab bus isolated from internal LEADER_* frames and cleans up on destroy/close', () => {
    const { BroadcastChannelCtor } = createMockBroadcastChannelRegistry();
    const storage = createMemoryStorage();

    interface SyncMsg {
      kind: 'INVALIDATE' | 'PING';
      version: number;
    }

    const receivedA: SyncMsg[] = [];
    const receivedB: SyncMsg[] = [];
    const receivedB2: SyncMsg[] = [];

    const tabA = createTabLeaderElection({
      channelName: 'typed-bus-ch',
      tabId: 'tab-a',
      broadcastChannelCtor: BroadcastChannelCtor,
      storage,
    });
    const tabB = createTabLeaderElection({
      channelName: 'typed-bus-ch',
      tabId: 'tab-b',
      broadcastChannelCtor: BroadcastChannelCtor,
      storage,
    });

    const unsubA = tabA.onMessage<SyncMsg>((m) => receivedA.push(m));
    const unsubB = tabB.onMessage<SyncMsg>((m) => receivedB.push(m));
    // Throwing listener must not break sibling listeners
    tabB.onMessage(() => {
      throw new Error('listener failure');
    });
    tabB.onMessage<SyncMsg>((m) => receivedB2.push(m));

    // App messages flow cross-tab only (sender does not echo to itself)
    tabA.post<SyncMsg>({ kind: 'INVALIDATE', version: 42 });
    expect(receivedA).toEqual([]);
    expect(receivedB).toEqual([{ kind: 'INVALIDATE', version: 42 }]);
    expect(receivedB2).toEqual([{ kind: 'INVALIDATE', version: 42 }]);

    // Posting an object shaped like internal LEADER_RESIGN cannot spoof leader election
    expect(tabA.isLeader()).toBe(true);
    expect(tabB.isLeader()).toBe(false);
    tabB.post({ type: 'LEADER_RESIGN', leaderId: 'tab-a' });
    expect(tabA.isLeader()).toBe(true);
    expect(tabB.isLeader()).toBe(false);
    expect(receivedA).toEqual([{ type: 'LEADER_RESIGN', leaderId: 'tab-a' } as unknown as SyncMsg]);

    // Unsubscribing stops delivery to that listener while keeping others active
    unsubB();
    unsubB(); // idempotent
    tabA.post<SyncMsg>({ kind: 'PING', version: 2 });
    expect(receivedB).toHaveLength(1);
    expect(receivedB2).toHaveLength(2);

    // Internal LEADER_RESIGN on close() must NOT be delivered to app onMessage listeners
    unsubA();
    tabA.close();
    expect(tabB.isLeader()).toBe(true);
    expect(receivedB2).toHaveLength(2);

    // After destroy/close, post & onMessage are inert
    tabB.destroy();
    const afterStop = vi.fn();
    const unsubAfter = tabB.onMessage(afterStop);
    tabB.post({ kind: 'PING', version: 99 });
    unsubAfter();
    expect(afterStop).not.toHaveBeenCalled();
  });

  it('automatically falls back to localStorage storage-event leader election and message bus when BroadcastChannel is unavailable', async () => {
    vi.useFakeTimers();
    const originalBroadcastChannel = globalThis.BroadcastChannel;
    Object.defineProperty(globalThis, 'BroadcastChannel', {
      configurable: true,
      writable: true,
      value: undefined,
    });

    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');

    // Storage adapter that mirrors real cross-tab browser `storage` events on window
    const map = new Map<string, string>();
    const dispatchStorage = (key: string, oldValue: string | null, newValue: string | null) => {
      window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue }));
    };
    const crossTabStorage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        const prev = map.get(key) ?? null;
        map.set(key, value);
        dispatchStorage(key, prev, value);
      },
      removeItem: (key: string) => {
        const prev = map.get(key) ?? null;
        map.delete(key);
        dispatchStorage(key, prev, null);
      },
    };

    try {
      const tab1Msgs: Array<{ event: string }> = [];
      const tab2Msgs: Array<{ event: string }> = [];

      const tab1 = createTabLeaderElection({
        channelName: 'ls-fallback-bus',
        tabId: 'ls-1',
        storage: crossTabStorage,
      });
      const tab2 = createTabLeaderElection({
        channelName: 'ls-fallback-bus',
        tabId: 'ls-2',
        storage: crossTabStorage,
      });

      expect(tab1.isFallbackMode).toBe(true);
      expect(tab2.isFallbackMode).toBe(true);
      expect(tab1.isLeader()).toBe(true);
      expect(tab2.isLeader()).toBe(false);

      tab1.onMessage<{ event: string }>((m) => tab1Msgs.push(m));
      tab2.onMessage<{ event: string }>((m) => tab2Msgs.push(m));

      // Consecutive identical payloads AND undefined payloads both deliver cleanly
      tab1.post({ event: 'refresh' });
      tab1.post({ event: 'refresh' });
      expect(tab1Msgs).toEqual([]);
      expect(tab2Msgs).toEqual([{ event: 'refresh' }, { event: 'refresh' }]);
      const undefinedSeen: unknown[] = [];
      const unsubUndef = tab2.onMessage((m) => undefinedSeen.push(m));
      tab1.post(undefined);
      expect(undefinedSeen).toEqual([undefined]);
      unsubUndef();

      // StorageEvent originating from a different storageArea is ignored
      const foreignStorage = {
        getItem: () => null,
        setItem: () => undefined,
        removeItem: () => undefined,
        clear: () => undefined,
        key: () => null,
        length: 0,
      } as Storage;
      const foreignEvt = new StorageEvent('storage', {
        key: 'abeta_tab_leader:ls-fallback-bus:bus',
        newValue: JSON.stringify({
          __abetaTabBus: 1,
          type: 'TAB_BUS_MESSAGE',
          senderId: 'ls-1',
          payload: { event: 'foreign-should-ignore' },
        }),
      });
      Object.defineProperty(foreignEvt, 'storageArea', { value: foreignStorage });
      window.dispatchEvent(foreignEvt);
      // tab2Msgs has 2 refresh messages + 1 undefined message; foreignStorage event must be ignored
      expect(tab2Msgs).toHaveLength(3);
      expect(tab2Msgs[2]).toBeUndefined();

      // Bus key is cleaned up immediately after posting
      expect(map.has('abeta_tab_leader:ls-fallback-bus:bus')).toBe(false);

      // Leader close() resigns via storage removal -> Tab 2 promotes immediately via storage event
      tab1.close();
      expect(tab1.isLeader()).toBe(false);
      expect(tab2.isLeader()).toBe(true);

      // Also verify startLeaderElectedSseStream fans out over localStorage fallback
      const encoder = new TextEncoder();
      const controllers: Array<ReadableStreamDefaultController<Uint8Array>> = [];
      const fetchFn = vi.fn<typeof fetch>(async () => {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controllers.push(controller);
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        });
      });

      const sseLeaderEvents: SseEvent[] = [];
      const sseFollowerEvents: SseEvent[] = [];
      const sse1 = startLeaderElectedSseStream({
        url: 'https://bff.example/stream',
        channelName: 'ls-sse-fanout',
        tabId: 'sse-1',
        storage: crossTabStorage,
        fetchFn,
        onEvent: (e) => sseLeaderEvents.push(e),
      });
      const sse2 = startLeaderElectedSseStream({
        url: 'https://bff.example/stream',
        channelName: 'ls-sse-fanout',
        tabId: 'sse-2',
        storage: crossTabStorage,
        fetchFn,
        onEvent: (e) => sseFollowerEvents.push(e),
      });

      await vi.advanceTimersByTimeAsync(10);
      expect(fetchFn).toHaveBeenCalledTimes(1);
      controllers[0]!.enqueue(encoder.encode('id: ls-e1\ndata: via-storage\n\n'));
      await vi.advanceTimersByTimeAsync(10);
      expect(sseLeaderEvents).toEqual([{ event: 'message', data: 'via-storage', id: 'ls-e1' }]);
      expect(sseFollowerEvents).toEqual([{ event: 'message', data: 'via-storage', id: 'ls-e1' }]);

      // Distinct channelName streams sharing electionChannelName must NOT cross-bleed or accept spoofed app bus frames
      const ordersEvents: SseEvent[] = [];
      const alertsEvents: SseEvent[] = [];
      const sharedElectionBusMsgs: unknown[] = [];
      const sharedElectionWatcher = createTabLeaderElection({
        channelName: 'shared-elec',
        tabId: 'elec-watcher',
        storage: crossTabStorage,
      });
      sharedElectionWatcher.onMessage((m) => sharedElectionBusMsgs.push(m));

      const ordersStream = startLeaderElectedSseStream({
        url: 'https://bff.example/orders',
        channelName: 'orders-stream',
        electionChannelName: 'shared-elec',
        tabId: 'ord-follower',
        storage: crossTabStorage,
        fetchFn,
        onEvent: (e) => ordersEvents.push(e),
      });
      const alertsStream = startLeaderElectedSseStream({
        url: 'https://bff.example/alerts',
        channelName: 'alerts-stream',
        electionChannelName: 'shared-elec',
        tabId: 'alt-follower',
        storage: crossTabStorage,
        fetchFn,
        onEvent: (e) => alertsEvents.push(e),
      });
      // App posting a forged SSE_EVENT frame on the shared election bus must NOT spoof SSE subscribers
      sharedElectionWatcher.post({
        type: 'SSE_EVENT',
        senderId: 'spoof-tab',
        event: { event: 'message', data: 'forged', id: 'f-1' },
      });
      // Posting a valid SSE envelope for orders-stream must NOT bleed into alerts-stream or election bus
      crossTabStorage.setItem(
        'abeta_tab_leader:sse_fanout:orders-stream',
        JSON.stringify({
          __abetaSseFanout: 1,
          channel: 'orders-stream',
          seq: 1,
          ts: Date.now(),
          message: {
            type: 'SSE_EVENT',
            senderId: 'ord-leader',
            event: { event: 'order', data: 'ord-123', id: 'o-1' },
          },
        }),
      );
      expect(ordersEvents).toEqual([{ event: 'order', data: 'ord-123', id: 'o-1' }]);
      expect(alertsEvents).toEqual([]);
      expect(sharedElectionBusMsgs).toEqual([]);

      ordersStream.stop();
      alertsStream.stop();
      sharedElectionWatcher.stop();
      sse1.stop();
      sse2.stop();
      tab2.destroy();

      // Every registered window storage listener is cleaned up on destroy/close
      const addedStorage = addSpy.mock.calls.filter(([type]) => type === 'storage').length;
      const removedStorage = removeSpy.mock.calls.filter(([type]) => type === 'storage').length;
      expect(addedStorage).toBeGreaterThan(0);
      expect(removedStorage).toBe(addedStorage);
    } finally {
      Object.defineProperty(globalThis, 'BroadcastChannel', {
        configurable: true,
        writable: true,
        value: originalBroadcastChannel,
      });
    }
  });

  it('validates Content-Type text/event-stream case-insensitively and forwards credentials modes cleanly in startAuthenticatedSseStream', async () => {
    vi.useFakeTimers();
    const encoder = new TextEncoder();

    // 1. Accepts mixed/upper-case Content-Type with leading/trailing whitespace and charset parameters
    const seenCredentials: Array<RequestCredentials | undefined> = [];
    const events: SseEvent[] = [];
    const onOpen = vi.fn();
    const onError = vi.fn();

    const makeValidFetch = (contentType: string) =>
      vi.fn<typeof fetch>(async (_url, init) => {
        seenCredentials.push(init?.credentials);
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode('id: ct-1\ndata: ok\n\n'));
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { 'Content-Type': contentType },
        });
      });

    for (const [mode, contentType] of [
      ['same-origin', 'TEXT/EVENT-STREAM; charset=utf-8'],
      ['include', '  Text/Event-Stream ; charset=UTF-8 '],
      ['omit', 'text/event-stream'],
    ] as const) {
      const fetchFn = makeValidFetch(contentType);
      const stop = startAuthenticatedSseStream({
        url: 'https://bff.example/stream',
        credentials: mode,
        fetchFn,
        onOpen,
        onError,
        onEvent: (e) => events.push(e),
      });
      await vi.advanceTimersByTimeAsync(10);
      stop();
    }

    expect(seenCredentials).toEqual(['same-origin', 'include', 'omit']);
    expect(onOpen).toHaveBeenCalledTimes(3);
    expect(onError).not.toHaveBeenCalled();
    expect(events).toHaveLength(3);

    // 2. Rejects HTTP 200 responses with non-SSE Content-Type (HTML login fallback, JSON, spoofed prefix, malformed trailer)
    for (const badType of [
      'text/html; charset=utf-8',
      'application/json',
      'text/event-stream-evil',
      'text/event-stream evil-garbage',
    ]) {
      const badOpen = vi.fn();
      const badError = vi.fn();
      const badFetch = vi.fn<typeof fetch>(async () => {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode('<html>Login</html>'));
            controller.close();
          },
        });
        return new Response(stream, { status: 200, headers: { 'Content-Type': badType } });
      });
      const stopBad = startAuthenticatedSseStream({
        url: 'https://bff.example/stream',
        fetchFn: badFetch,
        onOpen: badOpen,
        onError: badError,
        onEvent: vi.fn(),
      });
      await vi.advanceTimersByTimeAsync(10);
      expect(badOpen).not.toHaveBeenCalled();
      expect(badError).toHaveBeenCalledWith(200);
      stopBad();
    }

    // 2b. Handles mock headers.get('content-type') returning undefined without throwing
    const undefHeaderOpen = vi.fn();
    const undefHeaderFetch = vi.fn<typeof fetch>(async () => {
      const stream = new ReadableStream<Uint8Array>({ start() {} });
      return {
        ok: true,
        status: 200,
        body: stream,
        headers: { get: () => undefined as unknown as string | null } as unknown as Headers,
      } as unknown as Response;
    });
    const stopUndefHeader = startAuthenticatedSseStream({
      url: 'https://bff.example/stream',
      fetchFn: undefHeaderFetch,
      onOpen: undefHeaderOpen,
      onEvent: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(10);
    expect(undefHeaderOpen).toHaveBeenCalledTimes(1);
    stopUndefHeader();

    // 3. getInit credentials override and startLeaderElectedSseStream credentials forwarding
    const overrideCreds: Array<RequestCredentials | undefined> = [];
    const overrideFetch = vi.fn<typeof fetch>(async (_url, init) => {
      overrideCreds.push(init?.credentials);
      return new Response(new ReadableStream<Uint8Array>({ start() {} }), {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    });
    const stopOverride = startAuthenticatedSseStream({
      url: 'https://bff.example/stream',
      credentials: 'include',
      getInit: () => ({ credentials: 'same-origin' }),
      fetchFn: overrideFetch,
      onEvent: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(10);
    stopOverride();

    const { BroadcastChannelCtor } = createMockBroadcastChannelRegistry();
    const stopLeaderCreds = startLeaderElectedSseStream({
      url: 'https://bff.example/stream',
      channelName: 'creds-leader-ch',
      credentials: 'omit',
      fetchFn: overrideFetch,
      broadcastChannelCtor: BroadcastChannelCtor,
      storage: createMemoryStorage(),
      onEvent: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(10);
    stopLeaderCreds();

    expect(overrideCreds).toEqual(['same-origin', 'omit']);
  });
});
