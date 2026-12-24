import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { FcmPushAdapter } from '../fcm/index';
import { validateSafePushHttpsUrl } from '../idb-meta';
import { validateStrictHttpsPushEndpoint } from '../scope-url';
import {
  attachWebPushHandlers,
  DEFAULT_FOREGROUND_MESSAGE_TYPE,
  parsePushPayload,
  type ServiceWorkerScopeLike,
} from '../sw/index';
import { sanitizeNotificationAssetUrl } from '../sw/scope-security';
import type { PushPayload } from '../types';

const VALID_RASTER_CASES: ReadonlyArray<readonly [string, string]> = [
  ['/icons/icon-192.png', '/icons/icon-192.png'],
  ['/icons/icon-192.png?v=2', '/icons/icon-192.png?v=2'],
  ['/app/icons/badge-72.png?v=2', '/app/icons/badge-72.png?v=2'],
  ['/icons/alert.webp#badge', '/icons/alert.webp#badge'],
  ['/icons/photo.jpg', '/icons/photo.jpg'],
  ['/icons/photo.jpeg', '/icons/photo.jpeg'],
  ['/icons/favicon.ico', '/icons/favicon.ico'],
  ['/icons/svg-icon.png', '/icons/svg-icon.png'],
  ['/svg/icon-192.png', '/svg/icon-192.png'],
  ['/icons/logo.svg.png', '/icons/logo.svg.png'],
  ['/icons/alert.png?source=logo.svg', '/icons/alert.png?source=logo.svg'],
  ['/icons/alert.png#logo.svg', '/icons/alert.png#logo.svg'],
  ['/icons/50%25-off.png', '/icons/50%25-off.png'],
  ['/icons/100%25ff.png', '/icons/100%25ff.png'],
  ['/icons/a;b.png', '/icons/a;b.png'],
  ['/a/./b.png', '/a/b.png'],
  ['/icons/a..b.png', '/icons/a..b.png'],
  ['/icons/my%20badge.png', '/icons/my%20badge.png'],
  ['https://cdn.example.com/icons/alert.png', 'https://cdn.example.com/icons/alert.png'],
  ['https://cdn.example.com/icons/alert.webp?w=192', 'https://cdn.example.com/icons/alert.webp?w=192'],
  ['https://cdn.example.com/icons/alert.png?a=50%25&b=1', 'https://cdn.example.com/icons/alert.png?a=50%25&b=1'],
  ['https://cdn.example.com/icons/alert.png#section-50%25', 'https://cdn.example.com/icons/alert.png#section-50%25'],
  ['https://cdn.example.com:8443/icons/alert.png', 'https://cdn.example.com:8443/icons/alert.png'],
  ['https://cdn.example.com/icons/photo.jpeg#hero', 'https://cdn.example.com/icons/photo.jpeg#hero'],
  ['https://cdn.example.com/assets/avatar/12345', 'https://cdn.example.com/assets/avatar/12345'],
  ['http://localhost:3000/icons/dev-192.png', 'http://localhost:3000/icons/dev-192.png'],
  ['http://127.0.0.1:8080/icons/dev-192.png', 'http://127.0.0.1:8080/icons/dev-192.png'],
  ['http://[::1]:3000/icons/dev-192.png', 'http://[::1]:3000/icons/dev-192.png'],
];

const REJECTED_SVG_CASES: readonly string[] = [
  '/icons/logo.svg',
  '/icons/logo.SVG',
  '/icons/logo.svg/',
  '/icons/logo.svg//',
  '/icons/logo.svg?v=1',
  '/icons/logo.svg#frag',
  '/icons/logo.svgz',
  '/icons/logo.SVGZ',
  '/icons/logo.svgz/',
  '/icons/logo.svgz?v=1#frag',
  '/icons/logo.svg.',
  '/icons/logo.svg%20.',
  '/icons/logo.svg..',
  '/icons/logo.svg.%20',
  '/icons/logo.svg%2e',
  '/icons/logo.svg%252e',
  '/icons/logo.svgz.',
  '/icons/logo.svg.;v=1',
  '/icons/logo.svg%3f.png',
  '/icons/logo.svg%23.png',
  '/icons/logo.svg%253f.png',
  '/icons/logo.svg%2523.png',
  '/icons/logo.svg%3bv=1%2f2',
  '/icons/logo.svg%3ba=1%2fb.png',
  '/icons/logo.svg%253ba=1%252fb.png',
  '/icons/logo.svg%3fa=1%2fb.png',
  '/icons/logo.svg%23a=1%2fb.png',
  '/icons/logo.svg.%3ba=1%2fb.png',
  '/icons/logo.sv%67',
  '/icons/logo.%53%56%47',
  '/icons/logo.svg%7a',
  '/icons/logo.svg%7A',
  '/icons/logo.svg%2f',
  '/icons/logo.svg%2F?v=1',
  '/icons/logo%2esvg',
  '/icons/logo.%73%76%67%7a%2f',
  '/icons/logo.svg%20',
  '/icons/logo.svg%20/',
  '/icons/logo.svg/%20/',
  '/icons/logo.svg%20/%20/',
  '/icons/logo.svg%2f%20%2f',
  '/icons/logo.svg/%c2%a0/',
  '/icons/logo.svg%c2%a0',
  '/icons/logo.svg%2f.',
  '/icons/logo.svg/%252e',
  '/icons/logo.svg/.;v=1',
  '/icons/logo.svg;',
  '/icons/logo.svg;v=1',
  '/icons/logo.svg;x=1.png',
  '/icons/logo.svgz;v=1',
  '/icons/logo.svg%3bv=1',
  '/icons/logo.svg/;v=1',
  '/icons/a;b.svg',
  '/icons/;logo.svg',
  '/icons/a;b.svg/;x=1',
  '/icons/a;b.svg/.;v=1',
  '/icons/;logo.svg/.;v=1',
  '/icons/;logo.svg/;x=1',
  'https://cdn.example.com/icons/a;b.svg/.;v=1',
  '/icons/a;b.svgz/;x=1',
  '/icons/a%3bb.svg/%3bx=1',
  '/icons/a.png/.;logo.svg',
  '/icons/logo.%2573vg',
  '/icons/logo.svg%252f',
  '/icons/50%25-logo.%2573vg',
  '/icons/50%25-logo.%2553%2556%2547',
  '/icons/50%25-logo.svg%257a',
  '/icons/50%25-logo.svg%252f',
  '/icons/logo.%252573vg',
  '/icons/logo.%252525252573vg',
  '/icons/logo%25FF%252esvg',
  '/icons/logo.svg\u200b',
  '/icons/logo.svg%e2%80%8b',
  '/icons/logo.svg%25e2%2580%258b',
  '/icons/logo.svg\ufeff',
  '/icons/logo.svg%ef%bb%bf',
  'https://cdn.example.com/logo.svg',
  'https://cdn.example.com/logo.SVG?v=1',
  'https://cdn.example.com/logo.svgz/',
  'https://cdn.example.com/logo.sv%67',
  'https://cdn.example.com/logo.%53%56%47',
  'https://cdn.example.com/logo.svg%7a',
  'https://cdn.example.com/logo.svg%2f',
  'https://cdn.example.com/logo.svg;v=1',
  'https://cdn.example.com/50%25-logo.%2573vg',
  'http://localhost:3000/logo.svg',
];

