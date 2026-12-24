export type PushTransport =
  | 'web_vapid'
  | 'fcm_web'
  | 'fcm_android'
  | 'fcm_ios'
  | 'apns_ios';

export type PushPlatform =
  | 'web_desktop'
  | 'web_android'
  | 'web_ios_pwa'
  | 'android'
  | 'ios'
  | 'desktop';

export type PushPermissionState =
  | 'default'
  | 'granted'
  | 'denied'
  | 'unsupported'
  | 'ios-needs-install';

export type PushStatus =
  | 'idle'
  | 'unsupported'
  | 'ios-needs-install'
  | 'prompt-ready'
  | 'subscribing'
  | 'subscribed'
  | 'denied'
  | 'unsubscribing'
  | 'error';

export type PushPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'CRITICAL';

export type PushReceiptStatus = 'delivered' | 'clicked' | 'dismissed';

export interface WebPushKeys {
  p256dh: string;
  auth: string;
}

export interface WebPushSubscriptionJSON {
  endpoint: string;
  expirationTime?: number | null;
  keys: WebPushKeys;
}

export interface PushConfig {
  vapid_public_key: string;
  web_push_enabled: boolean;
  fcm_enabled: boolean;
  inbox_sse_url: string;
  supported_transports: PushTransport[];
  categories: string[];
}

export interface PushDeviceRegistration {
  device_id: string;
  platform: PushPlatform;
  transport: PushTransport;
  subscription?: WebPushSubscriptionJSON;
  token?: string;
  locale?: string;
  timezone?: string;
  app_version?: string;
  consent_version?: string;
}

export interface PushDeviceRecord {
  device_id: string;
  tenant_id: string;
  user_id: string;
  platform: PushPlatform;
  transport: PushTransport;
  locale?: string;
  timezone?: string;
  app_version?: string;
  active: boolean;
  created_at: string;
  updated_at: string;
  last_seen_at: string;
}

export interface PushPreferences {
  tenant_id: string;
  user_id: string;
  enabled: boolean;
  timezone: string;
  quiet_hours_enabled: boolean;
  quiet_hours_start: number;
  quiet_hours_end: number;
  categories: Record<string, boolean>;
  updated_at: string;
}

export interface UpdatePushPreferencesInput {
  enabled?: boolean;
  timezone?: string;
  quiet_hours_enabled?: boolean;
  quiet_hours_start?: number;
  quiet_hours_end?: number;
  categories?: Record<string, boolean>;
}

export interface NotificationAction {
  action: string;
  title: string;
  click_path?: string;
  clickPath?: string;
}

export interface NotificationInboxItem {
  id: string;
  event_id: string;
  tenant_id: string;
  user_id: string;
  category: string;
  priority: PushPriority;
  title: string;
  body: string;
  click_path?: string;
  icon?: string;
  badge?: string;
  tag?: string;
  data?: Record<string, string>;
  actions?: NotificationAction[];
  read: boolean;
  read_at?: string;
  created_at: string;
}

export interface NotificationInboxList {
  items: NotificationInboxItem[];
  unread_count: number;
  total: number;
}

export interface MarkNotificationsReadInput {
  ids?: string[];
  mark_all?: boolean;
}

export interface MarkNotificationsReadResult {
  updated: number;
  unread_count: number;
}

export interface PushReceiptInput {
  event_id: string;
  device_id: string;
  status: PushReceiptStatus;
  timestamp_epoch_ms?: number;
}

export interface PushPayload {
  v?: number;
  notificationId?: string;
  event_id?: string;
  category?: string;
  priority?: PushPriority;
  title: string;
  body: string;
  clickPath?: string;
  click_path?: string;
  tag?: string;
  iconUrl?: string;
  imageUrl?: string;
  badgeUrl?: string;
  badgeCount?: number;
  actions?: NotificationAction[];
  data?: Record<string, string>;
  sentAt?: string;
  receiptToken?: string;
}

export interface PushSupportInfo {
  supported: boolean;
  isSecureContext: boolean;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotificationApi: boolean;
  isIOS: boolean;
  isStandalonePWA: boolean;
  requiresHomeScreenInstall: boolean;
  platform: PushPlatform;
  permission: PushPermissionState;
  reason?: string;
}

export interface PushAdapterSubscription {
  transport: PushTransport;
  subscription?: WebPushSubscriptionJSON;
  token?: string;
}

export interface PushAdapter {
  readonly transport: PushTransport;
  /** Optional normalized Service Worker registration scope (e.g. `'/'` or `'/admin/'`). */
  readonly scope?: string | undefined;
  /** Optional Service Worker script URL registered by this adapter (e.g. `'/admin/sw.js'`). */
  readonly serviceWorkerUrl?: string | undefined;
  getExistingSubscription(): Promise<PushAdapterSubscription | null>;
  subscribe(vapidPublicKey?: string): Promise<PushAdapterSubscription>;
  unsubscribe(): Promise<void>;
  onForegroundMessage?(listener: (payload: PushPayload) => void): () => void;
}

export interface PushStreamInitOptions {
  /** Set to `true` when retrying immediately after a 401/403 response so auth providers can force-refresh tokens. */
  forceRefresh?: boolean;
}

export interface PushStreamInit {
  url: string;
  headers: Record<string, string>;
  credentials: RequestCredentials;
  fetchFn: typeof fetch;
}

