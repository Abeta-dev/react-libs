import * as React from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { InfoTip } from "./info-tip";

const meta: Meta<typeof InfoTip> = {
  title: "Overlays/InfoTip",
  component: InfoTip,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof InfoTip>;

export const Default: Story = {
  render: () => (
    <div className="flex items-center gap-1.5 p-12 text-sm text-foreground">
      <span>Settlement schedule</span>
      <InfoTip
        content="Payouts settle within 2 business days after milestone approval."
        ariaLabel="Settlement schedule details"
        placement="top"
      />
    </div>
  ),
};

export const Placements: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-8 p-16 text-sm text-foreground">
      <span className="inline-flex items-center gap-1">
        Top <InfoTip content="Top placement" placement="top" />
      </span>
      <span className="inline-flex items-center gap-1">
        Bottom <InfoTip content="Bottom placement" placement="bottom" />
      </span>
      <span className="inline-flex items-center gap-1">
        Right <InfoTip content="Right placement" placement="right" />
      </span>
      <span className="inline-flex items-center gap-1">
        Left <InfoTip content="Left placement" placement="left" />
      </span>
    </div>
  ),
};
