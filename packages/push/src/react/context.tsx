'use client';

import * as React from 'react';
import type {
  NotificationInboxItem,
  PreLogoutUnsubscribeOptions,
  PushClientLike,
  PushPayload,
  PushSnapshot,
  PushStatus,
  UpdatePushPreferencesInput,
} from '../types';
import { startAuthenticatedSseStream } from './sse-stream';
import { startLeaderElectedSseStream } from '../tab-leader';

const PushClientContext = React.createContext<PushClientLike | null>(null);

export interface PushProviderProps {
  client: PushClientLike;
  /** Automatically call `client.init()` on mount (does NOT request browser permission). Default: `true`. */
  autoInit?: boolean;
  children: React.ReactNode;
}

/**
 * Provides a `PushClient` (or structural `PushClientLike`) instance to React descendants
 * and safely initializes existing subscription + backend config without triggering a native permission prompt.
 */
export function PushProvider({ client, autoInit = true, children }: PushProviderProps) {
  React.useEffect(() => {
    if (!autoInit) return;
    void client.init();
  }, [client, autoInit]);

  return <PushClientContext.Provider value={client}>{children}</PushClientContext.Provider>;
}

export function usePushClient(): PushClientLike {
  const client = React.useContext(PushClientContext);
  if (!client) {
    throw new Error('usePushClient must be used inside a <PushProvider client={...}>.');
  }
  return client;
}

export interface UseWebPushResult extends PushSnapshot {
  subscribe: () => ReturnType<PushClientLike['subscribe']>;
  unsubscribe: () => ReturnType<PushClientLike['unsubscribe']>;
  preLogoutUnsubscribe: (options?: PreLogoutUnsubscribeOptions) => Promise<void>;
  refresh: () => ReturnType<PushClientLike['init']>;
  updatePreferences: (patch: UpdatePushPreferencesInput) => ReturnType<PushClientLike['updatePreferences']>;
  recordReceipt: PushClientLike['recordReceipt'];
  isBusy: boolean;
}

/**
 * Reactive hook backed by `useSyncExternalStore` over `PushClient`.
 */
export function useWebPush(): UseWebPushResult {
  const client = usePushClient();
  const snapshot = React.useSyncExternalStore(
    client.subscribeSnapshot,
    client.getSnapshot,
    client.getSnapshot,
  );

  const subscribe = React.useCallback(() => client.subscribe(), [client]);
  const unsubscribe = React.useCallback(() => client.unsubscribe(), [client]);
  const preLogoutUnsubscribe = React.useCallback(
    (options?: PreLogoutUnsubscribeOptions) =>
      client.preLogoutUnsubscribe ? client.preLogoutUnsubscribe(options) : client.unsubscribe(),
    [client],
  );
  const refresh = React.useCallback(() => client.init(), [client]);
  const updatePreferences = React.useCallback(
    (patch: UpdatePushPreferencesInput) => client.updatePreferences(patch),
    [client],
  );
  const recordReceipt = React.useCallback<PushClientLike['recordReceipt']>(
    (eventId, status) => client.recordReceipt(eventId, status),
    [client],
  );

  const busyStatuses: readonly PushStatus[] = ['subscribing', 'unsubscribing'];

  return {
    ...snapshot,
    subscribe,
    unsubscribe,
    preLogoutUnsubscribe,
    refresh,
    updatePreferences,
    recordReceipt,
    isBusy: busyStatuses.includes(snapshot.status),
  };
}

/**
 * Subscribes to foreground push messages posted by the Service Worker or FCM `onMessage`.
 */
export function useForegroundPush(onMessage: (payload: PushPayload) => void): void {
  const client = usePushClient();
  const callbackRef = React.useRef(onMessage);

  React.useEffect(() => {
    callbackRef.current = onMessage;
  }, [onMessage]);

  React.useEffect(() => {
    return client.onForegroundMessage((payload) => {
      callbackRef.current(payload);
    });
  }, [client]);
}

export interface UseNotificationInboxOptions {
  /** Enable live Server-Sent Events stream (`/api/v1/notifications/stream`). Default: `true`. */
  enableStream?: boolean | undefined;
  /** Maximum inbox items requested from REST endpoint. Default: `30`. */
  limit?: number | undefined;
  /** Only show unread items. Default: `false`. */
  unreadOnly?: boolean | undefined;
  /**
   * Optional multi-tenant / multi-user scope for cross-tab leader election and SSE fan-out
   * (e.g. `${tenantId}:${userId}`). When provided, uses `startLeaderElectedSseStream` scoped
   * to `channelScope` so sibling tabs share a single HTTP SSE stream without cross-bleed.
   */
  channelScope?: string | undefined;
  /**
   * Automatically perform a silent REST delta refresh (`listInbox`) whenever the SSE stream
   * reconnects after a drop or serverless timeout (default: `true`).
   */
  reconcileOnReconnect?: boolean | undefined;
  /** Optional callback invoked whenever the SSE stream reconnects after a drop or timeout. */
  onReconnect?: (() => void) | undefined;
}

