import type { Meta, StoryObj } from "@storybook/react";
import { expect, within } from "storybook/test";
import { RagBadge } from "./rag-badge";

const meta = {
  title: "Core UI Primitives/Data Display/RagBadge",
  component: RagBadge,
  tags: ["autodocs"],
  parameters: {
    layout: "padded",
    docs: {
      description: {
        component:
          "WCAG 2.2 AA 5-tone (`green` | `amber` | `red` | `info` | `neutral`) RAG status pill " +
          "backed by `normalizeRagTone`. Deliberately omits `role=\"status\"` so dense data tables " +
          "never flood screen-reader live regions.",
      },
    },
  },
  argTypes: {
    tone: {
      control: "select",
      options: [undefined, "green", "amber", "red", "info", "neutral"],
    },
    size: {
      control: "radio",
      options: ["sm", "default"],
    },
    showDot: {
      control: "boolean",
    },
  },
} satisfies Meta<typeof RagBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AllFiveTones: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-3">
      <RagBadge status="verified" label="Verified" />
      <RagBadge status="expiring_soon" label="Expiring Soon" />
      <RagBadge status="expired" label="Expired" />
      <RagBadge status="in_progress" label="Syncing" />
      <RagBadge status="draft" label="Draft" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const verified = canvas.getByText("Verified").closest('[data-slot="rag-badge"]');
    const expiring = canvas.getByText("Expiring Soon").closest('[data-slot="rag-badge"]');
    const expired = canvas.getByText("Expired").closest('[data-slot="rag-badge"]');
    const syncing = canvas.getByText("Syncing").closest('[data-slot="rag-badge"]');
    const draft = canvas.getByText("Draft").closest('[data-slot="rag-badge"]');

    await expect(verified).toHaveAttribute("data-tone", "green");
    await expect(expiring).toHaveAttribute("data-tone", "amber");
    await expect(expired).toHaveAttribute("data-tone", "red");
    await expect(syncing).toHaveAttribute("data-tone", "info");
    await expect(draft).toHaveAttribute("data-tone", "neutral");
    await expect(verified).not.toHaveAttribute("role", "status");
  },
};

export const CompactAndCustomOverrides: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <RagBadge
        status="canary_rollout"
        overrides={{ canary_rollout: "info" }}
        size="sm"
        label="Canary 10%"
      />
      <RagBadge status="healthy" size="sm" showDot={false} label="No Dot" />
      <RagBadge tone="amber" size="sm" label="Explicit Amber" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const canary = canvas.getByText("Canary 10%").closest('[data-slot="rag-badge"]');
    await expect(canary).toHaveAttribute("data-tone", "info");
    const noDot = canvas.getByText("No Dot").closest('[data-slot="rag-badge"]');
    await expect(noDot?.querySelector('[data-slot="rag-badge-dot"]')).toBeNull();
  },
};
