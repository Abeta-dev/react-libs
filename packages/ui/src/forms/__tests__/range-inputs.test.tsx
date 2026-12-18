import * as React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import axe from "axe-core";
import { RangeInputs } from "../range-inputs";

describe("RangeInputs", () => {
  it("preserves live decimal drafts (e.g. '12.') while emitting exact BigInt minor values", () => {
    function Harness() {
      const [val, setVal] = React.useState<{ min: number | null; max: number | null }>({
        min: null,
        max: null,
      });
      return (
        <div>
          <RangeInputs
            legend="Budget range"
            min={val.min}
            max={val.max}
            scale={100}
            unitPrefix="$"
            onChange={setVal}
          />
          <output data-testid="state">{JSON.stringify(val)}</output>
        </div>
      );
    }

    render(<Harness />);
    const minInput = screen.getByLabelText("Minimum") as HTMLInputElement;
    expect(minInput.closest('[data-slot="input-adorned-wrapper"]')?.className).toContain("h-11");

    fireEvent.change(minInput, { target: { value: "12." } });
    expect(minInput.value).toBe("12.");
    expect(screen.getByTestId("state")).toHaveTextContent('{"min":1200,"max":null}');

    fireEvent.change(minInput, { target: { value: "12.50" } });
    expect(minInput.value).toBe("12.50");
    expect(screen.getByTestId("state")).toHaveTextContent('{"min":1250,"max":null}');
  });

  it("announces invalid syntax and min > max errors via aria-describedby + role=alert and passes axe", async () => {
    const onChange = vi.fn();
    const onValidationChange = vi.fn();

    const { container } = render(
      <RangeInputs
        legend="Price filter"
        min={500}
        max={1000}
        scale={100}
        onChange={onChange}
        onValidationChange={onValidationChange}
        labels={{
          minLabel: "Min price",
          maxLabel: "Max price",
          invalidNumber: "Invalid decimal value",
          minExceedsMax: "Min must be <= Max",
        }}
      />
    );

    const minInput = screen.getByLabelText("Min price");
    const maxInput = screen.getByLabelText("Max price");

    // Syntax error
    fireEvent.change(minInput, { target: { value: "12..5" } });
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Invalid decimal value");
    expect(minInput).toHaveAttribute("aria-invalid", "true");
    expect(minInput).toHaveAttribute("aria-describedby", alert.id);
    expect(onValidationChange).toHaveBeenLastCalledWith(true);

    // Order error (min > max)
    fireEvent.change(minInput, { target: { value: "20" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Min must be <= Max");
    expect(maxInput).toHaveAttribute("aria-invalid", "true");

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });

  it("re-syncs invalid drafts when resetKey changes", () => {
    const { rerender } = render(
      <RangeInputs min={null} max={null} scale={1} resetKey={0} onChange={vi.fn()} />
    );
    const minInput = screen.getByLabelText("Minimum") as HTMLInputElement;
    fireEvent.change(minInput, { target: { value: "bad" } });
    expect(minInput.value).toBe("bad");

    rerender(<RangeInputs min={null} max={null} scale={1} resetKey={1} onChange={vi.fn()} />);
    expect(minInput.value).toBe("");
  });

  it("does not emit stale sibling values when the sibling input contains invalid non-numeric text and wires unitPrefix/unitSuffix via aria-describedby", () => {
    const onChange = vi.fn();
    render(
      <RangeInputs
        legend="Unit price"
        min={500}
        max={1000}
        scale={100}
        unitPrefix="$"
        unitSuffix="USD"
        onChange={onChange}
      />
    );

    const minInput = screen.getByLabelText("Minimum");
    const maxInput = screen.getByLabelText("Maximum");

    // Prefix and suffix IDs are wired to aria-describedby
    const minDescribedBy = minInput.getAttribute("aria-describedby") ?? "";
    expect(minDescribedBy.trim().split(/\s+/).length).toBeGreaterThanOrEqual(2);

    // Type invalid non-numeric text into max, then edit or clear min => must NOT emit stale max=1000
    fireEvent.change(maxInput, { target: { value: "abc" } });
    fireEvent.change(minInput, { target: { value: "6" } });
    fireEvent.change(minInput, { target: { value: "" } });
    expect(onChange).not.toHaveBeenCalled();

    // Once max is repaired to a valid value, editing emits cleanly
    fireEvent.change(maxInput, { target: { value: "12" } });
    expect(onChange).toHaveBeenCalledWith({ min: null, max: 1200 });
  });
});
