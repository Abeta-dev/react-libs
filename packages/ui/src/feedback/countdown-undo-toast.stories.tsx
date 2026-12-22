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

function DeadlineAndAsyncUndoDemo() {
  const [open, setOpen] = React.useState(true);
  const [expiresAtMs, setExpiresAtMs] = React.useState<number | undefined>(undefined);
  const [isUndoing, setIsUndoing] = React.useState(false);
  const [status, setStatus] = React.useState("Deadline-backed countdown running.");
  const undoTimerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    setExpiresAtMs(Date.now() + 8000);
    return () => {
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center gap-3 text-sm">
        <button
          type="button"
          onClick={() => {
            if (undoTimerRef.current !== null) {
              window.clearTimeout(undoTimerRef.current);
              undoTimerRef.current = null;
            }
            setIsUndoing(false);
            setExpiresAtMs(Date.now() + 8000);
            setStatus("Deadline-backed countdown running.");
            setOpen(true);
          }}
          className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
        >
          Reset deadline (8s)
        </button>
        <span className="text-muted-foreground">{status}</span>
      </div>

      <CountdownUndoToast
        open={open}
        message="Record archived"
        description="Countdown stays anchored to expiresAtMs across re-renders and pauses while undoing."
        durationMs={8000}
        expiresAtMs={expiresAtMs}
        isUndoing={isUndoing}
        labels={{ undoing: "Undoing..." }}
        onUndo={() => {
          setIsUndoing(true);
          setStatus("Async undo request in flight...");
          undoTimerRef.current = window.setTimeout(() => {
            undoTimerRef.current = null;
            setIsUndoing(false);
            setOpen(false);
            setStatus("Record restored.");
          }, 900);
        }}
        onCommit={() => {
          setOpen(false);
          setStatus("Archive committed.");
        }}
      />
    </div>
  );
}

export const AbsoluteDeadlineAndAsyncUndo: Story = {
  render: () => <DeadlineAndAsyncUndoDemo />,
};
