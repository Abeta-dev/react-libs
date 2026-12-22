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
      notification?: { title?: string; body?: string; icon?: string; image?: string };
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
  /** Optional root Service Worker URL (default: `/firebase-messaging-sw.js`). */
  serviceWorkerUrl?: string;
  /** Optional Service Worker registration scope (default: `/`). */
  scope?: string;
}

/**
 * Isolated optional Firebase Cloud Messaging (FCM) Web adapter (`@abeta.dev/push/fcm`).
 * Consumes an injected `firebase/messaging` SDK instance so VAPID-only consumers never bundle Firebase.
 */
export class FcmPushAdapter implements PushAdapter {
  readonly transport: PushTransport = 'fcm_web';
  private readonly messaging: unknown;
  private readonly sdk: FirebaseMessagingLike;
  private readonly fallbackVapidKey: string | undefined;
  private readonly swUrl: string;
  private readonly scope: string;
  private cachedToken: string | null = null;

  constructor(options: FcmPushAdapterOptions) {
    this.messaging = options.messaging;
    this.sdk = options.messagingSdk;
    this.fallbackVapidKey = options.vapidKey;
    this.swUrl = options.serviceWorkerUrl ?? '/firebase-messaging-sw.js';
    this.scope = options.scope ?? '/';
  }

  private async ensureSwRegistration(): Promise<ServiceWorkerRegistration | undefined> {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return undefined;
    }
    const existing = await navigator.serviceWorker.getRegistration(this.scope);
    if (existing) {
      return existing;
    }
    await navigator.serviceWorker.register(this.swUrl, { scope: this.scope });
    return navigator.serviceWorker.ready;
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
      const existingRegistration = await navigator.serviceWorker.getRegistration(this.scope);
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
    if (typeof Notification === 'undefined') {
      throw new Error('Notification API is unavailable in this browser.');
    }

    const permission =
      Notification.permission === 'granted'
        ? 'granted'
        : await Notification.requestPermission();

    if (permission !== 'granted') {
      throw new Error(
        permission === 'denied'
          ? 'Push notification permission was denied by the user.'
          : 'Push notification permission prompt was dismissed.',
      );
    }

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
      const clickPath = raw.data?.['clickPath'] ?? raw.data?.['click_path'] ?? raw.fcmOptions?.link;
      const notificationId = raw.data?.['notificationId'] ?? raw.data?.['event_id'];
      const category = raw.data?.['category'];
      const iconUrl = raw.notification?.icon;
      const imageUrl = raw.notification?.image;
      listener({
        title: raw.notification?.title ?? raw.data?.['title'] ?? 'New Notification',
        body: raw.notification?.body ?? raw.data?.['body'] ?? '',
        ...(notificationId ? { notificationId } : {}),
        ...(category ? { category } : {}),
        ...(clickPath ? { clickPath } : {}),
        ...(iconUrl ? { iconUrl } : {}),
        ...(imageUrl ? { imageUrl } : {}),
        ...(raw.data ? { data: raw.data } : {}),
      });
    });
  }
}