export interface PushBackendTransport {
  getConfig(): Promise<PushConfig>;
  registerDevice(registration: PushDeviceRegistration): Promise<PushDeviceRecord>;
  revokeDevice(deviceId: string): Promise<void>;
  listDevices(): Promise<PushDeviceRecord[]>;
  getPreferences(): Promise<PushPreferences>;
  updatePreferences(patch: UpdatePushPreferencesInput): Promise<PushPreferences>;
  listInbox(options?: { unreadOnly?: boolean; limit?: number }): Promise<NotificationInboxList>;
  markRead(input: MarkNotificationsReadInput): Promise<MarkNotificationsReadResult>;
  recordReceipt(receipt: PushReceiptInput): Promise<void>;
  sendTestNotification?(input?: {
    title?: string;
    body?: string;
    category?: string;
    click_path?: string;
  }): Promise<{ inbox_item: NotificationInboxItem; unread_count: number }>;
  getStreamUrl?(): string;
  getStreamInit?(options?: PushStreamInitOptions): Promise<PushStreamInit>;
}

export interface PushSnapshot {
  status: PushStatus;
  permission: PushPermissionState;
  support: PushSupportInfo;
  deviceId: string;
  isSubscribed: boolean;
  device: PushDeviceRecord | null;
  config: PushConfig | null;
  preferences: PushPreferences | null;
  error: string | null;
}

export interface AuthLogoutSnapshot {
  status?: string | undefined;
  isAuthenticated?: boolean | undefined;
}

export interface AuthLogoutSubscribable {
  getSnapshot?: (() => AuthLogoutSnapshot) | undefined;
  subscribe(listener: (snapshot?: AuthLogoutSnapshot) => void): () => void;
}

export interface BindAuthLogoutOptions {
  /**
   * When `true`, post-logout auth transitions clean up only the local browser
   * subscription, client snapshot, and persisted IndexedDB metadata without issuing
   * a backend `DELETE /api/v1/push/devices/:deviceId` (avoiding guaranteed `401`s
   * after auth tokens have already been cleared). Pair with `preLogoutUnsubscribe()`
   * called before `authClient.logout()`.
   *
   * Default: `false`.
   */
  localOnly?: boolean | undefined;
}

export interface PreLogoutUnsubscribeOptions {
  /**
   * Bounded timeout in ms for the pre-logout authenticated `DELETE /api/v1/push/devices/:deviceId`
   * call so offline or degraded networks never block sign-out (default: `3_000`).
   */
  revokeTimeoutMs?: number | undefined;
}

export interface PushClientOptions {
  adapter: PushAdapter;
  transport: PushBackendTransport;
  appVersion?: string;
  consentVersion?: string;
  deviceIdStorageKey?: string;
  broadcastChannelName?: string;
  /**
   * Optional Service Worker scope path (e.g. `"/admin/"`) used to partition IndexedDB
   * metadata keys and validate relayed Service Worker messages. Defaults to `adapter.scope`
   * (or `"/"` when omitted).
   */
  scope?: string | undefined;
  /**
   * Optional non-secret API origin (e.g. `"https://api.example.com"`) persisted alongside
   * `deviceId`, `platform`, and `vapidPublicKey` in `abeta_push_meta` IndexedDB for
   * background Service Worker receipt/rotation fallback when no window client is open.
   * Derived automatically from `transport.getStreamUrl()` when omitted and absolute.
   */
  apiOrigin?: string | undefined;
  /**
   * Optional non-secret BFF API base URL preserving any subpath prefix (e.g.
   * `"https://app.example.com/api/admin"` or `"/api/admin"`) for background Service Worker
   * fallback requests. Derived automatically from `transport.getStreamUrl()` when omitted.
   */
  apiBaseUrl?: string | undefined;
  /**
   * Automatically listen for `ABETA_PUSH_RECEIPT` and `ABETA_PUSH_SUBSCRIPTION_ROTATED`
   * messages posted by the Service Worker so foreground tabs flush receipts and rotated
   * subscriptions via the authenticated `transport` (default: `true`).
   */
  enableSwRelayListener?: boolean | undefined;
  onError?: (error: Error) => void;
}

/**
 * Structural public contract for `PushClient` (zero `private` fields) so instances
 * created from `@abeta.dev/push` remain assignable to `<PushProvider client={...}>`
 * and hooks imported from `@abeta.dev/push/react` across separate `.d.ts` entrypoints.
 */
export interface PushClientLike {
  readonly adapter: PushAdapter;
  readonly transport: PushBackendTransport;
  getSnapshot: () => PushSnapshot;
  subscribeSnapshot: (listener: () => void) => () => void;
  onForegroundMessage(listener: (payload: PushPayload) => void): () => void;
  init(): Promise<PushSnapshot>;
  subscribe(): Promise<PushDeviceRecord | null>;
  unsubscribe(): Promise<void>;
  preLogoutUnsubscribe?(options?: PreLogoutUnsubscribeOptions): Promise<void>;
  updatePreferences(patch: UpdatePushPreferencesInput): Promise<PushPreferences>;
  recordReceipt(eventId: string, status: PushReceiptStatus): Promise<void>;
  bindAuthLogout(authClient: AuthLogoutSubscribable, options?: BindAuthLogoutOptions): () => void;
  destroy(): void;
}
