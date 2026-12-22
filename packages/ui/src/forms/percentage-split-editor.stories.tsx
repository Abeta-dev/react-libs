import * as React from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  PercentageSplitEditor,
  type PercentageSplitOption,
  type PercentageSplitRow,
} from "./percentage-split-editor";

const CHANNEL_OPTIONS: PercentageSplitOption[] = [
  { value: "organic", label: "Organic Search" },
  { value: "direct", label: "Direct Traffic" },
  { value: "referral", label: "Partner Referrals" },
  { value: "email", label: "Email Campaigns" },
  { value: "paid", label: "Paid Acquisition" },
];

const meta: Meta<typeof PercentageSplitEditor> = {
  title: "Forms/PercentageSplitEditor",
  component: PercentageSplitEditor,
  tags: ["autodocs"],
  parameters: {
    layout: "padded",
    docs: {
      description: {
        component:
          "Zero-Radix multi-row percentage allocation editor with add/remove rows, live `role=\"status\"` total and remaining budget indicators, warn/clamp validation, and largest-remainder auto-normalization.",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof PercentageSplitEditor>;

function InteractiveSplitEditor() {
  const [rows, setRows] = React.useState<PercentageSplitRow[]>([
    { key: "organic", percentage: 45 },
    { key: "direct", percentage: 30 },
  ]);

  return (
    <div className="max-w-md p-4">
      <PercentageSplitEditor
        legend="Traffic channel mix"
        description="Allocate up to 100% across acquisition channels or auto-normalize."
        options={CHANNEL_OPTIONS}
        rows={rows}
        onChange={setRows}
        maxRows={5}
        showNormalize
      />
    </div>
  );
}

export const InteractiveWithNormalize: Story = {
  render: () => <InteractiveSplitEditor />,
};

export const ClampedBudgetAndOverLimit: Story = {
  render: () => (
    <div className="max-w-md space-y-8 p-4">
      <PercentageSplitEditor
        legend="Clamped revenue share"
        options={CHANNEL_OPTIONS}
        defaultRows={[
          { key: "organic", percentage: 60 },
          { key: "referral", percentage: 40 },
        ]}
        validationMode="clamp"
      />
      <PercentageSplitEditor
        legend="Over-allocated split (warn mode)"
        options={CHANNEL_OPTIONS}
        defaultRows={[
          { key: "organic", percentage: 70 },
          { key: "paid", percentage: 45 },
        ]}
        validationMode="warn"
        showNormalize
      />
    </div>
  ),
};
