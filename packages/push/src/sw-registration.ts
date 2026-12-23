import { hasPushControlChars } from './idb-meta';

const SW_SENTINEL_ORIGIN = 'https://abeta.invalid';
const SW_FALLBACK_BASE_URL = `${SW_SENTINEL_ORIGIN}/`;
const SW_ACTIVATION_TIMEOUT_MS = 10_000;
const URL_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

function extractDirectoryPrefix(path: string): string | null {
  const lastSlash = path.lastIndexOf('/');
  if (lastSlash < 0) return null;
  return path.slice(0, lastSlash + 1);
}

function normalizeAbsolutePathScope(dir: string): string {
  try {
    const parsed = new URL(dir, SW_SENTINEL_ORIGIN);
    if (parsed.origin !== SW_SENTINEL_ORIGIN) return '/';
    const normalized = parsed.pathname;
    if (!normalized.startsWith('/') || normalized.startsWith('//')) return '/';
    return normalized.endsWith('/') ? normalized : `${normalized}/`;
  } catch {
    return '/';
  }
}

function stripQueryAndHash(raw: string): string {
  const queryIdx = raw.indexOf('?');
  const hashIdx = raw.indexOf('#');
  let end = raw.length;
  if (queryIdx >= 0 && queryIdx < end) end = queryIdx;
  if (hashIdx >= 0 && hashIdx < end) end = hashIdx;
  return raw.slice(0, end);
}

function inferAbsoluteUrlScope(trimmed: string): string {
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      parsed.username ||
      parsed.password ||
      parsed.origin === 'null'
    ) {
      return '/';
    }
    const dir = extractDirectoryPrefix(parsed.pathname);
    return dir ? normalizeAbsolutePathScope(dir) : '/';
  } catch {
    return '/';
  }
}

/**
 * Infers the default Service Worker registration scope directory from `serviceWorkerUrl`.
 *
 * Examples:
 * - `'/sw.js'` -> `'/'`
 * - `'/admin/sw.js'` -> `'/admin/'`
 * - `'/admin/nested/sw.js?v=1'` -> `'/admin/nested/'`
 * - `'./sw.js'` -> `'./'`
 * - `'https://app.test/admin/sw.js'` -> `'/admin/'`
 */
export function inferSwScope(serviceWorkerUrl: string): string {
  if (typeof serviceWorkerUrl !== 'string' || hasPushControlChars(serviceWorkerUrl)) {
    return '/';
  }
  const trimmed = serviceWorkerUrl.trim();
  if (!trimmed || trimmed.includes('\\') || trimmed.startsWith('//')) {
    return '/';
  }
  if (URL_SCHEME_RE.test(trimmed)) {
    return inferAbsoluteUrlScope(trimmed);
  }

  const cleanPath = stripQueryAndHash(trimmed);
  if (!cleanPath || cleanPath.startsWith('//')) {
    return '/';
  }
  const dir = extractDirectoryPrefix(cleanPath);
  if (!dir) {
    return '/';
  }
  return dir.startsWith('/') ? normalizeAbsolutePathScope(dir) : dir;
}

function getLocationBaseHref(): string {
  const href =
    typeof globalThis !== 'undefined' &&
    typeof globalThis.location?.href === 'string' &&
    globalThis.location.href &&
    globalThis.location.href !== 'about:blank'
      ? globalThis.location.href
      : undefined;
  if (href) {
    try {
      const parsed = new URL(href);
      if (parsed.origin && parsed.origin !== 'null') {
        return parsed.href;
      }
    } catch {
      // Fall back to sentinel base below.
    }
  }
  return SW_FALLBACK_BASE_URL;
}

function ensureTrailingSlash(pathname: string): string {
  return pathname.endsWith('/') ? pathname : `${pathname}/`;
}

/**
 * Resolves a Service Worker scope string against `globalThis.location?.href` (when available)
 * and normalizes the resulting URL to a canonical trailing-slash `origin + pathname` string.
 */
export function normalizeScopeHref(scope: string): string {
  const trimmed = typeof scope === 'string' ? scope.trim() : '';
  const base = getLocationBaseHref();
  if (!trimmed) {
    return new URL('/', base).href;
  }
  try {
    const parsed = new URL(trimmed, base);
    return `${parsed.origin}${ensureTrailingSlash(parsed.pathname)}`;
  } catch {
    return ensureTrailingSlash(trimmed);
  }
}

function extractHttpScopePathname(rawScope: string): string | null {
  try {
    const parsed = new URL(rawScope);
    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      parsed.origin === 'null'
    ) {
      return null;
    }
    return ensureTrailingSlash(parsed.pathname);
  } catch {
    return null;
  }
}

