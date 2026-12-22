import * as React from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { AsyncCombobox, type AsyncComboboxOption } from "./async-combobox";

const SAMPLE_CITIES: AsyncComboboxOption<{ timezone: string }>[] = [
  { value: "blr", label: "Bengaluru", description: "Karnataka, India", meta: { timezone: "Asia/Kolkata" } },
  { value: "bom", label: "Mumbai", description: "Maharashtra, India", meta: { timezone: "Asia/Kolkata" } },
  { value: "del", label: "New Delhi", description: "Delhi, India", meta: { timezone: "Asia/Kolkata" } },
  { value: "ber", label: "Berlin", description: "Berlin, Germany", meta: { timezone: "Europe/Berlin" } },
  { value: "lon", label: "London", description: "England, United Kingdom", meta: { timezone: "Europe/London" } },
  { value: "nyc", label: "New York", description: "New York, United States", meta: { timezone: "America/New_York" } },
  { value: "sfo", label: "San Francisco", description: "California, United States", meta: { timezone: "America/Los_Angeles" } },
  { value: "sin", label: "Singapore", description: "Central Region, Singapore", meta: { timezone: "Asia/Singapore" } },
];

async function searchSampleCities(
  query: string,
  signal: AbortSignal
): Promise<ReadonlyArray<AsyncComboboxOption<{ timezone: string }>>> {
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, 180);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    });
  });

  const lower = query.toLowerCase();
  return SAMPLE_CITIES.filter(
    (item) =>
      item.label.toLowerCase().includes(lower) ||
      (item.description?.toLowerCase().includes(lower) ?? false)
  );
}

const meta: Meta<typeof AsyncCombobox> = {
  title: "Forms/AsyncCombobox",
  component: AsyncCombobox,
  tags: ["autodocs"],
  parameters: {
    layout: "padded",
    docs: {
      description: {
        component:
          "Zero-Radix debounced async search combobox with `AbortController` stale-request cancellation, loading/empty/error + retry states, full keyboard navigation, and clearable selection.",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof AsyncCombobox>;

function InteractiveAsyncCombobox() {
  const [selected, setSelected] = React.useState<AsyncComboboxOption<{ timezone: string }> | null>(null);

  return (
    <div className="max-w-sm space-y-3 p-4">
      <AsyncCombobox
        label="Operating city"
        description="Type at least 2 characters (e.g. 'Ben', 'Lon', 'New')."
        placeholder="Search cities..."
        value={selected}
        onChange={setSelected}
        onSearch={searchSampleCities}
      />
      <p className="text-xs text-muted-foreground">
        Selected:{" "}
        <span className="font-medium text-foreground">
          {selected ? `${selected.label} (${selected.meta?.timezone ?? "UTC"})` : "None"}
        </span>
      </p>
    </div>
  );
}

export const InteractiveSearch: Story = {
  render: () => <InteractiveAsyncCombobox />,
};

export const ErrorAndRetryState: Story = {
  render: () => (
    <div className="max-w-sm p-4">
      <AsyncCombobox
        label="Failing directory lookup"
        description="Type any 2+ characters to inspect the accessible alert + retry flow."
        onSearch={async () => {
          throw new Error("Search service temporarily unavailable.");
        }}
      />
    </div>
  ),
};