export interface UseNotificationInboxResult {
  items: NotificationInboxItem[];
  unreadCount: number;
  total: number;
  isLoading: boolean;
  isStreamConnected: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  markRead: (ids: string[]) => Promise<void>;
  markAllRead: () => Promise<void>;
}

interface InboxStreamSetters {
  setItems: React.Dispatch<React.SetStateAction<NotificationInboxItem[]>>;
  setUnreadCount: React.Dispatch<React.SetStateAction<number>>;
  setTotal: React.Dispatch<React.SetStateAction<number>>;
  setIsStreamConnected: React.Dispatch<React.SetStateAction<boolean>>;
}

function parseJsonSafe<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function applyNotificationEvent(
  rawData: string,
  limit: number,
  setters: InboxStreamSetters,
): void {
  const data = parseJsonSafe<{ item?: NotificationInboxItem; unread_count?: number }>(rawData);
  if (!data) return;
  if (data.item) {
    const incoming = data.item;
    setters.setItems((prev) => [incoming, ...prev.filter((it) => it.id !== incoming.id)].slice(0, limit));
    setters.setTotal((prev) => prev + 1);
  }
  if (typeof data.unread_count === 'number') setters.setUnreadCount(data.unread_count);
}

function applyInboxReadEvent(rawData: string, setters: InboxStreamSetters): void {
  const data = parseJsonSafe<{ ids?: string[]; mark_all?: boolean; unread_count?: number }>(rawData);
  if (!data) return;
  const idSet = new Set(data.ids ?? []);
  setters.setItems((prev) =>
    prev.map((it) =>
      data.mark_all || idSet.has(it.id) || idSet.has(it.event_id) ? { ...it, read: true } : it,
    ),
  );
  if (typeof data.unread_count === 'number') setters.setUnreadCount(data.unread_count);
}

function handleInboxSsePayload(
  eventName: string,
  rawData: string,
  limit: number,
  setters: InboxStreamSetters,
): void {
  if (eventName === 'connected') {
    setters.setIsStreamConnected(true);
    const data = parseJsonSafe<{ unread_count?: number }>(rawData);
    if (typeof data?.unread_count === 'number') setters.setUnreadCount(data.unread_count);
    return;
  }
  if (eventName === 'notification') {
    applyNotificationEvent(rawData, limit, setters);
    return;
  }
  if (eventName === 'inbox_read') {
    applyInboxReadEvent(rawData, setters);
  }
}

const RECONCILE_COOLDOWN_MS = 1_000;

interface InboxStreamConfig {
  enableStream: boolean;
  limit: number;
  channelScope: string | undefined;
  onReconnect: () => void;
}

function attachEventSourceInboxStream(
  streamUrl: string,
  dispatch: (name: string, data: string) => void,
  notifyReconnect: () => void,
  setIsStreamConnected: React.Dispatch<React.SetStateAction<boolean>>,
): (() => void) | undefined {
  if (typeof EventSource === 'undefined') return undefined;
  let es: EventSource | null = null;
  try {
    es = new EventSource(streamUrl, { withCredentials: true });
  } catch {
    return undefined;
  }

  let hasOpenedOnce = false;
  const onOpen = () => {
    setIsStreamConnected(true);
    if (hasOpenedOnce) {
      notifyReconnect();
    } else {
      hasOpenedOnce = true;
    }
  };
  const onConnected = (e: MessageEvent) => dispatch('connected', String(e.data));
  const onNotification = (e: MessageEvent) => dispatch('notification', String(e.data));
  const onInboxRead = (e: MessageEvent) => dispatch('inbox_read', String(e.data));

  es.addEventListener('open', onOpen as EventListener);
  es.addEventListener('connected', onConnected as EventListener);
  es.addEventListener('notification', onNotification as EventListener);
  es.addEventListener('inbox_read', onInboxRead as EventListener);
  es.onerror = () => setIsStreamConnected(false);

  return () => {
    es?.removeEventListener('open', onOpen as EventListener);
    es?.removeEventListener('connected', onConnected as EventListener);
    es?.removeEventListener('notification', onNotification as EventListener);
    es?.removeEventListener('inbox_read', onInboxRead as EventListener);
    es?.close();
    setIsStreamConnected(false);
  };
}

