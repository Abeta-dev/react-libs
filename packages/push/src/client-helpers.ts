import { hasPushControlChars, normalizePushApiOrigin } from './idb-meta';
import type { PushPlatform, PushReceiptStatus, WebPushSubscriptionJSON } from './types';

const DEFAULT_PRE_LOGOUT_REVOKE_TIMEOUT_MS = 3_000;
const MAX_PRE_LOGOUT_REVOKE_TIMEOUT_MS = 30_000;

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

export function getOrCreateDeviceId(storageKey: string): string {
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

export function resolveTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function resolveLocale(): string {
  if (typeof navigator !== 'undefined' && navigator.language) {
    return navigator.language;
  }
  return 'en-US';
}

export function resolvePreLogoutTimeoutMs(raw: number | undefined): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return Math.min(Math.floor(raw), MAX_PRE_LOGOUT_REVOKE_TIMEOUT_MS);
  }
  return DEFAULT_PRE_LOGOUT_REVOKE_TIMEOUT_MS;
}

export function isReceiptStatus(raw: unknown): raw is PushReceiptStatus {
  return raw === 'delivered' || raw === 'clicked' || raw === 'dismissed';
}

export function isPushPlatform(raw: unknown): raw is PushPlatform {
  return (
    raw === 'web_desktop' ||
    raw === 'web_android' ||
    raw === 'web_ios_pwa' ||
    raw === 'android' ||
    raw === 'ios' ||
    raw === 'desktop'
  );
}

export function resolveInitialApiOrigin(
  explicitOrigin: string | undefined,
  streamUrl: string | undefined,
): string | undefined {
  const fromExplicit = normalizePushApiOrigin(explicitOrigin);
  if (fromExplicit) return fromExplicit;
  const trimmedStream = streamUrl?.trim();
  if (!trimmedStream) return undefined;
  if (trimmedStream.startsWith('/') && !trimmedStream.startsWith('//')) {
    if (typeof window !== 'undefined' && window.location?.origin) {
      return normalizePushApiOrigin(window.location.origin);
    }
    return undefined;
  }
  return normalizePushApiOrigin(trimmedStream);
}

export function isTrustedServiceWorkerMessageOrigin(event: MessageEvent): boolean {
  const expectedOrigin = typeof window !== 'undefined' ? window.location?.origin : '';
  if (expectedOrigin === 'null') return false;
  const eventOrigin = typeof event.origin === 'string' ? event.origin : '';
  if (!eventOrigin) return true;
  if (eventOrigin === 'null') return false;
  if (!expectedOrigin) return false;
  return eventOrigin === expectedOrigin;
}

function validateStrictPushEndpointUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || hasPushControlChars(raw)) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('\\')) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      parsed.origin === 'null'
    ) {
      return undefined;
    }
    return parsed.href;
  } catch {
    return undefined;
  }
}

export function parseRelayedSubscription(raw: unknown): WebPushSubscriptionJSON | null {
  if (!raw || typeof raw !== 'object') return null;
  if (
    !Object.prototype.hasOwnProperty.call(raw, 'endpoint') ||
    !Object.prototype.hasOwnProperty.call(raw, 'keys')
  ) {
    return null;
  }
  const sub = raw as {
    endpoint?: unknown;
    expirationTime?: unknown;
    keys?: unknown;
  };
  const endpoint = validateStrictPushEndpointUrl(sub.endpoint);
  if (!endpoint) return null;
  if (!sub.keys || typeof sub.keys !== 'object') return null;
  const keys = sub.keys as { p256dh?: unknown; auth?: unknown };
  if (
    !Object.prototype.hasOwnProperty.call(keys, 'p256dh') ||
    !Object.prototype.hasOwnProperty.call(keys, 'auth')
  ) {
    return null;
  }
  const p256dh =
    typeof keys.p256dh === 'string' && !hasPushControlChars(keys.p256dh)
      ? keys.p256dh.trim()
      : '';
  const auth =
    typeof keys.auth === 'string' && !hasPushControlChars(keys.auth) ? keys.auth.trim() : '';
  if (!p256dh || !auth) return null;
  const hasOwnExpiration = Object.prototype.hasOwnProperty.call(sub, 'expirationTime');
  const hasValidExpiration =
    hasOwnExpiration &&
    (sub.expirationTime === null ||
      (typeof sub.expirationTime === 'number' && Number.isFinite(sub.expirationTime)));
  return {
    endpoint,
    ...(hasValidExpiration ? { expirationTime: sub.expirationTime as number | null } : {}),
    keys: { p256dh, auth },
  };
}

export async function runWithBoundedTimeoutResult<T>(
  work: () => Promise<T>,
  timeoutMs: number,
  fallback: T,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const task = work().catch(() => fallback);
    const timeout = new Promise<T>((resolve) => {
      timer = setTimeout(() => resolve(fallback), timeoutMs);
    });
    return await Promise.race([task, timeout]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export async function runWithBoundedTimeout(
  work: () => Promise<void>,
  timeoutMs: number,
): Promise<void> {
  await runWithBoundedTimeoutResult(work, timeoutMs, undefined);
}
