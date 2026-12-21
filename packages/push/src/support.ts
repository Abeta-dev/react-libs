import type { PushPermissionState, PushPlatform, PushSupportInfo } from './types';

export interface WebPushEnvironment {
  isSecureContext?: boolean;
  userAgent?: string;
  maxTouchPoints?: number;
  platform?: string;
  standalone?: boolean;
  hasServiceWorker?: boolean;
  hasPushManager?: boolean;
  hasNotificationApi?: boolean;
  notificationPermission?: NotificationPermission;
  displayModeStandalone?: boolean;
}

const IOS_UA_RE = /iPad|iPhone|iPod/i;
const ANDROID_UA_RE = /Android/i;

function detectEnvironment(override?: WebPushEnvironment): WebPushEnvironment | null {
  if (override) {
    return override;
  }
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return null;
  }

  const nav = navigator as Navigator & { standalone?: boolean };
  const displayModeStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;

  const hasNotificationApi = typeof Notification !== 'undefined';

  return {
    isSecureContext: Boolean(window.isSecureContext),
    userAgent: nav.userAgent ?? '',
    maxTouchPoints: typeof nav.maxTouchPoints === 'number' ? nav.maxTouchPoints : 0,
    platform: nav.platform ?? '',
    standalone: Boolean(nav.standalone),
    hasServiceWorker: 'serviceWorker' in navigator,
    hasPushManager: 'PushManager' in window,
    hasNotificationApi,
    ...(hasNotificationApi ? { notificationPermission: Notification.permission } : {}),
    displayModeStandalone,
  };
}

/**
 * SSR-safe Web Push capability & iOS standalone PWA detector.
 * Returns structured support diagnostics without throwing in Node/RSC/Edge runtimes.
 */
export function getWebPushSupport(envOverride?: WebPushEnvironment): PushSupportInfo {
  const env = detectEnvironment(envOverride);
  if (!env) {
    return {
      supported: false,
      isSecureContext: false,
      hasServiceWorker: false,
      hasPushManager: false,
      hasNotificationApi: false,
      isIOS: false,
      isStandalonePWA: false,
      requiresHomeScreenInstall: false,
      platform: 'web_desktop',
      permission: 'unsupported',
      reason: 'Browser APIs are unavailable during server-side rendering.',
    };
  }

  const ua = env.userAgent ?? '';
  const isIPadOS = env.platform === 'MacIntel' && (env.maxTouchPoints ?? 0) > 1;
  const isIOS = IOS_UA_RE.test(ua) || isIPadOS;
  const isAndroid = ANDROID_UA_RE.test(ua);
  const isStandalonePWA = Boolean(env.standalone || env.displayModeStandalone);
  const isSecureContext = Boolean(env.isSecureContext);
  const hasServiceWorker = Boolean(env.hasServiceWorker);
  const hasPushManager = Boolean(env.hasPushManager);
  const hasNotificationApi = Boolean(env.hasNotificationApi);

  let platform: PushPlatform = 'web_desktop';
  if (isIOS) {
    platform = 'web_ios_pwa';
  } else if (isAndroid) {
    platform = 'web_android';
  }

  if (!isSecureContext) {
    return {
      supported: false,
      isSecureContext,
      hasServiceWorker,
      hasPushManager,
      hasNotificationApi,
      isIOS,
      isStandalonePWA,
      requiresHomeScreenInstall: false,
      platform,
      permission: 'unsupported',
      reason: 'Web Push requires HTTPS or localhost secure context.',
    };
  }

  if (isIOS && !isStandalonePWA) {
    return {
      supported: false,
      isSecureContext,
      hasServiceWorker,
      hasPushManager,
      hasNotificationApi,
      isIOS,
      isStandalonePWA,
      requiresHomeScreenInstall: true,
      platform,
      permission: 'ios-needs-install',
      reason: 'On iOS Safari, add this app to your Home Screen before enabling push notifications.',
    };
  }

  if (!hasServiceWorker || !hasPushManager || !hasNotificationApi) {
    return {
      supported: false,
      isSecureContext,
      hasServiceWorker,
      hasPushManager,
      hasNotificationApi,
      isIOS,
      isStandalonePWA,
      requiresHomeScreenInstall: false,
      platform,
      permission: 'unsupported',
      reason: 'This browser does not support Service Workers, PushManager, or the Notification API.',
    };
  }

  const rawPermission = env.notificationPermission ?? 'default';
  const permission: PushPermissionState =
    rawPermission === 'granted' || rawPermission === 'denied' ? rawPermission : 'default';

  return {
    supported: true,
    isSecureContext,
    hasServiceWorker,
    hasPushManager,
    hasNotificationApi,
    isIOS,
    isStandalonePWA,
    requiresHomeScreenInstall: false,
    platform,
    permission,
  };
}

