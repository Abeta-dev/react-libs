import * as React from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import {
  PushClient,
  MockPushAdapter,
  type PushBackendTransport,
  type PushPreferences,
  type NotificationInboxItem,
} from '../index';
import {
  PushProvider,
  PushPermissionBanner,
  NotificationPreferencesCard,
  NotificationBellInbox,
} from './index';

function makeDemoClient(initialSubscribed = false): PushClient {
  let prefs: PushPreferences = {
    tenant_id: 'abeta-fresh',
    user_id: 'demo-user',
    enabled: true,
    timezone: 'Asia/Kolkata',
    quiet_hours_enabled: true,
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
      id: 'ntf_demo_1',
      event_id: 'evt_demo_1',
      tenant_id: 'abeta-fresh',
      user_id: 'demo-user',
      category: 'orders',
      priority: 'HIGH',
      title: 'Order #4082 Out for Delivery',
      body: 'Your Abeta Fresh basket is 4 minutes away.',
      click_path: '/orders/4082',
      read: false,
      created_at: new Date().toISOString(),
    },
    {
      id: 'ntf_demo_2',
      event_id: 'evt_demo_2',
      tenant_id: 'abeta-fresh',
      user_id: 'demo-user',
      category: 'payments',
      priority: 'NORMAL',
      title: 'Invoice INV-2026-88 Settled',
      body: '₹12,450.00 credited via instant settlement.',
      click_path: '/pay/receipt/INV-2026-88',
      read: false,
      created_at: new Date().toISOString(),
    },
  ];

  const transport: PushBackendTransport = {
    getConfig: async () => ({
      vapid_public_key: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
      web_push_enabled: true,
      fcm_enabled: false,
      inbox_sse_url: '/api/v1/notifications/stream',
      supported_transports: ['web_vapid'],
      categories: ['orders', 'payments', 'security', 'messages', 'promotions'],
    }),
    registerDevice: async (reg) => ({
      device_id: reg.device_id,
      tenant_id: 'abeta-fresh',
      user_id: 'demo-user',
      platform: reg.platform,
      transport: reg.transport,
      active: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      last_seen_at: new Date().toISOString(),
    }),
    revokeDevice: async () => undefined,
    listDevices: async () => [],
    getPreferences: async () => prefs,
    updatePreferences: async (patch) => {
      prefs = {
        ...prefs,
        ...(patch.quiet_hours_enabled !== undefined ? { quiet_hours_enabled: patch.quiet_hours_enabled } : {}),
        ...(patch.quiet_hours_start !== undefined ? { quiet_hours_start: patch.quiet_hours_start } : {}),
        ...(patch.quiet_hours_end !== undefined ? { quiet_hours_end: patch.quiet_hours_end } : {}),
        categories: { ...prefs.categories, ...(patch.categories ?? {}), security: true },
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
      return { updated, unread_count: items.filter((i) => !i.read).length };
    },
    recordReceipt: async () => undefined,
  };

  return new PushClient({
    adapter: new MockPushAdapter({ initialSubscribed }),
    transport,
  });
}

function PushShowcaseDemo({
  initialSubscribed,
  locale = 'en',
}: {
  initialSubscribed?: boolean;
  locale?: 'en' | 'fr';
}) {
  const client = React.useMemo(() => makeDemoClient(initialSubscribed), [initialSubscribed]);
  const [lastNav, setLastNav] = React.useState<string>('');
  const isFr = locale === 'fr';

  return (
    <PushProvider client={client}>
      <div className="mx-auto max-w-xl space-y-4 p-4">
        <div className="flex items-center justify-between">
          <h1 className="text-base font-semibold text-foreground">
            {isFr ? 'Kit Notifications & Boîte de réception Abeta' : 'Abeta Push & Inbox Kit'}
          </h1>
          <NotificationBellInbox
            enableStream={false}
            onNavigate={(path) => setLastNav(path)}
            labels={
              isFr
                ? {
                    bellAriaLabel: (n) =>
                      n > 0 ? `Notifications (${n} non lues)` : 'Notifications (aucune non lue)',
                    panelAriaLabel: 'Boîte de notifications',
                    heading: 'Notifications',
                    liveBadge: 'En direct',
                    markAllRead: 'Tout marquer lu',
                    refresh: 'Actualiser',
                    close: 'Fermer les notifications',
                    loading: 'Chargement…',
                    empty: 'Vous êtes à jour.',
                  }
                : undefined
            }
          />
        </div>
        {lastNav && (
          <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
            {isFr ? 'Navigation sécurisée vers :' : 'Navigated to safe path:'} <code>{lastNav}</code>
          </p>
        )}
        <PushPermissionBanner
          labels={
            isFr
              ? {
                  title: 'Restez informé en temps réel',
                  description: 'Recevez des alertes instantanées sur vos commandes, paiements et sécurité.',
                  enable: 'Activer les alertes',
                  enabling: 'Activation…',
                  dismiss: 'Plus tard',
                }
              : undefined
          }
        />
        <NotificationPreferencesCard
          labels={
            isFr
              ? {
                  heading: 'Préférences de notifications',
                  description: 'Gérez cet appareil, les catégories d’alertes et les heures calmes.',
                  enableDevice: 'Activer sur cet appareil',
                  disableDevice: 'Désactiver sur cet appareil',
                  updatingDevice: 'Mise à jour…',
                  categoriesAriaLabel: 'Catégories de notifications',
                  quietHoursHeading: 'Heures calmes',
                  quietHoursDescription: (tz) => `Différer les alertes non urgentes la nuit (${tz}).`,
                  quietHoursToggleAriaLabel: 'Activer les heures calmes',
                  quietStartLabel: 'Heure de début (0–23)',
                  quietEndLabel: 'Heure de fin (0–23)',
                }
              : undefined
          }
        />
      </div>
    </PushProvider>
  );
}

const meta: Meta<typeof PushShowcaseDemo> = {
  title: 'Packages/Push Notifications & Inbox',
  component: PushShowcaseDemo,
  parameters: {
    layout: 'padded',
  },
};

export default meta;
type Story = StoryObj<typeof PushShowcaseDemo>;

export const SoftAskAndInbox: Story = {
  args: { initialSubscribed: false, locale: 'en' },
};

export const SubscribedPreferences: Story = {
  args: { initialSubscribed: true, locale: 'en' },
};

export const LocalizedI18nLabels: Story = {
  args: { initialSubscribed: false, locale: 'fr' },
};
