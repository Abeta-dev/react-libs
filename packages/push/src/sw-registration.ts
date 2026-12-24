import {
  ensureTrailingSlash,
  extractSafeHttpPathname,
  getSafeLocationBaseHref,
  hasPushControlChars,
  PUSH_SENTINEL_ORIGIN,
  PUSH_URL_SCHEME_RE,
} from './scope-url';

const SW_FALLBACK_BASE_URL = `${PUSH_SENTINEL_ORIGIN}/`;
const SW_ACTIVATION_TIMEOUT_MS = 10_000;
const RELATIVE_DOT_SEGMENTS = new Set(['.', '..', '%2e', '%2e%2e', '%2e.', '.%2e']);

function extractDirectoryPrefix(path: string): string | null {
  const lastSlash = path.lastIndexOf('/');
  if (lastSlash < 0) return null;
  return path.slice(0, lastSlash + 1);
}

function stripQueryAndHash(raw: string): string {
  const queryIdx = raw.indexOf('?');
  const hashIdx = raw.indexOf('#');
  let end = raw.length;
  if (queryIdx >= 0 && queryIdx < end) end = queryIdx;
  if (hashIdx >= 0 && hashIdx < end) end = hashIdx;
  return raw.slice(0, end);
}

function hasRelativeDotSegment(path: string): boolean {
  return path.split('/').some((segment) => RELATIVE_DOT_SEGMENTS.has(segment.toLowerCase()));
}

function inferNormalizedPathScope(raw: string): string {
  const pathname = extractSafeHttpPathname(raw);
  if (!pathname) return '/';
  const dir = extractDirectoryPrefix(pathname);
  return dir ? ensureTrailingSlash(dir) : '/';
}

function inferRelativeSwScope(cleanPath: string): string {
  if (cleanPath.includes('//')) {
    return '/';
  }
  const remainder = cleanPath.startsWith('./') ? cleanPath.slice(2) : cleanPath;
  if (hasRelativeDotSegment(remainder)) {
    return '/';
  }
  const dir = extractDirectoryPrefix(cleanPath);
  return dir ?? './';
}

/**
 * Infers the default Service Worker registration scope directory from `serviceWorkerUrl`.
 *
 * Examples:
 * - `'/sw.js'` -> `'/'`
 * - `'/admin/sw.js'` -> `'/admin/'`
 * - `'/admin/nested/sw.js?v=1'` -> `'/admin/nested/'`
 * - `'./sw.js'` / `'sw.js'` -> `'./'`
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
  if (PUSH_URL_SCHEME_RE.test(trimmed)) {
    return inferNormalizedPathScope(trimmed);
  }

  const cleanPath = stripQueryAndHash(trimmed);
  if (!cleanPath || cleanPath.startsWith('//')) {
    return '/';
  }
  if (cleanPath.startsWith('/')) {
    return inferNormalizedPathScope(cleanPath);
  }
  return inferRelativeSwScope(cleanPath);
}

function normalizeAbsoluteScopeUrl(trimmed: string): string {
  try {
    const parsed = new URL(trimmed);
    const isHttp = parsed.protocol === 'https:' || parsed.protocol === 'http:';
    if (
      !isHttp ||
      parsed.username ||
      parsed.password ||
      parsed.origin === 'null' ||
      parsed.pathname.startsWith('//')
    ) {
      return '/';
    }
    return `${parsed.origin}${ensureTrailingSlash(parsed.pathname)}`;
  } catch {
    return '/';
  }
}

function normalizeRelativeRegistrationScope(cleanPath: string): string {
  if (cleanPath === '.') {
    return './';
  }
  if (cleanPath.includes('//')) {
    return '/';
  }
  const remainder = cleanPath.startsWith('./') ? cleanPath.slice(2) : cleanPath;
  if (remainder && hasRelativeDotSegment(remainder)) {
    return '/';
  }
  return ensureTrailingSlash(cleanPath);
}

/**
 * Normalizes a Service Worker `scope` option so subpath scopes always carry a trailing
 * slash (e.g. `'/admin'` -> `'/admin/'`), preventing W3C `SecurityError` when registering
 * a subpath worker such as `'/admin/sw.js'` whose maximum scope is `'/admin/'`.
 */
export function normalizeRegistrationScope(scope: string): string {
  if (typeof scope !== 'string' || hasPushControlChars(scope)) {
    return '/';
  }
  const trimmed = scope.trim();
  if (!trimmed || trimmed.includes('\\') || trimmed.startsWith('//')) {
    return '/';
  }
  if (PUSH_URL_SCHEME_RE.test(trimmed)) {
    return normalizeAbsoluteScopeUrl(trimmed);
  }
  const cleanPath = stripQueryAndHash(trimmed);
  if (!cleanPath || cleanPath.startsWith('//')) {
    return '/';
  }
  if (cleanPath.startsWith('/')) {
    const pathname = extractSafeHttpPathname(cleanPath);
    return pathname ? ensureTrailingSlash(pathname) : '/';
  }
  return normalizeRelativeRegistrationScope(cleanPath);
}

