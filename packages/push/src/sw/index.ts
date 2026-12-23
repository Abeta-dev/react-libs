import {
  hasPushControlChars,
  normalizePushApiOrigin,
  readPushDeviceMeta,
  validateSafePushHttpsUrl,
} from '../idb-meta';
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
  oldSubscription?:
    | (PushSubscription & {
        options?: { applicationServerKey?: BufferSource | null } | undefined;
      })
    | null;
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
  /**
   * Optional allowlist of normalized HTTPS (or loopback HTTP) origins permitted for direct
   * background Service Worker `fetch` calls. When provided, any `apiOrigin`, `receiptEndpoint`,
   * or `deviceSyncEndpoint` outside this allowlist fails closed.
   */
  allowedApiOrigins?: ReadonlyArray<string> | undefined;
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

const SW_SENTINEL_ORIGIN = 'https://abeta.invalid';
const FORBIDDEN_ACTION_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function validateStrictHttpsPushEndpoint(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || hasPushControlChars(raw)) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('\\')) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.origin === 'null') {
      return undefined;
    }
    return parsed.href;
  } catch {
    return undefined;
  }
}

function buildAllowedApiOrigins(raw: ReadonlyArray<string> | undefined): ReadonlySet<string> | null {
  if (raw === undefined) return null;
  const set = new Set<string>();
  for (const entry of raw) {
    const normalized = normalizePushApiOrigin(entry);
    if (normalized) set.add(normalized);
  }
  return set;
}

function isOriginPermitted(
  origin: string | undefined,
  allowedApiOrigins: ReadonlySet<string> | null,
): boolean {
  if (!origin) return false;
  return allowedApiOrigins === null || allowedApiOrigins.has(origin);
}

function normalizeSafeRelativePath(raw: string): string | undefined {
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\') || hasPushControlChars(raw)) {
    return undefined;
  }
  try {
    const parsed = new URL(raw, SW_SENTINEL_ORIGIN);
    if (parsed.origin !== SW_SENTINEL_ORIGIN) return undefined;
    const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    return normalized.startsWith('/') && !normalized.startsWith('//') ? normalized : undefined;
  } catch {
    return undefined;
  }
}

function sanitizeNotificationAssetUrl(raw: string | undefined): string | undefined {
  if (!raw || typeof raw !== 'string' || hasPushControlChars(raw)) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('\\')) return undefined;
  if (trimmed.startsWith('/')) {
    return normalizeSafeRelativePath(trimmed);
  }
  return validateSafePushHttpsUrl(trimmed);
}

