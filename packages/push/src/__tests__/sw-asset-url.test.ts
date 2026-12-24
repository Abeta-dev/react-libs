import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { attachWebPushHandlers, type ServiceWorkerScopeLike } from '../sw/index';
import { sanitizeNotificationAssetUrl } from '../sw/scope-security';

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
  ['https://cdn.example.com/icons/photo.jpeg#hero', 'https://cdn.example.com/icons/photo.jpeg#hero'],
  ['https://cdn.example.com/assets/avatar/12345', 'https://cdn.example.com/assets/avatar/12345'],
  ['http://localhost:3000/icons/dev-192.png', 'http://localhost:3000/icons/dev-192.png'],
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

function createSwTemplateHarness(scope = 'https://app.example.com/') {
  const nodeRequire = createRequire(import.meta.url);
  const swTplSource = readFileSync(nodeRequire.resolve('../../templates/sw.js'), 'utf8');
  const listeners = new Map<string, (e: unknown) => void>();
  const showNotification = vi.fn(async () => undefined);

  // eslint-disable-next-line sonarjs/code-eval -- executing local repository SW template in isolated VM sandbox for unit testing
  vm.runInNewContext(swTplSource, {
    self: {
      location: { origin: 'https://app.example.com' },
      addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
      registration: { scope, showNotification },
      clients: {
        matchAll: async () => [],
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
  });

  return {
    showNotification,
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

  // eslint-disable-next-line sonarjs/code-eval -- executing local repository SW template in isolated VM sandbox for unit testing
  vm.runInNewContext(fcmSource, {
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
  });

  return {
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
});
