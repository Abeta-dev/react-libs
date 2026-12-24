import {
  clearPushDeviceMeta,
  normalizePushMetaScopePath,
  persistPushDeviceMeta,
} from './idb-meta';
import {
  getOrCreateDeviceId,
  isMatchingServiceWorkerScope,
  isReceiptStatus,
  isTrustedServiceWorkerMessageOrigin,
  parseRelayedSubscription,
  resolveAuthenticDeviceId,
  resolveExpectedSwScriptPath,
  resolveInitialApiConfig,
  resolveLocale,
  resolvePreLogoutTimeoutMs,
  resolveTimezone,
  runWithBoundedTimeout,
  runWithBoundedTimeoutResult,
} from './client-helpers';
import { isPushPlatform } from './scope-url';
import { getWebPushSupport } from './support';
import type {
  AuthLogoutSnapshot,
  AuthLogoutSubscribable,
  BindAuthLogoutOptions,
  PreLogoutUnsubscribeOptions,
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
const SW_RECEIPT_MSG_TYPE = 'ABETA_PUSH_RECEIPT';
const SW_SUBSCRIPTION_ROTATED_MSG_TYPE = 'ABETA_PUSH_SUBSCRIPTION_ROTATED';

/**
 * Framework-agnostic Push Notification lifecycle client with single-flight subscribe/unsubscribe
 * concurrency guards, cross-tab BroadcastChannel sync, and automatic logout revocation.
 */
export class PushClient implements PushClientLike {
  readonly adapter: PushAdapter;
  readonly transport: PushBackendTransport;

  private readonly appVersion: string | undefined;
  private readonly consentVersion: string | undefined;
  private readonly scopePath: string;
  private readonly swScriptUrl: string | undefined;
  private readonly apiOrigin: string | undefined;
  private readonly apiBaseUrl: string | undefined;
  private readonly onError: ((error: Error) => void) | undefined;
  private readonly listeners = new Set<() => void>();
  private readonly foregroundListeners = new Set<(payload: PushPayload) => void>();
  private readonly authUnbinders = new Set<() => void>();

  private snapshot: PushSnapshot;
  private inFlightOp: Promise<void> | null = null;
  private inFlightOpKind: 'subscribe' | 'unsubscribe_remote' | 'unsubscribe_local' | null = null;
  private localCleanupHadActiveSub = false;
  private destroyed = false;
  private opEpoch = 0;
  private metaEpoch = 0;
  private metaOpChain: Promise<void> = Promise.resolve();
  private broadcastChannel: BroadcastChannel | null = null;
  private unsubscribeAdapterForeground: (() => void) | null = null;
  private unsubscribeSwRelay: (() => void) | null = null;

  constructor(options: PushClientOptions) {
    this.adapter = options.adapter;
    this.transport = options.transport;
    this.appVersion = options.appVersion;
    this.consentVersion = options.consentVersion;
    this.scopePath = normalizePushMetaScopePath(options.scope ?? options.adapter.scope);
    this.swScriptUrl = options.adapter.serviceWorkerUrl
      ? resolveExpectedSwScriptPath(options.adapter.serviceWorkerUrl) ??
        options.adapter.serviceWorkerUrl
      : undefined;
    const streamUrl = options.transport.getStreamUrl?.();
    const initialApi = resolveInitialApiConfig(
      options.apiBaseUrl,
      options.apiOrigin,
      streamUrl,
    );
    this.apiBaseUrl = initialApi.apiBaseUrl;
    this.apiOrigin = initialApi.apiOrigin;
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

    if (options.enableSwRelayListener !== false) {
      this.unsubscribeSwRelay = this.attachSwRelayListener();
    }
  }

  private attachSwRelayListener(): (() => void) | null {
    if (
      typeof window === 'undefined' ||
      typeof navigator === 'undefined' ||
      !navigator.serviceWorker ||
      typeof navigator.serviceWorker.addEventListener !== 'function'
    ) {
      return null;
    }
    const handler = (event: MessageEvent) => {
      if (
        this.destroyed ||
        !isTrustedServiceWorkerMessageOrigin(event) ||
        !isMatchingServiceWorkerScope(event, this.scopePath, this.swScriptUrl)
      ) {
        return;
      }
      this.handleSwRelayMessage(event.data);
    };
    navigator.serviceWorker.addEventListener('message', handler);
    return () => {
      try {
        navigator.serviceWorker.removeEventListener('message', handler);
      } catch {
        // Ignore teardown errors on restricted serviceWorker containers.
      }
    };
  }

  private handleSwReceiptRelay(receipt: {
    event_id?: unknown;
    device_id?: unknown;
    status?: unknown;
    timestamp_epoch_ms?: unknown;
  }): void {
    const eventId = typeof receipt.event_id === 'string' ? receipt.event_id.trim() : '';
    if (!eventId || !isReceiptStatus(receipt.status)) return;
    const deviceId = resolveAuthenticDeviceId(receipt.device_id, this.snapshot.deviceId);
    if (!deviceId) return;
    const timestamp =
      typeof receipt.timestamp_epoch_ms === 'number' &&
      Number.isFinite(receipt.timestamp_epoch_ms)
        ? receipt.timestamp_epoch_ms
        : Date.now();
    void this.transport
      .recordReceipt({
        event_id: eventId,
        device_id: deviceId,
        status: receipt.status,
        timestamp_epoch_ms: timestamp,
      })
      .catch(() => undefined);
  }

  private handleSwSubscriptionRotatedRelay(msg: {
    device_id?: unknown;
    platform?: unknown;
    subscription?: unknown;
  }): void {
    const subscription = parseRelayedSubscription(msg.subscription);
    if (!subscription) return;
    const deviceId = resolveAuthenticDeviceId(msg.device_id, this.snapshot.deviceId);
    if (!deviceId) return;
    const platform = isPushPlatform(msg.platform)
      ? msg.platform
      : this.snapshot.support.platform;
    void this.transport
      .registerDevice({
        device_id: deviceId,
        platform,
        transport: 'web_vapid',
        subscription,
        locale: resolveLocale(),
        timezone: resolveTimezone(),
        ...(this.appVersion ? { app_version: this.appVersion } : {}),
        ...(this.consentVersion ? { consent_version: this.consentVersion } : {}),
      })
      .then((updatedDevice) => {
        if (!this.destroyed && this.snapshot.isSubscribed) {
          this.updateSnapshot({ device: updatedDevice });
        }
      })
      .catch(() => undefined);
  }

  private handleSwRelayMessage(raw: unknown): void {
    if (this.destroyed || !raw || typeof raw !== 'object') return;
    const msg = raw as {
      type?: unknown;
      receipt?: {
        event_id?: unknown;
        device_id?: unknown;
        status?: unknown;
        timestamp_epoch_ms?: unknown;
      };
      device_id?: unknown;
      platform?: unknown;
      subscription?: unknown;
    };
    if (msg.type === SW_RECEIPT_MSG_TYPE && msg.receipt !== null && typeof msg.receipt === 'object') {
      this.handleSwReceiptRelay(msg.receipt);
      return;
    }
    if (msg.type === SW_SUBSCRIPTION_ROTATED_MSG_TYPE) {
      this.handleSwSubscriptionRotatedRelay(msg);
    }
  }

  private enqueueMetaOp(work: () => Promise<void>): Promise<void> {
    const next = this.metaOpChain.then(work, work);
    this.metaOpChain = next.catch(() => undefined);
    return next;
  }

  private persistDeviceMeta(
    platform: PushSnapshot['support']['platform'],
    vapidPublicKey?: string,
  ): void {
    if (typeof window === 'undefined' || this.destroyed) {
      return;
    }
    const epoch = this.metaEpoch;
    const key = vapidPublicKey ?? this.snapshot.config?.vapid_public_key;
    const payload = {
      deviceId: this.snapshot.deviceId,
      platform,
      ...(key ? { vapidPublicKey: key } : {}),
      ...(this.apiOrigin ? { apiOrigin: this.apiOrigin } : {}),
      ...(this.apiBaseUrl ? { apiBaseUrl: this.apiBaseUrl } : {}),
    };
    void this.enqueueMetaOp(async () => {
      if (this.destroyed || this.metaEpoch !== epoch) {
        return;
      }
      await persistPushDeviceMeta(payload, undefined, this.scopePath);
    });
  }

  private clearDeviceMeta(remainingMs?: () => number): Promise<void> {
    this.metaEpoch += 1;
    if (typeof window === 'undefined') {
      return Promise.resolve();
    }
    const work = () =>
      this.enqueueMetaOp(async () => {
        await clearPushDeviceMeta(undefined, this.scopePath);
      });
    return remainingMs ? runWithBoundedTimeout(work, remainingMs()) : work();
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
      this.persistDeviceMeta(support.platform, config?.vapid_public_key);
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
      this.persistDeviceMeta(this.snapshot.support.platform, config?.vapid_public_key);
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
    await this.runSerializedTeardown('unsubscribe_remote', async () => {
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
        await this.clearDeviceMeta();
        if (adapterErr !== undefined) {
          throw adapterErr;
        }
        const nextStatus = this.derivePostUnsubscribeStatus();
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
      }
    });
  }

  private derivePostUnsubscribeStatus(): PushStatus {
    const support = getWebPushSupport();
    if (support.permission === 'denied') return 'denied';
    if (support.supported) return 'prompt-ready';
    return 'idle';
  }

  private async runSerializedTeardown(
    kind: 'unsubscribe_remote' | 'unsubscribe_local',
    work: () => Promise<void>,
  ): Promise<void> {
    while (this.inFlightOp) {
      const activeOp = this.inFlightOp;
      const activeKind = this.inFlightOpKind;
      await activeOp;
      const satisfied =
        activeKind === 'unsubscribe_remote' ||
        (kind === 'unsubscribe_local' && activeKind === 'unsubscribe_local');
      if (satisfied && !this.inFlightOp) {
        return;
      }
    }

    let releaseOp!: () => void;
    const op = new Promise<void>((resolve) => {
      releaseOp = resolve;
    });
    this.inFlightOp = op;
    this.inFlightOpKind = kind;
    this.opEpoch += 1;

    try {
      await work();
    } finally {
      if (this.inFlightOp === op) {
        this.inFlightOp = null;
        this.inFlightOpKind = null;
      }
      releaseOp();
    }
  }

  private async clearLocalSubscriptionState(remainingMs?: () => number): Promise<void> {
    if (remainingMs) {
      await runWithBoundedTimeout(() => this.adapter.unsubscribe(), remainingMs());
      await this.clearDeviceMeta(remainingMs);
    } else {
      await this.adapter.unsubscribe().catch(() => undefined);
      await this.clearDeviceMeta();
    }
    const nextStatus = this.derivePostUnsubscribeStatus();
    this.updateSnapshot({
      device: null,
      isSubscribed: false,
      status: nextStatus,
      error: null,
    });
    this.broadcastState(nextStatus, false);
  }

  /**
   * Revokes the active device registration via authenticated `DELETE /api/v1/push/devices/:deviceId`
   * BEFORE auth tokens are cleared, then removes the local browser subscription and persisted
   * IndexedDB push metadata. Safe to await before `authClient.logout()` — never throws when
   * offline, unsubscribed, or in SSR.
   */
  async preLogoutUnsubscribe(options?: PreLogoutUnsubscribeOptions): Promise<void> {
    const revokeTimeoutMs = resolvePreLogoutTimeoutMs(options?.revokeTimeoutMs);
    const activeBeforeWait =
      this.snapshot.isSubscribed ||
      this.snapshot.device !== null ||
      (this.inFlightOpKind === 'unsubscribe_local' && this.localCleanupHadActiveSub);
    await this.runSerializedTeardown('unsubscribe_remote', async () => {
      const deadline = Date.now() + revokeTimeoutMs;
      const remainingMs = () => Math.max(0, deadline - Date.now());
      let hasActiveSubscription =
        activeBeforeWait || this.snapshot.isSubscribed || this.snapshot.device !== null;
      if (!hasActiveSubscription) {
        const existing = await runWithBoundedTimeoutResult(
          () => this.adapter.getExistingSubscription(),
          remainingMs(),
          null,
        );
        hasActiveSubscription = Boolean(existing);
      }

      this.updateSnapshot({ status: 'unsubscribing', error: null });

      if (hasActiveSubscription) {
        await runWithBoundedTimeout(
          () => this.transport.revokeDevice(this.snapshot.deviceId),
          remainingMs(),
        );
      }

      await this.clearLocalSubscriptionState(remainingMs);
    });
  }

  private async cleanupLocalOnly(): Promise<void> {
    await this.runSerializedTeardown('unsubscribe_local', async () => {
      this.localCleanupHadActiveSub =
        this.snapshot.isSubscribed || this.snapshot.device !== null;
      try {
        this.updateSnapshot({ status: 'unsubscribing', error: null });
        await this.clearLocalSubscriptionState();
      } finally {
        this.localCleanupHadActiveSub = false;
      }
    });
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
   * Automatically cleans up push registration when an `@abeta.dev/auth/core` `AuthClient`
   * transitions to an unauthenticated state so shared devices never leak notifications.
   *
   * Pass `{ localOnly: true }` when pairing with `preLogoutUnsubscribe()` to avoid issuing
   * a post-logout server `DELETE` after auth tokens have already been cleared.
   */
  bindAuthLogout(
    authClient: AuthLogoutSubscribable,
    options?: BindAuthLogoutOptions,
  ): () => void {
    const localOnly = options?.localOnly === true;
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
        const teardown = localOnly ? this.cleanupLocalOnly() : this.unsubscribe();
        teardown.catch(() => undefined);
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
    this.destroyed = true;
    this.metaEpoch += 1;
    for (const unbind of Array.from(this.authUnbinders)) {
      unbind();
    }
    this.authUnbinders.clear();
    this.unsubscribeAdapterForeground?.();
    this.unsubscribeAdapterForeground = null;
    this.unsubscribeSwRelay?.();
    this.unsubscribeSwRelay = null;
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