function wrapStreamStop(
  stop: () => void,
  deactivate: () => void,
  setIsStreamConnected: React.Dispatch<React.SetStateAction<boolean>>,
): () => void {
  return () => {
    deactivate();
    stop();
    setIsStreamConnected(false);
  };
}

function openInboxStream(params: {
  transport: PushClientLike['transport'];
  normalizedScope: string | undefined;
  dispatch: (name: string, data: string) => void;
  notifyReconnect: () => void;
  setConnectedIfActive: (connected: boolean) => void;
  setIsStreamConnected: React.Dispatch<React.SetStateAction<boolean>>;
}): (() => void) | undefined {
  const {
    transport,
    normalizedScope,
    dispatch,
    notifyReconnect,
    setConnectedIfActive,
    setIsStreamConnected,
  } = params;
  const getStreamInit = transport.getStreamInit;
  if (getStreamInit) {
    return normalizedScope
      ? startLeaderElectedSseStream({
          getInit: (opts) => getStreamInit.call(transport, opts),
          channelScope: normalizedScope,
          onOpen: () => setConnectedIfActive(true),
          onReconnect: notifyReconnect,
          onEvent: (event) => dispatch(event.event, event.data),
          onError: () => setConnectedIfActive(false),
        })
      : startAuthenticatedSseStream((opts) => getStreamInit.call(transport, opts), {
          onOpen: () => setConnectedIfActive(true),
          onReconnect: notifyReconnect,
          onEvent: dispatch,
          onError: () => setConnectedIfActive(false),
        });
  }
  const streamUrl = transport.getStreamUrl?.();
  if (!streamUrl) return undefined;
  if (normalizedScope && typeof globalThis.fetch === 'function') {
    return startLeaderElectedSseStream({
      url: streamUrl,
      credentials: 'include',
      channelScope: normalizedScope,
      onOpen: () => setConnectedIfActive(true),
      onReconnect: notifyReconnect,
      onEvent: (event) => dispatch(event.event, event.data),
      onError: () => setConnectedIfActive(false),
    });
  }
  return attachEventSourceInboxStream(
    streamUrl,
    dispatch,
    notifyReconnect,
    setIsStreamConnected,
  );
}

function useInboxStreamEffect(
  client: PushClientLike,
  config: InboxStreamConfig,
  setters: InboxStreamSetters,
): void {
  const { enableStream, limit, channelScope, onReconnect } = config;
  const { setItems, setUnreadCount, setTotal, setIsStreamConnected } = setters;
  const onReconnectRef = React.useRef(onReconnect);

  React.useEffect(() => {
    onReconnectRef.current = onReconnect;
  }, [onReconnect]);

  React.useEffect(() => {
    if (!enableStream) {
      setIsStreamConnected(false);
      return;
    }
    let active = true;
    const stop = openInboxStream({
      transport: client.transport,
      normalizedScope: channelScope?.trim() || undefined,
      dispatch: (name, data) => {
        if (!active) return;
        handleInboxSsePayload(name, data, limit, {
          setItems,
          setUnreadCount,
          setTotal,
          setIsStreamConnected,
        });
      },
      notifyReconnect: () => {
        if (active) onReconnectRef.current();
      },
      setConnectedIfActive: (connected) => {
        if (active) setIsStreamConnected(connected);
      },
      setIsStreamConnected,
    });
    return stop
      ? wrapStreamStop(
          stop,
          () => {
            active = false;
          },
          setIsStreamConnected,
        )
      : undefined;
  }, [client, enableStream, limit, channelScope, setIsStreamConnected, setItems, setTotal, setUnreadCount]);
}

/**
 * Durable Notification Inbox hook powered by REST (`/api/v1/notifications`) plus
 * live Server-Sent Events (`/api/v1/notifications/stream`) with authenticated
 * `fetch`-SSE support, optional `channelScope` multi-tenant cross-tab leader election,
 * and automatic REST delta reconciliation on reconnect.
 */
