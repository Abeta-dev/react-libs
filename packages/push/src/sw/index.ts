import {
  hasPushControlChars,
  normalizePushApiBaseUrl,
  normalizePushApiOrigin,
  readPushDeviceMeta,
  validateSafePushHttpsUrl,
} from '../idb-meta';
import { urlBase64ToUint8Array } from '../support';
import type { PushPayload, PushPlatform, PushReceiptInput, PushReceiptStatus } from '../types';
import {
  buildAllowedApiOrigins,
  buildExcludedScopePaths,
  FORBIDDEN_ACTION_KEYS,
  hasExactOrigin,
  isApiBaseUrlPermitted,
  isClientWithinScope,
  isOriginPermitted,
  normalizeSafeRelativePath,
  resolveScopeBasePath,
  sanitizeClickPath,
  sanitizeNotificationAssetUrl,
  validateStrictHttpsPushEndpoint,
} from './scope-security';

export const DEFAULT_FOREGROUND_MESSAGE_TYPE = 'ABETA_PUSH_FOREGROUND';
export const DEFAULT_RECEIPT_MESSAGE_TYPE = 'ABETA_PUSH_RECEIPT';
export const DEFAULT_SUBSCRIPTION_ROTATED_MESSAGE_TYPE = 'ABETA_PUSH_SUBSCRIPTION_ROTATED';

const DEFAULT_RECEIPT_PATH = '/api/v1/push/receipts';
const DEFAULT_DEVICE_SYNC_PATH = '/api/v1/push/devices';
const RECEIPT_FETCH_TIMEOUT_MS = 4_000;
const SENTINEL_DEVICE_ID = 'sw';

export type SwRelayedReceipt = Omit<PushReceiptInput, 'device_id'> & {
  device_id?: string | undefined;
};

export interface SwPushReceiptMessage {
  type: string;
  scopePath: string;
  receipt: SwRelayedReceipt;
}

export interface SwSubscriptionRotatedMessage {
  type: string;
  scopePath: string;
  device_id?: string | undefined;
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
  scope?: string | undefined;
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
  /** Optional default icon URL used when payload omits `iconUrl` (omitted when unspecified). */
  defaultIcon?: string;
  /** Optional default monochrome badge URL used on Android status bars (omitted when unspecified). */
  defaultBadge?: string;
  /** Default click path when payload omits `clickPath` (default: derived from `registration.scope`, e.g. `/` or `/admin/`). */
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
   * Optional non-secret BFF API base URL preserving any subpath prefix (e.g.
   * `"https://app.example.com/api/admin"` or `"/api/admin"`) used when resolving
   * default background SW endpoints. Takes precedence over bare `apiOrigin`.
   */
  apiBaseUrl?: string | undefined;
  /**
   * Optional allowlist of normalized HTTPS (or loopback HTTP) origins permitted for direct
   * background Service Worker `fetch` calls. When provided, any `apiOrigin`, `apiBaseUrl`,
   * `receiptEndpoint`, or `deviceSyncEndpoint` outside this allowlist fails closed.
   */
  allowedApiOrigins?: ReadonlyArray<string> | undefined;
  /**
   * Optional subpath prefixes excluded from Window-client matching (e.g. `['/admin/']` on a
   * root `'/'` Service Worker so public notifications never post into or steal focus from
   * sibling subpath app tabs).
   */
  excludeScopePaths?: ReadonlyArray<string> | undefined;
  /**
   * Forwarded to `clients.matchAll({ type: 'window', includeUncontrolled })` (default: `true`).
   * Set `false` to match only Window clients actively controlled by this Service Worker.
   */
  includeUncontrolled?: boolean | undefined;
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
  deviceId: string | undefined;
  platform: PushPlatform;
  vapidPublicKey: string | undefined;
  apiOrigin: string | undefined;
  apiBaseUrl: string | undefined;
}

function normalizeAuthenticSwDeviceId(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || hasPushControlChars(raw)) return undefined;
  const trimmed = raw.trim();
  return trimmed && trimmed !== SENTINEL_DEVICE_ID ? trimmed : undefined;
}

