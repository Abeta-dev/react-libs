import * as React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import axe from "axe-core";
import {
  AccessibleTabBar,
  getTabPanelProps,
  type AccessibleTabItem,
} from "../navigation/accessible-tab-bar";
import { ResponsiveDialog } from "../overlays/responsive-dialog";
import { ErrorBoundary, PanelErrorBoundary } from "../feedback/error-boundary";

describe("AccessibleTabBar & getTabPanelProps", () => {
  const tabs: AccessibleTabItem<"overview" | "activity" | "billing" | "settings">[] = [
    { value: "overview", label: "Overview", badge: 3 },
    { value: "activity", label: "Activity", disabled: true },
    { value: "billing", label: "Billing" },
    { value: "settings", label: "Settings" },
  ];

  function TabHarness({
    activationMode = "automatic",
    variant = "underline",
  }: {
    activationMode?: "automatic" | "manual";
    variant?: "underline" | "pills";
  }) {
    const [active, setActive] = React.useState<"overview" | "activity" | "billing" | "settings">("overview");
    return (
      <div>
        <AccessibleTabBar
          tabs={tabs}
          value={active}
          onValueChange={setActive}
          ariaLabel="Workspace sections"
          idPrefix="ws"
          activationMode={activationMode}
          variant={variant}
        />
        {tabs.map((tab) => (
          <div key={tab.value} {...getTabPanelProps("ws", tab.value, active)}>
            Panel content for {tab.value}
          </div>
        ))}
      </div>
    );
  }

  it("supports roving tabIndex, ArrowLeft/Right/Home/End navigation, disabled skipping, and >=44px targets", () => {
    render(<TabHarness />);

    const tablist = screen.getByRole("tablist", { name: "Workspace sections" });
    expect(tablist).toHaveAttribute("aria-orientation", "horizontal");
    expect(tablist.className).toContain("overflow-x-auto");

    const overview = screen.getByRole("tab", { name: /Overview/i });
    const activity = screen.getByRole("tab", { name: /Activity/i });
    const billing = screen.getByRole("tab", { name: /Billing/i });
    const settings = screen.getByRole("tab", { name: /Settings/i });

    expect(overview).toHaveAttribute("tabindex", "0");
    expect(overview).toHaveAttribute("aria-selected", "true");
    expect(overview.className).toContain("min-h-[44px]");
    expect(overview.className).toContain("min-w-[44px]");
    expect(billing).toHaveAttribute("tabindex", "-1");
    expect(activity).toBeDisabled();

    // ArrowRight from Overview skips disabled Activity -> selects Billing
    overview.focus();
    fireEvent.keyDown(overview, { key: "ArrowRight" });
    expect(document.activeElement).toBe(billing);
    expect(billing).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Panel content for billing");

    // End jumps to Settings
    fireEvent.keyDown(billing, { key: "End" });
    expect(document.activeElement).toBe(settings);
    expect(settings).toHaveAttribute("aria-selected", "true");

    // ArrowRight wraps from Settings back to Overview
    fireEvent.keyDown(settings, { key: "ArrowRight" });
    expect(document.activeElement).toBe(overview);
    expect(overview).toHaveAttribute("aria-selected", "true");

    // ArrowLeft wraps from Overview to Settings
    fireEvent.keyDown(overview, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(settings);

    // Home jumps back to Overview
    fireEvent.keyDown(settings, { key: "Home" });
    expect(document.activeElement).toBe(overview);
  });

  it("supports manual activation mode where arrows move focus and Enter activates", () => {
    render(<TabHarness activationMode="manual" variant="pills" />);

    const overview = screen.getByRole("tab", { name: /Overview/i });
    const billing = screen.getByRole("tab", { name: /Billing/i });

    overview.focus();
    fireEvent.keyDown(overview, { key: "ArrowRight" });
    expect(document.activeElement).toBe(billing);
    // Still overview active until Enter or Space is pressed
    expect(overview).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(billing, { key: "Enter" });
    expect(billing).toHaveAttribute("aria-selected", "true");
  });

  it("ignores modifier-key combos like Alt+ArrowLeft so browser navigation shortcuts are preserved", () => {
    render(<TabHarness />);
    const overview = screen.getByRole("tab", { name: /Overview/i });
    overview.focus();
    fireEvent.keyDown(overview, { key: "ArrowRight", altKey: true });
    expect(document.activeElement).toBe(overview);
    expect(overview).toHaveAttribute("aria-selected", "true");
  });

  it("marks tab badges with data-slot and data-active and uses currentColor contrast-safe active styling", () => {
    const { container } = render(<TabHarness variant="pills" />);

    const overview = screen.getByRole("tab", { name: /Overview/i });
    const billing = screen.getByRole("tab", { name: /Billing/i });

    const activeBadge = overview.querySelector('[data-slot="tab-badge"]');
    expect(activeBadge).not.toBeNull();
    expect(activeBadge).toHaveAttribute("data-active", "true");
    expect(activeBadge?.className).toContain("bg-current/15");
    expect(activeBadge?.className).toContain("text-current");
    expect(activeBadge?.className).not.toContain("text-primary");
    expect(activeBadge?.className).not.toContain("bg-primary/10");

    // Switching to another tab toggles data-active to "false" on the previously selected badge
    fireEvent.click(billing);
    const inactiveBadge = container.querySelector('[data-slot="tab-badge"]');
    expect(inactiveBadge).toHaveAttribute("data-active", "false");
    expect(inactiveBadge?.className).toContain("text-muted-foreground");
  });

  it("passes axe-core WCAG accessibility checks with zero violations", async () => {
    const { container } = render(<TabHarness />);
    const results = await axe.run(container);
    expect(results.violations).toHaveLength(0);
  });
});

describe("ResponsiveDialog", () => {
  it("renders nothing when closed and renders a focus-trapped accessible modal/bottom-sheet when open", async () => {
    const onOpenChange = vi.fn();

    const { rerender } = render(
      <ResponsiveDialog
        open={false}
        onOpenChange={onOpenChange}
        title="Export Report"
        description="Select your preferred output format."
        portal={false}
      >
        <button type="button">Download CSV</button>
      </ResponsiveDialog>
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    rerender(
      <ResponsiveDialog
        open={true}
        onOpenChange={onOpenChange}
        title="Export Report"
        description="Select your preferred output format."
        footer={<button type="button">Confirm</button>}
        portal={false}
      >
        <button type="button">Download CSV</button>
      </ResponsiveDialog>
    );

    const dialog = screen.getByRole("dialog", { name: "Export Report" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog.className).toContain("rounded-t-2xl");
    expect(dialog.className).toContain("sm:rounded-xl");
    expect(document.body.style.overflow).toBe("hidden");

    const closeBtn = screen.getByRole("button", { name: "Close dialog" });
    expect(closeBtn.className).toContain("min-h-[44px]");
    expect(closeBtn.className).toContain("min-w-[44px]");

    // Escape closes dialog
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);

    // Backdrop click closes dialog
    onOpenChange.mockClear();
    fireEvent.click(screen.getByTestId("responsive-dialog-backdrop"));
    expect(onOpenChange).toHaveBeenCalledWith(false);

    // Accessibility audit
    const results = await axe.run(dialog);
    expect(results.violations).toHaveLength(0);

    // Unmount restores body overflow
    rerender(
      <ResponsiveDialog open={false} onOpenChange={onOpenChange} title="Export Report" portal={false} />
    );
    expect(document.body.style.overflow).toBe("");
  });

  it("uses dark-mode safe backdrop scrim and preserves ref-counted scroll lock + LIFO Escape on stacked dialogs", () => {
    const onOuterChange = vi.fn();
    const onInnerChange = vi.fn();

    const { rerender } = render(
      <>
        <ResponsiveDialog open={true} onOpenChange={onOuterChange} title="Outer Dialog" portal={false}>
          <button type="button">Outer Action</button>
        </ResponsiveDialog>
        <ResponsiveDialog open={true} onOpenChange={onInnerChange} title="Inner Dialog" portal={false}>
          <button type="button">Inner Action</button>
        </ResponsiveDialog>
      </>
    );

    const backdrops = screen.getAllByTestId("responsive-dialog-backdrop");
    expect(backdrops[0]?.className).toContain("bg-black/60");
    expect(backdrops[0]?.className).not.toContain("bg-foreground/50");
    expect(document.body.style.overflow).toBe("hidden");

    // Escape closes ONLY the topmost (Inner) dialog
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onInnerChange).toHaveBeenCalledWith(false);
    expect(onOuterChange).not.toHaveBeenCalled();

    // Closing Inner keeps body overflow locked because Outer is still open
    rerender(
      <>
        <ResponsiveDialog open={true} onOpenChange={onOuterChange} title="Outer Dialog" portal={false}>
          <button type="button">Outer Action</button>
        </ResponsiveDialog>
        <ResponsiveDialog open={false} onOpenChange={onInnerChange} title="Inner Dialog" portal={false}>
          <button type="button">Inner Action</button>
        </ResponsiveDialog>
      </>
    );
    expect(document.body.style.overflow).toBe("hidden");

    // Closing Outer releases the scroll lock
    rerender(
      <>
        <ResponsiveDialog open={false} onOpenChange={onOuterChange} title="Outer Dialog" portal={false}>
          <button type="button">Outer Action</button>
        </ResponsiveDialog>
        <ResponsiveDialog open={false} onOpenChange={onInnerChange} title="Inner Dialog" portal={false}>
          <button type="button">Inner Action</button>
        </ResponsiveDialog>
      </>
    );
    expect(document.body.style.overflow).toBe("");
  });
});

describe("ErrorBoundary variants & PanelErrorBoundary", () => {
  const originalConsoleError = console.error;

  beforeEach(() => {
    console.error = vi.fn();
  });

  afterEach(() => {
    console.error = originalConsoleError;
  });

  function CrashingWidget({ crash = true }: { crash?: boolean }) {
    if (crash) {
      throw new Error("Metrics feed unavailable");
    }
    return <div>Healthy widget</div>;
  }

  it("renders panel variant with custom labels and recovers on retry", async () => {
    const onReset = vi.fn();

    function RecoveryHarness() {
      const [broken, setBroken] = React.useState(true);
      return (
        <PanelErrorBoundary
          panelName="Revenue Chart"
          labels={{ retryLabel: "Reload panel" }}
          onReset={() => {
            onReset();
            setBroken(false);
          }}
        >
          <CrashingWidget crash={broken} />
        </PanelErrorBoundary>
      );
    }

    const { container } = render(<RecoveryHarness />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveAttribute("data-variant", "panel");
    expect(screen.getByText("Unable to load Revenue Chart")).toBeInTheDocument();
    expect(screen.getByText("Metrics feed unavailable")).toBeInTheDocument();

    const retryBtn = screen.getByRole("button", { name: "Reload panel" });
    expect(retryBtn.className).toContain("min-h-[44px]");

    const results = await axe.run(container);
    expect(results.violations).toHaveLength(0);

    fireEvent.click(retryBtn);
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Healthy widget")).toBeInTheDocument();
  });

  it("renders inline variant with custom labels and passes axe-core audit", async () => {
    const { container } = render(
      <ErrorBoundary
        variant="inline"
        labels={{
          title: "Filter bar failed",
          description: "Click retry to restore filters.",
          retryLabel: "Restore",
        }}
      >
        <CrashingWidget />
      </ErrorBoundary>
    );

    const alert = screen.getByRole("alert");
    expect(alert).toHaveAttribute("data-variant", "inline");
    expect(alert).toHaveAttribute("aria-atomic", "true");
    expect(screen.getByText("Filter bar failed")).toBeInTheDocument();
    expect(screen.getByText("Click retry to restore filters.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Restore" })).toBeInTheDocument();

    const results = await axe.run(container);
    expect(results.violations).toHaveLength(0);
  });

  it("hides raw internal error.message when showErrorDetails={false} and handles non-Error throws safely", () => {
    function ThrowNullWidget(): React.ReactNode {
      throw null;
    }

    render(
      <PanelErrorBoundary panelName="Secrets Panel" showErrorDetails={false}>
        <CrashingWidget />
      </PanelErrorBoundary>
    );
    expect(screen.queryByText("Metrics feed unavailable")).not.toBeInTheDocument();
    expect(
      screen.getByText("An unexpected error occurred while rendering this component.")
    ).toBeInTheDocument();

    render(
      <ErrorBoundary variant="panel">
        <ThrowNullWidget />
      </ErrorBoundary>
    );
    expect(screen.getByText("Unable to display this section")).toBeInTheDocument();
  });
});
