import * as React from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { RangeSlider } from "./range-slider";

const NON_LINEAR_PRICE_STOPS = [0, 1000, 5000, 10000, 50000, 100000, 1000000] as const;

const meta: Meta<typeof RangeSlider> = {
  title: "Forms/RangeSlider",
  component: RangeSlider,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof RangeSlider>;

function formatCompactPrice(value: number): string {
  if (value === 0) return "$0";
  if (value >= 1_000_000) return `$${value / 1_000_000}M`;
  if (value >= 1_000) return `$${value / 1_000}k`;
  return `$${value}`;
}

function InteractiveDiscreteRangeSlider() {
  const [range, setRange] = React.useState<[number, number]>([5000, 100000]);

  return (
    <div className="max-w-sm space-y-3 p-4">
      <RangeSlider
        label="Budget range"
        stops={NON_LINEAR_PRICE_STOPS}
        value={range}
        onChange={setRange}
        formatLabel={formatCompactPrice}
        showTicks
        labels={{
          minLabel: "Minimum budget",
          maxLabel: "Maximum budget",
        }}
      />
      <p className="text-xs tabular-nums text-muted-foreground">
        Selected raw values: [{range[0].toLocaleString()}, {range[1].toLocaleString()}]
      </p>
    </div>
  );
}

export const DiscreteNonLinearStops: Story = {
  render: () => <InteractiveDiscreteRangeSlider />,
};
