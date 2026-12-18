import * as React from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { RangeInputs } from "./range-inputs";

const meta: Meta<typeof RangeInputs> = {
  title: "Forms/RangeInputs",
  component: RangeInputs,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof RangeInputs>;

function InteractiveCurrencyRange() {
  const [range, setRange] = React.useState<{ min: number | null; max: number | null }>({
    min: 5000,
    max: 25000,
  });
  const [resetKey, setResetKey] = React.useState(0);

  return (
    <div className="max-w-sm space-y-3">
      <RangeInputs
        legend="Monthly budget"
        min={range.min}
        max={range.max}
        scale={100}
        resetKey={resetKey}
        unitPrefix="$"
        unitSuffix="USD"
        onChange={setRange}
      />
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          Minor units: min={String(range.min)}, max={String(range.max)}
        </span>
        <button
          type="button"
          className="underline hover:text-foreground"
          onClick={() => {
            setRange({ min: null, max: null });
            setResetKey((k) => k + 1);
          }}
        >
          Clear
        </button>
      </div>
    </div>
  );
}

export const CurrencyMinorUnits: Story = {
  render: () => <InteractiveCurrencyRange />,
};
