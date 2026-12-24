import {
  isMatchingServiceWorkerScope,
  isTrustedServiceWorkerMessageOrigin,
  resolveExpectedSwScriptPath,
} from './client-helpers';
import { normalizePushMetaScopePath } from './idb-meta';
import { urlBase64ToUint8Array } from './support';
import {
  ensureScopedSwRegistration,
  findExactScopedRegistration,
  freezeRelativeSwScope,
  freezeRelativeSwUrl,
  inferSwScope,
  normalizeRegistrationScope,
  requestNotificationPermissionOrThrow,
} from './sw-registration';
import type {
  PushAdapter,
  PushAdapterSubscription,
  PushPayload,
  PushTransport,
  WebPushSubscriptionJSON,
} from './types';

export interface VapidPushAdapterOptions {
  /** Service Worker script URL (default: `/sw.js`). */
  serviceWorkerUrl?: string;
  /** Optional Service Worker registration scope (default: inferred from `serviceWorkerUrl`, e.g. `/admin/sw.js` -> `/admin/`, `/sw.js` -> `/`). */
  scope?: string;
  /** Optional static VAPID public key fallback when not passed to `subscribe()`. */
  vapidPublicKey?: string;
  /** Message type sent from Service Worker via `postMessage` for foreground notifications. */
  foregroundMessageType?: string;
}

function toSubscriptionJSON(sub: PushSubscription): WebPushSubscriptionJSON {
  const json = sub.toJSON();
  const p256dh = json.keys?.['p256dh'] ?? '';
  const auth = json.keys?.['auth'] ?? '';
  if (!sub.endpoint || !p256dh || !auth) {
    throw new Error('Browser returned an incomplete PushSubscription without p256dh/auth keys.');
  }
  return {
    endpoint: sub.endpoint,
    ...(typeof sub.expirationTime === 'number' ? { expirationTime: sub.expirationTime } : {}),
    keys: { p256dh, auth },
  };
}

/**
 * Zero-dependency W3C Web Push adapter using standard browser PushManager + VAPID (RFC 8291/8292).
 */
export class VapidPushAdapter implements PushAdapter {
  readonly transport: PushTransport = 'web_vapid';
  readonly serviceWorkerUrl: string;
  readonly scope: string;
  private readonly messageScopePath: string;
  private readonly messageSwScriptUrl: string;
  private readonly fallbackVapidKey: string | undefined;
  private readonly messageType: string;

  constructor(options: VapidPushAdapterOptions = {}) {
    // Freeze relative SW script URL & scope at construction time so './sw.js' / './'
    // stay anchored to the initial app subpath after SPA history.pushState() navigation.
    this.serviceWorkerUrl = freezeRelativeSwUrl(options.serviceWorkerUrl ?? '/sw.js');
    const rawScope = options.scope?.trim() || inferSwScope(this.serviceWorkerUrl);
    this.scope = freezeRelativeSwScope(rawScope);
    this.messageScopePath = normalizePushMetaScopePath(this.scope);
    this.messageSwScriptUrl =
      resolveExpectedSwScriptPath(this.serviceWorkerUrl) ?? this.serviceWorkerUrl;
    this.fallbackVapidKey = options.vapidPublicKey;
    this.messageType = options.foregroundMessageType ?? 'ABETA_PUSH_FOREGROUND';
  }

  private async ensureRegistration(): Promise<ServiceWorkerRegistration> {
    return ensureScopedSwRegistration(this.serviceWorkerUrl, this.scope);
  }

  async getExistingSubscription(): Promise<PushAdapterSubscription | null> {
    const reg = await findExactScopedRegistration(this.scope);
    if (!reg?.pushManager) {
      return null;
    }
    const sub = await reg.pushManager.getSubscription();
    if (!sub) {
      return null;
    }
    return {
      transport: this.transport,
      subscription: toSubscriptionJSON(sub),
    };
  }

  async subscribe(vapidPublicKey?: string): Promise<PushAdapterSubscription> {
    await requestNotificationPermissionOrThrow();

    const key = (vapidPublicKey ?? this.fallbackVapidKey ?? '').trim();
    if (!key) {
      throw new Error('VAPID public key is required to create a Web Push subscription.');
    }

    const reg = await this.ensureRegistration();
    const existing = await reg.pushManager.getSubscription();
    const sub =
      existing ??
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(key),
      }));

    return {
      transport: this.transport,
      subscription: toSubscriptionJSON(sub),
    };
  }

  async unsubscribe(): Promise<void> {
    const reg = await findExactScopedRegistration(this.scope);
    const sub = await reg?.pushManager?.getSubscription();
    if (sub) {
      await sub.unsubscribe();
    }
  }

  onForegroundMessage(listener: (payload: PushPayload) => void): () => void {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return () => undefined;
    }
    const handler = (event: MessageEvent) => {
      if (
        !isTrustedServiceWorkerMessageOrigin(event) ||
        !isMatchingServiceWorkerScope(event, this.messageScopePath, this.messageSwScriptUrl)
      ) {
        return;
      }
      const data = event.data as { type?: string; payload?: PushPayload } | null;
      if (data && data.type === this.messageType && data.payload && typeof data.payload === 'object') {
        listener(data.payload);
      }
    };
    navigator.serviceWorker.addEventListener('message', handler);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handler);
    };
  }
}

export interface MockPushAdapterOptions {
  transport?: PushTransport;
  initialSubscribed?: boolean;
  endpoint?: string;
  shouldDeny?: boolean;
  scope?: string | undefined;
}

/**
 * Deterministic in-memory PushAdapter for Vitest, Storybook, and offline demos.
 */
export class MockPushAdapter implements PushAdapter {
  readonly transport: PushTransport;
  readonly scope: string | undefined;
  private current: PushAdapterSubscription | null = null;
  private readonly listeners = new Set<(payload: PushPayload) => void>();
  private readonly endpoint: string;
  private shouldDeny: boolean;

  constructor(options: MockPushAdapterOptions = {}) {
    this.transport = options.transport ?? 'web_vapid';
    this.scope = options.scope ? normalizeRegistrationScope(options.scope) : undefined;
    this.endpoint = options.endpoint ?? 'https://fcm.googleapis.com/fcm/send/abeta-mock-subscription';
    this.shouldDeny = Boolean(options.shouldDeny);
    if (options.initialSubscribed) {
      this.current = this.createMockSubscription();
    }
  }

  private createMockSubscription(): PushAdapterSubscription {
    if (this.transport === 'web_vapid') {
      return {
        transport: 'web_vapid',
        subscription: {
          endpoint: this.endpoint,
          keys: {
            p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
            auth: 'tBHItJI5svbpez7KI4CCXg',
          },
        },
      };
    }
    return {
      transport: this.transport,
      token: 'mock-fcm-token-abeta-001',
    };
  }

  setShouldDeny(deny: boolean): void {
    this.shouldDeny = deny;
  }

  emitForegroundMessage(payload: PushPayload): void {
    for (const listener of this.listeners) {
      listener(payload);
    }
  }

  async getExistingSubscription(): Promise<PushAdapterSubscription | null> {
    return this.current;
  }

  async subscribe(): Promise<PushAdapterSubscription> {
    if (this.shouldDeny) {
      throw new Error('Push notification permission was denied by the user.');
    }
    this.current = this.createMockSubscription();
    return this.current;
  }

  async unsubscribe(): Promise<void> {
    this.current = null;
  }

  onForegroundMessage(listener: (payload: PushPayload) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