async function resolveDeviceIdentity(
  options: AttachWebPushHandlersOptions,
  runtime: SwRelayRuntime,
): Promise<ResolvedSwIdentity> {
  const persisted = await readPushDeviceMeta(options.indexedDB, runtime.scopePath);
  const explicitBaseUrl = normalizePushApiBaseUrl(options.apiBaseUrl);
  const explicitOrigin = normalizePushApiOrigin(options.apiOrigin);
  const candidateBaseUrl =
    explicitBaseUrl ?? (explicitOrigin ? undefined : persisted?.apiBaseUrl);
  const apiBaseUrl = isApiBaseUrlPermitted(
    candidateBaseUrl,
    runtime.origin,
    runtime.allowedApiOrigins,
  )
    ? candidateBaseUrl
    : undefined;
  const candidateOrigin =
    explicitOrigin ??
    (apiBaseUrl ? normalizePushApiOrigin(apiBaseUrl) : undefined) ??
    persisted?.apiOrigin;
  const apiOrigin = isOriginPermitted(candidateOrigin, runtime.allowedApiOrigins)
    ? candidateOrigin
    : undefined;
  return {
    deviceId:
      normalizeAuthenticSwDeviceId(persisted?.deviceId) ??
      normalizeAuthenticSwDeviceId(options.deviceId),
    platform: persisted?.platform || options.platform || 'web_desktop',
    vapidPublicKey: options.vapidPublicKey?.trim() || persisted?.vapidPublicKey,
    apiOrigin,
    apiBaseUrl,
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
  apiBaseUrl: string | undefined,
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
  if (apiBaseUrl && isApiBaseUrlPermitted(apiBaseUrl, runtime.origin, runtime.allowedApiOrigins)) {
    return `${apiBaseUrl}${defaultPath}`;
  }
  return apiOrigin && isOriginPermitted(apiOrigin, runtime.allowedApiOrigins)
    ? `${apiOrigin}${defaultPath}`
    : undefined;
}

function rankWindowClients(
  clients: SwWindowClientLike[],
  origin: string,
  scopePath = '/',
  excludeScopePaths: ReadonlyArray<string> = [],
): SwWindowClientLike[] {
  if (!origin || origin === 'null') return [];
  const pool = clients.filter(
    (c) =>
      hasExactOrigin(c.url, origin) &&
      isClientWithinScope(c.url, scopePath, excludeScopePaths),
  );
  return [...pool].sort((a, b) => {
    const scoreA = (a.focused ? 2 : 0) + (a.visibilityState === 'visible' ? 1 : 0);
    const scoreB = (b.focused ? 2 : 0) + (b.visibilityState === 'visible' ? 1 : 0);
    return scoreB - scoreA;
  });
}

function relayToPrimaryWindowClient(
  clients: SwWindowClientLike[],
  runtime: SwRelayRuntime,
  message: unknown,
): boolean {
  for (const client of rankWindowClients(
    clients,
    runtime.origin,
    runtime.scopePath,
    runtime.excludeScopePaths,
  )) {
    try {
      client.postMessage(message);
      return true;
    } catch {
      // Try next open window client when a client has just closed.
    }
  }
  return false;
}

function createBoundedReceiptSignal(): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    try {
      return AbortSignal.timeout(RECEIPT_FETCH_TIMEOUT_MS);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function sendKeepaliveReceipt(
  endpoint: string | undefined,
  fetchImpl: typeof fetch | undefined,
  receipt: SwRelayedReceipt,
): Promise<void> {
  if (!endpoint || !receipt.event_id || typeof fetchImpl !== 'function') {
    return Promise.resolve();
  }
  const signal = createBoundedReceiptSignal();
  return fetchImpl(endpoint, {
    method: 'POST',
    keepalive: true,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(receipt),
    ...(signal ? { signal } : {}),
  })
    .then(() => undefined)
    .catch(() => undefined);
}

interface SwRelayRuntime {
  origin: string;
  scopePath: string;
  excludeScopePaths: readonly string[];
  includeUncontrolled: boolean;
  defaultClickPath: string;
  defaultIcon: string | undefined;
  defaultBadge: string | undefined;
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
  const receipt: SwRelayedReceipt = {
    event_id: eventId,
    ...(identity.deviceId ? { device_id: identity.deviceId } : {}),
    status,
    timestamp_epoch_ms: Date.now(),
  };
  if (runtime.preferWindowRelay) {
    const message: SwPushReceiptMessage = {
      type: runtime.receiptMessageType,
      scopePath: runtime.scopePath,
      receipt,
    };
    if (relayToPrimaryWindowClient(clients, runtime, message)) {
      return Promise.resolve();
    }
  }
  const endpoint = resolveSwEndpoint(
    options.receiptEndpoint,
    identity.apiBaseUrl,
    identity.apiOrigin,
    DEFAULT_RECEIPT_PATH,
    runtime,
  );
  return sendKeepaliveReceipt(endpoint, runtime.fetchImpl, receipt);
}

function parseNotificationAction(
  raw: unknown,
  defaultClickPath: string,
): { actionKey: string; title: string; rawPath: string } | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as {
    action?: unknown;
    title?: unknown;
    clickPath?: unknown;
    click_path?: unknown;
  };
  const actionKey = typeof item.action === 'string' ? item.action.trim() : '';
  const title = typeof item.title === 'string' ? item.title.trim() : '';
  if (!actionKey || !title || FORBIDDEN_ACTION_KEYS.has(actionKey)) return null;
  let rawPath = defaultClickPath;
  if (typeof item.clickPath === 'string') {
    rawPath = item.clickPath;
  } else if (typeof item.click_path === 'string') {
    rawPath = item.click_path;
  }
  return { actionKey, title, rawPath };
}

function buildSwNotificationActions(
  rawActions: unknown,
  defaultClickPath: string,
  runtime: SwRelayRuntime,
): { actionMap: Record<string, string>; swActions: Array<{ action: string; title: string }> } {
  const actionMap: Record<string, string> = {};
  const swActions: Array<{ action: string; title: string }> = [];
  if (!Array.isArray(rawActions)) {
    return { actionMap, swActions };
  }
  for (const act of rawActions) {
    if (swActions.length >= 2) break;
    const parsed = parseNotificationAction(act, defaultClickPath);
    if (!parsed) continue;
    const safePath = sanitizeClickPath(
      parsed.rawPath,
      runtime.origin,
      runtime.defaultClickPath,
      runtime.scopePath,
    );
    Object.defineProperty(actionMap, parsed.actionKey, {
      value: safePath,
      enumerable: true,
      configurable: true,
      writable: true,
    });
    swActions.push({ action: parsed.actionKey, title: parsed.title });
  }
  return { actionMap, swActions };
}

function createPushHandler(
  swSelf: ServiceWorkerScopeLike,
  options: AttachWebPushHandlersOptions,
  runtime: SwRelayRuntime,
) {
  return (rawEvent: unknown) => {
    const event = rawEvent as SwPushEventLike;
    const payload = parsePushPayload(event);
    const clickPath = sanitizeClickPath(
      payload.clickPath ?? payload.click_path,
      runtime.origin,
      runtime.defaultClickPath,
      runtime.scopePath,
    );
    const eventId = payload.notificationId ?? payload.event_id;

    const work = (async () => {
      const [clients, identity] = await Promise.all([
        swSelf.clients.matchAll({
          type: 'window',
          includeUncontrolled: runtime.includeUncontrolled,
        }),
        resolveDeviceIdentity(options, runtime),
      ]);
      for (const client of rankWindowClients(
        clients,
        runtime.origin,
        runtime.scopePath,
        runtime.excludeScopePaths,
      )) {
        try {
          client.postMessage({
            type: runtime.foregroundMessageType,
            scopePath: runtime.scopePath,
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

      const { actionMap, swActions } = buildSwNotificationActions(
        payload.actions,
        clickPath,
        runtime,
      );

      const icon = sanitizeNotificationAssetUrl(payload.iconUrl) ?? runtime.defaultIcon;
      const badge = sanitizeNotificationAssetUrl(payload.badgeUrl) ?? runtime.defaultBadge;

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
    const targetPath = sanitizeClickPath(
      selectedRaw,
      safeOrigin,
      runtime.defaultClickPath,
      runtime.scopePath,
    );
    const targetUrl = safeOrigin ? `${safeOrigin}${targetPath}` : targetPath;
    const eventId = data['eventId'] as string | undefined;

    const work = (async () => {
      const clients = await swSelf.clients.matchAll({
        type: 'window',
        includeUncontrolled: runtime.includeUncontrolled,
      });

      const focusOrOpen = async () => {
        for (const client of rankWindowClients(
          clients,
          runtime.origin,
          runtime.scopePath,
          runtime.excludeScopePaths,
        )) {
          try {
            await client.focus();
          } catch {
            continue;
          }
          if (typeof client.navigate === 'function' && client.url !== targetUrl) {
            await client.navigate(targetUrl).catch(() => undefined);
          }
          return;
        }
        await swSelf.clients.openWindow(targetUrl);
      };

      const receiptWork = async () => {
        if (!eventId) return;
        const identity = await resolveDeviceIdentity(options, runtime);
        await deliverOrRelayReceipt(clients, identity, options, runtime, eventId, 'clicked');
      };

      await Promise.all([focusOrOpen(), receiptWork()]);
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
        swSelf.clients.matchAll({
          type: 'window',
          includeUncontrolled: runtime.includeUncontrolled,
        }),
        resolveDeviceIdentity(options, runtime),
      ]);
      const nextSub = await resolveNextPushSubscription(swSelf, event, identity);
      if (!nextSub) return;

      const subscription = extractValidatedRotatedSubscription(nextSub);
      if (!subscription) return;

      if (runtime.preferWindowRelay) {
        const message: SwSubscriptionRotatedMessage = {
          type: runtime.subscriptionRotatedMessageType,
          scopePath: runtime.scopePath,
          ...(identity.deviceId ? { device_id: identity.deviceId } : {}),
          platform: identity.platform,
          transport: 'web_vapid',
          subscription,
        };
        if (relayToPrimaryWindowClient(clients, runtime, message)) {
          return;
        }
      }

      // Never issue a direct background PUT /devices without an authentic persisted deviceId
      if (!identity.deviceId) {
        return;
      }

      const syncEndpoint = resolveSwEndpoint(
        options.deviceSyncEndpoint,
        identity.apiBaseUrl,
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
 * inside a browser Service Worker (`ServiceWorkerGlobalScope`), reading scope-partitioned
 * `deviceId`, `platform`, `vapidPublicKey`, `apiOrigin`, and `apiBaseUrl` metadata from
 * IndexedDB.
 *
 * When open Window clients exist, relays `ABETA_PUSH_RECEIPT` and
 * `ABETA_PUSH_SUBSCRIPTION_ROTATED` messages (tagged with `scopePath`) via
 * `client.postMessage(...)` so authenticated foreground tabs can flush requests with Bearer
 * headers, falling back to direct `fetch` using `apiBaseUrl` / `apiOrigin` + `vapidPublicKey`
 * from IndexedDB when no Window client is open.
 *
 * Returns a detach function for deterministic unit testing.
 */
export function attachWebPushHandlers(
  swSelf: ServiceWorkerScopeLike,
  options: AttachWebPushHandlersOptions = {},
): () => void {
  const origin = swSelf.location?.origin ?? '';
  const scopePath = resolveScopeBasePath(swSelf.registration?.scope);
  const excludeScopePaths = buildExcludedScopePaths(options.excludeScopePaths);
  const defaultClickPath =
    options.defaultClickPath !== undefined
      ? sanitizeClickPath(options.defaultClickPath, origin, scopePath, scopePath)
      : scopePath;
  const defaultIcon = sanitizeNotificationAssetUrl(options.defaultIcon);
  const defaultBadge = sanitizeNotificationAssetUrl(options.defaultBadge);

  const runtime: SwRelayRuntime = {
    origin,
    scopePath,
    excludeScopePaths,
    includeUncontrolled: options.includeUncontrolled ?? true,
    defaultClickPath,
    defaultIcon,
    defaultBadge,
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
