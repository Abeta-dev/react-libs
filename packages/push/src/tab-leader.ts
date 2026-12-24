import {
  startAuthenticatedSseStream,
  type AuthenticatedSseOptions,
  type SseEvent,
  type SseStreamHandle,
  type SseStreamStopFn,
} from './sse-stream';
import {
  LEASE_STORAGE_PREFIX,
  applyScopedName,
  clearOwnedLease,
  closeChannelSafe,
  createSseFallbackStorageBus,
  extractAuthenticatedSseOptions,
  generateTabId,
  isTabBusEnvelope,
  isValidSseEvent,
  openBroadcastChannelSafe,
  postChannelSafe,
  publishStorageBusMessage,
  readLeaseRecord,
  resolveElectionChannelName,
  resolveHeartbeatIntervalMs,
  resolvePositiveDuration,
  resolveStorage,
  safeInvokeCallback,
  sanitizeChannelScope,
  writeLeaseRecord,
  type BroadcastChannelCtor,
  type StorageLike,
  type TabBusEnvelope,
} from './tab-leader-utils';

export type { BroadcastChannelCtor, StorageLike };

const DEFAULT_LEASE_MS = 10_000;
const DEFAULT_SSE_CHANNEL = 'abeta-push-sse';

type LeaderChannelMessage =
  | { type: 'LEADER_CLAIM'; leaderId: string; expiresAt: number }
  | { type: 'LEADER_HEARTBEAT'; leaderId: string; expiresAt: number }
  | { type: 'LEADER_RESIGN'; leaderId: string };

interface BusListenerEntry {
  readonly fn: (msg: unknown) => void;
}

type SseFanoutMessage =
  | {
      type: 'SSE_OPEN';
      senderId: string;
      lastEventId?: string | null | undefined;
      reconnected?: boolean | undefined;
    }
  | { type: 'SSE_EVENT'; senderId: string; event: SseEvent }
  | { type: 'SSE_ERROR'; senderId: string; status?: number | undefined }
  | { type: 'SSE_AUTH_ERROR'; senderId: string; status: 401 | 403 }
  | { type: 'SSE_STATUS_QUERY'; senderId: string };

/**
 * Shared timing, identity, and browser environment options for cross-tab leader election.
 */
export interface TabLeaderSharedOptions {
  /** Lease duration in ms before an unrenewed leader is considered expired (default: `10_000`). */
  leaseMs?: number | undefined;
  /** Heartbeat renewal / expiry-check interval in ms (clamped strictly below `leaseMs`). */
  heartbeatMs?: number | undefined;
  /** Optional deterministic tab identifier (auto-generated when omitted). */
  tabId?: string | undefined;
  /** Optional custom `localStorage` key (defaults to `abeta_tab_leader:${channelName}`). */
  storageKey?: string | undefined;
  /**
   * Optional multi-tenant / multi-user scope suffix applied to the `BroadcastChannel` name
   * and default `localStorage` lease key (e.g. `"tenant-a:user-1"`) so tabs belonging to
   * different tenants or sessions never share leader leases or cross-bleed SSE events.
   */
  channelScope?: string | undefined;
  /** Invoked whenever this tab gains (`true`) or loses (`false`) leadership. */
  onLeaderChange?: ((isLeader: boolean) => void) | undefined;
  /** Optional injectable `BroadcastChannel` constructor (defaults to `globalThis.BroadcastChannel` in browser; pass `null` to force `localStorage` fallback). */
  broadcastChannelCtor?: BroadcastChannelCtor | null | undefined;
  /** Optional injectable `Storage` implementation (defaults to `window.localStorage` in browser). */
  storage?: StorageLike | undefined;
  /** Optional clock provider in ms (defaults to `Date.now`). */
  now?: (() => number) | undefined;
}

/**
 * Configuration for cross-tab `createTabLeaderElection`.
 */
