import * as React from 'react';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import * as vm from 'node:vm';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import axe from 'axe-core';
import { AuthClient } from '../../../auth/src/core/auth-client';
import type { AuthClientAdapter } from '../../../auth/src/types/client';
import {
  PushClient,
  MockPushAdapter,
  VapidPushAdapter,
  createBffPushTransport,
  getWebPushSupport,
  urlBase64ToUint8Array,
  sanitizePushUrl,
  clearPushDeviceMeta,
  persistPushDeviceMeta,
  readPushDeviceMeta,
  type PushBackendTransport,
  type PushClientLike,
  type PushConfig,
  type PushPreferences,
  type NotificationInboxItem,
} from '../index';
import { FcmPushAdapter } from '../fcm/index';
import {
  ensureScopedSwRegistration,
  inferSwScope,
  normalizeRegistrationScope,
  normalizeScopeHref,
  requestNotificationPermissionOrThrow,
} from '../sw-registration';
import { normalizePushApiBaseUrl } from '../idb-meta';
import {
  DEFAULT_FOREGROUND_MESSAGE_TYPE,
  DEFAULT_RECEIPT_MESSAGE_TYPE,
  DEFAULT_SUBSCRIPTION_ROTATED_MESSAGE_TYPE,
  attachWebPushHandlers,
  type ServiceWorkerScopeLike,
} from '../sw/index';
import {
  hasExactOrigin,
  isApiBaseUrlPermitted,
  isClientWithinScope,
  validateStrictHttpsPushEndpoint,
} from '../sw/scope-security';
import { isMatchingServiceWorkerScope } from '../client-helpers';
import {
  MAX_SSE_BUFFER_LENGTH,
  startAuthenticatedSseStream,
} from '../react/sse-stream';
import {
  PushProvider,
  PushPermissionBanner,
  NotificationPreferencesCard,
  NotificationBellInbox,
  useForegroundPush,
  useNotificationInbox,
  usePushClient,
  useWebPush,
  type PushClientLike as ReactPushClientLike,
} from '../react/index';

function createMemoryTransport(): {
  transport: PushBackendTransport;
  prefs: PushPreferences;
  items: NotificationInboxItem[];
  revoked: string[];
  receipts: Array<{ event_id: string; status: string }>;
} {
  const config: PushConfig = {
    vapid_public_key: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
    web_push_enabled: true,
    fcm_enabled: false,
    inbox_sse_url: '/api/v1/notifications/stream',
    supported_transports: ['web_vapid'],
    categories: ['orders', 'payments', 'security', 'messages', 'promotions'],
  };

  let prefs: PushPreferences = {
    tenant_id: 'abeta-fresh',
    user_id: 'u-1',
    enabled: true,
    timezone: 'Asia/Kolkata',
    quiet_hours_enabled: false,
    quiet_hours_start: 22,
    quiet_hours_end: 8,
    categories: {
      orders: true,
      payments: true,
      security: true,
      messages: true,
      promotions: false,
    },
    updated_at: new Date().toISOString(),
  };

  const items: NotificationInboxItem[] = [
    {
      id: 'ntf_1',
      event_id: 'evt_1',
      tenant_id: 'abeta-fresh',
      user_id: 'u-1',
      category: 'orders',
      priority: 'HIGH',
      title: 'Order #104 Out for Delivery',
      body: 'Your groceries will arrive in 6 minutes.',
      click_path: '/orders/104',
      read: false,
      created_at: new Date().toISOString(),
    },
  ];
  const revoked: string[] = [];
  const receipts: Array<{ event_id: string; status: string }> = [];

  const transport: PushBackendTransport = {
    getConfig: async () => config,
    registerDevice: async (reg) => ({
      device_id: reg.device_id,
      tenant_id: 'abeta-fresh',
      user_id: 'u-1',
      platform: reg.platform,
      transport: reg.transport,
      active: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      last_seen_at: new Date().toISOString(),
    }),
    revokeDevice: async (id) => {
      revoked.push(id);
    },
    listDevices: async () => [],
    getPreferences: async () => prefs,
    updatePreferences: async (patch) => {
      prefs = {
        ...prefs,
        ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
        ...(patch.timezone !== undefined ? { timezone: patch.timezone } : {}),
        ...(patch.quiet_hours_enabled !== undefined ? { quiet_hours_enabled: patch.quiet_hours_enabled } : {}),
        ...(patch.quiet_hours_start !== undefined ? { quiet_hours_start: patch.quiet_hours_start } : {}),
        ...(patch.quiet_hours_end !== undefined ? { quiet_hours_end: patch.quiet_hours_end } : {}),
        categories: {
          ...prefs.categories,
          ...(patch.categories ?? {}),
          security: true,
        },
        updated_at: new Date().toISOString(),
      };
      return prefs;
    },
    listInbox: async () => ({
      items: items.map((i) => ({ ...i })),
      unread_count: items.filter((i) => !i.read).length,
      total: items.length,
    }),
    markRead: async (input) => {
      let updated = 0;
      for (const item of items) {
        if (!item.read && (input.mark_all || input.ids?.includes(item.id))) {
          item.read = true;
          updated++;
        }
      }
      return {
        updated,
        unread_count: items.filter((i) => !i.read).length,
      };
    },
    recordReceipt: async (r) => {
      receipts.push({ event_id: r.event_id, status: r.status });
    },
  };

  return { transport, prefs, items, revoked, receipts };
}

describe('@abeta.dev/push core utilities', () => {
  it('detects iOS non-standalone Safari vs standalone PWA vs desktop support', () => {
    const iosBrowser = getWebPushSupport({
      isSecureContext: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15',
      standalone: false,
      displayModeStandalone: false,
      hasServiceWorker: true,
      hasPushManager: false,
      hasNotificationApi: false,
    });
    expect(iosBrowser.requiresHomeScreenInstall).toBe(true);
    expect(iosBrowser.permission).toBe('ios-needs-install');
    expect(iosBrowser.platform).toBe('web_ios_pwa');

    const iosPwa = getWebPushSupport({
      isSecureContext: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15',
      standalone: true,
      hasServiceWorker: true,
      hasPushManager: true,
      hasNotificationApi: true,
      notificationPermission: 'default',
    });
    expect(iosPwa.supported).toBe(true);
    expect(iosPwa.platform).toBe('web_ios_pwa');

    const insecure = getWebPushSupport({ isSecureContext: false });
    expect(insecure.supported).toBe(false);
    expect(insecure.permission).toBe('unsupported');
  });

  it('decodes valid base64url VAPID keys and rejects invalid input', () => {
    const bytes = urlBase64ToUint8Array('SGVsbG8');
    expect(bytes.byteLength).toBe(5);
    expect(() => urlBase64ToUint8Array('not valid $$$')).toThrow();
  });

  it('sanitizes push click URLs to block open redirects', () => {
    expect(sanitizePushUrl('/orders/42?tab=track')).toBe('/orders/42?tab=track');
    expect(sanitizePushUrl('https://app.abeta.dev/pay/1', 'https://app.abeta.dev')).toBe('/pay/1');
    expect(sanitizePushUrl('https://evil.example/phish', 'https://app.abeta.dev')).toBe('/');
    expect(sanitizePushUrl('//evil.example/phish')).toBe('/');
    expect(sanitizePushUrl('/..//evil.example/phish')).toBe('/');
    expect(sanitizePushUrl('https://user:pass@app.abeta.dev/pay/1', 'https://app.abeta.dev')).toBe('/');
    expect(sanitizePushUrl('/orders\\evil')).toBe('/');
    expect(sanitizePushUrl('javascript:alert(1)')).toBe('/');
  });

  it('unwraps sdui-bff ginmw.Envelope responses in createBffPushTransport', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const target = String(url);
      if (target.endsWith('/api/v1/push/config')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              vapid_public_key: 'test-key',
              web_push_enabled: true,
              fcm_enabled: false,
              inbox_sse_url: '/api/v1/notifications/stream',
              supported_transports: ['web_vapid'],
              categories: ['orders'],
            },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ success: false, error: 'bad request' }), { status: 400 });
    });

    const bff = createBffPushTransport({
      baseUrl: 'https://bff.abeta.dev/',
      fetchFn: fetchMock,
      tenantId: 'abeta-fresh',
    });
    const cfg = await bff.getConfig();
    expect(cfg.vapid_public_key).toBe('test-key');
    expect(bff.getStreamUrl?.()).toBe('https://bff.abeta.dev/api/v1/notifications/stream');
    await expect(bff.listDevices()).rejects.toThrow('bad request');
  });
});

describe('@abeta.dev/push PushClient, FCM adapter & Service Worker runtime', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('manages subscribe, unsubscribe, and bindAuthLogout automatic revocation', async () => {
    const adapter = new MockPushAdapter();
    const { transport, revoked } = createMemoryTransport();
    const client = new PushClient({ adapter, transport, consentVersion: 'v1.0' });

    await client.init();
    expect(client.getSnapshot().isSubscribed).toBe(false);

    const device = await client.subscribe();
    expect(device?.active).toBe(true);
    expect(client.getSnapshot().status).toBe('subscribed');

    let authListener: ((s: { isAuthenticated?: boolean }) => void) | null = null;
    const unbind = client.bindAuthLogout({
      subscribe(fn) {
        authListener = fn;
        return () => {
          authListener = null;
        };
      },
    });
    authListener?.({ isAuthenticated: true });
    authListener?.({ isAuthenticated: false });

    await waitFor(() => {
      expect(client.getSnapshot().isSubscribed).toBe(false);
    });
    expect(revoked.length).toBeGreaterThanOrEqual(1);
    unbind();
    client.destroy();
  });

  it('supports isolated FcmPushAdapter with injected firebase/messaging functions', async () => {
    const originalNotification = globalThis.Notification;
    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      value: { permission: 'granted', requestPermission: vi.fn(async () => 'granted') },
    });

    const deleteToken = vi.fn(async () => true);
    let capturedMsgCb: ((raw: { notification?: { title?: string; body?: string }; data?: Record<string, string> }) => void) | null = null;
    const fcm = new FcmPushAdapter({
      messaging: {},
      messagingSdk: {
        getToken: vi.fn(async () => 'fcm-web-token-999'),
        deleteToken,
        onMessage: (_m, cb) => {
          capturedMsgCb = cb;
          return () => {
            capturedMsgCb = null;
          };
        },
      },
      vapidKey: 'vapid-test',
    });

    const sub = await fcm.subscribe();
    expect(sub).toEqual({ transport: 'fcm_web', token: 'fcm-web-token-999' });

    const received: string[] = [];
    const off = fcm.onForegroundMessage((p) => received.push(p.title));
    capturedMsgCb?.({ notification: { title: 'FCM Alert', body: 'Hello' }, data: { clickPath: '/orders/9' } });
    expect(received).toEqual(['FCM Alert']);

    await fcm.unsubscribe();
    expect(deleteToken).toHaveBeenCalledTimes(1);
    off();

    Object.defineProperty(globalThis, 'Notification', { configurable: true, value: originalNotification });
  });

  it('restores existing FCM subscription after page reload only when an active PushSubscription exists and permission remains granted', async () => {
    const originalNotification = globalThis.Notification;
    const originalSwDesc = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
    let activePushSub: { endpoint: string } | null = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/sub-1',
    };
    const getSubscription = vi.fn(async () => activePushSub);
    const mockRegistration = {
      scope: '/',
      pushManager: { getSubscription },
    } as unknown as ServiceWorkerRegistration;
    const getRegistration = vi.fn(async () => mockRegistration);
    const register = vi.fn();
    const getToken = vi.fn(async () => 'fcm-restored-token-42');

    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      value: { permission: 'granted', requestPermission: vi.fn() },
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { getRegistration, register },
    });

    try {
      const fcm = new FcmPushAdapter({
        messaging: { app: 'mock' },
        messagingSdk: { getToken },
        vapidKey: 'vapid-reload-key',
        scope: '/',
      });

      // Fresh instance (cachedToken === null) with active PushSubscription: restores token without registering SW
      const existing = await fcm.getExistingSubscription();
      expect(existing).toEqual({ transport: 'fcm_web', token: 'fcm-restored-token-42' });
      expect(getRegistration).toHaveBeenCalledWith('/');
      expect(getSubscription).toHaveBeenCalledTimes(1);
      expect(register).not.toHaveBeenCalled();
      expect(getToken).toHaveBeenCalledWith(
        { app: 'mock' },
        { vapidKey: 'vapid-reload-key', serviceWorkerRegistration: mockRegistration },
      );

      // Subsequent call returns cached token without re-querying SDK while permission stays granted
      const cached = await fcm.getExistingSubscription();
      expect(cached).toEqual({ transport: 'fcm_web', token: 'fcm-restored-token-42' });
      expect(getToken).toHaveBeenCalledTimes(1);

      // Mid-session permission revocation must invalidate cachedToken and return null
      Object.defineProperty(globalThis, 'Notification', {
        configurable: true,
        value: { permission: 'denied', requestPermission: vi.fn() },
      });
      expect(await fcm.getExistingSubscription()).toBeNull();
      expect(getToken).toHaveBeenCalledTimes(1);

      // Opted-out user (permission still granted + SW present, but pushManager.getSubscription() is null)
      // MUST NOT silently call sdk.getToken() and re-subscribe the user
      Object.defineProperty(globalThis, 'Notification', {
        configurable: true,
        value: { permission: 'granted', requestPermission: vi.fn() },
      });
      activePushSub = null;
      const optedOutFcm = new FcmPushAdapter({
        messaging: { app: 'mock' },
        messagingSdk: { getToken },
        vapidKey: 'vapid-reload-key',
        scope: '/',
      });
      expect(await optedOutFcm.getExistingSubscription()).toBeNull();
      expect(getToken).toHaveBeenCalledTimes(1);

      // unsubscribe() must clear cachedToken even if sdk.deleteToken rejects offline
      activePushSub = { endpoint: 'https://fcm.googleapis.com/fcm/send/sub-2' };
      const failingDeleteFcm = new FcmPushAdapter({
        messaging: { app: 'mock' },
        messagingSdk: {
          getToken: vi.fn(async () => 'fcm-offline-token'),
          deleteToken: vi.fn(async () => {
            throw new Error('offline');
          }),
        },
      });
      expect(await failingDeleteFcm.getExistingSubscription()).toEqual({
        transport: 'fcm_web',
        token: 'fcm-offline-token',
      });
      await expect(failingDeleteFcm.unsubscribe()).rejects.toThrow('offline');
      activePushSub = null;
      expect(await failingDeleteFcm.getExistingSubscription()).toBeNull();

      // Fresh instance when permission is 'default' must return null without querying SDK
      Object.defineProperty(globalThis, 'Notification', {
        configurable: true,
        value: { permission: 'default', requestPermission: vi.fn() },
      });
      const fcmDefault = new FcmPushAdapter({
        messaging: {},
        messagingSdk: { getToken },
      });
      expect(await fcmDefault.getExistingSubscription()).toBeNull();
      expect(getToken).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(globalThis, 'Notification', {
        configurable: true,
        value: originalNotification,
      });
      if (originalSwDesc) {
        Object.defineProperty(navigator, 'serviceWorker', originalSwDesc);
      } else {
        Reflect.deleteProperty(navigator, 'serviceWorker');
      }
    }
  });

  it('attaches hardened Service Worker push & notificationclick handlers with open-redirect protection', async () => {
    const listeners = new Map<string, (e: unknown) => void>();
    const showNotification = vi.fn(async () => undefined);
    const postMessage = vi.fn();
    const openWindow = vi.fn(async () => null);
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('', { status: 200 }));

    const swSelf: ServiceWorkerScopeLike = {
      location: { origin: 'https://app.abeta.dev' },
      registration: { showNotification },
      clients: {
        matchAll: vi.fn(async () => [{ url: 'https://app.abeta.dev/home', focus: vi.fn(async () => ({ url: 'https://app.abeta.dev/home', focus: vi.fn(), postMessage })), postMessage }]),
        openWindow,
      },
      addEventListener: (type, fn) => listeners.set(type, fn),
      removeEventListener: (type) => listeners.delete(type),
    };

    const detach = attachWebPushHandlers(swSelf, {
      receiptEndpoint: '/api/v1/push/receipts',
      fetchFn: fetchMock,
    });

    const waitPromises: Promise<unknown>[] = [];
    listeners.get('push')?.({
      data: {
        json: () => ({
          notificationId: 'evt_sw_1',
          title: 'Payment Received',
          body: '₹1,250 settled',
          clickPath: 'https://evil.example/hijack',
        }),
        text: () => '',
      },
      waitUntil: (p: Promise<unknown>) => waitPromises.push(p),
    });
    await Promise.all(waitPromises);

    expect(showNotification).toHaveBeenCalledWith(
      'Payment Received',
      expect.objectContaining({
        body: '₹1,250 settled',
        data: expect.objectContaining({ clickPath: '/' }),
      }),
    );
    // Open window client receives both ABETA_PUSH_FOREGROUND and ABETA_PUSH_RECEIPT (delivered),
    // skipping redundant unauthenticated direct fetch while a tab is open
    expect(postMessage).toHaveBeenCalledTimes(2);
    expect(postMessage).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ type: DEFAULT_FOREGROUND_MESSAGE_TYPE }),
    );
    expect(postMessage).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        type: DEFAULT_RECEIPT_MESSAGE_TYPE,
        receipt: expect.objectContaining({ event_id: 'evt_sw_1', status: 'delivered' }),
      }),
    );
    expect(fetchMock).not.toHaveBeenCalled();

    // Trigger notificationclick -> relays clicked receipt to open window client
    const clickPromises: Promise<unknown>[] = [];
    const close = vi.fn();
    listeners.get('notificationclick')?.({
      notification: { data: { clickPath: '/pay/receipts/1', eventId: 'evt_sw_1' }, close },
      waitUntil: (p: Promise<unknown>) => clickPromises.push(p),
    });
    await Promise.all(clickPromises);
    expect(close).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        type: DEFAULT_RECEIPT_MESSAGE_TYPE,
        receipt: expect.objectContaining({ event_id: 'evt_sw_1', status: 'clicked' }),
      }),
    );

    detach();
    expect(listeners.size).toBe(0);

    // Explicit preferWindowRelay: false still issues direct keepalive fetch even with open window client
    const detachDirect = attachWebPushHandlers(swSelf, {
      receiptEndpoint: '/api/v1/push/receipts',
      preferWindowRelay: false,
      fetchFn: fetchMock,
    });
    const directPromises: Promise<unknown>[] = [];
    listeners.get('push')?.({
      data: {
        json: () => ({ notificationId: 'evt_sw_2', title: 'Direct', body: 'Body' }),
        text: () => '',
      },
      waitUntil: (p: Promise<unknown>) => directPromises.push(p),
    });
    await Promise.all(directPromises);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/push/receipts',
      expect.objectContaining({ keepalive: true }),
    );
    detachDirect();
  });
});

