import * as React from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { FileText, Sparkles, User } from "lucide-react";
import { ComposerCommandMenu, type ComposerCommandItem } from "./composer-command-menu";

const meta: Meta<typeof ComposerCommandMenu> = {
  title: "Overlays/ComposerCommandMenu",
  component: ComposerCommandMenu,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof ComposerCommandMenu>;

const SAMPLE_ITEMS: ComposerCommandItem[] = [
  {
    id: "summarize",
    label: "Summarize thread",
    shortcut: "/summarize",
    description: "Insert a concise bullet summary of recent messages.",
    group: "Commands",
    icon: <Sparkles className="h-4 w-4" />,
  },
  {
    id: "template",
    label: "Insert meeting notes",
    shortcut: "/notes",
    description: "Structured agenda, decisions, and action items.",
    group: "Commands",
    icon: <FileText className="h-4 w-4" />,
  },
  {
    id: "alex",
    label: "Alex Rivera",
    shortcut: "@alex",
    description: "Staff Frontend Engineer",
    group: "Mentions",
    icon: <User className="h-4 w-4" />,
  },
  {
    id: "priya",
    label: "Priya Nair",
    shortcut: "@priya",
    description: "Design Systems Lead",
    group: "Mentions",
    icon: <User className="h-4 w-4" />,
  },
];

function InteractiveComposerMenu() {
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [selectedLabel, setSelectedLabel] = React.useState<string | null>(null);

  return (
    <div className="max-w-md space-y-3 p-4">
      <ComposerCommandMenu
        items={SAMPLE_ITEMS}
        activeIndex={activeIndex}
        onActiveIndexChange={setActiveIndex}
        onSelect={(item) => setSelectedLabel(item.label)}
        ariaLabel="Composer slash commands and mentions"
      />
      <p className="text-xs text-muted-foreground">
        Last selected: <strong className="text-foreground">{selectedLabel ?? "None"}</strong>
      </p>
    </div>
  );
}

export const GroupedInteractive: Story = {
  render: () => <InteractiveComposerMenu />,
};

export const EmptyState: Story = {
  render: () => (
    <div className="max-w-md p-4">
      <ComposerCommandMenu
        items={[]}
        placement="inline"
        onSelect={() => {}}
        emptyMessage="No commands match your query."
      />
    </div>
  ),
};
