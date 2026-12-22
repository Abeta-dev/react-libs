import * as React from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import axe from "axe-core";
import { Sparkline } from "../sparkline";

describe("Sparkline (@abeta.dev/ui/sparkline)", () => {
  it("renders accessible pure-SVG line, area gradient, and last-point dot with trend summary and 0 axe violations", async () => {
    const ref = React.createRef<SVGSVGElement>();
    const { container } = render(
      <Sparkline
        ref={ref}
        data={[10, 14, 12, 20, 25]}
        width={100}
        height={30}
        tone="success"
        showArea
        showLastDot
      />
    );

    const svg = screen.getByRole("img", {
      name: "Sparkline trending up from 10 to 25 across 5 points",
    });
    expect(ref.current).toBe(svg);
    expect(svg).toHaveAttribute("data-tone", "success");
    expect(svg).toHaveAttribute("data-trend", "up");
    expect(svg).toHaveAttribute("data-empty", "false");
    expect(svg.getAttribute("class")).toContain("text-success");

    expect(svg.querySelector('[data-slot="sparkline-line"]')).not.toBeNull();
    expect(svg.querySelector('[data-slot="sparkline-area"]')).not.toBeNull();
    expect(svg.querySelector('[data-slot="sparkline-dot"]')).not.toBeNull();
    expect(svg.innerHTML).not.toContain("NaN");

    expect((await axe.run(container)).violations).toEqual([]);
  });

  it("handles NaN, Infinity, empty arrays, single point, and flat series cleanly without NaN coordinates", async () => {
    const { container } = render(
      <div>
        <Sparkline data={[]} tone="neutral" />
        <Sparkline data={[Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]} />
        <Sparkline data={[42]} tone="info" />
        <Sparkline data={[15, Number.NaN, 15, 15]} tone="warning" showArea={false} />
        <Sparkline
          data={[50, 40, 30]}
          tone="destructive"
          width={Number.NaN}
          height={-10}
          strokeWidth={0}
          min={0}
          max={100}
        />
      </div>
    );

    const emptyGraphs = screen.getAllByRole("img", { name: "Sparkline with no data" });
    expect(emptyGraphs).toHaveLength(2);
    expect(emptyGraphs[0]).toHaveAttribute("data-empty", "true");
    expect(emptyGraphs[0]?.querySelector("line")).not.toBeNull();

    const single = screen.getByRole("img", { name: "Sparkline single point at 42" });
    expect(single.querySelector('[data-slot="sparkline-dot"]')).not.toBeNull();
    expect(single.querySelector('[data-slot="sparkline-line"]')).toBeNull();

    const flat = screen.getByRole("img", { name: "Sparkline flat at 15 across 3 points" });
    expect(flat).toHaveAttribute("data-trend", "flat");
    expect(flat.querySelector('[data-slot="sparkline-area"]')).toBeNull();

    const down = screen.getByRole("img", {
      name: "Sparkline trending down from 50 to 30 across 3 points",
    });
    expect(down).toHaveAttribute("data-trend", "down");
    expect(down).toHaveAttribute("width", "80");
    expect(down).toHaveAttribute("height", "24");

    expect(container.innerHTML).not.toContain("NaN");
    expect((await axe.run(container)).violations).toEqual([]);
  });

  it("supports decorative aria-hidden mode, custom formatValue, and custom labels", () => {
    const { container } = render(
      <div>
        <Sparkline data={[1, 2, 3]} aria-hidden="true" />
        <Sparkline
          data={[10, 20]}
          formatValue={(v) => `$${v}`}
          labels={{ upwardTrend: (a, b, n) => `Up ${a}->${b} (${n})` }}
        />
      </div>
    );

    const svgs = container.querySelectorAll("svg");
    expect(svgs).toHaveLength(2);
    expect(svgs[0]).not.toHaveAttribute("role");
    expect(svgs[0]).not.toHaveAttribute("aria-label");
    expect(svgs[1]).toHaveAttribute("aria-label", "Up $10->$20 (2)");
  });

  it("normalizes inverted or out-of-range explicit min/max bounds without NaN coordinates", () => {
    const { container } = render(
      <div>
        <Sparkline data={[10, 20, 30]} min={50} />
        <Sparkline data={[10, 20, 30]} min={100} max={0} />
      </div>
    );
    expect(container.innerHTML).not.toContain("NaN");
    expect(container.querySelectorAll('[data-slot="sparkline-line"]')).toHaveLength(2);
  });
});
