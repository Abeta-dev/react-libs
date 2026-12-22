import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import axe from "axe-core";
import {
  PercentageSplitEditor,
  computeSplitTotals,
  normalizePercentageSplits,
  type PercentageSplitOption,
  type PercentageSplitRow,
} from "../percentage-split-editor";

const OPTIONS: PercentageSplitOption[] = [
  { value: "us", label: "United States" },
  { value: "in", label: "India" },
  { value: "de", label: "Germany" },
  { value: "jp", label: "Japan" },
];

describe("PercentageSplitEditor (@abeta.dev/ui/percentage-split-editor)", () => {
  it("computes totals and normalizes splits exactly using largest-remainder rounding", () => {
    const totals = computeSplitTotals([
      { key: "us", percentage: 40 },
      { key: "in", percentage: 35 },
      { key: "de", percentage: null },
    ]);
    expect(totals).toEqual({ total: 75, remaining: 25, isOverLimit: false });

    const evenSplit = normalizePercentageSplits([
      { key: "a", percentage: 1 },
      { key: "b", percentage: 1 },
      { key: "c", percentage: 1 },
    ]);
    expect(evenSplit.map((r) => r.percentage)).toEqual([34, 33, 33]);
    expect(evenSplit.reduce((sum, r) => sum + (r.percentage ?? 0), 0)).toBe(100);

    const zeroSplit = normalizePercentageSplits([{ key: "a", percentage: 0 }]);
    expect(zeroSplit[0]?.percentage).toBe(0);
  });

  it("adds, edits, removes rows, announces live status, warns when over 100%, and passes axe", async () => {
    const onChange = vi.fn();
    const { container } = render(
      <PercentageSplitEditor
        legend="Regional allocation"
        description="Allocate percentages across target regions."
        options={OPTIONS}
        defaultRows={[{ key: "us", percentage: 60 }]}
        onChange={onChange}
        maxRows={3}
        showNormalize
      />
    );

    expect(screen.getByRole("status")).toHaveTextContent("Total: 60% / 100%");
    expect(screen.getByRole("status")).toHaveTextContent("40% remaining");

    // Add India row via select
    const addSelect = screen.getByLabelText("Add allocation row");
    fireEvent.change(addSelect, { target: { value: "in" } });
    expect(screen.getByLabelText("India percentage")).toBeInTheDocument();

    // Enter 55% for India -> total 115% triggers alert
    const indiaInput = screen.getByLabelText("India percentage");
    fireEvent.change(indiaInput, { target: { value: "55" } });
    expect(screen.getByRole("status")).toHaveTextContent("Total: 115% / 100%");
    expect(screen.getByRole("alert")).toHaveTextContent("Total (115%) exceeds the 100% limit.");
    expect(indiaInput).toHaveAttribute("aria-invalid", "true");

    // Run axe-core in over-limit error state
    expect((await axe.run(container)).violations).toEqual([]);

    // Auto-normalize brings total back to exact 100%
    fireEvent.click(screen.getByRole("button", { name: "Auto-normalize" }));
    expect(screen.getByRole("status")).toHaveTextContent("Total: 100% / 100%");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    // Remove India row
    fireEvent.click(screen.getByRole("button", { name: "Remove India" }));
    expect(screen.queryByLabelText("India percentage")).not.toBeInTheDocument();
  });

  it("clamps edited inputs in clamp mode and supports decimal mode + custom labels", () => {
    const changes: PercentageSplitRow[][] = [];
    render(
      <PercentageSplitEditor
        legend="Clamped shares"
        options={OPTIONS}
        defaultRows={[
          { key: "us", percentage: 70 },
          { key: "de", percentage: 10 },
        ]}
        validationMode="clamp"
        allowDecimals
        onChange={(next) => changes.push(next)}
        labels={{
          totalLabel: (total, max) => `Sum ${total}/${max}`,
          remainingLabel: (rem) => `Left ${rem}`,
        }}
      />
    );

    const deInput = screen.getByLabelText("Germany percentage");
    fireEvent.change(deInput, { target: { value: "45.5" } });

    // Clamped to 30% because US is already 70%
    expect(deInput).toHaveValue("30");
    expect(screen.getByRole("status")).toHaveTextContent("Sum 100/100");
    expect(screen.getByRole("status")).toHaveTextContent("Left 0");
    expect(changes.at(-1)?.find((r) => r.key === "de")?.percentage).toBe(30);

    // Decimal entry below limit preserved
    fireEvent.change(deInput, { target: { value: "12.25" } });
    expect(deInput).toHaveValue("12.25");
    expect(screen.getByRole("status")).toHaveTextContent("Sum 82.25/100");
  });

  it("enforces maxRows limit and disabled state", () => {
    render(
      <PercentageSplitEditor
        legend="Max rows"
        options={OPTIONS}
        rows={[
          { key: "us", percentage: 50 },
          { key: "in", percentage: 50 },
        ]}
        maxRows={2}
        disabled
      />
    );

    expect(screen.queryByLabelText("Add allocation row")).not.toBeInTheDocument();
    expect(screen.getByLabelText("United States percentage")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Remove United States" })).toBeDisabled();
  });
});