function isExactRegistrationScope(
  registration: ServiceWorkerRegistration,
  targetScope: string,
  targetScopeHref: string,
  allowUnscopedMock: boolean,
): boolean {
  if (typeof registration.scope !== 'string' || registration.scope.trim() === '') {
    return allowUnscopedMock;
  }
  const existingHref = normalizeScopeHref(registration.scope);
  if (existingHref === targetScopeHref) {
    return true;
  }
  // When `targetScope` is relative (e.g. `'/admin/'`) and a unit test mocks a full URL
  // registration scope (e.g. `'https://app.test/admin/'`) under a default jsdom location
  // (`http://localhost:3000/`), compare normalized pathnames (real browser
  // ServiceWorkerContainer APIs are strictly origin-partitioned).
  const trimmedTarget = targetScope.trim();
  if (!URL_SCHEME_RE.test(trimmedTarget)) {
    const existingPath = extractHttpScopePathname(registration.scope.trim());
    const targetPath = extractHttpScopePathname(targetScopeHref);
    if (existingPath !== null && targetPath !== null) {
      return existingPath === targetPath;
    }
  }
  return false;
}

/**
 * Looks up a Service Worker registration whose `.scope` matches `scope` exactly.
 * Ignores parent-scope registrations (such as a root `'/'` SW shadowing `'/admin/'`)
 * returned by `navigator.serviceWorker.getRegistration(scope)` and falls back to
 * scanning `navigator.serviceWorker.getRegistrations()` when available.
 */
export async function findExactScopedRegistration(
  scope: string,
): Promise<ServiceWorkerRegistration | undefined> {
  if (
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !navigator.serviceWorker
  ) {
    return undefined;
  }

  const swContainer = navigator.serviceWorker;
  const targetScopeHref = normalizeScopeHref(scope);

  if (typeof swContainer.getRegistration === 'function') {
    const existing = await swContainer.getRegistration(scope);
    if (existing && isExactRegistrationScope(existing, scope, targetScopeHref, true)) {
      return existing;
    }
  }

  if (typeof swContainer.getRegistrations === 'function') {
    const registrations = await swContainer.getRegistrations();
    for (const reg of registrations) {
      if (reg && isExactRegistrationScope(reg, scope, targetScopeHref, false)) {
        return reg;
      }
    }
  }

  return undefined;
}

function waitForRegistrationReady(
  reg: ServiceWorkerRegistration,
): Promise<ServiceWorkerRegistration> {
  if (reg.active) {
    return Promise.resolve(reg);
  }
  const pendingWorker = reg.installing ?? reg.waiting;
  if (
    !pendingWorker ||
    pendingWorker.state === 'activated' ||
    pendingWorker.state === 'redundant' ||
    typeof pendingWorker.addEventListener !== 'function'
  ) {
    return Promise.resolve(reg);
  }
  return new Promise<ServiceWorkerRegistration>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      pendingWorker.removeEventListener?.('statechange', onStateChange);
      resolve(reg);
    };
    const onStateChange = () => {
      if (
        reg.active ||
        pendingWorker.state === 'activated' ||
        pendingWorker.state === 'redundant'
      ) {
        finish();
      }
    };
    const timer = setTimeout(finish, SW_ACTIVATION_TIMEOUT_MS);
    pendingWorker.addEventListener('statechange', onStateChange);
    onStateChange();
  });
}

/**
 * Ensures an exact-scope Service Worker registration exists for `serviceWorkerUrl` and `scope`.
 *
 * Unlike awaiting global `navigator.serviceWorker.ready` (which hangs indefinitely when the
 * current page URL is outside `scope`, e.g. registering `/admin/sw.js` from `/settings`),
 * this returns the registration produced by `register()` directly after any installing/waiting
 * worker finishes activating, falling back to `navigator.serviceWorker.ready` only when a
 * legacy mock returns a falsy value from `register()`.
 */
export async function ensureScopedSwRegistration(
  serviceWorkerUrl: string,
  scope: string,
): Promise<ServiceWorkerRegistration> {
  if (
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !navigator.serviceWorker
  ) {
    throw new Error('Service Worker API is unavailable in this environment.');
  }

  const existing = await findExactScopedRegistration(scope);
  if (existing) {
    return waitForRegistrationReady(existing);
  }

  const registered = await navigator.serviceWorker.register(serviceWorkerUrl, { scope });
  if (registered) {
    return waitForRegistrationReady(registered);
  }

  return navigator.serviceWorker.ready;
}

/**
 * Ensures the browser Notification API is available and obtains granted permission,
 * throwing a descriptive error when unavailable, denied, or dismissed.
 */
export async function requestNotificationPermissionOrThrow(): Promise<void> {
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
}