export interface TabLeaderElectionOptions extends TabLeaderSharedOptions {
  /** Shared `BroadcastChannel` and lease namespace. */
  channelName: string;
}

/**
 * Control handle returned by `createTabLeaderElection`.
 */
export interface TabLeaderElectionHandle {
  /** Stable identifier for this tab instance. */
  readonly tabId: string;
  /** Returns `true` while this tab holds the leader lease. */
  isLeader: () => boolean;
  /** `true` when operating in SSR inert mode, `localStorage`-only fallback mode, or single-tab fallback mode. */
  readonly isFallbackMode: boolean;
  /**
   * Broadcasts a typed JSON-serializable application message to sibling tabs on the same
   * scoped channel (structured-cloneable on `BroadcastChannel`; serialized via `JSON.stringify`
   * when falling back to `localStorage` `storage` events). Cleanly separated from internal
   * `LEADER_*` frames.
   */
  post: <TMsg = unknown>(msg: TMsg) => void;
  /**
   * Subscribes to application messages broadcast by sibling tabs via `post()`.
   * Never receives internal `LEADER_*` frames or messages posted by this tab.
   * Returns an idempotent unsubscribe function; all listeners are cleared on `stop()`/`destroy()`/`close()`.
   */
  onMessage: <TMsg = unknown>(listener: (msg: TMsg) => void) => () => void;
  /** Releases leadership (if held), notifies peers, and cleans up all timers/channels/listeners. */
  stop: () => void;
  /** Alias for `stop()`. */
  destroy: () => void;
  /** Alias for `stop()`. */
  close: () => void;
}

/**
 * Options for `startLeaderElectedSseStream`, combining authenticated SSE streaming with
 * cross-tab leader election and `BroadcastChannel` event fan-out.
 */
export interface LeaderElectedSseOptions extends AuthenticatedSseOptions, TabLeaderSharedOptions {
  /** Shared `BroadcastChannel` name for SSE event fan-out (default: `'abeta-push-sse'`). */
  channelName?: string | undefined;
  /** Separate `BroadcastChannel` name for leader election (default: `${channelName}:leader`). */
  electionChannelName?: string | undefined;
}

/**
 * Control handle returned by `startLeaderElectedSseStream`.
 */
export interface LeaderElectedSseStreamHandle extends SseStreamHandle {
  /** Stable identifier for this tab instance. */
  readonly tabId: string;
  /** Returns `true` if this tab currently owns the live HTTP SSE connection. */
  isLeader: () => boolean;
}

/**
 * Callable cleanup function with attached `LeaderElectedSseStreamHandle` methods.
 */
export type LeaderElectedSseStreamStopFn = (() => void) & LeaderElectedSseStreamHandle;

function createSingleTabFallbackHandle(
  tabId: string,
  isServerSsr: boolean,
  onLeaderChange: ((isLeader: boolean) => void) | undefined,
): TabLeaderElectionHandle {
  let leader = !isServerSsr;
  let stopped = false;

  if (leader) {
    onLeaderChange?.(true);
  }

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (leader) {
      leader = false;
      onLeaderChange?.(false);
    }
  };

  const noop = () => undefined;

  return {
    tabId,
    isLeader: () => leader,
    isFallbackMode: true,
    post: noop,
    onMessage: () => noop,
    stop,
    destroy: stop,
    close: stop,
  };
}

interface ElectionRuntime {
  readonly tabId: string;
  readonly storage: StorageLike;
  readonly storageKey: string;
  readonly busStorageKey: string;
  readonly leaseMs: number;
  readonly now: () => number;
  readonly onLeaderChange: ((isLeader: boolean) => void) | undefined;
  readonly messageListeners: Set<BusListenerEntry>;
  channel: BroadcastChannel | null;
  busSeq: number;
  leader: boolean;
  stopped: boolean;
  heartbeatTimer: ReturnType<typeof setInterval> | null;
}