const REJECTED_ROOT_HTML_CASES: readonly string[] = [
  '/',
  '/?v=1',
  '/#frag',
  '/?v=1#frag',
  '///',
  '/%2f',
  '/%2F?v=1',
  '/%252f',
  '/%20',
  '/%20/',
  '/%20%2f',
  '/%20///',
  '/.',
  '/%2e',
  '/%2e%2f',
  '/%252e',
  '/%252e/',
  '/;jsessionid=123',
  '/.;v=1',
  'https://cdn.example.com',
  'https://cdn.example.com/',
  'https://cdn.example.com/?a=1',
  'https://cdn.example.com?a=1',
  'https://cdn.example.com?foo=/bar',
  'https://cdn.example.com/#frag',
  'https://cdn.example.com#frag',
  'https://cdn.example.com///',
  'https://cdn.example.com/%2f',
  'https://cdn.example.com/.',
  'https://cdn.example.com/%2e',
  'https://cdn.example.com/;v=1',
  'http://localhost:3000/',
];

const REJECTED_SECURITY_AND_ENCODING_CASES: readonly string[] = [
  '',
  '   ',
  ' /icons/icon-192.png',
  '/icons/icon-192.png ',
  '/icons/my icon.png',
  'https://cdn.example.com/my icon.png',
  '/icons/icon\x00.png',
  '/icons/icon\r\n.png',
  '/icons/icon\t.png',
  '/icons/icon\x7f.png',
  '/icons/icon\u202egnp.png',
  '/icons/icon%e2%80%aegnp.png',
  '/icons/icon%00.png',
  '/icons/icon%0a.png',
  '/icons/icon%1f.png',
  '/icons/icon%7f.png',
  '/icons/icon%c2%85.png',
  '/icons/50%25-icon%2500.png',
  '/icons/50%25-icon%25c2%2585.png',
  '/icons/bad%E0%A4%A.png',
  '/icons/bad%ZZ.png',
  'https://cdn.example.com/bad%E0%A4%A.png',
  '/icons\\evil.png',
  '/icons/icon%5c.png',
  '/icons/50%25-icon%255c.png',
  'https://cdn.example.com/a\\b.png',
  'javascript:alert(1)',
  'data:image/png;base64,iVBORw0KGgo=',
  'data:image/svg+xml,<svg/>',
  'http://cdn.example.com/icons/alert.png',
  'blob:https://cdn.example.com/123',
  'ftp://cdn.example.com/icon.png',
  'https://user:pass@cdn.example.com/icons/alert.png',
  'https://user@cdn.example.com/icons/alert.png',
  'https://@cdn.example.com/x.png',
  'https://:@cdn.example.com/x.png',
  'https://cdn.example.com:0/x.png',
  'https://cdn.example.com:00/x.png',
  'https://cdn.example.com:/x.png',
  'http://[::1]:0/x.png',
  'http://[::1]:/x.png',
  'https://./x.png',
  'https://../x.png',
  'https://.example.com/x.png',
  'https://cdn..example.com/x.png',
  'https://cdn.example.com./x.png',
  'https://bad!host.example.com/x.png',
  'https://bad_host.example.com/x.png',
  'https://-bad.example.com/x.png',
  'https://bad-.example.com/x.png',
  'https:cdn.example.com/icons/../secret.png?x=://a/b.png',
  'https:cdn.example.com/icons/%2e%2e/secret.png?x=://a/b.png',
  'https:cdn.example.com/icons/../secret.png#://a/b.png',
  'https:/cdn.example.com/icons/../secret.png?x=://a/b.png',
  'https:cdn.example.com/icons/logo.svg/../ok.png?x=://a/b.png',
  'http:localhost:3000/icons/../secret.png?x=://a/b.png',
  '/icons/icon%e2%80%a8.png',
  '/icons/icon%e2%80%a9.png',
  '/icons/alert.png?x=%ZZ',
  '/icons/alert.png?x=%E0%A4%A',
  '/icons/alert.png#%ZZ',
  '/icons/alert.png?x=%00',
  '/icons/alert.png?x=%0d%0a',
  '/icons/alert.png?x=%e2%80%8b',
  '/icons/alert.png?x=%e2%80%a8',
  '/icons/alert.png?x=%2500',
  '/icons/alert.png?x=%25e2%2580%25a8',
  '/icons/alert.png#%00',
  '/icons/alert.png#%0d%0a',
  '/icons/alert.png#%e2%80%ae',
  '/icons/alert.png#%e2%80%a9',
  '/icons/alert.png#%2500',
  'https://cdn.example.com/icons/alert.png?x=%ZZ',
  'https://cdn.example.com/icons/alert.png?x=%00',
  'https://cdn.example.com/icons/alert.png?x=%0d%0a',
  'https://cdn.example.com/icons/alert.png?x=%e2%80%8b',
  'https://cdn.example.com/icons/alert.png?x=%e2%80%a8',
  'https://cdn.example.com/icons/alert.png#%00',
  'https://cdn.example.com/icons/alert.png#%0d%0a',
  'https://cdn.example.com/icons/alert.png#%e2%80%ae',
  'https://cdn.example.com/icons/alert.png#%e2%80%a9',
  '//cdn.example.com/icons/alert.png',
  '/%2f/cdn.example.com/icons/alert.png',
  '/%252fcdn.example.com/icons/alert.png',
  '/%25-/%252f/evil.com/x.png',
  'https://cdn.example.com//icons/alert.png',
  '/icons/../secret.png',
  '/../secret.png',
  '/icons/..',
  '/..//evil.example/icon.png',
  '/icons/%2e%2e/secret.png',
  '/icons/%2E%2E/secret.png',
  '/icons/.%2e/secret.png',
  '/icons/%2e./secret.png',
  '/icons/..%2fsecret.png',
  '/icons/..;/secret.png',
  '/icons/..;v=1/secret.png',
  '/icons/%2e%2e;/secret.png',
  '/icons/..%3b/secret.png',
  '/icons/%252e%252e/secret.png',
  '/icons/50%25-/%252e%252e/secret.png',
  '/icons/%25252e%25252e/secret.png',
  '/icons/x%25FF%252f%252e%252e/secret.png',
  'https://cdn.example.com/icons/../secret.png',
  'https://cdn.example.com/icons/%2e%2e/secret.png',
  'https://cdn.example.com/icons/..;v=1/secret.png',
];

const ALL_REJECTED_CASES: readonly string[] = [
  ...REJECTED_SVG_CASES,
  ...REJECTED_ROOT_HTML_CASES,
  ...REJECTED_SECURITY_AND_ENCODING_CASES,
];

