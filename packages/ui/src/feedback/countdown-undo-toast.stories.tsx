import * as React from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { CountdownUndoToast } from "./countdown-undo-toast";

const meta: Meta<typeof CountdownUndoToast> = {
  title: "Feedback/CountdownUndoToast",
  component: CountdownUndoToast,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof CountdownUndoToast>;

function InteractiveCountdownToast() {
  const [open, setOpen] = React.useState(true);
  const [status, setStatus] = React.useState("Waiting for decision...");

  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center gap-3 text-sm">
        <button
          type="button"
          onClick={() => {
            setStatus("Countdown active — hover or focus to pause.");
            setOpen(true);
          }}
          className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
        >
          Trigger archive action
        </button>
        <span className="text-muted-foreground">{status}</span>
      </div>

      <CountdownUndoToast
        open={open}
        message="Invoice draft archived"
        description="Hover or focus to pause the countdown."
        durationMs={5000}
        onUndo={() => {
          setOpen(false);
          setStatus("Action undone.");
        }}
        onCommit={() => {
          setOpen(false);
          setStatus("Action committed permanently.");
        }}
        onDismiss={() => {
          setOpen(false);
          setStatus("Toast dismissed.");
        }}
      />
    </div>
  );
}

export const Interactive: Story = {
  render: () => <InteractiveCountdownToast />,
};
