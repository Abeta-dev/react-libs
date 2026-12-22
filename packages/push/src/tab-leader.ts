import {
  startAuthenticatedSseStream,
  type AuthenticatedSseOptions,
  type SseEvent,
  type SseStreamHandle,
  type SseStreamStopFn,
} from './sse-stream';

const DEFAULT_LEASE_MS = 10_000;
const DEFAULT_SSE_CHANNEL = 'abeta-push-sse';
const LEASE_STORAGE_PREFIX = 'abeta_tab_leader:';

interface LeaderLeaseRecord {
  leaderId: string;
  expiresAt: number;
}

type LeaderChannelMessage =
  | { type: 'LEADER_CLAIM'; leaderId: string; expiresAt: number }
  | { type: 'LEADER_HEARTBEAT'; leaderId: string; expiresAt: number }
  | { type: 'LEADER_RESIGN'; leaderId: string };

type SseFanoutMessage =
  | { type: 'SSE_OPEN'; senderId: string }
  | { type: 'SSE_EVENT'; senderId: string; event: SseEvent }
  | { type: 'SSE_ERROR'; senderId: string; status?: number | undefined }
  | { type: 'SSE_AUTH_ERROR'; senderId: string; status: 401 | 403 }
  | { type: 'SSE_STATUS_QUERY'; senderId: string };

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type BroadcastChannelCtor = new (name: string) => BroadcastChannel;

/**
 * Configuration for cross-tab `createTabLeaderElection`.
 */
export interface TabLeaderElectionOptions {
  /** Shared `BroadcastChannel` and lease namespace. */
  channelName: string;
  /** Lease duration in ms before an unrenewed leader is considered expired (default: `10_000`). */
  leaseMs?: number | undefined;
  /** Heartbeat renewal / expiry-check interval in ms (default: `Math.max(50, Math.floor(leaseMs / 3))`). */
  heartbeatMs?: number | undefined;
  /** Optional deterministic tab identifier (auto-generated when omitted). */
  tabId?: string | undefined;
  /** Optional custom `localStorage` key (defaults to `abeta_tab_leader:${channelName}`). */
  storageKey?: string | undefined;
  /** Invoked whenever this tab gains (`true`) or loses (`false`) leadership. */
  onLeaderChange?: ((isLeader: boolean) => void) | undefined;
  /** Optional injectable `BroadcastChannel` constructor (defaults to `globalThis.BroadcastChannel` in browser). */
  broadcastChannelCtor?: BroadcastChannelCtor | undefined;
  /** Optional injectable `Storage` implementation (defaults to `window.localStorage` in browser). */
  storage?: StorageLike | undefined;
  /** Optional clock provider in ms (defaults to `Date.now`). */
  now?: (() => number) | undefined;
}

/**
 * Control handle returned by `createTabLeaderElection`.
 */
export interface TabLeaderElectionHandle {
  /** Stable identifier for this tab instance. */
  readonly tabId: string;
  /** Returns `true` while this tab holds the leader lease. */
  isLeader: () => boolean;
  /** `true` when operating in SSR inert mode or single-tab fallback mode. */
  readonly isFallbackMode: boolean;
  /** Releases leadership (if held), notifies peers, and cleans up all timers/channels/listeners. */
  stop: () => void;
  /** Alias for `stop()`. */
  destroy: () => void;
}

/**
 * Options for `startLeaderElectedSseStream`, combining authenticated SSE streaming with
 * cross-tab leader election and `BroadcastChannel` event fan-out.
 */