/**
 * Resolves a relative Service Worker scope (e.g. `'./'` or `'admin/'`) to an absolute
 * same-origin pathname at adapter construction time so client-side SPA `history.pushState()`
 * navigation never shifts `getExistingSubscription()`, `subscribe()`, or `unsubscribe()` scope.
 */
export function freezeRelativeSwScope(rawScope: string): string {
  const normalized = normalizeRegistrationScope(rawScope);
  if (normalized.startsWith('/') || PUSH_URL_SCHEME_RE.test(normalized)) {
    return normalized;
  }
  const baseHref = getSafeLocationBaseHref();
  if (!baseHref) {
    return normalized;
  }
  try {
    const base = new URL(baseHref);
    const resolved = new URL(normalized, base);
    if (
      resolved.origin === base.origin &&
      resolved.pathname.startsWith('/') &&
      !resolved.pathname.startsWith('//')
    ) {
      return ensureTrailingSlash(resolved.pathname);
    }
  } catch {
    // Keep normalized relative scope on error.
  }
  return normalized;
}

/**
 * Resolves a relative Service Worker script URL (e.g. `'./sw.js'`) to an absolute
 * same-origin pathname (+ query string) at adapter construction time so SPA navigation
 * never alters which script URL is registered or matched.
 */
export function freezeRelativeSwUrl(rawUrl: string): string {
  if (typeof rawUrl !== 'string' || hasPushControlChars(rawUrl)) {
    return rawUrl;
  }
  const trimmed = rawUrl.trim();
  if (
    !trimmed ||
    trimmed.includes('\\') ||
    trimmed.startsWith('/') ||
    PUSH_URL_SCHEME_RE.test(trimmed)
  ) {
    return trimmed || rawUrl;
  }
  const baseHref = getSafeLocationBaseHref();
  if (!baseHref) {
    return trimmed;
  }
  try {
    const base = new URL(baseHref);
    const resolved = new URL(trimmed, base);
    if (
      resolved.origin === base.origin &&
      resolved.pathname.startsWith('/') &&
      !resolved.pathname.startsWith('//')
    ) {
      return `${resolved.pathname}${resolved.search}`;
    }
  } catch {
    // Keep original relative URL on error.
  }
  return trimmed;
}

/**
 * Resolves a Service Worker scope string against `globalThis.location?.href` (when available)
 * and normalizes the resulting URL to a canonical trailing-slash `origin + pathname` string.
 */
export function normalizeScopeHref(scope: string): string {
  const trimmed = typeof scope === 'string' ? scope.trim() : '';
  const base = getSafeLocationBaseHref() ?? SW_FALLBACK_BASE_URL;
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
  if (!PUSH_URL_SCHEME_RE.test(trimmedTarget)) {
    const existingPath = extractSafeHttpPathname(registration.scope);
    const targetPath = extractSafeHttpPathname(targetScopeHref);
    if (existingPath !== null && targetPath !== null) {
      return ensureTrailingSlash(existingPath) === ensureTrailingSlash(targetPath);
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
  const normalizedScope = normalizeRegistrationScope(scope);
  const targetScopeHref = normalizeScopeHref(normalizedScope);

  if (typeof swContainer.getRegistration === 'function') {
    const existing = await swContainer.getRegistration(normalizedScope);
    if (existing && isExactRegistrationScope(existing, normalizedScope, targetScopeHref, true)) {
      return existing;
    }
  }

  if (typeof swContainer.getRegistrations === 'function') {
    const registrations = await swContainer.getRegistrations();
    for (const reg of registrations) {
      if (reg && isExactRegistrationScope(reg, normalizedScope, targetScopeHref, false)) {
        return reg;
      }
    }
  }

  return undefined;
}

function isWorkerActivated(worker: ServiceWorker | null | undefined): boolean {
  return Boolean(worker && worker.state === 'activated');
}

function waitForRegistrationReady(
  reg: ServiceWorkerRegistration,
): Promise<ServiceWorkerRegistration> {
  if (isWorkerActivated(reg.active)) {
    return Promise.resolve(reg);
  }
  const pendingWorker = reg.active ?? reg.installing ?? reg.waiting;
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
      try {
        pendingWorker.removeEventListener?.('statechange', onStateChange);
      } catch {
        // Ignore cleanup errors on mocked or detached ServiceWorker instances.
      }
      resolve(reg);
    };
    const onStateChange = () => {
      if (
        isWorkerActivated(reg.active) ||
        pendingWorker.state === 'activated' ||
        pendingWorker.state === 'redundant'
      ) {
        finish();
      }
    };
    const timer = setTimeout(finish, SW_ACTIVATION_TIMEOUT_MS);
    try {
      pendingWorker.addEventListener('statechange', onStateChange);
    } catch {
      finish();
      return;
    }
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

  const normalizedScope = normalizeRegistrationScope(scope);
  const existing = await findExactScopedRegistration(normalizedScope);
  if (existing) {
    return waitForRegistrationReady(existing);
  }

  const registered = await navigator.serviceWorker.register(serviceWorkerUrl, {
    scope: normalizedScope,
  });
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
