import * as React from "react";
import type { Meta, StoryObj } from "@storybook/react";
import { expect, userEvent, within } from "storybook/test";
import { Button } from "../forms/button";
import { ResponsiveDialog, type ResponsiveDialogSize } from "./responsive-dialog";

const meta = {
  title: "Core UI Primitives/Overlays & Modals/ResponsiveDialog",
  component: ResponsiveDialog,
  tags: ["autodocs"],
  parameters: {
    layout: "centered",
    docs: {
      description: {
        component:
          "Focus-trapped modal dialog on `sm:+` viewports that automatically adapts into a " +
          "thumb-friendly bottom sheet on mobile (`< 640px`), featuring `Escape` dismissal, " +
          "body scroll lock, semantic tokens, and a `>= 44px` close target.",
      },
    },
  },
} satisfies Meta<typeof ResponsiveDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

function ResponsiveDialogDemo({
  size = "md",
  defaultOpen = false,
}: {
  size?: ResponsiveDialogSize;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = React.useState(defaultOpen);

  return (
    <div>
      <Button type="button" onClick={() => setOpen(true)}>
        Open Responsive Dialog
      </Button>
      <ResponsiveDialog
        open={open}
        onOpenChange={setOpen}
        size={size}
        portal={false}
        title="Export Dataset"
        description="Download the current filtered records as a zero-dependency CSV or XLSX archive."
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={() => setOpen(false)}>
              Download XLSX
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-muted-foreground">
          <p>
            On viewports narrower than 640px, this dialog docks to the bottom edge with a grab handle
            and safe-area inset spacing. On larger screens, it centers cleanly with bounded height.
          </p>
          <p className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-foreground">
            Keyboard focus stays trapped inside while open and returns to the trigger button on close.
          </p>
        </div>
      </ResponsiveDialog>
    </div>
  );
}

export const Interactive: Story = {
  args: {
    open: false,
    onOpenChange: () => {},
    title: "Export Dataset",
  },
  render: () => <ResponsiveDialogDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Open Responsive Dialog" }));
    const dialog = canvas.getByRole("dialog", { name: "Export Dataset" });
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await userEvent.click(canvas.getByRole("button", { name: "Close dialog" }));
    await expect(canvas.queryByRole("dialog")).not.toBeInTheDocument();
  },
};

export const LargeSizeOpen: Story = {
  args: {
    open: true,
    onOpenChange: () => {},
    title: "Export Dataset",
    size: "lg",
  },
  render: () => <ResponsiveDialogDemo size="lg" defaultOpen={true} />,
};
