import type { Meta, StoryObj } from "@storybook/react-vite";
import { Sparkline } from "./sparkline";

const meta: Meta<typeof Sparkline> = {
  title: "Data Display/Sparkline",
  component: Sparkline,
  tags: ["autodocs"],
  parameters: {
    layout: "padded",
    docs: {
      description: {
        component:
          "Lightweight zero-dependency pure-SVG inline sparkline with semantic design-token tones, optional gradient area fill, last-point highlight dot, NaN/empty resilience, and accessible `role=\"img\"` trend summaries.",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof Sparkline>;

export const SemanticTones: Story = {
  render: () => (
    <div className="grid max-w-md grid-cols-2 gap-4 p-4">
      <div className="flex items-center justify-between rounded-md border border-border bg-card p-3">
        <span className="text-xs font-medium text-foreground">Revenue</span>
        <Sparkline data={[12, 18, 15, 22, 28, 34, 41]} tone="success" showLastDot />
      </div>
      <div className="flex items-center justify-between rounded-md border border-border bg-card p-3">
        <span className="text-xs font-medium text-foreground">Error Rate</span>
        <Sparkline data={[9, 7, 11, 14, 12, 18, 21]} tone="destructive" showLastDot />
      </div>
      <div className="flex items-center justify-between rounded-md border border-border bg-card p-3">
        <span className="text-xs font-medium text-foreground">Latency (ms)</span>
        <Sparkline data={[140, 142, 139, 141, 140]} tone="warning" showArea={false} />
      </div>
      <div className="flex items-center justify-between rounded-md border border-border bg-card p-3">
        <span className="text-xs font-medium text-foreground">Throughput</span>
        <Sparkline data={[32, 40, 38, 52, 48, 60]} tone="info" width={96} height={28} showLastDot />
      </div>
      <div className="flex items-center justify-between rounded-md border border-border bg-card p-3">
        <span className="text-xs font-medium text-foreground">Primary Default</span>
        <Sparkline data={[5, 8, 6, 12, 11, 16]} tone="primary" />
      </div>
      <div className="flex items-center justify-between rounded-md border border-border bg-card p-3">
        <span className="text-xs font-medium text-foreground">Empty Series</span>
        <Sparkline data={[]} tone="neutral" />
      </div>
    </div>
  ),
};
