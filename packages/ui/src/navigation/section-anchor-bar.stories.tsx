import * as React from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { SectionAnchorBar } from "./section-anchor-bar";

const meta: Meta<typeof SectionAnchorBar> = {
  title: "Navigation/SectionAnchorBar",
  component: SectionAnchorBar,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof SectionAnchorBar>;

const SECTIONS = [
  { id: "overview", label: "Overview" },
  { id: "metrics", label: "Metrics", badge: 4 },
  { id: "activity", label: "Activity", badge: "12" },
  { id: "settings", label: "Settings" },
];

function InteractiveAnchorBar() {
  const [activeId, setActiveId] = React.useState("overview");

  return (
    <div className="max-w-2xl space-y-4">
      <SectionAnchorBar
        items={SECTIONS}
        activeId={activeId}
        onSelect={setActiveId}
        ariaLabel="Report sections"
        trailingSlot={
          <span className="text-xs font-medium text-muted-foreground">
            Active: {activeId}
          </span>
        }
      />
      <div className="rounded-xl border border-border bg-card p-4 text-sm text-foreground">
        Showing section: <strong>{activeId}</strong>
      </div>
    </div>
  );
}

export const Default: Story = {
  render: () => <InteractiveAnchorBar />,
};
