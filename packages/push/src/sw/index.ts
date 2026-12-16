import { sanitizePushUrl, urlBase64ToUint8Array } from '../support';
import type { PushPayload, PushReceiptStatus } from '../types';

export interface SwWindowClientLike {
  url: string;
  focused?: boolean;
  visibilityState?: string;
  focus(): Promise<SwWindowClientLike>;
  navigate?(url: string): Promise<SwWindowClientLike | null>;
  postMessage(message: unknown): void;
}

export interface SwClientsLike {
  matchAll(options?: { type?: string; includeUncontrolled?: boolean }): Promise<SwWindowClientLike[]>;
  openWindow(url: string): Promise<SwWindowClientLike | null>;
}

export interface SwRegistrationLike {
  showNotification(title: string, options?: NotificationOptions): Promise<void>;
  pushManager?: {
    subscribe(options: { userVisibleOnly: boolean; applicationServerKey?: BufferSource }): Promise<PushSubscription>;
  };
}

export interface SwPushEventLike {
  data?: {
    json(): unknown;
    text(): string;
  } | null;
  waitUntil(promise: Promise<unknown>): void;
}

export interface SwNotificationClickEventLike {
  action?: string;
  notification: {
    data?: Record<string, unknown>;
    close(): void;
  };
  waitUntil(promise: Promise<unknown>): void;
}

export interface SwPushSubscriptionChangeEventLike {
  oldSubscription?: PushSubscription | null;
  newSubscription?: PushSubscription | null;
  waitUntil(promise: Promise<unknown>): void;
}

export interface ServiceWorkerScopeLike {
  location?: { origin: string };
  registration: SwRegistrationLike;
  clients: SwClientsLike;
  addEventListener(type: string, listener: (event: unknown) => void): void;
  removeEventListener?(type: string, listener: (event: unknown) => void): void;
}

export interface AttachWebPushHandlersOptions {
  /** Default icon URL used when payload omits `iconUrl`. */
  defaultIcon?: string;
  /** Default monochrome badge URL used on Android status bars. */
  defaultBadge?: string;
  /** Default click path when payload omits `clickPath` (default: `/`). */
  defaultClickPath?: string;
  /** Optional `POST /api/v1/push/receipts` URL for non-blocking `keepalive` delivery/click receipts. */
  receiptEndpoint?: string;
  /** Optional `PUT /api/v1/push/devices` URL for `pushsubscriptionchange` silent rotation. */
  deviceSyncEndpoint?: string;
  /** Optional VAPID public key used when re-subscribing during `pushsubscriptionchange`. */
  vapidPublicKey?: string;
  /** Message type sent via `client.postMessage` for foreground tabs (default: `'ABETA_PUSH_FOREGROUND'`). */
  foregroundMessageType?: string;
  /** Optional custom `fetch` implementation (defaults to `globalThis.fetch`). */
  fetchFn?: typeof fetch;
}

function parsePushPayload(event: SwPushEventLike): PushPayload {
  if (!event.data) {
    return { title: 'Notification', body: '' };
  }
  try {
    const raw = event.data.json() as Partial<PushPayload>;
    if (raw && typeof raw === 'object' && typeof raw.title === 'string') {
      return {
        ...raw,
        title: raw.title,
        body: typeof raw.body === 'string' ? raw.body : '',
      };
    }
  } catch {
    // Fallback to plain text payload below
  }
  try {
    return { title: 'Notification', body: event.data.text() };
  } catch {
    return { title: 'Notification', body: '' };
  }
}

function sendKeepaliveReceipt(
  endpoint: string | undefined,
  fetchImpl: typeof fetch | undefined,
  eventId: string | undefined,
  status: PushReceiptStatus,
): Promise<void> {
  if (!endpoint || !eventId || typeof fetchImpl !== 'function') {
    return Promise.resolve();
  }
  return fetchImpl(endpoint, {
    method: 'POST',
    keepalive: true,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      event_id: eventId,
      device_id: 'sw',
      status,
      timestamp_epoch_ms: Date.now(),
    }),
  })
    .then(() => undefined)
    .catch(() => undefined);
}

/**
 * Attaches hardened `push`, `notificationclick`, and `pushsubscriptionchange` listeners
 * inside a browser Service Worker (`ServiceWorkerGlobalScope`).
 *
 * Returns a detach function for deterministic unit testing.
 */
