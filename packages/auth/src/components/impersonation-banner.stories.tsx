import type { Meta, StoryObj } from '@storybook/react';
import { ImpersonationBanner } from './impersonation-banner';

const meta: Meta<typeof ImpersonationBanner> = {
  title: 'Enterprise Authentication/ImpersonationBanner',
  component: ImpersonationBanner,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'Non-dismissible WCAG 2.2 AA status/warning bar for RFC 8693 impersonation sessions displaying actor identity, target subject, read-only vs. full-access badge, optional audit reason, and an accessible >= 44px End Session control.',
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof ImpersonationBanner>;

/** Default fail-closed read-only impersonation session. */
export const ReadOnlyMode: Story = {
  args: {
    claim: {
      actorId: 'ops_admin_12',
      actorEmail: 'support.ops@example.com',
      subjectId: 'usr_workspace_842',
      mode: 'read_only',
      reason: 'Audit ticket #4812',
      expiresAt: 1_800_000_000_000,
    },
    subjectLabel: 'Abeta Billing Account',
    nowMs: 1_799_990_000_000,
    onExit: () => {},
  },
};

/** Elevated full-access impersonation session with destructive semantic styling. */
export const FullAccessMode: Story = {
  args: {
    claim: {
      actorId: 'ops_admin_12',
      actorEmail: 'sre.oncall@example.com',
      subjectId: 'usr_workspace_842',
      mode: 'full',
      reason: 'Emergency payout reconciliation #9011',
      expiresAt: 1_800_000_000_000,
    },
    subjectLabel: 'Abeta Billing Account',
    nowMs: 1_799_990_000_000,
    onExit: () => {},
  },
};

/** Expired impersonation session indicator (deterministic SSR-safe timestamp). */
export const ExpiredSession: Story = {
  args: {
    claim: {
      actorId: 'ops_admin_12',
      actorEmail: 'support.ops@example.com',
      subjectId: 'usr_workspace_842',
      mode: 'read_only',
      expiresAt: 1_700_000_000_000,
    },
    nowMs: 1_750_000_000_000,
    onExit: () => {},
  },
};

/** Compact banner hiding the acting operator parenthetical via `showActor={false}`. */
export const WithoutActor: Story = {
  args: {
    claim: {
      actorId: 'ops_admin_12',
      actorEmail: 'support.ops@example.com',
      subjectId: 'usr_workspace_842',
      mode: 'read_only',
      expiresAt: 1_800_000_000_000,
    },
    subjectLabel: 'Abeta Billing Account',
    showActor: false,
    nowMs: 1_799_990_000_000,
    onExit: () => {},
  },
};
