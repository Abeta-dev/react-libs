import {
  normalizePushApiBaseUrl,
  normalizePushApiOrigin,
  normalizePushMetaScopePath,
} from './idb-meta';
import {
  ensureTrailingSlash,
  extractSafeHttpPathname,
  getSafeLocationBaseHref,
  hasPushControlChars,
  PUSH_SENTINEL_DEVICE_ID,
  PUSH_URL_SCHEME_RE,
  validateStrictHttpsPushEndpoint,
} from './scope-url';
import type { PushReceiptStatus, WebPushSubscriptionJSON } from './types';

const DEFAULT_PRE_LOGOUT_REVOKE_TIMEOUT_MS = 3_000;
const MAX_PRE_LOGOUT_REVOKE_TIMEOUT_MS = 30_000;
const STREAM_SUFFIX_PATH = '/api/v1/notifications/stream';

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

function getWindowOrigin(): string | undefined {
  return typeof window !== 'undefined' && window.location?.origin
    ? normalizePushApiOrigin(window.location.origin)
    : undefined;
}

function deriveBaseUrlFromStreamUrl(streamUrl: string | undefined): string | undefined {
  const trimmedStream = streamUrl?.trim();
  if (!trimmedStream || hasPushControlChars(trimmedStream) || trimmedStream.includes('\\')) {
    return undefined;
  }
  const withoutQueryOrHash = trimmedStream.split(/[?#]/, 1)[0] ?? '';
  if (!withoutQueryOrHash.endsWith(STREAM_SUFFIX_PATH)) {
    return undefined;
  }
  const rawBase = withoutQueryOrHash.slice(0, -STREAM_SUFFIX_PATH.length);
  if (!rawBase) {
    return undefined;
  }
  if (rawBase.startsWith('/') && !rawBase.startsWith('//')) {
    const origin = getWindowOrigin();
    return origin ? normalizePushApiBaseUrl(`${origin}${rawBase}`) : normalizePushApiBaseUrl(rawBase);
  }
  return normalizePushApiBaseUrl(rawBase);
}

function deriveOriginFromStreamUrl(streamUrl: string | undefined): string | undefined {
  const trimmedStream = streamUrl?.trim();
  if (!trimmedStream) return undefined;
  if (trimmedStream.startsWith('/') && !trimmedStream.startsWith('//')) {
    return getWindowOrigin();
  }
  return normalizePushApiOrigin(trimmedStream);
}

/**
 * Resolves initial `apiBaseUrl` and `apiOrigin` persisted to IndexedDB for background SW
 * fallback. Fails closed whenever an explicit `apiBaseUrl` or `apiOrigin` is provided (never
 * falling back to `transport.getStreamUrl()` if an explicit value is invalid or relative).
 */
export function resolveInitialApiConfig(
  explicitBaseUrl: string | undefined,
  explicitOrigin: string | undefined,
  streamUrl: string | undefined,
): { apiBaseUrl: string | undefined; apiOrigin: string | undefined } {
  const hasExplicitBase = explicitBaseUrl !== undefined;
  const hasExplicitOrigin = explicitOrigin !== undefined;

  if (hasExplicitBase || hasExplicitOrigin) {
    const apiBaseUrl = hasExplicitBase ? normalizePushApiBaseUrl(explicitBaseUrl) : undefined;
    let apiOrigin: string | undefined;
    if (hasExplicitOrigin) {
      apiOrigin = normalizePushApiOrigin(explicitOrigin);
    } else if (apiBaseUrl) {
      apiOrigin = apiBaseUrl.startsWith('/')
        ? getWindowOrigin()
        : normalizePushApiOrigin(apiBaseUrl);
    }
    return { apiBaseUrl, apiOrigin };
  }

  const apiBaseUrl = deriveBaseUrlFromStreamUrl(streamUrl);
  const apiOrigin =
    (apiBaseUrl ? normalizePushApiOrigin(apiBaseUrl) : undefined) ??
    deriveOriginFromStreamUrl(streamUrl);
  return { apiBaseUrl, apiOrigin };
}

export function resolveAuthenticDeviceId(candidate: unknown, fallback: string): string | null {
  if (typeof candidate === 'string' && !hasPushControlChars(candidate)) {
    const trimmed = candidate.trim();
    if (trimmed && trimmed !== PUSH_SENTINEL_DEVICE_ID) {
      return trimmed;
    }
  }
  if (typeof fallback === 'string' && !hasPushControlChars(fallback)) {
    const trimmedFallback = fallback.trim();
    if (trimmedFallback && trimmedFallback !== PUSH_SENTINEL_DEVICE_ID) {
      return trimmedFallback;
    }
  }
  return null;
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

function parseRelayedScopePath(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.startsWith('/')) {
    return null;
  }
  const pathname = extractSafeHttpPathname(raw);
  return pathname ? ensureTrailingSlash(pathname) : null;
}

function extractTrustedSwScriptUrl(event: MessageEvent): string | undefined {
  if (event.source === null || event.source === undefined) {
    return undefined;
  }
  const source = event.source as { scriptURL?: unknown };
  if (typeof source !== 'object' || typeof source.scriptURL !== 'string') {
    return '';
  }
  const trimmed = source.scriptURL.trim();
  if (!trimmed || hasPushControlChars(trimmed) || trimmed.includes('\\')) {
    return '';
  }
  return trimmed;
}

function resolveSameOriginAbsolutePath(
  trimmed: string,
  baseHref: string | undefined,
): string | null {
  const pathname = extractSafeHttpPathname(trimmed);
  if (!pathname) return null;
  if (!baseHref) return pathname;
  try {
    return new URL(trimmed).origin === new URL(baseHref).origin ? pathname : null;
  } catch {
    return null;
  }
}

function resolveRelativeExpectedSwPath(trimmed: string, baseHref: string): string | null {
  try {
    const base = new URL(baseHref);
    const resolved = new URL(trimmed, base);
    if (resolved.origin !== base.origin) return null;
    return resolved.pathname.startsWith('/') && !resolved.pathname.startsWith('//')
      ? resolved.pathname
      : null;
  } catch {
    return null;
  }
}

/**
 * Resolves an optional Service Worker script URL (including relative URLs such as
 * `'./sw.js'`) to a same-origin normalized pathname against `globalThis.location?.href`.
 * Returns `null` for malformed, cross-origin, credentialed, or protocol-relative URLs.
 */
export function resolveExpectedSwScriptPath(rawUrl: string | undefined): string | null {
  if (typeof rawUrl !== 'string' || hasPushControlChars(rawUrl)) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.includes('\\') || trimmed.startsWith('//')) return null;
  if (trimmed.startsWith('/')) {
    return extractSafeHttpPathname(trimmed);
  }
  const baseHref = getSafeLocationBaseHref();
  if (PUSH_URL_SCHEME_RE.test(trimmed)) {
    return resolveSameOriginAbsolutePath(trimmed, baseHref);
  }
  return baseHref ? resolveRelativeExpectedSwPath(trimmed, baseHref) : null;
}

function doesSwScriptMatchScope(
  scriptUrl: string,
  expectedScope: string,
  expectedSwUrl?: string,
): boolean {
  if (!scriptUrl) return false;
  const expectedOrigin = typeof window !== 'undefined' ? window.location?.origin : '';
  if (!expectedOrigin || expectedOrigin === 'null') {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(scriptUrl);
  } catch {
    return false;
  }
  const isHttp = parsed.protocol === 'https:' || parsed.protocol === 'http:';
  if (
    !isHttp ||
    parsed.username ||
    parsed.password ||
    parsed.origin === 'null' ||
    parsed.origin !== expectedOrigin
  ) {
    return false;
  }
  const sourcePath = extractSafeHttpPathname(parsed.href);
  if (!sourcePath) {
    return false;
  }
  const lastSlash = sourcePath.lastIndexOf('/');
  const derivedScope =
    lastSlash >= 0 ? ensureTrailingSlash(sourcePath.slice(0, lastSlash + 1)) : '/';
  if (derivedScope === expectedScope) {
    return true;
  }
  if (expectedSwUrl) {
    const expectedPath = resolveExpectedSwScriptPath(expectedSwUrl);
    if (expectedPath && sourcePath === expectedPath) {
      return true;
    }
  }
  return false;
}

/**
 * Verifies that a Service Worker `MessageEvent` matches `expectedScopePath` via both
 * `event.data.scopePath` (when present) and `event.source.scriptURL` (when present) so
 * sibling Service Workers on the same origin (e.g. root `/sw.js` vs `/admin/sw.js`)
 * cannot spoof or cross-deliver foreground notifications, receipts, or rotated subscriptions.
 */
export function isMatchingServiceWorkerScope(
  event: MessageEvent,
  expectedScopePath: string,
  expectedSwUrl?: string,
): boolean {
  const expectedScope = normalizePushMetaScopePath(expectedScopePath);
  const data = event.data as { scopePath?: unknown } | null | undefined;
  const hasMsgScope =
    Boolean(data && typeof data === 'object') &&
    Object.prototype.hasOwnProperty.call(data, 'scopePath') &&
    data?.scopePath !== undefined;

  if (hasMsgScope) {
    const parsedMsgScope = parseRelayedScopePath(data?.scopePath);
    if (!parsedMsgScope || parsedMsgScope !== expectedScope) {
      return false;
    }
  }

  const sourceScriptUrl = extractTrustedSwScriptUrl(event);
  if (sourceScriptUrl !== undefined) {
    return doesSwScriptMatchScope(sourceScriptUrl, expectedScope, expectedSwUrl);
  }

  return hasMsgScope || expectedScope === '/';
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
  const endpoint = validateStrictHttpsPushEndpoint(sub.endpoint);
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
