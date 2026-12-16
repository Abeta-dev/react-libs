'use client';

import * as React from 'react';
import type { PushClient } from '../client';
import type {
  NotificationInboxItem,
  PushPayload,
  PushSnapshot,
  PushStatus,
  UpdatePushPreferencesInput,
} from '../types';

const PushClientContext = React.createContext<PushClient | null>(null);

export interface PushProviderProps {
  client: PushClient;
  /** Automatically call `client.init()` on mount (does NOT request browser permission). Default: `true`. */
  autoInit?: boolean;
  children: React.ReactNode;
}

/**
 * Provides a `PushClient` instance to React descendants and safely initializes
 * existing subscription + backend config without triggering a native permission prompt.
 */
export function PushProvider({ client, autoInit = true, children }: PushProviderProps) {
  React.useEffect(() => {
    if (!autoInit) return;
    void client.init();
  }, [client, autoInit]);

  return <PushClientContext.Provider value={client}>{children}</PushClientContext.Provider>;
}

export function usePushClient(): PushClient {
  const client = React.useContext(PushClientContext);
  if (!client) {
    throw new Error('usePushClient must be used inside a <PushProvider client={...}>.');
  }
  return client;
}

export interface UseWebPushResult extends PushSnapshot {
  subscribe: () => ReturnType<PushClient['subscribe']>;
  unsubscribe: () => ReturnType<PushClient['unsubscribe']>;
  refresh: () => ReturnType<PushClient['init']>;
  updatePreferences: (patch: UpdatePushPreferencesInput) => ReturnType<PushClient['updatePreferences']>;
  recordReceipt: PushClient['recordReceipt'];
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
  const refresh = React.useCallback(() => client.init(), [client]);
  const updatePreferences = React.useCallback(
    (patch: UpdatePushPreferencesInput) => client.updatePreferences(patch),
    [client],
  );
  const recordReceipt = React.useCallback<PushClient['recordReceipt']>(
    (eventId, status) => client.recordReceipt(eventId, status),
    [client],
  );

  const busyStatuses: readonly PushStatus[] = ['subscribing', 'unsubscribing'];

  return {
    ...snapshot,
    subscribe,
    unsubscribe,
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
  enableStream?: boolean;
  /** Maximum inbox items requested from REST endpoint. Default: `30`. */
  limit?: number;
  /** Only show unread items. Default: `false`. */
  unreadOnly?: boolean;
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

/**
 * Durable Notification Inbox hook powered by REST (`/api/v1/notifications`) plus
 * live Server-Sent Events (`/api/v1/notifications/stream`) for real-time bell updates
 * and cross-tab read-state synchronization.
 */
export function useNotificationInbox(
  options: UseNotificationInboxOptions = {},
): UseNotificationInboxResult {
  const client = usePushClient();
  const { enableStream = true, limit = 30, unreadOnly = false } = options;

  const [items, setItems] = React.useState<NotificationInboxItem[]>([]);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [total, setTotal] = React.useState(0);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isStreamConnected, setIsStreamConnected] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const list = await client.transport.listInbox({ unreadOnly, limit });
      setItems(list.items);
      setUnreadCount(list.unread_count);
      setTotal(list.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load notifications.');
    } finally {
      setIsLoading(false);
    }
  }, [client, limit, unreadOnly]);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  React.useEffect(() => {
    if (!enableStream) return;
    if (typeof EventSource === 'undefined') return;
    const streamUrl = client.transport.getStreamUrl?.();
    if (!streamUrl) return;

    let es: EventSource | null = null;
    try {
      es = new EventSource(streamUrl, { withCredentials: true });
    } catch {
      return;
    }

    const onConnected = (event: MessageEvent) => {
      setIsStreamConnected(true);
      try {
        const data = JSON.parse(String(event.data)) as { unread_count?: number };
        if (typeof data.unread_count === 'number') {
          setUnreadCount(data.unread_count);
        }
      } catch {
        // ignore malformed connected event
      }
    };

    const onNotification = (event: MessageEvent) => {
      try {
        const data = JSON.parse(String(event.data)) as {
          item?: NotificationInboxItem;
          unread_count?: number;
        };
        if (data.item) {
          const incoming = data.item;
          setItems((prev) => {
            const filtered = prev.filter((it) => it.id !== incoming.id);
            return [incoming, ...filtered].slice(0, limit);
          });
          setTotal((prev) => prev + 1);
        }
        if (typeof data.unread_count === 'number') {
          setUnreadCount(data.unread_count);
        }
      } catch {
        // ignore malformed SSE frame
      }
    };

    const onInboxRead = (event: MessageEvent) => {
      try {
        const data = JSON.parse(String(event.data)) as {
          ids?: string[];
          mark_all?: boolean;
          unread_count?: number;
        };
        const idSet = new Set(data.ids ?? []);
        setItems((prev) =>
          prev.map((it) =>
            data.mark_all || idSet.has(it.id) || idSet.has(it.event_id)
              ? { ...it, read: true }
              : it,
          ),
        );
        if (typeof data.unread_count === 'number') {
          setUnreadCount(data.unread_count);
        }
      } catch {
        // ignore malformed SSE frame
      }
    };

    es.addEventListener('connected', onConnected as EventListener);
    es.addEventListener('notification', onNotification as EventListener);
    es.addEventListener('inbox_read', onInboxRead as EventListener);
    es.onerror = () => {
      setIsStreamConnected(false);
    };

    return () => {
      es?.removeEventListener('connected', onConnected as EventListener);
      es?.removeEventListener('notification', onNotification as EventListener);
      es?.removeEventListener('inbox_read', onInboxRead as EventListener);
      es?.close();
      setIsStreamConnected(false);
    };
  }, [client, enableStream, limit]);

  const markRead = React.useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      const res = await client.transport.markRead({ ids });
      const idSet = new Set(ids);
      setItems((prev) =>
        prev.map((it) =>
          idSet.has(it.id) || idSet.has(it.event_id) ? { ...it, read: true } : it,
        ),
      );
      setUnreadCount(res.unread_count);
    },
    [client],
  );

  const markAllRead = React.useCallback(async () => {
    const res = await client.transport.markRead({ mark_all: true });
    setItems((prev) => prev.map((it) => ({ ...it, read: true })));
    setUnreadCount(res.unread_count);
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