function dispatchBusPayload(rt: ElectionRuntime, payload: unknown): void {
  if (rt.stopped || rt.messageListeners.size === 0) return;
  for (const entry of Array.from(rt.messageListeners)) {
    if (rt.stopped) break;
    if (!rt.messageListeners.has(entry)) continue;
    try {
      entry.fn(payload);
    } catch {
      // Isolate user message listener exceptions so sibling listeners and leader election stay healthy.
    }
  }
}

function dispatchStorageBusRaw(rt: ElectionRuntime, rawValue: string): void {
  try {
    const parsed: unknown = JSON.parse(rawValue);
    if (!isTabBusEnvelope(parsed) || parsed.senderId === rt.tabId) return;
    dispatchBusPayload(rt, parsed.payload);
  } catch {
    // Ignore malformed external storage payloads
  }
}

function postBusMessage(rt: ElectionRuntime, msg: unknown): void {
  if (rt.stopped) return;
  if (rt.channel) {
    postChannelSafe(rt.channel, {
      __abetaTabBus: 1,
      type: 'TAB_BUS_MESSAGE',
      senderId: rt.tabId,
      payload: msg,
    } satisfies TabBusEnvelope);
    return;
  }
  rt.busSeq += 1;
  publishStorageBusMessage(rt.storage, rt.busStorageKey, {
    __abetaTabBus: 1,
    type: 'TAB_BUS_MESSAGE',
    senderId: rt.tabId,
    seq: rt.busSeq,
    ts: rt.now(),
    payload: msg,
  } satisfies TabBusEnvelope);
}

function subscribeBusMessage<TMsg>(
  rt: ElectionRuntime,
  listener: (msg: TMsg) => void,
): () => void {
  if (rt.stopped) return () => undefined;
  const entry: BusListenerEntry = { fn: listener as (msg: unknown) => void };
  rt.messageListeners.add(entry);
  return () => {
    rt.messageListeners.delete(entry);
  };
}

function setElectionLeader(rt: ElectionRuntime, next: boolean): void {
  if (rt.leader === next) return;
  rt.leader = next;
  rt.onLeaderChange?.(next);
}

function renewOwnLease(rt: ElectionRuntime, timestamp: number): void {
  const expiresAt = timestamp + rt.leaseMs;
  if (!writeLeaseRecord(rt.storage, rt.storageKey, { leaderId: rt.tabId, expiresAt })) {
    setElectionLeader(rt, false);
    return;
  }
  postChannelSafe(rt.channel, {
    type: 'LEADER_HEARTBEAT',
    leaderId: rt.tabId,
    expiresAt,
  } satisfies LeaderChannelMessage);
}

function tryAcquireOrRenewLease(rt: ElectionRuntime): void {
  if (rt.stopped) return;
  const timestamp = rt.now();
  const current = readLeaseRecord(rt.storage, rt.storageKey);

  if (rt.leader) {
    if (current && current.leaderId !== rt.tabId && current.expiresAt > timestamp) {
      setElectionLeader(rt, false);
      return;
    }
    renewOwnLease(rt, timestamp);
    return;
  }

  if (current && current.leaderId !== rt.tabId && current.expiresAt > timestamp) {
    return;
  }

  const expiresAt = timestamp + rt.leaseMs;
  if (!writeLeaseRecord(rt.storage, rt.storageKey, { leaderId: rt.tabId, expiresAt })) {
    return;
  }
  const verified = readLeaseRecord(rt.storage, rt.storageKey);
  if (verified?.leaderId !== rt.tabId) {
    return;
  }
  setElectionLeader(rt, true);
  postChannelSafe(rt.channel, {
    type: 'LEADER_CLAIM',
    leaderId: rt.tabId,
    expiresAt,
  } satisfies LeaderChannelMessage);
}

