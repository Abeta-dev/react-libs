import * as React from "react";
import type { Meta, StoryObj } from "@storybook/react";
import { expect, userEvent, within } from "storybook/test";
import { Activity, CreditCard, LayoutGrid, Settings } from "lucide-react";
import {
  AccessibleTabBar,
  getTabPanelProps,
  type AccessibleTabItem,
} from "./accessible-tab-bar";

type SectionId = "overview" | "activity" | "billing" | "settings";

const SAMPLE_TABS: AccessibleTabItem<SectionId>[] = [
  { value: "overview", label: "Overview", icon: <LayoutGrid className="h-4 w-4" />, badge: 4 },
  { value: "activity", label: "Activity", icon: <Activity className="h-4 w-4" />, disabled: true },
  { value: "billing", label: "Billing", icon: <CreditCard className="h-4 w-4" />, badge: 1 },
  { value: "settings", label: "Settings", icon: <Settings className="h-4 w-4" /> },
];

const meta = {
  title: "Core UI Primitives/Navigation/AccessibleTabBar",
  component: AccessibleTabBar,
  tags: ["autodocs"],
  parameters: {
    layout: "padded",
    docs: {
      description: {
        component:
          "WAI-ARIA compliant tab bar with roving `tabIndex`, `ArrowLeft`/`ArrowRight`/`Home`/`End` " +
          "keyboard navigation, disabled-tab skipping, `>= 44px` touch targets, horizontal mobile scrolling, " +
          "and paired `getTabPanelProps` helper.",
      },
    },
  },
} satisfies Meta<typeof AccessibleTabBar>;

export default meta;
type Story = StoryObj<typeof meta>;

function InteractiveTabShowcase({
  variant = "underline",
  activationMode = "automatic",
}: {
  variant?: "underline" | "pills";
  activationMode?: "automatic" | "manual";
}) {
  const [active, setActive] = React.useState<SectionId>("overview");

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <AccessibleTabBar
        tabs={SAMPLE_TABS}
        value={active}
        onValueChange={setActive}
        ariaLabel="Workspace navigation"
        idPrefix="demo-tabs"
        variant={variant}
        activationMode={activationMode}
      />
      {SAMPLE_TABS.map((tab) => (
        <div
          key={tab.value}
          {...getTabPanelProps("demo-tabs", tab.value, active)}
          className="rounded-xl border border-border bg-card p-5 text-sm text-card-foreground shadow-sm"
        >
          <p className="font-medium text-foreground">{tab.label} Panel</p>
          <p className="mt-1 text-muted-foreground">
            Active view for the {tab.value} section. Use Arrow keys, Home, or End to navigate tabs.
          </p>
        </div>
      ))}
    </div>
  );
}

export const UnderlineDefault: Story = {
  args: {
    tabs: SAMPLE_TABS,
    value: "overview",
    onValueChange: () => {},
    ariaLabel: "Workspace navigation",
  },
  render: () => <InteractiveTabShowcase variant="underline" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const overview = canvas.getByRole("tab", { name: /Overview/i });
    const billing = canvas.getByRole("tab", { name: /Billing/i });
    await expect(overview).toHaveAttribute("aria-selected", "true");
    await userEvent.click(billing);
    await expect(billing).toHaveAttribute("aria-selected", "true");
    await expect(canvas.getByRole("tabpanel")).toHaveTextContent("Billing Panel");
  },
};

export const PillsVariant: Story = {
  args: {
    tabs: SAMPLE_TABS,
    value: "overview",
    onValueChange: () => {},
    ariaLabel: "Workspace navigation",
    variant: "pills",
  },
  render: () => <InteractiveTabShowcase variant="pills" />,
};

export const ManualActivationMode: Story = {
  args: {
    tabs: SAMPLE_TABS,
    value: "overview",
    onValueChange: () => {},
    ariaLabel: "Workspace navigation",
    activationMode: "manual",
  },
  render: () => <InteractiveTabShowcase activationMode="manual" />,
};
