import type { Meta, StoryObj } from '@storybook/react';
import { FeatureDisabledGuard } from './feature-disabled-guard';
import { FeatureFlagProvider } from '../context/feature-flag-context';

const meta: Meta<typeof FeatureDisabledGuard> = {
  title: 'Enterprise Authentication/FeatureDisabledGuard',
  component: FeatureDisabledGuard,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component:
          'Accessible feature-flag boundary rendering children when enabled or a WCAG 2.2 AA semantic-token disabled notice (or custom fallback) when disabled.',
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof FeatureDisabledGuard>;

/** Disabled state rendered with the built-in semantic-token notice. */
export const DisabledNotice: Story = {
  render: () => (
    <FeatureFlagProvider flags={{ webhooks_v2: false }}>
      <FeatureDisabledGuard
        flagKey="webhooks_v2"
        title="Webhook delivery unavailable"
        description="Contact your workspace administrator to enable outbound webhook subscriptions."
      >
        <div className="rounded-lg border border-border bg-card p-4 text-sm text-foreground">
          Webhook endpoint settings
        </div>
      </FeatureDisabledGuard>
    </FeatureFlagProvider>
  ),
};

/** Enabled state rendering the protected feature surface. */
export const EnabledFeature: Story = {
  render: () => (
    <FeatureFlagProvider flags={{ webhooks_v2: true }}>
      <FeatureDisabledGuard flagKey="webhooks_v2">
        <div className="rounded-lg border border-border bg-card p-4 text-sm text-foreground">
          Webhook endpoint settings are active for this workspace.
        </div>
      </FeatureDisabledGuard>
    </FeatureFlagProvider>
  ),
};
