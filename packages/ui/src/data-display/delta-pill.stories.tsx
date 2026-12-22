import type { Meta, StoryObj } from "@storybook/react-vite";
import { DeltaPill } from "./delta-pill";

const meta: Meta<typeof DeltaPill> = {
  title: "Data Display/DeltaPill",
  component: DeltaPill,
  tags: ["autodocs"],
  parameters: {
    layout: "padded",
    docs: {
      description: {
        component:
          "Compact WCAG 2.2 AA metric delta pill (`+12.4%`, `-3.1%`, `0%`) supporting inverted polarity for metrics where lower values are better (latency, churn, error rates), descriptive `aria-label`, and directional icons.",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof DeltaPill>;

export const PolarityMatrix: Story = {
  render: () => (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="w-40 text-xs font-medium text-muted-foreground">Standard (higher = good)</span>
        <DeltaPill value={12.4} />
        <DeltaPill value={-3.1} />
        <DeltaPill value={0} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="w-40 text-xs font-medium text-muted-foreground">Inverted (lower = good)</span>
        <DeltaPill value={-14.2} invertPolarity />
        <DeltaPill value={8.5} invertPolarity />
        <DeltaPill value={0} invertPolarity />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="w-40 text-xs font-medium text-muted-foreground">Medium & custom units</span>
        <DeltaPill value={4.25} decimals={2} size="md" suffix=" pp" />
        <DeltaPill value={-120} decimals={0} size="md" prefix="$" suffix="" />
      </div>
    </div>
  ),
};
