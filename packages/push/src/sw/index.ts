import { normalizePushApiOrigin, readPushDeviceMeta } from '../idb-meta';
import { sanitizePushUrl, urlBase64ToUint8Array } from '../support';
import type { PushPayload, PushPlatform, PushReceiptInput, PushReceiptStatus } from '../types';

export const DEFAULT_FOREGROUND_MESSAGE_TYPE = 'ABETA_PUSH_FOREGROUND';
export const DEFAULT_RECEIPT_MESSAGE_TYPE = 'ABETA_PUSH_RECEIPT';
export const DEFAULT_SUBSCRIPTION_ROTATED_MESSAGE_TYPE = 'ABETA_PUSH_SUBSCRIPTION_ROTATED';

const DEFAULT_RECEIPT_PATH = '/api/v1/push/receipts';
const DEFAULT_DEVICE_SYNC_PATH = '/api/v1/push/devices';

export interface SwPushReceiptMessage {
  type: string;
  receipt: PushReceiptInput;
}

export interface SwSubscriptionRotatedMessage {
  type: string;
  device_id: string;
  platform: PushPlatform;
  transport: 'web_vapid';
  subscription: {
    endpoint: string;
    expirationTime?: number | null;
    keys: {
      p256dh: string;
      auth: string;
    };
  };
}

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
  /** Optional non-secret API origin fallback when IndexedDB has no persisted `apiOrigin`. */
  apiOrigin?: string;
  /** Fallback device ID used only when IndexedDB has no persisted `deviceId`. */
  deviceId?: string;
  /** Fallback platform used only when IndexedDB has no persisted `platform`. */
  platform?: PushPlatform;
  /** Optional injectable `IDBFactory` for deterministic unit testing of SW device metadata persistence. */
  indexedDB?: IDBFactory | null;
  /** Message type sent via `client.postMessage` for foreground tabs (default: `'ABETA_PUSH_FOREGROUND'`). */
  foregroundMessageType?: string;
  /** Message type sent via `client.postMessage` to relay receipts to open Window clients (default: `'ABETA_PUSH_RECEIPT'`). */
  receiptMessageType?: string;
  /** Message type sent via `client.postMessage` to relay rotated subscriptions to open Window clients (default: `'ABETA_PUSH_SUBSCRIPTION_ROTATED'`). */
  subscriptionRotatedMessageType?: string;
  /**
   * When `true` (default), relay receipts and rotated subscriptions via `client.postMessage(...)`
   * to an open Window client so authenticated tabs can send Bearer-authenticated requests,
   * falling back to direct `fetch` using `apiOrigin` + `vapidPublicKey` from IndexedDB only
   * when no Window client is open. Set `false` to always issue direct SW `fetch` calls.
   */
  preferWindowRelay?: boolean;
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

interface ResolvedSwIdentity {
  deviceId: string;
  platform: PushPlatform;
  vapidPublicKey: string | undefined;
  apiOrigin: string | undefined;
}

async function resolveDeviceIdentity(
  options: AttachWebPushHandlersOptions,
): Promise<ResolvedSwIdentity> {
  const persisted = await readPushDeviceMeta(options.indexedDB);
  return {
    deviceId: persisted?.deviceId || options.deviceId || 'sw',
    platform: persisted?.platform || options.platform || 'web_desktop',
    vapidPublicKey: options.vapidPublicKey?.trim() || persisted?.vapidPublicKey,
    apiOrigin: normalizePushApiOrigin(options.apiOrigin) ?? persisted?.apiOrigin,
  };
}

function resolveSwEndpoint(
  explicitEndpoint: string | undefined,
  apiOrigin: string | undefined,
  defaultPath: string,
): string | undefined {
  const trimmed = explicitEndpoint?.trim();
  if (trimmed) {
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (trimmed.startsWith('/') && !trimmed.startsWith('//') && apiOrigin) {
      return `${apiOrigin}${trimmed}`;
    }
    return trimmed;
  }
  return apiOrigin ? `${apiOrigin}${defaultPath}` : undefined;
}

function rankWindowClients(
  clients: SwWindowClientLike[],
  origin: string,
): SwWindowClientLike[] {
  const sameOrigin = origin
    ? clients.filter((c) => !c.url || c.url.startsWith(origin))
    : clients;
  const pool = sameOrigin.length > 0 ? sameOrigin : clients;
  return [...pool].sort((a, b) => {
    const scoreA = (a.focused ? 2 : 0) + (a.visibilityState === 'visible' ? 1 : 0);
    const scoreB = (b.focused ? 2 : 0) + (b.visibilityState === 'visible' ? 1 : 0);
    return scoreB - scoreA;
  });
}