function resolvePeerLeaderMessage(rt: ElectionRuntime, peerId: string): void {
  if (!rt.leader) return;
  const timestamp = rt.now();
  const current = readLeaseRecord(rt.storage, rt.storageKey);
  const otherOwnsLiveLease = current?.leaderId === peerId && current.expiresAt > timestamp;

  if (otherOwnsLiveLease || peerId < rt.tabId) {
    setElectionLeader(rt, false);
  } else {
    renewOwnLease(rt, timestamp);
  }
}

function resignElectionIfLeader(rt: ElectionRuntime): void {
  if (!rt.leader) return;
  clearOwnedLease(rt.storage, rt.storageKey, rt.tabId);
  setElectionLeader(rt, false);
  postChannelSafe(rt.channel, {
    type: 'LEADER_RESIGN',
    leaderId: rt.tabId,
  } satisfies LeaderChannelMessage);
}

function attachElectionListeners(rt: ElectionRuntime): () => void {
  const handleChannelMessage = (event: MessageEvent) => {
    if (rt.stopped) return;
    if (isTabBusEnvelope(event.data)) {
      if (event.data.senderId !== rt.tabId) {
        dispatchBusPayload(rt, event.data.payload);
      }
      return;
    }
    const msg = event.data as Partial<LeaderChannelMessage> | null;
    if (!msg || typeof msg.type !== 'string' || typeof msg.leaderId !== 'string') return;
    if (msg.leaderId === rt.tabId) return;

    if (msg.type === 'LEADER_RESIGN') {
      if (!rt.leader) tryAcquireOrRenewLease(rt);
      return;
    }
    if (msg.type === 'LEADER_CLAIM' || msg.type === 'LEADER_HEARTBEAT') {
      resolvePeerLeaderMessage(rt, msg.leaderId);
    }
  };

  if (rt.channel) {
    rt.channel.onmessage = handleChannelMessage;
  }

  const onStorageEvent = (event: StorageEvent) => {
    if (rt.stopped) return;
    if (event.storageArea && event.storageArea !== rt.storage) return;
    if (event.key === rt.busStorageKey) {
      if (!rt.channel && typeof event.newValue === 'string') {
        dispatchStorageBusRaw(rt, event.newValue);
      }
      return;
    }
    if (event.key !== null && event.key !== rt.storageKey) return;
    if (rt.leader) {
      const current = readLeaseRecord(rt.storage, rt.storageKey);
      if (current && current.leaderId !== rt.tabId && current.expiresAt > rt.now()) {
        setElectionLeader(rt, false);
      } else if (event.newValue === null) {
        tryAcquireOrRenewLease(rt);
      }
      return;
    }
    if (event.newValue === null) {
      tryAcquireOrRenewLease(rt);
    }
  };

  const onPageExit = () => resignElectionIfLeader(rt);
  const hasWindow = typeof window !== 'undefined' && typeof window.addEventListener === 'function';
  if (hasWindow) {
    window.addEventListener('storage', onStorageEvent);
    window.addEventListener('pagehide', onPageExit);
    window.addEventListener('beforeunload', onPageExit);
  }

  return () => {
    if (hasWindow) {
      window.removeEventListener('storage', onStorageEvent);
      window.removeEventListener('pagehide', onPageExit);
      window.removeEventListener('beforeunload', onPageExit);
    }
  };
}

function createElectionRuntime(
  options: TabLeaderElectionOptions,
  tabId: string,
  storage: StorageLike,
): { rt: ElectionRuntime; heartbeatMs: number } {
  const encodedScope = sanitizeChannelScope(options.channelScope);
  const scopedChannelName = applyScopedName(options.channelName, encodedScope, 'scope');
  const scopedStorageKey = options.storageKey
    ? applyScopedName(options.storageKey, encodedScope, 'scope')
    : `${LEASE_STORAGE_PREFIX}${scopedChannelName}`;
  const leaseMs = resolvePositiveDuration(options.leaseMs, DEFAULT_LEASE_MS, 50);

  return {
    heartbeatMs: resolveHeartbeatIntervalMs(leaseMs, options.heartbeatMs),
    rt: {
      tabId,
      storage,
      storageKey: scopedStorageKey,
      busStorageKey: `${scopedStorageKey}:bus`,
      leaseMs,
      now: options.now ?? Date.now,
      onLeaderChange: options.onLeaderChange,
      messageListeners: new Set<BusListenerEntry>(),
      channel: openBroadcastChannelSafe(options.broadcastChannelCtor, scopedChannelName),
      busSeq: 0,
      leader: false,
      stopped: false,
      heartbeatTimer: null,
    },
  };
}

