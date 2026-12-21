import { persistPushDeviceMeta } from './idb-meta';
import { getWebPushSupport } from './support';
import type {
  AuthLogoutSnapshot,
  AuthLogoutSubscribable,
  PushAdapter,
  PushBackendTransport,
  PushClientLike,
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
export class PushClient implements PushClientLike {
  readonly adapter: PushAdapter;
  readonly transport: PushBackendTransport;

  private readonly appVersion: string | undefined;
  private readonly consentVersion: string | undefined;
  private readonly onError: ((error: Error) => void) | undefined;
  private readonly listeners = new Set<() => void>();
  private readonly foregroundListeners = new Set<(payload: PushPayload) => void>();
  private readonly authUnbinders = new Set<() => void>();

  private snapshot: PushSnapshot;
  private inFlightOp: Promise<void> | null = null;
  private inFlightOpKind: 'subscribe' | 'unsubscribe' | null = null;
  private opEpoch = 0;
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

    this.persistDeviceMeta(support.platform);

    if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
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

  private persistDeviceMeta(platform: PushSnapshot['support']['platform']): void {
    if (typeof window !== 'undefined') {
      void persistPushDeviceMeta({
        deviceId: this.snapshot.deviceId,
        platform,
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

  private applyStaleInitMetadata(config: PushConfig | null, preferences: PushPreferences | null): void {
    const partial: Partial<PushSnapshot> = {};
    if (config && !this.snapshot.config) partial.config = config;
    if (preferences && !this.snapshot.preferences) partial.preferences = preferences;
    if (Object.keys(partial).length > 0) {
      this.updateSnapshot(partial);
    }
  }

  private buildDeviceRegistration(
    sub: Awaited<ReturnType<PushAdapter['subscribe']>>,
  ): Parameters<PushBackendTransport['registerDevice']>[0] {
    return {
      device_id: this.snapshot.deviceId,
      platform: this.snapshot.support.platform,
      transport: sub.transport,
      ...(sub.subscription ? { subscription: sub.subscription } : {}),
      ...(sub.token ? { token: sub.token } : {}),
      locale: resolveLocale(),
      timezone: resolveTimezone(),
      ...(this.appVersion ? { app_version: this.appVersion } : {}),
      ...(this.consentVersion ? { consent_version: this.consentVersion } : {}),
    };
  }

  /**
   * Loads backend push config, user preferences, and checks for an existing browser subscription
   * WITHOUT triggering a native permission prompt.
   */
  async init(): Promise<PushSnapshot> {
    const startEpoch = this.opEpoch;
    const support = getWebPushSupport();
    try {
      const [config, existing, preferences] = await Promise.all([
        this.transport.getConfig().catch(() => null),
        this.adapter.getExistingSubscription().catch(() => null),
        this.transport.getPreferences().catch(() => null),
      ]);

      // If subscribe()/unsubscribe() ran while init() was in flight, avoid overwriting subscription state
      if (this.opEpoch !== startEpoch || this.inFlightOp !== null) {
        this.applyStaleInitMetadata(config, preferences);
        return this.snapshot;
      }

      const isSubscribed = Boolean(existing);
      const status = isSubscribed ? 'subscribed' : this.deriveInitialStatus(support);

      this.updateSnapshot({
        support,
        permission: isSubscribed ? 'granted' : support.permission,
        config,
        preferences,
        isSubscribed,
        status,
        error: null,
      });
      this.persistDeviceMeta(support.platform);
    } catch (err) {
      if (this.opEpoch === startEpoch && this.inFlightOp === null) {
        const error = err instanceof Error ? err : new Error(String(err));
        this.onError?.(error);
        this.updateSnapshot({ status: 'error', error: error.message });
      }
    }
    return this.snapshot;
  }

  /**
   * Requests browser notification permission (should only be called from an explicit user gesture),
   * creates a subscription via the configured adapter, and registers the device on the backend.
   */
  async subscribe(): Promise<PushDeviceRecord | null> {
    while (this.inFlightOp) {
      const activeOp = this.inFlightOp;
      const activeKind = this.inFlightOpKind;
      await activeOp;
      if (activeKind === 'subscribe' && !this.inFlightOp) {
        return this.snapshot.device;
      }
    }

    let releaseOp!: () => void;
    const op = new Promise<void>((resolve) => {
      releaseOp = resolve;
    });
    this.inFlightOp = op;
    this.inFlightOpKind = 'subscribe';
    this.opEpoch += 1;

    let createdDevice: PushDeviceRecord | null = null;
    try {
      this.updateSnapshot({ status: 'subscribing', error: null });
      const config = this.snapshot.config ?? (await this.transport.getConfig());
      const sub = await this.adapter.subscribe(config?.vapid_public_key);
      const device = await this.transport.registerDevice(this.buildDeviceRegistration(sub));
      createdDevice = device;
      this.updateSnapshot({
        config,
        device,
        isSubscribed: true,
        permission: 'granted',
        status: 'subscribed',
        error: null,
      });
      this.persistDeviceMeta(this.snapshot.support.platform);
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
    } finally {
      if (this.inFlightOp === op) {
        this.inFlightOp = null;
        this.inFlightOpKind = null;
      }
      releaseOp();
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
      const activeOp = this.inFlightOp;
      const activeKind = this.inFlightOpKind;
      await activeOp;
      if (activeKind === 'unsubscribe' && !this.inFlightOp) {
        return;
      }
    }

    let releaseOp!: () => void;
    const op = new Promise<void>((resolve) => {
      releaseOp = resolve;
    });
    this.inFlightOp = op;
    this.inFlightOpKind = 'unsubscribe';
    this.opEpoch += 1;

    try {
      this.updateSnapshot({ status: 'unsubscribing', error: null });
      let adapterErr: unknown;
      try {
        await this.adapter.unsubscribe();
      } catch (err) {
        adapterErr = err;
      }
      // Always revoke backend registration even if local browser adapter fails so logout stops delivery
      await this.transport.revokeDevice(this.snapshot.deviceId).catch(() => undefined);
      if (adapterErr !== undefined) {
        throw adapterErr;
      }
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
      this.updateSnapshot({ device: null, isSubscribed: false, status: 'error', error: error.message });
    } finally {
      if (this.inFlightOp === op) {
        this.inFlightOp = null;
        this.inFlightOpKind = null;
      }
      releaseOp();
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

    const rawUnbind = authClient.subscribe((authSnap) => {
      const { isAuth, isLoggedOut } = readAuthState(authSnap);
      if (isAuth) {
        wasAuthenticated = true;
      } else if (wasAuthenticated && isLoggedOut) {
        wasAuthenticated = false;
        void this.unsubscribe();
      }
    });

    let unbound = false;
    const unbind = () => {
      if (unbound) return;
      unbound = true;
      this.authUnbinders.delete(unbind);
      rawUnbind();
    };
    this.authUnbinders.add(unbind);
    return unbind;
  }

  destroy(): void {
    for (const unbind of Array.from(this.authUnbinders)) {
      unbind();
    }
    this.authUnbinders.clear();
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