function relayToPrimaryWindowClient(
  clients: SwWindowClientLike[],
  origin: string,
  message: unknown,
): boolean {
  for (const client of rankWindowClients(clients, origin)) {
    try {
      client.postMessage(message);
      return true;
    } catch {
      // Try next open window client when a client has just closed.
    }
  }
  return false;
}

function sendKeepaliveReceipt(
  endpoint: string | undefined,
  fetchImpl: typeof fetch | undefined,
  receipt: PushReceiptInput,
): Promise<void> {
  if (!endpoint || !receipt.event_id || typeof fetchImpl !== 'function') {
    return Promise.resolve();
  }
  return fetchImpl(endpoint, {
    method: 'POST',
    keepalive: true,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(receipt),
  })
    .then(() => undefined)
    .catch(() => undefined);
}

interface SwRelayRuntime {
  origin: string;
  defaultClickPath: string;
  foregroundMessageType: string;
  receiptMessageType: string;
  subscriptionRotatedMessageType: string;
  preferWindowRelay: boolean;
  fetchImpl: typeof fetch | undefined;
}

function deliverOrRelayReceipt(
  clients: SwWindowClientLike[],
  identity: ResolvedSwIdentity,
  options: AttachWebPushHandlersOptions,
  runtime: SwRelayRuntime,
  eventId: string | undefined,
  status: PushReceiptStatus,
): Promise<void> {
  if (!eventId) return Promise.resolve();
  const receipt: PushReceiptInput = {
    event_id: eventId,
    device_id: identity.deviceId,
    status,
    timestamp_epoch_ms: Date.now(),
  };
  if (runtime.preferWindowRelay) {
    const message: SwPushReceiptMessage = {
      type: runtime.receiptMessageType,
      receipt,
    };
    if (relayToPrimaryWindowClient(clients, runtime.origin, message)) {
      return Promise.resolve();
    }
  }
  const endpoint = resolveSwEndpoint(
    options.receiptEndpoint,
    identity.apiOrigin,
    DEFAULT_RECEIPT_PATH,
  );
  return sendKeepaliveReceipt(endpoint, runtime.fetchImpl, receipt);
}

