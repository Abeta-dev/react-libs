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

function InteractiveMinGapAndSummarySlider() {
  const [range, setRange] = React.useState<[number, number]>([10, 40]);

  return (
    <div className="max-w-sm p-4">
      <RangeSlider
        label="Experience window (years)"
        stops={[0, 5, 10, 15, 20, 25, 30, 40, 50]}
        value={range}
        minGap={10}
        onChange={setRange}
        formatLabel={(v) => `${v} yrs`}
        showTicks
        summary={(low, high) => `Minimum 10-year span enforced — current spread: ${high - low} yrs`}
      />
    </div>
  );
}

export const WithMinGapAndSummary: Story = {
  render: () => <InteractiveMinGapAndSummarySlider />,
};
