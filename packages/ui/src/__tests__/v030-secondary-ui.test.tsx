import * as React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import axe from "axe-core";
import { InfoTip } from "../overlays/info-tip";
import { Chip, ChipGroup } from "../forms/chip";
import { NativeSelect } from "../forms/native-select";
import { CountdownUndoToast } from "../feedback/countdown-undo-toast";

describe("v0.30.0 Secondary UI Leaf Primitives", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe("InfoTip (@abeta.dev/ui/info-tip)", () => {
    it("opens on hover, keyboard focus, and tap, dismisses on Escape/outside pointer, and passes axe", async () => {
      const onOpenChange = vi.fn();
      const { container } = render(
        <div>
          <label htmlFor="demo-field">Tax rate</label>
          <InfoTip
            content="Applied to net taxable value."
            ariaLabel="Tax rate help"
            placement="bottom"
            onOpenChange={onOpenChange}
          />
          <input id="demo-field" type="text" />
          <button type="button">Outside</button>
        </div>
      );

      const trigger = screen.getByRole("button", { name: "Tax rate help" });
      expect(trigger).not.toHaveAttribute("aria-expanded");
      expect(trigger).not.toHaveAttribute("aria-controls");
      expect(trigger).not.toHaveAttribute("aria-describedby");
      expect(trigger.className).toContain("min-h-11");

      // Hover open + leave close
      fireEvent.mouseEnter(trigger.parentElement!);
      const tooltip = screen.getByRole("tooltip");
      expect(tooltip).toHaveTextContent("Applied to net taxable value.");
      expect(trigger).toHaveAttribute("aria-describedby", tooltip.id);
      fireEvent.mouseLeave(trigger.parentElement!);
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

      // Focus + click (tap) must invoke onOpenChange(true) only ONCE, pin on mouseLeave, and pass axe-core
      onOpenChange.mockClear();
      fireEvent.focus(trigger);
      fireEvent.click(trigger);
      expect(onOpenChange).toHaveBeenCalledTimes(1);
      expect(onOpenChange).toHaveBeenCalledWith(true);
      fireEvent.mouseLeave(trigger.parentElement!);
      expect(screen.getByRole("tooltip")).toBeInTheDocument();
      expect(trigger).not.toHaveAttribute("aria-expanded");

      const axeRes = await axe.run(container);
      expect(axeRes.violations).toEqual([]);

      // Keyboard blur outside wrapper must close even while pinned
      const outsideInput = screen.getByLabelText("Tax rate");
      fireEvent.blur(trigger, { relatedTarget: outsideInput });
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

      // Escape closes and restores focus to trigger
      fireEvent.click(trigger);
      expect(screen.getByRole("tooltip")).toBeInTheDocument();
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
      expect(trigger).toHaveFocus();

      // Outside pointerdown closes pinned tip
      fireEvent.click(trigger);
      expect(screen.getByRole("tooltip")).toBeInTheDocument();
      fireEvent.pointerDown(screen.getByRole("button", { name: "Outside" }));
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    });
  });

  describe("Chip & ChipGroup (@abeta.dev/ui/chip)", () => {
    it("supports selectable/removable states, Delete/Backspace removal, touch targets, and 0 axe violations", async () => {
      const onSelectedChange = vi.fn();
      const onRemove = vi.fn();

      const { container } = render(
        <ChipGroup
          legend="Active filters"
          description="Select or remove tags"
          error="At least one filter required"
        >
          <Chip selected={false} onSelectedChange={onSelectedChange} size="touch">
            Verified
          </Chip>
          <Chip
            selected={true}
            onSelectedChange={onSelectedChange}
            onRemove={onRemove}
            removeLabel="Remove Express"
            variant="info"
          >
            Express
          </Chip>
          <Chip onRemove={onRemove} removeLabel="Remove Priority" variant="warning">
            Priority
          </Chip>
        </ChipGroup>
      );

      // Selectable chip
      const verifiedBtn = screen.getByRole("button", { name: "Verified" });
      expect(verifiedBtn).toHaveAttribute("aria-pressed", "false");
      expect(verifiedBtn.className).toContain("min-h-11");
      fireEvent.click(verifiedBtn);
      expect(onSelectedChange).toHaveBeenCalledWith(true);

      // Combined selectable + removable chip: keyboard Delete removes without nested buttons
      const expressBtn = screen.getByRole("button", { name: "Express" });
      expect(expressBtn).toHaveAttribute("aria-pressed", "true");
      fireEvent.keyDown(expressBtn, { key: "Delete" });
      expect(onRemove).toHaveBeenCalledTimes(1);

      // Remove button click, Backspace, and expanded mobile touch hitbox
      const removePriority = screen.getByRole("button", { name: "Remove Priority" });
      expect(removePriority.className).toContain("after:-inset-2");
      expect(removePriority.className).toContain("sm:after:inset-0");
      fireEvent.keyDown(removePriority, { key: "Backspace" });
      fireEvent.click(removePriority);
      expect(onRemove).toHaveBeenCalledTimes(3);

      // Fieldset error alert
      expect(screen.getByRole("alert")).toHaveTextContent("At least one filter required");

      const axeRes = await axe.run(container);
      expect(axeRes.violations).toEqual([]);
    });
  });

  describe("NativeSelect (@abeta.dev/ui/native-select)", () => {
    it("wires label/description/error via useId, renders mobile h-11 sm:h-9, and passes axe", async () => {
      const onChange = vi.fn();
      const ref = React.createRef<HTMLSelectElement>();

      const { container } = render(
        <NativeSelect
          ref={ref}
          label="Billing currency"
          description="Used for invoice settlement."
          error="Please choose a currency."
          placeholder="Select currency..."
          defaultValue=""
          onChange={(e) => onChange(e.target.value)}
          options={[
            { value: "INR", label: "Indian Rupee (INR)" },
            { value: "USD", label: "US Dollar (USD)" },
          ]}
        />
      );

      const select = screen.getByLabelText("Billing currency") as HTMLSelectElement;
      expect(ref.current).toBe(select);
      expect(select.className).toContain("h-11");
      expect(select.className).toContain("sm:h-9");
      expect(select).toHaveAttribute("aria-invalid", "true");
      expect(select.getAttribute("aria-describedby")).toContain("-description");
      expect(select.getAttribute("aria-describedby")).toContain("-error");
      expect(screen.getByRole("alert")).toHaveTextContent("Please choose a currency.");

      fireEvent.change(select, { target: { value: "INR" } });
      expect(onChange).toHaveBeenCalledWith("INR");

      const axeRes = await axe.run(container);
      expect(axeRes.violations).toEqual([]);
    });

    it("does not treat aria-invalid='false' as invalid and preserves non-false tokens", () => {
      render(
        <div>
          <NativeSelect
            label="Valid country"
            aria-invalid="false"
            options={[{ value: "IN", label: "India" }]}
          />
          <NativeSelect
            label="Grammar check"
            aria-invalid="grammar"
            options={[{ value: "IN", label: "India" }]}
          />
        </div>
      );

      const validSelect = screen.getByLabelText("Valid country");
      expect(validSelect).not.toHaveAttribute("aria-invalid");
      expect(validSelect.className).not.toContain("border-destructive");

      const grammarSelect = screen.getByLabelText("Grammar check");
      expect(grammarSelect).toHaveAttribute("aria-invalid", "grammar");
      expect(grammarSelect.className).toContain("border-destructive");
    });
  });

  describe("CountdownUndoToast (@abeta.dev/ui/countdown-undo-toast)", () => {
    it("counts down, pauses on hover/focus, fires onCommit/onExpire once, and cancels on Undo", async () => {
      vi.useFakeTimers();
      const onUndo = vi.fn();
      const onCommit = vi.fn();
      const onExpire = vi.fn();

      const { rerender } = render(
        <CountdownUndoToast
          open={true}
          message="Draft deleted"
          description="You can restore it before the timer completes."
          durationMs={2000}
          tickIntervalMs={100}
          onUndo={onUndo}
          onCommit={onCommit}
          onExpire={onExpire}
          labels={{
            undo: "Restore",
            paused: "Holding",
            progressLabel: "Restore countdown",
          }}
        />
      );

      const toast = screen.getByRole("status");
      expect(toast).toHaveAttribute("aria-live", "polite");
      expect(toast).not.toHaveAttribute("aria-atomic");
      const timerBadge = toast.querySelector('[data-slot="countdown-undo-timer"]');
      expect(timerBadge).toHaveAttribute("aria-hidden", "true");
      expect(screen.getByRole("progressbar", { name: "Restore countdown" })).toBeInTheDocument();

      // Advance 1000ms -> still running
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(onCommit).not.toHaveBeenCalled();

      // Hover pauses timer
      fireEvent.mouseEnter(toast);
      expect(toast).toHaveAttribute("data-paused", "true");
      expect(toast.textContent).toContain("Holding");
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(onCommit).not.toHaveBeenCalled();

      // Resume -> finishes and invokes onCommit + onExpire once
      fireEvent.mouseLeave(toast);
      act(() => {
        vi.advanceTimersByTime(1200);
      });
      expect(onCommit).toHaveBeenCalledTimes(1);
      expect(onExpire).toHaveBeenCalledTimes(1);

      // Re-open and click Undo -> cancels commit/expire
      onCommit.mockClear();
      onExpire.mockClear();
      rerender(
        <CountdownUndoToast
          open={false}
          message="Draft deleted"
          durationMs={2000}
          onUndo={onUndo}
          onCommit={onCommit}
          onExpire={onExpire}
        />
      );
      rerender(
        <CountdownUndoToast
          open={true}
          message="Draft deleted"
          durationMs={2000}
          tickIntervalMs={100}
          onUndo={onUndo}
          onCommit={onCommit}
          onExpire={onExpire}
        />
      );

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      expect(onUndo).toHaveBeenCalledTimes(1);
      act(() => {
        vi.advanceTimersByTime(3000);
      });
      expect(onCommit).not.toHaveBeenCalled();
      expect(onExpire).not.toHaveBeenCalled();
    });

    it("passes axe-core WCAG 2.2 AA audit", async () => {
      const { container } = render(
        <CountdownUndoToast
          open={true}
          message="Item archived"
          onUndo={() => {}}
          onDismiss={() => {}}
        />
      );
      const axeRes = await axe.run(container);
      expect(axeRes.violations).toEqual([]);
    });

    it("safely runs parent state updates inside onCommit/onExpire under React.StrictMode without render-phase warnings", () => {
      vi.useFakeTimers();
      const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      function StrictParent() {
        const [open, setOpen] = React.useState(true);
        const [committedCount, setCommittedCount] = React.useState(0);
        const [expiredCount, setExpiredCount] = React.useState(0);

        return (
          <div>
            <span data-testid="strict-counts">{`${committedCount}:${expiredCount}`}</span>
            <CountdownUndoToast
              open={open}
              message="Archived"
              durationMs={400}
              tickIntervalMs={50}
              onUndo={() => setOpen(false)}
              onCommit={() => {
                setCommittedCount((c) => c + 1);
                setOpen(false);
              }}
              onExpire={() => setExpiredCount((c) => c + 1)}
            />
          </div>
        );
      }

      try {
        render(
          <React.StrictMode>
            <StrictParent />
          </React.StrictMode>
        );

        act(() => {
          vi.advanceTimersByTime(600);
        });

        expect(screen.getByTestId("strict-counts")).toHaveTextContent("1:1");
        expect(screen.queryByRole("status")).not.toBeInTheDocument();
        expect(consoleErrorSpy).not.toHaveBeenCalled();
      } finally {
        consoleErrorSpy.mockRestore();
      }
    });
  });
});