function hasExactOrigin(url: string | undefined, origin: string): boolean {
  if (origin === 'null') return false;
  if (!origin) return true;
  if (!url) return false;
  try {
    const parsedOrigin = new URL(url).origin;
    return parsedOrigin !== 'null' && parsedOrigin === origin;
  } catch {
    return false;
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
  runtime: SwRelayRuntime,
): Promise<ResolvedSwIdentity> {
  const persisted = await readPushDeviceMeta(options.indexedDB);
  const candidateOrigin = normalizePushApiOrigin(options.apiOrigin) ?? persisted?.apiOrigin;
  const apiOrigin = isOriginPermitted(candidateOrigin, runtime.allowedApiOrigins)
    ? candidateOrigin
    : undefined;
  return {
    deviceId: persisted?.deviceId || options.deviceId || 'sw',
    platform: persisted?.platform || options.platform || 'web_desktop',
    vapidPublicKey: options.vapidPublicKey?.trim() || persisted?.vapidPublicKey,
    apiOrigin,
  };
}

function resolveExplicitRelativeEndpoint(
  trimmed: string,
  apiOrigin: string | undefined,
  runtime: SwRelayRuntime,
): string | undefined {
  const safePath = normalizeSafeRelativePath(trimmed);
  if (!safePath) return undefined;
  if (apiOrigin) {
    return isOriginPermitted(apiOrigin, runtime.allowedApiOrigins)
      ? `${apiOrigin}${safePath}`
      : undefined;
  }
  if (runtime.allowedApiOrigins !== null) {
    const selfOrigin = normalizePushApiOrigin(runtime.origin);
    return isOriginPermitted(selfOrigin, runtime.allowedApiOrigins) ? safePath : undefined;
  }
  return safePath;
}

function resolveExplicitAbsoluteEndpoint(
  trimmed: string,
  runtime: SwRelayRuntime,
): string | undefined {
  const safeAbsolute = validateSafePushHttpsUrl(trimmed);
  if (!safeAbsolute) return undefined;
  const parsedOrigin = normalizePushApiOrigin(safeAbsolute);
  return isOriginPermitted(parsedOrigin, runtime.allowedApiOrigins) ? safeAbsolute : undefined;
}

function resolveSwEndpoint(
  explicitEndpoint: string | undefined,
  apiOrigin: string | undefined,
  defaultPath: string,
  runtime: SwRelayRuntime,
): string | undefined {
  if (explicitEndpoint !== undefined) {
    if (typeof explicitEndpoint !== 'string' || hasPushControlChars(explicitEndpoint)) {
      return undefined;
    }
    const trimmed = explicitEndpoint.trim();
    if (!trimmed || trimmed.includes('\\')) return undefined;
    return trimmed.startsWith('/')
      ? resolveExplicitRelativeEndpoint(trimmed, apiOrigin, runtime)
      : resolveExplicitAbsoluteEndpoint(trimmed, runtime);
  }
  return apiOrigin && isOriginPermitted(apiOrigin, runtime.allowedApiOrigins)
    ? `${apiOrigin}${defaultPath}`
    : undefined;
}

function rankWindowClients(
  clients: SwWindowClientLike[],
  origin: string,
): SwWindowClientLike[] {
  if (origin === 'null') return [];
  const pool = origin ? clients.filter((c) => hasExactOrigin(c.url, origin)) : clients;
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
  allowedApiOrigins: ReadonlySet<string> | null;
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
    runtime,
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
        resolveDeviceIdentity(options, runtime),
      ]);
      for (const client of rankWindowClients(clients, runtime.origin)) {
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
        if (typeof act.action === 'string' && act.action && !FORBIDDEN_ACTION_KEYS.has(act.action)) {
          Object.defineProperty(actionMap, act.action, {
            value: safePath,
            enumerable: true,
            configurable: true,
            writable: true,
          });
        }
        return { action: act.action, title: act.title };
      });

      const icon =
        sanitizeNotificationAssetUrl(payload.iconUrl) ??
        sanitizeNotificationAssetUrl(options.defaultIcon);
      const badge =
        sanitizeNotificationAssetUrl(payload.badgeUrl) ??
        sanitizeNotificationAssetUrl(options.defaultBadge);

      const notifOptions: NotificationOptions & { actions?: Array<{ action: string; title: string }> } = {
        body: payload.body,
        ...(icon ? { icon } : {}),
        ...(badge ? { badge } : {}),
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
    const actionDesc =
      event.action && !FORBIDDEN_ACTION_KEYS.has(event.action)
        ? Object.getOwnPropertyDescriptor(actionMap, event.action)
        : undefined;
    const selectedRaw =
      typeof actionDesc?.value === 'string' && actionDesc.value
        ? actionDesc.value
        : (data['clickPath'] as string | undefined);
    const safeOrigin = runtime.origin && runtime.origin !== 'null' ? runtime.origin : '';
    const targetPath = sanitizePushUrl(selectedRaw ?? runtime.defaultClickPath, safeOrigin);
    const targetUrl = safeOrigin ? `${safeOrigin}${targetPath}` : targetPath;
    const eventId = data['eventId'] as string | undefined;

    const work = (async () => {
      const [clients, identity] = await Promise.all([
        swSelf.clients.matchAll({ type: 'window', includeUncontrolled: true }),
        resolveDeviceIdentity(options, runtime),
      ]);
      await deliverOrRelayReceipt(clients, identity, options, runtime, eventId, 'clicked');
      for (const client of rankWindowClients(clients, runtime.origin)) {
        await client.focus();
        if (typeof client.navigate === 'function' && client.url !== targetUrl) {
          await client.navigate(targetUrl).catch(() => undefined);
        }
        return;
      }
      await swSelf.clients.openWindow(targetUrl);
    })();

    event.waitUntil(work);
  };
}

function extractValidatedRotatedSubscription(
  nextSub: PushSubscription,
): SwSubscriptionRotatedMessage['subscription'] | null {
  const endpoint = validateStrictHttpsPushEndpoint(nextSub.endpoint);
  if (!endpoint) return null;
  const json = nextSub.toJSON();
  const keys = json.keys;
  if (!keys || typeof keys !== 'object') return null;
  const rawP256dh = Object.prototype.hasOwnProperty.call(keys, 'p256dh') ? keys['p256dh'] : undefined;
  const rawAuth = Object.prototype.hasOwnProperty.call(keys, 'auth') ? keys['auth'] : undefined;
  const p256dh =
    typeof rawP256dh === 'string' && !hasPushControlChars(rawP256dh) ? rawP256dh.trim() : '';
  const auth = typeof rawAuth === 'string' && !hasPushControlChars(rawAuth) ? rawAuth.trim() : '';
  if (!p256dh || !auth) return null;
  const hasValidExpiration =
    (typeof nextSub.expirationTime === 'number' && Number.isFinite(nextSub.expirationTime)) ||
    nextSub.expirationTime === null;
  return {
    endpoint,
    ...(hasValidExpiration ? { expirationTime: nextSub.expirationTime } : {}),
    keys: { p256dh, auth },
  };
}

async function resolveNextPushSubscription(
  swSelf: ServiceWorkerScopeLike,
  event: SwPushSubscriptionChangeEventLike,
  identity: ResolvedSwIdentity,
): Promise<PushSubscription | null> {
  if (event.newSubscription) return event.newSubscription;
  if (!swSelf.registration.pushManager) return null;
  try {
    const applicationServerKey =
      event.oldSubscription?.options?.applicationServerKey ??
      (identity.vapidPublicKey ? urlBase64ToUint8Array(identity.vapidPublicKey) : undefined);
    if (!applicationServerKey) return null;
    return await swSelf.registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    });
  } catch {
    return null;
  }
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
        resolveDeviceIdentity(options, runtime),
      ]);
      const nextSub = await resolveNextPushSubscription(swSelf, event, identity);
      if (!nextSub) return;

      const subscription = extractValidatedRotatedSubscription(nextSub);
      if (!subscription) return;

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
        runtime,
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
    allowedApiOrigins: buildAllowedApiOrigins(options.allowedApiOrigins),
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