/**
 * SSR-safe cross-tab leader election and typed cross-tab message bus powered by
 * `BroadcastChannel` and a `localStorage` heartbeat lease, with automatic
 * `localStorage` `storage`-event cross-tab fallback when `BroadcastChannel` is
 * unavailable and clean single-tab fallback when `localStorage` is also unavailable.
 */
export function createTabLeaderElection(
  options: TabLeaderElectionOptions,
): TabLeaderElectionHandle {
  const tabId = options.tabId ?? generateTabId();
  const isServerSsr =
    typeof window === 'undefined' && !options.broadcastChannelCtor && !options.storage;
  if (isServerSsr) return createSingleTabFallbackHandle(tabId, true, options.onLeaderChange);

  const storage = resolveStorage(options.storage, tabId);
  if (!storage) return createSingleTabFallbackHandle(tabId, false, options.onLeaderChange);

  const { rt, heartbeatMs } = createElectionRuntime(options, tabId, storage);
  const isFallbackMode = rt.channel === null;
  const detachWindowListeners = attachElectionListeners(rt);

  tryAcquireOrRenewLease(rt);
  rt.heartbeatTimer = setInterval(() => tryAcquireOrRenewLease(rt), heartbeatMs);

  const stop = () => {
    if (rt.stopped) return;
    rt.stopped = true;
    if (rt.heartbeatTimer !== null) {
      clearInterval(rt.heartbeatTimer);
      rt.heartbeatTimer = null;
    }
    detachWindowListeners();
    rt.messageListeners.clear();
    resignElectionIfLeader(rt);
    closeChannelSafe(rt.channel);
    rt.channel = null;
  };

  return {
    tabId,
    isLeader: () => rt.leader,
    isFallbackMode,
    post: <TMsg = unknown>(msg: TMsg) => postBusMessage(rt, msg),
    onMessage: <TMsg = unknown>(listener: (msg: TMsg) => void) => subscribeBusMessage(rt, listener),
    stop,
    destroy: stop,
    close: stop,
  };
}

function handleFollowerSseOpen(
  msg: Extract<SseFanoutMessage, { type: 'SSE_OPEN' }>,
  state: FanoutStreamState,
  options: LeaderElectedSseOptions,
): void {
  if (state.stopped) return;
  if (typeof msg.lastEventId === 'string' && msg.lastEventId.length > 0) {
    state.lastEventId = msg.lastEventId;
  }
  const shouldFireReconnect = msg.reconnected === true && state.hasOpenedOnce;
  state.hasOpenedOnce = true;
  safeInvokeCallback(options.onOpen);
  if (shouldFireReconnect && !state.stopped) {
    safeInvokeCallback(options.onReconnect);
  }
}

function dispatchFollowerFanoutMessage(
  msg: Partial<SseFanoutMessage>,
  state: FanoutStreamState,
  options: LeaderElectedSseOptions,
): void {
  if (msg.type === 'SSE_OPEN') {
    handleFollowerSseOpen(msg as Extract<SseFanoutMessage, { type: 'SSE_OPEN' }>, state, options);
  } else if (msg.type === 'SSE_EVENT' && isValidSseEvent(msg.event)) {
    if (msg.event.id !== null) state.lastEventId = msg.event.id;
    options.onEvent(msg.event);
  } else if (msg.type === 'SSE_ERROR') {
    options.onError?.(typeof msg.status === 'number' ? msg.status : undefined);
  } else if (msg.type === 'SSE_AUTH_ERROR' && (msg.status === 401 || msg.status === 403)) {
    options.onAuthError?.(msg.status);
  }
}

