import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import axe from "axe-core";
import { CountdownUndoToast } from "../countdown-undo-toast";

describe("CountdownUndoToast (expiresAtMs deadline & isUndoing backpressure)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("computes remaining time from absolute expiresAtMs and never resets across re-renders or prop updates", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-22T12:00:00.000Z"));

    const onUndo = vi.fn();
    const onCommit = vi.fn();
    const onExpire = vi.fn();
    const deadlineMs = Date.now() + 5000;

    const { rerender } = render(
      <CountdownUndoToast
        open={true}
        message="Item archived"
        durationMs={5000}
        expiresAtMs={deadlineMs}
        tickIntervalMs={100}
        onUndo={onUndo}
        onCommit={onCommit}
        onExpire={onExpire}
      />
    );

    const timerBadge = () =>
      document.querySelector('[data-slot="countdown-undo-timer"]')?.textContent ?? "";
    const progress = () => screen.getByRole("progressbar");

    expect(timerBadge()).toBe("5s");
    expect(Number(progress().getAttribute("aria-valuenow"))).toBe(5000);
    expect(Number(progress().getAttribute("aria-valuemax"))).toBe(5000);

    // Advance 2500ms -> 2500ms remaining ("3s")
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(timerBadge()).toBe("3s");
    expect(Number(progress().getAttribute("aria-valuenow"))).toBe(2500);
    expect(onCommit).not.toHaveBeenCalled();

    // Parent re-renders with fresh callbacks, updated copy, and even a different durationMs:
    // expiresAtMs stays identical, so remaining time must NOT reset!
    rerender(
      <CountdownUndoToast
        open={true}
        message="Item archived (synced)"
        description="Updated detail copy"
        durationMs={9000}
        expiresAtMs={deadlineMs}
        tickIntervalMs={100}
        onUndo={vi.fn()}
        onCommit={onCommit}
        onExpire={onExpire}
      />
    );

    expect(timerBadge()).toBe("3s");
    expect(Number(progress().getAttribute("aria-valuenow"))).toBe(2500);

    // Advance remaining 2500ms -> commits & expires exactly once at the original deadline
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(timerBadge()).toBe("0s");
  });

  it("handles expiresAtMs larger than default durationMs with valid ARIA bounds and updates when expiresAtMs changes", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-22T12:00:00.000Z"));

    const onCommit = vi.fn();
    const firstDeadline = Date.now() + 10000;

    const { rerender } = render(
      <CountdownUndoToast
        open={true}
        message="Bulk archive"
        expiresAtMs={firstDeadline}
        tickIntervalMs={100}
        onUndo={vi.fn()}
        onCommit={onCommit}
      />
    );

    const progress = screen.getByRole("progressbar");
    const valuenow = Number(progress.getAttribute("aria-valuenow"));
    const valuemax = Number(progress.getAttribute("aria-valuemax"));
    expect(valuenow).toBe(10000);
    expect(valuemax).toBe(10000);
    expect(valuenow).toBeLessThanOrEqual(valuemax);

    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(Number(screen.getByRole("progressbar").getAttribute("aria-valuenow"))).toBe(6000);

    // Switching to a new absolute deadline updates the active countdown cleanly
    const secondDeadline = Date.now() + 3000;
    rerender(
      <CountdownUndoToast
        open={true}
        message="Second archive"
        expiresAtMs={secondDeadline}
        tickIntervalMs={100}
        onUndo={vi.fn()}
        onCommit={onCommit}
      />
    );
    expect(Number(screen.getByRole("progressbar").getAttribute("aria-valuenow"))).toBe(3000);

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it("commits once immediately when mounted with an already-expired expiresAtMs (StrictMode safe) and falls back on non-finite expiresAtMs", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-22T12:00:00.000Z"));

    const onCommit = vi.fn();
    const onExpire = vi.fn();
    render(
      <React.StrictMode>
        <CountdownUndoToast
          open={true}
          message="Past deadline"
          expiresAtMs={Date.now() - 250}
          onUndo={vi.fn()}
          onCommit={onCommit}
          onExpire={onExpire}
        />
      </React.StrictMode>
    );

    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onExpire).toHaveBeenCalledTimes(1);

    // Non-finite expiresAtMs falls back to relative durationMs
    const onCommitFallback = vi.fn();
    render(
      <CountdownUndoToast
        open={true}
        message="Fallback timer"
        durationMs={1500}
        expiresAtMs={Number.NaN}
        tickIntervalMs={100}
        onUndo={vi.fn()}
        onCommit={onCommitFallback}
      />
    );

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onCommitFallback).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(onCommitFallback).toHaveBeenCalledTimes(1);
  });

  it("disables Undo with aria-busy='true', shows a spinner, pauses countdown while isUndoing=true, and recovers if async undo fails", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-22T12:00:00.000Z"));

    const onUndo = vi.fn();
    const onCommit = vi.fn();
    const onExpire = vi.fn();

    function AsyncUndoHarness() {
      const [isUndoing, setIsUndoing] = React.useState(false);
      return (
        <div>
          <CountdownUndoToast
            open={true}
            message="Order deleted"
            durationMs={2000}
            tickIntervalMs={100}
            isUndoing={isUndoing}
            pauseOnHover={false}
            pauseOnFocus={false}
            labels={{ undo: "Undo", undoing: "Undoing..." }}
            onUndo={() => {
              onUndo();
              setIsUndoing(true);
            }}
            onCommit={onCommit}
            onExpire={onExpire}
          />
          <button type="button" onClick={() => setIsUndoing(false)}>
            Simulate undo error
          </button>
        </div>
      );
    }

    render(<AsyncUndoHarness />);

    const undoBtn = screen.getByRole("button", { name: "Undo" });
    expect(undoBtn).not.toBeDisabled();
    expect(undoBtn).not.toHaveAttribute("aria-busy");

    // Let 800ms elapse, then click Undo -> enters in-flight isUndoing state
    act(() => {
      vi.advanceTimersByTime(800);
    });
    fireEvent.click(undoBtn);
    expect(onUndo).toHaveBeenCalledTimes(1);

    const busyBtn = screen.getByRole("button", { name: "Undoing..." });
    expect(busyBtn).toBeDisabled();
    expect(busyBtn).toHaveAttribute("aria-busy", "true");
    expect(busyBtn.querySelector(".animate-spin")).toBeInTheDocument();

    const toastEl = document.querySelector('[data-slot="countdown-undo-toast"]') as HTMLElement;
    expect(toastEl).toHaveAttribute("data-undoing", "true");
    expect(toastEl).toHaveAttribute("data-paused", "true");

    // Clicking disabled button again is blocked; advancing 10s while isUndoing=true must NOT commit/expire
    fireEvent.click(busyBtn);
    expect(onUndo).toHaveBeenCalledTimes(1);
    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(onCommit).not.toHaveBeenCalled();
    expect(onExpire).not.toHaveBeenCalled();

    // Async undo fails and caller clears isUndoing -> button re-enables and countdown resumes
    fireEvent.click(screen.getByRole("button", { name: "Simulate undo error" }));
    const retriedBtn = screen.getByRole("button", { name: "Undo" });
    expect(retriedBtn).not.toBeDisabled();
    expect(retriedBtn).not.toHaveAttribute("aria-busy");

    // Advance remaining 1200ms -> commits once
    act(() => {
      vi.advanceTimersByTime(1300);
    });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it("pauses expiresAtMs deadline commit while isUndoing is true", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-22T12:00:00.000Z"));

    const onCommit = vi.fn();
    const deadlineMs = Date.now() + 1000;

    render(
      <CountdownUndoToast
        open={true}
        message="Item archived"
        expiresAtMs={deadlineMs}
        isUndoing={true}
        tickIntervalMs={100}
        onUndo={vi.fn()}
        onCommit={onCommit}
      />
    );

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("passes axe-core WCAG 2.2 AA audit in both deadline and isUndoing states", async () => {
    const deadlineMs = Date.now() + 6000;
    const { container, rerender, unmount } = render(
      <CountdownUndoToast
        open={true}
        message="Record archived"
        description="Click Undo to restore."
        expiresAtMs={deadlineMs}
        tickIntervalMs={60_000}
        onUndo={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    const idleResults = await axe.run(container);
    expect(idleResults.violations).toEqual([]);

    rerender(
      <CountdownUndoToast
        open={true}
        message="Record archived"
        description="Restoring record..."
        expiresAtMs={deadlineMs}
        tickIntervalMs={60_000}
        isUndoing={true}
        labels={{ undoing: "Undoing..." }}
        onUndo={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    const busyResults = await axe.run(container);
    expect(busyResults.violations).toEqual([]);
    unmount();
  });

  it("announces in-flight isUndoing state politely in role='status' and blocks Dismiss button & Escape while isUndoing=true", () => {
    const onDismiss = vi.fn();
    render(
      <CountdownUndoToast
        open={true}
        message="Invoice archived"
        durationMs={5000}
        isUndoing={true}
        labels={{ undo: "Undo", undoing: "Restoring invoice...", dismiss: "Dismiss" }}
        onUndo={vi.fn()}
        onDismiss={onDismiss}
      />
    );

    const statusRegion = screen.getByRole("status");
    expect(statusRegion.textContent).toContain("Restoring invoice...");

    const dismissBtn = screen.getByRole("button", { name: "Dismiss" });
    expect(dismissBtn).toBeDisabled();
    fireEvent.click(dismissBtn);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("enforces mobile min-w-0 truncation, trims progressbar aria-label, and falls back when empty", async () => {
    const { container, rerender } = render(
      <CountdownUndoToast
        open={true}
        message="VeryLongUnbreakableInvoiceIdentifierThatShouldTruncateCleanlyOnMobile375px"
        description="Secondary detail copy"
        durationMs={5000}
        tickIntervalMs={60_000}
        labels={{ progressLabel: "   ", paused: "   " }}
        onUndo={vi.fn()}
      />
    );

    const progress = screen.getByRole("progressbar");
    expect(progress).toHaveAttribute("aria-label", "Time remaining to undo");

    const announcement = container.querySelector('[data-slot="countdown-undo-announcement"]') as HTMLElement;
    expect(announcement.className).toContain("min-w-0");
    expect(announcement.parentElement?.className).toContain("min-w-0");
    expect(announcement.querySelector("span")?.className).toContain("min-w-0");
    expect(announcement.querySelector("span")?.className).toContain("truncate");

    // Hovering with whitespace-only paused label must NOT emit dangling "5s · " trailing space
    const toastEl = container.querySelector('[data-slot="countdown-undo-toast"]') as HTMLElement;
    fireEvent.mouseEnter(toastEl);
    const timer = container.querySelector('[data-slot="countdown-undo-timer"]') as HTMLElement;
    expect(timer.textContent).toBe("5s");

    expect((await axe.run(container)).violations).toEqual([]);

    // Trailing spaces in custom progressLabel, undo, undoing, dismiss are trimmed cleanly and spinner respects reduced motion
    rerender(
      <CountdownUndoToast
        open={true}
        message="Archived"
        durationMs={5000}
        tickIntervalMs={9_999_999_999}
        isUndoing={true}
        labels={{ progressLabel: "  Undo timer  ", undo: "   ", undoing: "  Working  ", dismiss: "  Close  " }}
        onUndo={vi.fn()}
        onDismiss={vi.fn()}
      />
    );
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-label", "Undo timer");
    const busyUndo = screen.getByRole("button", { name: "Working" });
    expect(busyUndo.querySelector(".motion-reduce\\:animate-none")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("recovers from focus-disable deadlock when Undo button is focused, disabled during async undo, and fails", () => {
    vi.useFakeTimers();
    const onCommit = vi.fn();

    function FailedAsyncUndoHarness() {
      const [isUndoing, setIsUndoing] = React.useState(false);
      return (
        <div>
          <CountdownUndoToast
            open={true}
            message="Item archived"
            durationMs={1000}
            tickIntervalMs={100}
            isUndoing={isUndoing}
            onUndo={() => setIsUndoing(true)}
            onCommit={onCommit}
          />
          <button type="button" onClick={() => setIsUndoing(false)}>
            Fail undo
          </button>
        </div>
      );
    }

    render(<FailedAsyncUndoHarness />);
    const undoBtn = screen.getByRole("button", { name: "Undo" });
    // Focus Undo button (sets focused=true) then click (triggers isUndoing=true -> disables button without blur)
    fireEvent.focus(undoBtn);
    fireEvent.click(undoBtn);
    const toastEl = document.querySelector('[data-slot="countdown-undo-toast"]') as HTMLElement;
    expect(toastEl).toHaveAttribute("data-paused", "true");

    // Simulate async undo failure: isUndoing returns to false while activeElement is outside toast
    fireEvent.click(screen.getByRole("button", { name: "Fail undo" }));
    expect(toastEl).toHaveAttribute("data-paused", "false");

    act(() => {
      vi.advanceTimersByTime(1200);
    });
    expect(onCommit).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
