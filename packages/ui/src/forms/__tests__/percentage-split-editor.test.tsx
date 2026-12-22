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

  it("supports exact basis-point math without float drift, interactive trailing decimals, negative clamping, and 44px mobile controls", () => {
    // Exact integer/basis-point total without float drift (0.1 + 0.2 === 0.3, 33.33*2 + 33.34 === 100)
    expect(
      computeSplitTotals([
        { key: "a", percentage: 0.1 },
        { key: "b", percentage: 0.2 },
      ])
    ).toEqual({ total: 0.3, remaining: 99.7, isOverLimit: false });
    expect(
      computeSplitTotals([
        { key: "a", percentage: 33.33 },
        { key: "b", percentage: 33.33 },
        { key: "c", percentage: 33.34 },
      ])
    ).toEqual({ total: 100, remaining: 0, isOverLimit: false });

    // BigInt normalization conserves exact sum even for huge weights and excludes zero-weight rows
    const hugeSplit = normalizePercentageSplits(
      [
        { key: "a", percentage: 1e308 },
        { key: "b", percentage: 1e308 },
        { key: "c", percentage: 0 },
      ],
      100,
      2
    );
    expect(hugeSplit.map((r) => r.percentage)).toEqual([50, 50, 0]);

    const exactSplit = normalizePercentageSplits(
      [
        { key: "a", percentage: 33.33 },
        { key: "b", percentage: 33.33 },
        { key: "c", percentage: 33.34 },
      ],
      100,
      2
    );
    expect(exactSplit.map((r) => r.percentage)).toEqual([33.33, 33.33, 33.34]);

    const { container } = render(
      <PercentageSplitEditor
        legend="Decimal shares"
        options={OPTIONS}
        defaultRows={[{ key: "us", percentage: 12 }]}
        allowDecimals
        showNormalize
        error="External error"
      />
    );

    const fieldset = container.querySelector("fieldset");
    expect(fieldset).not.toHaveAttribute("aria-invalid");
    const usInput = screen.getByLabelText("United States percentage");
    expect(usInput).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("button", { name: "Auto-normalize" }).className).toContain("min-h-11");

    // Interactive decimal typing preserves trailing "." and ".0" while focused, canonicalizes on blur
    fireEvent.change(usInput, { target: { value: "12." } });
    expect(usInput).toHaveValue("12.");
    fireEvent.change(usInput, { target: { value: "12.0" } });
    expect(usInput).toHaveValue("12.0");
    fireEvent.change(usInput, { target: { value: "12.05" } });
    expect(usInput).toHaveValue("12.05");
    fireEvent.blur(usInput);
    expect(usInput).toHaveValue("12.05");

    // Negative input clamps to 0 instead of inverting sign to +50
    fireEvent.change(usInput, { target: { value: "-50" } });
    expect(usInput).toHaveValue("0");
    expect(screen.getByRole("status")).toHaveTextContent("Total: 0% / 100%");
  });
});