interface FanoutStreamState {
  readonly options: LeaderElectedSseOptions;
  readonly tabId: string;
  stopped: boolean;
  isLeader: boolean;
  streamOpen: boolean;
  hasOpenedOnce: boolean;
  lastEventId: string | null;
  activeStream: SseStreamStopFn | null;
  fanoutChannel: BroadcastChannel | null;
  postFallbackMessage: ((message: SseFanoutMessage) => void) | null;
}

function sendFanoutMessage(state: FanoutStreamState, message: SseFanoutMessage): void {
  if (state.fanoutChannel) {
    postChannelSafe(state.fanoutChannel, message);
    return;
  }
  state.postFallbackMessage?.(message);
}

function stopLeaderSocket(state: FanoutStreamState): void {
  state.streamOpen = false;
  if (state.activeStream) {
    state.activeStream.stop();
    state.activeStream = null;
  }
}

function startLeaderSocket(state: FanoutStreamState): void {
  if (state.stopped || state.activeStream) return;
  const sseOptions = extractAuthenticatedSseOptions(state.options);
  const broadcast = (message: SseFanoutMessage) => sendFanoutMessage(state, message);

  state.activeStream = startAuthenticatedSseStream({
    ...sseOptions,
    lastEventId: state.lastEventId,
    onOpen: () => {
      if (state.stopped) return;
      const isReconnect = state.hasOpenedOnce;
      state.hasOpenedOnce = true;
      state.streamOpen = true;
      broadcast({
        type: 'SSE_OPEN',
        senderId: state.tabId,
        lastEventId: state.lastEventId,
        ...(isReconnect ? { reconnected: true } : {}),
      });
      safeInvokeCallback(state.options.onOpen);
      if (isReconnect && !state.stopped) {
        safeInvokeCallback(state.options.onReconnect);
      }
    },
    onEvent: (event) => {
      if (state.stopped) return;
      if (event.id !== null) state.lastEventId = event.id;
      state.options.onEvent(event);
      broadcast({ type: 'SSE_EVENT', senderId: state.tabId, event });
    },
    onError: (status) => {
      if (state.stopped) return;
      state.streamOpen = false;
      state.options.onError?.(status);
      broadcast({ type: 'SSE_ERROR', senderId: state.tabId, status });
    },
    onAuthError: (status) => {
      if (state.stopped) return;
      state.streamOpen = false;
      state.activeStream = null;
      state.options.onAuthError?.(status);
      broadcast({ type: 'SSE_AUTH_ERROR', senderId: state.tabId, status });
    },
  });
}

function createFanoutStreamContext(options: LeaderElectedSseOptions): {
  state: FanoutStreamState;
  scopedFanoutChannel: string;
  electionChannelName: string;
  electionStorageKey: string | undefined;
  isServerSsr: boolean;
} {
  const baseChannel = options.channelName ?? DEFAULT_SSE_CHANNEL;
  const encodedScope = sanitizeChannelScope(options.channelScope);
  const scopedFanoutChannel = applyScopedName(baseChannel, encodedScope, 'scope');
  const isServerSsr =
    typeof window === 'undefined' && !options.broadcastChannelCtor && !options.storage;
  const state: FanoutStreamState = {
    options,
    tabId: options.tabId ?? generateTabId(),
    stopped: false,
    isLeader: false,
    streamOpen: false,
    hasOpenedOnce: false,
    lastEventId: options.lastEventId ?? null,
    activeStream: null,
    fanoutChannel: openBroadcastChannelSafe(
      options.broadcastChannelCtor,
      scopedFanoutChannel,
      isServerSsr,
    ),
    postFallbackMessage: null,
  };
  return {
    state,
    scopedFanoutChannel,
    electionChannelName: resolveElectionChannelName(
      baseChannel,
      options.electionChannelName,
      encodedScope,
    ),
    electionStorageKey: options.storageKey
      ? applyScopedName(options.storageKey, encodedScope, 'scope')
      : undefined,
    isServerSsr,
  };
}