export interface LeaderElectedSseOptions extends AuthenticatedSseOptions {
  /** Shared `BroadcastChannel` name for SSE event fan-out (default: `'abeta-push-sse'`). */
  channelName?: string | undefined;
  /** Separate `BroadcastChannel` name for leader election (default: `${channelName}:leader`). */
  electionChannelName?: string | undefined;
  /** Leader lease duration in milliseconds (default: `10_000`). */
  leaseMs?: number | undefined;
  /** Heartbeat / lease check interval in milliseconds. */
  heartbeatMs?: number | undefined;
  /** Optional deterministic tab identifier. */
  tabId?: string | undefined;
  /** Optional custom `localStorage` key for the leader lease. */
  storageKey?: string | undefined;
  /** Invoked whenever this tab promotes to leader (`true`) or steps down (`false`). */
  onLeaderChange?: ((isLeader: boolean) => void) | undefined;
  /** Optional injectable `BroadcastChannel` constructor. */
  broadcastChannelCtor?: BroadcastChannelCtor | undefined;
  /** Optional injectable `Storage` implementation. */
  storage?: StorageLike | undefined;
  /** Optional clock provider in ms (defaults to `Date.now`). */
  now?: (() => number) | undefined;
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

let tabIdSequence = 0;

function generateTabId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `tab_${crypto.randomUUID()}`;
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `tab_${Date.now().toString(36)}_${hex}`;
  }
  tabIdSequence += 1;
  return `tab_${Date.now().toString(36)}_${tabIdSequence.toString(36)}`;
}

function resolvePositiveDuration(value: number | undefined, fallback: number, min: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.max(min, Math.floor(value));
  }
  return fallback;
}

function resolveBroadcastChannelCtor(
  explicit: BroadcastChannelCtor | undefined,
): BroadcastChannelCtor | null {
  if (explicit) return explicit;
  if (typeof window === 'undefined') return null;
  if (typeof globalThis.BroadcastChannel === 'function') {
    return globalThis.BroadcastChannel;
  }
  return null;
}

function resolveStorage(explicit: StorageLike | undefined): StorageLike | null {
  if (explicit) return explicit;
  if (typeof window === 'undefined') return null;
  try {
    const storage = window.localStorage;
    if (!storage) return null;
    const probeKey = `${LEASE_STORAGE_PREFIX}__probe__`;
    storage.setItem(probeKey, '1');
    storage.removeItem(probeKey);
    return storage;
  } catch {
    return null;
  }
}

function readLeaseRecord(storage: StorageLike, storageKey: string): LeaderLeaseRecord | null {
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LeaderLeaseRecord> | null;
    if (
      parsed &&
      typeof parsed.leaderId === 'string' &&
      parsed.leaderId.length > 0 &&
      typeof parsed.expiresAt === 'number' &&
      Number.isFinite(parsed.expiresAt)
    ) {
      return { leaderId: parsed.leaderId, expiresAt: parsed.expiresAt };
    }
    return null;
  } catch {
    return null;
  }
}

