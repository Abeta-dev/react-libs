import * as React from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { CountryPicker, type CountryOption } from "./country-picker";

const meta: Meta<typeof CountryPicker> = {
  title: "Forms/CountryPicker",
  component: CountryPicker,
  tags: ["autodocs"],
  parameters: {
    layout: "padded",
    docs: {
      description: {
        component:
          "Zero-Radix accessible searchable country combobox/listbox with WAI-ARIA 1.2 keyboard navigation, localized ISO-3166 alpha-2 defaults, custom option support, and i18n labels.",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof CountryPicker>;

function InteractiveCountryPicker() {
  const [selectedCode, setSelectedCode] = React.useState<string | null>("IN");

  return (
    <div className="max-w-sm space-y-3 p-4">
      <CountryPicker
        label="Billing country"
        description="Search by country name or ISO alpha-2 code."
        value={selectedCode}
        onChange={(code) => setSelectedCode(code)}
      />
      <p className="text-xs text-muted-foreground">
        Selected ISO code: <span className="font-mono font-semibold text-foreground">{selectedCode ?? "None"}</span>
      </p>
    </div>
  );
}

export const DefaultIsoCatalog: Story = {
  render: () => <InteractiveCountryPicker />,
};

const REGIONAL_OPTIONS: CountryOption[] = [
  { code: "IN", name: "India", keywords: ["Bharat", "+91"] },
  { code: "US", name: "United States", keywords: ["USA", "+1"] },
  { code: "GB", name: "United Kingdom", keywords: ["UK", "Britain", "+44"] },
  { code: "DE", name: "Germany", keywords: ["Deutschland", "+49"] },
  { code: "JP", name: "Japan", keywords: ["Nippon", "+81"] },
  { code: "SG", name: "Singapore", disabled: true },
];

export const CustomOptionsAndValidation: Story = {
  render: () => (
    <div className="max-w-sm space-y-6 p-4">
      <CountryPicker
        label="Tax jurisdiction"
        options={REGIONAL_OPTIONS}
        defaultValue="DE"
        placeholder="Type country or dial code..."
      />
      <CountryPicker
        label="Shipping destination"
        options={REGIONAL_OPTIONS}
        error="Please choose a supported destination country."
      />
      <CountryPicker
        label="Locked headquarters"
        options={REGIONAL_OPTIONS}
        defaultValue="US"
        disabled
      />
    </div>
  ),
};
