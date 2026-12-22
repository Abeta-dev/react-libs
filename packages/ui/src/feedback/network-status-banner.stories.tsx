import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { NetworkRetryState, NetworkStatusBanner } from './network-status-banner';

/**
 * Offline connectivity banner and retry empty-state card for local-first workflows.
 *
 * Announces offline transitions assertively (`role="alert"`, `aria-live="assertive"`),
 * syncing/reconnecting progress politely (`role="status"`, `aria-live="polite"`),
 * enforces WCAG 2.2 `>= 44px` retry controls with `aria-busy`, and honors
 * `prefers-reduced-motion` (`motion-reduce:animate-none`).
 */
const meta = {
  title: 'Core UI Primitives/Feedback & States/NetworkStatusBanner',
  component: NetworkStatusBanner,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'Connectivity resilience feedback bar paired with `NetworkRetryState` for offline-first ' +
          'mutation queues (`useOfflineQueue`). Displays queued mutation counts with `tabular-nums` ' +
          'and accessible retry controls.',
      },
    },
  },
  argTypes: {
    isOnline: {
      control: 'boolean',
      description: 'Current browser/network connectivity state.',
      table: { category: 'State', defaultValue: { summary: 'true' } },
    },
    connectionQuality: {
      control: 'radio',
      options: ['online', 'slow', 'offline'],
      description: 'Coarse connectivity tier (offline, slow, or online).',
      table: { category: 'State' },
    },
    dismissible: {
      control: 'boolean',
      description: 'Allows dismissing the current status tier (reappears on tier change).',
      table: { category: 'Behavior', defaultValue: { summary: 'false' } },
    },
    onDismiss: {
      action: 'dismissed',
      description: 'Callback fired when the user dismisses the banner.',
      table: { category: 'Events' },
    },
    isReconnecting: {
      control: 'boolean',
      description: 'Indicates an active reconnection attempt.',
      table: { category: 'State', defaultValue: { summary: 'false' } },
    },
    isSyncing: {
      control: 'boolean',
      description: 'Indicates queued mutations are actively flushing.',
      table: { category: 'State', defaultValue: { summary: 'false' } },
    },
    pendingCount: {
      control: { type: 'number', min: 0, max: 99 },
      description: 'Number of queued local changes waiting to sync.',
      table: { category: 'State', defaultValue: { summary: '0' } },
    },
    showWhenOnline: {
      control: 'boolean',
      description: 'Keeps the banner visible even when online with zero pending items.',
      table: { category: 'Display', defaultValue: { summary: 'false' } },
    },
    onRetry: {
      action: 'retryClicked',
      description: 'Manual retry handler for flushing queued changes.',
      table: { category: 'Events' },
    },
  },
  args: {
    onRetry: fn(),
  },
} satisfies Meta<typeof NetworkStatusBanner>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OfflineWithPendingChanges: Story = {
  args: {
    isOnline: false,
    pendingCount: 4,
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const alert = canvas.getByRole('alert');
    await expect(alert).toHaveAttribute('aria-live', 'assertive');
    await expect(canvas.getByTestId('network-pending-count')).toHaveTextContent('4 pending');
    const retryButton = canvas.getByRole('button', { name: /retry/i });
    await userEvent.click(retryButton);
    await expect(args.onRetry).toHaveBeenCalledTimes(1);
  },
};

export const Reconnecting: Story = {
  args: {
    isOnline: false,
    isReconnecting: true,
    pendingCount: 2,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const retryButton = canvas.getByRole('button', { name: /retry/i });
    await expect(retryButton).toBeDisabled();
    await expect(retryButton).toHaveAttribute('aria-busy', 'true');
  },
};

export const SyncingQueuedMutations: Story = {
  args: {
    isOnline: true,
    isSyncing: true,
    pendingCount: 7,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const status = canvas.getByRole('status');
    await expect(status).toHaveAttribute('aria-live', 'polite');
    await expect(canvas.getByTestId('network-pending-count')).toHaveTextContent('7 pending');
  },
};

export const BackOnlineConfirmation: Story = {
  args: {
    isOnline: true,
    pendingCount: 0,
    showWhenOnline: true,
    onRetry: undefined,
  },
};

export const SlowConnectionDismissible: Story = {
  args: {
    connectionQuality: 'slow',
    pendingCount: 2,
    dismissible: true,
    onDismiss: fn(),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const status = canvas.getByRole('status');
    await expect(status).toHaveAttribute('data-quality', 'slow');
    const dismissButton = canvas.getByRole('button', { name: /dismiss network status banner/i });
    await userEvent.click(dismissButton);
    await expect(args.onDismiss).toHaveBeenCalledTimes(1);
  },
};

export const LocalizedFrench: Story = {
  args: {
    connectionQuality: 'slow',
    pendingCount: 5,
    dismissible: true,
    labels: {
      slow: 'Connexion lente détectée. Certaines mises à jour peuvent prendre plus de temps.',
      retry: 'Réessayer',
      dismiss: "Fermer l'alerte réseau",
      pendingCount: (n) => `${n} en attente`,
    },
  },
};

export const RetryCardState: Story = {
  parameters: {
    layout: 'padded',
  },
  render: (args) => (
    <div className="mx-auto max-w-lg space-y-4">
      <NetworkRetryState
        title="Connection unavailable"
        description="Your purchase order approvals are safely queued locally and will sync as soon as connectivity returns."
        pendingCount={3}
        isRetrying={Boolean(args.isSyncing)}
        onRetry={args.onRetry}
      />
    </div>
  ),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveAttribute('aria-live', 'polite');
    await expect(canvas.getByText(/3 queued changes pending sync/i)).toBeInTheDocument();
    await userEvent.click(canvas.getByRole('button', { name: /try again/i }));
    await expect(args.onRetry).toHaveBeenCalledTimes(1);
  },
};