const BASE64URL_RE = /^[A-Za-z0-9_-]+={0,2}$/;

/**
 * Decodes an unpadded or padded URL-safe Base64 VAPID public key into a Uint8Array
 * accepted by `PushManager.subscribe({ applicationServerKey })`.
 */
export function urlBase64ToUint8Array(base64UrlString: string): Uint8Array<ArrayBuffer> {
  const trimmed = base64UrlString.trim();
  if (!trimmed || !BASE64URL_RE.test(trimmed)) {
    throw new Error('Invalid base64url VAPID key.');
  }
  const padding = '='.repeat((4 - (trimmed.length % 4)) % 4);
  const standard = (trimmed + padding).replace(/-/g, '+').replace(/_/g, '/');

  let binary: string;
  if (typeof atob === 'function') {
    binary = atob(standard);
  } else if (typeof Buffer !== 'undefined') {
    binary = Buffer.from(standard, 'base64').toString('binary');
  } else {
    throw new Error('Base64 decoding is unavailable in this runtime.');
  }

  const buffer = new ArrayBuffer(binary.length);
  const view = new DataView(buffer);
  for (let i = 0; i < binary.length; i++) {
    view.setUint8(i, binary.charCodeAt(i));
  }
  return new Uint8Array(buffer);
}

const PUSH_SENTINEL_ORIGIN = 'https://abeta.invalid';

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

function normalizeRelativePushPath(trimmed: string): string {
  if (trimmed.startsWith('//')) return '/';
  try {
    const parsed = new URL(trimmed, PUSH_SENTINEL_ORIGIN);
    if (parsed.origin !== PUSH_SENTINEL_ORIGIN) return '/';
    const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    return normalized.startsWith('/') && !normalized.startsWith('//') ? normalized : '/';
  } catch {
    return '/';
  }
}

function normalizeSameOriginPushUrl(trimmed: string, effectiveOrigin: string): string {
  try {
    const parsed = new URL(trimmed);
    const originUrl = new URL(effectiveOrigin);
    if (
      parsed.username ||
      parsed.password ||
      parsed.origin !== originUrl.origin ||
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
    ) {
      return '/';
    }
    const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    return normalized.startsWith('/') && !normalized.startsWith('//') ? normalized : '/';
  } catch {
    return '/';
  }
}

/**
 * Guards against open-redirect vulnerabilities in push notification click handlers.
 * Allows only safe app-relative paths starting with `/` (rejecting `//`, `/..//`, `\`, control chars,
 * userinfo credentials, and cross-origin absolute URLs). Same-origin URLs are normalized to relative path+search+hash.
 */
export function sanitizePushUrl(rawUrl: string | undefined | null, allowedOrigin?: string): string {
  if (!rawUrl || typeof rawUrl !== 'string' || hasControlChars(rawUrl)) {
    return '/';
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.includes('\\')) {
    return '/';
  }

  if (trimmed.startsWith('/')) {
    return normalizeRelativePushPath(trimmed);
  }

  const selfOrigin =
    typeof self !== 'undefined' && self.location?.origin && self.location.origin !== 'null'
      ? self.location.origin
      : '';
  const effectiveOrigin = allowedOrigin ?? selfOrigin;
  return effectiveOrigin ? normalizeSameOriginPushUrl(trimmed, effectiveOrigin) : '/';
}
