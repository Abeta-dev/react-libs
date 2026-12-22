import * as React from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { InstallPwaBanner, type InstallPwaBannerProps } from './install-pwa-banner';
import { ShieldCheck, Sparkles, Building2 } from 'lucide-react';
import { Button } from '../forms/button';

interface SyntheticBeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

/**
 * PWA installation prompt banner.
 *
 * Prompts users to install the application to their home screen for offline access
 * and desktop/mobile app-like experience. Detects iOS Safari vs Chromium/Android browsers,
 * supports session/local TTL snooze persistence, full optional i18n `labels`, and an inline
 * `variant="compact"` trigger with a focus-trapped popover/sheet.
 */
const meta = {
  title: 'Core UI Primitives/Feedback & States/InstallPwaBanner',
  component: InstallPwaBanner,
  tags: ['autodocs'],
  parameters: {
    layout: 'centered',
    docs: {
      description: {
        component:
          'Prompts mobile and desktop users to install the progressive web application. ' +
          'Automatically listens for `beforeinstallprompt` on Chromium browsers and provides ' +
          'step-by-step instructions for iOS Safari users. Supports `variant="banner" | "compact"`, ' +
          'persistent `storage="session" | "local"` with `snoozeTtlMs`, and full i18n `labels`.',
      },
    },
  },
  argTypes: {
    appName: {
      control: 'text',
      description: 'The display name of the application.',
      table: { category: 'Content', defaultValue: { summary: 'App' } },
    },
    appDescription: {
      control: 'text',
      description: 'The description explaining why the user should install.',
      table: { category: 'Content' },
    },
    variant: {
      control: 'radio',
      options: ['banner', 'compact'],
      description: 'Floating banner (default) or inline compact trigger with focus-trapped dialog.',
      table: { category: 'Appearance', defaultValue: { summary: 'banner' } },
    },
    storage: {
      control: 'radio',
      options: ['session', 'local'],
      description: 'Web Storage backend used for dismissal/snooze persistence.',
      table: { category: 'Behavior', defaultValue: { summary: 'session' } },
    },
    snoozeTtlMs: {
      control: 'number',
      description: 'Optional snooze TTL in milliseconds before a dismissed banner may reappear.',
      table: { category: 'Behavior' },
    },
    storageKey: {
      control: 'text',
      description: 'Storage key used to persist dismissal state.',
      table: { category: 'Behavior', defaultValue: { summary: 'pwa_install_banner_dismissed' } },
    },
    onInstall: {
      action: 'installClicked',
      description: 'Callback invoked when installation is accepted.',
      table: { category: 'Events' },
    },
    onDismiss: {
      action: 'dismissClicked',
      description: 'Callback invoked when dismissed.',
      table: { category: 'Events' },
    },
  },
  args: {
    appName: 'Vendor Portal',
    appDescription: 'Add to your home screen for quick offline access and high-speed order tracking.',
    storageKey: 'storybook_pwa_banner_preview',
  },
} satisfies Meta<typeof InstallPwaBanner>;

export default meta;
type Story = StoryObj<typeof meta>;

function clearStoryStorage(storage: 'session' | 'local' | undefined, key: string) {
  try {
    const store = storage === 'local' ? window.localStorage : window.sessionStorage;
    store.removeItem(key);
  } catch {
    // Ignore storage unavailable
  }
}

/**
 * Helper container that dispatches a synthetic `beforeinstallprompt` event
 * so that the banner mounts and displays in desktop/Storybook preview environments.
 */
function BannerStoryContainer(props: InstallPwaBannerProps) {
  const [mountedKey, setMountedKey] = React.useState(0);
  const key = props.storageKey || 'pwa_install_banner_dismissed';

  React.useEffect(() => {
    clearStoryStorage(props.storage, key);

    const timer = setTimeout(() => {
      const promptEvent = new Event('beforeinstallprompt') as SyntheticBeforeInstallPromptEvent;
      promptEvent.prompt = async () => {};
      promptEvent.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' });
      window.dispatchEvent(promptEvent);
    }, 50);

    return () => clearTimeout(timer);
  }, [mountedKey, props.storage, key]);

  const isCompact = props.variant === 'compact';

  return (
    <div className="w-full max-w-md p-4 flex flex-col items-center gap-4">
      <div className="w-full flex justify-end">
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            clearStoryStorage(props.storage, key);
            setMountedKey((k) => k + 1);
          }}
          className="text-xs"
        >
          Reset Banner
        </Button>
      </div>
      <div className="relative w-full min-h-[180px] flex items-center justify-center">
        <InstallPwaBanner
          key={mountedKey}
          {...props}
          className={
            isCompact
              ? props.className
              : 'relative bottom-auto right-auto left-auto w-full md:w-full z-10'
          }
        />
      </div>
    </div>
  );
}

/**
 * Standard banner prompt for modern browsers.
 */
export const Default: Story = {
  render: (args) => <BannerStoryContainer {...args} />,
};

/**
 * Inline compact trigger opening a focus-trapped install popover/sheet.
 */
export const CompactTrigger: Story = {
  render: (args) => (
    <BannerStoryContainer
      {...args}
      variant="compact"
      appName="Ops Console"
      storageKey="storybook_pwa_compact_demo"
    />
  ),
};

/**
 * Persistent localStorage dismissal with a 72-hour snooze TTL.
 */
export const LocalStorageSnooze: Story = {
  render: (args) => (
    <BannerStoryContainer
      {...args}
      appName="Inventory Sync"
      appDescription="Dismissing snoozes this prompt in localStorage for 72 hours."
      appIcon={<Sparkles className="w-5 h-5 text-warning" />}
      storage="local"
      snoozeTtlMs={72 * 60 * 60 * 1000}
      storageKey="storybook_pwa_local_snooze_demo"
    />
  ),
};

/**
 * Full French i18n label overrides.
 */
export const LocalizedFrench: Story = {
  render: (args) => (
    <BannerStoryContainer
      {...args}
      appName="Portail Fournisseur"
      appDescription="Accès rapide hors ligne et suivi des commandes."
      storageKey="storybook_pwa_i18n_fr_demo"
      labels={{
        regionLabel: "Bannière d'installation Portail Fournisseur",
        title: 'Installer Portail Fournisseur',
        badge: 'App',
        installNow: 'Installer',
        howToInstall: 'Comment installer',
        notNow: 'Plus tard',
        closeLabel: 'Fermer la bannière',
      }}
    />
  ),
};

/**
 * Custom branding with custom app title, description, and branded icon.
 */
export const CustomBranding: Story = {
  render: (args) => (
    <BannerStoryContainer
      {...args}
      appName="Partner Portal Pro"
      appDescription="Access RFQs, invoices, and shipment tracking on the go without app store downloads."
      appIcon={<Building2 className="w-5 h-5 text-primary" />}
      storageKey="storybook_pwa_custom_branding"
    />
  ),
};

/**
 * Security and compliance themed banner.
 */
export const EnterpriseSecurity: Story = {
  render: (args) => (
    <BannerStoryContainer
      {...args}
      appName="Vendor Shield OS"
      appDescription="Install our zero-trust offline PWA for encrypted session resilience and biometrics."
      appIcon={<ShieldCheck className="w-5 h-5 text-success" />}
      storageKey="storybook_pwa_enterprise_shield"
    />
  ),
};