function createPushHandler(
  swSelf: ServiceWorkerScopeLike,
  options: AttachWebPushHandlersOptions,
  runtime: SwRelayRuntime,
) {
  return (rawEvent: unknown) => {
    const event = rawEvent as SwPushEventLike;
    const payload = parsePushPayload(event);
    const clickPath = sanitizePushUrl(
      payload.clickPath ?? payload.click_path ?? runtime.defaultClickPath,
      runtime.origin,
    );
    const eventId = payload.notificationId ?? payload.event_id;

    const work = (async () => {
      const [clients, identity] = await Promise.all([
        swSelf.clients.matchAll({ type: 'window', includeUncontrolled: true }),
        resolveDeviceIdentity(options),
      ]);
      for (const client of clients) {
        try {
          client.postMessage({
            type: runtime.foregroundMessageType,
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
        const safePath = sanitizePushUrl(act.clickPath ?? act.click_path ?? clickPath, runtime.origin);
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
        deliverOrRelayReceipt(clients, identity, options, runtime, eventId, 'delivered'),
      ]);
    })();

    event.waitUntil(work);
  };
}

function createNotificationClickHandler(
  swSelf: ServiceWorkerScopeLike,
  options: AttachWebPushHandlersOptions,
  runtime: SwRelayRuntime,
) {
  return (rawEvent: unknown) => {
    const event = rawEvent as SwNotificationClickEventLike;
    event.notification.close();

    const data = event.notification.data ?? {};
    const actionMap = (data['actionMap'] as Record<string, string> | undefined) ?? {};
    const selectedRaw =
      event.action && Object.getOwnPropertyDescriptor(actionMap, event.action)?.value
        ? (Object.getOwnPropertyDescriptor(actionMap, event.action)?.value as string)
        : (data['clickPath'] as string | undefined);
    const targetPath = sanitizePushUrl(selectedRaw ?? runtime.defaultClickPath, runtime.origin);
    const targetUrl = runtime.origin ? `${runtime.origin}${targetPath}` : targetPath;
    const eventId = data['eventId'] as string | undefined;

    const work = (async () => {
      const [clients, identity] = await Promise.all([
        swSelf.clients.matchAll({ type: 'window', includeUncontrolled: true }),
        resolveDeviceIdentity(options),
      ]);
      await deliverOrRelayReceipt(clients, identity, options, runtime, eventId, 'clicked');
      for (const client of clients) {
        if (!runtime.origin || client.url.startsWith(runtime.origin)) {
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
}

function createSubscriptionChangeHandler(
  swSelf: ServiceWorkerScopeLike,
  options: AttachWebPushHandlersOptions,
  runtime: SwRelayRuntime,
) {
  return (rawEvent: unknown) => {
    const event = rawEvent as SwPushSubscriptionChangeEventLike;
    const work = (async () => {
      const [clients, identity] = await Promise.all([
        swSelf.clients.matchAll({ type: 'window', includeUncontrolled: true }),
        resolveDeviceIdentity(options),
      ]);
      let nextSub = event.newSubscription ?? null;
      if (!nextSub && swSelf.registration.pushManager && identity.vapidPublicKey) {
        try {
          nextSub = await swSelf.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(identity.vapidPublicKey),
          });
        } catch {
          return;
        }
      }
      if (!nextSub) return;

      const json = nextSub.toJSON();
      const subscription = {
        endpoint: nextSub.endpoint,
        ...(typeof nextSub.expirationTime === 'number' || nextSub.expirationTime === null
          ? { expirationTime: nextSub.expirationTime }
          : {}),
        keys: {
          p256dh: json.keys?.['p256dh'] ?? '',
          auth: json.keys?.['auth'] ?? '',
        },
      };

      if (runtime.preferWindowRelay) {
        const message: SwSubscriptionRotatedMessage = {
          type: runtime.subscriptionRotatedMessageType,
          device_id: identity.deviceId,
          platform: identity.platform,
          transport: 'web_vapid',
          subscription,
        };
        if (relayToPrimaryWindowClient(clients, runtime.origin, message)) {
          return;
        }
      }

      const syncEndpoint = resolveSwEndpoint(
        options.deviceSyncEndpoint,
        identity.apiOrigin,
        DEFAULT_DEVICE_SYNC_PATH,
      );
      if (!syncEndpoint || typeof runtime.fetchImpl !== 'function') {
        return;
      }
      await runtime.fetchImpl(syncEndpoint, {
        method: 'PUT',
        keepalive: true,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          device_id: identity.deviceId,
          platform: identity.platform,
          transport: 'web_vapid',
          subscription,
        }),
      }).catch(() => undefined);
    })();

    event.waitUntil(work);
  };
}

/**
 * Attaches hardened `push`, `notificationclick`, and `pushsubscriptionchange` listeners
 * inside a browser Service Worker (`ServiceWorkerGlobalScope`), reading persisted
 * `deviceId`, `platform`, `vapidPublicKey`, and `apiOrigin` metadata from IndexedDB.
 *
 * When open Window clients exist, relays `ABETA_PUSH_RECEIPT` and
 * `ABETA_PUSH_SUBSCRIPTION_ROTATED` messages via `client.postMessage(...)` so authenticated
 * foreground tabs can flush requests with Bearer headers, falling back to direct `fetch`
 * using `apiOrigin` + `vapidPublicKey` from IndexedDB when no Window client is open.
 *
 * Returns a detach function for deterministic unit testing.
 */
export function attachWebPushHandlers(
  swSelf: ServiceWorkerScopeLike,
  options: AttachWebPushHandlersOptions = {},
): () => void {
  const origin = swSelf.location?.origin ?? '';
  const runtime: SwRelayRuntime = {
    origin,
    defaultClickPath: sanitizePushUrl(options.defaultClickPath ?? '/', origin),
    foregroundMessageType: options.foregroundMessageType ?? DEFAULT_FOREGROUND_MESSAGE_TYPE,
    receiptMessageType: options.receiptMessageType ?? DEFAULT_RECEIPT_MESSAGE_TYPE,
    subscriptionRotatedMessageType:
      options.subscriptionRotatedMessageType ?? DEFAULT_SUBSCRIPTION_ROTATED_MESSAGE_TYPE,
    preferWindowRelay: options.preferWindowRelay ?? true,
    fetchImpl: options.fetchFn ?? globalThis.fetch,
  };

  const onPush = createPushHandler(swSelf, options, runtime);
  const onNotificationClick = createNotificationClickHandler(swSelf, options, runtime);
  const onSubscriptionChange = createSubscriptionChangeHandler(swSelf, options, runtime);

  swSelf.addEventListener('push', onPush);
  swSelf.addEventListener('notificationclick', onNotificationClick);
  swSelf.addEventListener('pushsubscriptionchange', onSubscriptionChange);

  return () => {
    swSelf.removeEventListener?.('push', onPush);
    swSelf.removeEventListener?.('notificationclick', onNotificationClick);
    swSelf.removeEventListener?.('pushsubscriptionchange', onSubscriptionChange);
  };
}
