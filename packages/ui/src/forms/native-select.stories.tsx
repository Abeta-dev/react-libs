import * as React from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { NativeSelect } from "./native-select";

const meta: Meta<typeof NativeSelect> = {
  title: "Forms/NativeSelect",
  component: NativeSelect,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof NativeSelect>;

export const Default: Story = {
  render: () => (
    <div className="max-w-xs space-y-4 p-4">
      <NativeSelect
        label="Settlement currency"
        description="Uses native OS pickers on mobile with zero portal weight."
        defaultValue="INR"
        options={[
          { value: "INR", label: "Indian Rupee (INR)" },
          { value: "USD", label: "US Dollar (USD)" },
          { value: "EUR", label: "Euro (EUR)" },
          { value: "GBP", label: "British Pound (GBP)" },
        ]}
      />
      <NativeSelect
        label="Timezone"
        placeholder="Select timezone..."
        defaultValue=""
        error="Timezone is required for scheduled payouts."
        options={[
          { value: "Asia/Kolkata", label: "Asia/Kolkata (IST)" },
          { value: "UTC", label: "UTC" },
          { value: "America/New_York", label: "America/New_York (ET)" },
        ]}
      />
    </div>
  ),
};