export function useNotificationInbox(
  options: UseNotificationInboxOptions = {},
): UseNotificationInboxResult {
  const client = usePushClient();
  const {
    enableStream = true,
    limit = 30,
    unreadOnly = false,
    channelScope,
    reconcileOnReconnect = true,
    onReconnect,
  } = options;
  const normalizedScope = channelScope?.trim() || undefined;

  const [items, setItems] = React.useState<NotificationInboxItem[]>([]);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [total, setTotal] = React.useState(0);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isStreamConnected, setIsStreamConnected] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const mountedRef = React.useRef(true);
  const onReconnectCallbackRef = React.useRef(onReconnect);
  const requestSeqRef = React.useRef(0);
  const scopeEpochRef = React.useRef(0);
  const inFlightReconcileRef = React.useRef<Promise<void> | null>(null);
  const lastReconcileAtRef = React.useRef(0);
  const prevClientRef = React.useRef<PushClientLike>(client);
  const prevScopeRef = React.useRef<string | undefined>(normalizedScope);

  React.useEffect(() => {
    onReconnectCallbackRef.current = onReconnect;
  }, [onReconnect]);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = React.useCallback(async () => {
    const epoch = scopeEpochRef.current;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    setIsLoading(true);
    setError(null);
    try {
      const list = await client.transport.listInbox({ unreadOnly, limit });
      if (!mountedRef.current || epoch !== scopeEpochRef.current || seq !== requestSeqRef.current) {
        return;
      }
      setItems(list.items);
      setUnreadCount(list.unread_count);
      setTotal(list.total);
    } catch (err) {
      if (!mountedRef.current || epoch !== scopeEpochRef.current || seq !== requestSeqRef.current) {
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to load notifications.');
    } finally {
      if (mountedRef.current && epoch === scopeEpochRef.current && seq === requestSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, [client, limit, unreadOnly]);

  const reconcileSilently = React.useCallback(async () => {
    if (inFlightReconcileRef.current) {
      return inFlightReconcileRef.current;
    }
    const now = Date.now();
    if (now - lastReconcileAtRef.current < RECONCILE_COOLDOWN_MS) {
      return;
    }
    lastReconcileAtRef.current = now;
    const epoch = scopeEpochRef.current;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;

    const task = (async () => {
      try {
        const list = await client.transport.listInbox({ unreadOnly, limit });
        if (!mountedRef.current || epoch !== scopeEpochRef.current || seq !== requestSeqRef.current) {
          return;
        }
        setItems(list.items);
        setUnreadCount(list.unread_count);
        setTotal(list.total);
      } catch {
        // Preserve existing inbox state on transient reconnect reconciliation failure.
      }
    })();

    inFlightReconcileRef.current = task;
    return task.finally(() => {
      if (inFlightReconcileRef.current === task) {
        inFlightReconcileRef.current = null;
      }
    });
  }, [client, limit, unreadOnly]);

  const handleStreamReconnect = React.useCallback(() => {
    try {
      onReconnectCallbackRef.current?.();
    } catch {
      // Isolate user callback errors so reconnect reconciliation still runs.
    }
    if (reconcileOnReconnect) {
      void reconcileSilently();
    }
  }, [reconcileOnReconnect, reconcileSilently]);

  React.useEffect(() => {
    if (prevClientRef.current !== client || prevScopeRef.current !== normalizedScope) {
      prevClientRef.current = client;
      prevScopeRef.current = normalizedScope;
      scopeEpochRef.current += 1;
      requestSeqRef.current += 1;
      inFlightReconcileRef.current = null;
      lastReconcileAtRef.current = 0;
      setItems([]);
      setUnreadCount(0);
      setTotal(0);
      setError(null);
    }
    void refresh();
  }, [client, refresh, normalizedScope]);

  useInboxStreamEffect(
    client,
    {
      enableStream,
      limit,
      channelScope: normalizedScope,
      onReconnect: handleStreamReconnect,
    },
    {
      setItems,
      setUnreadCount,
      setTotal,
      setIsStreamConnected,
    },
  );

  const markRead = React.useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      const epoch = scopeEpochRef.current;
      try {
        const res = await client.transport.markRead({ ids });
        if (!mountedRef.current || epoch !== scopeEpochRef.current) return;
        setError(null);
        const idSet = new Set(ids);
        setItems((prev) =>
          prev.map((it) =>
            idSet.has(it.id) || idSet.has(it.event_id) ? { ...it, read: true } : it,
          ),
        );
        setUnreadCount(res.unread_count);
      } catch (err) {
        if (!mountedRef.current || epoch !== scopeEpochRef.current) return;
        setError(err instanceof Error ? err.message : 'Failed to mark notifications as read.');
      }
    },
    [client],
  );

  const markAllRead = React.useCallback(async () => {
    const epoch = scopeEpochRef.current;
    try {
      const res = await client.transport.markRead({ mark_all: true });
      if (!mountedRef.current || epoch !== scopeEpochRef.current) return;
      setError(null);
      setItems((prev) => prev.map((it) => ({ ...it, read: true })));
      setUnreadCount(res.unread_count);
    } catch (err) {
      if (!mountedRef.current || epoch !== scopeEpochRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to mark all notifications as read.');
    }
  }, [client]);

  return {
    items,
    unreadCount,
    total,
    isLoading,
    isStreamConnected,
    error,
    refresh,
    markRead,
    markAllRead,
  };
}
