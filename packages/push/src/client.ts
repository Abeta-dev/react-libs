import { persistPushDeviceMeta } from './idb-meta';
import { getWebPushSupport } from './support';
import type {
  AuthLogoutSnapshot,
  AuthLogoutSubscribable,
  PushAdapter,
  PushBackendTransport,
  PushClientOptions,
  PushConfig,
  PushDeviceRecord,
  PushPayload,
  PushPreferences,
  PushReceiptStatus,
  PushSnapshot,
  PushStatus,
  UpdatePushPreferencesInput,
} from './types';

const DEFAULT_DEVICE_ID_KEY = 'abeta_push_device_id';
const DEFAULT_BROADCAST_CHANNEL = 'abeta-push-sync';

let fallbackIdCounter = 0;

function generateDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `web_${crypto.randomUUID()}`;
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `web_${Date.now().toString(36)}_${hex}`;
  }
  fallbackIdCounter += 1;
  return `web_${Date.now().toString(36)}_${fallbackIdCounter.toString(36)}`;
}

function getOrCreateDeviceId(storageKey: string): string {
  if (typeof window === 'undefined') {
    return 'ssr_device';
  }
  try {
    const existing = window.localStorage.getItem(storageKey);
    if (existing && existing.trim().length > 0) {
      return existing.trim();
    }
    const created = generateDeviceId();
    window.localStorage.setItem(storageKey, created);
    return created;
  } catch {
    return generateDeviceId();
  }
}

function resolveTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function resolveLocale(): string {
  if (typeof navigator !== 'undefined' && navigator.language) {
    return navigator.language;
  }
  return 'en-US';
}

/**
 * Framework-agnostic Push Notification lifecycle client with single-flight subscribe/unsubscribe
 * concurrency guards, cross-tab BroadcastChannel sync, and automatic logout revocation.
 */
export class PushClient {
  readonly adapter: PushAdapter;
  readonly transport: PushBackendTransport;

  private readonly appVersion: string | undefined;
  private readonly consentVersion: string | undefined;
  private readonly onError: ((error: Error) => void) | undefined;
  private readonly listeners = new Set<() => void>();
  private readonly foregroundListeners = new Set<(payload: PushPayload) => void>();

  private snapshot: PushSnapshot;
  private inFlightOp: Promise<void> | null = null;
  private inFlightOpKind: 'subscribe' | 'unsubscribe' | null = null;
  private broadcastChannel: BroadcastChannel | null = null;
  private unsubscribeAdapterForeground: (() => void) | null = null;