function handleIncomingFanoutMessage(
  raw: unknown,
  state: FanoutStreamState,
  options: LeaderElectedSseOptions,
): void {
  if (state.stopped) return;
  const msg = raw as Partial<SseFanoutMessage> | null;
  if (!msg || typeof msg.type !== 'string' || msg.senderId === state.tabId) return;
  if (msg.type === 'SSE_STATUS_QUERY') {
    if (state.isLeader && state.streamOpen) {
      sendFanoutMessage(state, {
        type: 'SSE_OPEN',
        senderId: state.tabId,
        lastEventId: state.activeStream?.getLastEventId() ?? state.lastEventId,
      });
    }
    return;
  }
  if (state.isLeader) return;
  dispatchFollowerFanoutMessage(msg, state, options);
}

/**
 * Coordinates cross-tab SSE streaming so only the elected leader tab maintains a live
 * `startAuthenticatedSseStream` HTTP socket and fans out parsed `SseEvent` frames to
 * follower tabs over `BroadcastChannel`. When the leader tab closes or its lease expires,
 * a follower promotes seamlessly and resumes with the latest `Last-Event-ID`.
 */
export function startLeaderElectedSseStream(
  options: LeaderElectedSseOptions,
): LeaderElectedSseStreamStopFn {
  const { state, scopedFanoutChannel, electionChannelName, electionStorageKey, isServerSsr } =
    createFanoutStreamContext(options);
  if (state.fanoutChannel) {
    state.fanoutChannel.onmessage = (event: MessageEvent) => {
      handleIncomingFanoutMessage(event.data, state, options);
    };
  }

  let fallbackBus: { post: (message: unknown) => void; close: () => void } | null = null;
  if (!state.fanoutChannel && !isServerSsr) {
    fallbackBus = createSseFallbackStorageBus({
      storage: resolveStorage(options.storage, state.tabId),
      scopedFanoutChannel,
      now: options.now ?? Date.now,
      onMessage: (msg) => handleIncomingFanoutMessage(msg, state, options),
    });
    if (fallbackBus) {
      state.postFallbackMessage = (message) => fallbackBus?.post(message);
    }
  }

  const electionHandle = createTabLeaderElection({
    channelName: electionChannelName,
    leaseMs: options.leaseMs,
    heartbeatMs: options.heartbeatMs,
    tabId: state.tabId,
    storageKey: electionStorageKey,
    broadcastChannelCtor: options.broadcastChannelCtor,
    storage: options.storage,
    now: options.now,
    onLeaderChange: (isLeader) => {
      if (state.stopped) return;
      state.isLeader = isLeader;
      options.onLeaderChange?.(isLeader);
      if (isLeader) startLeaderSocket(state);
      else stopLeaderSocket(state);
    },
  });

  if (!electionHandle.isLeader() && !isServerSsr) {
    sendFanoutMessage(state, { type: 'SSE_STATUS_QUERY', senderId: state.tabId });
  }

  const stop = () => {
    if (state.stopped) return;
    state.stopped = true;
    stopLeaderSocket(state);
    fallbackBus?.close();
    fallbackBus = null;
    state.postFallbackMessage = null;
    electionHandle.stop();
    closeChannelSafe(state.fanoutChannel);
    state.fanoutChannel = null;
  };

  return Object.assign(stop, {
    tabId: electionHandle.tabId,
    isLeader: () => electionHandle.isLeader(),
    stop,
    close: stop,
    isStopped: () => state.stopped,
    getLastEventId: () => state.activeStream?.getLastEventId() ?? state.lastEventId,
  });
}