describe('@abeta.dev/push/react accessible UI components', () => {
  it('renders PushPermissionBanner, NotificationPreferencesCard & NotificationBellInbox with 0 axe-core violations', async () => {
    const adapter = new MockPushAdapter();
    const { transport } = createMemoryTransport();
    const client = new PushClient({ adapter, transport });
    const navigated: string[] = [];
    const fgTitles: string[] = [];

    function Harness() {
      const push = useWebPush();
      useForegroundPush((p) => fgTitles.push(p.title));
      return (
        <div>
          <span data-testid="push-status">{push.status}</span>
          <PushPermissionBanner />
          <NotificationBellInbox enableStream={false} onNavigate={(p) => navigated.push(p)} />
          <NotificationPreferencesCard />
        </div>
      );
    }

    const { container } = render(
      <PushProvider client={client}>
        <Harness />
      </PushProvider>,
    );

    // Wait for initial inbox & preferences load
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Notifications \(1 unread\)/i })).toBeInTheDocument();
    });

    // Trigger foreground message listener
    adapter.emitForegroundMessage({ title: 'Live Foreground', body: 'Hello' });
    expect(fgTitles).toEqual(['Live Foreground']);

    // Open bell inbox, click notification, verify sanitized path & mark-read
    fireEvent.click(screen.getByRole('button', { name: /Notifications \(1 unread\)/i }));
    await waitFor(() => {
      expect(screen.getByText('Order #104 Out for Delivery')).toBeInTheDocument();
    });

    // Run axe-core WCAG 2.2 AA audit on all three components simultaneously
    const axeResults = await axe.run(container);
    expect(axeResults.violations).toEqual([]);

    fireEvent.click(screen.getByText('Order #104 Out for Delivery'));
    expect(navigated).toEqual(['/orders/104']);

    // Toggle promotions switch in NotificationPreferencesCard
    const promoSwitch = screen.getByRole('switch', { name: 'Offers & Promotions' });
    expect(promoSwitch).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(promoSwitch);
    await waitFor(() => {
      expect(promoSwitch).toHaveAttribute('aria-checked', 'true');
    });

    // Security switch must remain locked on
    const secSwitch = screen.getByRole('switch', { name: 'Security Alerts' });
    expect(secSwitch).toBeDisabled();
    expect(secSwitch).toHaveAttribute('aria-checked', 'true');

    client.destroy();
  });

  it('commits quiet-hours draft on blur/Enter without per-keystroke PATCH spam and expands switch touch targets', async () => {
    const adapter = new MockPushAdapter();
    const { transport } = createMemoryTransport();
    const updateSpy = vi.spyOn(transport, 'updatePreferences');
    const client = new PushClient({ adapter, transport });

    render(
      <PushProvider client={client}>
        <NotificationPreferencesCard />
      </PushProvider>,
    );

    const quietSwitch = await screen.findByRole('switch', { name: 'Enable quiet hours' });
    const promoSwitch = screen.getByRole('switch', { name: 'Offers & Promotions' });
    expect(quietSwitch.className).toContain('after:-inset-y-2.5');
    expect(promoSwitch.className).toContain('after:-inset-y-2.5');

    // Enable quiet hours -> 1 patch
    fireEvent.click(quietSwitch);
    await waitFor(() => {
      expect(screen.getByLabelText('Start hour (0–23)')).toBeInTheDocument();
    });
    updateSpy.mockClear();

    const startInput = screen.getByLabelText('Start hour (0–23)') as HTMLInputElement;
    // Typing "2" then "23" must NOT fire PATCH on each keystroke
    fireEvent.change(startInput, { target: { value: '2' } });
    fireEvent.change(startInput, { target: { value: '23' } });
    expect(updateSpy).not.toHaveBeenCalled();

    // Blur commits a single PATCH
    fireEvent.blur(startInput);
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledTimes(1);
    });
    expect(updateSpy).toHaveBeenCalledWith({ quiet_hours_start: 23 });

    // Enter commits end hour once; invalid input reverts without firing PATCH
    updateSpy.mockClear();
    const endInput = screen.getByLabelText('End hour (0–23)') as HTMLInputElement;
    fireEvent.change(endInput, { target: { value: '99' } });
    fireEvent.blur(endInput);
    expect(updateSpy).not.toHaveBeenCalled();
    expect(endInput.value).toBe('8');

    fireEvent.change(endInput, { target: { value: '7' } });
    fireEvent.keyDown(endInput, { key: 'Enter' });
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledTimes(1);
    });
    expect(updateSpy).toHaveBeenCalledWith({ quiet_hours_end: 7 });

    client.destroy();
  });

  it('usePopoverFocusTrap skips aria-hidden subtrees and includes contenteditable elements', async () => {
    const { usePopoverFocusTrap } = await import('../react/popover-focus-trap');

    function TrapHarness() {
      const [open, setOpen] = React.useState(false);
      const containerRef = React.useRef<HTMLDivElement>(null);
      const panelRef = React.useRef<HTMLDivElement>(null);
      const triggerRef = React.useRef<HTMLButtonElement>(null);
      usePopoverFocusTrap(open, containerRef, panelRef, triggerRef, () => setOpen(false));

      return (
        <div ref={containerRef}>
          <button ref={triggerRef} type="button" onClick={() => setOpen(true)}>
            Open trap
          </button>
          {open && (
            <div ref={panelRef} role="dialog" tabIndex={-1}>
              <div aria-hidden="true">
                <button type="button">Hidden button</button>
              </div>
              <button type="button">Visible first</button>
              <div contentEditable="true" suppressContentEditableWarning data-testid="editable-note">
                Note
              </div>
            </div>
          )}
        </div>
      );
    }

    render(<TrapHarness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open trap' }));
    const visibleFirst = screen.getByRole('button', { name: 'Visible first' });
    const editable = screen.getByTestId('editable-note');
    // Initial focus skips the aria-hidden button and lands on Visible first
    expect(visibleFirst).toHaveFocus();

    // Shift+Tab from first wraps to contenteditable element
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(editable).toHaveFocus();
  });

  it('supports full i18n labels on PushPermissionBanner, NotificationPreferencesCard & NotificationBellInbox and traps keyboard focus with Escape restoration', async () => {
    const origSecure = Object.getOwnPropertyDescriptor(window, 'isSecureContext');
    const origPushManager = Object.getOwnPropertyDescriptor(window, 'PushManager');
    const origNotification = Object.getOwnPropertyDescriptor(window, 'Notification');
    const origServiceWorker = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');

    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    Object.defineProperty(window, 'PushManager', { value: function PushManager() {}, configurable: true });
    Object.defineProperty(window, 'Notification', {
      value: { permission: 'default', requestPermission: vi.fn(async () => 'granted') },
      configurable: true,
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {},
      configurable: true,
    });

    const adapter = new MockPushAdapter();
    const { transport } = createMemoryTransport();
    const client = new PushClient({ adapter, transport });

    try {
      const { container } = render(
        <PushProvider client={client}>
          <PushPermissionBanner
            labels={{
              title: 'Restez informé',
              description: 'Recevez des alertes instantanées.',
              enable: 'Activer',
              dismiss: 'Plus tard',
            }}
          />
          <NotificationBellInbox
            enableStream={false}
            labels={{
              bellAriaLabel: (n) => `Alertes (${n} non lues)`,
              panelAriaLabel: 'Boîte de notifications',
              heading: 'Alertes',
              markAllRead: 'Tout marquer lu',
              refresh: 'Actualiser',
              close: 'Fermer les alertes',
            }}
          />
          <NotificationPreferencesCard
            labels={{
              heading: 'Préférences',
              description: 'Gérez vos alertes.',
              enableDevice: 'Activer sur cet appareil',
              quietHoursHeading: 'Heures calmes',
              quietHoursToggleAriaLabel: 'Activer les heures calmes',
              quietHoursDescription: (tz) => `Différer la nuit (${tz}).`,
            }}
          />
        </PushProvider>,
      );

      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Alertes (1 non lues)' })).toBeInTheDocument();
        expect(screen.getByText('Restez informé')).toBeInTheDocument();
      });

      expect(screen.getByRole('button', { name: 'Activer' })).toBeInTheDocument();
      expect(screen.getByText('Préférences')).toBeInTheDocument();
      expect(screen.getByRole('switch', { name: 'Activer les heures calmes' })).toBeInTheDocument();

      // Open NotificationBellInbox -> focus enters dialog, Tab cycles inside, Escape closes & restores focus to bell button
      const bellBtn = screen.getByRole('button', { name: 'Alertes (1 non lues)' });
      expect(bellBtn).toHaveAttribute('aria-haspopup', 'dialog');
      bellBtn.focus();
      fireEvent.click(bellBtn);

      const dialog = await screen.findByRole('dialog', { name: 'Boîte de notifications' });
      expect(dialog.contains(document.activeElement)).toBe(true);

      // Run axe-core with dialog open and localized labels
      const axeResults = await axe.run(container);
      expect(axeResults.violations).toEqual([]);

      // Shift+Tab from first focusable wraps to last focusable inside panel
      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
      expect(dialog.contains(document.activeElement)).toBe(true);

      // Header actions have mobile >= 44px touch-friendly min height & horizontal padding
      const markAllBtn = screen.getByRole('button', { name: 'Tout marquer lu' });
      const refreshBtn = screen.getByRole('button', { name: 'Actualiser' });
      expect(markAllBtn.className).toContain('min-h-11');
      expect(markAllBtn.className).toContain('px-2');
      expect(refreshBtn.className).toContain('min-h-11');
      expect(refreshBtn.className).toContain('px-2');
      // aria-live must live on sibling sr-only status region, NOT inside <button>
      expect(bellBtn.querySelector('[aria-live]')).toBeNull();
      const liveStatus = container.querySelector('span[role="status"][aria-live="polite"]');
      expect(liveStatus).not.toBeNull();
      expect(liveStatus?.textContent).toContain('Alertes (1 non lues)');

      // defaultPrevented Escape must NOT dismiss the dialog
      const cancelledEsc = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true });
      cancelledEsc.preventDefault();
      document.dispatchEvent(cancelledEsc);
      expect(screen.getByRole('dialog', { name: 'Boîte de notifications' })).toBeInTheDocument();

      // Escape closes dialog and restores focus back to bell button
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('dialog', { name: 'Boîte de notifications' })).not.toBeInTheDocument();
      expect(bellBtn).toHaveFocus();

      // Re-open and dismiss via outside pointerdown (touch-safe)
      fireEvent.click(bellBtn);
      expect(await screen.findByRole('dialog', { name: 'Boîte de notifications' })).toBeInTheDocument();
      fireEvent.pointerDown(document.body);
      expect(screen.queryByRole('dialog', { name: 'Boîte de notifications' })).not.toBeInTheDocument();
    } finally {
      client.destroy();
      if (origSecure) Object.defineProperty(window, 'isSecureContext', origSecure);
      if (origPushManager) Object.defineProperty(window, 'PushManager', origPushManager);
      else Reflect.deleteProperty(window, 'PushManager');
      if (origNotification) Object.defineProperty(window, 'Notification', origNotification);
      else Reflect.deleteProperty(window, 'Notification');
      if (origServiceWorker) Object.defineProperty(navigator, 'serviceWorker', origServiceWorker);
      else Reflect.deleteProperty(navigator, 'serviceWorker');
    }
  });

  it('catches markRead/markAllRead transport errors cleanly without unhandled rejections and streams authenticated fetch-SSE frames', async () => {
    const adapter = new MockPushAdapter();
    const { transport } = createMemoryTransport();
    transport.markRead = vi.fn(async () => {
      throw new Error('Backend 503 unavailable');
    });
    const client = new PushClient({ adapter, transport });

    const { unmount: unmountErr } = render(
      <PushProvider client={client}>
        <NotificationBellInbox enableStream={false} />
      </PushProvider>,
    );

    const bell = await screen.findByRole('button', { name: /Notifications \(1 unread\)/i });
    fireEvent.click(bell);
    fireEvent.click(await screen.findByRole('button', { name: 'Mark all read' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Backend 503 unavailable');
    // Unread count remains 1 on failed markAllRead
    expect(screen.getByRole('button', { name: /Notifications \(1 unread\)/i })).toBeInTheDocument();
    unmountErr();
    client.destroy();

    // Authenticated fetch-based SSE fallback when custom Authorization & X-Tenant-ID headers are configured
    const receivedHeaders: Array<Record<string, string>> = [];
    const encoder = new TextEncoder();
    let emitSse: ((text: string) => void) | null = null;
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const target = String(url);
      if (target.endsWith('/api/v1/notifications/stream')) {
        receivedHeaders.push((init?.headers ?? {}) as Record<string, string>);
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            emitSse = (text: string) => controller.enqueue(encoder.encode(text));
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }
      if (target.endsWith('/api/v1/notifications?limit=25')) {
        return new Response(
          JSON.stringify({ success: true, data: { items: [], unread_count: 0, total: 0 } }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ success: true, data: {} }), { status: 200 });
    });

    const sseTransport = createBffPushTransport({
      baseUrl: 'https://bff.abeta.dev',
      tenantId: 'tenant-xyz',
      getHeaders: () => ({ Authorization: 'Bearer jwt-token-123' }),
      fetchFn: fetchMock,
    });
    const sseClient = new PushClient({ adapter: new MockPushAdapter(), transport: sseTransport });

    const { unmount } = render(
      <PushProvider client={sseClient} autoInit={false}>
        <NotificationBellInbox enableStream={true} />
      </PushProvider>,
    );

    await waitFor(() => {
      expect(emitSse).not.toBeNull();
    });
    emitSse!(
      'id: 42\nevent: connected\ndata: {"unread_count":2}\n\n' +
        'event: notification\ndata: {"item":{"id":"ntf_sse","event_id":"evt_sse","tenant_id":"t1","user_id":"u1","category":"orders","priority":"HIGH","title":"SSE Live Push","body":"Delivered over auth fetch","read":false,"created_at":"2026-06-01T00:00:00Z"},"unread_count":3}\n\n',
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Notifications \(3 unread\)/i })).toBeInTheDocument();
    });
    expect(receivedHeaders[0]?.['Authorization']).toBe('Bearer jwt-token-123');
    expect(receivedHeaders[0]?.['X-Tenant-ID']).toBe('tenant-xyz');

    fireEvent.click(screen.getByRole('button', { name: /Notifications \(3 unread\)/i }));
    expect(await screen.findByText('SSE Live Push')).toBeInTheDocument();
    expect(screen.getByText('Live')).toBeInTheDocument();
    unmount();
    sseClient.destroy();
  });

  it('reverts quiet-hours draft on failed PATCH, preserves active typing across external refreshes, and serializes concurrent patches', async () => {
    const adapter = new MockPushAdapter();
    const { transport } = createMemoryTransport();
    const initialPrefs = await transport.getPreferences();
    initialPrefs.quiet_hours_enabled = true;
    const callOrder: string[] = [];
    let releaseFirstPatch: (() => void) | null = null;
    let patchIndex = 0;

    transport.updatePreferences = vi.fn(async (patch) => {
      patchIndex += 1;
      const current = patchIndex;
      callOrder.push(`start-${current}`);
      if (current === 1) {
        await new Promise<void>((resolve) => {
          releaseFirstPatch = resolve;
        });
        callOrder.push(`end-${current}`);
        throw new Error('Validation failed');
      }
      callOrder.push(`end-${current}`);
      return {
        ...initialPrefs,
        ...(patch.quiet_hours_start !== undefined ? { quiet_hours_start: patch.quiet_hours_start } : {}),
        categories: { ...initialPrefs.categories, ...(patch.categories ?? {}) },
      };
    });

    const client = new PushClient({ adapter, transport });
    render(
      <PushProvider client={client}>
        <NotificationPreferencesCard />
      </PushProvider>,
    );

    const startInput = (await screen.findByLabelText('Start hour (0–23)')) as HTMLInputElement;
    expect(startInput.className).toContain('min-h-11');
    // Active typing must NOT be overwritten by external preference updates
    fireEvent.focus(startInput);
    fireEvent.change(startInput, { target: { value: '19' } });
    await act(async () => {
      await client.init(); // external polling refresh
    });
    expect(startInput.value).toBe('19');

    // Commit -> triggers failing PATCH #1 and same-tick overlapping category toggle PATCH #2
    act(() => {
      fireEvent.blur(startInput);
      fireEvent.click(screen.getByRole('switch', { name: 'Offers & Promotions' }));
    });
    await waitFor(() => expect(releaseFirstPatch).not.toBeNull());
    releaseFirstPatch?.();

    await waitFor(() => {
      expect(startInput.value).toBe('22'); // reverted cleanly on failed PATCH #1
      expect(callOrder).toEqual(['start-1', 'end-1', 'start-2', 'end-2']);
    });
    client.destroy();
  });

  it('usePopoverFocusTrap rejects tabIndex=-1 & disabled fieldsets, supports summary/plaintext-only/SVG, and honors restoreFocus: false', async () => {
    const { usePopoverFocusTrap } = await import('../react/popover-focus-trap');

    function AdvancedTrapHarness({ restoreFocus }: { restoreFocus: boolean }) {
      const [open, setOpen] = React.useState(false);
      const containerRef = React.useRef<HTMLDivElement>(null);
      const panelRef = React.useRef<HTMLDivElement>(null);
      const triggerRef = React.useRef<HTMLButtonElement>(null);
      usePopoverFocusTrap(open, containerRef, panelRef, triggerRef, () => setOpen(false), {
        restoreFocus,
      });

      return (
        <div ref={containerRef}>
          <button ref={triggerRef} type="button" onClick={() => setOpen(true)}>
            Launch trap
          </button>
          {open && (
            <div ref={panelRef} role="dialog" tabIndex={-1}>
              <button type="button" tabIndex={-1}>
                Programmatic only
              </button>
              <fieldset disabled>
                <button type="button">Disabled fieldset btn</button>
              </fieldset>
              <details>
                <summary data-testid="trap-summary">Details summary</summary>
              </details>
              <div contentEditable="plaintext-only" suppressContentEditableWarning data-testid="trap-ce">
                Plaintext
              </div>
              <svg tabIndex={0} data-testid="trap-svg" width="10" height="10" />
            </div>
          )}
        </div>
      );
    }

    render(<AdvancedTrapHarness restoreFocus={false} />);
    const launchBtn = screen.getByRole('button', { name: 'Launch trap' });
    launchBtn.focus();
    fireEvent.click(launchBtn);

    // Must skip button[tabIndex=-1] and disabled fieldset button, landing on <summary>
    const summaryEl = screen.getByTestId('trap-summary');
    expect(summaryEl).toHaveFocus();

    // Shift+Tab wraps to last element (<svg tabindex="0">) without throwing
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(screen.getByTestId('trap-svg')).toHaveFocus();

    // Escape closes WITHOUT restoring focus to launchBtn when restoreFocus: false
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(launchBtn).not.toHaveFocus();
  });

  it('persists real deviceId & platform in IndexedDB for SW receipts/rotation and hardens firebase-messaging-sw.js clickPath', async () => {
    // Minimal in-memory IDBFactory mock
    const storeMap = new Map<string, unknown>();
    const fakeIdb = {
      open: () => {
        const req: Record<string, unknown> = {};
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => undefined,
          close: () => undefined,
          transaction: () => {
            const tx: Record<string, unknown> = {};
            const store = {
              put: (val: unknown, key: string) => {
                storeMap.set(key, val);
                const putReq: Record<string, unknown> = {};
                queueMicrotask(() => {
                  (tx.oncomplete as (() => void) | undefined)?.();
                });
                return putReq;
              },
              get: (key: string) => {
                const getReq: Record<string, unknown> = { result: storeMap.get(key) };
                queueMicrotask(() => {
                  (getReq.onsuccess as (() => void) | undefined)?.();
                });
                return getReq;
              },
            };
            return Object.assign(tx, { objectStore: () => store });
          },
        };
        req.result = db;
        queueMicrotask(() => {
          (req.onupgradeneeded as (() => void) | undefined)?.();
          (req.onsuccess as (() => void) | undefined)?.();
        });
        return req;
      },
    } as unknown as IDBFactory;

    await persistPushDeviceMeta({ deviceId: 'web_real_device_99', platform: 'web_ios_pwa' }, fakeIdb);

    const listeners = new Map<string, (e: unknown) => void>();
    const fetchBodies: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      fetchBodies.push({
        url: String(url),
        body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
      });
      return new Response('', { status: 200 });
    });

    const swSelf: ServiceWorkerScopeLike = {
      location: { origin: 'https://app.abeta.dev' },
      registration: { showNotification: vi.fn(async () => undefined) },
      clients: { matchAll: vi.fn(async () => []), openWindow: vi.fn(async () => null) },
      addEventListener: (type, fn) => listeners.set(type, fn),
      removeEventListener: (type) => listeners.delete(type),
    };

    const detach = attachWebPushHandlers(swSelf, {
      receiptEndpoint: '/api/v1/push/receipts',
      deviceSyncEndpoint: '/api/v1/push/devices',
      indexedDB: fakeIdb,
      fetchFn: fetchMock,
    });

    const waitPs: Promise<unknown>[] = [];
    listeners.get('push')?.({
      data: { json: () => ({ notificationId: 'evt_real', title: 'Hi', body: 'World' }), text: () => '' },
      waitUntil: (p: Promise<unknown>) => waitPs.push(p),
    });
    listeners.get('pushsubscriptionchange')?.({
      newSubscription: {
        endpoint: 'https://fcm.googleapis.com/fcm/send/xyz',
        toJSON: () => ({ keys: { p256dh: 'k1', auth: 'k2' } }),
      },
      waitUntil: (p: Promise<unknown>) => waitPs.push(p),
    });
    await Promise.all(waitPs);
    detach();

    const receiptCall = fetchBodies.find((b) => b.url === '/api/v1/push/receipts');
    const syncCall = fetchBodies.find((b) => b.url === '/api/v1/push/devices');
    expect(receiptCall?.body['device_id']).toBe('web_real_device_99');
    expect(syncCall?.body['device_id']).toBe('web_real_device_99');
    expect(syncCall?.body['platform']).toBe('web_ios_pwa');

    // Verify templates/firebase-messaging-sw.js clickPath sanitization against \, //, and ASCII control chars
    let bgHandler: ((payload: Record<string, unknown>) => unknown) | null = null;
    const shown: Array<{ title: string; opts: { data: { clickPath: string } } }> = [];
    const g = globalThis as Record<string, unknown>;
    const prevImportScripts = g['importScripts'];
    const prevFirebase = g['firebase'];
    const prevRegistration = (globalThis.self as unknown as Record<string, unknown>)['registration'];
    try {
      g['importScripts'] = () => undefined;
      g['firebase'] = {
        initializeApp: () => undefined,
        messaging: () => ({
          onBackgroundMessage: (fn: (payload: Record<string, unknown>) => unknown) => {
            bgHandler = fn;
          },
        }),
      };
      Object.defineProperty(globalThis.self, 'registration', {
        configurable: true,
        writable: true,
        value: {
          showNotification: (title: string, opts: { data: { clickPath: string } }) => {
            shown.push({ title, opts });
          },
        },
      });
      const nodeRequire = createRequire(import.meta.url);
      const swTemplatePath = nodeRequire.resolve('../../templates/firebase-messaging-sw.js');
      delete nodeRequire.cache[swTemplatePath];
      nodeRequire(swTemplatePath);
      expect(bgHandler).not.toBeNull();
      for (const bad of ['/\\evil.com', '//evil.com', '/ok\r\nHeader: x', '/ok\x00null', 'https://evil.com']) {
        bgHandler!({ notification: { title: 'T', body: 'B' }, data: { clickPath: bad } });
        expect(shown.at(-1)?.opts.data.clickPath).toBe('/');
      }
      bgHandler!({ notification: { title: 'T', body: 'B' }, data: { clickPath: '/orders/42?tab=items' } });
      expect(shown.at(-1)?.opts.data.clickPath).toBe('/orders/42?tab=items');
    } finally {
      if (prevImportScripts === undefined) delete g['importScripts'];
      else g['importScripts'] = prevImportScripts;
      if (prevFirebase === undefined) delete g['firebase'];
      else g['firebase'] = prevFirebase;
      if (prevRegistration === undefined) {
        delete (globalThis.self as unknown as Record<string, unknown>)['registration'];
      } else {
        Object.defineProperty(globalThis.self, 'registration', {
          configurable: true,
          writable: true,
          value: prevRegistration,
        });
      }
    }
  });

  it('supports structural PushClientLike across @abeta.dev/push and @abeta.dev/push/react without private-property clashes', async () => {
    const adapter = new MockPushAdapter();
    const { transport } = createMemoryTransport();
    const realClient = new PushClient({ adapter, transport });
    const snapshot = realClient.getSnapshot();
    const initSpy = vi.fn(async () => snapshot);

    // Pure structural implementation (zero PushClient private class fields)
    const structuralClient: PushClientLike = {
      adapter,
      transport,
      getSnapshot: () => snapshot,
      subscribeSnapshot: () => () => undefined,
      onForegroundMessage: () => () => undefined,
      init: initSpy,
      subscribe: async () => null,
      unsubscribe: async () => undefined,
      updatePreferences: async (patch) => transport.updatePreferences(patch),
      recordReceipt: async () => undefined,
      bindAuthLogout: () => () => undefined,
      destroy: () => undefined,
    };

    const reactClientRef: ReactPushClientLike = realClient;
    expect(reactClientRef.adapter).toBe(adapter);

    function Inspector() {
      const ctxClient = usePushClient();
      return <span data-testid="structural-device">{ctxClient.getSnapshot().deviceId}</span>;
    }

    render(
      <PushProvider client={structuralClient}>
        <Inspector />
      </PushProvider>,
    );

    expect(screen.getByTestId('structural-device')).toHaveTextContent(snapshot.deviceId);
    await waitFor(() => {
      expect(initSpy).toHaveBeenCalledTimes(1);
    });
    realClient.destroy();
  });

  it('does not open BroadcastChannel or persist IndexedDB metadata in SSR across constructor, init, and subscribe', async () => {
    const originalWindow = globalThis.window;
    const originalBroadcastChannel = globalThis.BroadcastChannel;
    const originalIndexedDb = globalThis.indexedDB;
    const bcSpy = vi.fn();
    const idbOpenSpy = vi.fn();
    Object.defineProperty(globalThis, 'BroadcastChannel', {
      configurable: true,
      writable: true,
      value: bcSpy,
    });
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      writable: true,
      value: { open: idbOpenSpy },
    });
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    try {
      const { transport } = createMemoryTransport();
      const ssrClient = new PushClient({ adapter: new MockPushAdapter(), transport });
      expect(ssrClient.getSnapshot().deviceId).toBe('ssr_device');
      await ssrClient.init();
      await ssrClient.subscribe();
      expect(bcSpy).not.toHaveBeenCalled();
      expect(idbOpenSpy).not.toHaveBeenCalled();
      ssrClient.destroy();
    } finally {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        writable: true,
        value: originalWindow,
      });
      Object.defineProperty(globalThis, 'BroadcastChannel', {
        configurable: true,
        writable: true,
        value: originalBroadcastChannel,
      });
      Object.defineProperty(globalThis, 'indexedDB', {
        configurable: true,
        writable: true,
        value: originalIndexedDb,
      });
    }
  });

  it('wires real @abeta.dev/auth/core AuthClient into PushClient.bindAuthLogout without crashing on 0-arg subscribe, seeds initial state, and handles reauth_required', async () => {
    const createAuthAdapter = (): AuthClientAdapter => ({
      login: async () => ({
        accessToken: 'tok_live_1',
        expiresAt: Date.now() + 3_600_000,
        user: { id: 'u-1', email: 'user@example.com' },
      }),
      signup: async () => ({ identifier: 'user@example.com' }),
      inspectActivation: async () => ({ valid: true }),
      completeActivation: async () => undefined,
      resendActivation: async () => ({ identifier: 'user@example.com' }),
      inspectInvitation: async () => ({ valid: true }),
      acceptInvitation: async () => ({ accepted: true }),
      forgotPassword: async () => undefined,
      inspectPasswordReset: async () => ({ valid: true }),
      resetPassword: async () => undefined,
      changePassword: async () => undefined,
      me: async () => ({ id: 'u-1', email: 'user@example.com' }),
      refresh: async () => null,
      logout: async () => undefined,
    });

    // Scenario A: AuthClient is ALREADY authenticated BEFORE bindAuthLogout is called -> logout revokes push
    const authClientA = new AuthClient({
      adapter: createAuthAdapter(),
      csrf: { getToken: async () => 'csrf-1' },
    });
    await authClientA.login({ email: 'user@example.com', password: 'secret' });
    expect(authClientA.getSnapshot().status).toBe('authenticated');

    const adapterA = new MockPushAdapter();
    const { transport: transportA, revoked: revokedA } = createMemoryTransport();
    const pushClientA = new PushClient({ adapter: adapterA, transport: transportA });
    await pushClientA.subscribe();
    expect(pushClientA.getSnapshot().isSubscribed).toBe(true);

    const unbindA = pushClientA.bindAuthLogout(authClientA);
    await authClientA.logout();

    await waitFor(() => {
      expect(pushClientA.getSnapshot().isSubscribed).toBe(false);
    });
    expect(revokedA).toHaveLength(1);
    unbindA();
    pushClientA.destroy();
    authClientA.destroy();

    // Scenario B: AuthClient transitions authenticated -> reauth_required (e.g., changePassword) -> revokes push
    const authClientB = new AuthClient({
      adapter: createAuthAdapter(),
      csrf: { getToken: async () => 'csrf-2' },
    });
    const adapterB = new MockPushAdapter();
    const { transport: transportB, revoked: revokedB } = createMemoryTransport();
    const pushClientB = new PushClient({ adapter: adapterB, transport: transportB });
    const unbindB = pushClientB.bindAuthLogout(authClientB);

    await authClientB.login({ email: 'user@example.com', password: 'secret' });
    await pushClientB.subscribe();
    expect(pushClientB.getSnapshot().isSubscribed).toBe(true);

    await authClientB.changePassword({ currentPassword: 'secret', newPassword: 'new-secret' });
    expect(authClientB.getSnapshot().status).toBe('reauth_required');

    await waitFor(() => {
      expect(pushClientB.getSnapshot().isSubscribed).toBe(false);
    });
    expect(revokedB).toHaveLength(1);
    unbindB();
    pushClientB.destroy();
    authClientB.destroy();
  });

  it('awaits in-flight subscribe() and then runs unsubscribe() instead of returning early', async () => {
    let releaseRegister: (() => void) | null = null;
    const adapter = new MockPushAdapter();
    const unsubscribeAdapterSpy = vi.spyOn(adapter, 'unsubscribe');
    const { transport, revoked } = createMemoryTransport();
    const origRegister = transport.registerDevice;
    transport.registerDevice = vi.fn(async (reg) => {
      await new Promise<void>((resolve) => {
        releaseRegister = resolve;
      });
      return origRegister(reg);
    });

    const client = new PushClient({ adapter, transport });
    const subPromise = client.subscribe();
    await waitFor(() => expect(releaseRegister).not.toBeNull());

    // Logout triggers unsubscribe() while subscribe() is still in flight
    const unsubPromise = client.unsubscribe();
    releaseRegister!();

    await Promise.all([subPromise, unsubPromise]);

    expect(unsubscribeAdapterSpy).toHaveBeenCalledTimes(1);
    expect(revoked).toHaveLength(1);
    expect(client.getSnapshot().isSubscribed).toBe(false);
    client.destroy();
  });

  it('registers notificationclick and validates icon URLs in templates/firebase-messaging-sw.js', async () => {
    let bgHandler: ((payload: Record<string, unknown>) => unknown) | null = null;
    const swListeners = new Map<string, (event: unknown) => void>();
    const shown: Array<{ title: string; opts: { icon: string; data: { clickPath: string } } }> = [];
    const openedWindows: string[] = [];
    const focusedClients: string[] = [];
    const navigatedUrls: string[] = [];

    const swSelf = {
      location: { origin: 'https://app.abeta.dev' },
      addEventListener: (type: string, fn: (event: unknown) => void) => {
        swListeners.set(type, fn);
      },
      registration: {
        showNotification: (title: string, opts: { icon: string; data: { clickPath: string } }) => {
          shown.push({ title, opts });
        },
      },
      clients: {
        matchAll: async () => [
          {
            url: 'https://app.abeta.dev/inbox',
            focus: async () => {
              focusedClients.push('focused');
            },
            navigate: async (url: string) => {
              navigatedUrls.push(url);
            },
          },
        ],
        openWindow: async (url: string) => {
          openedWindows.push(url);
          return null;
        },
      },
    };

    const nodeRequire = createRequire(import.meta.url);
    const swTemplatePath = nodeRequire.resolve('../../templates/firebase-messaging-sw.js');
    const source = readFileSync(swTemplatePath, 'utf8');

    // eslint-disable-next-line sonarjs/code-eval -- executing local repository SW template in isolated VM sandbox for unit testing
    vm.runInNewContext(source, {
      self: swSelf,
      URL,
      importScripts: () => undefined,
      firebase: {
        initializeApp: () => undefined,
        messaging: () => ({
          onBackgroundMessage: (fn: (payload: Record<string, unknown>) => unknown) => {
            bgHandler = fn;
          },
        }),
      },
    });

    expect(bgHandler).not.toBeNull();
    expect(swListeners.has('notificationclick')).toBe(true);

    // Icon URL validation blocks javascript:, data:, //, /..//, backslash, and cross-origin http:
    for (const badIcon of [
      'javascript:alert(1)',
      'data:image/svg+xml,<svg onload=alert(1)>',
      '//evil.example/track.png',
      '/..//evil.example/track.png',
      '/\\evil.example/icon.png',
      'http://evil.example/track.png',
      '/icons/ok\r\n.png',
    ]) {
      bgHandler!({ notification: { title: 'T', body: 'B', icon: badIcon }, data: { clickPath: '/ok' } });
      expect(shown.at(-1)?.opts.icon).toBe('/icons/icon-192.png');
    }

    // Path-normalized protocol-relative clickPath is rejected to '/'
    bgHandler!({ notification: { title: 'T', body: 'B' }, data: { clickPath: '/..//evil.example/hijack' } });
    expect(shown.at(-1)?.opts.data.clickPath).toBe('/');

    bgHandler!({
      notification: { title: 'T', body: 'B', icon: '/icons/custom.png' },
      data: { clickPath: '/orders/99' },
    });
    expect(shown.at(-1)?.opts.icon).toBe('/icons/custom.png');

    // notificationclick sanitizes evil clickPath to same-origin '/'
    const close = vi.fn();
    const waitPromises: Promise<unknown>[] = [];
    swListeners.get('notificationclick')?.({
      notification: { data: { clickPath: 'https://evil.example/phish' }, close },
      waitUntil: (p: Promise<unknown>) => waitPromises.push(p),
    });
    await Promise.all(waitPromises);
    expect(close).toHaveBeenCalledTimes(1);
    expect(focusedClients).toEqual(['focused']);
    expect(navigatedUrls).toEqual(['https://app.abeta.dev/']);
    expect(openedWindows).toEqual([]);

    // Valid relative path focuses & navigates same-origin window
    const waitPromises2: Promise<unknown>[] = [];
    swListeners.get('notificationclick')?.({
      notification: { data: { clickPath: '/orders/99?tab=track' }, close },
      waitUntil: (p: Promise<unknown>) => waitPromises2.push(p),
    });
    await Promise.all(waitPromises2);
    expect(navigatedUrls.at(-1)).toBe('https://app.abeta.dev/orders/99?tab=track');
  });

  it('hardens startAuthenticatedSseStream against 401/403 retry storms, immediate server-close resets, jitterless backoff, and >256 KiB buffers', async () => {
    vi.useFakeTimers();
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      // 1. Stop retrying fail-closed on HTTP 401 and 403 after a single forced-refresh retry (and immediately when retryOnUnauthorized is false)
      for (const status of [401, 403] as const) {
        const fetchMock = vi.fn<typeof fetch>(async () => new Response('', { status }));
        const onAuthError = vi.fn();
        const onError = vi.fn();
        const getInit = vi.fn(async () => ({
          url: 'https://bff.example/stream',
          headers: {},
          credentials: 'include' as RequestCredentials,
          fetchFn: fetchMock,
        }));
        const stop = startAuthenticatedSseStream(getInit, { onEvent: vi.fn(), onAuthError, onError });

        await vi.advanceTimersByTimeAsync(60_000);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(getInit).toHaveBeenNthCalledWith(1, undefined);
        expect(getInit).toHaveBeenNthCalledWith(2, { forceRefresh: true });
        expect(onAuthError).toHaveBeenCalledTimes(1);
        expect(onAuthError).toHaveBeenCalledWith(status);
        expect(onError).toHaveBeenCalledWith(status);
        stop();

        const noRetryFetch = vi.fn<typeof fetch>(async () => new Response('', { status }));
        const noRetryAuthErr = vi.fn();
        const stopNoRetry = startAuthenticatedSseStream(
          async () => ({
            url: 'https://bff.example/stream',
            headers: {},
            credentials: 'include',
            fetchFn: noRetryFetch,
          }),
          { onEvent: vi.fn(), onAuthError: noRetryAuthErr, retryOnUnauthorized: false },
        );
        await vi.advanceTimersByTimeAsync(60_000);
        expect(noRetryFetch).toHaveBeenCalledTimes(1);
        expect(noRetryAuthErr).toHaveBeenCalledWith(status);
        stopNoRetry();
      }

      // 2. Immediate server-close without receiving any event does NOT reset backoff to 0, and applies randomized jitter (0.5 * cap)
      let connectCount = 0;
      const immediateCloseFetch = vi.fn<typeof fetch>(async () => {
        connectCount += 1;
        const emptyStream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.close();
          },
        });
        return new Response(emptyStream, { status: 200 });
      });

      const stopClose = startAuthenticatedSseStream(
        async () => ({
          url: 'https://bff.example/stream',
          headers: {},
          credentials: 'include',
          fetchFn: immediateCloseFetch,
        }),
        { onEvent: vi.fn() },
      );

      // attempt 0 closes -> delay = 0.5 * 1000 = 500ms -> attempt 1 closes -> delay = 0.5 * 2000 = 1000ms -> attempt 2 closes -> delay = 0.5 * 4000 = 2000ms
      await vi.advanceTimersByTimeAsync(0);
      expect(connectCount).toBe(1);
      await vi.advanceTimersByTimeAsync(500);
      expect(connectCount).toBe(2);
      // At +500ms more (1000ms total), should NOT have reconnected yet because attempt escalated to 1 (1000ms delay)
      await vi.advanceTimersByTimeAsync(500);
      expect(connectCount).toBe(2);
      await vi.advanceTimersByTimeAsync(500);
      expect(connectCount).toBe(3);
      stopClose();

      // 3. Buffer cap (> 256 KiB without delimiter) cancels stream and reports error instead of growing unboundedly
      const encoder = new TextEncoder();
      const onOverflowError = vi.fn();
      const onOverflowEvent = vi.fn();
      let readerCancelled = false;
      const overflowFetch = vi.fn<typeof fetch>(async () => {
        const chunk = encoder.encode('a'.repeat(100_000));
        let sent = 0;
        const stream = new ReadableStream<Uint8Array>({
          pull(controller) {
            if (sent < 4) {
              sent += 1;
              controller.enqueue(chunk);
            }
          },
          cancel() {
            readerCancelled = true;
          },
        });
        return new Response(stream, { status: 200 });
      });

      const stopOverflow = startAuthenticatedSseStream(
        async () => ({
          url: 'https://bff.example/stream',
          headers: {},
          credentials: 'include',
          fetchFn: overflowFetch,
        }),
        { onEvent: onOverflowEvent, onError: onOverflowError },
      );

      await vi.advanceTimersByTimeAsync(10);
      expect(MAX_SSE_BUFFER_LENGTH).toBe(256 * 1024);
      expect(onOverflowError).toHaveBeenCalled();
      expect(onOverflowEvent).not.toHaveBeenCalled();
      expect(readerCancelled).toBe(true);
      stopOverflow();

      // 4. Multi-byte UTF-8 split across chunks, split \r + \n boundary, and \r\r CR-only frames parse cleanly
      const utf8Events: Array<{ name: string; data: string }> = [];
      const emojiBytes = encoder.encode('event: notification\r\ndata: Hi 🚀');
      const splitPoint = emojiBytes.length - 2; // Split 4-byte emoji mid-codepoint
      const part1 = emojiBytes.slice(0, splitPoint);
      const part2 = new Uint8Array([
        ...emojiBytes.slice(splitPoint),
        ...encoder.encode('\r'),
      ]);
      const part3 = encoder.encode('\ndata: line2\r\n\r\ndata: cr-only\r\r');
      let utf8Calls = 0;
      const utf8Fetch = vi.fn<typeof fetch>(async () => {
        utf8Calls += 1;
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            if (utf8Calls === 1) {
              controller.enqueue(part1);
              controller.enqueue(part2);
              controller.enqueue(part3);
            }
            controller.close();
          },
        });
        return new Response(stream, { status: 200 });
      });

      const stopUtf8 = startAuthenticatedSseStream(
        async () => ({
          url: 'https://bff.example/stream',
          headers: {},
          credentials: 'include',
          fetchFn: utf8Fetch,
        }),
        { onEvent: (name, data) => utf8Events.push({ name, data }) },
      );

      await vi.advanceTimersByTimeAsync(10);
      expect(utf8Events).toEqual([
        { name: 'notification', data: 'Hi 🚀\nline2' },
        { name: 'message', data: 'cr-only' },
      ]);
      stopUtf8();
    } finally {
      randomSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it('prevents stale init() from overwriting unsubscribe(), always revokes backend device on adapter failure, and unbinds auth listeners on destroy()', async () => {
    let releaseInitSub: ((val: { transport: 'web_vapid'; subscription: { endpoint: string; keys: { p256dh: string; auth: string } } } | null) => void) | null = null;
    const adapter = new MockPushAdapter();
    adapter.getExistingSubscription = vi.fn(
      () =>
        new Promise((resolve) => {
          releaseInitSub = resolve;
        }),
    );
    const { transport, revoked } = createMemoryTransport();
    const client = new PushClient({ adapter, transport });

    // Start init() which will eventually report an existing subscription, but logout/unsubscribe runs before init resolves
    const initPromise = client.init();
    await client.subscribe();
    expect(client.getSnapshot().isSubscribed).toBe(true);

    // Even if local adapter.unsubscribe() throws, backend revokeDevice() MUST still be called
    adapter.unsubscribe = vi.fn(async () => {
      throw new Error('SW unreachable');
    });
    await client.unsubscribe();
    expect(revoked).toHaveLength(1);
    expect(client.getSnapshot().isSubscribed).toBe(false);

    // Now stale init() resolves with old subscription -> MUST NOT resurrect isSubscribed: true
    releaseInitSub?.({
      transport: 'web_vapid',
      subscription: { endpoint: 'https://push.example/stale', keys: { p256dh: 'p', auth: 'a' } },
    });
    await initPromise;
    expect(client.getSnapshot().isSubscribed).toBe(false);

    // bindAuthLogout listeners must be cleaned up automatically on client.destroy()
    const authUnsubSpy = vi.fn();
    client.bindAuthLogout({
      subscribe: () => authUnsubSpy,
    });
    client.destroy();
    expect(authUnsubSpy).toHaveBeenCalledTimes(1);
  });

  it('supports preLogoutUnsubscribe() before token wipe + bindAuthLogout({ localOnly: true }) without post-logout 401 DELETE', async () => {
    const storeMap = new Map<string, unknown>();
    const fakeIdb = {
      open: () => {
        const req: Record<string, unknown> = {};
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => undefined,
          close: () => undefined,
          transaction: () => {
            const tx: Record<string, unknown> = {};
            const store = {
              put: (val: unknown, key: string) => {
                storeMap.set(key, val);
                queueMicrotask(() => (tx.oncomplete as (() => void) | undefined)?.());
                return {};
              },
              get: (key: string) => {
                const getReq: Record<string, unknown> = { result: storeMap.get(key) };
                queueMicrotask(() => (getReq.onsuccess as (() => void) | undefined)?.());
                return getReq;
              },
              delete: (key: string) => {
                storeMap.delete(key);
                queueMicrotask(() => (tx.oncomplete as (() => void) | undefined)?.());
                return {};
              },
            };
            return Object.assign(tx, { objectStore: () => store });
          },
        };
        req.result = db;
        queueMicrotask(() => (req.onsuccess as (() => void) | undefined)?.());
        return req;
      },
    } as unknown as IDBFactory;

    const prevIdb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
    Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: fakeIdb });

    try {
      const order: string[] = [];
      const adapter = new MockPushAdapter();
      const origAdapterUnsub = adapter.unsubscribe.bind(adapter);
      adapter.unsubscribe = vi.fn(async () => {
        order.push('adapter.unsubscribe');
        await origAdapterUnsub();
      });

      const { transport, revoked } = createMemoryTransport();
      const origRevoke = transport.revokeDevice;
      transport.revokeDevice = vi.fn(async (id) => {
        order.push(`transport.revoke:${id}`);
        await origRevoke(id);
      });

      const client = new PushClient({
        adapter,
        transport,
        apiOrigin: 'https://api.example.com/v1/ignored',
      });
      await client.subscribe();
      expect(client.getSnapshot().isSubscribed).toBe(true);

      // Verify IDB persisted vapidPublicKey & normalized apiOrigin alongside deviceId/platform
      await waitFor(async () => {
        const meta = await readPushDeviceMeta(fakeIdb);
        expect(meta?.apiOrigin).toBe('https://api.example.com');
        expect(meta?.vapidPublicKey).toContain('BNcRdreALRFX');
      });

      let authListener: ((s: { isAuthenticated?: boolean }) => void) | null = null;
      const unbind = client.bindAuthLogout(
        {
          getSnapshot: () => ({ isAuthenticated: true }),
          subscribe: (fn) => {
            authListener = fn;
            return () => {
              authListener = null;
            };
          },
        },
        { localOnly: true },
      );

      // 1. Pre-logout revoke runs authenticated DELETE BEFORE adapter.unsubscribe and clears IDB meta
      await client.preLogoutUnsubscribe();
      expect(order[0]).toMatch(/^transport\.revoke:/);
      expect(order[1]).toBe('adapter.unsubscribe');
      expect(revoked).toHaveLength(1);
      expect(client.getSnapshot().isSubscribed).toBe(false);
      expect(await readPushDeviceMeta(fakeIdb)).toBeNull();

      // 2. Post-logout auth transition with { localOnly: true } NEVER calls transport.revokeDevice again
      authListener?.({ isAuthenticated: false });
      await waitFor(() => {
        expect(client.getSnapshot().isSubscribed).toBe(false);
      });
      expect(revoked).toHaveLength(1);

      // 3. Re-subscribe, then trigger post-logout { localOnly: true } directly (e.g. cross-tab logout) -> cleans local without server DELETE
      authListener?.({ isAuthenticated: true });
      await client.subscribe();
      expect(client.getSnapshot().isSubscribed).toBe(true);
      authListener?.({ isAuthenticated: false });
      await waitFor(() => {
        expect(client.getSnapshot().isSubscribed).toBe(false);
      });
      expect(revoked).toHaveLength(1);

      // 4. Unsubscribed or offline preLogoutUnsubscribe never throws and skips DELETE when unsubscribed
      await expect(client.preLogoutUnsubscribe()).resolves.toBeUndefined();
      expect(revoked).toHaveLength(1);

      await client.subscribe();
      transport.revokeDevice = vi.fn(async () => {
        throw new Error('Network offline');
      });
      adapter.unsubscribe = vi.fn(async () => {
        throw new Error('SW offline');
      });
      await expect(client.preLogoutUnsubscribe()).resolves.toBeUndefined();
      expect(client.getSnapshot().isSubscribed).toBe(false);

      unbind();
      client.destroy();
    } finally {
      if (prevIdb) Object.defineProperty(globalThis, 'indexedDB', prevIdb);
      else Reflect.deleteProperty(globalThis, 'indexedDB');
    }
  });

  it('relays SW receipts & rotated subscriptions to open clients, falls back to IDB apiOrigin/vapidPublicKey when closed, and syncs templates/sw.js', async () => {
    const storeMap = new Map<string, unknown>();
    const fakeIdb = {
      open: () => {
        const req: Record<string, unknown> = {};
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => undefined,
          close: () => undefined,
          transaction: () => {
            const tx: Record<string, unknown> = {};
            const store = {
              put: (val: unknown, key: string) => {
                storeMap.set(key, val);
                queueMicrotask(() => (tx.oncomplete as (() => void) | undefined)?.());
                return {};
              },
              get: (key: string) => {
                const getReq: Record<string, unknown> = { result: storeMap.get(key) };
                queueMicrotask(() => (getReq.onsuccess as (() => void) | undefined)?.());
                return getReq;
              },
              delete: (key: string) => {
                storeMap.delete(key);
                queueMicrotask(() => (tx.oncomplete as (() => void) | undefined)?.());
                return {};
              },
            };
            return Object.assign(tx, { objectStore: () => store });
          },
        };
        req.result = db;
        queueMicrotask(() => (req.onsuccess as (() => void) | undefined)?.());
        return req;
      },
    } as unknown as IDBFactory;

    // Persist vapidPublicKey & apiOrigin in IDB (path stripped to origin)
    await persistPushDeviceMeta(
      {
        deviceId: 'web_dev_77',
        platform: 'web_android',
        vapidPublicKey: 'SGVsbG8',
        apiOrigin: 'https://api.example.com/nested',
      },
      fakeIdb,
    );
    const meta = await readPushDeviceMeta(fakeIdb);
    expect(meta).toEqual({
      deviceId: 'web_dev_77',
      platform: 'web_android',
      vapidPublicKey: 'SGVsbG8',
      apiOrigin: 'https://api.example.com',
    });

    // 1. Open window client present -> pushsubscriptionchange relays ABETA_PUSH_SUBSCRIPTION_ROTATED
    const posted: unknown[] = [];
    const swListeners = new Map<string, (e: unknown) => void>();
    const subscribeMock = vi.fn(async () => ({
      endpoint: 'https://fcm.googleapis.com/fcm/send/rotated-1',
      toJSON: () => ({ keys: { p256dh: 'rot-p256', auth: 'rot-auth' } }),
    })) as unknown as NonNullable<ServiceWorkerScopeLike['registration']['pushManager']>['subscribe'];
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('', { status: 200 }));

    let activeClients = [
      {
        url: 'https://app.example.com/inbox',
        focused: true,
        visibilityState: 'visible',
        focus: vi.fn(async () => ({}) as never),
        postMessage: (m: unknown) => posted.push(m),
      },
    ];
    const swSelf: ServiceWorkerScopeLike = {
      location: { origin: 'https://app.example.com' },
      registration: {
        showNotification: vi.fn(async () => undefined),
        pushManager: { subscribe: subscribeMock },
      },
      clients: {
        matchAll: vi.fn(async () => activeClients),
        openWindow: vi.fn(async () => null),
      },
      addEventListener: (type, fn) => swListeners.set(type, fn),
      removeEventListener: (type) => swListeners.delete(type),
    };

    const detach = attachWebPushHandlers(swSelf, { indexedDB: fakeIdb, fetchFn: fetchMock });

    const ps1: Promise<unknown>[] = [];
    swListeners.get('pushsubscriptionchange')?.({
      newSubscription: null,
      waitUntil: (p: Promise<unknown>) => ps1.push(p),
    });
    await Promise.all(ps1);

    expect(subscribeMock).toHaveBeenCalledTimes(1);
    expect(posted).toEqual([
      {
        type: DEFAULT_SUBSCRIPTION_ROTATED_MESSAGE_TYPE,
        scopePath: '/',
        device_id: 'web_dev_77',
        platform: 'web_android',
        transport: 'web_vapid',
        subscription: {
          endpoint: 'https://fcm.googleapis.com/fcm/send/rotated-1',
          keys: { p256dh: 'rot-p256', auth: 'rot-auth' },
        },
      },
    ]);
    expect(fetchMock).not.toHaveBeenCalled();

    // 2. PushClient automatic SW relay listener flushes ABETA_PUSH_RECEIPT & ABETA_PUSH_SUBSCRIPTION_ROTATED
    const swMessageListeners = new Set<(e: MessageEvent) => void>();
    const prevSw = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        addEventListener: (_type: string, fn: (e: MessageEvent) => void) => swMessageListeners.add(fn),
        removeEventListener: (_type: string, fn: (e: MessageEvent) => void) => swMessageListeners.delete(fn),
      },
    });
    try {
      const { transport, receipts } = createMemoryTransport();
      const registerSpy = vi.spyOn(transport, 'registerDevice');
      const relayClient = new PushClient({ adapter: new MockPushAdapter(), transport });

      for (const fn of swMessageListeners) {
        fn({
          data: {
            type: DEFAULT_RECEIPT_MESSAGE_TYPE,
            receipt: {
              event_id: 'evt_relay_1',
              device_id: 'web_dev_77',
              status: 'delivered',
              timestamp_epoch_ms: 1_700_000_000_000,
            },
          },
        } as MessageEvent);
        fn({ data: posted[0] } as MessageEvent);
      }
      await waitFor(() => {
        expect(receipts).toEqual([{ event_id: 'evt_relay_1', status: 'delivered' }]);
        expect(registerSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            device_id: 'web_dev_77',
            platform: 'web_android',
            subscription: expect.objectContaining({
              endpoint: 'https://fcm.googleapis.com/fcm/send/rotated-1',
            }),
          }),
        );
      });
      relayClient.destroy();
      expect(swMessageListeners.size).toBe(0);
    } finally {
      if (prevSw) Object.defineProperty(navigator, 'serviceWorker', prevSw);
      else Reflect.deleteProperty(navigator, 'serviceWorker');
    }

    // 3. No open window clients -> falls back to apiOrigin + vapidPublicKey from IDB
    activeClients = [];
    const ps2: Promise<unknown>[] = [];
    swListeners.get('push')?.({
      data: {
        json: () => ({ notificationId: 'evt_bg_1', title: 'BG', body: 'Hello' }),
        text: () => '',
      },
      waitUntil: (p: Promise<unknown>) => ps2.push(p),
    });
    swListeners.get('pushsubscriptionchange')?.({
      newSubscription: null,
      waitUntil: (p: Promise<unknown>) => ps2.push(p),
    });
    await Promise.all(ps2);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.example.com/api/v1/push/receipts',
      expect.objectContaining({ method: 'POST', keepalive: true }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.example.com/api/v1/push/devices',
      expect.objectContaining({ method: 'PUT', keepalive: true }),
    );
    detach();

    // 4. Verify synced templates/sw.js handles push, notificationclick, and pushsubscriptionchange with IDB fallback & window relay
    const tplListeners = new Map<string, (e: unknown) => void>();
    const tplPosted: unknown[] = [];
    const tplFetch = vi.fn(async () => new Response('', { status: 200 }));
    let tplClients = [
      {
        url: 'https://app.example.com/home',
        focused: true,
        focus: async () => undefined,
        navigate: async () => undefined,
        postMessage: (m: unknown) => tplPosted.push(m),
      },
    ];
    const tplSelf = {
      location: { origin: 'https://app.example.com' },
      addEventListener: (type: string, fn: (e: unknown) => void) => tplListeners.set(type, fn),
      registration: {
        showNotification: vi.fn(async () => undefined),
        pushManager: {
          subscribe: vi.fn(async () => ({
            endpoint: 'https://fcm.googleapis.com/fcm/send/tpl-rot',
            toJSON: () => ({ keys: { p256dh: 'tp', auth: 'ta' } }),
          })),
        },
      },
      clients: {
        matchAll: async () => tplClients,
        openWindow: vi.fn(async () => null),
      },
    };
    const nodeRequire = createRequire(import.meta.url);
    const swTplSource = readFileSync(nodeRequire.resolve('../../templates/sw.js'), 'utf8');
    // eslint-disable-next-line sonarjs/code-eval -- executing local repository SW template in isolated VM sandbox for unit testing
    vm.runInNewContext(swTplSource, {
      self: tplSelf,
      navigator: {},
      URL,
      indexedDB: fakeIdb,
      fetch: tplFetch,
      atob: globalThis.atob,
      Uint8Array,
      setTimeout,
      clearTimeout,
    });
    expect(tplListeners.has('push')).toBe(true);
    expect(tplListeners.has('notificationclick')).toBe(true);
    expect(tplListeners.has('pushsubscriptionchange')).toBe(true);

    const tplPs: Promise<unknown>[] = [];
    tplListeners.get('push')?.({
      data: {
        json: () => ({ notificationId: 'evt_tpl_1', title: 'Tpl', body: 'Body' }),
        text: () => '',
      },
      waitUntil: (p: Promise<unknown>) => tplPs.push(p),
    });
    await Promise.all(tplPs);
    expect(tplPosted).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'ABETA_PUSH_FOREGROUND' }),
        expect.objectContaining({
          type: 'ABETA_PUSH_RECEIPT',
          receipt: expect.objectContaining({ event_id: 'evt_tpl_1', device_id: 'web_dev_77', status: 'delivered' }),
        }),
      ]),
    );
    expect(tplFetch).not.toHaveBeenCalled();

    tplClients = [];
    const tplBgPs: Promise<unknown>[] = [];
    tplListeners.get('pushsubscriptionchange')?.({
      newSubscription: null,
      waitUntil: (p: Promise<unknown>) => tplBgPs.push(p),
    });
    await Promise.all(tplBgPs);
    expect(tplFetch).toHaveBeenCalledWith(
      'https://api.example.com/api/v1/push/devices',
      expect.objectContaining({ method: 'PUT', keepalive: true }),
    );

    await clearPushDeviceMeta(fakeIdb);
    expect(await readPushDeviceMeta(fakeIdb)).toBeNull();
  });

  it('reconciles missed notifications via silent REST delta refresh on SSE reconnect in useNotificationInbox', async () => {
    const encoder = new TextEncoder();
    let streamOpens = 0;
    let listCalls = 0;
    const onReconnect = vi.fn();
    let closeFirstStream: (() => void) | null = null;

    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const target = String(url);
      if (target.endsWith('/api/v1/notifications/stream')) {
        streamOpens += 1;
        const currentOpen = streamOpens;
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode('event: connected\ndata: {"unread_count":1}\n\n'));
            if (currentOpen === 1) {
              closeFirstStream = () => controller.close();
            }
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }
      if (target.includes('/api/v1/notifications')) {
        listCalls += 1;
        const items =
          listCalls === 1
            ? []
            : [
                {
                  id: 'ntf_reconciled',
                  event_id: 'evt_reconciled',
                  tenant_id: 't1',
                  user_id: 'u1',
                  category: 'orders',
                  priority: 'HIGH',
                  title: 'Missed During Edge Window',
                  body: 'Recovered on SSE reconnect',
                  read: false,
                  created_at: '2026-06-01T00:00:00Z',
                },
              ];
        return new Response(
          JSON.stringify({
            success: true,
            data: { items, unread_count: items.length, total: items.length },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ success: true, data: {} }), { status: 200 });
    });

    const transport = createBffPushTransport({
      baseUrl: 'https://bff.example',
      tenantId: 't1',
      getHeaders: () => ({ Authorization: 'Bearer live-token' }),
      fetchFn: fetchMock,
    });
    const client = new PushClient({ adapter: new MockPushAdapter(), transport });

    const { unmount } = render(
      <PushProvider client={client} autoInit={false}>
        <NotificationBellInbox
          enableStream={true}
          channelScope="t1:u1"
          onReconnect={onReconnect}
        />
      </PushProvider>,
    );

    await waitFor(() => {
      expect(closeFirstStream).not.toBeNull();
      expect(listCalls).toBe(1);
    });
    expect(onReconnect).not.toHaveBeenCalled();

    // Simulate 25s serverless edge close -> stream reconnects -> fires onReconnect + silent REST delta refresh
    closeFirstStream!();

    await waitFor(
      () => {
        expect(onReconnect).toHaveBeenCalledTimes(1);
        expect(listCalls).toBe(2);
        expect(screen.getByRole('button', { name: /Notifications \(1 unread\)/i })).toBeInTheDocument();
      },
      { timeout: 5_000 },
    );

    unmount();
    client.destroy();
  });

  it('hardens SW origin/SSRF/asset checks, oldSubscription key fallback, templates/sw.js null & /..// handling, and IDB onblocked', async () => {
    // 1. SW fails closed on http:// downgrade, javascript:, userinfo, disallowed allowedApiOrigins,
    //    origin-prefix collision (https://app.example.com.evil.com), and unsafe iconUrl/badgeUrl
    const evilPosted: unknown[] = [];
    const evilFocus = vi.fn(async () => ({}) as never);
    const openWindowSpy = vi.fn(async () => null);
    const showNotifSpy = vi.fn(async () => undefined);
    const swListeners = new Map<string, (e: unknown) => void>();
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('', { status: 200 }));
    const oldAppKey = new Uint8Array([4, 1, 2, 3]);
    const subscribeMock = vi.fn(async () => ({
      endpoint: 'https://fcm.googleapis.com/fcm/send/old-key-rot',
      expirationTime: 1_900_000_000_000,
      toJSON: () => ({ keys: { p256dh: 'valid-p256', auth: 'valid-auth' } }),
    })) as unknown as NonNullable<ServiceWorkerScopeLike['registration']['pushManager']>['subscribe'];

    const swSelf: ServiceWorkerScopeLike = {
      location: { origin: 'https://app.example.com' },
      registration: {
        showNotification: showNotifSpy,
        pushManager: { subscribe: subscribeMock },
      },
      clients: {
        matchAll: vi.fn(async () => [
          {
            url: 'https://app.example.com.evil.com/steal',
            focused: true,
            visibilityState: 'visible',
            focus: evilFocus,
            postMessage: (m: unknown) => evilPosted.push(m),
          },
        ]),
        openWindow: openWindowSpy,
      },
      addEventListener: (type, fn) => swListeners.set(type, fn),
      removeEventListener: (type) => swListeners.delete(type),
    };

    const detachBad = attachWebPushHandlers(swSelf, {
      receiptEndpoint: 'http://evil.example.com/steal',
      deviceSyncEndpoint: 'https://untrusted.example.com/devices',
      allowedApiOrigins: ['https://api.example.com'],
      defaultIcon: '/icons/safe-icon.png',
      defaultBadge: 'javascript:alert(1)',
      indexedDB: null,
      fetchFn: fetchMock,
    });

    const ps: Promise<unknown>[] = [];
    swListeners.get('push')?.({
      data: {
        json: () => ({
          notificationId: 'evt_sec_1',
          title: 'Sec',
          body: 'Test',
          iconUrl: 'http://insecure.evil/icon.png',
          badgeUrl: 'data:image/svg+xml,<svg/>',
        }),
        text: () => '',
      },
      waitUntil: (p: Promise<unknown>) => ps.push(p),
    });
    swListeners.get('notificationclick')?.({
      notification: { data: { clickPath: '/..//evil.com/phish', eventId: 'evt_sec_1' }, close: vi.fn() },
      waitUntil: (p: Promise<unknown>) => ps.push(p),
    });
    // pushsubscriptionchange uses oldSubscription.options.applicationServerKey when IDB has no vapidPublicKey,
    // and still fails closed on untrusted deviceSyncEndpoint outside allowedApiOrigins!
    swListeners.get('pushsubscriptionchange')?.({
      oldSubscription: { options: { applicationServerKey: oldAppKey } } as unknown as PushSubscription,
      newSubscription: null,
      waitUntil: (p: Promise<unknown>) => ps.push(p),
    });
    // Rotated subscription with missing keys or http:// endpoint is dropped fail-closed
    swListeners.get('pushsubscriptionchange')?.({
      newSubscription: {
        endpoint: 'http://evil.example.com/push',
        toJSON: () => ({ keys: { p256dh: 'a', auth: 'b' } }),
      } as unknown as PushSubscription,
      waitUntil: (p: Promise<unknown>) => ps.push(p),
    });
    await Promise.all(ps);

    // Cross-origin prefix-collision client MUST NOT receive messages or focus!
    expect(evilPosted).toEqual([]);
    expect(evilFocus).not.toHaveBeenCalled();
    expect(openWindowSpy).toHaveBeenCalledWith('https://app.example.com/');
    expect(fetchMock).not.toHaveBeenCalled();
    // Unsafe iconUrl fell back to safe defaultIcon; unsafe badgeUrl + defaultBadge omitted
    expect(showNotifSpy).toHaveBeenCalledWith(
      'Sec',
      expect.objectContaining({ icon: '/icons/safe-icon.png' }),
    );
    const notifOpts = showNotifSpy.mock.calls[0]?.[1] as { badge?: string } | undefined;
    expect(notifOpts?.badge).toBeUndefined();
    expect(subscribeMock).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: oldAppKey,
    });
    detachBad();

    // 2. templates/sw.js handles JSON null payload, /..// open redirect, cross-origin prefix collision,
    //    oldSubscription.options.applicationServerKey, and IDB onblocked safely
    const tplListeners = new Map<string, (e: unknown) => void>();
    const tplPosted: unknown[] = [];
    const tplShowNotif = vi.fn(async () => undefined);
    const tplOpenWindow = vi.fn(async () => null);
    const tplSubSpy = vi.fn(async () => ({
      endpoint: 'https://fcm.googleapis.com/fcm/send/tpl-old-key',
      expirationTime: null,
      toJSON: () => ({ keys: { p256dh: 'p1', auth: 'a1' } }),
    }));
    const blockedIdb = {
      open: () => {
        const req: Record<string, unknown> = {};
        queueMicrotask(() => (req.onblocked as (() => void) | undefined)?.());
        return req;
      },
    } as unknown as IDBFactory;
    const tplSelf = {
      location: { origin: 'https://app.example.com' },
      addEventListener: (type: string, fn: (e: unknown) => void) => tplListeners.set(type, fn),
      registration: {
        showNotification: tplShowNotif,
        pushManager: { subscribe: tplSubSpy },
      },
      clients: {
        matchAll: async () => [
          {
            url: 'https://app.example.com.evil.com/x',
            focused: true,
            focus: vi.fn(async () => undefined),
            postMessage: (m: unknown) => tplPosted.push(m),
          },
        ],
        openWindow: tplOpenWindow,
      },
    };
    const nodeRequire = createRequire(import.meta.url);
    const swTplSource = readFileSync(nodeRequire.resolve('../../templates/sw.js'), 'utf8');
    // eslint-disable-next-line sonarjs/code-eval -- executing local repository SW template in isolated VM sandbox
    vm.runInNewContext(swTplSource, {
      self: tplSelf,
      navigator: {},
      URL,
      indexedDB: blockedIdb,
      fetch: vi.fn(async () => new Response('', { status: 200 })),
      atob: globalThis.atob,
      Uint8Array,
      setTimeout,
      clearTimeout,
    });

    const tplPs: Promise<unknown>[] = [];
    tplListeners.get('push')?.({
      data: { json: () => null, text: () => 'fallback body' },
      waitUntil: (p: Promise<unknown>) => tplPs.push(p),
    });
    tplListeners.get('notificationclick')?.({
      notification: { data: { clickPath: '/..//evil.com/redirect' }, close: vi.fn() },
      waitUntil: (p: Promise<unknown>) => tplPs.push(p),
    });
    tplListeners.get('pushsubscriptionchange')?.({
      oldSubscription: { options: { applicationServerKey: oldAppKey } },
      newSubscription: null,
      waitUntil: (p: Promise<unknown>) => tplPs.push(p),
    });
    await Promise.all(tplPs);

    expect(tplPosted).toEqual([]);
    expect(tplShowNotif).toHaveBeenCalledWith(
      'New Notification',
      expect.objectContaining({ body: 'fallback body', icon: '/icons/icon-192.png' }),
    );
    expect(tplOpenWindow).toHaveBeenCalledWith('https://app.example.com/');
    expect(tplSubSpy).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: oldAppKey,
    });
  });

  it('never lets concurrent localOnly cleanup drop remote preLogoutUnsubscribe revocation, bounds all preLogout steps, resolves relative apiOrigin, and updates snapshot.device on SW rotation', async () => {
    const storeMap = new Map<string, unknown>();
    const fakeIdb = {
      open: () => {
        const req: Record<string, unknown> = {};
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => undefined,
          close: () => undefined,
          transaction: () => {
            const tx: Record<string, unknown> = {};
            const store = {
              put: (val: unknown, key: string) => {
                storeMap.set(key, val);
                queueMicrotask(() => (tx.oncomplete as (() => void) | undefined)?.());
                return {};
              },
              get: (key: string) => {
                const getReq: Record<string, unknown> = { result: storeMap.get(key) };
                queueMicrotask(() => (getReq.onsuccess as (() => void) | undefined)?.());
                return getReq;
              },
              delete: (key: string) => {
                storeMap.delete(key);
                queueMicrotask(() => (tx.oncomplete as (() => void) | undefined)?.());
                return {};
              },
            };
            return Object.assign(tx, { objectStore: () => store });
          },
        };
        req.result = db;
        queueMicrotask(() => (req.onsuccess as (() => void) | undefined)?.());
        return req;
      },
    } as unknown as IDBFactory;

    const prevIdb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
    const prevSw = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
    const swMessageListeners = new Set<(e: MessageEvent) => void>();
    Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: fakeIdb });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        addEventListener: (_type: string, fn: (e: MessageEvent) => void) => swMessageListeners.add(fn),
        removeEventListener: (_type: string, fn: (e: MessageEvent) => void) => swMessageListeners.delete(fn),
      },
    });

    try {
      let releaseLocalUnsub: (() => void) | null = null;
      const adapter = new MockPushAdapter();
      const origUnsub = adapter.unsubscribe.bind(adapter);
      let holdFirstUnsub = false;
      adapter.unsubscribe = vi.fn(async () => {
        if (holdFirstUnsub) {
          holdFirstUnsub = false;
          await new Promise<void>((resolve) => {
            releaseLocalUnsub = resolve;
          });
        }
        await origUnsub();
      });

      const { transport, revoked } = createMemoryTransport();
      // Relative stream URL (baseUrl: "") -> resolves window.location.origin as apiOrigin!
      transport.getStreamUrl = () => '/api/v1/notifications/stream';
      const registerSpy = vi.spyOn(transport, 'registerDevice');

      const client = new PushClient({ adapter, transport });
      await client.subscribe();

      // Verify relative stream URL persisted window.location.origin (http://localhost:3000 in jsdom)
      await waitFor(async () => {
        const meta = await readPushDeviceMeta(fakeIdb);
        expect(meta?.apiOrigin).toBe(window.location.origin);
      });

      // SW relay updates snapshot.device when subscribed, and rejects unsafe endpoint/non-object receipt
      for (const fn of swMessageListeners) {
        fn({ data: { type: DEFAULT_RECEIPT_MESSAGE_TYPE, receipt: 'invalid' } } as MessageEvent);
        fn({
          data: {
            type: DEFAULT_SUBSCRIPTION_ROTATED_MESSAGE_TYPE,
            subscription: { endpoint: 'http://evil.example.com/push', keys: { p256dh: 'p', auth: 'a' } },
          },
        } as MessageEvent);
        fn({
          data: {
            type: DEFAULT_SUBSCRIPTION_ROTATED_MESSAGE_TYPE,
            device_id: 'web_rotated_dev',
            platform: 'web_desktop',
            subscription: {
              endpoint: 'https://fcm.googleapis.com/fcm/send/rot-ok',
              keys: { p256dh: '  valid_p256  ', auth: '  valid_auth  ' },
            },
          },
        } as MessageEvent);
      }
      await waitFor(() => {
        expect(client.getSnapshot().device?.device_id).toBe('web_rotated_dev');
      });
      // Only the valid HTTPS rotated subscription invoked registerDevice (not http://evil)
      expect(registerSpy).toHaveBeenCalledTimes(2); // 1 from subscribe + 1 from valid rotation

      // Concurrent cleanupLocalOnly() MUST NEVER swallow preLogoutUnsubscribe() remote revocation!
      let authListener: ((s: { isAuthenticated?: boolean }) => void) | null = null;
      client.bindAuthLogout(
        {
          getSnapshot: () => ({ isAuthenticated: true }),
          subscribe: (fn) => {
            authListener = fn;
            return () => {
              authListener = null;
            };
          },
        },
        { localOnly: true },
      );

      holdFirstUnsub = true;
      authListener?.({ isAuthenticated: false }); // starts cleanupLocalOnly() (blocked in adapter.unsubscribe)
      const preLogoutPromise = client.preLogoutUnsubscribe(); // queued behind cleanupLocalOnly
      await waitFor(() => expect(releaseLocalUnsub).not.toBeNull());
      releaseLocalUnsub?.();
      await preLogoutPromise;

      expect(revoked).toHaveLength(1);
      expect(client.getSnapshot().isSubscribed).toBe(false);

      // unsubscribe() also clears abeta_push_meta IDB
      await client.subscribe();
      await waitFor(async () => expect(await readPushDeviceMeta(fakeIdb)).not.toBeNull());
      await client.unsubscribe();
      expect(await readPushDeviceMeta(fakeIdb)).toBeNull();

      // Bounded timeout covers hanging getExistingSubscription / revokeDevice / adapter.unsubscribe
      const hangingAdapter = new MockPushAdapter();
      hangingAdapter.getExistingSubscription = () => new Promise(() => undefined);
      hangingAdapter.unsubscribe = () => new Promise(() => undefined);
      const hangingClient = new PushClient({ adapter: hangingAdapter, transport });
      const started = Date.now();
      await hangingClient.preLogoutUnsubscribe({ revokeTimeoutMs: 30 });
      expect(Date.now() - started).toBeLessThan(1_000);
      expect(hangingClient.getSnapshot().isSubscribed).toBe(false);

      hangingClient.destroy();
      client.destroy();
    } finally {
      if (prevIdb) Object.defineProperty(globalThis, 'indexedDB', prevIdb);
      else Reflect.deleteProperty(globalThis, 'indexedDB');
      if (prevSw) Object.defineProperty(navigator, 'serviceWorker', prevSw);
      else Reflect.deleteProperty(navigator, 'serviceWorker');
    }
  });

  it('resets isStreamConnected on enableStream toggle, clears stale items on channelScope switch, and guards out-of-order listInbox responses', async () => {
    const encoder = new TextEncoder();
    let resolveFirstFetch: ((res: Response) => void) | null = null;
    let listCallCount = 0;

    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const target = String(url);
      if (target.endsWith('/api/v1/notifications/stream')) {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode('event: connected\ndata: {"unread_count":1}\n\n'));
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }
      listCallCount += 1;
      const callIdx = listCallCount;
      if (callIdx === 1) {
        return new Promise<Response>((resolve) => {
          resolveFirstFetch = resolve;
        });
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            items: [
              {
                id: 'ntf_tenant_b',
                event_id: 'evt_tenant_b',
                tenant_id: 'tenant-b',
                user_id: 'u2',
                category: 'orders',
                priority: 'NORMAL',
                title: 'Tenant B Item',
                body: 'Scoped correctly',
                read: false,
                created_at: '2026-06-01T00:00:00Z',
              },
            ],
            unread_count: 1,
            total: 1,
          },
        }),
        { status: 200 },
      );
    });

    const transport = createBffPushTransport({
      baseUrl: 'https://bff.example',
      getHeaders: () => ({ Authorization: 'Bearer tok' }),
      fetchFn: fetchMock,
    });
    const client = new PushClient({ adapter: new MockPushAdapter(), transport });

    function InboxProbe({
      enableStream,
      channelScope,
    }: {
      enableStream: boolean;
      channelScope: string;
    }) {
      const inbox = useNotificationInbox({ enableStream, channelScope });
      return (
        <div>
          <span data-testid="connected">{String(inbox.isStreamConnected)}</span>
          <span data-testid="titles">{inbox.items.map((i) => i.title).join(',')}</span>
        </div>
      );
    }

    const { rerender, unmount } = render(
      <PushProvider client={client} autoInit={false}>
        <InboxProbe enableStream={true} channelScope="tenant-a:u1" />
      </PushProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('connected')).toHaveTextContent('true');
      expect(resolveFirstFetch).not.toBeNull();
    });

    // Switch channelScope to Tenant B BEFORE Tenant A's slow listInbox resolves ->
    // Tenant B loads immediately, and stale Tenant A response MUST NOT overwrite Tenant B items!
    rerender(
      <PushProvider client={client} autoInit={false}>
        <InboxProbe enableStream={true} channelScope="tenant-b:u2" />
      </PushProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('titles')).toHaveTextContent('Tenant B Item');
    });

    // Resolve stale Tenant A response out of order -> must be ignored by monotonic seq guard!
    resolveFirstFetch!(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            items: [
              {
                id: 'ntf_tenant_a',
                event_id: 'evt_tenant_a',
                tenant_id: 'tenant-a',
                user_id: 'u1',
                category: 'orders',
                priority: 'NORMAL',
                title: 'Stale Tenant A Item',
                body: 'Should never overwrite B',
                read: false,
                created_at: '2026-06-01T00:00:00Z',
              },
            ],
            unread_count: 9,
            total: 9,
          },
        }),
        { status: 200 },
      ),
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.getByTestId('titles')).toHaveTextContent('Tenant B Item');

    // Toggle enableStream -> false: isStreamConnected MUST immediately reset to false!
    rerender(
      <PushProvider client={client} autoInit={false}>
        <InboxProbe enableStream={false} channelScope="tenant-b:u2" />
      </PushProvider>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('connected')).toHaveTextContent('false');
    });

    unmount();
    client.destroy();
  });

  it('enforces exact event.origin, own-property keys, strict https endpoints, opaque null origin fail-closed, actionMap prototype safety, firebase-messaging-sw receipt relay, and markRead scope-epoch guards', async () => {
    // 1. SW relay listener & VapidPushAdapter.onForegroundMessage reject cross-origin and opaque 'null' origins,
    //    and parseRelayedSubscription rejects http://localhost, userinfo, and prototype-inherited keys
    const swListeners = new Set<(e: MessageEvent) => void>();
    const prevSw = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        addEventListener: (_type: string, fn: (e: MessageEvent) => void) => swListeners.add(fn),
        removeEventListener: (_type: string, fn: (e: MessageEvent) => void) => swListeners.delete(fn),
      },
    });
    try {
      const { transport, receipts } = createMemoryTransport();
      const registerSpy = vi.spyOn(transport, 'registerDevice');
      const vapidAdapter = new VapidPushAdapter();
      const fgReceived: string[] = [];
      const unsubFg = vapidAdapter.onForegroundMessage((p) => fgReceived.push(p.title));
      const client = new PushClient({ adapter: vapidAdapter, transport });

      const inheritedKeys = Object.create({ p256dh: 'proto_p256', auth: 'proto_auth' }) as Record<string, string>;
      for (const fn of swListeners) {
        // Cross-origin & opaque 'null' origin messages MUST be dropped
        fn({
          origin: 'https://evil.example.com',
          data: {
            type: DEFAULT_RECEIPT_MESSAGE_TYPE,
            receipt: { event_id: 'evt_evil', status: 'delivered' },
          },
        } as MessageEvent);
        fn({
          origin: 'null',
          data: {
            type: 'ABETA_PUSH_FOREGROUND',
            payload: { title: 'Evil Foreground', body: '' },
          },
        } as MessageEvent);
        fn({
          origin: window.location.origin,
          data: {
            type: 'ABETA_PUSH_FOREGROUND',
            payload: { title: 'Trusted Foreground', body: '' },
          },
        } as MessageEvent);
        // http://localhost, userinfo, and inherited-prototype keys MUST be rejected
        fn({
          origin: window.location.origin,
          data: {
            type: DEFAULT_SUBSCRIPTION_ROTATED_MESSAGE_TYPE,
            subscription: { endpoint: 'http://localhost:8080/push', keys: { p256dh: 'p', auth: 'a' } },
          },
        } as MessageEvent);
        fn({
          origin: window.location.origin,
          data: {
            type: DEFAULT_SUBSCRIPTION_ROTATED_MESSAGE_TYPE,
            subscription: { endpoint: 'https://user:pass@fcm.googleapis.com/x', keys: { p256dh: 'p', auth: 'a' } },
          },
        } as MessageEvent);
        fn({
          origin: window.location.origin,
          data: {
            type: DEFAULT_SUBSCRIPTION_ROTATED_MESSAGE_TYPE,
            subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/proto', keys: inheritedKeys },
          },
        } as MessageEvent);
      }

      await Promise.resolve();
      expect(receipts).toEqual([]);
      expect(registerSpy).not.toHaveBeenCalled();
      expect(fgReceived).toEqual(['Trusted Foreground']);

      // Retained handler callback after destroy() must remain a no-op
      const retainedHandlers = Array.from(swListeners);
      client.destroy();
      unsubFg();
      for (const fn of retainedHandlers) {
        fn({
          origin: window.location.origin,
          data: {
            type: DEFAULT_RECEIPT_MESSAGE_TYPE,
            receipt: { event_id: 'evt_after_destroy', status: 'delivered' },
          },
        } as MessageEvent);
      }
      await Promise.resolve();
      expect(receipts).toEqual([]);
    } finally {
      if (prevSw) Object.defineProperty(navigator, 'serviceWorker', prevSw);
      else Reflect.deleteProperty(navigator, 'serviceWorker');
    }

    // 2. Opaque 'null' SW origin fails closed (never relays to clients) + __proto__ actionMap safety
    const nullOriginPosted: unknown[] = [];
    const nullSwListeners = new Map<string, (e: unknown) => void>();
    const nullOpenWindow = vi.fn(async () => null);
    const nullSwSelf: ServiceWorkerScopeLike = {
      location: { origin: 'null' },
      registration: { showNotification: vi.fn(async () => undefined) },
      clients: {
        matchAll: vi.fn(async () => [
          {
            url: 'https://app.example.com/inbox',
            focused: true,
            visibilityState: 'visible',
            focus: vi.fn(async () => ({}) as never),
            postMessage: (m: unknown) => nullOriginPosted.push(m),
          },
        ]),
        openWindow: nullOpenWindow,
      },
      addEventListener: (type, fn) => nullSwListeners.set(type, fn),
      removeEventListener: (type) => nullSwListeners.delete(type),
    };
    const detachNull = attachWebPushHandlers(nullSwSelf, { indexedDB: null });
    const nullPs: Promise<unknown>[] = [];
    nullSwListeners.get('push')?.({
      data: {
        json: () => ({
          notificationId: 'evt_null_1',
          title: 'Opaque',
          body: 'Test',
          actions: [{ action: '__proto__', title: 'Bad', clickPath: '/evil' }],
        }),
        text: () => '',
      },
      waitUntil: (p: Promise<unknown>) => nullPs.push(p),
    });
    nullSwListeners.get('notificationclick')?.({
      action: '__proto__',
      notification: { data: { clickPath: '/safe', actionMap: {} }, close: vi.fn() },
      waitUntil: (p: Promise<unknown>) => nullPs.push(p),
    });
    await Promise.all(nullPs);
    expect(nullOriginPosted).toEqual([]);
    expect(nullOpenWindow).toHaveBeenCalledWith('/safe');
    detachNull();

    // 3. templates/firebase-messaging-sw.js relays ABETA_PUSH_RECEIPT to exact same-origin Window clients
    //    and falls back to abeta_push_meta IndexedDB apiOrigin when no same-origin client is open
    const storeMap = new Map<string, unknown>([
      ['device', { deviceId: 'fcm_dev_42', apiOrigin: 'https://api.abeta.dev' }],
    ]);
    const fakeIdb = {
      open: () => {
        const req: Record<string, unknown> = {};
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => undefined,
          close: () => undefined,
          transaction: () => {
            const tx: Record<string, unknown> = {};
            const store = {
              get: (key: string) => {
                const getReq: Record<string, unknown> = { result: storeMap.get(key) };
                queueMicrotask(() => (getReq.onsuccess as (() => void) | undefined)?.());
                return getReq;
              },
            };
            return Object.assign(tx, { objectStore: () => store });
          },
        };
        req.result = db;
        queueMicrotask(() => (req.onsuccess as (() => void) | undefined)?.());
        return req;
      },
    } as unknown as IDBFactory;

    let fcmBgHandler: ((payload: Record<string, unknown>) => Promise<unknown>) | null = null;
    const fcmListeners = new Map<string, (e: unknown) => void>();
    const fcmPosted: unknown[] = [];
    const fcmEvilPosted: unknown[] = [];
    const fcmFetch = vi.fn(async () => new Response('', { status: 200 }));
    let fcmClients: Array<Record<string, unknown>> = [
      {
        url: 'https://app.abeta.dev.evil.com/phish',
        focused: true,
        focus: vi.fn(async () => undefined),
        postMessage: (m: unknown) => fcmEvilPosted.push(m),
      },
      {
        url: 'https://app.abeta.dev/dashboard',
        focused: true,
        focus: vi.fn(async () => undefined),
        navigate: vi.fn(async () => undefined),
        postMessage: (m: unknown) => fcmPosted.push(m),
      },
    ];
    const fcmSelf = {
      location: { origin: 'https://app.abeta.dev' },
      addEventListener: (type: string, fn: (e: unknown) => void) => fcmListeners.set(type, fn),
      registration: { showNotification: vi.fn(async () => undefined) },
      clients: {
        matchAll: async () => fcmClients,
        openWindow: vi.fn(async () => null),
      },
    };
    const nodeRequire = createRequire(import.meta.url);
    const fcmSource = readFileSync(nodeRequire.resolve('../../templates/firebase-messaging-sw.js'), 'utf8');
    // eslint-disable-next-line sonarjs/code-eval -- executing local repository SW template in isolated VM sandbox
    vm.runInNewContext(fcmSource, {
      self: fcmSelf,
      URL,
      indexedDB: fakeIdb,
      fetch: fcmFetch,
      setTimeout,
      clearTimeout,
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
      notification: { title: 'FCM', body: 'Hello' },
      data: { notificationId: 'evt_fcm_1', clickPath: '/orders/7' },
    });
    expect(fcmEvilPosted).toEqual([]);
    expect(fcmPosted).toEqual([
      expect.objectContaining({
        type: 'ABETA_PUSH_RECEIPT',
        receipt: expect.objectContaining({
          event_id: 'evt_fcm_1',
          device_id: 'fcm_dev_42',
          status: 'delivered',
        }),
      }),
    ]);
    expect(fcmFetch).not.toHaveBeenCalled();

    // When no same-origin client is open, notificationclick falls back to IDB apiOrigin
    fcmClients = [];
    const fcmClickPs: Promise<unknown>[] = [];
    fcmListeners.get('notificationclick')?.({
      notification: { data: { clickPath: '/orders/7', eventId: 'evt_fcm_1' }, close: vi.fn() },
      waitUntil: (p: Promise<unknown>) => fcmClickPs.push(p),
    });
    await Promise.all(fcmClickPs);
    expect(fcmFetch).toHaveBeenCalledWith(
      'https://api.abeta.dev/api/v1/push/receipts',
      expect.objectContaining({ method: 'POST', keepalive: true }),
    );

    // 4. Stale in-flight markRead from Tenant A must NOT overwrite Tenant B's unreadCount after channelScope switch
    let resolveMarkRead: ((v: { updated: number; unread_count: number }) => void) | null = null;
    const { transport: scopeTransport } = createMemoryTransport();
    let listCall = 0;
    scopeTransport.listInbox = vi.fn(async () => {
      listCall += 1;
      return listCall === 1
        ? {
            items: [
              {
                id: 'a1',
                event_id: 'ea1',
                tenant_id: 'ta',
                user_id: 'u1',
                category: 'orders',
                priority: 'NORMAL',
                title: 'A',
                body: 'A',
                read: false,
                created_at: '2026-06-01T00:00:00Z',
              },
            ],
            unread_count: 1,
            total: 1,
          }
        : {
            items: [
              {
                id: 'b1',
                event_id: 'eb1',
                tenant_id: 'tb',
                user_id: 'u2',
                category: 'orders',
                priority: 'NORMAL',
                title: 'B',
                body: 'B',
                read: false,
                created_at: '2026-06-01T00:00:00Z',
              },
            ],
            unread_count: 5,
            total: 1,
          };
    });
    scopeTransport.markRead = vi.fn(
      () =>
        new Promise<{ updated: number; unread_count: number }>((resolve) => {
          resolveMarkRead = resolve;
        }),
    );
    const scopeClient = new PushClient({ adapter: new MockPushAdapter(), transport: scopeTransport });
    let capturedMarkRead: ((ids: string[]) => Promise<void>) | null = null;

    function ScopeMarkReadProbe({ scope }: { scope: string }) {
      const inbox = useNotificationInbox({ enableStream: false, channelScope: scope });
      capturedMarkRead = inbox.markRead;
      return <span data-testid="scope-unread">{inbox.unreadCount}</span>;
    }

    const { rerender, unmount: unmountScope } = render(
      <PushProvider client={scopeClient} autoInit={false}>
        <ScopeMarkReadProbe scope="ta:u1" />
      </PushProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('scope-unread')).toHaveTextContent('1'));

    const staleMarkReadPromise = capturedMarkRead!(['a1']);
    rerender(
      <PushProvider client={scopeClient} autoInit={false}>
        <ScopeMarkReadProbe scope="tb:u2" />
      </PushProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('scope-unread')).toHaveTextContent('5'));

    // Late Tenant A markRead resolves with unread_count: 0 -> MUST be discarded!
    resolveMarkRead!({ updated: 1, unread_count: 0 });
    await staleMarkReadPromise;
    expect(screen.getByTestId('scope-unread')).toHaveTextContent('5');

    unmountScope();
    scopeClient.destroy();
  });

  it('infers and normalizes Service Worker scopes across subpath, nested, relative, absolute, and malformed URLs', () => {
    expect(inferSwScope('/sw.js')).toBe('/');
    expect(inferSwScope('/admin/sw.js')).toBe('/admin/');
    expect(inferSwScope('/admin/nested/sw.js')).toBe('/admin/nested/');
    expect(inferSwScope('/admin/v2/sw.js?v=1')).toBe('/admin/v2/');
    expect(inferSwScope('/admin/v2/sw.js?v=1#hash')).toBe('/admin/v2/');
    expect(inferSwScope('./sw.js')).toBe('./');
    expect(inferSwScope('./admin/sw.js')).toBe('./admin/');
    expect(inferSwScope('./nested/sw.js?v=2')).toBe('./nested/');
    expect(inferSwScope('sw.js')).toBe('./');
    expect(inferSwScope('sw.js?v=1')).toBe('./');
    expect(inferSwScope('admin/sw.js')).toBe('admin/');
    expect(inferSwScope('https://app.test/admin/sw.js')).toBe('/admin/');
    expect(inferSwScope('https://app.test/admin/nested/sw.js?v=3#top')).toBe('/admin/nested/');
    expect(inferSwScope('https://app.test/sw.js')).toBe('/');
    expect(inferSwScope('/admin/..')).toBe('/');
    expect(inferSwScope('/admin/%2e%2e')).toBe('/');
    expect(inferSwScope('/admin/nested/..')).toBe('/admin/');
    expect(inferSwScope('/admin/nested/%2e%2e')).toBe('/admin/');
    expect(inferSwScope('https://app.test/admin/..')).toBe('/');
    expect(inferSwScope('https://app.test/admin/nested/..')).toBe('/admin/');

    // Empty, dot-segment relative paths, protocol-relative, backslash, control-char, and non-HTTP schemes fall back safely to '/'
    expect(inferSwScope('')).toBe('/');
    expect(inferSwScope('   ')).toBe('/');
    expect(inferSwScope('admin/%2e%2e/sw.js')).toBe('/');
    expect(inferSwScope('admin/..//evil.com/sw.js')).toBe('/');
    expect(inferSwScope('./../sw.js')).toBe('/');
    expect(inferSwScope('././sw.js')).toBe('/');
    expect(inferSwScope('//evil.test/admin/sw.js')).toBe('/');
    expect(inferSwScope('/admin\\evil/sw.js')).toBe('/');
    expect(inferSwScope('/admin/sw.js\r\n')).toBe('/');
    expect(inferSwScope('/..//evil/sw.js')).toBe('/');
    expect(inferSwScope('javascript:alert(1)')).toBe('/');

    // normalizeScopeHref resolves against location and ensures trailing slash
    expect(normalizeScopeHref('https://app.test/admin')).toBe('https://app.test/admin/');
    expect(normalizeScopeHref('https://app.test/admin/')).toBe('https://app.test/admin/');
    expect(normalizeScopeHref('/admin')).toBe(`${window.location.origin}/admin/`);
    expect(normalizeScopeHref('/admin/')).toBe(`${window.location.origin}/admin/`);
    expect(normalizeScopeHref('/')).toBe(`${window.location.origin}/`);
  });

  it('VapidPushAdapter infers subpath /admin/ scope, ignores shadowing root SW, and avoids navigator.serviceWorker.ready deadlock', async () => {
    const originalNotification = globalThis.Notification;
    const originalSwDesc = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
    const neverResolvingReady = new Promise<ServiceWorkerRegistration>(() => undefined);

    const rootSubUnsubscribe = vi.fn(async () => true);
    const rootRegistration = {
      scope: 'https://app.test/',
      pushManager: {
        getSubscription: vi.fn(async () => ({
          endpoint: 'https://push.example/root-sub',
          toJSON: () => ({ keys: { p256dh: 'root_p256', auth: 'root_auth' } }),
          unsubscribe: rootSubUnsubscribe,
        })),
        subscribe: vi.fn(),
      },
    } as unknown as ServiceWorkerRegistration;

    const adminSubUnsubscribe = vi.fn(async () => true);
    let adminPushSub: PushSubscription | null = null;
    const adminSubscribe = vi.fn(async () => {
      adminPushSub = {
        endpoint: 'https://push.example/admin-sub',
        toJSON: () => ({ keys: { p256dh: 'admin_p256', auth: 'admin_auth' } }),
        unsubscribe: adminSubUnsubscribe,
      } as unknown as PushSubscription;
      return adminPushSub;
    });
    const adminRegistration = {
      scope: 'https://app.test/admin/',
      active: { state: 'activated' },
      pushManager: {
        getSubscription: vi.fn(async () => adminPushSub),
        subscribe: adminSubscribe,
      },
    } as unknown as ServiceWorkerRegistration;

    // Real listener-driven installing -> activating -> activated transition (no dead microtask race)
    const stateListeners = new Set<() => void>();
    const addListenerSpy = vi.fn((_type: string, fn: () => void) => {
      stateListeners.add(fn);
    });
    const removeListenerSpy = vi.fn((_type: string, fn: () => void) => {
      stateListeners.delete(fn);
    });
    const installingWorker = {
      state: 'installing',
      addEventListener: addListenerSpy,
      removeEventListener: removeListenerSpy,
    };
    const activatingAdminReg = {
      scope: 'https://app.test/admin/',
      active: null as unknown,
      installing: installingWorker as unknown,
      waiting: null as unknown,
      pushManager: {
        getSubscription: vi.fn(async () => adminPushSub),
        subscribe: adminSubscribe,
      },
    } as unknown as ServiceWorkerRegistration;

    const getRegistration = vi.fn(async () => rootRegistration);
    let allRegistrations: ServiceWorkerRegistration[] = [rootRegistration];
    const getRegistrations = vi.fn(async () => allRegistrations);
    const register = vi.fn(async () => activatingAdminReg);

    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      value: { permission: 'granted', requestPermission: vi.fn(async () => 'granted') },
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration,
        getRegistrations,
        register,
        ready: neverResolvingReady,
      },
    });

    try {
      const adapter = new VapidPushAdapter({ serviceWorkerUrl: '/admin/sw.js' });

      // getExistingSubscription ignores the shadowing root SW ('https://app.test/')
      expect(await adapter.getExistingSubscription()).toBeNull();
      expect(getRegistration).toHaveBeenCalledWith('/admin/');

      // subscribe() registers '/admin/sw.js' with inferred scope '/admin/' and waits on real statechange events
      let subSettled = false;
      const subPromise = adapter.subscribe('SGVsbG8').finally(() => {
        subSettled = true;
      });
      await waitFor(() => {
        expect(addListenerSpy).toHaveBeenCalledWith('statechange', expect.any(Function));
      });
      expect(subSettled).toBe(false);

      // Transition to 'activating' WITH reg.active assigned: MUST remain pending until 'activated'!
      installingWorker.state = 'activating';
      (activatingAdminReg as unknown as { active: unknown; installing: unknown }).active =
        installingWorker;
      (activatingAdminReg as unknown as { active: unknown; installing: unknown }).installing = null;
      for (const fn of stateListeners) fn();
      await Promise.resolve();
      await Promise.resolve();
      expect(subSettled).toBe(false);
      expect(removeListenerSpy).not.toHaveBeenCalled();

      // Transition to 'activated': resolves cleanly and removes listener without touching global `ready`
      installingWorker.state = 'activated';
      for (const fn of stateListeners) fn();
      const result = await subPromise;
      expect(register).toHaveBeenCalledWith('/admin/sw.js', { scope: '/admin/' });
      expect(result).toEqual({
        transport: 'web_vapid',
        subscription: {
          endpoint: 'https://push.example/admin-sub',
          keys: { p256dh: 'admin_p256', auth: 'admin_auth' },
        },
      });
      expect(removeListenerSpy).toHaveBeenCalledWith('statechange', expect.any(Function));
      expect(stateListeners.size).toBe(0);
      expect(rootRegistration.pushManager.subscribe).not.toHaveBeenCalled();

      // When both root and /admin/ exist in getRegistrations(), even if getRegistration('/admin/')
      // returns root SW, findExactScopedRegistration locates exact /admin/ registration
      allRegistrations = [rootRegistration, adminRegistration];
      const existing = await adapter.getExistingSubscription();
      expect(existing?.subscription?.endpoint).toBe('https://push.example/admin-sub');

      // unsubscribe() unsubscribes ONLY the /admin/ subscription, never the root SW subscription
      await adapter.unsubscribe();
      expect(adminSubUnsubscribe).toHaveBeenCalledTimes(1);
      expect(rootSubUnsubscribe).not.toHaveBeenCalled();

      // Backward compatibility: minimal mock omitting `.scope` and legacy mock returning `undefined` from `register()`
      const minimalReg = {
        pushManager: {
          getSubscription: vi.fn(async () => adminPushSub),
          subscribe: adminSubscribe,
        },
      } as unknown as ServiceWorkerRegistration;
      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: {
          getRegistration: vi.fn(async () => minimalReg),
          register: vi.fn(),
        },
      });
      expect((await adapter.getExistingSubscription())?.subscription?.endpoint).toBe(
        'https://push.example/admin-sub',
      );

      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: {
          getRegistration: vi.fn(async () => undefined),
          register: vi.fn(async () => undefined),
          ready: Promise.resolve(minimalReg),
        },
      });
      const legacyResult = await adapter.subscribe('SGVsbG8');
      expect(legacyResult.subscription?.endpoint).toBe('https://push.example/admin-sub');
    } finally {
      Object.defineProperty(globalThis, 'Notification', {
        configurable: true,
        value: originalNotification,
      });
      if (originalSwDesc) {
        Object.defineProperty(navigator, 'serviceWorker', originalSwDesc);
      } else {
        Reflect.deleteProperty(navigator, 'serviceWorker');
      }
    }
  });

  it('FcmPushAdapter infers subpath /admin/ scope, avoids root-SW shadowing, and avoids navigator.serviceWorker.ready deadlock', async () => {
    const originalNotification = globalThis.Notification;
    const originalSwDesc = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
    const neverResolvingReady = new Promise<ServiceWorkerRegistration>(() => undefined);

    const rootRegistration = {
      scope: 'https://app.test/',
      pushManager: {
        getSubscription: vi.fn(async () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/root' })),
      },
    } as unknown as ServiceWorkerRegistration;
    const adminRegistration = {
      scope: 'https://app.test/admin/',
      pushManager: {
        getSubscription: vi.fn(async () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/admin' })),
      },
    } as unknown as ServiceWorkerRegistration;

    const getRegistration = vi.fn(async () => rootRegistration);
    let allRegistrations: ServiceWorkerRegistration[] = [rootRegistration];
    const getRegistrations = vi.fn(async () => allRegistrations);
    const register = vi.fn(async () => adminRegistration);
    const getToken = vi.fn(async () => 'fcm-admin-token-42');

    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      value: { permission: 'granted', requestPermission: vi.fn(async () => 'granted') },
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration,
        getRegistrations,
        register,
        ready: neverResolvingReady,
      },
    });

    try {
      const fcm = new FcmPushAdapter({
        messaging: { app: 'admin-app' },
        messagingSdk: { getToken },
        vapidKey: 'vapid-admin-key',
        serviceWorkerUrl: '/admin/firebase-messaging-sw.js',
      });

      // Shadowing root SW must NOT satisfy getExistingSubscription() for /admin/
      expect(await fcm.getExistingSubscription()).toBeNull();
      expect(getRegistration).toHaveBeenCalledWith('/admin/');
      expect(getToken).not.toHaveBeenCalled();

      // subscribe() registers with inferred scope '/admin/' and returns without awaiting global ready
      const sub = await fcm.subscribe();
      expect(register).toHaveBeenCalledWith('/admin/firebase-messaging-sw.js', { scope: '/admin/' });
      expect(getToken).toHaveBeenCalledWith(
        { app: 'admin-app' },
        { vapidKey: 'vapid-admin-key', serviceWorkerRegistration: adminRegistration },
      );
      expect(sub).toEqual({ transport: 'fcm_web', token: 'fcm-admin-token-42' });

      // Fresh instance restores via getRegistrations() exact match even when getRegistration('/admin/') shadows with root
      allRegistrations = [rootRegistration, adminRegistration];
      const reloadedFcm = new FcmPushAdapter({
        messaging: { app: 'admin-app' },
        messagingSdk: { getToken },
        vapidKey: 'vapid-admin-key',
        serviceWorkerUrl: '/admin/firebase-messaging-sw.js',
      });
      expect(await reloadedFcm.getExistingSubscription()).toEqual({
        transport: 'fcm_web',
        token: 'fcm-admin-token-42',
      });
      expect(register).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(globalThis, 'Notification', {
        configurable: true,
        value: originalNotification,
      });
      if (originalSwDesc) {
        Object.defineProperty(navigator, 'serviceWorker', originalSwDesc);
      } else {
        Reflect.deleteProperty(navigator, 'serviceWorker');
      }
    }
  });

  it('isolates subpath /admin/ SW defaults and window-client tab focus across attachWebPushHandlers, templates/sw.js, and templates/firebase-messaging-sw.js', async () => {
    // 1. attachWebPushHandlers under registration.scope = 'https://app.test/admin/'
    const swListeners = new Map<string, (e: unknown) => void>();
    const showNotification = vi.fn(async () => undefined);
    const openWindow = vi.fn(async () => null);
    const pricingFocus = vi.fn(async () => ({}) as never);
    const pricingNavigate = vi.fn(async () => null);
    const pricingPostMessage = vi.fn();
    const prefixCollisionFocus = vi.fn(async () => ({}) as never);
    const prefixCollisionPostMessage = vi.fn();
    const adminFocus = vi.fn(async () => ({}) as never);
    const adminNavigate = vi.fn(async () => null);
    const adminPostMessage = vi.fn();

    let currentClients = [
      {
        url: 'https://app.test/pricing',
        focused: true,
        visibilityState: 'visible',
        focus: pricingFocus,
        navigate: pricingNavigate,
        postMessage: pricingPostMessage,
      },
      {
        url: 'https://app.test/administrator',
        focused: true,
        visibilityState: 'visible',
        focus: prefixCollisionFocus,
        navigate: vi.fn(async () => null),
        postMessage: prefixCollisionPostMessage,
      },
    ];

    const swSelf: ServiceWorkerScopeLike = {
      location: { origin: 'https://app.test' },
      registration: {
        scope: 'https://app.test/admin/',
        showNotification,
      },
      clients: {
        matchAll: vi.fn(async () => currentClients),
        openWindow,
      },
      addEventListener: (type, fn) => swListeners.set(type, fn),
      removeEventListener: (type) => swListeners.delete(type),
    };

    const detach = attachWebPushHandlers(swSelf, { indexedDB: null });

    // Push omitting clickPath/iconUrl/badgeUrl derives '/admin/' clickPath, omits icon/badge when
    // options.defaultIcon/defaultBadge are unspecified (backward compatible), and never relays to
    // public /pricing or /administrator tabs
    const pushPs: Promise<unknown>[] = [];
    swListeners.get('push')?.({
      data: {
        json: () => ({ title: 'Admin Alert', body: 'New order' }),
        text: () => '',
      },
      waitUntil: (p: Promise<unknown>) => pushPs.push(p),
    });
    // Evil clickPath falls back to scoped '/admin/' instead of root '/'
    swListeners.get('push')?.({
      data: {
        json: () => ({
          title: 'Security Check',
          body: 'Blocked redirect',
          clickPath: 'https://evil.example/phish',
        }),
        text: () => '',
      },
      waitUntil: (p: Promise<unknown>) => pushPs.push(p),
    });
    await Promise.all(pushPs);

    expect(showNotification).toHaveBeenNthCalledWith(
      1,
      'Admin Alert',
      expect.objectContaining({
        data: expect.objectContaining({ clickPath: '/admin/' }),
      }),
    );
    const firstNotifOpts = showNotification.mock.calls[0]?.[1] as
      | { icon?: string; badge?: string }
      | undefined;
    expect(firstNotifOpts?.icon).toBeUndefined();
    expect(firstNotifOpts?.badge).toBeUndefined();
    expect(showNotification).toHaveBeenNthCalledWith(
      2,
      'Security Check',
      expect.objectContaining({
        data: expect.objectContaining({ clickPath: '/admin/' }),
      }),
    );
    expect(pricingPostMessage).not.toHaveBeenCalled();
    expect(prefixCollisionPostMessage).not.toHaveBeenCalled();

    // notificationclick with only public /pricing & /administrator open -> opens new window, never hijacks public tab
    const clickPs1: Promise<unknown>[] = [];
    swListeners.get('notificationclick')?.({
      notification: { data: { clickPath: '/admin/orders/42' }, close: vi.fn() },
      waitUntil: (p: Promise<unknown>) => clickPs1.push(p),
    });
    await Promise.all(clickPs1);
    expect(pricingFocus).not.toHaveBeenCalled();
    expect(pricingNavigate).not.toHaveBeenCalled();
    expect(prefixCollisionFocus).not.toHaveBeenCalled();
    expect(openWindow).toHaveBeenCalledWith('https://app.test/admin/orders/42');

    // When an existing /admin/dashboard tab IS open alongside /pricing, focuses/navigates /admin/dashboard only
    currentClients = [
      ...currentClients,
      {
        url: 'https://app.test/admin/dashboard',
        focused: false,
        visibilityState: 'visible',
        focus: adminFocus,
        navigate: adminNavigate,
        postMessage: adminPostMessage,
      },
    ];
    const clickPs2: Promise<unknown>[] = [];
    swListeners.get('notificationclick')?.({
      notification: { data: { clickPath: '/admin/orders/42' }, close: vi.fn() },
      waitUntil: (p: Promise<unknown>) => clickPs2.push(p),
    });
    await Promise.all(clickPs2);
    expect(adminFocus).toHaveBeenCalledTimes(1);
    expect(adminNavigate).toHaveBeenCalledWith('https://app.test/admin/orders/42');
    expect(pricingFocus).not.toHaveBeenCalled();
    expect(openWindow).toHaveBeenCalledTimes(1);
    detach();

    // 2. templates/sw.js under registration.scope = 'https://app.test/admin/'
    const nodeRequire = createRequire(import.meta.url);
    const swTplSource = readFileSync(nodeRequire.resolve('../../templates/sw.js'), 'utf8');
    const tplListeners = new Map<string, (e: unknown) => void>();
    const tplShowNotif = vi.fn(async () => undefined);
    const tplOpenWindow = vi.fn(async () => null);
    const tplPricingFocus = vi.fn(async () => undefined);
    const tplPricingPost = vi.fn();
    const tplAdminFocus = vi.fn(async () => undefined);
    const tplAdminNav = vi.fn(async () => undefined);
    const tplAdminPost = vi.fn();
    let tplClients: Array<Record<string, unknown>> = [
      {
        url: 'https://app.test/pricing',
        focused: true,
        visibilityState: 'visible',
        focus: tplPricingFocus,
        navigate: vi.fn(async () => undefined),
        postMessage: tplPricingPost,
      },
      {
        url: 'https://app.test/administrator',
        focused: true,
        visibilityState: 'visible',
        focus: tplPricingFocus,
        navigate: vi.fn(async () => undefined),
        postMessage: tplPricingPost,
      },
    ];
    const tplSelf = {
      location: { origin: 'https://app.test' },
      addEventListener: (type: string, fn: (e: unknown) => void) => tplListeners.set(type, fn),
      registration: {
        scope: 'https://app.test/admin/',
        showNotification: tplShowNotif,
      },
      clients: {
        matchAll: async () => tplClients,
        openWindow: tplOpenWindow,
      },
    };
    // eslint-disable-next-line sonarjs/code-eval -- executing local repository SW template in isolated VM sandbox
    vm.runInNewContext(swTplSource, {
      self: tplSelf,
      navigator: {},
      URL,
      indexedDB: undefined,
      fetch: vi.fn(async () => new Response('', { status: 200 })),
      atob: globalThis.atob,
      Uint8Array,
      setTimeout,
      clearTimeout,
    });

    const tplPs: Promise<unknown>[] = [];
    tplListeners.get('push')?.({
      data: { json: () => ({ title: 'Admin Tpl', body: 'Hello' }), text: () => '' },
      waitUntil: (p: Promise<unknown>) => tplPs.push(p),
    });
    tplListeners.get('notificationclick')?.({
      notification: { data: { clickPath: '/admin/orders/42' }, close: vi.fn() },
      waitUntil: (p: Promise<unknown>) => tplPs.push(p),
    });
    await Promise.all(tplPs);

    expect(tplShowNotif).toHaveBeenCalledWith(
      'Admin Tpl',
      expect.objectContaining({
        icon: '/admin/icons/icon-192.png',
        badge: '/admin/icons/badge-72.png',
        data: expect.objectContaining({ clickPath: '/admin/' }),
      }),
    );
    expect(tplPricingPost).not.toHaveBeenCalled();
    expect(tplPricingFocus).not.toHaveBeenCalled();
    expect(tplOpenWindow).toHaveBeenCalledWith('https://app.test/admin/orders/42');

    // Focus existing /admin/dashboard tab when open
    tplClients = [
      ...tplClients,
      {
        url: 'https://app.test/admin/dashboard',
        focused: false,
        visibilityState: 'visible',
        focus: tplAdminFocus,
        navigate: tplAdminNav,
        postMessage: tplAdminPost,
      },
    ];
    const tplClickPs2: Promise<unknown>[] = [];
    tplListeners.get('notificationclick')?.({
      notification: { data: { clickPath: '/admin/orders/42' }, close: vi.fn() },
      waitUntil: (p: Promise<unknown>) => tplClickPs2.push(p),
    });
    await Promise.all(tplClickPs2);
    expect(tplAdminFocus).toHaveBeenCalledTimes(1);
    expect(tplAdminNav).toHaveBeenCalledWith('https://app.test/admin/orders/42');
    expect(tplPricingFocus).not.toHaveBeenCalled();

    // 3. templates/firebase-messaging-sw.js under registration.scope = 'https://app.test/admin/'
    const fcmTplSource = readFileSync(
      nodeRequire.resolve('../../templates/firebase-messaging-sw.js'),
      'utf8',
    );
    let fcmBgHandler: ((payload: Record<string, unknown>) => Promise<unknown>) | null = null;
    const fcmListeners = new Map<string, (e: unknown) => void>();
    const fcmShowNotif = vi.fn(async () => undefined);
    const fcmOpenWindow = vi.fn(async () => null);
    const fcmPricingFocus = vi.fn(async () => undefined);
    const fcmPricingPost = vi.fn();
    const fcmAdminFocus = vi.fn(async () => undefined);
    const fcmAdminNav = vi.fn(async () => undefined);
    let fcmClients: Array<Record<string, unknown>> = [
      {
        url: 'https://app.test/pricing',
        focused: true,
        visibilityState: 'visible',
        focus: fcmPricingFocus,
        navigate: vi.fn(async () => undefined),
        postMessage: fcmPricingPost,
      },
      {
        url: 'https://app.test/administrator',
        focused: true,
        visibilityState: 'visible',
        focus: fcmPricingFocus,
        navigate: vi.fn(async () => undefined),
        postMessage: fcmPricingPost,
      },
    ];
    const fcmSelf = {
      location: { origin: 'https://app.test' },
      addEventListener: (type: string, fn: (e: unknown) => void) => fcmListeners.set(type, fn),
      registration: {
        scope: 'https://app.test/admin/',
        showNotification: fcmShowNotif,
      },
      clients: {
        matchAll: async () => fcmClients,
        openWindow: fcmOpenWindow,
      },
    };
    // eslint-disable-next-line sonarjs/code-eval -- executing local repository SW template in isolated VM sandbox
    vm.runInNewContext(fcmTplSource, {
      self: fcmSelf,
      URL,
      indexedDB: undefined,
      fetch: vi.fn(async () => new Response('', { status: 200 })),
      setTimeout,
      clearTimeout,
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
      notification: { title: 'Admin FCM', body: 'New event' },
      data: { notificationId: 'evt_fcm_admin_1' },
    });
    expect(fcmShowNotif).toHaveBeenCalledWith(
      'Admin FCM',
      expect.objectContaining({
        icon: '/admin/icons/icon-192.png',
        badge: '/admin/icons/badge-72.png',
        data: expect.objectContaining({ clickPath: '/admin/' }),
      }),
    );
    expect(fcmPricingPost).not.toHaveBeenCalled();

    // Open-redirect clickPath in FCM falls back to scoped '/admin/'
    await fcmBgHandler!({
      notification: { title: 'Admin FCM Bad', body: 'Blocked' },
      data: { clickPath: 'https://evil.example/hijack' },
    });
    expect(fcmShowNotif).toHaveBeenLastCalledWith(
      'Admin FCM Bad',
      expect.objectContaining({
        data: expect.objectContaining({ clickPath: '/admin/' }),
      }),
    );

    const fcmClickPs1: Promise<unknown>[] = [];
    fcmListeners.get('notificationclick')?.({
      notification: { data: { clickPath: '/admin/orders/42' }, close: vi.fn() },
      waitUntil: (p: Promise<unknown>) => fcmClickPs1.push(p),
    });
    await Promise.all(fcmClickPs1);
    expect(fcmPricingFocus).not.toHaveBeenCalled();
    expect(fcmOpenWindow).toHaveBeenCalledWith('https://app.test/admin/orders/42');

    fcmClients = [
      ...fcmClients,
      {
        url: 'https://app.test/admin/dashboard',
        focused: false,
        visibilityState: 'visible',
        focus: fcmAdminFocus,
        navigate: fcmAdminNav,
        postMessage: vi.fn(),
      },
    ];
    const fcmClickPs2: Promise<unknown>[] = [];
    fcmListeners.get('notificationclick')?.({
      notification: { data: { clickPath: '/admin/orders/42' }, close: vi.fn() },
      waitUntil: (p: Promise<unknown>) => fcmClickPs2.push(p),
    });
    await Promise.all(fcmClickPs2);
    expect(fcmAdminFocus).toHaveBeenCalledTimes(1);
    expect(fcmAdminNav).toHaveBeenCalledWith('https://app.test/admin/orders/42');
    expect(fcmPricingFocus).not.toHaveBeenCalled();
  });

  it('handles SW waiting->redundant, active activating->activated, 10s activation timeout, and throwing addEventListener without leaking timers', async () => {
    const originalSwDesc = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
    try {
      // 1. Existing reg.active already in 'activating' state waits for 'activated'
      const activeListeners = new Set<() => void>();
      const activeWorker = {
        state: 'activating',
        addEventListener: vi.fn((_type: string, fn: () => void) => activeListeners.add(fn)),
        removeEventListener: vi.fn((_type: string, fn: () => void) => activeListeners.delete(fn)),
      };
      const activatingReg = {
        scope: 'https://app.test/admin/',
        active: activeWorker,
        installing: null,
        waiting: null,
      } as unknown as ServiceWorkerRegistration;
      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: {
          getRegistration: vi.fn(async () => activatingReg),
          register: vi.fn(),
        },
      });
      let activeSettled = false;
      const activePromise = ensureScopedSwRegistration('/admin/sw.js', '/admin/').finally(() => {
        activeSettled = true;
      });
      await waitFor(() => {
        expect(activeWorker.addEventListener).toHaveBeenCalledWith(
          'statechange',
          expect.any(Function),
        );
      });
      expect(activeSettled).toBe(false);
      activeWorker.state = 'activated';
      for (const fn of activeListeners) fn();
      expect(await activePromise).toBe(activatingReg);
      expect(activeWorker.removeEventListener).toHaveBeenCalledWith(
        'statechange',
        expect.any(Function),
      );
      expect(activeListeners.size).toBe(0);

      // 2. waiting -> redundant resolves cleanly and removes listener
      const waitingListeners = new Set<() => void>();
      const waitingWorker = {
        state: 'installed',
        addEventListener: vi.fn((_type: string, fn: () => void) => waitingListeners.add(fn)),
        removeEventListener: vi.fn((_type: string, fn: () => void) => waitingListeners.delete(fn)),
      };
      const waitingReg = {
        scope: 'https://app.test/admin/',
        active: null,
        installing: null,
        waiting: waitingWorker,
      } as unknown as ServiceWorkerRegistration;
      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: {
          getRegistration: vi.fn(async () => undefined),
          register: vi.fn(async () => waitingReg),
        },
      });
      let waitingSettled = false;
      const waitingPromise = ensureScopedSwRegistration('/admin/sw.js', '/admin/').finally(() => {
        waitingSettled = true;
      });
      await waitFor(() => {
        expect(waitingWorker.addEventListener).toHaveBeenCalledWith(
          'statechange',
          expect.any(Function),
        );
      });
      expect(waitingSettled).toBe(false);
      waitingWorker.state = 'redundant';
      for (const fn of waitingListeners) fn();
      expect(await waitingPromise).toBe(waitingReg);
      expect(waitingWorker.removeEventListener).toHaveBeenCalledWith(
        'statechange',
        expect.any(Function),
      );
      expect(waitingListeners.size).toBe(0);

      // 3. Activation timeout (10_000ms) resolves cleanly and removes listener, and throwing addEventListener clears timer
      vi.useFakeTimers();
      try {
        const timeoutListeners = new Set<() => void>();
        const stuckWorker = {
          state: 'installing',
          addEventListener: vi.fn((_type: string, fn: () => void) => timeoutListeners.add(fn)),
          removeEventListener: vi.fn((_type: string, fn: () => void) => timeoutListeners.delete(fn)),
        };
        const stuckReg = {
          scope: 'https://app.test/admin/',
          active: null,
          installing: stuckWorker,
          waiting: null,
        } as unknown as ServiceWorkerRegistration;
        Object.defineProperty(navigator, 'serviceWorker', {
          configurable: true,
          value: {
            getRegistration: vi.fn(async () => undefined),
            register: vi.fn(async () => stuckReg),
          },
        });
        let timeoutSettled = false;
        const timeoutPromise = ensureScopedSwRegistration('/admin/sw.js', '/admin/').finally(() => {
          timeoutSettled = true;
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(stuckWorker.addEventListener).toHaveBeenCalledWith(
          'statechange',
          expect.any(Function),
        );
        expect(timeoutSettled).toBe(false);
        await vi.advanceTimersByTimeAsync(9_999);
        expect(timeoutSettled).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(await timeoutPromise).toBe(stuckReg);
        expect(stuckWorker.removeEventListener).toHaveBeenCalledWith(
          'statechange',
          expect.any(Function),
        );
        expect(timeoutListeners.size).toBe(0);
        expect(vi.getTimerCount()).toBe(0);

        // 4. Synchronous addEventListener throw resolves cleanly without leaking the 10s timer
        const throwingWorker = {
          state: 'installing',
          addEventListener: vi.fn(() => {
            throw new Error('DOMException: listener rejected');
          }),
          removeEventListener: vi.fn(),
        };
        const throwingReg = {
          scope: 'https://app.test/admin/',
          active: null,
          installing: throwingWorker,
          waiting: null,
        } as unknown as ServiceWorkerRegistration;
        Object.defineProperty(navigator, 'serviceWorker', {
          configurable: true,
          value: {
            getRegistration: vi.fn(async () => undefined),
            register: vi.fn(async () => throwingReg),
          },
        });
        const resolved = await ensureScopedSwRegistration('/admin/sw.js', '/admin/');
        expect(resolved).toBe(throwingReg);
        expect(throwingWorker.addEventListener).toHaveBeenCalledTimes(1);
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    } finally {
      if (originalSwDesc) {
        Object.defineProperty(navigator, 'serviceWorker', originalSwDesc);
      } else {
        Reflect.deleteProperty(navigator, 'serviceWorker');
      }
    }
  });

  it('validates requestNotificationPermissionOrThrow error states and trims/falls back explicit whitespace adapter scope', async () => {
    const originalNotification = globalThis.Notification;
    const originalSwDesc = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
    try {
      // Notification undefined
      Object.defineProperty(globalThis, 'Notification', {
        configurable: true,
        value: undefined,
      });
      await expect(requestNotificationPermissionOrThrow()).rejects.toThrow(
        'Notification API is unavailable in this browser.',
      );

      // Permission denied
      Object.defineProperty(globalThis, 'Notification', {
        configurable: true,
        value: { permission: 'default', requestPermission: vi.fn(async () => 'denied') },
      });
      await expect(requestNotificationPermissionOrThrow()).rejects.toThrow(
        'Push notification permission was denied by the user.',
      );

      // Permission prompt dismissed ('default')
      Object.defineProperty(globalThis, 'Notification', {
        configurable: true,
        value: { permission: 'default', requestPermission: vi.fn(async () => 'default') },
      });
      await expect(requestNotificationPermissionOrThrow()).rejects.toThrow(
        'Push notification permission prompt was dismissed.',
      );

      // Adapter explicit whitespace scope trimming & blank-scope fallback
      Object.defineProperty(globalThis, 'Notification', {
        configurable: true,
        value: { permission: 'granted', requestPermission: vi.fn(async () => 'granted') },
      });
      const getRegistration = vi.fn(async () => undefined);
      const register = vi.fn(async (_url: string, opts?: RegistrationOptions) => ({
        scope: `https://app.test${opts?.scope ?? '/'}`,
        active: { state: 'activated' },
        pushManager: {
          getSubscription: vi.fn(async () => null),
          subscribe: vi.fn(async () => ({
            endpoint: 'https://push.example/custom',
            toJSON: () => ({ keys: { p256dh: 'p1', auth: 'a1' } }),
          })),
        },
      }));
      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: { getRegistration, register },
      });

      const vapidTrimmed = new VapidPushAdapter({
        serviceWorkerUrl: '/admin/sw.js',
        scope: '  /custom/  ',
      });
      await vapidTrimmed.subscribe('SGVsbG8');
      expect(getRegistration).toHaveBeenCalledWith('/custom/');
      expect(register).toHaveBeenCalledWith('/admin/sw.js', { scope: '/custom/' });

      const vapidBlankScope = new VapidPushAdapter({
        serviceWorkerUrl: '/admin/sw.js',
        scope: '   ',
      });
      await vapidBlankScope.subscribe('SGVsbG8');
      expect(getRegistration).toHaveBeenCalledWith('/admin/');
      expect(register).toHaveBeenCalledWith('/admin/sw.js', { scope: '/admin/' });

      const getToken = vi.fn(async () => 'fcm-custom-tok');
      const fcmTrimmed = new FcmPushAdapter({
        messaging: {},
        messagingSdk: { getToken },
        serviceWorkerUrl: '/admin/firebase-messaging-sw.js',
        scope: '  /custom/  ',
      });
      await fcmTrimmed.subscribe();
      expect(register).toHaveBeenCalledWith('/admin/firebase-messaging-sw.js', {
        scope: '/custom/',
      });

      const fcmBlankScope = new FcmPushAdapter({
        messaging: {},
        messagingSdk: { getToken },
        serviceWorkerUrl: '/admin/firebase-messaging-sw.js',
        scope: '   ',
      });
      await fcmBlankScope.subscribe();
      expect(register).toHaveBeenCalledWith('/admin/firebase-messaging-sw.js', {
        scope: '/admin/',
      });
    } finally {
      Object.defineProperty(globalThis, 'Notification', {
        configurable: true,
        value: originalNotification,
      });
      if (originalSwDesc) {
        Object.defineProperty(navigator, 'serviceWorker', originalSwDesc);
      } else {
        Reflect.deleteProperty(navigator, 'serviceWorker');
      }
    }
  });

  it('hardens isClientWithinScope, fail-closed empty/null origins, and firebase-messaging-sw.js origin/icon parity', async () => {
    // 1. Direct scope-security guards: non-trailing-slash '/admin' vs '/administrator', backslash/origin escape, empty origin
    expect(isClientWithinScope('https://app.test/administrator', '/admin')).toBe(false);
    expect(isClientWithinScope('https://app.test/admin', '/admin')).toBe(true);
    expect(isClientWithinScope('https://app.test/admin/orders', '/admin')).toBe(true);
    expect(isClientWithinScope('/\\evil.com/admin/', '/admin/')).toBe(false);
    expect(isClientWithinScope('/..//evil.com/admin/', '/admin/')).toBe(false);
    expect(isClientWithinScope('/admin/orders\r\n', '/admin/')).toBe(false);
    expect(hasExactOrigin('https://app.test/admin/', '')).toBe(false);
    expect(hasExactOrigin('https://app.test/admin/', 'null')).toBe(false);
    expect(hasExactOrigin('https://app.test/admin/', 'https://app.test')).toBe(true);

    // 2. attachWebPushHandlers fails closed when self.location.origin === '' (never posts to or focuses clients)
    const emptyOriginListeners = new Map<string, (e: unknown) => void>();
    const emptyOriginPosted: unknown[] = [];
    const emptyOriginFocus = vi.fn(async () => ({}) as never);
    const emptyOriginOpenWindow = vi.fn(async () => null);
    const emptyOriginSelf: ServiceWorkerScopeLike = {
      location: { origin: '' },
      registration: {
        scope: 'https://app.test/admin/',
        showNotification: vi.fn(async () => undefined),
      },
      clients: {
        matchAll: vi.fn(async () => [
          {
            url: 'https://app.test/admin/dashboard',
            focused: true,
            visibilityState: 'visible',
            focus: emptyOriginFocus,
            postMessage: (m: unknown) => emptyOriginPosted.push(m),
          },
        ]),
        openWindow: emptyOriginOpenWindow,
      },
      addEventListener: (type, fn) => emptyOriginListeners.set(type, fn),
      removeEventListener: (type) => emptyOriginListeners.delete(type),
    };
    const detachEmpty = attachWebPushHandlers(emptyOriginSelf, { indexedDB: null });
    const emptyPs: Promise<unknown>[] = [];
    emptyOriginListeners.get('push')?.({
      data: { json: () => ({ notificationId: 'evt_empty', title: 'Empty', body: 'Test' }), text: () => '' },
      waitUntil: (p: Promise<unknown>) => emptyPs.push(p),
    });
    emptyOriginListeners.get('notificationclick')?.({
      notification: { data: { clickPath: '/admin/orders' }, close: vi.fn() },
      waitUntil: (p: Promise<unknown>) => emptyPs.push(p),
    });
    await Promise.all(emptyPs);
    expect(emptyOriginPosted).toEqual([]);
    expect(emptyOriginFocus).not.toHaveBeenCalled();
    expect(emptyOriginOpenWindow).toHaveBeenCalledWith('/admin/orders');
    detachEmpty();

    // 3. templates/sw.js also fails closed when self.location.origin === ''
    const nodeRequire = createRequire(import.meta.url);
    const swTplSource = readFileSync(nodeRequire.resolve('../../templates/sw.js'), 'utf8');
    const swEmptyListeners = new Map<string, (e: unknown) => void>();
    const swEmptyPosted: unknown[] = [];
    const swEmptyFocus = vi.fn(async () => undefined);
    const swEmptyOpenWindow = vi.fn(async () => null);
    // eslint-disable-next-line sonarjs/code-eval -- executing local repository SW template in isolated VM sandbox
    vm.runInNewContext(swTplSource, {
      self: {
        location: { origin: '' },
        addEventListener: (type: string, fn: (e: unknown) => void) => swEmptyListeners.set(type, fn),
        registration: {
          scope: 'https://app.test/admin/',
          showNotification: vi.fn(async () => undefined),
        },
        clients: {
          matchAll: async () => [
            {
              url: 'https://app.test/admin/dashboard',
              focused: true,
              visibilityState: 'visible',
              focus: swEmptyFocus,
              postMessage: (m: unknown) => swEmptyPosted.push(m),
            },
          ],
          openWindow: swEmptyOpenWindow,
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
    });
    const swEmptyPs: Promise<unknown>[] = [];
    swEmptyListeners.get('push')?.({
      data: { json: () => ({ title: 'Empty Tpl', body: 'Body' }), text: () => '' },
      waitUntil: (p: Promise<unknown>) => swEmptyPs.push(p),
    });
    swEmptyListeners.get('notificationclick')?.({
      notification: { data: { clickPath: '/admin/orders' }, close: vi.fn() },
      waitUntil: (p: Promise<unknown>) => swEmptyPs.push(p),
    });
    await Promise.all(swEmptyPs);
    expect(swEmptyPosted).toEqual([]);
    expect(swEmptyFocus).not.toHaveBeenCalled();
    expect(swEmptyOpenWindow).toHaveBeenCalledWith('/admin/orders');

    // 4. templates/firebase-messaging-sw.js under opaque 'null' origin rejects https://abeta.invalid/steal -> '/admin/'
    //    and aligns icon URL policy to https: or loopback http:
    const fcmSource = readFileSync(
      nodeRequire.resolve('../../templates/firebase-messaging-sw.js'),
      'utf8',
    );
    const runFcmSandbox = (origin: string) => {
      let bgHandler: ((payload: Record<string, unknown>) => Promise<unknown>) | null = null;
      const listeners = new Map<string, (e: unknown) => void>();
      const showNotif = vi.fn(async () => undefined);
      const openWindow = vi.fn(async () => null);
      const clientFocus = vi.fn(async () => undefined);
      // eslint-disable-next-line sonarjs/code-eval -- executing local repository SW template in isolated VM sandbox
      vm.runInNewContext(fcmSource, {
        self: {
          location: { origin },
          addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
          registration: {
            scope: 'https://app.test/admin/',
            showNotification: showNotif,
          },
          clients: {
            matchAll: async () => [
              {
                url: 'https://app.test/admin/dashboard',
                focused: true,
                visibilityState: 'visible',
                focus: clientFocus,
                postMessage: vi.fn(),
              },
            ],
            openWindow,
          },
        },
        URL,
        indexedDB: undefined,
        fetch: vi.fn(async () => new Response('', { status: 200 })),
        setTimeout,
        clearTimeout,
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
      return { bgHandler: bgHandler!, listeners, showNotif, openWindow, clientFocus };
    };

    const nullFcm = runFcmSandbox('null');
    await nullFcm.bgHandler({
      notification: { title: 'Opaque', body: 'Guard', icon: 'http://app.test/insecure.png' },
      data: { clickPath: 'https://abeta.invalid/steal' },
    });
    expect(nullFcm.showNotif).toHaveBeenLastCalledWith(
      'Opaque',
      expect.objectContaining({
        icon: '/admin/icons/icon-192.png',
        data: expect.objectContaining({ clickPath: '/admin/' }),
      }),
    );
    await nullFcm.bgHandler({
      notification: { title: 'Loopback', body: 'Dev', icon: 'http://localhost:3000/dev-icon.png' },
      data: { clickPath: '/admin/orders' },
    });
    expect(nullFcm.showNotif).toHaveBeenLastCalledWith(
      'Loopback',
      expect.objectContaining({
        icon: 'http://localhost:3000/dev-icon.png',
        data: expect.objectContaining({ clickPath: '/admin/orders' }),
      }),
    );

    // 5. templates/firebase-messaging-sw.js under empty '' origin handles relative '/admin/orders' cleanly without throwing
    const emptyFcm = runFcmSandbox('');
    await emptyFcm.bgHandler({
      notification: { title: 'EmptyOrigin', body: 'Relative', icon: '/admin/custom.png' },
      data: { clickPath: '/admin/orders' },
    });
    expect(emptyFcm.showNotif).toHaveBeenLastCalledWith(
      'EmptyOrigin',
      expect.objectContaining({
        icon: '/admin/custom.png',
        data: expect.objectContaining({ clickPath: '/admin/orders' }),
      }),
    );
    await emptyFcm.bgHandler({
      notification: { title: 'EmptyOriginAbs', body: 'Blocked' },
      data: { clickPath: 'https://abeta.invalid/steal' },
    });
    expect(emptyFcm.showNotif).toHaveBeenLastCalledWith(
      'EmptyOriginAbs',
      expect.objectContaining({
        data: expect.objectContaining({ clickPath: '/admin/' }),
      }),
    );
    const emptyFcmClickPs: Promise<unknown>[] = [];
    emptyFcm.listeners.get('notificationclick')?.({
      notification: { data: { clickPath: '/admin/orders' }, close: vi.fn() },
      waitUntil: (p: Promise<unknown>) => emptyFcmClickPs.push(p),
    });
    await Promise.all(emptyFcmClickPs);
    expect(emptyFcm.clientFocus).not.toHaveBeenCalled();
    expect(emptyFcm.openWindow).toHaveBeenCalledWith('/admin/orders');
  });

  it('recovers when client.focus() throws mid-notificationclick by trying the next in-scope tab or falling back to openWindow', async () => {
    // 1. attachWebPushHandlers: first ranked tab throws -> focuses second tab; all throw -> openWindow
    const swListeners = new Map<string, (e: unknown) => void>();
    const openWindow = vi.fn(async () => null);
    const closingFocus = vi.fn(async () => {
      throw new Error('Window closed');
    });
    const backupFocus = vi.fn(async () => ({}) as never);
    const backupNavigate = vi.fn(async () => null);
    let swClients = [
      {
        url: 'https://app.test/admin/tab1',
        focused: true,
        visibilityState: 'visible',
        focus: closingFocus,
        navigate: vi.fn(async () => null),
        postMessage: vi.fn(),
      },
      {
        url: 'https://app.test/admin/tab2',
        focused: false,
        visibilityState: 'visible',
        focus: backupFocus,
        navigate: backupNavigate,
        postMessage: vi.fn(),
      },
    ];
    const detach = attachWebPushHandlers(
      {
        location: { origin: 'https://app.test' },
        registration: {
          scope: 'https://app.test/admin/',
          showNotification: vi.fn(async () => undefined),
        },
        clients: {
          matchAll: vi.fn(async () => swClients),
          openWindow,
        },
        addEventListener: (type, fn) => swListeners.set(type, fn),
        removeEventListener: (type) => swListeners.delete(type),
      },
      { indexedDB: null },
    );

    const clickPs1: Promise<unknown>[] = [];
    swListeners.get('notificationclick')?.({
      notification: { data: { clickPath: '/admin/orders/7' }, close: vi.fn() },
      waitUntil: (p: Promise<unknown>) => clickPs1.push(p),
    });
    await Promise.all(clickPs1);
    expect(closingFocus).toHaveBeenCalledTimes(1);
    expect(backupFocus).toHaveBeenCalledTimes(1);
    expect(backupNavigate).toHaveBeenCalledWith('https://app.test/admin/orders/7');
    expect(openWindow).not.toHaveBeenCalled();

    swClients = [swClients[0]!];
    const clickPs2: Promise<unknown>[] = [];
    swListeners.get('notificationclick')?.({
      notification: { data: { clickPath: '/admin/orders/7' }, close: vi.fn() },
      waitUntil: (p: Promise<unknown>) => clickPs2.push(p),
    });
    await Promise.all(clickPs2);
    expect(openWindow).toHaveBeenCalledWith('https://app.test/admin/orders/7');
    detach();

    // 2. templates/sw.js and templates/firebase-messaging-sw.js also fall through cleanly
    const nodeRequire = createRequire(import.meta.url);
    for (const templateRel of ['../../templates/sw.js', '../../templates/firebase-messaging-sw.js']) {
      const tplSource = readFileSync(nodeRequire.resolve(templateRel), 'utf8');
      const tplListeners = new Map<string, (e: unknown) => void>();
      const tplOpenWindow = vi.fn(async () => null);
      const tplClosingFocus = vi.fn(async () => {
        throw new Error('Tab closed');
      });
      const tplSecondFocus = vi.fn(async () => undefined);
      const tplSecondNav = vi.fn(async () => undefined);
      let tplClients: Array<Record<string, unknown>> = [
        {
          url: 'https://app.test/admin/tab1',
          focused: true,
          visibilityState: 'visible',
          focus: tplClosingFocus,
          navigate: vi.fn(async () => undefined),
          postMessage: vi.fn(),
        },
        {
          url: 'https://app.test/admin/tab2',
          focused: false,
          visibilityState: 'visible',
          focus: tplSecondFocus,
          navigate: tplSecondNav,
          postMessage: vi.fn(),
        },
      ];
      // eslint-disable-next-line sonarjs/code-eval -- executing local repository SW template in isolated VM sandbox
      vm.runInNewContext(tplSource, {
        self: {
          location: { origin: 'https://app.test' },
          addEventListener: (type: string, fn: (e: unknown) => void) => tplListeners.set(type, fn),
          registration: {
            scope: 'https://app.test/admin/',
            showNotification: vi.fn(async () => undefined),
          },
          clients: {
            matchAll: async () => tplClients,
            openWindow: tplOpenWindow,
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
        importScripts: () => undefined,
        firebase: {
          initializeApp: () => undefined,
          messaging: () => ({ onBackgroundMessage: () => undefined }),
        },
      });

      const psA: Promise<unknown>[] = [];
      tplListeners.get('notificationclick')?.({
        notification: { data: { clickPath: '/admin/orders/9' }, close: vi.fn() },
        waitUntil: (p: Promise<unknown>) => psA.push(p),
      });
      await Promise.all(psA);
      expect(tplClosingFocus).toHaveBeenCalledTimes(1);
      expect(tplSecondFocus).toHaveBeenCalledTimes(1);
      expect(tplSecondNav).toHaveBeenCalledWith('https://app.test/admin/orders/9');
      expect(tplOpenWindow).not.toHaveBeenCalled();

      tplClients = [tplClients[0]!];
      const psB: Promise<unknown>[] = [];
      tplListeners.get('notificationclick')?.({
        notification: { data: { clickPath: '/admin/orders/9' }, close: vi.fn() },
        waitUntil: (p: Promise<unknown>) => psB.push(p),
      });
      await Promise.all(psB);
      expect(tplOpenWindow).toHaveBeenCalledWith('https://app.test/admin/orders/9');
    }
  });

  it('partitions abeta_push_meta IndexedDB by scopePath with legacy root fallback only and preserves subpath apiBaseUrl', async () => {
    const storeMap = new Map<string, unknown>();
    const fakeIdb = {
      open: () => {
        const req: Record<string, unknown> = {};
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => undefined,
          close: () => undefined,
          transaction: () => {
            const tx: Record<string, unknown> = {};
            const store = {
              put: (val: unknown, key: string) => {
                storeMap.set(key, val);
                queueMicrotask(() => (tx.oncomplete as (() => void) | undefined)?.());
                return {};
              },
              get: (key: string) => {
                const getReq: Record<string, unknown> = { result: storeMap.get(key) };
                queueMicrotask(() => (getReq.onsuccess as (() => void) | undefined)?.());
                return getReq;
              },
              delete: (key: string) => {
                storeMap.delete(key);
                queueMicrotask(() => (tx.oncomplete as (() => void) | undefined)?.());
                return {};
              },
            };
            return Object.assign(tx, { objectStore: () => store });
          },
        };
        req.result = db;
        queueMicrotask(() => (req.onsuccess as (() => void) | undefined)?.());
        return req;
      },
    } as unknown as IDBFactory;

    // 1. Legacy 'device' record falls back ONLY when scopePath === '/', NEVER for '/admin/'
    storeMap.set('device', {
      deviceId: 'legacy_root_dev',
      platform: 'web_desktop',
      apiOrigin: 'https://legacy.example.com',
    });
    expect((await readPushDeviceMeta(fakeIdb, '/'))?.deviceId).toBe('legacy_root_dev');
    expect(await readPushDeviceMeta(fakeIdb, '/admin/')).toBeNull();

    // 2. Scope-partitioned writes never clobber sibling scopes and preserve subpath apiBaseUrl
    await persistPushDeviceMeta(
      {
        deviceId: 'pub_dev_1',
        platform: 'web_desktop',
        vapidPublicKey: 'PUB_KEY',
        apiOrigin: 'https://app.example.com',
      },
      fakeIdb,
      '/',
    );
    await persistPushDeviceMeta(
      {
        deviceId: 'admin_dev_2',
        platform: 'web_android',
        vapidPublicKey: 'ADMIN_KEY',
        apiBaseUrl: 'https://app.example.com/api/admin/',
      },
      fakeIdb,
      '/admin',
    );
    expect(storeMap.has('device:/')).toBe(true);
    expect(storeMap.has('device:/admin/')).toBe(true);

    const rootMeta = await readPushDeviceMeta(fakeIdb, '/');
    const adminMeta = await readPushDeviceMeta(fakeIdb, '/admin/');
    expect(rootMeta?.deviceId).toBe('pub_dev_1');
    expect(adminMeta).toEqual({
      deviceId: 'admin_dev_2',
      platform: 'web_android',
      vapidPublicKey: 'ADMIN_KEY',
      apiOrigin: 'https://app.example.com',
      apiBaseUrl: 'https://app.example.com/api/admin',
    });

    // 3. Clearing '/admin/' leaves '/' and legacy 'device' intact; clearing '/' leaves '/admin/' intact
    await clearPushDeviceMeta(fakeIdb, '/admin/');
    expect(await readPushDeviceMeta(fakeIdb, '/admin/')).toBeNull();
    expect((await readPushDeviceMeta(fakeIdb, '/'))?.deviceId).toBe('pub_dev_1');

    await persistPushDeviceMeta(
      { deviceId: 'admin_dev_3', platform: 'web_desktop', apiBaseUrl: 'https://app.example.com/api/admin' },
      fakeIdb,
      '/admin/',
    );
    await clearPushDeviceMeta(fakeIdb, '/');
    expect(await readPushDeviceMeta(fakeIdb, '/')).toBeNull();
    expect(storeMap.has('device')).toBe(false);
    expect((await readPushDeviceMeta(fakeIdb, '/admin/'))?.deviceId).toBe('admin_dev_3');

    // 4. Dual PushClient instances ('/' and '/admin/') persist and clear independently with subpath BFF baseUrl
    const prevIdb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
    Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: fakeIdb });
    try {
      const { transport: pubTransport } = createMemoryTransport();
      pubTransport.getStreamUrl = () => 'https://app.example.com/api/v1/notifications/stream';
      const { transport: adminTransport } = createMemoryTransport();
      adminTransport.getStreamUrl = () => 'https://app.example.com/api/admin/api/v1/notifications/stream';

      const pubClient = new PushClient({
        adapter: new MockPushAdapter({ scope: '/' }),
        transport: pubTransport,
        deviceIdStorageKey: 'pub_push_dev_id',
      });
      const adminClient = new PushClient({
        adapter: new MockPushAdapter({ scope: '/admin' }),
        transport: adminTransport,
        deviceIdStorageKey: 'admin_push_dev_id',
      });

      await waitFor(async () => {
        const mPub = await readPushDeviceMeta(fakeIdb, '/');
        const mAdmin = await readPushDeviceMeta(fakeIdb, '/admin/');
        expect(mPub?.deviceId).toBe(pubClient.getSnapshot().deviceId);
        expect(mAdmin?.deviceId).toBe(adminClient.getSnapshot().deviceId);
        expect(mAdmin?.apiBaseUrl).toBe('https://app.example.com/api/admin');
      });

      await adminClient.unsubscribe();
      expect(await readPushDeviceMeta(fakeIdb, '/admin/')).toBeNull();
      expect((await readPushDeviceMeta(fakeIdb, '/'))?.deviceId).toBe(pubClient.getSnapshot().deviceId);

      pubClient.destroy();
      adminClient.destroy();
    } finally {
      if (prevIdb) Object.defineProperty(globalThis, 'indexedDB', prevIdb);
      else Reflect.deleteProperty(globalThis, 'indexedDB');
    }
  });

  it('prevents cross-app SW message spoofing, rejects "sw" sentinel device_id, and supports excludeScopePaths across attachWebPushHandlers and templates', async () => {
    // 1. PushClient & VapidPushAdapter isolate relayed messages by scopePath and event.source.scriptURL
    const swListeners = new Set<(e: MessageEvent) => void>();
    const prevSw = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        addEventListener: (_type: string, fn: (e: MessageEvent) => void) => swListeners.add(fn),
        removeEventListener: (_type: string, fn: (e: MessageEvent) => void) => swListeners.delete(fn),
      },
    });
    try {
      const { transport: adminTransport, receipts: adminReceipts } = createMemoryTransport();
      const adminRegSpy = vi.spyOn(adminTransport, 'registerDevice');
      const adminReceiptSpy = vi.spyOn(adminTransport, 'recordReceipt');
      const adminAdapter = new VapidPushAdapter({ serviceWorkerUrl: '/admin/sw.js' });
      const adminFg: string[] = [];
      const offAdminFg = adminAdapter.onForegroundMessage((p) => adminFg.push(p.title));
      const adminClient = new PushClient({
        adapter: adminAdapter,
        transport: adminTransport,
        deviceIdStorageKey: 'admin_relay_dev',
      });

      const rootFg: string[] = [];
      const rootAdapter = new VapidPushAdapter({ serviceWorkerUrl: '/sw.js' });
      const offRootFg = rootAdapter.onForegroundMessage((p) => rootFg.push(p.title));

      for (const fn of swListeners) {
        // Root /sw.js posting scopePath '/' -> MUST be ignored by /admin/ client & adapter
        fn({
          origin: window.location.origin,
          source: { scriptURL: `${window.location.origin}/sw.js` },
          data: {
            type: DEFAULT_FOREGROUND_MESSAGE_TYPE,
            scopePath: '/',
            payload: { title: 'Public Promo', body: '' },
          },
        } as unknown as MessageEvent);
        // Root /sw.js attempting to spoof scopePath '/admin/' -> MUST be rejected via event.source.scriptURL!
        fn({
          origin: window.location.origin,
          source: { scriptURL: `${window.location.origin}/sw.js` },
          data: {
            type: DEFAULT_SUBSCRIPTION_ROTATED_MESSAGE_TYPE,
            scopePath: '/admin/',
            device_id: 'pub_dev',
            subscription: {
              endpoint: 'https://fcm.googleapis.com/fcm/send/spoofed',
              keys: { p256dh: 'p', auth: 'a' },
            },
          },
        } as unknown as MessageEvent);
        // Unscoped message (no scopePath, no source) -> MUST fail closed for /admin/ client!
        fn({
          origin: window.location.origin,
          data: {
            type: DEFAULT_RECEIPT_MESSAGE_TYPE,
            receipt: { event_id: 'evt_unscoped', status: 'delivered' },
          },
        } as unknown as MessageEvent);
        // Authentic /admin/sw.js message with legacy 'sw' sentinel device_id -> accepted by /admin/, sentinel replaced with real client deviceId, ignored by root '/'!
        fn({
          origin: window.location.origin,
          source: { scriptURL: `${window.location.origin}/admin/sw.js` },
          data: {
            type: DEFAULT_FOREGROUND_MESSAGE_TYPE,
            scopePath: '/admin/',
            payload: { title: 'Admin Incident', body: '' },
          },
        } as unknown as MessageEvent);
        fn({
          origin: window.location.origin,
          source: { scriptURL: `${window.location.origin}/admin/sw.js` },
          data: {
            type: DEFAULT_RECEIPT_MESSAGE_TYPE,
            scopePath: '/admin/',
            receipt: { event_id: 'evt_admin_sentinel', device_id: 'sw', status: 'clicked' },
          },
        } as unknown as MessageEvent);
        fn({
          origin: window.location.origin,
          source: { scriptURL: `${window.location.origin}/admin/sw.js` },
          data: {
            type: DEFAULT_SUBSCRIPTION_ROTATED_MESSAGE_TYPE,
            scopePath: '/admin/',
            device_id: 'sw',
            platform: 'web_desktop',
            subscription: {
              endpoint: 'https://fcm.googleapis.com/fcm/send/admin-rot-real',
              keys: { p256dh: 'ap', auth: 'aa' },
            },
          },
        } as unknown as MessageEvent);
      }

      await waitFor(() => {
        expect(adminReceipts).toEqual([{ event_id: 'evt_admin_sentinel', status: 'clicked' }]);
        expect(adminRegSpy).toHaveBeenCalledTimes(1);
      });
      expect(adminReceiptSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          event_id: 'evt_admin_sentinel',
          device_id: adminClient.getSnapshot().deviceId,
          status: 'clicked',
        }),
      );
      expect(adminReceiptSpy.mock.calls[0]?.[0].device_id).not.toBe('sw');
      expect(adminRegSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          device_id: adminClient.getSnapshot().deviceId,
          subscription: expect.objectContaining({
            endpoint: 'https://fcm.googleapis.com/fcm/send/admin-rot-real',
          }),
        }),
      );
      expect(adminRegSpy.mock.calls[0]?.[0].device_id).not.toBe('sw');
      expect(adminFg).toEqual(['Admin Incident']);
      expect(rootFg).toEqual(['Public Promo']);

      offAdminFg();
      offRootFg();
      adminClient.destroy();
    } finally {
      if (prevSw) Object.defineProperty(navigator, 'serviceWorker', prevSw);
      else Reflect.deleteProperty(navigator, 'serviceWorker');
    }

    // 2. Root SW with excludeScopePaths: ['/admin/'] never steals focus from or posts into /admin/* tabs,
    //    AND omits 'sw' sentinel + skips unauthenticated PUT /devices when IDB metadata is missing
    const swListenersMap = new Map<string, (e: unknown) => void>();
    const adminPosted: unknown[] = [];
    const adminFocus = vi.fn(async () => ({}) as never);
    const pubPosted: unknown[] = [];
    const pubFocus = vi.fn(async () => ({}) as never);
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('', { status: 200 }));
    let clientsList = [
      {
        url: 'https://app.test/admin/dashboard',
        focused: true,
        visibilityState: 'visible',
        focus: adminFocus,
        navigate: vi.fn(async () => null),
        postMessage: (m: unknown) => adminPosted.push(m),
      },
      {
        url: 'https://app.test/administrator',
        focused: false,
        visibilityState: 'visible',
        focus: pubFocus,
        navigate: vi.fn(async () => null),
        postMessage: (m: unknown) => pubPosted.push(m),
      },
    ];
    const detachRoot = attachWebPushHandlers(
      {
        location: { origin: 'https://app.test' },
        registration: {
          scope: 'https://app.test/',
          showNotification: vi.fn(async () => undefined),
        },
        clients: {
          matchAll: vi.fn(async () => clientsList),
          openWindow: vi.fn(async () => null),
        },
        addEventListener: (type, fn) => swListenersMap.set(type, fn),
        removeEventListener: (type) => swListenersMap.delete(type),
      },
      {
        excludeScopePaths: ['/admin'],
        apiBaseUrl: 'https://app.test/api/public',
        indexedDB: null,
        fetchFn: fetchMock,
      },
    );

    const ps1: Promise<unknown>[] = [];
    swListenersMap.get('push')?.({
      data: {
        json: () => ({ notificationId: 'evt_no_idb', title: 'Pub', body: 'Hello' }),
        text: () => '',
      },
      waitUntil: (p: Promise<unknown>) => ps1.push(p),
    });
    swListenersMap.get('notificationclick')?.({
      notification: { data: { clickPath: '/pricing', eventId: 'evt_no_idb' }, close: vi.fn() },
      waitUntil: (p: Promise<unknown>) => ps1.push(p),
    });
    await Promise.all(ps1);

    expect(adminPosted).toEqual([]);
    expect(adminFocus).not.toHaveBeenCalled();
    expect(pubFocus).toHaveBeenCalledTimes(1);
    // Relayed receipt omits bogus 'sw' device_id when IDB metadata is absent
    const relayedReceipt = pubPosted.find(
      (m) => (m as { type?: string }).type === DEFAULT_RECEIPT_MESSAGE_TYPE,
    ) as { scopePath?: string; receipt?: { device_id?: string } } | undefined;
    expect(relayedReceipt?.scopePath).toBe('/');
    expect(relayedReceipt?.receipt?.device_id).toBeUndefined();

    // No open clients + missing deviceId -> skips direct PUT /devices (never corrupts backend with 'sw')
    clientsList = [];
    const ps2: Promise<unknown>[] = [];
    swListenersMap.get('pushsubscriptionchange')?.({
      newSubscription: {
        endpoint: 'https://fcm.googleapis.com/fcm/send/no-dev-id',
        toJSON: () => ({ keys: { p256dh: 'p1', auth: 'a1' } }),
      },
      waitUntil: (p: Promise<unknown>) => ps2.push(p),
    });
    await Promise.all(ps2);
    expect(fetchMock).not.toHaveBeenCalled();
    detachRoot();
  });

  it('enforces scopePath confinement, parallel click receipts, subpath apiBaseUrl fallback, trailing-slash scope normalization, strict isWorkerActivated, and templates/sw.js actions', async () => {
    // 1. Trailing-slash scope normalization ('/admin' -> '/admin/') and strict isWorkerActivated (waits on 'installed', not just 'activating')
    const originalSwDesc = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
    try {
      const listeners = new Set<() => void>();
      const installedActiveWorker = {
        state: 'installed',
        addEventListener: vi.fn((_t: string, fn: () => void) => listeners.add(fn)),
        removeEventListener: vi.fn((_t: string, fn: () => void) => listeners.delete(fn)),
      };
      const reg = {
        scope: 'https://app.test/admin/',
        active: installedActiveWorker,
        installing: null,
        waiting: null,
      } as unknown as ServiceWorkerRegistration;
      const getRegistration = vi.fn(async () => undefined);
      const register = vi.fn(async () => reg);
      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: { getRegistration, register },
      });

      const adapter = new VapidPushAdapter({ serviceWorkerUrl: '/admin/sw.js', scope: '/admin' });
      expect(adapter.scope).toBe('/admin/');

      let settled = false;
      const regPromise = ensureScopedSwRegistration('/admin/sw.js', '/admin').finally(() => {
        settled = true;
      });
      await waitFor(() => expect(installedActiveWorker.addEventListener).toHaveBeenCalled());
      expect(getRegistration).toHaveBeenCalledWith('/admin/');
      expect(register).toHaveBeenCalledWith('/admin/sw.js', { scope: '/admin/' });
      expect(settled).toBe(false);

      installedActiveWorker.state = 'activated';
      for (const fn of listeners) fn();
      expect(await regPromise).toBe(reg);
    } finally {
      if (originalSwDesc) Object.defineProperty(navigator, 'serviceWorker', originalSwDesc);
      else Reflect.deleteProperty(navigator, 'serviceWorker');
    }

    // 2. Scope confinement under /admin/sw.js + concurrent focus/openWindow with slow receipt fetch + subpath apiBaseUrl
    const storeMap = new Map<string, unknown>([
      [
        'device:/admin/',
        {
          deviceId: 'admin_dev_99',
          platform: 'web_desktop',
          apiBaseUrl: 'https://app.test/api/admin',
        },
      ],
    ]);
    const fakeIdb = {
      open: () => {
        const req: Record<string, unknown> = {};
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => undefined,
          close: () => undefined,
          transaction: () => {
            const tx: Record<string, unknown> = {};
            const store = {
              get: (key: string) => {
                const getReq: Record<string, unknown> = { result: storeMap.get(key) };
                queueMicrotask(() => (getReq.onsuccess as (() => void) | undefined)?.());
                return getReq;
              },
            };
            return Object.assign(tx, { objectStore: () => store });
          },
        };
        req.result = db;
        queueMicrotask(() => (req.onsuccess as (() => void) | undefined)?.());
        return req;
      },
    } as unknown as IDBFactory;

    let releaseReceiptFetch: (() => void) | null = null;
    const receiptUrls: string[] = [];
    const slowFetch = vi.fn<typeof fetch>(async (url) => {
      receiptUrls.push(String(url));
      await new Promise<void>((resolve) => {
        releaseReceiptFetch = resolve;
      });
      return new Response('', { status: 200 });
    });

    const swListeners = new Map<string, (e: unknown) => void>();
    const openWindow = vi.fn(async () => null);
    const detach = attachWebPushHandlers(
      {
        location: { origin: 'https://app.test' },
        registration: {
          scope: 'https://app.test/admin/',
          showNotification: vi.fn(async () => undefined),
        },
        clients: {
          matchAll: vi.fn(async () => []),
          openWindow,
        },
        addEventListener: (type, fn) => swListeners.set(type, fn),
        removeEventListener: (type) => swListeners.delete(type),
      },
      { indexedDB: fakeIdb, fetchFn: slowFetch },
    );

    // Out-of-scope clickPaths ('/#profile', '/invoices', '/administrator', '/admin/../invoices', 'https://app.test/pricing')
    // MUST stay confined to '/admin/' AND openWindow MUST run concurrently BEFORE slow receipt fetch resolves!
    const clickWaitPs: Promise<unknown>[] = [];
    swListeners.get('notificationclick')?.({
      notification: { data: { clickPath: '/#profile', eventId: 'evt_parallel_1' }, close: vi.fn() },
      waitUntil: (p: Promise<unknown>) => clickWaitPs.push(p),
    });
    await waitFor(() => {
      expect(openWindow).toHaveBeenCalledWith('https://app.test/admin/');
      expect(releaseReceiptFetch).not.toBeNull();
    });
    releaseReceiptFetch!();
    await Promise.all(clickWaitPs);
    expect(receiptUrls).toEqual(['https://app.test/api/admin/api/v1/push/receipts']);

    for (const outOfScope of ['/invoices', '/administrator/x', '/admin/../invoices', 'https://app.test/pricing']) {
      const pList: Promise<unknown>[] = [];
      swListeners.get('notificationclick')?.({
        notification: { data: { clickPath: outOfScope }, close: vi.fn() },
        waitUntil: (p: Promise<unknown>) => pList.push(p),
      });
      await Promise.all(pList);
      expect(openWindow).toHaveBeenLastCalledWith('https://app.test/admin/');
    }
    detach();

    // 3. templates/sw.js parity: payload.actions + event.action, scope confinement, excludeScopePaths, & subpath apiBaseUrl
    const nodeRequire = createRequire(import.meta.url);
    const swTplSource = readFileSync(nodeRequire.resolve('../../templates/sw.js'), 'utf8');
    const tplListeners = new Map<string, (e: unknown) => void>();
    const tplShowNotif = vi.fn(async () => undefined);
    const tplOpenWindow = vi.fn(async () => null);
    const tplFetch = vi.fn(async () => new Response('', { status: 200 }));
    // eslint-disable-next-line sonarjs/code-eval -- executing local repository SW template in isolated VM sandbox
    vm.runInNewContext(swTplSource, {
      self: {
        location: { origin: 'https://app.test' },
        addEventListener: (type: string, fn: (e: unknown) => void) => tplListeners.set(type, fn),
        registration: {
          scope: 'https://app.test/admin/',
          showNotification: tplShowNotif,
        },
        clients: {
          matchAll: async () => [],
          openWindow: tplOpenWindow,
        },
      },
      navigator: {},
      URL,
      indexedDB: fakeIdb,
      fetch: tplFetch,
      atob: globalThis.atob,
      Uint8Array,
      setTimeout,
      clearTimeout,
      AbortSignal,
    });

    const tplPushPs: Promise<unknown>[] = [];
    tplListeners.get('push')?.({
      data: {
        json: () => ({
          notificationId: 'evt_act_1',
          title: 'Invoice Ready',
          body: 'Approve now',
          clickPath: '/invoices', // outside /admin/ -> confined to /admin/
          actions: [
            { action: 'approve', title: 'Approve', clickPath: '/admin/invoices/77' },
            { action: 'escape', title: 'Escape', clickPath: '/public-escape' },
            { action: 'third_ignored', title: 'Ignored', clickPath: '/admin/3' },
          ],
        }),
        text: () => '',
      },
      waitUntil: (p: Promise<unknown>) => tplPushPs.push(p),
    });
    await Promise.all(tplPushPs);

    expect(tplShowNotif).toHaveBeenCalledWith(
      'Invoice Ready',
      expect.objectContaining({
        actions: [
          { action: 'approve', title: 'Approve' },
          { action: 'escape', title: 'Escape' },
        ],
        data: expect.objectContaining({
          clickPath: '/admin/',
          actionMap: {
            approve: '/admin/invoices/77',
            escape: '/admin/',
          },
        }),
      }),
    );
    expect(tplFetch).toHaveBeenCalledWith(
      'https://app.test/api/admin/api/v1/push/receipts',
      expect.objectContaining({ method: 'POST', keepalive: true }),
    );

    const shownData = (tplShowNotif.mock.calls[0]?.[1] as { data: Record<string, unknown> }).data;
    const tplClickPs: Promise<unknown>[] = [];
    tplListeners.get('notificationclick')?.({
      action: 'approve',
      notification: { data: shownData, close: vi.fn() },
      waitUntil: (p: Promise<unknown>) => tplClickPs.push(p),
    });
    await Promise.all(tplClickPs);
    expect(tplOpenWindow).toHaveBeenCalledWith('https://app.test/admin/invoices/77');

    // 4. templates/firebase-messaging-sw.js also enforces scope confinement + ABETA_PUSH_EXCLUDE_SCOPES + subpath apiBaseUrl
    const fcmSource = readFileSync(
      nodeRequire.resolve('../../templates/firebase-messaging-sw.js'),
      'utf8',
    );
    let fcmBg: ((payload: Record<string, unknown>) => Promise<unknown>) | null = null;
    const fcmListeners = new Map<string, (e: unknown) => void>();
    const fcmShow = vi.fn(async () => undefined);
    const fcmOpen = vi.fn(async () => null);
    const fcmFetch = vi.fn(async () => new Response('', { status: 200 }));
    const fcmAdminFocus = vi.fn(async () => undefined);
    // eslint-disable-next-line sonarjs/code-eval -- executing local repository SW template in isolated VM sandbox
    vm.runInNewContext(fcmSource, {
      self: {
        location: { origin: 'https://app.test' },
        ABETA_PUSH_EXCLUDE_SCOPES: ['/admin/'],
        addEventListener: (type: string, fn: (e: unknown) => void) => fcmListeners.set(type, fn),
        registration: {
          scope: 'https://app.test/',
          showNotification: fcmShow,
        },
        clients: {
          matchAll: async () => [
            {
              url: 'https://app.test/admin/dashboard',
              focused: true,
              visibilityState: 'visible',
              focus: fcmAdminFocus,
              postMessage: vi.fn(),
            },
          ],
          openWindow: fcmOpen,
        },
      },
      URL,
      indexedDB: undefined,
      fetch: fcmFetch,
      setTimeout,
      clearTimeout,
      AbortSignal,
      importScripts: () => undefined,
      firebase: {
        initializeApp: () => undefined,
        messaging: () => ({
          onBackgroundMessage: (fn: (payload: Record<string, unknown>) => Promise<unknown>) => {
            fcmBg = fn;
          },
        }),
      },
    });
    const fcmRootClickPs: Promise<unknown>[] = [];
    fcmListeners.get('notificationclick')?.({
      notification: { data: { clickPath: '/pricing' }, close: vi.fn() },
      waitUntil: (p: Promise<unknown>) => fcmRootClickPs.push(p),
    });
    await Promise.all(fcmRootClickPs);
    expect(fcmAdminFocus).not.toHaveBeenCalled();
    expect(fcmOpen).toHaveBeenCalledWith('https://app.test/pricing');
    expect(fcmBg).not.toBeNull();
  });

  it('preserves foreground and relay SW matching for relative serviceWorkerUrl across SPA navigation', async () => {
    const prevSw = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
    const prevPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    const swMessageListeners = new Set<(e: MessageEvent) => void>();
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        addEventListener: (_type: string, fn: (e: MessageEvent) => void) => swMessageListeners.add(fn),
        removeEventListener: (_type: string, fn: (e: MessageEvent) => void) => swMessageListeners.delete(fn),
      },
    });

    try {
      const origin = window.location.origin;
      window.history.pushState({}, '', '/admin/');

      // Direct relative expectedSwUrl matching against current location
      expect(
        isMatchingServiceWorkerScope(
          {
            origin,
            source: { scriptURL: `${origin}/admin/custom-sw.js` },
            data: { scopePath: '/' },
          } as unknown as MessageEvent,
          '/',
          './custom-sw.js',
        ),
      ).toBe(true);
      expect(
        isMatchingServiceWorkerScope(
          {
            origin,
            source: { scriptURL: `${origin}/other/custom-sw.js` },
            data: { scopePath: '/' },
          } as unknown as MessageEvent,
          '/',
          './custom-sw.js',
        ),
      ).toBe(false);

      const relativeAdapter = new VapidPushAdapter({ serviceWorkerUrl: './sw.js' });
      const customScopeAdapter = new VapidPushAdapter({
        serviceWorkerUrl: './custom-sw.js',
        scope: '/',
      });
      const { transport, receipts } = createMemoryTransport();
      const client = new PushClient({ adapter: relativeAdapter, transport });

      const adminFg: string[] = [];
      const customFg: string[] = [];
      const offAdmin = relativeAdapter.onForegroundMessage((p) => adminFg.push(p.title));
      const offCustom = customScopeAdapter.onForegroundMessage((p) => customFg.push(p.title));

      // Navigate deeper via client-side SPA history.pushState before messages arrive
      window.history.pushState({}, '', '/admin/orders/42');

      const events: MessageEvent[] = [
        {
          origin,
          source: { scriptURL: `${origin}/admin/sw.js` },
          data: {
            type: DEFAULT_FOREGROUND_MESSAGE_TYPE,
            scopePath: '/admin/',
            payload: { title: 'After SPA Nav', body: 'ok' },
          },
        } as unknown as MessageEvent,
        {
          origin,
          source: { scriptURL: `${origin}/admin/sw.js` },
          data: {
            type: DEFAULT_RECEIPT_MESSAGE_TYPE,
            scopePath: '/admin/',
            receipt: {
              event_id: 'evt_spa_rel_1',
              status: 'delivered',
              timestamp_epoch_ms: 1_700_000_000_000,
            },
          },
        } as unknown as MessageEvent,
        {
          origin,
          source: { scriptURL: `${origin}/admin/custom-sw.js` },
          data: {
            type: DEFAULT_FOREGROUND_MESSAGE_TYPE,
            scopePath: '/',
            payload: { title: 'Custom Scope Frozen', body: 'ok' },
          },
        } as unknown as MessageEvent,
        // Cross-scope spoofs from root /sw.js must be dropped by relativeAdapter & client
        {
          origin,
          source: { scriptURL: `${origin}/sw.js` },
          data: {
            type: DEFAULT_FOREGROUND_MESSAGE_TYPE,
            scopePath: '/admin/',
            payload: { title: 'Spoofed Root', body: 'no' },
          },
        } as unknown as MessageEvent,
      ];

      for (const evt of events) {
        for (const fn of swMessageListeners) fn(evt);
      }

      await waitFor(() => {
        expect(receipts).toEqual([{ event_id: 'evt_spa_rel_1', status: 'delivered' }]);
      });
      expect(adminFg).toEqual(['After SPA Nav']);
      expect(customFg).toEqual(['Custom Scope Frozen']);

      offAdmin();
      offCustom();
      client.destroy();
    } finally {
      window.history.pushState({}, '', prevPath || '/');
      if (prevSw) Object.defineProperty(navigator, 'serviceWorker', prevSw);
      else Reflect.deleteProperty(navigator, 'serviceWorker');
    }
  });

  it('tolerates non-array and malformed payload.actions in attachWebPushHandlers and templates/sw.js', async () => {
    const swListeners = new Map<string, (e: unknown) => void>();
    const showNotif = vi.fn(async () => undefined);
    const detach = attachWebPushHandlers(
      {
        location: { origin: 'https://app.test' },
        registration: {
          scope: 'https://app.test/admin/',
          showNotification: showNotif,
        },
        clients: {
          matchAll: vi.fn(async () => []),
          openWindow: vi.fn(async () => null),
        },
        addEventListener: (type, fn) => swListeners.set(type, fn),
        removeEventListener: (type) => swListeners.delete(type),
      },
      { indexedDB: null },
    );

    const malformedPayloads = [
      { title: 'Str Actions', body: 'b', actions: 'not-an-array' },
      { title: 'Num Actions', body: 'b', actions: 42 },
      { title: 'Obj Actions', body: 'b', actions: { bad: true } },
      {
        title: 'Mixed Actions',
        body: 'b',
        actions: [
          null,
          123,
          { action: '   ', title: 'Blank Key' },
          { action: 'no-title' },
          { action: '__proto__', title: 'Proto', clickPath: '/admin/proto' },
          { action: 'ok1', title: 'OK 1', clickPath: '/admin/1' },
          { action: 'ok2', title: 'OK 2', clickPath: '/admin/2' },
          { action: 'ok3', title: 'OK 3', clickPath: '/admin/3' },
        ],
      },
    ];

    const ps: Promise<unknown>[] = [];
    for (const payload of malformedPayloads) {
      swListeners.get('push')?.({
        data: { json: () => payload, text: () => '' },
        waitUntil: (p: Promise<unknown>) => ps.push(p),
      });
    }
    await Promise.all(ps);

    expect(showNotif).toHaveBeenCalledTimes(4);
    for (let i = 0; i < 3; i += 1) {
      const opts = showNotif.mock.calls[i]?.[1] as { actions?: unknown } | undefined;
      expect(opts?.actions).toBeUndefined();
    }
    const mixedOpts = showNotif.mock.calls[3]?.[1] as {
      actions?: Array<{ action: string; title: string }>;
      data?: { actionMap?: Record<string, string> };
    };
    expect(mixedOpts.actions).toEqual([
      { action: 'ok1', title: 'OK 1' },
      { action: 'ok2', title: 'OK 2' },
    ]);
    expect(mixedOpts.data?.actionMap).toEqual({ ok1: '/admin/1', ok2: '/admin/2' });
    expect(Object.prototype.hasOwnProperty.call(mixedOpts.data?.actionMap ?? {}, '__proto__')).toBe(
      false,
    );
    detach();

    // Parity check in templates/sw.js
    const nodeRequire = createRequire(import.meta.url);
    const swTplSource = readFileSync(nodeRequire.resolve('../../templates/sw.js'), 'utf8');
    const tplListeners = new Map<string, (e: unknown) => void>();
    const tplShowNotif = vi.fn(async () => undefined);
    // eslint-disable-next-line sonarjs/code-eval -- executing local repository SW template in isolated VM sandbox
    vm.runInNewContext(swTplSource, {
      self: {
        location: { origin: 'https://app.test' },
        addEventListener: (type: string, fn: (e: unknown) => void) => tplListeners.set(type, fn),
        registration: {
          scope: 'https://app.test/admin/',
          showNotification: tplShowNotif,
        },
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

    const tplPs: Promise<unknown>[] = [];
    for (const payload of [malformedPayloads[0], malformedPayloads[3]]) {
      tplListeners.get('push')?.({
        data: { json: () => payload, text: () => '' },
        waitUntil: (p: Promise<unknown>) => tplPs.push(p),
      });
    }
    await Promise.all(tplPs);

    const tplStrOpts = tplShowNotif.mock.calls[0]?.[1] as { actions?: unknown };
    expect(tplStrOpts.actions).toBeUndefined();
    const tplMixedOpts = tplShowNotif.mock.calls[1]?.[1] as {
      actions?: Array<{ action: string; title: string }>;
      data?: { actionMap?: Record<string, string> };
    };
    expect(tplMixedOpts.actions).toEqual([
      { action: 'ok1', title: 'OK 1' },
      { action: 'ok2', title: 'OK 2' },
    ]);
    expect(tplMixedOpts.data?.actionMap).toEqual({ ok1: '/admin/1', ok2: '/admin/2' });
    expect(
      Object.prototype.hasOwnProperty.call(tplMixedOpts.data?.actionMap ?? {}, '__proto__'),
    ).toBe(false);
  });

  it('gives explicit PushClient apiBaseUrl origin precedence over transport streamUrl origin', async () => {
    const storeMap = new Map<string, unknown>();
    const fakeIdb = {
      open: () => {
        const req: Record<string, unknown> = {};
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => undefined,
          close: () => undefined,
          transaction: () => {
            const tx: Record<string, unknown> = {};
            const store = {
              put: (val: unknown, key: string) => {
                storeMap.set(key, val);
                queueMicrotask(() => (tx.oncomplete as (() => void) | undefined)?.());
                return {};
              },
              get: (key: string) => {
                const getReq: Record<string, unknown> = { result: storeMap.get(key) };
                queueMicrotask(() => (getReq.onsuccess as (() => void) | undefined)?.());
                return getReq;
              },
              delete: (key: string) => {
                storeMap.delete(key);
                queueMicrotask(() => (tx.oncomplete as (() => void) | undefined)?.());
                return {};
              },
            };
            return Object.assign(tx, { objectStore: () => store });
          },
        };
        req.result = db;
        queueMicrotask(() => (req.onsuccess as (() => void) | undefined)?.());
        return req;
      },
    } as unknown as IDBFactory;

    const prevIdb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
    Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: fakeIdb });

    try {
      const { transport } = createMemoryTransport();
      transport.getStreamUrl = () => 'https://stream-host.example/api/v1/notifications/stream';

      const clientWithBase = new PushClient({
        adapter: new MockPushAdapter({ scope: '/admin/' }),
        transport,
        apiBaseUrl: 'https://custom-bff.example/api/admin',
      });
      await waitFor(async () => {
        const meta = await readPushDeviceMeta(fakeIdb, '/admin/');
        expect(meta?.apiBaseUrl).toBe('https://custom-bff.example/api/admin');
        expect(meta?.apiOrigin).toBe('https://custom-bff.example');
      });
      clientWithBase.destroy();

      const clientWithOrigin = new PushClient({
        adapter: new MockPushAdapter({ scope: '/ops/' }),
        transport,
        apiOrigin: 'https://explicit-origin.example',
        apiBaseUrl: 'https://custom-bff.example/api/ops',
      });
      await waitFor(async () => {
        const meta = await readPushDeviceMeta(fakeIdb, '/ops/');
        expect(meta?.apiBaseUrl).toBe('https://custom-bff.example/api/ops');
        expect(meta?.apiOrigin).toBe('https://explicit-origin.example');
      });
      clientWithOrigin.destroy();

      // Explicit invalid apiBaseUrl / apiOrigin MUST fail closed (never fall back to streamUrl origin)
      const clientInvalidBase = new PushClient({
        adapter: new MockPushAdapter({ scope: '/invalid-base/' }),
        transport,
        apiBaseUrl: 'http://insecure.evil/api',
      });
      const clientInvalidOrigin = new PushClient({
        adapter: new MockPushAdapter({ scope: '/invalid-origin/' }),
        transport,
        apiOrigin: 'http://insecure.evil',
      });
      // Explicit relative apiBaseUrl uses window.location.origin, NEVER an unrelated streamUrl origin
      const clientRelativeBase = new PushClient({
        adapter: new MockPushAdapter({ scope: '/rel-base/' }),
        transport,
        apiBaseUrl: '/api/admin',
      });
      await waitFor(async () => {
        const mInvalidBase = await readPushDeviceMeta(fakeIdb, '/invalid-base/');
        const mInvalidOrigin = await readPushDeviceMeta(fakeIdb, '/invalid-origin/');
        const mRelBase = await readPushDeviceMeta(fakeIdb, '/rel-base/');
        expect(mInvalidBase?.apiBaseUrl).toBeUndefined();
        expect(mInvalidBase?.apiOrigin).toBeUndefined();
        expect(mInvalidOrigin?.apiBaseUrl).toBeUndefined();
        expect(mInvalidOrigin?.apiOrigin).toBeUndefined();
        expect(mRelBase?.apiBaseUrl).toBe('/api/admin');
        expect(mRelBase?.apiOrigin).toBe(window.location.origin);
      });
      clientInvalidBase.destroy();
      clientInvalidOrigin.destroy();
      clientRelativeBase.destroy();
    } finally {
      if (prevIdb) Object.defineProperty(globalThis, 'indexedDB', prevIdb);
      else Reflect.deleteProperty(globalThis, 'indexedDB');
    }
  });

  it('hardens SW source/blob/userinfo checks, explicit SW option fail-closed, adapter relative scope freeze, IDB clear ordering, and template includeUncontrolled', async () => {
    const origin = window.location.origin;

    // 1. isMatchingServiceWorkerScope fails closed on blob:, userinfo, and non-SW event.source (e.g. Window/MessagePort)
    expect(
      isMatchingServiceWorkerScope(
        {
          origin,
          source: { scriptURL: `blob:${origin}/fake-worker` },
          data: { scopePath: '/' },
        } as unknown as MessageEvent,
        '/',
      ),
    ).toBe(false);
    expect(
      isMatchingServiceWorkerScope(
        {
          origin,
          source: { scriptURL: `http://user:pass@localhost:3000/sw.js` },
          data: { scopePath: '/' },
        } as unknown as MessageEvent,
        '/',
      ),
    ).toBe(false);
    expect(
      isMatchingServiceWorkerScope(
        {
          origin,
          source: { postMessage: () => undefined },
          data: { scopePath: '/admin/' },
        } as unknown as MessageEvent,
        '/admin/',
      ),
    ).toBe(false);
    expect(
      isMatchingServiceWorkerScope(
        {
          origin,
          source: { postMessage: () => undefined },
          data: { scopePath: '/' },
        } as unknown as MessageEvent,
        '/',
      ),
    ).toBe(false);

    // 2. hasExactOrigin, isApiBaseUrlPermitted, normalizeRegistrationScope, normalizePushApiBaseUrl edge cases
    expect(hasExactOrigin('blob:https://app.test/123', 'https://app.test')).toBe(false);
    expect(hasExactOrigin('https://user:pass@app.test/admin/', 'https://app.test')).toBe(false);
    expect(isApiBaseUrlPermitted('//evil.example/api', 'https://app.test', null)).toBe(false);
    expect(normalizeRegistrationScope('.')).toBe('./');
    expect(normalizeRegistrationScope('https://app.test//evil')).toBe('/');
    expect(normalizePushApiBaseUrl('https://app.test//evil')).toBeUndefined();

    // 3. attachWebPushHandlers fails closed when explicit apiBaseUrl/apiOrigin is invalid or blocked,
    //    never falling back to persisted IDB apiOrigin/apiBaseUrl, and passes AbortSignal on PUT /devices
    const storeMap = new Map<string, unknown>([
      [
        'device:/admin/',
        {
          deviceId: 'admin_dev_idb',
          platform: 'web_desktop',
          apiOrigin: 'https://api.example.com',
          apiBaseUrl: 'https://api.example.com/v1',
        },
      ],
    ]);
    const fakeIdb = {
      open: () => {
        const req: Record<string, unknown> = {};
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => undefined,
          close: () => undefined,
          transaction: () => {
            const tx: Record<string, unknown> = {};
            const store = {
              get: (key: string) => {
                const getReq: Record<string, unknown> = { result: storeMap.get(key) };
                queueMicrotask(() => (getReq.onsuccess as (() => void) | undefined)?.());
                return getReq;
              },
            };
            return Object.assign(tx, { objectStore: () => store });
          },
        };
        req.result = db;
        queueMicrotask(() => (req.onsuccess as (() => void) | undefined)?.());
        return req;
      },
    } as unknown as IDBFactory;

    const blockedFetch = vi.fn<typeof fetch>(async () => new Response('', { status: 200 }));
    const blockedListeners = new Map<string, (e: unknown) => void>();
    const detachBlocked = attachWebPushHandlers(
      {
        location: { origin: 'https://app.test' },
        registration: { scope: 'https://app.test/admin/', showNotification: vi.fn(async () => undefined) },
        clients: { matchAll: vi.fn(async () => []), openWindow: vi.fn(async () => null) },
        addEventListener: (type, fn) => blockedListeners.set(type, fn),
        removeEventListener: (type) => blockedListeners.delete(type),
      },
      {
        apiBaseUrl: 'https://blocked.example.com/api',
        allowedApiOrigins: ['https://api.example.com'],
        indexedDB: fakeIdb,
        fetchFn: blockedFetch,
      },
    );
    const blockedPs: Promise<unknown>[] = [];
    blockedListeners.get('push')?.({
      data: { json: () => ({ notificationId: 'evt_fail_closed', title: 'T', body: 'B' }), text: () => '' },
      waitUntil: (p: Promise<unknown>) => blockedPs.push(p),
    });
    await Promise.all(blockedPs);
    expect(blockedFetch).not.toHaveBeenCalled();
    detachBlocked();

    // Valid background PUT /devices includes AbortSignal when AbortSignal.timeout is available
    const okFetch = vi.fn<typeof fetch>(async () => new Response('', { status: 200 }));
    const okListeners = new Map<string, (e: unknown) => void>();
    const detachOk = attachWebPushHandlers(
      {
        location: { origin: 'https://app.test' },
        registration: { scope: 'https://app.test/admin/', showNotification: vi.fn(async () => undefined) },
        clients: { matchAll: vi.fn(async () => []), openWindow: vi.fn(async () => null) },
        addEventListener: (type, fn) => okListeners.set(type, fn),
        removeEventListener: (type) => okListeners.delete(type),
      },
      { indexedDB: fakeIdb, fetchFn: okFetch },
    );
    const okPs: Promise<unknown>[] = [];
    okListeners.get('pushsubscriptionchange')?.({
      newSubscription: {
        endpoint: 'https://fcm.googleapis.com/fcm/send/sig-test',
        toJSON: () => ({ keys: { p256dh: 'p1', auth: 'a1' } }),
      },
      waitUntil: (p: Promise<unknown>) => okPs.push(p),
    });
    await Promise.all(okPs);
    expect(okFetch).toHaveBeenCalledWith(
      'https://api.example.com/v1/api/v1/push/devices',
      expect.objectContaining({
        method: 'PUT',
        keepalive: true,
        ...(typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? { signal: expect.any(AbortSignal) }
          : {}),
      }),
    );
    detachOk();

    // 4. VapidPushAdapter & FcmPushAdapter freeze relative './sw.js' / './' scope across SPA history.pushState
    const prevPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    try {
      window.history.pushState({}, '', '/admin/');
      const vapidRel = new VapidPushAdapter({ serviceWorkerUrl: './sw.js' });
      const fcmRel = new FcmPushAdapter({
        messaging: {},
        messagingSdk: { getToken: vi.fn(async () => 'tok') },
        serviceWorkerUrl: './firebase-messaging-sw.js',
      });
      expect(vapidRel.scope).toBe('/admin/');
      expect(vapidRel.serviceWorkerUrl).toBe('/admin/sw.js');
      expect(fcmRel.scope).toBe('/admin/');
      expect(fcmRel.serviceWorkerUrl).toBe('/admin/firebase-messaging-sw.js');

      window.history.pushState({}, '', '/admin/orders/42');
      expect(vapidRel.scope).toBe('/admin/');
      expect(fcmRel.scope).toBe('/admin/');
    } finally {
      window.history.pushState({}, '', prevPath || '/');
    }

    // 5. Serialized PushClient IDB metadata queue prevents delayed constructor persist from resurrecting cleared metadata
    const delayedStore = new Map<string, unknown>();
    const pendingOpens: Array<() => void> = [];
    const delayedIdb = {
      open: () => {
        const req: Record<string, unknown> = {};
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => undefined,
          close: () => undefined,
          transaction: () => {
            const tx: Record<string, unknown> = {};
            const store = {
              put: (val: unknown, key: string) => {
                delayedStore.set(key, val);
                queueMicrotask(() => (tx.oncomplete as (() => void) | undefined)?.());
                return {};
              },
              get: (key: string) => {
                const getReq: Record<string, unknown> = { result: delayedStore.get(key) };
                queueMicrotask(() => (getReq.onsuccess as (() => void) | undefined)?.());
                return getReq;
              },
              delete: (key: string) => {
                delayedStore.delete(key);
                queueMicrotask(() => (tx.oncomplete as (() => void) | undefined)?.());
                return {};
              },
            };
            return Object.assign(tx, { objectStore: () => store });
          },
        };
        req.result = db;
        pendingOpens.push(() => (req.onsuccess as (() => void) | undefined)?.());
        return req;
      },
    } as unknown as IDBFactory;

    const prevIdb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
    Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: delayedIdb });
    try {
      const { transport } = createMemoryTransport();
      const raceClient = new PushClient({
        adapter: new MockPushAdapter({ scope: '/race/' }),
        transport,
      });
      // Immediately start unsubscribe while constructor's IDB open is still pending
      const unsubPromise = raceClient.unsubscribe();
      while (pendingOpens.length > 0) {
        pendingOpens.shift()?.();
        await Promise.resolve();
        await Promise.resolve();
      }
      await unsubPromise;
      expect(delayedStore.has('device:/race/')).toBe(false);
      raceClient.destroy();
    } finally {
      if (prevIdb) Object.defineProperty(globalThis, 'indexedDB', prevIdb);
      else Reflect.deleteProperty(globalThis, 'indexedDB');
    }

    // 6. Both SW templates respect ABETA_PUSH_INCLUDE_UNCONTROLLED = false and reject blob:/userinfo clients
    const nodeRequire = createRequire(import.meta.url);
    const swTplSource = readFileSync(nodeRequire.resolve('../../templates/sw.js'), 'utf8');
    const tplMatchAll = vi.fn(async () => [
      { url: 'blob:https://app.test/123', focused: true, focus: vi.fn(), postMessage: vi.fn() },
      { url: 'https://user:pass@app.test/admin/', focused: true, focus: vi.fn(), postMessage: vi.fn() },
    ]);
    const tplListeners = new Map<string, (e: unknown) => void>();
    const tplOpenWindow = vi.fn(async () => null);
    // eslint-disable-next-line sonarjs/code-eval -- executing local repository SW template in isolated VM sandbox
    vm.runInNewContext(swTplSource, {
      self: {
        location: { origin: 'https://app.test' },
        ABETA_PUSH_INCLUDE_UNCONTROLLED: false,
        addEventListener: (type: string, fn: (e: unknown) => void) => tplListeners.set(type, fn),
        registration: { scope: 'https://app.test/admin/', showNotification: vi.fn(async () => undefined) },
        clients: { matchAll: tplMatchAll, openWindow: tplOpenWindow },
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
    const tplPs: Promise<unknown>[] = [];
    tplListeners.get('notificationclick')?.({
      notification: { data: { clickPath: '/admin/home' }, close: vi.fn() },
      waitUntil: (p: Promise<unknown>) => tplPs.push(p),
    });
    await Promise.all(tplPs);
    expect(tplMatchAll).toHaveBeenCalledWith({ type: 'window', includeUncontrolled: false });
    expect(tplOpenWindow).toHaveBeenCalledWith('https://app.test/admin/home');

    const fcmSource = readFileSync(
      nodeRequire.resolve('../../templates/firebase-messaging-sw.js'),
      'utf8',
    );
    const fcmMatchAll = vi.fn(async () => [
      { url: 'blob:https://app.test/123', focused: true, focus: vi.fn(), postMessage: vi.fn() },
    ]);
    const fcmListeners = new Map<string, (e: unknown) => void>();
    const fcmOpenWindow = vi.fn(async () => null);
    // eslint-disable-next-line sonarjs/code-eval -- executing local repository SW template in isolated VM sandbox
    vm.runInNewContext(fcmSource, {
      self: {
        location: { origin: 'https://app.test' },
        ABETA_PUSH_INCLUDE_UNCONTROLLED: false,
        addEventListener: (type: string, fn: (e: unknown) => void) => fcmListeners.set(type, fn),
        registration: { scope: 'https://app.test/admin/', showNotification: vi.fn(async () => undefined) },
        clients: { matchAll: fcmMatchAll, openWindow: fcmOpenWindow },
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
        messaging: () => ({ onBackgroundMessage: () => undefined }),
      },
    });
    const fcmPs: Promise<unknown>[] = [];
    fcmListeners.get('notificationclick')?.({
      notification: { data: { clickPath: '/admin/home' }, close: vi.fn() },
      waitUntil: (p: Promise<unknown>) => fcmPs.push(p),
    });
    await Promise.all(fcmPs);
    expect(fcmMatchAll).toHaveBeenCalledWith({ type: 'window', includeUncontrolled: false });
    expect(fcmOpenWindow).toHaveBeenCalledWith('https://app.test/admin/home');
  });

  it('sanitizes foreground clickPath and actions in FCM/SW relays and aligns strict HTTPS endpoint validation', async () => {
    // 1. validateStrictHttpsPushEndpoint rejects port :0, bogus hostnames, and non-https URLs
    expect(validateStrictHttpsPushEndpoint('https://fcm.googleapis.com/fcm/send/ok')).toBe(
      'https://fcm.googleapis.com/fcm/send/ok',
    );
    expect(validateStrictHttpsPushEndpoint('https://fcm.googleapis.com:0/fcm/send/bad')).toBeUndefined();
    expect(validateStrictHttpsPushEndpoint('https://./fcm/send/bad')).toBeUndefined();
    expect(validateStrictHttpsPushEndpoint('https://bad!host.example.com/fcm/send/bad')).toBeUndefined();
    expect(validateStrictHttpsPushEndpoint('http://localhost:3000/fcm/send/bad')).toBeUndefined();

    // 2. FcmPushAdapter.onForegroundMessage strips unsafe javascript:/cross-origin clickPath
    let capturedFcmCb:
      | ((raw: {
          notification?: { title?: string; body?: string };
          data?: Record<string, string>;
          fcmOptions?: { link?: string };
        }) => void)
      | null = null;
    const fcm = new FcmPushAdapter({
      messaging: {},
      messagingSdk: {
        getToken: vi.fn(async () => 'tok'),
        onMessage: (_m, cb) => {
          capturedFcmCb = cb;
          return () => {
            capturedFcmCb = null;
          };
        },
      },
    });
    const fcmPayloads: Array<{ clickPath?: string }> = [];
    const offFcm = fcm.onForegroundMessage((p) => fcmPayloads.push(p));
    capturedFcmCb?.({ notification: { title: 'A', body: 'B' }, data: { clickPath: 'javascript:alert(1)' } });
    capturedFcmCb?.({ notification: { title: 'A', body: 'B' }, fcmOptions: { link: 'https://evil.com/phish' } });
    capturedFcmCb?.({ notification: { title: 'A', body: 'B' }, data: { click_path: '/orders/55' } });
    expect(fcmPayloads[0]).not.toHaveProperty('clickPath');
    expect(fcmPayloads[1]).not.toHaveProperty('clickPath');
    expect(fcmPayloads[2]?.clickPath).toBe('/orders/55');
    offFcm();

    // 3. attachWebPushHandlers strips raw click_path and sanitizes actions in ABETA_PUSH_FOREGROUND
    const posted: Array<{ type?: string; payload?: Record<string, unknown> }> = [];
    const listeners = new Map<string, (e: unknown) => void>();
    const detach = attachWebPushHandlers(
      {
        location: { origin: 'https://app.test' },
        registration: {
          scope: 'https://app.test/admin/',
          showNotification: vi.fn(async () => undefined),
        },
        clients: {
          matchAll: vi.fn(async () => [
            {
              url: 'https://app.test/admin/orders',
              focused: true,
              visibilityState: 'visible',
              focus: vi.fn(async () => ({}) as never),
              postMessage: (m: unknown) =>
                posted.push(m as { type?: string; payload?: Record<string, unknown> }),
            },
          ]),
          openWindow: vi.fn(async () => null),
        },
        addEventListener: (type, fn) => listeners.set(type, fn),
        removeEventListener: (type) => listeners.delete(type),
      },
      { indexedDB: null },
    );
    const waits: Promise<unknown>[] = [];
    listeners.get('push')?.({
      data: {
        json: () => ({
          title: 'Admin Alert',
          body: 'Check order',
          click_path: 'https://evil.com/hijack',
          actions: [
            { action: 'bad', title: 'Bad', clickPath: 'javascript:alert(1)', click_path: '/outside' },
            { action: 'ok', title: 'OK', clickPath: '/admin/orders/7' },
          ],
        }),
        text: () => '',
      },
      waitUntil: (p: Promise<unknown>) => waits.push(p),
    });
    await Promise.all(waits);
    const fg = posted.find((m) => m.type === DEFAULT_FOREGROUND_MESSAGE_TYPE)?.payload;
    expect(fg?.clickPath).toBe('/admin/');
    expect(fg).not.toHaveProperty('click_path');
    expect(fg?.actions).toEqual([
      { action: 'bad', title: 'Bad', clickPath: '/admin/' },
      { action: 'ok', title: 'OK', clickPath: '/admin/orders/7' },
    ]);
    detach();
  });
});
