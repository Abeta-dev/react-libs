import { hasPushControlChars, validateStrictHttpsPushEndpoint } from '../scope-url';
import { urlBase64ToUint8Array } from '../support';
import type { NotificationAction, PushPayload } from '../types';
import {
  buildAllowedApiOrigins,
  buildExcludedScopePaths,
  FORBIDDEN_ACTION_KEYS,
  resolveScopeBasePath,
  sanitizeClickPath,
  sanitizeNotificationAssetUrl,
} from './scope-security';
import {
  buildSwNotificationActions,
  DEFAULT_DEVICE_SYNC_PATH,
  DEFAULT_FOREGROUND_MESSAGE_TYPE,
  DEFAULT_RECEIPT_MESSAGE_TYPE,
  DEFAULT_SUBSCRIPTION_ROTATED_MESSAGE_TYPE,
  deliverOrRelayReceipt,
  rankWindowClients,
  relayToPrimaryWindowClient,
  resolveDeviceIdentity,
  resolveSwEndpoint,
  syncRotatedSubscription,
  type AttachWebPushHandlersOptions,
  type ResolvedSwIdentity,
  type ServiceWorkerScopeLike,
  type SwNotificationClickEventLike,
  type SwPushEventLike,
  type SwPushSubscriptionChangeEventLike,
  type SwRelayRuntime,
  type SwSubscriptionRotatedMessage,
} from './sw-relay';

export {
  DEFAULT_FOREGROUND_MESSAGE_TYPE,
  DEFAULT_RECEIPT_MESSAGE_TYPE,
  DEFAULT_SUBSCRIPTION_ROTATED_MESSAGE_TYPE,
};
export type {
  AttachWebPushHandlersOptions,
  ServiceWorkerScopeLike,
  SwClientsLike,
  SwNotificationClickEventLike,
  SwPushEventLike,
  SwPushReceiptMessage,
  SwPushSubscriptionChangeEventLike,
  SwRegistrationLike,
  SwRelayedReceipt,
  SwSubscriptionRotatedMessage,
  SwWindowClientLike,
} from './sw-relay';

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

function buildPushNotificationOptions(
  payload: PushPayload,
  clickPath: string,
  eventId: string | undefined,
  actionMap: Record<string, string>,
  swActions: Array<{ action: string; title: string }>,
  runtime: SwRelayRuntime,
): NotificationOptions & { actions?: Array<{ action: string; title: string }> } {
  const icon = sanitizeNotificationAssetUrl(payload.iconUrl) ?? runtime.defaultIcon;
  const badge = sanitizeNotificationAssetUrl(payload.badgeUrl) ?? runtime.defaultBadge;

  return {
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
}

function buildForegroundActions(
  swActions: ReadonlyArray<{ action: string; title: string }>,
  actionMap: Record<string, string>,
  fallbackClickPath: string,
): NotificationAction[] {
  return swActions.map((act) => {
    const desc = Object.getOwnPropertyDescriptor(actionMap, act.action);
    const safeClickPath = typeof desc?.value === 'string' ? desc.value : fallbackClickPath;
    return {
      action: act.action,
      title: act.title,
      clickPath: safeClickPath,
    };
  });
}

function buildForegroundPushPayload(
  payload: PushPayload,
  clickPath: string,
  swActions: ReadonlyArray<{ action: string; title: string }>,
  actionMap: Record<string, string>,
): PushPayload {
  const rest: PushPayload = { ...payload };
  delete rest.iconUrl;
  delete rest.badgeUrl;
  delete rest.imageUrl;
  delete rest.click_path;
  delete rest.actions;
  const iconUrl = sanitizeNotificationAssetUrl(payload.iconUrl);
  const badgeUrl = sanitizeNotificationAssetUrl(payload.badgeUrl);
  const imageUrl = sanitizeNotificationAssetUrl(payload.imageUrl);
  const actions = buildForegroundActions(swActions, actionMap, clickPath);
  return {
    ...rest,
    clickPath,
    ...(iconUrl ? { iconUrl } : {}),
    ...(badgeUrl ? { badgeUrl } : {}),
    ...(imageUrl ? { imageUrl } : {}),
    ...(actions.length > 0 ? { actions } : {}),
  };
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
    const { actionMap, swActions } = buildSwNotificationActions(
      payload.actions,
      clickPath,
      runtime,
    );
    const foregroundPayload = buildForegroundPushPayload(payload, clickPath, swActions, actionMap);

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
            payload: foregroundPayload,
          });
        } catch {
          // ignore closed window clients
        }
      }

      const navWithBadge = (
        globalThis as { navigator?: { setAppBadge?: (n?: number) => Promise<void> } }
      ).navigator;
      if (
        typeof payload.badgeCount === 'number' &&
        typeof navWithBadge?.setAppBadge === 'function'
      ) {
        await navWithBadge.setAppBadge(payload.badgeCount).catch(() => undefined);
      }

      const notifOptions = buildPushNotificationOptions(
        payload,
        clickPath,
        eventId,
        actionMap,
        swActions,
        runtime,
      );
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
      const syncEndpoint = resolveSwEndpoint(
        options.deviceSyncEndpoint,
        identity.apiBaseUrl,
        identity.apiOrigin,
        DEFAULT_DEVICE_SYNC_PATH,
        runtime,
      );
      await syncRotatedSubscription(
        syncEndpoint,
        runtime.fetchImpl,
        identity.deviceId,
        identity.platform,
        subscription,
      );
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
