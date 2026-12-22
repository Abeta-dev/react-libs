import * as React from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { MarkdownInline } from "./markdown-inline";

const meta: Meta<typeof MarkdownInline> = {
  title: "Data Display/MarkdownInline",
  component: MarkdownInline,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof MarkdownInline>;

export const Default: Story = {
  args: {
    content:
      "Deploy **v2.4** with *zero downtime* and ~~legacy polling~~ replaced by `SSE`.\nRead the [release notes](https://example.com/releases/2.4) or visit https://example.com/docs.",
  },
  render: (args) => (
    <div className="max-w-lg rounded-xl border border-border bg-card p-4 text-sm">
      <MarkdownInline {...args} />
    </div>
  ),
};

export const UnsafeLinksNeutralized: Story = {
  args: {
    content:
      "Safe link: [Documentation](https://example.com/guide). Blocked link: [Run script](javascript:alert(1)). Escaped syntax: \\*not italic\\*.",
  },
  render: (args) => (
    <div className="max-w-lg rounded-xl border border-border bg-card p-4 text-sm">
      <MarkdownInline {...args} />
    </div>
  ),
};
