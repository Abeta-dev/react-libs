import * as React from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { DeviceFrame } from "./device-frame";

const meta: Meta<typeof DeviceFrame> = {
  title: "Layout/DeviceFrame",
  component: DeviceFrame,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof DeviceFrame>;

export const PhonePreview: Story = {
  args: {
    variant: "phone",
    orientation: "portrait",
    title: "Mobile checkout preview",
    showStatusBar: true,
    statusBarTime: "9:41",
    children: (
      <div className="space-y-4 p-4">
        <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
          <h3 className="text-sm font-semibold text-foreground">Order Summary</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Responsive mobile viewport framed with semantic border and surface tokens.
          </p>
        </div>
        {Array.from({ length: 8 }, (_, idx) => (
          <div key={idx} className="rounded-lg border border-border bg-muted/40 p-3 text-xs">
            Preview item #{idx + 1}
          </div>
        ))}
      </div>
    ),
  },
};

export const TabletLandscape: Story = {
  args: {
    variant: "tablet",
    orientation: "landscape",
    title: "Tablet workspace preview",
    showStatusBar: true,
    children: (
      <div className="grid grid-cols-2 gap-4 p-6">
        <div className="rounded-xl border border-border bg-card p-4">
          <h3 className="text-sm font-semibold text-foreground">Navigation</h3>
          <p className="mt-1 text-xs text-muted-foreground">Sidebar preview panel</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <h3 className="text-sm font-semibold text-foreground">Details</h3>
          <p className="mt-1 text-xs text-muted-foreground">Main workspace canvas</p>
        </div>
      </div>
    ),
  },
};
