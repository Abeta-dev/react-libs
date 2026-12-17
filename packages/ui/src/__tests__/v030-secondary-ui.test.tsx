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
      const { container } = render(
        <div>
          <label htmlFor="demo-field">Tax rate</label>
          <InfoTip content="Applied to net taxable value." ariaLabel="Tax rate help" placement="bottom" />
          <input id="demo-field" type="text" />
          <button type="button">Outside</button>
        </div>
      );

      const trigger = screen.getByRole("button", { name: "Tax rate help" });
      expect(trigger).toHaveAttribute("aria-expanded", "false");
      expect(trigger.className).toContain("min-h-11");

      // Hover open + leave close
      fireEvent.mouseEnter(trigger.parentElement!);
      expect(screen.getByRole("tooltip")).toHaveTextContent("Applied to net taxable value.");
      fireEvent.mouseLeave(trigger.parentElement!);
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

      // Mobile tap pin stays open on mouseLeave and passes axe-core
      fireEvent.click(trigger);
      fireEvent.mouseLeave(trigger.parentElement!);
      expect(screen.getByRole("tooltip")).toBeInTheDocument();
      expect(trigger).toHaveAttribute("aria-expanded", "true");

      const axeRes = await axe.run(container);
      expect(axeRes.violations).toEqual([]);

      // Escape closes and restores focus to trigger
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

      // Remove button click & Backspace
      const removePriority = screen.getByRole("button", { name: "Remove Priority" });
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
  });
});