function createSwTemplateHarness(
  scope = 'https://app.example.com/',
  windowClients: Array<{
    url: string;
    focused?: boolean;
    visibilityState?: string;
    postMessage: (msg: unknown) => void;
  }> = [],
) {
  const nodeRequire = createRequire(import.meta.url);
  const swTplSource = readFileSync(nodeRequire.resolve('../../templates/sw.js'), 'utf8');
  const listeners = new Map<string, (e: unknown) => void>();
  const showNotification = vi.fn(async () => undefined);
  const sandbox: Record<string, unknown> = {
    self: {
      location: { origin: 'https://app.example.com' },
      addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
      registration: { scope, showNotification },
      clients: {
        matchAll: async () => windowClients,
        openWindow: vi.fn(async () => null),
      },
    },
    navigator: {},
    URL,
    indexedDB: undefined,
    fetch: vi.fn(async () => new Response('', { status: 200 })),
    atob: globalThis.atob,
    Uint8Array,
    setTimeout,
    clearTimeout,
    AbortSignal,
  };

  // eslint-disable-next-line sonarjs/code-eval -- executing local repository SW template in isolated VM sandbox for unit testing
  vm.runInNewContext(swTplSource, sandbox);

  return {
    showNotification,
    sanitizeAssetUrl: sandbox.sanitizeAssetUrl as (
      raw: unknown,
      fallback: unknown,
    ) => string | undefined,
    async dispatchPush(payload: Record<string, unknown>) {
      const waits: Promise<unknown>[] = [];
      listeners.get('push')?.({
        data: { json: () => payload, text: () => '' },
        waitUntil: (p: Promise<unknown>) => waits.push(p),
      });
      await Promise.all(waits);
      return showNotification.mock.calls.at(-1)?.[1] as { icon?: string; badge?: string };
    },
  };
}

function createFcmTemplateHarness(scope = 'https://app.example.com/') {
  const nodeRequire = createRequire(import.meta.url);
  const fcmSource = readFileSync(
    nodeRequire.resolve('../../templates/firebase-messaging-sw.js'),
    'utf8',
  );
  const showNotification = vi.fn(async () => undefined);
  let bgHandler: ((payload: Record<string, unknown>) => Promise<unknown>) | null = null;
  const sandbox: Record<string, unknown> = {
    self: {
      location: { origin: 'https://app.example.com' },
      addEventListener: () => undefined,
      registration: { scope, showNotification },
      clients: {
        matchAll: async () => [],
        openWindow: vi.fn(async () => null),
      },
    },
    URL,
    indexedDB: undefined,
    fetch: vi.fn(async () => new Response('', { status: 200 })),
    setTimeout,
    clearTimeout,
    AbortSignal,
    importScripts: () => undefined,
    firebase: {
      initializeApp: () => undefined,
      messaging: () => ({
        onBackgroundMessage: (fn: (payload: Record<string, unknown>) => Promise<unknown>) => {
          bgHandler = fn;
        },
      }),
    },
  };

  // eslint-disable-next-line sonarjs/code-eval -- executing local repository SW template in isolated VM sandbox for unit testing
  vm.runInNewContext(fcmSource, sandbox);

  return {
    sanitizeIconUrl: sandbox.sanitizeIconUrl as (
      rawIcon: unknown,
      fallbackUrl: unknown,
    ) => string | undefined,
    async dispatchBackground(payload: Record<string, unknown>) {
      await bgHandler!(payload);
      return showNotification.mock.calls.at(-1)?.[1] as { icon?: string; badge?: string };
    },
  };
}

