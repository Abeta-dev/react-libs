import * as React from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Chip, ChipGroup } from "./chip";

const meta: Meta<typeof Chip> = {
  title: "Forms/Chip",
  component: Chip,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof Chip>;

function InteractiveChipGroup() {
  const [selected, setSelected] = React.useState<string[]>(["verified"]);
  const [tags, setTags] = React.useState<string[]>(["React 19", "Tailwind v4", "WCAG 2.2 AA"]);

  const toggle = (key: string) => {
    setSelected((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  return (
    <div className="space-y-6 p-4">
      <ChipGroup legend="Selectable filters" description="Press Space or Enter to toggle.">
        {[
          { key: "verified", label: "Verified" },
          { key: "featured", label: "Featured" },
          { key: "instant", label: "Instant Payout" },
        ].map((item) => (
          <Chip
            key={item.key}
            selected={selected.includes(item.key)}
            onSelectedChange={() => toggle(item.key)}
          >
            {item.label}
          </Chip>
        ))}
      </ChipGroup>

      <ChipGroup legend="Removable tags" description="Click X or press Delete/Backspace.">
        {tags.map((tag) => (
          <Chip
            key={tag}
            variant="info"
            size="touch"
            onRemove={() => setTags((prev) => prev.filter((t) => t !== tag))}
            removeLabel={`Remove ${tag}`}
          >
            {tag}
          </Chip>
        ))}
      </ChipGroup>
    </div>
  );
}

export const Interactive: Story = {
  render: () => <InteractiveChipGroup />,
};
