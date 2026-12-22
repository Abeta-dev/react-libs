import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import axe from "axe-core";
import {
  CountryPicker,
  getDefaultCountryOptions,
  resolveCountryName,
  type CountryOption,
} from "../country-picker";

const SAMPLE_OPTIONS: CountryOption[] = [
  { code: "IN", name: "India", keywords: ["Bharat", "+91"] },
  { code: "US", name: "United States", keywords: ["USA", "+1"] },
  { code: "DE", name: "Germany", keywords: ["Deutschland"] },
  { code: "SG", name: "Singapore", disabled: true },
  { code: "JP", name: "Japan" },
];

describe("CountryPicker (@abeta.dev/ui/country-picker)", () => {
  it("resolves default ISO country options deterministically and filters by name, code, and keywords", () => {
    expect(resolveCountryName("in", "en")).toBe("India");
    expect(resolveCountryName("", "en")).toBe("");
    const defaults = getDefaultCountryOptions("en");
    expect(defaults.length).toBeGreaterThan(200);
    expect(defaults.some((o) => o.code === "US")).toBe(true);

    const onChange = vi.fn();
    render(<CountryPicker label="Country" onChange={onChange} />);

    const input = screen.getByRole("combobox", { name: "Country" });
    expect(input).toHaveAttribute("aria-expanded", "false");

    fireEvent.focus(input);
    expect(input).toHaveAttribute("aria-expanded", "true");

    fireEvent.change(input, { target: { value: "DE" } });
    const germanyOption = screen.getByRole("option", { name: /Germany/i });
    fireEvent.mouseDown(germanyOption);

    expect(onChange).toHaveBeenCalledWith("DE", expect.objectContaining({ code: "DE", name: "Germany" }));
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(input).toHaveValue("Germany");
  });

  it("supports full WAI-ARIA keyboard navigation, skips disabled options, and dismisses on Escape or outside click", async () => {
    const onChange = vi.fn();
    const { container } = render(
      <div>
        <CountryPicker
          label="Shipping country"
          options={SAMPLE_OPTIONS}
          onChange={onChange}
          name="shippingCountry"
        />
        <button type="button">Outside target</button>
      </div>
    );

    const input = screen.getByRole("combobox", { name: "Shipping country" });
    expect((await axe.run(container)).violations).toEqual([]);

    // Open with ArrowDown
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input).toHaveAttribute("aria-expanded", "true");
    const firstActiveId = input.getAttribute("aria-activedescendant");
    expect(firstActiveId).toContain("-option-IN");

    // Verify open combobox + listbox passes axe-core WCAG 2.2 AA
    expect((await axe.run(container)).violations).toEqual([]);

    // Navigate down across options: IN (0) -> US (1) -> DE (2) -> skips disabled SG (3) -> JP (4)
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input.getAttribute("aria-activedescendant")).toContain("-option-US");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input.getAttribute("aria-activedescendant")).toContain("-option-DE");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input.getAttribute("aria-activedescendant")).toContain("-option-JP");

    // ArrowUp skips disabled SG back to DE
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input.getAttribute("aria-activedescendant")).toContain("-option-DE");

    // Enter selects DE
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("DE", SAMPLE_OPTIONS[2]);
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(input).toHaveValue("Germany");

    const hidden = container.querySelector('input[type="hidden"][name="shippingCountry"]') as HTMLInputElement;
    expect(hidden.value).toBe("DE");

    // Typing then pressing Escape reverts display value to selected option
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "zzzz" } });
    expect(screen.getByText("No matching countries found.")).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(input).toHaveValue("Germany");

    // Outside pointerdown closes open listbox
    fireEvent.focus(input);
    expect(input).toHaveAttribute("aria-expanded", "true");
    fireEvent.pointerDown(screen.getByRole("button", { name: "Outside target" }));
    expect(input).toHaveAttribute("aria-expanded", "false");
  });

  it("supports controlled value, clearable reset, custom labels, disabled state, and error alert wiring", () => {
    const onChange = vi.fn();
    const ref = React.createRef<HTMLInputElement>();

    const { rerender } = render(
      <CountryPicker
        ref={ref}
        options={SAMPLE_OPTIONS}
        value="IN"
        onChange={onChange}
        description="Choose headquarters country."
        error="Country is required."
        labels={{
          searchLabel: "Pick nation",
          clearSelection: "Reset nation",
          noResults: "No matches",
        }}
      />
    );

    const input = screen.getByRole("combobox", { name: "Pick nation" });
    expect(ref.current).toBe(input);
    expect(input).toHaveValue("India");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent("Country is required.");

    fireEvent.click(screen.getByRole("button", { name: "Reset nation" }));
    expect(onChange).toHaveBeenCalledWith(null, null);

    // Keyword search works
    fireEvent.change(input, { target: { value: "Bharat" } });
    expect(screen.getByRole("option", { name: /India/i })).toBeInTheDocument();

    // Disabled state blocks opening
    rerender(
      <CountryPicker options={SAMPLE_OPTIONS} value="IN" onChange={onChange} disabled />
    );
    expect(screen.getByRole("combobox")).toBeDisabled();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("dismisses on focusin outside (Tab out), keeps 44px mobile touch targets, and does not reopen on clear or hijack Home/End while closed", () => {
    const onChange = vi.fn();
    render(
      <div>
        <CountryPicker label="Country" options={SAMPLE_OPTIONS} defaultValue="IN" onChange={onChange} />
        <button type="button">Next field</button>
      </div>
    );

    const input = screen.getByRole("combobox", { name: "Country" });
    const clearBtn = screen.getByRole("button", { name: "Clear country selection" });
    const toggleBtn = screen.getByRole("button", { name: "Toggle country list" });
    expect(clearBtn.className).toContain("h-11");
    expect(clearBtn.className).toContain("w-11");
    expect(toggleBtn.className).toContain("h-11");
    expect(toggleBtn.className).toContain("w-11");

    // Home/End when closed must not be prevented
    const homeEvent = new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true });
    input.dispatchEvent(homeEvent);
    expect(homeEvent.defaultPrevented).toBe(false);
    expect(input).toHaveAttribute("aria-expanded", "false");

    // Clear button clears without immediately reopening listbox
    fireEvent.click(clearBtn);
    expect(onChange).toHaveBeenCalledWith(null, null);
    expect(input).toHaveAttribute("aria-expanded", "false");

    // Open then Tab focus to outside button closes listbox via focusin
    fireEvent.focus(input);
    expect(input).toHaveAttribute("aria-expanded", "true");
    fireEvent.focusIn(screen.getByRole("button", { name: "Next field" }));
    expect(input).toHaveAttribute("aria-expanded", "false");
  });
});
