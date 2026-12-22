import * as React from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import axe from "axe-core";
import { DeltaPill } from "../delta-pill";

describe("DeltaPill (@abeta.dev/ui/delta-pill)", () => {
  it("renders positive, negative, and zero deltas with semantic tokens, icons, and accessible labels", async () => {
    const ref = React.createRef<HTMLSpanElement>();
    const { container } = render(
      <div>
        <DeltaPill ref={ref} value={12.4} />
        <DeltaPill value={-3.1} />
        <DeltaPill value={0} />
        <DeltaPill value={0.02} />
      </div>
    );

    const pills = screen.getAllByRole("img");
    expect(pills).toHaveLength(4);
    expect(ref.current).toBe(pills[0]);

    // Positive
    expect(pills[0]).toHaveTextContent("+12.4%");
    expect(pills[0]).toHaveAttribute("data-direction", "up");
    expect(pills[0]).toHaveAttribute("data-polarity", "positive");
    expect(pills[0]).toHaveAttribute("aria-label", "Increased by 12.4% (favorable)");
    expect(pills[0]?.className).toContain("text-success");

    // Negative
    expect(pills[1]).toHaveTextContent("-3.1%");
    expect(pills[1]).toHaveAttribute("data-direction", "down");
    expect(pills[1]).toHaveAttribute("data-polarity", "negative");
    expect(pills[1]).toHaveAttribute("aria-label", "Decreased by 3.1% (unfavorable)");
    expect(pills[1]?.className).toContain("text-destructive");

    // Zero and near-zero
    expect(pills[2]).toHaveTextContent("0%");
    expect(pills[2]).toHaveAttribute("data-direction", "flat");
    expect(pills[2]).toHaveAttribute("data-polarity", "neutral");
    expect(pills[2]).toHaveAttribute("aria-label", "No change (0%)");
    expect(pills[3]).toHaveTextContent("0%");
    expect(pills[3]).toHaveAttribute("data-direction", "flat");

    // Must never spam live regions in KPI tables
    expect(container.querySelector('[role="status"]')).toBeNull();

    expect((await axe.run(container)).violations).toEqual([]);
  });

  it("inverts polarity semantics for lower-is-better metrics like latency or churn", () => {
    render(
      <div>
        <DeltaPill value={-8.5} invertPolarity />
        <DeltaPill value={4.2} invertPolarity />
      </div>
    );

    const improved = screen.getByRole("img", { name: "Decreased by 8.5% (favorable)" });
    expect(improved).toHaveAttribute("data-direction", "down");
    expect(improved).toHaveAttribute("data-polarity", "positive");
    expect(improved.className).toContain("text-success");

    const regressed = screen.getByRole("img", { name: "Increased by 4.2% (unfavorable)" });
    expect(regressed).toHaveAttribute("data-direction", "up");
    expect(regressed).toHaveAttribute("data-polarity", "negative");
    expect(regressed.className).toContain("text-destructive");
  });

  it("handles nullish/non-finite inputs, fallback nodes, custom formatting, and localized labels", () => {
    const { container } = render(
      <div>
        <DeltaPill value={null} />
        <DeltaPill value={undefined} />
        <DeltaPill value={Number.NaN} />
        <DeltaPill value={Number.POSITIVE_INFINITY} fallback={<span data-testid="na">N/A</span>} />
        <DeltaPill
          value={2.5}
          decimals={2}
          prefix="$"
          suffix=""
          size="md"
          showIcon={false}
          labels={{ increased: "Up", favorable: "good" }}
        />
      </div>
    );

    expect(screen.getByTestId("na")).toHaveTextContent("N/A");
    const custom = screen.getByRole("img", { name: "Up $2.50 (good)" });
    expect(custom).toHaveTextContent("+$2.50");
    expect(custom.querySelector("svg")).toBeNull();
    expect(container.querySelectorAll('[data-slot="delta-pill"]')).toHaveLength(1);
  });

  it("handles non-finite decimals gracefully without NaN or negative zero", () => {
    render(
      <div>
        <DeltaPill value={12.4} decimals={Number.NaN} />
        <DeltaPill value={-0.0001} decimals={2} />
      </div>
    );
    const pills = screen.getAllByRole("img");
    expect(pills[0]).toHaveTextContent("+12.4%");
    expect(pills[1]).toHaveTextContent("0.00%");
    expect(pills[1]).toHaveAttribute("data-direction", "flat");
  });
});
