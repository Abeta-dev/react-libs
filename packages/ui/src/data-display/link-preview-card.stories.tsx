import * as React from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { LinkPreviewCard } from "./link-preview-card";

const meta: Meta<typeof LinkPreviewCard> = {
  title: "Data Display/LinkPreviewCard",
  component: LinkPreviewCard,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof LinkPreviewCard>;

function RichPreviewStory() {
  const [dismissed, setDismissed] = React.useState(false);
  if (dismissed) {
    return (
      <button
        type="button"
        onClick={() => setDismissed(false)}
        className="rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground"
      >
        Restore preview
      </button>
    );
  }
  return (
    <div className="max-w-sm">
      <LinkPreviewCard
        url="https://example.com/engineering/design-systems"
        siteName="Example Engineering"
        title="Building Zero-Dependency Accessible UI Primitives"
        description="How semantic tokens, linear parsers, and keyboard navigation keep component libraries fast and WCAG 2.2 AA compliant."
        onDismiss={() => setDismissed(true)}
      />
    </div>
  );
}

export const RichPreview: Story = {
  render: () => <RichPreviewStory />,
};

export const Compact: Story = {
  args: {
    url: "https://docs.example.com/api/reference",
    siteName: "Example Docs",
    title: "REST API Reference",
    description: "Authentication, pagination, and rate limiting specifications.",
    compact: true,
    onDismiss: () => {},
  },
  render: (args) => (
    <div className="max-w-sm">
      <LinkPreviewCard {...args} />
    </div>
  ),
};
