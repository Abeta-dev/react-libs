import {
  resolveScopeBasePath,
  sanitizeClickPath,
  sanitizeNotificationAssetUrl,
} from '../sw/scope-security';
import {
  ensureScopedSwRegistration,
  findExactScopedRegistration,
  freezeRelativeSwScope,
  freezeRelativeSwUrl,
  inferSwScope,
  requestNotificationPermissionOrThrow,
} from '../sw-registration';
import type { PushAdapter, PushAdapterSubscription, PushPayload, PushTransport } from '../types';

export interface FirebaseMessagingLike {
  getToken: (
    messaging: unknown,
    options?: { vapidKey?: string; serviceWorkerRegistration?: ServiceWorkerRegistration },
  ) => Promise<string>;
  deleteToken?: (messaging: unknown) => Promise<boolean>;
  onMessage?: (
    messaging: unknown,
    next: (payload: {
      notification?: { title?: string; body?: string; icon?: string; badge?: string; image?: string };
      data?: Record<string, string>;
      fcmOptions?: { link?: string };
    }) => void,
  ) => () => void;
}

export interface FcmPushAdapterOptions {
  /** Firebase Messaging instance created via `getMessaging(firebaseApp)`. */
  messaging: unknown;
  /** Injected `firebase/messaging` module functions (keeps `firebase` strictly optional). */
  messagingSdk: FirebaseMessagingLike;
  /** Optional Firebase Web Push certificate key pair (VAPID key). */
  vapidKey?: string;
  /** Optional Service Worker URL (default: `/firebase-messaging-sw.js`). */
  serviceWorkerUrl?: string;
  /** Optional Service Worker registration scope (default: inferred from `serviceWorkerUrl`, e.g. `/admin/firebase-messaging-sw.js` -> `/admin/`, `/firebase-messaging-sw.js` -> `/`). */
  scope?: string;
}

/**
 * Isolated optional Firebase Cloud Messaging (FCM) Web adapter (`@abeta.dev/push/fcm`).
 * Consumes an injected `firebase/messaging` SDK instance so VAPID-only consumers never bundle Firebase.
 */
export class FcmPushAdapter implements PushAdapter {
  readonly transport: PushTransport = 'fcm_web';
  readonly serviceWorkerUrl: string;
  readonly scope: string;
  private readonly scopePath: string;
  private readonly messaging: unknown;
  private readonly sdk: FirebaseMessagingLike;
  private readonly fallbackVapidKey: string | undefined;
  private cachedToken: string | null = null;

  constructor(options: FcmPushAdapterOptions) {
    this.messaging = options.messaging;
    this.sdk = options.messagingSdk;
    this.fallbackVapidKey = options.vapidKey;
    this.serviceWorkerUrl = freezeRelativeSwUrl(
      options.serviceWorkerUrl ?? '/firebase-messaging-sw.js',
    );
    const rawScope = options.scope?.trim() || inferSwScope(this.serviceWorkerUrl);
    this.scope = freezeRelativeSwScope(rawScope);
    this.scopePath = resolveScopeBasePath(this.scope);
  }

  private async ensureSwRegistration(): Promise<ServiceWorkerRegistration | undefined> {
    if (
      typeof navigator === 'undefined' ||
      !('serviceWorker' in navigator) ||
      !navigator.serviceWorker
    ) {
      return undefined;
    }
    return ensureScopedSwRegistration(this.serviceWorkerUrl, this.scope);
  }

  async getExistingSubscription(): Promise<PushAdapterSubscription | null> {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
      this.cachedToken = null;
      return null;
    }
    if (this.cachedToken) {
      return {
        transport: this.transport,
        token: this.cachedToken,
      };
    }
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return null;
    }
    try {
      const existingRegistration = await findExactScopedRegistration(this.scope);
      if (
        !existingRegistration?.pushManager ||
        typeof existingRegistration.pushManager.getSubscription !== 'function'
      ) {
        return null;
      }
      const existingPushSub = await existingRegistration.pushManager.getSubscription();
      if (!existingPushSub) {
        return null;
      }
      const vapidKey = (this.fallbackVapidKey ?? '').trim();
      const token = await this.sdk.getToken(this.messaging, {
        ...(vapidKey ? { vapidKey } : {}),
        serviceWorkerRegistration: existingRegistration,
      });
      if (!token) {
        return null;
      }
      this.cachedToken = token;
      return {
        transport: this.transport,
        token,
      };
    } catch {
      return null;
    }
  }

  async subscribe(vapidPublicKey?: string): Promise<PushAdapterSubscription> {
    await requestNotificationPermissionOrThrow();

    const vapidKey = (this.fallbackVapidKey ?? vapidPublicKey ?? '').trim();
    const serviceWorkerRegistration = await this.ensureSwRegistration();
    const token = await this.sdk.getToken(this.messaging, {
      ...(vapidKey ? { vapidKey } : {}),
      ...(serviceWorkerRegistration ? { serviceWorkerRegistration } : {}),
    });
    if (!token) {
      throw new Error('Firebase Messaging returned an empty registration token.');
    }
    this.cachedToken = token;
    return {
      transport: this.transport,
      token,
    };
  }

  async unsubscribe(): Promise<void> {
    try {
      if (this.sdk.deleteToken) {
        await this.sdk.deleteToken(this.messaging);
      }
    } finally {
      this.cachedToken = null;
    }
  }

  onForegroundMessage(listener: (payload: PushPayload) => void): () => void {
    if (!this.sdk.onMessage) {
      return () => undefined;
    }
    return this.sdk.onMessage(this.messaging, (raw) => {
      const origin =
        typeof globalThis !== 'undefined' &&
        typeof globalThis.location?.origin === 'string' &&
        globalThis.location.origin !== 'null'
          ? globalThis.location.origin
          : '';
      const rawClickPath =
        raw.data?.['clickPath'] ?? raw.data?.['click_path'] ?? raw.fcmOptions?.link;
      const clickPath = rawClickPath
        ? sanitizeClickPath(rawClickPath, origin, '', this.scopePath) || undefined
        : undefined;
      const notificationId = raw.data?.['notificationId'] ?? raw.data?.['event_id'];
      const category = raw.data?.['category'];
      const iconUrl =
        sanitizeNotificationAssetUrl(raw.notification?.icon) ??
        sanitizeNotificationAssetUrl(raw.data?.['iconUrl']);
      const badgeUrl =
        sanitizeNotificationAssetUrl(raw.notification?.badge) ??
        sanitizeNotificationAssetUrl(raw.data?.['badgeUrl']);
      const imageUrl =
        sanitizeNotificationAssetUrl(raw.notification?.image) ??
        sanitizeNotificationAssetUrl(raw.data?.['imageUrl']);
      listener({
        title: raw.notification?.title ?? raw.data?.['title'] ?? 'New Notification',
        body: raw.notification?.body ?? raw.data?.['body'] ?? '',
        ...(notificationId ? { notificationId } : {}),
        ...(category ? { category } : {}),
        ...(clickPath ? { clickPath } : {}),
        ...(iconUrl ? { iconUrl } : {}),
        ...(badgeUrl ? { badgeUrl } : {}),
        ...(imageUrl ? { imageUrl } : {}),
        ...(raw.data ? { data: raw.data } : {}),
      });
    });
  }
}