  constructor(options: PushClientOptions) {
    this.adapter = options.adapter;
    this.transport = options.transport;
    this.appVersion = options.appVersion;
    this.consentVersion = options.consentVersion;
    this.onError = options.onError;

    const support = getWebPushSupport();
    const deviceId = getOrCreateDeviceId(options.deviceIdStorageKey ?? DEFAULT_DEVICE_ID_KEY);

    this.snapshot = {
      status: this.deriveInitialStatus(support),
      permission: support.permission,
      support,
      deviceId,
      isSubscribed: false,
      device: null,
      config: null,
      preferences: null,
      error: null,
    };

    void persistPushDeviceMeta({ deviceId, platform: support.platform });

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.broadcastChannel = new BroadcastChannel(
          options.broadcastChannelName ?? DEFAULT_BROADCAST_CHANNEL,
        );
        this.broadcastChannel.onmessage = (event: MessageEvent) => {
          const msg = event.data as { type?: string; isSubscribed?: boolean; status?: PushStatus } | null;
          if (msg?.type === 'PUSH_STATE_SYNC' && msg.status) {
            this.updateSnapshot({
              status: msg.status,
              isSubscribed: Boolean(msg.isSubscribed),
              error: null,
            });
          }
        };
      } catch {
        this.broadcastChannel = null;
      }
    }

    if (this.adapter.onForegroundMessage) {
      this.unsubscribeAdapterForeground = this.adapter.onForegroundMessage((payload) => {
        for (const fn of this.foregroundListeners) {
          fn(payload);
        }
      });
    }
  }

  private deriveInitialStatus(support: PushSnapshot['support']): PushStatus {
    if (support.requiresHomeScreenInstall) return 'ios-needs-install';
    if (!support.supported) return 'unsupported';
    if (support.permission === 'denied') return 'denied';
    return 'prompt-ready';
  }

  private updateSnapshot(partial: Partial<PushSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...partial };
    for (const listener of this.listeners) {
      listener();
    }
  }

  private broadcastState(status: PushStatus, isSubscribed: boolean): void {
    try {
      this.broadcastChannel?.postMessage({
        type: 'PUSH_STATE_SYNC',
        status,
        isSubscribed,
      });
    } catch {
      // Ignore BroadcastChannel post errors on closed channels
    }
  }

  getSnapshot = (): PushSnapshot => this.snapshot;

  subscribeSnapshot = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  onForegroundMessage(listener: (payload: PushPayload) => void): () => void {
    this.foregroundListeners.add(listener);
    return () => {
      this.foregroundListeners.delete(listener);
    };
  }

  /**
   * Loads backend push config, user preferences, and checks for an existing browser subscription
   * WITHOUT triggering a native permission prompt.
   */
  async init(): Promise<PushSnapshot> {
    const support = getWebPushSupport();
    try {
      const [config, existing, preferences] = await Promise.all([
        this.transport.getConfig().catch(() => null),
        this.adapter.getExistingSubscription().catch(() => null),
        this.transport.getPreferences().catch(() => null),
      ]);

      const isSubscribed = Boolean(existing);
      let status = this.deriveInitialStatus(support);
      if (isSubscribed) {
        status = 'subscribed';
      }

      this.updateSnapshot({
        support,
        permission: isSubscribed ? 'granted' : support.permission,
        config,
        preferences,
        isSubscribed,
        status,
        error: null,
      });
      void persistPushDeviceMeta({
        deviceId: this.snapshot.deviceId,
        platform: support.platform,
      });
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.onError?.(error);
      this.updateSnapshot({ status: 'error', error: error.message });
    }
    return this.snapshot;
  }

  /**
   * Requests browser notification permission (should only be called from an explicit user gesture),
   * creates a subscription via the configured adapter, and registers the device on the backend.
   */
  async subscribe(): Promise<PushDeviceRecord | null> {
    while (this.inFlightOp) {
      const activeKind = this.inFlightOpKind;
      await this.inFlightOp;
      if (activeKind === 'subscribe') {
        return this.snapshot.device;
      }
    }

    let createdDevice: PushDeviceRecord | null = null;
    const op = (async () => {
      this.updateSnapshot({ status: 'subscribing', error: null });
      try {
        let config: PushConfig | null = this.snapshot.config;
        if (!config) {
          config = await this.transport.getConfig();
        }
        const sub = await this.adapter.subscribe(config?.vapid_public_key);
        const device = await this.transport.registerDevice({
          device_id: this.snapshot.deviceId,
          platform: this.snapshot.support.platform,
          transport: sub.transport,
          ...(sub.subscription ? { subscription: sub.subscription } : {}),
          ...(sub.token ? { token: sub.token } : {}),
          locale: resolveLocale(),
          timezone: resolveTimezone(),
          ...(this.appVersion ? { app_version: this.appVersion } : {}),
          ...(this.consentVersion ? { consent_version: this.consentVersion } : {}),
        });
        createdDevice = device;
        this.updateSnapshot({
          config,
          device,
          isSubscribed: true,
          permission: 'granted',
          status: 'subscribed',
          error: null,
        });
        void persistPushDeviceMeta({
          deviceId: this.snapshot.deviceId,
          platform: this.snapshot.support.platform,
        });
        this.broadcastState('subscribed', true);
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        const denied = error.message.toLowerCase().includes('denied');
        this.onError?.(error);
        this.updateSnapshot({
          status: denied ? 'denied' : 'error',
          permission: denied ? 'denied' : this.snapshot.permission,
          isSubscribed: false,
          error: error.message,
        });
      }
    })();

    this.inFlightOp = op;
    this.inFlightOpKind = 'subscribe';
    try {
      await op;
    } finally {
      if (this.inFlightOp === op) {
        this.inFlightOp = null;
        this.inFlightOpKind = null;
      }
    }
    return createdDevice;
  }

  /**
   * Unsubscribes the browser PushSubscription and revokes the device record on the backend.
   * If a `subscribe()` operation is currently in flight, awaits its completion and then
   * proceeds to unsubscribe so logout revocation is never silently dropped.
   */
  async unsubscribe(): Promise<void> {
    while (this.inFlightOp) {
      const activeKind = this.inFlightOpKind;
      await this.inFlightOp;
      if (activeKind === 'unsubscribe') {
        return;
      }
    }

    const op = (async () => {
      this.updateSnapshot({ status: 'unsubscribing', error: null });
      try {
        await this.adapter.unsubscribe();
        await this.transport.revokeDevice(this.snapshot.deviceId).catch(() => undefined);
        const support = getWebPushSupport();
        let nextStatus: PushStatus = 'idle';
        if (support.permission === 'denied') {
          nextStatus = 'denied';
        } else if (support.supported) {
          nextStatus = 'prompt-ready';
        }
        this.updateSnapshot({
          device: null,
          isSubscribed: false,
          status: nextStatus,
          error: null,
        });
        this.broadcastState(nextStatus, false);
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        this.onError?.(error);
        this.updateSnapshot({ status: 'error', error: error.message });
      }
    })();

    this.inFlightOp = op;
    this.inFlightOpKind = 'unsubscribe';
    try {
      await op;
    } finally {
      if (this.inFlightOp === op) {
        this.inFlightOp = null;
        this.inFlightOpKind = null;
      }
    }
  }

  async updatePreferences(patch: UpdatePushPreferencesInput): Promise<PushPreferences> {
    const updated = await this.transport.updatePreferences(patch);
    this.updateSnapshot({ preferences: updated });
    return updated;
  }

  async recordReceipt(eventId: string, status: PushReceiptStatus): Promise<void> {
    await this.transport.recordReceipt({
      event_id: eventId,
      device_id: this.snapshot.deviceId,
      status,
      timestamp_epoch_ms: Date.now(),
    });
  }

  /**
   * Automatically revokes push registration when an `@abeta.dev/auth/core` `AuthClient`
   * transitions to an unauthenticated state so shared devices never leak notifications.
   */
  bindAuthLogout(authClient: AuthLogoutSubscribable): () => void {
    const readAuthState = (incoming?: AuthLogoutSnapshot) => {
      const snap = incoming ?? authClient.getSnapshot?.();
      const isAuth =
        snap?.isAuthenticated === true || snap?.status === 'authenticated';
      const isLoggedOut =
        snap?.isAuthenticated === false ||
        snap?.status === 'unauthenticated' ||
        snap?.status === 'reauth_required';
      return { isAuth, isLoggedOut };
    };

    let wasAuthenticated = readAuthState().isAuth;

    return authClient.subscribe((authSnap) => {
      const { isAuth, isLoggedOut } = readAuthState(authSnap);
      if (isAuth) {
        wasAuthenticated = true;
      } else if (wasAuthenticated && isLoggedOut) {
        wasAuthenticated = false;
        void this.unsubscribe();
      }
    });
  }

  destroy(): void {
    this.unsubscribeAdapterForeground?.();
    this.unsubscribeAdapterForeground = null;
    try {
      this.broadcastChannel?.close();
    } catch {
      // ignore close errors
    }
    this.broadcastChannel = null;
    this.listeners.clear();
    this.foregroundListeners.clear();
  }
}
