import * as React from "react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { RangeSlider } from "../range-slider";

const PRICE_STOPS = [0, 1000, 5000, 10000, 50000, 100000, 1000000] as const;

function formatCompactCurrency(value: number): string {
  if (value === 0) return "$0";
  if (value >= 1_000_000) return `$${value / 1_000_000}M`;
  if (value >= 1_000) return `$${value / 1_000}k`;
  return `$${value}`;
}

describe("RangeSlider (@abeta.dev/ui/range-slider)", () => {
  it("maps non-linear discrete stop arrays accurately and emits clamped [min, max] values", () => {
    const onChange = vi.fn();

    function ControlledHarness() {
      const [val, setVal] = React.useState<[number, number]>([1000, 100000]);
      return (
        <RangeSlider
          label="Price filter"
          stops={PRICE_STOPS}
          value={val}
          onChange={(next) => {
            setVal(next);
            onChange(next);
          }}
          formatLabel={formatCompactCurrency}
          showTicks
          labels={{ minLabel: "Minimum price", maxLabel: "Maximum price" }}
        />
      );
    }

    render(<ControlledHarness />);

    const minSlider = screen.getByRole("slider", { name: "Minimum price" }) as HTMLInputElement;
    const maxSlider = screen.getByRole("slider", { name: "Maximum price" }) as HTMLInputElement;

    expect(minSlider.type).toBe("range");
    expect(maxSlider.type).toBe("range");
    expect(minSlider.value).toBe("1");
    expect(maxSlider.value).toBe("5");
    expect(minSlider).toHaveAttribute("aria-valuetext", "$1k");
    expect(maxSlider).toHaveAttribute("aria-valuetext", "$100k");
    expect(minSlider).toHaveAttribute("data-stop-value", "1000");
    expect(maxSlider).toHaveAttribute("data-stop-value", "100000");
    expect(document.querySelector('[data-slot="range-slider-readout"]')?.textContent).toBe("$1k – $100k");

    // Move min thumb to index 3 (10000)
    fireEvent.change(minSlider, { target: { value: "3" } });
    expect(onChange).toHaveBeenLastCalledWith([10000, 100000]);
    expect(minSlider).toHaveAttribute("aria-valuetext", "$10k");

    // Attempt to move min thumb past max index (index 6 -> 1000000): must clamp to max (index 5 -> 100000)
    fireEvent.change(minSlider, { target: { value: "6" } });
    expect(onChange).toHaveBeenLastCalledWith([100000, 100000]);
    expect(minSlider.value).toBe("5");

    // Attempt to move max thumb below min index (index 2 -> 5000): must remain clamped at min (index 5 -> 100000)
    onChange.mockClear();
    fireEvent.change(maxSlider, { target: { value: "2" } });
    expect(onChange).not.toHaveBeenCalled();
    expect(maxSlider.value).toBe("5");
  });

  it("supports keyboard navigation (ArrowRight/Up, ArrowLeft/Down, PageUp/PageDown, Home, End) with min <= max clamping", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onValueCommit = vi.fn();

    render(
      <RangeSlider
        aria-label="Budget range"
        stops={PRICE_STOPS}
        defaultValue={[5000, 100000]}
        onChange={onChange}
        onValueCommit={onValueCommit}
        formatLabel={formatCompactCurrency}
        minAriaLabel="Min budget"
        maxAriaLabel="Max budget"
      />
    );

    const minSlider = screen.getByRole("slider", { name: "Min budget" }) as HTMLInputElement;
    const maxSlider = screen.getByRole("slider", { name: "Max budget" }) as HTMLInputElement;

    minSlider.focus();
    expect(minSlider).toHaveFocus();

    // ArrowRight moves min from index 2 (5000) -> index 3 (10000)
    await user.keyboard("{ArrowRight}");
    expect(onChange).toHaveBeenLastCalledWith([10000, 100000]);
    expect(onValueCommit).toHaveBeenLastCalledWith([10000, 100000]);

    // ArrowUp moves min to index 4 (50000)
    await user.keyboard("{ArrowUp}");
    expect(onChange).toHaveBeenLastCalledWith([50000, 100000]);

    // End moves min to max bound (index 5 -> 100000, never exceeding max)
    await user.keyboard("{End}");
    expect(onChange).toHaveBeenLastCalledWith([100000, 100000]);
    expect(minSlider.value).toBe("5");

    // Home moves min back to index 0 (0)
    await user.keyboard("{Home}");
    expect(onChange).toHaveBeenLastCalledWith([0, 100000]);
    expect(minSlider.value).toBe("0");

    // Focus max thumb: ArrowRight moves index 5 (100000) -> index 6 (1000000)
    maxSlider.focus();
    await user.keyboard("{ArrowRight}");
    expect(onChange).toHaveBeenLastCalledWith([0, 1000000]);

    // ArrowLeft / ArrowDown step backward
    await user.keyboard("{ArrowLeft}");
    expect(onChange).toHaveBeenLastCalledWith([0, 100000]);
    await user.keyboard("{ArrowDown}");
    expect(onChange).toHaveBeenLastCalledWith([0, 50000]);

    // PageDown jumps multiple stops downward
    await user.keyboard("{PageDown}");
    expect(Number(maxSlider.value)).toBeLessThan(4);

    // Home moves max thumb down to min thumb (index 0 -> 0)
    await user.keyboard("{Home}");
    expect(onChange).toHaveBeenLastCalledWith([0, 0]);
    expect(maxSlider.value).toBe("0");

    // PageUp / End move max thumb upward
    await user.keyboard("{End}");
    expect(onChange).toHaveBeenLastCalledWith([0, 1000000]);
    expect(maxSlider.value).toBe("6");
  });

  it("normalizes unsorted, duplicate, non-finite, and inverted initial values safely without crashing", () => {
    render(
      <RangeSlider
        stops={[10000, Number.NaN, 1000, 5000, 1000, Number.POSITIVE_INFINITY]}
        value={[9500, 1200]}
        onChange={vi.fn()}
      />
    );

    const sliders = screen.getAllByRole("slider") as HTMLInputElement[];
    expect(sliders).toHaveLength(2);
    // Inverted [9500, 1200] snaps to nearest stops [1000, 10000] (indices 0 and 2)
    expect(sliders[0]).toHaveAttribute("data-stop-value", "1000");
    expect(sliders[1]).toHaveAttribute("data-stop-value", "10000");

    // Single-stop & empty-stop safety
    const { rerender } = render(<RangeSlider stops={[500]} value={[500, 500]} onChange={vi.fn()} />);
    rerender(<RangeSlider stops={[]} value={[0, 0]} onChange={vi.fn()} />);
    expect(screen.getAllByRole("slider").length).toBeGreaterThanOrEqual(2);
  });

  it("enforces >= 44px touch target sizing, respects disabled and readOnly states, and supports track pointer clicks", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    const { rerender } = render(
      <RangeSlider
        label="Contract value"
        stops={PRICE_STOPS}
        value={[5000, 50000]}
        onChange={onChange}
        readOnly
      />
    );

    const minSlider = screen.getByRole("slider", { name: "Minimum value" });
    const control = document.querySelector('[data-slot="range-slider-control"]') as HTMLElement;
    expect(control.className).toContain("min-h-11");
    expect(minSlider.className).toContain("min-h-11");
    expect(minSlider.className).toContain("[&::-webkit-slider-thumb]:h-11");
    expect(minSlider.className).toContain("[&::-webkit-slider-thumb]:w-11");
    expect(minSlider).toHaveAttribute("aria-readonly", "true");

    // readOnly blocks keyboard & change updates
    minSlider.focus();
    await user.keyboard("{ArrowRight}");
    fireEvent.change(minSlider, { target: { value: "4" } });
    expect(onChange).not.toHaveBeenCalled();

    // disabled blocks keyboard & change updates
    rerender(
      <RangeSlider
        label="Contract value"
        stops={PRICE_STOPS}
        value={[5000, 50000]}
        onChange={onChange}
        disabled
      />
    );
    const disabledMin = screen.getByRole("slider", { name: "Minimum value" });
    expect(disabledMin).toBeDisabled();
    fireEvent.change(disabledMin, { target: { value: "3" } });
    expect(onChange).not.toHaveBeenCalled();

    // Interactive track pointerDown snaps nearest thumb
    rerender(
      <RangeSlider
        label="Contract value"
        stops={PRICE_STOPS}
        value={[0, 1000000]}
        onChange={onChange}
      />
    );
    const track = document.querySelector('[data-slot="range-slider-track"]') as HTMLElement;
    vi.spyOn(track, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 600,
      bottom: 6,
      width: 600,
      height: 6,
      toJSON: () => ({}),
    });
    // Click near index 2 (x = 200 / 600 = 2/6) -> closer to min (index 0) than max (index 6)
    fireEvent.pointerDown(control, { clientX: 200 });
    expect(onChange).toHaveBeenCalledWith([5000, 1000000]);
  });

  it("contains zero @radix-ui/* dependencies in source and compiled dist bundles", () => {
    const srcPath = resolve(__dirname, "../range-slider.tsx");
    const src = readFileSync(srcPath, "utf8");
    expect(src).not.toContain("@radix-ui/");
    expect(src.trimStart().startsWith('"use client";')).toBe(true);

    for (const ext of [".js", ".cjs", ".d.ts", ".d.cts"]) {
      const distPath = resolve(__dirname, `../../../dist/leaves/range-slider/index${ext}`);
      if (existsSync(distPath)) {
        const compiled = readFileSync(distPath, "utf8");
        expect(compiled, `leaves/range-slider/index${ext} must stay zero-Radix`).not.toContain("@radix-ui/");
      }
    }
  });

  it("passes axe-core WCAG 2.2 AA audit across default, labeled, ticks, readOnly, and disabled states", async () => {
    const { container, rerender } = render(
      <RangeSlider
        label="Price range"
        stops={PRICE_STOPS}
        value={[5000, 100000]}
        onChange={vi.fn()}
        formatLabel={formatCompactCurrency}
        showTicks
        labels={{ minLabel: "Minimum price", maxLabel: "Maximum price" }}
      />
    );

    const defaultAudit = await axe.run(container);
    expect(defaultAudit.violations).toEqual([]);

    rerender(
      <RangeSlider
        aria-label="Volume thresholds"
        stops={PRICE_STOPS}
        value={[1000, 50000]}
        onChange={vi.fn()}
        readOnly
      />
    );
    const readOnlyAudit = await axe.run(container);
    expect(readOnlyAudit.violations).toEqual([]);

    rerender(
      <RangeSlider
        label="Locked range"
        stops={PRICE_STOPS}
        value={[1000, 50000]}
        onChange={vi.fn()}
        disabled
      />
    );
    const disabledAudit = await axe.run(container);
    expect(disabledAudit.violations).toEqual([]);
  });

  it("supports RTL (dir='rtl') keyboard/pointer directions, pointer-captured track dragging, single-stop geometry, and blocks spurious readOnly onValueCommit", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onValueCommit = vi.fn();

    // 1. readOnly pointerUp must NEVER fire onValueCommit
    const { rerender } = render(
      <RangeSlider
        id="price-range-field"
        aria-describedby="price-help"
        label="Budget"
        stops={PRICE_STOPS}
        value={[5000, 50000]}
        onChange={onChange}
        onValueCommit={onValueCommit}
        readOnly
      />
    );
    const roMin = screen.getByRole("slider", { name: "Minimum value" });
    expect(roMin).toHaveAttribute("aria-describedby", "price-help");
    fireEvent.pointerUp(roMin);
    expect(onValueCommit).not.toHaveBeenCalled();

    // 2. Single-stop geometry centers both thumbs at 50% with 0% filled bar width
    rerender(<RangeSlider stops={[500]} value={[500, 500]} onChange={onChange} />);
    const singleRange = document.querySelector('[data-slot="range-slider-range"]') as HTMLElement;
    expect(singleRange.style.width).toBe("0%");

    // 3. Continuous track pointerDown -> pointerMove -> pointerUp drag with pointer capture
    onChange.mockClear();
    onValueCommit.mockClear();
    rerender(
      <RangeSlider
        label="Budget"
        stops={PRICE_STOPS}
        defaultValue={[0, 1000000]}
        onChange={onChange}
        onValueCommit={onValueCommit}
      />
    );
    const control = document.querySelector('[data-slot="range-slider-control"]') as HTMLElement;
    const track = document.querySelector('[data-slot="range-slider-track"]') as HTMLElement;
    vi.spyOn(track, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 600,
      bottom: 6,
      width: 600,
      height: 6,
      toJSON: () => ({}),
    });
    const setCap = vi.fn();
    control.setPointerCapture = setCap;
    fireEvent.pointerDown(control, { clientX: 100, pointerId: 7 });
    expect(setCap).toHaveBeenCalledWith(7);
    expect(onChange).toHaveBeenLastCalledWith([1000, 1000000]);
    expect(onValueCommit).not.toHaveBeenCalled();
    fireEvent.pointerMove(control, { clientX: 300, pointerId: 7 });
    expect(onChange).toHaveBeenLastCalledWith([10000, 1000000]);
    fireEvent.pointerUp(control, { clientX: 300, pointerId: 7 });
    expect(onValueCommit).toHaveBeenCalledTimes(1);
    expect(onValueCommit).toHaveBeenLastCalledWith([10000, 1000000]);

    // 4. RTL direction reverses ArrowLeft/ArrowRight and track pointer fraction
    onChange.mockClear();
    rerender(
      <div dir="rtl">
        <RangeSlider
          label="RTL Budget"
          stops={PRICE_STOPS}
          defaultValue={[10000, 1000000]}
          onChange={onChange}
        />
      </div>
    );
    const minInput = screen.getByRole("slider", { name: "Minimum value" });
    minInput.focus();
    // In RTL, ArrowLeft increases min from index 3 (10000) -> index 4 (50000)
    await user.keyboard("{ArrowLeft}");
    expect(onChange).toHaveBeenLastCalledWith([50000, 1000000]);
    // In RTL, ArrowRight decreases min back to index 3 (10000)
    await user.keyboard("{ArrowRight}");
    expect(onChange).toHaveBeenLastCalledWith([10000, 1000000]);
    // In RTL, clicking left side of track (x = 0) targets high end (index 6 -> max), right side (x = 500) targets index 1 -> min
    const rtlControl = document.querySelector('[data-slot="range-slider-control"]') as HTMLElement;
    const rtlTrack = document.querySelector('[data-slot="range-slider-track"]') as HTMLElement;
    vi.spyOn(rtlTrack, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 600,
      bottom: 6,
      width: 600,
      height: 6,
      toJSON: () => ({}),
    });
    fireEvent.pointerDown(rtlControl, { clientX: 500, pointerId: 9 });
    expect(onChange).toHaveBeenLastCalledWith([1000, 1000000]);
    fireEvent.pointerUp(rtlControl, { clientX: 500, pointerId: 9 });
  });

  it("enforces minGap across input changes, pointer track drags, keyboard bounds, and initial value clamping", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onValueCommit = vi.fn();
    const LINEAR_STOPS = [0, 10, 20, 30, 40, 50] as const;

    render(
      <RangeSlider
        label="Experience years"
        stops={LINEAR_STOPS}
        defaultValue={[10, 40]}
        minGap={20}
        onChange={onChange}
        onValueCommit={onValueCommit}
        minAriaLabel="Min years"
        maxAriaLabel="Max years"
      />
    );

    const minSlider = screen.getByRole("slider", { name: "Min years" }) as HTMLInputElement;
    const maxSlider = screen.getByRole("slider", { name: "Max years" }) as HTMLInputElement;

    // 1. Input change trying to push min to 30 (gap 10 < 20) clamps at 20 (idx 2)
    fireEvent.change(minSlider, { target: { value: "3" } });
    expect(onChange).toHaveBeenLastCalledWith([20, 40]);
    expect(minSlider.value).toBe("2");

    // Attempting to move min further right via input change stays clamped at 20 (no spurious onChange)
    onChange.mockClear();
    fireEvent.change(minSlider, { target: { value: "5" } });
    expect(onChange).not.toHaveBeenCalled();
    expect(minSlider.value).toBe("2");

    // 2. Keyboard End on min thumb stops at max - minGap (20), Home returns to 0
    minSlider.focus();
    await user.keyboard("{Home}");
    expect(onChange).toHaveBeenLastCalledWith([0, 40]);
    await user.keyboard("{End}");
    expect(onChange).toHaveBeenLastCalledWith([20, 40]);
    expect(onValueCommit).toHaveBeenLastCalledWith([20, 40]);

    // ArrowRight / ArrowUp / PageUp at min upper bound do not violate minGap or fire spurious onValueCommit
    expect(minSlider).toHaveAttribute("aria-valuemin", "0");
    expect(minSlider).toHaveAttribute("aria-valuemax", "20");
    expect(minSlider).toHaveAttribute("aria-valuenow", "20");
    expect(maxSlider).toHaveAttribute("aria-valuemin", "40");
    expect(maxSlider).toHaveAttribute("aria-valuemax", "50");
    expect(maxSlider).toHaveAttribute("aria-valuenow", "40");

    onChange.mockClear();
    onValueCommit.mockClear();
    await user.keyboard("{ArrowRight}");
    await user.keyboard("{ArrowUp}");
    await user.keyboard("{PageUp}");
    expect(onChange).not.toHaveBeenCalled();
    expect(onValueCommit).not.toHaveBeenCalled();
    expect(minSlider.value).toBe("2");

    // 3. Keyboard Home / ArrowLeft / PageDown on max thumb respect min + minGap (40)
    maxSlider.focus();
    await user.keyboard("{End}");
    expect(onChange).toHaveBeenLastCalledWith([20, 50]);
    await user.keyboard("{Home}");
    expect(onChange).toHaveBeenLastCalledWith([20, 40]);
    onChange.mockClear();
    onValueCommit.mockClear();
    await user.keyboard("{ArrowLeft}");
    await user.keyboard("{ArrowDown}");
    await user.keyboard("{PageDown}");
    expect(onChange).not.toHaveBeenCalled();
    expect(onValueCommit).not.toHaveBeenCalled();
    expect(maxSlider.value).toBe("4");

    // 4. Pointer track drag clamps min thumb against max - minGap and max thumb against min + minGap (no crossing)
    const control = document.querySelector('[data-slot="range-slider-control"]') as HTMLElement;
    const track = document.querySelector('[data-slot="range-slider-track"]') as HTMLElement;
    vi.spyOn(track, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 500,
      bottom: 6,
      width: 500,
      height: 6,
      toJSON: () => ({}),
    });
    // Click at x=0 (idx 0 -> moves min to 0), then drag past max to x=500 (clamps min at idx 2 = 20)
    fireEvent.pointerDown(control, { clientX: 0, pointerId: 11 });
    expect(onChange).toHaveBeenLastCalledWith([0, 40]);
    fireEvent.pointerMove(control, { clientX: 500, pointerId: 11 });
    expect(onChange).toHaveBeenLastCalledWith([20, 40]);
    fireEvent.pointerUp(control, { clientX: 500, pointerId: 11 });
    expect(onValueCommit).toHaveBeenLastCalledWith([20, 40]);

    // Click at x=500 (idx 5 -> moves max to 50), then drag past min to x=0 (clamps max at idx 4 = 40)
    fireEvent.pointerDown(control, { clientX: 500, pointerId: 12 });
    expect(onChange).toHaveBeenLastCalledWith([20, 50]);
    fireEvent.pointerMove(control, { clientX: 0, pointerId: 12 });
    expect(onChange).toHaveBeenLastCalledWith([20, 40]);
    fireEvent.pointerUp(control, { clientX: 0, pointerId: 12 });
    expect(onValueCommit).toHaveBeenLastCalledWith([20, 40]);
  });

  it("handles minGap edge cases (non-linear stops, decimal precision, too-tight initial values, and unachievable gap)", () => {
    // Non-linear stops with minGap=5000: [1000, 5000] only has gap 4000 -> widens to [1000, 10000]
    const { rerender } = render(
      <RangeSlider stops={PRICE_STOPS} value={[1000, 5000]} minGap={5000} onChange={vi.fn()} />
    );
    let sliders = screen.getAllByRole("slider") as HTMLInputElement[];
    expect(sliders[0]).toHaveAttribute("data-stop-value", "1000");
    expect(sliders[1]).toHaveAttribute("data-stop-value", "10000");

    // Tight pair near top end: [40, 50] with minGap=20 pulls low down to 30 -> [30, 50]
    rerender(<RangeSlider stops={[0, 10, 20, 30, 40, 50]} value={[40, 50]} minGap={20} onChange={vi.fn()} />);
    sliders = screen.getAllByRole("slider") as HTMLInputElement[];
    expect(sliders[0]).toHaveAttribute("data-stop-value", "30");
    expect(sliders[1]).toHaveAttribute("data-stop-value", "50");

    // Unachievable minGap > total span widens safely to [first, last] with consistent ARIA bounds
    rerender(<RangeSlider stops={[0, 10, 20]} value={[10, 10]} minGap={100} onChange={vi.fn()} />);
    sliders = screen.getAllByRole("slider") as HTMLInputElement[];
    expect(sliders[0]).toHaveAttribute("data-stop-value", "0");
    expect(sliders[0]).toHaveAttribute("aria-valuemin", "0");
    expect(sliders[0]).toHaveAttribute("aria-valuemax", "0");
    expect(sliders[0]).toHaveAttribute("aria-valuenow", "0");
    expect(sliders[1]).toHaveAttribute("data-stop-value", "20");
    expect(sliders[1]).toHaveAttribute("aria-valuemin", "20");
    expect(sliders[1]).toHaveAttribute("aria-valuemax", "20");
    expect(sliders[1]).toHaveAttribute("aria-valuenow", "20");

    // Decimal stops with IEEE-754 rounding (0.3 - 0.1 === 0.19999999999999998) still satisfy minGap=0.2
    const onDecimalChange = vi.fn();
    rerender(
      <RangeSlider
        stops={[0, 0.1, 0.2, 0.3, 0.4]}
        value={[0, 0.3]}
        minGap={0.2}
        onChange={onDecimalChange}
      />
    );
    sliders = screen.getAllByRole("slider") as HTMLInputElement[];
    fireEvent.change(sliders[0], { target: { value: "1" } }); // 0.1 -> 0.3 - 0.1 = 0.2 >= 0.2
    expect(onDecimalChange).toHaveBeenLastCalledWith([0.1, 0.3]);

    // Single-stop & negative / NaN / Infinity / -Infinity minGap safety
    rerender(<RangeSlider stops={[500]} value={[500, 500]} minGap={100} onChange={vi.fn()} />);
    for (const invalidGap of [-5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      rerender(<RangeSlider stops={[0, 10, 20]} value={[10, 10]} minGap={invalidGap} onChange={vi.fn()} />);
      sliders = screen.getAllByRole("slider") as HTMLInputElement[];
      expect(sliders[0]).toHaveAttribute("data-stop-value", "10");
      expect(sliders[1]).toHaveAttribute("data-stop-value", "10");
    }

    // Large-coordinate stops (e.g., 1e15) with small minGap MUST NOT let eps bypass minGap when high === low
    const onLargeChange = vi.fn();
    const LARGE_BASE = 1e15;
    rerender(
      <RangeSlider
        stops={[LARGE_BASE, LARGE_BASE + 1, LARGE_BASE + 2]}
        value={[LARGE_BASE, LARGE_BASE]}
        minGap={1}
        onChange={onLargeChange}
      />
    );
    sliders = screen.getAllByRole("slider") as HTMLInputElement[];
    expect(sliders[0]).toHaveAttribute("data-stop-value", String(LARGE_BASE));
    expect(sliders[1]).toHaveAttribute("data-stop-value", String(LARGE_BASE + 1));

    // Non-multiple minGap (step=10, minGap=15) requires at least 20 between stops
    const onNonMultipleChange = vi.fn();
    rerender(
      <RangeSlider
        stops={[0, 10, 20, 30, 40, 50]}
        value={[10, 40]}
        minGap={15}
        onChange={onNonMultipleChange}
      />
    );
    sliders = screen.getAllByRole("slider") as HTMLInputElement[];
    expect(sliders[0]).toHaveAttribute("aria-valuemax", "20");
    expect(sliders[1]).toHaveAttribute("aria-valuemin", "30");
    fireEvent.change(sliders[0], { target: { value: "3" } }); // 30 -> gap 10 < 15 -> clamps at 20
    expect(onNonMultipleChange).toHaveBeenLastCalledWith([20, 40]);
  });

  it("suppresses spurious onValueCommit on clamped track pointer clicks and commits on native input pointerCancel", () => {
    const onChange = vi.fn();
    const onValueCommit = vi.fn();
    render(
      <RangeSlider
        label="Locked track click"
        stops={[0, 10, 20, 30, 40, 50]}
        defaultValue={[20, 40]}
        minGap={20}
        onChange={onChange}
        onValueCommit={onValueCommit}
      />
    );
    const control = document.querySelector('[data-slot="range-slider-control"]') as HTMLElement;
    const track = document.querySelector('[data-slot="range-slider-track"]') as HTMLElement;
    vi.spyOn(track, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 500,
      bottom: 6,
      width: 500,
      height: 6,
      toJSON: () => ({}),
    });

    // Clicking inside the minGap-locked zone (idx 3 = 30) produces zero change and MUST NOT fire onValueCommit
    fireEvent.pointerDown(control, { clientX: 300, pointerId: 21 });
    fireEvent.pointerUp(control, { clientX: 300, pointerId: 21 });
    expect(onChange).not.toHaveBeenCalled();
    expect(onValueCommit).not.toHaveBeenCalled();

    // Native input change followed by pointerCancel commits the pending change
    const minSlider = screen.getByRole("slider", { name: "Minimum value" });
    fireEvent.change(minSlider, { target: { value: "1" } }); // 10
    expect(onChange).toHaveBeenLastCalledWith([10, 40]);
    expect(onValueCommit).not.toHaveBeenCalled();
    fireEvent.pointerCancel(minSlider);
    expect(onValueCommit).toHaveBeenCalledTimes(1);
    expect(onValueCommit).toHaveBeenLastCalledWith([10, 40]);
  });

  it("enforces minGap under RTL keyboard/pointer directions and readOnly/disabled states", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onValueCommit = vi.fn();

    const { rerender } = render(
      <div dir="rtl">
        <RangeSlider
          label="RTL Experience"
          stops={[0, 10, 20, 30, 40, 50]}
          defaultValue={[10, 40]}
          minGap={20}
          onChange={onChange}
          onValueCommit={onValueCommit}
        />
      </div>
    );

    const [minSlider, maxSlider] = screen.getAllByRole("slider") as HTMLInputElement[];
    minSlider.focus();
    // In RTL, ArrowLeft increases min from 10 -> 20, then clamps at 20 (max 40 - minGap 20)
    await user.keyboard("{ArrowLeft}");
    expect(onChange).toHaveBeenLastCalledWith([20, 40]);
    expect(onValueCommit).toHaveBeenLastCalledWith([20, 40]);

    onChange.mockClear();
    onValueCommit.mockClear();
    await user.keyboard("{ArrowLeft}");
    expect(onChange).not.toHaveBeenCalled();
    expect(onValueCommit).not.toHaveBeenCalled();

    // In RTL, ArrowRight decreases max; at [20, 40] max is clamped at 40
    maxSlider.focus();
    await user.keyboard("{ArrowRight}");
    expect(onChange).not.toHaveBeenCalled();
    expect(onValueCommit).not.toHaveBeenCalled();

    // In RTL, dragging min thumb leftward (toward x=0 / high end) still clamps at max - minGap (20)
    const rtlControl = document.querySelector('[data-slot="range-slider-control"]') as HTMLElement;
    const rtlTrack = document.querySelector('[data-slot="range-slider-track"]') as HTMLElement;
    vi.spyOn(rtlTrack, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 500,
      bottom: 6,
      width: 500,
      height: 6,
      toJSON: () => ({}),
    });
    // In RTL, x=500 -> idx 0 (moves min to 0), dragging left to x=0 (idx 5) clamps min at idx 2 (20)
    fireEvent.pointerDown(rtlControl, { clientX: 500, pointerId: 31 });
    expect(onChange).toHaveBeenLastCalledWith([0, 40]);
    fireEvent.pointerMove(rtlControl, { clientX: 0, pointerId: 31 });
    expect(onChange).toHaveBeenLastCalledWith([20, 40]);
    fireEvent.pointerUp(rtlControl, { clientX: 0, pointerId: 31 });
    expect(onValueCommit).toHaveBeenLastCalledWith([20, 40]);

    // readOnly & disabled block all changes with minGap active
    for (const flags of [{ readOnly: true, disabled: false }, { readOnly: false, disabled: true }]) {
      onChange.mockClear();
      onValueCommit.mockClear();
      rerender(
        <RangeSlider
          label="Locked Experience"
          stops={[0, 10, 20, 30, 40, 50]}
          value={[10, 40]}
          minGap={20}
          onChange={onChange}
          onValueCommit={onValueCommit}
          readOnly={flags.readOnly}
          disabled={flags.disabled}
        />
      );
      const lockedMin = screen.getByRole("slider", { name: "Minimum value" });
      lockedMin.focus();
      await user.keyboard("{ArrowRight}");
      fireEvent.change(lockedMin, { target: { value: "2" } });
      expect(onChange).not.toHaveBeenCalled();
      expect(onValueCommit).not.toHaveBeenCalled();
    }
  });

  it("renders optional summary as static ReactNode or live (low, high) render function, omits wrapper when absent, and passes axe-core", async () => {
    const { container, rerender } = render(
      <RangeSlider label="Budget" stops={PRICE_STOPS} defaultValue={[1000, 50000]} />
    );
    // Omitted summary -> zero summary wrapper in DOM
    expect(document.querySelector('[data-slot="range-slider-summary"]')).toBeNull();

    // Static ReactNode summary links via aria-describedby (merged with caller aria-describedby)
    rerender(
      <RangeSlider
        label="Budget"
        aria-describedby="budget-help"
        stops={PRICE_STOPS}
        defaultValue={[1000, 50000]}
        summary={<span data-testid="static-summary">Excludes GST</span>}
      />
    );
    const staticEl = document.querySelector('[data-slot="range-slider-summary"]');
    expect(staticEl).not.toBeNull();
    expect(staticEl?.id).toBeTruthy();
    expect(screen.getByTestId("static-summary")).toHaveTextContent("Excludes GST");
    const groupEl = screen.getByRole("group", { name: "Budget" });
    expect(groupEl).toHaveAttribute("aria-describedby", `budget-help ${staticEl?.id}`);
    for (const sliderEl of screen.getAllByRole("slider")) {
      expect(sliderEl).toHaveAttribute("aria-describedby", `budget-help ${staticEl?.id}`);
    }

    // Live render-function summary updates when thumbs move
    rerender(
      <RangeSlider
        label="Budget"
        stops={PRICE_STOPS}
        defaultValue={[1000, 50000]}
        minGap={4000}
        summary={(low, high) => `Selected spread: ${formatCompactCurrency(high - low)} (${low}..${high})`}
      />
    );
    expect(document.querySelector('[data-slot="range-slider-summary"]')).toHaveTextContent(
      "Selected spread: $49k (1000..50000)"
    );
    const minSlider = screen.getByRole("slider", { name: "Minimum value" });
    fireEvent.change(minSlider, { target: { value: "3" } }); // 10000
    expect(document.querySelector('[data-slot="range-slider-summary"]')).toHaveTextContent(
      "Selected spread: $40k (10000..50000)"
    );

    const a11y = await axe.run(container);
    expect(a11y.violations).toEqual([]);

    // Numeric 0 (static or from render function) MUST render "0" rather than being treated as falsy
    rerender(
      <RangeSlider
        label="Budget"
        stops={PRICE_STOPS}
        defaultValue={[1000, 50000]}
        summary={0}
      />
    );
    expect(document.querySelector('[data-slot="range-slider-summary"]')).toHaveTextContent("0");

    rerender(
      <RangeSlider
        label="Budget"
        stops={PRICE_STOPS}
        defaultValue={[1000, 50000]}
        summary={() => 0}
      />
    );
    expect(document.querySelector('[data-slot="range-slider-summary"]')).toHaveTextContent("0");

    // null, false, and empty string cleanly omit the summary wrapper
    for (const emptySummary of [() => null, false, ""] as const) {
      rerender(
        <RangeSlider
          label="Budget"
          stops={PRICE_STOPS}
          defaultValue={[1000, 50000]}
          summary={emptySummary}
        />
      );
      expect(document.querySelector('[data-slot="range-slider-summary"]')).toBeNull();
    }
  });
});