function writeLeaseRecord(
  storage: StorageLike,
  storageKey: string,
  record: LeaderLeaseRecord,
): boolean {
  try {
    storage.setItem(storageKey, JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}

function clearOwnedLease(storage: StorageLike, storageKey: string, tabId: string): void {
  const current = readLeaseRecord(storage, storageKey);
  if (current?.leaderId !== tabId) return;
  try {
    storage.removeItem(storageKey);
  } catch {
    // Ignore storage removal errors during unload/private mode
  }
}

function postChannelSafe(channel: BroadcastChannel | null, message: unknown): void {
  if (!channel) return;
  try {
    channel.postMessage(message);
  } catch {
    // Ignore post errors on already-closed channels
  }
}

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

  return {
    tabId,
    isLeader: () => leader,
    isFallbackMode: true,
    stop,
    destroy: stop,
  };
}

/**
 * SSR-safe cross-tab leader election powered by `BroadcastChannel` and a `localStorage`
 * heartbeat lease, with clean single-tab fallback when browser multi-tab primitives are unavailable.
 */
export function createTabLeaderElection(
  options: TabLeaderElectionOptions,
): TabLeaderElectionHandle {
  const tabId = options.tabId ?? generateTabId();
  const isServerSsr =
    typeof window === 'undefined' && !options.broadcastChannelCtor && !options.storage;

  if (isServerSsr) {
    return createSingleTabFallbackHandle(tabId, true, options.onLeaderChange);
  }

  const ChannelCtor = resolveBroadcastChannelCtor(options.broadcastChannelCtor);
  const storage = resolveStorage(options.storage);
  if (!ChannelCtor || !storage) {
    return createSingleTabFallbackHandle(tabId, false, options.onLeaderChange);
  }

  let channel: BroadcastChannel | null = null;
  try {
    channel = new ChannelCtor(options.channelName);
  } catch {
    return createSingleTabFallbackHandle(tabId, false, options.onLeaderChange);
  }

  const leaseMs = resolvePositiveDuration(options.leaseMs, DEFAULT_LEASE_MS, 50);
  const defaultHeartbeatMs = Math.max(20, Math.floor(leaseMs / 3));
  const heartbeatMs = resolvePositiveDuration(options.heartbeatMs, defaultHeartbeatMs, 10);
  const storageKey = options.storageKey ?? `${LEASE_STORAGE_PREFIX}${options.channelName}`;
  const now = options.now ?? Date.now;

  let leader = false;
  let stopped = false;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  const setLeader = (next: boolean) => {
    if (leader === next) return;
    leader = next;
    options.onLeaderChange?.(next);
  };

  const renewOwnLease = (timestamp: number) => {
    const expiresAt = timestamp + leaseMs;
    if (!writeLeaseRecord(storage, storageKey, { leaderId: tabId, expiresAt })) {
      setLeader(false);
      return;
    }
    postChannelSafe(channel, {
      type: 'LEADER_HEARTBEAT',
      leaderId: tabId,
      expiresAt,
    } satisfies LeaderChannelMessage);
  };

  const tryAcquireOrRenew = () => {
    if (stopped) return;
    const timestamp = now();
    const current = readLeaseRecord(storage, storageKey);

    if (leader) {
      if (current && current.leaderId !== tabId && current.expiresAt > timestamp) {
        setLeader(false);
        return;
      }
      renewOwnLease(timestamp);
      return;
    }

    if (current && current.leaderId !== tabId && current.expiresAt > timestamp) {
      return;
    }

    const expiresAt = timestamp + leaseMs;
    if (!writeLeaseRecord(storage, storageKey, { leaderId: tabId, expiresAt })) {
      return;
    }
    const verified = readLeaseRecord(storage, storageKey);
    if (verified?.leaderId !== tabId) {
      return;
    }
    setLeader(true);
    postChannelSafe(channel, {
      type: 'LEADER_CLAIM',
      leaderId: tabId,
      expiresAt,
    } satisfies LeaderChannelMessage);
  };

  const resolvePeerLeaderMessage = (type: 'LEADER_CLAIM' | 'LEADER_HEARTBEAT', peerId: string) => {
    if (!leader) return;
    if (type === 'LEADER_CLAIM') {
      if (peerId < tabId) setLeader(false);
      else renewOwnLease(now());
      return;
    }
    const current = readLeaseRecord(storage, storageKey);
    const otherOwnsLiveLease = current?.leaderId === peerId && current.expiresAt > now();
    if (otherOwnsLiveLease || peerId < tabId) {
      setLeader(false);
    } else {
      renewOwnLease(now());
    }
  };

  const handleChannelMessage = (event: MessageEvent) => {
    if (stopped) return;
    const msg = event.data as Partial<LeaderChannelMessage> | null;
    if (!msg || typeof msg.type !== 'string' || typeof msg.leaderId !== 'string') return;
    if (msg.leaderId === tabId) return;

    if (msg.type === 'LEADER_RESIGN') {
      if (!leader) tryAcquireOrRenew();
      return;
    }
    if (msg.type === 'LEADER_CLAIM' || msg.type === 'LEADER_HEARTBEAT') {
      resolvePeerLeaderMessage(msg.type, msg.leaderId);
    }
  };

  channel.onmessage = handleChannelMessage;

  const resignIfLeader = () => {
    if (!leader) return;
    clearOwnedLease(storage, storageKey, tabId);
    setLeader(false);
    postChannelSafe(channel, {
      type: 'LEADER_RESIGN',
      leaderId: tabId,
    } satisfies LeaderChannelMessage);
  };

  const onStorageEvent = (event: StorageEvent) => {
    if (!stopped && event.key === storageKey && event.newValue === null && !leader) {
      tryAcquireOrRenew();
    }
  };

  const onPageExit = () => {
    resignIfLeader();
  };

  const hasWindow = typeof window !== 'undefined' && typeof window.addEventListener === 'function';
  if (hasWindow) {
    window.addEventListener('storage', onStorageEvent);
    window.addEventListener('pagehide', onPageExit);
    window.addEventListener('beforeunload', onPageExit);
  }

  tryAcquireOrRenew();
  heartbeatTimer = setInterval(tryAcquireOrRenew, heartbeatMs);

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (heartbeatTimer !== null) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (hasWindow) {
      window.removeEventListener('storage', onStorageEvent);
      window.removeEventListener('pagehide', onPageExit);
      window.removeEventListener('beforeunload', onPageExit);
    }
    resignIfLeader();
    if (channel) {
      channel.onmessage = null;
      try {
        channel.close();
      } catch {
        // Ignore close errors
      }
      channel = null;
    }
  };

  return {
    tabId,
    isLeader: () => leader,
    isFallbackMode: false,
    stop,
    destroy: stop,
  };
}

