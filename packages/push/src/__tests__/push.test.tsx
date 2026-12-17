import * as React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import {
  PushClient,
  MockPushAdapter,
  createBffPushTransport,
  getWebPushSupport,
  urlBase64ToUint8Array,
  sanitizePushUrl,
  type PushBackendTransport,
  type PushConfig,
  type PushPreferences,
  type NotificationInboxItem,
} from '../index';
import { FcmPushAdapter } from '../fcm/index';
import { attachWebPushHandlers, type ServiceWorkerScopeLike } from '../sw/index';
import {
  PushProvider,
  PushPermissionBanner,
  NotificationPreferencesCard,
  NotificationBellInbox,
  useForegroundPush,
  useWebPush,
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
    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/push/receipts', expect.objectContaining({ keepalive: true }));

    // Trigger notificationclick
    const clickPromises: Promise<unknown>[] = [];
    const close = vi.fn();
    listeners.get('notificationclick')?.({
      notification: { data: { clickPath: '/pay/receipts/1', eventId: 'evt_sw_1' }, close },
      waitUntil: (p: Promise<unknown>) => clickPromises.push(p),
    });
    await Promise.all(clickPromises);
    expect(close).toHaveBeenCalledTimes(1);

    detach();
    expect(listeners.size).toBe(0);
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

      // Header actions have touch-friendly min height & horizontal padding
      const markAllBtn = screen.getByRole('button', { name: 'Tout marquer lu' });
      const refreshBtn = screen.getByRole('button', { name: 'Actualiser' });
      expect(markAllBtn.className).toContain('min-h-9');
      expect(markAllBtn.className).toContain('px-2');
      expect(refreshBtn.className).toContain('min-h-9');
      expect(refreshBtn.className).toContain('px-2');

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
});