describe('@abeta.dev/push Service Worker notification asset URL raster guard', () => {
  it('sanitizeNotificationAssetUrl preserves valid relative and HTTPS raster asset URLs', () => {
    for (const [input, expected] of VALID_RASTER_CASES) {
      expect(sanitizeNotificationAssetUrl(input), `expected valid: ${input}`).toBe(expected);
    }
  });

  it('sanitizeNotificationAssetUrl rejects SVG, SVGZ, percent-encoded SVG, root HTML paths, traversal, and unsafe URLs', () => {
    expect(sanitizeNotificationAssetUrl(undefined)).toBeUndefined();
    for (const bad of ALL_REJECTED_CASES) {
      expect(sanitizeNotificationAssetUrl(bad), `expected rejected: ${JSON.stringify(bad)}`).toBeUndefined();
    }
  });

  it('attachWebPushHandlers enforces raster asset guard on payload iconUrl/badgeUrl and defaultIcon/defaultBadge', async () => {
    const listeners = new Map<string, (e: unknown) => void>();
    const showNotification = vi.fn(async () => undefined);
    const swSelf: ServiceWorkerScopeLike = {
      location: { origin: 'https://app.example.com' },
      registration: { scope: 'https://app.example.com/', showNotification },
      clients: {
        matchAll: vi.fn(async () => []),
        openWindow: vi.fn(async () => null),
      },
      addEventListener: (type, fn) => listeners.set(type, fn),
      removeEventListener: (type) => listeners.delete(type),
    };

    const detachSafeDefaults = attachWebPushHandlers(swSelf, {
      defaultIcon: '/icons/default-192.png',
      defaultBadge: '/icons/default-72.png',
      indexedDB: null,
    });

    for (const bad of [
      '/icons/logo.svg',
      '/icons/logo.SVG',
      '/icons/logo.svg/',
      '/icons/logo.svg?v=1',
      '/icons/logo.svg#frag',
      '/icons/logo.svgz',
      '/icons/logo.sv%67',
      '/icons/logo.%53%56%47',
      '/icons/logo.svg%7a',
      '/icons/logo.svg%2f',
      '/icons/50%25-logo.%2573vg',
      '/icons/logo.%252573vg',
      '/icons/logo.svg;x=1.png',
      '/icons/logo.svg/%20/',
      '/icons/logo.svg/%252e',
      '/icons/logo.svg\u200b',
      '/icons/logo.svg%e2%80%8b',
      '/icons/icon\u202egnp.png',
      '/',
      '/?v=1',
      '/#frag',
      '/%20/',
      '/%2e%2f',
      '/;jsessionid=123',
      'https://cdn.example.com',
      'https://cdn.example.com/',
      'https://cdn.example.com/?a=1',
      'https://cdn.example.com/;v=1',
      '/icons/bad%E0%A4%A.png',
      '/icons/icon%00.png',
      '/icons/50%25-icon%2500.png',
      '/icons/%2e%2e/secret.png',
      '/icons/..;v=1/secret.png',
      '/icons/50%25-/%252e%252e/secret.png',
      '/%25-/%252f/evil.com/x.png',
      '/icons/../secret.png',
      'http://cdn.example.com/icon.png',
    ]) {
      const waits: Promise<unknown>[] = [];
      listeners.get('push')?.({
        data: {
          json: () => ({ title: 'Alert', body: 'Body', iconUrl: bad, badgeUrl: bad }),
          text: () => '',
        },
        waitUntil: (p: Promise<unknown>) => waits.push(p),
      });
      await Promise.all(waits);
      expect(showNotification.mock.calls.at(-1)?.[1], `rejected ${bad}`).toMatchObject({
        icon: '/icons/default-192.png',
        badge: '/icons/default-72.png',
      });
    }

    const validWaits: Promise<unknown>[] = [];
    listeners.get('push')?.({
      data: {
        json: () => ({
          title: 'Valid',
          body: 'Body',
          iconUrl: 'https://cdn.example.com/icons/alert.png',
          badgeUrl: '/app/icons/badge-72.png?v=2',
        }),
        text: () => '',
      },
      waitUntil: (p: Promise<unknown>) => validWaits.push(p),
    });
    await Promise.all(validWaits);
    expect(showNotification.mock.calls.at(-1)?.[1]).toMatchObject({
      icon: 'https://cdn.example.com/icons/alert.png',
      badge: '/app/icons/badge-72.png?v=2',
    });
    detachSafeDefaults();

    // Unsafe defaultIcon/defaultBadge (SVG or root HTML '/') are rejected to undefined
    const detachBadDefaults = attachWebPushHandlers(swSelf, {
      defaultIcon: '/icons/brand.svg',
      defaultBadge: '/',
      indexedDB: null,
    });
    const badDefaultWaits: Promise<unknown>[] = [];
    listeners.get('push')?.({
      data: {
        json: () => ({ title: 'NoFallback', body: 'Body', iconUrl: '/icons/x.sv%67', badgeUrl: '/?v=1' }),
        text: () => '',
      },
      waitUntil: (p: Promise<unknown>) => badDefaultWaits.push(p),
    });
    await Promise.all(badDefaultWaits);
    const opts = showNotification.mock.calls.at(-1)?.[1] as { icon?: string; badge?: string };
    expect(opts.icon).toBeUndefined();
    expect(opts.badge).toBeUndefined();
    detachBadDefaults();
  });

  it('templates/sw.js sanitizeAssetUrl rejects SVG, percent-encoded SVG, root HTML, traversal, and preserves valid raster URLs', async () => {
    const rootHarness = createSwTemplateHarness('https://app.example.com/');

    for (const [input, expected] of VALID_RASTER_CASES) {
      const opts = await rootHarness.dispatchPush({
        title: 'Valid',
        body: 'Body',
        iconUrl: input,
        badgeUrl: input,
      });
      expect(opts.icon, `sw.js valid icon: ${input}`).toBe(expected);
      expect(opts.badge, `sw.js valid badge: ${input}`).toBe(expected);
    }

    for (const bad of ALL_REJECTED_CASES) {
      const opts = await rootHarness.dispatchPush({
        title: 'Blocked',
        body: 'Body',
        iconUrl: bad,
        badgeUrl: bad,
      });
      expect(opts.icon, `sw.js rejected icon: ${JSON.stringify(bad)}`).toBe('/icons/icon-192.png');
      expect(opts.badge, `sw.js rejected badge: ${JSON.stringify(bad)}`).toBe('/icons/badge-72.png');
    }

    // Subpath SW falls back to scoped PNG defaults
    const subpathHarness = createSwTemplateHarness('https://app.example.com/portal/');
    const subpathOpts = await subpathHarness.dispatchPush({
      title: 'Subpath',
      body: 'Body',
      iconUrl: '/portal/logo.sv%67',
      badgeUrl: 'https://cdn.example.com/?a=1',
    });
    expect(subpathOpts.icon).toBe('/portal/icons/icon-192.png');
    expect(subpathOpts.badge).toBe('/portal/icons/badge-72.png');
  });

  it('templates/firebase-messaging-sw.js sanitizeIconUrl enforces identical raster asset guard parity', async () => {
    const fcmHarness = createFcmTemplateHarness('https://app.example.com/');

    for (const [input, expected] of VALID_RASTER_CASES) {
      const opts = await fcmHarness.dispatchBackground({
        notification: { title: 'Valid', body: 'Body', icon: input, badge: input },
        data: { clickPath: '/orders/1' },
      });
      expect(opts.icon, `fcm sw valid icon: ${input}`).toBe(expected);
      expect(opts.badge, `fcm sw valid badge: ${input}`).toBe(expected);
    }

    for (const bad of ALL_REJECTED_CASES) {
      const opts = await fcmHarness.dispatchBackground({
        notification: { title: 'Blocked', body: 'Body', icon: bad, badge: bad },
        data: { clickPath: '/orders/1' },
      });
      expect(opts.icon, `fcm sw rejected icon: ${JSON.stringify(bad)}`).toBe('/icons/icon-192.png');
      expect(opts.badge, `fcm sw rejected badge: ${JSON.stringify(bad)}`).toBe('/icons/badge-72.png');
    }
  });

  it('validateSafePushHttpsUrl rejects empty userinfo, port :0, trailing colon, non-hierarchical URLs, and bogus hostnames', () => {
    expect(validateSafePushHttpsUrl('https://cdn.example.com/icons/ok.png')).toBe(
      'https://cdn.example.com/icons/ok.png',
    );
    expect(validateSafePushHttpsUrl('https://cdn.example.com:8443/api')).toBe(
      'https://cdn.example.com:8443/api',
    );
    expect(validateSafePushHttpsUrl('http://localhost:3000/api')).toBe(
      'http://localhost:3000/api',
    );
    expect(validateSafePushHttpsUrl('http://127.0.0.1:8080/api')).toBe(
      'http://127.0.0.1:8080/api',
    );
    expect(validateSafePushHttpsUrl('http://[::1]:3000/api')).toBe('http://[::1]:3000/api');

    for (const bad of [
      'https://@cdn.example.com/x.png',
      'https://:@cdn.example.com/x.png',
      'https://cdn.example.com:0/x.png',
      'https://cdn.example.com:00/x.png',
      'https://cdn.example.com:/x.png',
      'http://[::1]:0/x.png',
      'http://[::1]:/x.png',
      'https://./x.png',
      'https://../x.png',
      'https://.example.com/x.png',
      'https://cdn..example.com/x.png',
      'https://cdn.example.com./x.png',
      'https://bad!host.example.com/x.png',
      'https://bad_host.example.com/x.png',
      'https://-bad.example.com/x.png',
      'https://bad-.example.com/x.png',
      'https:cdn.example.com/icons/x.png',
      'https:/cdn.example.com/icons/x.png',
      'http:localhost:3000/icons/x.png',
    ]) {
      expect(validateSafePushHttpsUrl(bad), `expected rejected: ${bad}`).toBeUndefined();
    }

    // validateStrictHttpsPushEndpoint enforces identical authority/hostname rules and strictly requires https:
    expect(validateStrictHttpsPushEndpoint('https://fcm.googleapis.com/fcm/send/sub-1')).toBe(
      'https://fcm.googleapis.com/fcm/send/sub-1',
    );
    for (const badEndpoint of [
      'http://localhost:3000/fcm/send/sub-1',
      'https://fcm.googleapis.com:0/fcm/send/sub-1',
      'https://fcm.googleapis.com:/fcm/send/sub-1',
      'https://@fcm.googleapis.com/fcm/send/sub-1',
      'https://./fcm/send/sub-1',
      'https://bad!host.example.com/fcm/send/sub-1',
      'https:fcm.googleapis.com/fcm/send/sub-1',
    ]) {
      expect(
        validateStrictHttpsPushEndpoint(badEndpoint),
        `expected endpoint rejected: ${badEndpoint}`,
      ).toBeUndefined();
    }
  });

  it('copyable SW templates return undefined when both raw URL and fallback are unsafe', () => {
    const swHarness = createSwTemplateHarness('https://app.example.com/');
    const fcmHarness = createFcmTemplateHarness('https://app.example.com/');
    const unsafeFallbacks = ['/evil.svg', '/icons/logo.svg.', 'javascript:alert(1)', '/'];

    for (const badFallback of unsafeFallbacks) {
      expect(
        swHarness.sanitizeAssetUrl('/icons/logo.svg', badFallback),
        `sw.js unsafe fallback ${badFallback}`,
      ).toBeUndefined();
      expect(
        swHarness.sanitizeAssetUrl('javascript:alert(1)', badFallback),
        `sw.js unsafe raw+fallback ${badFallback}`,
      ).toBeUndefined();
      expect(
        fcmHarness.sanitizeIconUrl('/icons/logo.svg', badFallback),
        `fcm sw unsafe fallback ${badFallback}`,
      ).toBeUndefined();
      expect(
        fcmHarness.sanitizeIconUrl('javascript:alert(1)', badFallback),
        `fcm sw unsafe raw+fallback ${badFallback}`,
      ).toBeUndefined();
    }

    expect(swHarness.sanitizeAssetUrl('/icons/ok.png', '/evil.svg')).toBe('/icons/ok.png');
    expect(swHarness.sanitizeAssetUrl('/icons/bad.svg', '/icons/ok.png')).toBe('/icons/ok.png');
    expect(fcmHarness.sanitizeIconUrl('/icons/ok.png', '/evil.svg')).toBe('/icons/ok.png');
    expect(fcmHarness.sanitizeIconUrl('/icons/bad.svg', '/icons/ok.png')).toBe('/icons/ok.png');
  });

  it('copyable SW templates omit icon and badge keys from showNotification when fallbacks are unsafe', async () => {
    const nodeRequire = createRequire(import.meta.url);
    const swUnsafeSource = readFileSync(nodeRequire.resolve('../../templates/sw.js'), 'utf8')
      .replace('icons/icon-192.png', 'icons/icon-192.svg')
      .replace('icons/badge-72.png', 'icons/badge-72.svg');
    const swListeners = new Map<string, (e: unknown) => void>();
    const swShowNotification = vi.fn(async () => undefined);
    // eslint-disable-next-line sonarjs/code-eval -- testing template fallback omission in isolated VM sandbox
    vm.runInNewContext(swUnsafeSource, {
      self: {
        location: { origin: 'https://app.example.com' },
        addEventListener: (type: string, fn: (e: unknown) => void) => swListeners.set(type, fn),
        registration: { scope: 'https://app.example.com/', showNotification: swShowNotification },
        clients: { matchAll: async () => [], openWindow: vi.fn(async () => null) },
      },
      navigator: {},
      URL,
      indexedDB: undefined,
      fetch: vi.fn(async () => new Response('', { status: 200 })),
      atob: globalThis.atob,
      Uint8Array,
      setTimeout,
      clearTimeout,
      AbortSignal,
    });
    const swWaits: Promise<unknown>[] = [];
    swListeners.get('push')?.({
      data: {
        json: () => ({ title: 'Omit', body: 'Body', iconUrl: '/evil.svg', badgeUrl: '/' }),
        text: () => '',
      },
      waitUntil: (p: Promise<unknown>) => swWaits.push(p),
    });
    await Promise.all(swWaits);
    const swOpts = swShowNotification.mock.calls.at(-1)?.[1] as Record<string, unknown>;
    expect(swOpts).not.toHaveProperty('icon');
    expect(swOpts).not.toHaveProperty('badge');

    const fcmUnsafeSource = readFileSync(
      nodeRequire.resolve('../../templates/firebase-messaging-sw.js'),
      'utf8',
    )
      .replace('icons/icon-192.png', 'icons/icon-192.svg')
      .replace('icons/badge-72.png', 'icons/badge-72.svg');
    const fcmShowNotification = vi.fn(async () => undefined);
    let fcmBgHandler: ((payload: Record<string, unknown>) => Promise<unknown>) | null = null;
    // eslint-disable-next-line sonarjs/code-eval -- testing template fallback omission in isolated VM sandbox
    vm.runInNewContext(fcmUnsafeSource, {
      self: {
        location: { origin: 'https://app.example.com' },
        addEventListener: () => undefined,
        registration: { scope: 'https://app.example.com/', showNotification: fcmShowNotification },
        clients: { matchAll: async () => [], openWindow: vi.fn(async () => null) },
      },
      URL,
      indexedDB: undefined,
      fetch: vi.fn(async () => new Response('', { status: 200 })),
      setTimeout,
      clearTimeout,
      AbortSignal,
      importScripts: () => undefined,
      firebase: {
        initializeApp: () => undefined,
        messaging: () => ({
          onBackgroundMessage: (fn: (payload: Record<string, unknown>) => Promise<unknown>) => {
            fcmBgHandler = fn;
          },
        }),
      },
    });
    await fcmBgHandler!({
      notification: { title: 'Omit', body: 'Body', icon: '/evil.svg', badge: 'javascript:alert(1)' },
      data: { clickPath: '/orders/1' },
    });
    const fcmOpts = fcmShowNotification.mock.calls.at(-1)?.[1] as Record<string, unknown>;
    expect(fcmOpts).not.toHaveProperty('icon');
    expect(fcmOpts).not.toHaveProperty('badge');
  });

  it('sanitizes iconUrl, badgeUrl, and imageUrl before posting ABETA_PUSH_FOREGROUND in attachWebPushHandlers and templates/sw.js', async () => {
    const swPosted: Array<{ type?: string; payload?: Record<string, unknown> }> = [];
    const listeners = new Map<string, (e: unknown) => void>();
    const swSelf: ServiceWorkerScopeLike = {
      location: { origin: 'https://app.example.com' },
      registration: {
        scope: 'https://app.example.com/',
        showNotification: vi.fn(async () => undefined),
      },
      clients: {
        matchAll: vi.fn(async () => [
          {
            url: 'https://app.example.com/inbox',
            focused: true,
            visibilityState: 'visible',
            focus: vi.fn(async () => ({}) as never),
            postMessage: (msg: unknown) =>
              swPosted.push(msg as { type?: string; payload?: Record<string, unknown> }),
          },
        ]),
        openWindow: vi.fn(async () => null),
      },
      addEventListener: (type, fn) => listeners.set(type, fn),
      removeEventListener: (type) => listeners.delete(type),
    };

    const detach = attachWebPushHandlers(swSelf, { indexedDB: null });

    const unsafeWaits: Promise<unknown>[] = [];
    listeners.get('push')?.({
      data: {
        json: () => ({
          title: 'Unsafe FG',
          body: 'Strip unsafe assets',
          click_path: 'https://evil.example/hijack',
          iconUrl: '/icons/evil.svg',
          badgeUrl: 'javascript:alert(1)',
          imageUrl: 'http://cdn.example.com/hero.png',
          actions: [
            {
              action: 'open',
              title: 'Open',
              clickPath: 'javascript:alert(1)',
              click_path: 'https://evil.example/action',
            },
            { action: '__proto__', title: 'Pollute', clickPath: '/evil' },
            { action: 'view', title: 'View', clickPath: '/orders/42' },
          ],
        }),
        text: () => '',
      },
      waitUntil: (p: Promise<unknown>) => unsafeWaits.push(p),
    });
    await Promise.all(unsafeWaits);

    const unsafeFgMsg = swPosted.find((m) => m.type === DEFAULT_FOREGROUND_MESSAGE_TYPE);
    expect(unsafeFgMsg?.payload?.title).toBe('Unsafe FG');
    expect(unsafeFgMsg?.payload?.clickPath).toBe('/');
    expect(unsafeFgMsg?.payload).not.toHaveProperty('click_path');
    expect(unsafeFgMsg?.payload).not.toHaveProperty('iconUrl');
    expect(unsafeFgMsg?.payload).not.toHaveProperty('badgeUrl');
    expect(unsafeFgMsg?.payload).not.toHaveProperty('imageUrl');
    expect(unsafeFgMsg?.payload?.actions).toEqual([
      { action: 'open', title: 'Open', clickPath: '/' },
      { action: 'view', title: 'View', clickPath: '/orders/42' },
    ]);

    swPosted.length = 0;
    const onlyBadActionsWaits: Promise<unknown>[] = [];
    listeners.get('push')?.({
      data: {
        json: () => ({
          title: 'Bad Actions Only',
          body: 'Omit empty actions',
          actions: [{ action: '__proto__', title: 'Bad', clickPath: '/x' }],
        }),
        text: () => '',
      },
      waitUntil: (p: Promise<unknown>) => onlyBadActionsWaits.push(p),
    });
    await Promise.all(onlyBadActionsWaits);
    const badActionsFg = swPosted.find((m) => m.type === DEFAULT_FOREGROUND_MESSAGE_TYPE);
    expect(badActionsFg?.payload).not.toHaveProperty('actions');

    swPosted.length = 0;
    const safeWaits: Promise<unknown>[] = [];
    listeners.get('push')?.({
      data: {
        json: () => ({
          title: 'Safe FG',
          body: 'Keep raster assets',
          iconUrl: '/icons/icon-192.png',
          badgeUrl: 'https://cdn.example.com/icons/badge.webp',
          imageUrl: 'https://cdn.example.com/banners/promo.png?w=600',
        }),
        text: () => '',
      },
      waitUntil: (p: Promise<unknown>) => safeWaits.push(p),
    });
    await Promise.all(safeWaits);

    const safeFgMsg = swPosted.find((m) => m.type === DEFAULT_FOREGROUND_MESSAGE_TYPE);
    expect(safeFgMsg?.payload).toMatchObject({
      title: 'Safe FG',
      iconUrl: '/icons/icon-192.png',
      badgeUrl: 'https://cdn.example.com/icons/badge.webp',
      imageUrl: 'https://cdn.example.com/banners/promo.png?w=600',
    });
    detach();

    // Verify identical foreground relay sanitization in templates/sw.js
    const tplPosted: Array<{ type?: string; payload?: Record<string, unknown> }> = [];
    const tplHarness = createSwTemplateHarness('https://app.example.com/', [
      {
        url: 'https://app.example.com/inbox',
        focused: true,
        visibilityState: 'visible',
        postMessage: (msg: unknown) =>
          tplPosted.push(msg as { type?: string; payload?: Record<string, unknown> }),
      },
    ]);

    await tplHarness.dispatchPush({
      title: 'Tpl Unsafe FG',
      body: 'Body',
      click_path: 'https://evil.example/hijack',
      iconUrl: '/icons/evil.svg',
      badgeUrl: 'javascript:alert(1)',
      imageUrl: 'http://cdn.example.com/banner.png',
      actions: [
        {
          action: 'open',
          title: 'Open',
          clickPath: 'javascript:alert(1)',
          click_path: 'https://evil.example/act',
        },
        { action: 'constructor', title: 'Pollute', clickPath: '/evil' },
        { action: 'details', title: 'Details', clickPath: '/orders/99' },
      ],
    });
    const tplUnsafeFg = tplPosted.find((m) => m.type === DEFAULT_FOREGROUND_MESSAGE_TYPE);
    expect(tplUnsafeFg?.payload?.title).toBe('Tpl Unsafe FG');
    expect(tplUnsafeFg?.payload?.clickPath).toBe('/');
    expect(tplUnsafeFg?.payload).not.toHaveProperty('click_path');
    expect(tplUnsafeFg?.payload).not.toHaveProperty('iconUrl');
    expect(tplUnsafeFg?.payload).not.toHaveProperty('badgeUrl');
    expect(tplUnsafeFg?.payload).not.toHaveProperty('imageUrl');
    expect(tplUnsafeFg?.payload?.actions).toEqual([
      { action: 'open', title: 'Open', clickPath: '/' },
      { action: 'details', title: 'Details', clickPath: '/orders/99' },
    ]);

    tplPosted.length = 0;
    await tplHarness.dispatchPush({
      title: 'Tpl Safe FG',
      body: 'Body',
      iconUrl: '/icons/icon-192.png',
      badgeUrl: 'https://cdn.example.com/icons/badge.webp',
      imageUrl: 'https://cdn.example.com/banners/hero.webp?v=1',
    });
    const tplSafeFg = tplPosted.find((m) => m.type === DEFAULT_FOREGROUND_MESSAGE_TYPE);
    expect(tplSafeFg?.payload).toMatchObject({
      title: 'Tpl Safe FG',
      iconUrl: '/icons/icon-192.png',
      badgeUrl: 'https://cdn.example.com/icons/badge.webp',
      imageUrl: 'https://cdn.example.com/banners/hero.webp?v=1',
    });
  });

  it('FcmPushAdapter.onForegroundMessage strips unsafe iconUrl/badgeUrl/imageUrl and sanitizes clickPath while preserving safe values', () => {
    let capturedCb:
      | ((raw: {
          notification?: { title?: string; body?: string; icon?: string; badge?: string; image?: string };
          data?: Record<string, string>;
          fcmOptions?: { link?: string };
        }) => void)
      | null = null;
    const fcm = new FcmPushAdapter({
      messaging: {},
      messagingSdk: {
        getToken: vi.fn(async () => 'fcm-token'),
        onMessage: (_m, cb) => {
          capturedCb = cb;
          return () => {
            capturedCb = null;
          };
        },
      },
      serviceWorkerUrl: '/admin/firebase-messaging-sw.js',
    });

    const received: PushPayload[] = [];
    const off = fcm.onForegroundMessage((payload) => received.push(payload));

    capturedCb?.({
      notification: {
        title: 'Unsafe FCM',
        body: 'Blocked assets',
        icon: '/icons/evil.svg.',
        badge: 'javascript:alert(1)',
        image: 'http://cdn.example.com/banner.png',
      },
      data: {
        clickPath: 'javascript:alert(1)',
        iconUrl: '/icons/logo.svg%3ba=1%2fb.png',
        badgeUrl: '/',
        imageUrl: 'https:cdn.example.com/icons/../secret.png?x=://a/b.png',
      },
    });
    expect(received[0]?.title).toBe('Unsafe FCM');
    expect(received[0]).not.toHaveProperty('clickPath');
    expect(received[0]).not.toHaveProperty('iconUrl');
    expect(received[0]).not.toHaveProperty('badgeUrl');
    expect(received[0]).not.toHaveProperty('imageUrl');

    // Cross-origin link and out-of-scope relative path are rejected/omitted on /admin/ adapter
    capturedCb?.({
      notification: { title: 'CrossOrigin FCM', body: 'Body' },
      fcmOptions: { link: 'https://evil.com/phish' },
    });
    expect(received[1]).not.toHaveProperty('clickPath');

    capturedCb?.({
      notification: { title: 'OutOfScope FCM', body: 'Body' },
      data: { click_path: '/orders/9' },
    });
    expect(received[2]).not.toHaveProperty('clickPath');

    capturedCb?.({
      notification: {
        title: 'Safe FCM',
        body: 'Allowed assets',
        icon: '/icons/icon-192.png',
        badge: 'https://cdn.example.com/icons/badge.webp',
        image: 'https://cdn.example.com/banners/hero.png?w=600',
      },
      data: { clickPath: '/admin/orders/42?tab=items' },
    });
    expect(received[3]).toMatchObject({
      title: 'Safe FCM',
      clickPath: '/admin/orders/42?tab=items',
      iconUrl: '/icons/icon-192.png',
      badgeUrl: 'https://cdn.example.com/icons/badge.webp',
      imageUrl: 'https://cdn.example.com/banners/hero.png?w=600',
    });
    off();
  });

  it('parsePushPayload and attachWebPushHandlers normalize both flat W3C JSON and FCM HTTP v1 envelopes without falling back to raw JSON text', async () => {
    const fcmEnvelope = {
      notification: {
        title: 'Deal Approved',
        body: 'Your featured offer is live',
        icon: '/icons/offer-192.png',
        badge: '/icons/offer-72.png',
        image: 'https://cdn.example.com/deals/hero.webp',
        tag: 'deal-42',
      },
      data: {
        clickPath: '/deals/42',
        notificationId: 'ntf_fcm_42',
        category: 'deals',
        receiptToken: 'rcpt_tok_42',
        badgeCount: '5',
      },
      fcmOptions: {
        link: 'https://app.example.com/deals/42-fallback',
      },
    };

    const parsedFcm = parsePushPayload(
      {
        data: {
          json: () => fcmEnvelope,
          text: () => JSON.stringify(fcmEnvelope),
        },
        waitUntil: () => undefined,
      },
      { origin: 'https://app.example.com', scopePath: '/' },
    );

    expect(parsedFcm).toMatchObject({
      title: 'Deal Approved',
      body: 'Your featured offer is live',
      iconUrl: '/icons/offer-192.png',
      badgeUrl: '/icons/offer-72.png',
      imageUrl: 'https://cdn.example.com/deals/hero.webp',
      tag: 'deal-42',
      clickPath: '/deals/42',
      notificationId: 'ntf_fcm_42',
      category: 'deals',
      receiptToken: 'rcpt_tok_42',
      badgeCount: 5,
    });

    // fcmOptions.link is used when data.clickPath is absent and validated against origin/scope
    const linkOnlyEnvelope = {
      notification: { title: 'Link Fallback', body: 'Open via fcmOptions' },
      data: { notificationId: 'ntf_link_1', badgeCount: '0' },
      fcmOptions: { link: 'https://app.example.com/inbox/9?tab=new' },
    };
    const parsedLinkOnly = parsePushPayload(
      {
        data: { json: () => linkOnlyEnvelope, text: () => JSON.stringify(linkOnlyEnvelope) },
        waitUntil: () => undefined,
      },
      { origin: 'https://app.example.com', scopePath: '/' },
    );
    expect(parsedLinkOnly.clickPath).toBe('/inbox/9?tab=new');
    expect(parsedLinkOnly.badgeCount).toBe(0);

    // Unsafe asset URLs & open redirects inside FCM envelopes are stripped fail-closed
    const unsafeFcmEnvelope = {
      notification: {
        title: 'Unsafe FCM Envelope',
        body: 'Sanitize me',
        icon: '/icons/evil.svg',
        badge: 'javascript:alert(1)',
        image: 'http://cdn.example.com/unsafe.png',
      },
      data: {
        clickPath: 'https://evil.example/phish',
        badgeCount: 'not-a-number',
      },
      fcmOptions: { link: '//evil.example/hijack' },
    };
    const parsedUnsafe = parsePushPayload(
      {
        data: { json: () => unsafeFcmEnvelope, text: () => JSON.stringify(unsafeFcmEnvelope) },
        waitUntil: () => undefined,
      },
      { origin: 'https://app.example.com', scopePath: '/' },
    );
    expect(parsedUnsafe.title).toBe('Unsafe FCM Envelope');
    expect(parsedUnsafe.body).toBe('Sanitize me');
    expect(parsedUnsafe).not.toHaveProperty('iconUrl');
    expect(parsedUnsafe).not.toHaveProperty('badgeUrl');
    expect(parsedUnsafe).not.toHaveProperty('imageUrl');
    expect(parsedUnsafe).not.toHaveProperty('clickPath');
    expect(parsedUnsafe).not.toHaveProperty('badgeCount');

    // Data-only FCM envelope and plain-text non-JSON fallback both work cleanly
    const dataOnly = parsePushPayload({
      data: {
        json: () => ({ data: { title: 'Silent Data', body: 'Updated', clickPath: '/sync' } }),
        text: () => '{"data":{}}',
      },
      waitUntil: () => undefined,
    });
    expect(dataOnly).toMatchObject({ title: 'Silent Data', body: 'Updated', clickPath: '/sync' });

    const plainText = parsePushPayload({
      data: {
        json: () => {
          throw new SyntaxError('not json');
        },
        text: () => 'Plain text alert',
      },
      waitUntil: () => undefined,
    });
    expect(plainText).toEqual({ title: 'Notification', body: 'Plain text alert' });

    // End-to-end attachWebPushHandlers + templates/sw.js with FCM HTTP v1 envelope
    const listeners = new Map<string, (e: unknown) => void>();
    const showNotification = vi.fn(async () => undefined);
    const posted: Array<{ type?: string; payload?: Record<string, unknown> }> = [];
    const swSelf: ServiceWorkerScopeLike = {
      location: { origin: 'https://app.example.com' },
      registration: { scope: 'https://app.example.com/', showNotification },
      clients: {
        matchAll: vi.fn(async () => [
          {
            url: 'https://app.example.com/deals',
            focused: true,
            visibilityState: 'visible',
            focus: vi.fn(async () => ({}) as never),
            postMessage: (msg: unknown) =>
              posted.push(msg as { type?: string; payload?: Record<string, unknown> }),
          },
        ]),
        openWindow: vi.fn(async () => null),
      },
      addEventListener: (type, fn) => listeners.set(type, fn),
      removeEventListener: (type) => listeners.delete(type),
    };
    const detach = attachWebPushHandlers(swSelf, { indexedDB: null });
    const waits: Promise<unknown>[] = [];
    listeners.get('push')?.({
      data: { json: () => fcmEnvelope, text: () => JSON.stringify(fcmEnvelope) },
      waitUntil: (p: Promise<unknown>) => waits.push(p),
    });
    await Promise.all(waits);
    detach();

    expect(showNotification).toHaveBeenCalledWith(
      'Deal Approved',
      expect.objectContaining({
        body: 'Your featured offer is live',
        icon: '/icons/offer-192.png',
        badge: '/icons/offer-72.png',
        image: 'https://cdn.example.com/deals/hero.webp',
        tag: 'deal-42',
        data: expect.objectContaining({
          clickPath: '/deals/42',
          eventId: 'ntf_fcm_42',
          category: 'deals',
        }),
      }),
    );
    const fgMsg = posted.find((m) => m.type === DEFAULT_FOREGROUND_MESSAGE_TYPE);
    expect(fgMsg?.payload).toMatchObject({
      title: 'Deal Approved',
      body: 'Your featured offer is live',
      clickPath: '/deals/42',
      badgeCount: 5,
      receiptToken: 'rcpt_tok_42',
    });

    // Verify templates/sw.js parity with FCM HTTP v1 envelope
    const tplHarness = createSwTemplateHarness('https://app.example.com/');
    const tplOpts = (await tplHarness.dispatchPush(fcmEnvelope)) as Record<string, unknown>;
    expect(tplHarness.showNotification.mock.calls.at(-1)?.[0]).toBe('Deal Approved');
    expect(tplOpts).toMatchObject({
      body: 'Your featured offer is live',
      icon: '/icons/offer-192.png',
      badge: '/icons/offer-72.png',
      image: 'https://cdn.example.com/deals/hero.webp',
      tag: 'deal-42',
      data: expect.objectContaining({
        clickPath: '/deals/42',
        eventId: 'ntf_fcm_42',
        category: 'deals',
      }),
    });

    // Cross-repo parity with go-app-kit#89 webpush.notification + webpush.fcm_options.link + data.v="1"
    const goAppKitWebPushEnvelope = {
      notification: { title: 'Generic Title', body: 'Generic Body', image: '' },
      webpush: {
        notification: {
          title: 'Order Dispatched',
          body: 'Your order is on the way.',
          icon: 'https://cdn.example.com/icon-192.png',
          badge: '/icons/badge-72.png',
          image: 'https://cdn.example.com/order-hero.png',
          tag: '  ord-1  ',
        },
        fcm_options: { link: '/orders/ord-1' },
      },
      data: {
        v: '1',
        notificationId: ' n-fcm-1 ',
        category: 'system',
        priority: 'HIGH',
        receiptToken: 'rcpt-1',
        badgeCount: '5',
      },
    };
    const parsedGoAppKit = parsePushPayload(
      {
        data: { json: () => goAppKitWebPushEnvelope, text: () => JSON.stringify(goAppKitWebPushEnvelope) },
        waitUntil: () => undefined,
      },
      { origin: 'https://app.example.com', scopePath: '/' },
    );
    expect(parsedGoAppKit).toMatchObject({
      v: 1,
      title: 'Order Dispatched',
      body: 'Your order is on the way.',
      iconUrl: 'https://cdn.example.com/icon-192.png',
      badgeUrl: '/icons/badge-72.png',
      imageUrl: 'https://cdn.example.com/order-hero.png',
      tag: 'ord-1',
      clickPath: '/orders/ord-1',
      notificationId: 'n-fcm-1',
      category: 'system',
      priority: 'HIGH',
      receiptToken: 'rcpt-1',
      badgeCount: 5,
    });

    // Parity in templates/sw.js and templates/firebase-messaging-sw.js
    const tplGoOpts = (await tplHarness.dispatchPush(goAppKitWebPushEnvelope)) as Record<string, unknown>;
    expect(tplHarness.showNotification.mock.calls.at(-1)?.[0]).toBe('Order Dispatched');
    expect(tplGoOpts).toMatchObject({
      body: 'Your order is on the way.',
      icon: 'https://cdn.example.com/icon-192.png',
      badge: '/icons/badge-72.png',
      image: 'https://cdn.example.com/order-hero.png',
      tag: 'ord-1',
      data: expect.objectContaining({ clickPath: '/orders/ord-1', eventId: 'n-fcm-1' }),
    });
    const fcmHarness = createFcmTemplateHarness('https://app.example.com/');
    const fcmGoOpts = (await fcmHarness.dispatchBackground(goAppKitWebPushEnvelope)) as Record<
      string,
      unknown
    >;
    expect(fcmGoOpts).toMatchObject({
      body: 'Your order is on the way.',
      icon: 'https://cdn.example.com/icon-192.png',
      badge: '/icons/badge-72.png',
      image: 'https://cdn.example.com/order-hero.png',
      tag: 'ord-1',
      data: expect.objectContaining({ clickPath: '/orders/ord-1', eventId: 'n-fcm-1' }),
    });

    // Standalone parsePushPayload fail-closed sanitization of actions, defaultClickPath, blank titles, and body-only flat JSON
    const hostileStandalone = parsePushPayload(
      {
        data: {
          json: () => ({
            notification: { title: '   ', body: 'Fallback title check' },
            data: {
              title: 'Recovered Title',
              actions: JSON.stringify([
                { action: '__proto__', title: 'Pollute', clickPath: '/evil' },
                { action: 'open', title: 'Open', clickPath: 'javascript:alert(1)' },
                { action: 'view', title: 'View', clickPath: '/orders/7' },
                { action: 'extra', title: 'Capped', clickPath: '/orders/8' },
              ]),
            },
          }),
          text: () => '',
        },
        waitUntil: () => undefined,
      },
      { origin: 'https://app.example.com', defaultClickPath: 'javascript:alert(1)', scopePath: '/' },
    );
    expect(hostileStandalone.title).toBe('Recovered Title');
    expect(hostileStandalone).not.toHaveProperty('clickPath');
    expect(hostileStandalone.actions).toEqual([
      { action: 'open', title: 'Open' },
      { action: 'view', title: 'View', clickPath: '/orders/7' },
    ]);

    const bodyOnlyFlat = parsePushPayload({
      data: {
        json: () => ({ body: 'Body-only alert', notificationId: 'n-body-1' }),
        text: () => '{"body":"Body-only alert","notificationId":"n-body-1"}',
      },
      waitUntil: () => undefined,
    });
    expect(bodyOnlyFlat).toMatchObject({
      title: 'Notification',
      body: 'Body-only alert',
      notificationId: 'n-body-1',
    });
  });
});