function isValidSseEvent(candidate: unknown): candidate is SseEvent {
  if (!candidate || typeof candidate !== 'object') return false;
  const obj = candidate as Partial<SseEvent>;
  return (
    typeof obj.event === 'string' &&
    typeof obj.data === 'string' &&
    (obj.id === null || typeof obj.id === 'string')
  );
}

function extractAuthenticatedSseOptions(
  options: LeaderElectedSseOptions,
): AuthenticatedSseOptions {
  return {
    url: options.url,
    getInit: options.getInit,
    headers: options.headers,
    credentials: options.credentials,
    fetchFn: options.fetchFn,
    lastEventId: options.lastEventId,
    retryOnUnauthorized: options.retryOnUnauthorized,
    heartbeatTimeoutMs: options.heartbeatTimeoutMs,
    minRetryMs: options.minRetryMs,
    maxRetryMs: options.maxRetryMs,
    maxBackoffMs: options.maxBackoffMs,
    maxBufferLength: options.maxBufferLength,
    onOpen: options.onOpen,
    onEvent: options.onEvent,
    onError: options.onError,
    onAuthError: options.onAuthError,
    onRetryChange: options.onRetryChange,
    onHeartbeatTimeout: options.onHeartbeatTimeout,
  };
}

function dispatchFollowerFanoutMessage(
  msg: Partial<SseFanoutMessage>,
  options: LeaderElectedSseOptions,
  setLastEventId: (id: string) => void,
): void {
  if (msg.type === 'SSE_OPEN') {
    options.onOpen?.();
  } else if (msg.type === 'SSE_EVENT' && isValidSseEvent(msg.event)) {
    if (msg.event.id !== null) setLastEventId(msg.event.id);
    options.onEvent(msg.event);
  } else if (msg.type === 'SSE_ERROR') {
    options.onError?.(typeof msg.status === 'number' ? msg.status : undefined);
  } else if (msg.type === 'SSE_AUTH_ERROR' && (msg.status === 401 || msg.status === 403)) {
    options.onAuthError?.(msg.status);
  }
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
  const channelName = options.channelName ?? DEFAULT_SSE_CHANNEL;
  const electionChannelName = options.electionChannelName ?? `${channelName}:leader`;

  let stopped = false;
  let lastEventId: string | null = options.lastEventId ?? null;
  let activeStream: SseStreamStopFn | null = null;
  let streamOpen = false;
  let fanoutChannel: BroadcastChannel | null = null;

  const isServerSsr =
    typeof window === 'undefined' && !options.broadcastChannelCtor && !options.storage;
  const ChannelCtor = resolveBroadcastChannelCtor(options.broadcastChannelCtor);

  if (!isServerSsr && ChannelCtor) {
    try {
      fanoutChannel = new ChannelCtor(channelName);
    } catch {
      fanoutChannel = null;
    }
  }

  const stopActiveStream = () => {
    streamOpen = false;
    if (activeStream) {
      activeStream.stop();
      activeStream = null;
    }
  };

  const broadcast = (message: SseFanoutMessage) => {
    postChannelSafe(fanoutChannel, message);
  };

  let electionHandle: TabLeaderElectionHandle | null = null;

  const startLeaderSocket = (senderId: string) => {
    if (stopped || activeStream) return;
    const sseOptions = extractAuthenticatedSseOptions(options);

    activeStream = startAuthenticatedSseStream({
      ...sseOptions,
      lastEventId,
      onOpen: () => {
        if (stopped) return;
        streamOpen = true;
        options.onOpen?.();
        broadcast({ type: 'SSE_OPEN', senderId });
      },
      onEvent: (event) => {
        if (stopped) return;
        if (event.id !== null) lastEventId = event.id;
        options.onEvent(event);
        broadcast({ type: 'SSE_EVENT', senderId, event });
      },
      onError: (status) => {
        if (stopped) return;
        streamOpen = false;
        options.onError?.(status);
        broadcast({ type: 'SSE_ERROR', senderId, status });
      },
      onAuthError: (status) => {
        if (stopped) return;
        streamOpen = false;
        options.onAuthError?.(status);
        broadcast({ type: 'SSE_AUTH_ERROR', senderId, status });
      },
    });
  };

  let resolvedTabId = options.tabId ?? generateTabId();

  electionHandle = createTabLeaderElection({
    channelName: electionChannelName,
    leaseMs: options.leaseMs,
    heartbeatMs: options.heartbeatMs,
    tabId: resolvedTabId,
    storageKey: options.storageKey,
    broadcastChannelCtor: options.broadcastChannelCtor,
    storage: options.storage,
    now: options.now,
    onLeaderChange: (isLeader) => {
      if (stopped) return;
      options.onLeaderChange?.(isLeader);
      if (isLeader) {
        startLeaderSocket(resolvedTabId);
      } else {
        stopActiveStream();
      }
    },
  });
  resolvedTabId = electionHandle.tabId;

  const handleFanoutMessage = (event: MessageEvent) => {
    if (stopped) return;
    const msg = event.data as Partial<SseFanoutMessage> | null;
    if (!msg || typeof msg.type !== 'string' || msg.senderId === resolvedTabId) return;

    if (msg.type === 'SSE_STATUS_QUERY') {
      if (electionHandle?.isLeader() && streamOpen) {
        broadcast({ type: 'SSE_OPEN', senderId: resolvedTabId });
      }
      return;
    }

    if (electionHandle?.isLeader()) return;
    dispatchFollowerFanoutMessage(msg, options, (id) => {
      lastEventId = id;
    });
  };

  if (fanoutChannel) {
    fanoutChannel.onmessage = handleFanoutMessage;
    if (!electionHandle.isLeader() && !isServerSsr) {
      broadcast({ type: 'SSE_STATUS_QUERY', senderId: resolvedTabId });
    }
  }

  const stop = () => {
    if (stopped) return;
    stopped = true;
    stopActiveStream();
    electionHandle?.stop();
    if (fanoutChannel) {
      fanoutChannel.onmessage = null;
      try {
        fanoutChannel.close();
      } catch {
        // Ignore close errors
      }
      fanoutChannel = null;
    }
  };

  return Object.assign(stop, {
    tabId: resolvedTabId,
    isLeader: () => electionHandle?.isLeader() ?? false,
    stop,
    close: stop,
    isStopped: () => stopped,
    getLastEventId: () => activeStream?.getLastEventId() ?? lastEventId,
  });
}