export function attachWebPushHandlers(
  swSelf: ServiceWorkerScopeLike,
  options: AttachWebPushHandlersOptions = {},
): () => void {
  const origin = swSelf.location?.origin ?? '';
  const defaultClickPath = sanitizePushUrl(options.defaultClickPath ?? '/', origin);
  const foregroundMessageType = options.foregroundMessageType ?? 'ABETA_PUSH_FOREGROUND';
  const fetchImpl = options.fetchFn ?? globalThis.fetch;

  const onPush = (rawEvent: unknown) => {
    const event = rawEvent as SwPushEventLike;
    const payload = parsePushPayload(event);
    const clickPath = sanitizePushUrl(payload.clickPath ?? payload.click_path ?? defaultClickPath, origin);
    const eventId = payload.notificationId ?? payload.event_id;

    const work = (async () => {
      const clients = await swSelf.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clients) {
        try {
          client.postMessage({
            type: foregroundMessageType,
            payload: { ...payload, clickPath },
          });
        } catch {
          // ignore closed window clients
        }
      }

      const navWithBadge = (globalThis as { navigator?: { setAppBadge?: (n?: number) => Promise<void> } }).navigator;
      if (typeof payload.badgeCount === 'number' && typeof navWithBadge?.setAppBadge === 'function') {
        await navWithBadge.setAppBadge(payload.badgeCount).catch(() => undefined);
      }

      const actionMap: Record<string, string> = {};
      const swActions = (payload.actions ?? []).slice(0, 2).map((act) => {
        const safePath = sanitizePushUrl(act.clickPath ?? act.click_path ?? clickPath, origin);
        actionMap[act.action] = safePath;
        return { action: act.action, title: act.title };
      });

      const notifOptions: NotificationOptions & { actions?: Array<{ action: string; title: string }> } = {
        body: payload.body,
        ...(payload.iconUrl || options.defaultIcon ? { icon: payload.iconUrl ?? options.defaultIcon } : {}),
        ...(payload.badgeUrl || options.defaultBadge ? { badge: payload.badgeUrl ?? options.defaultBadge } : {}),
        ...(payload.tag ? { tag: payload.tag } : {}),
        data: {
          clickPath,
          actionMap,
          ...(eventId ? { eventId } : {}),
          ...(payload.category ? { category: payload.category } : {}),
        },
        ...(swActions.length > 0 ? { actions: swActions } : {}),
      };

      await Promise.all([
        swSelf.registration.showNotification(payload.title, notifOptions),
        sendKeepaliveReceipt(options.receiptEndpoint, fetchImpl, eventId, 'delivered'),
      ]);
    })();

    event.waitUntil(work);
  };

  const onNotificationClick = (rawEvent: unknown) => {
    const event = rawEvent as SwNotificationClickEventLike;
    event.notification.close();

    const data = event.notification.data ?? {};
    const actionMap = (data['actionMap'] as Record<string, string> | undefined) ?? {};
    const selectedRaw =
      event.action && actionMap[event.action]
        ? actionMap[event.action]
        : (data['clickPath'] as string | undefined);
    const targetPath = sanitizePushUrl(selectedRaw ?? defaultClickPath, origin);
    const targetUrl = origin ? `${origin}${targetPath}` : targetPath;
    const eventId = data['eventId'] as string | undefined;

    const work = (async () => {
      await sendKeepaliveReceipt(options.receiptEndpoint, fetchImpl, eventId, 'clicked');
      const clients = await swSelf.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clients) {
        if (!origin || client.url.startsWith(origin)) {
          await client.focus();
          if (typeof client.navigate === 'function' && client.url !== targetUrl) {
            await client.navigate(targetUrl).catch(() => undefined);
          }
          return;
        }
      }
      await swSelf.clients.openWindow(targetUrl);
    })();

    event.waitUntil(work);
  };

  const onSubscriptionChange = (rawEvent: unknown) => {
    const event = rawEvent as SwPushSubscriptionChangeEventLike;
    const work = (async () => {
      let nextSub = event.newSubscription ?? null;
      if (!nextSub && swSelf.registration.pushManager && options.vapidPublicKey) {
        nextSub = await swSelf.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(options.vapidPublicKey),
        });
      }
      if (!nextSub || !options.deviceSyncEndpoint || typeof fetchImpl !== 'function') {
        return;
      }
      const json = nextSub.toJSON();
      await fetchImpl(options.deviceSyncEndpoint, {
        method: 'PUT',
        keepalive: true,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          device_id: 'sw-rotated',
          platform: 'web_desktop',
          transport: 'web_vapid',
          subscription: {
            endpoint: nextSub.endpoint,
            keys: {
              p256dh: json.keys?.['p256dh'] ?? '',
              auth: json.keys?.['auth'] ?? '',
            },
          },
        }),
      }).catch(() => undefined);
    })();

    event.waitUntil(work);
  };

  swSelf.addEventListener('push', onPush);
  swSelf.addEventListener('notificationclick', onNotificationClick);
  swSelf.addEventListener('pushsubscriptionchange', onSubscriptionChange);

  return () => {
    swSelf.removeEventListener?.('push', onPush);
    swSelf.removeEventListener?.('notificationclick', onNotificationClick);
    swSelf.removeEventListener?.('pushsubscriptionchange', onSubscriptionChange);
  };
}
