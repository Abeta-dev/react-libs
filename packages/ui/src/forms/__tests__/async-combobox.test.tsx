import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import axe from "axe-core";
import { AsyncCombobox, type AsyncComboboxOption } from "../async-combobox";

describe("AsyncCombobox (@abeta.dev/ui/async-combobox)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("debounces queries, enforces minChars, shows loading/results, supports keyboard selection & clear, and passes axe", async () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const onSearch = vi.fn(async (query: string): Promise<AsyncComboboxOption[]> => [
      { value: "blr", label: "Bengaluru", description: `Match for ${query}` },
      { value: "ber", label: "Berlin", disabled: true },
      { value: "bos", label: "Boston", description: "Massachusetts, US" },
    ]);

    const { container } = render(
      <div>
        <AsyncCombobox
          label="City lookup"
          onSearch={onSearch}
          onChange={onChange}
          debounceMs={200}
          minChars={2}
        />
        <button type="button">Outside</button>
      </div>
    );

    const input = screen.getByRole("combobox", { name: "City lookup" });

    // Below minChars: hint shown, no search fired
    fireEvent.change(input, { target: { value: "b" } });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(onSearch).not.toHaveBeenCalled();
    expect(screen.getByText("Type at least 2 characters to search.")).toBeInTheDocument();

    // Type 2+ chars -> debounced search fires after 200ms
    fireEvent.change(input, { target: { value: "be" } });
    expect(onSearch).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(220);
      await Promise.resolve();
    });

    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch.mock.calls[0]?.[0]).toBe("be");
    expect(screen.getByRole("option", { name: /Bengaluru/i })).toBeInTheDocument();

    // Switch back to real timers briefly for axe-core run
    vi.useRealTimers();
    expect((await axe.run(container)).violations).toEqual([]);

    // Keyboard navigation skips disabled Berlin -> highlights Boston -> Enter selects
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input.getAttribute("aria-activedescendant")).toContain("-option-2");
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ value: "bos", label: "Boston" }));
    expect(input).toHaveValue("Boston");
    expect(input).toHaveAttribute("aria-expanded", "false");

    // Clearable selection resets value to null
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(onChange).toHaveBeenCalledWith(null);
    expect(input).toHaveValue("");
  });

  it("aborts stale searches and prevents out-of-order responses from overwriting fresh results", async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    let resolveFirst!: (items: AsyncComboboxOption[]) => void;
    let resolveSecond!: (items: AsyncComboboxOption[]) => void;

    const onSearch = vi.fn((query: string, signal: AbortSignal) => {
      signals.push(signal);
      return new Promise<AsyncComboboxOption[]>((resolve) => {
        if (query === "lo") resolveFirst = resolve;
        else resolveSecond = resolve;
      });
    });

    render(<AsyncCombobox label="Async search" onSearch={onSearch} debounceMs={100} minChars={2} />);
    const input = screen.getByRole("combobox", { name: "Async search" });

    // Fire first search ("lo")
    fireEvent.change(input, { target: { value: "lo" } });
    await act(async () => {
      vi.advanceTimersByTime(120);
    });
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(input).toHaveAttribute("aria-busy", "true");
    expect(signals[0]?.aborted).toBe(false);

    // Supersede with second search ("lon") -> first AbortSignal MUST abort
    fireEvent.change(input, { target: { value: "lon" } });
    await act(async () => {
      vi.advanceTimersByTime(120);
    });
    expect(onSearch).toHaveBeenCalledTimes(2);
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);

    // Second resolves first with "London"
    await act(async () => {
      resolveSecond([{ value: "lon", label: "London" }]);
      await Promise.resolve();
    });
    expect(screen.getByRole("option", { name: "London" })).toBeInTheDocument();

    // Stale first resolves late with "Los Angeles" -> MUST be ignored
    await act(async () => {
      resolveFirst([{ value: "lax", label: "Los Angeles" }]);
      await Promise.resolve();
    });
    expect(screen.getByRole("option", { name: "London" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Los Angeles" })).not.toBeInTheDocument();
  });

  it("renders empty and error states with retry and closes cleanly on Escape and outside click", async () => {
    vi.useFakeTimers();
    let shouldFail = true;
    const onSearch = vi.fn(async () => {
      if (shouldFail) {
        throw new Error("Directory unreachable");
      }
      return [];
    });

    const { container } = render(
      <div>
        <AsyncCombobox
          label="Directory"
          onSearch={onSearch}
          debounceMs={50}
          labels={{ retry: "Try again", empty: (q) => `Nothing for ${q}` }}
        />
        <button type="button">Outside</button>
      </div>
    );

    const input = screen.getByRole("combobox", { name: "Directory" });
    fireEvent.change(input, { target: { value: "xyz" } });
    await act(async () => {
      vi.advanceTimersByTime(80);
      await Promise.resolve();
    });

    expect(screen.getByRole("alert")).toHaveTextContent("Directory unreachable");

    vi.useRealTimers();
    expect((await axe.run(container)).violations).toEqual([]);

    // Retry succeeds with empty state
    shouldFail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("listbox")).toHaveTextContent("Nothing for xyz");
    expect(screen.getByRole("status")).toHaveTextContent("Nothing for xyz");

    // Escape closes popup
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).toHaveAttribute("aria-expanded", "false");

    // Re-open then click outside closes popup
    fireEvent.change(input, { target: { value: "xy" } });
    expect(input).toHaveAttribute("aria-expanded", "true");
    fireEvent.mouseDown(screen.getByRole("button", { name: "Outside" }));
    expect(input).toHaveAttribute("aria-expanded", "false");
  });

  it("loads options on focus when minChars=0 with a preselected value, localizes resultsAvailable, and keeps 44px mobile controls", async () => {
    vi.useFakeTimers();
    const onSearch = vi.fn(async () => [{ value: "nyc", label: "New York" }]);

    render(
      <div>
        <AsyncCombobox
          label="Hub"
          minChars={0}
          debounceMs={50}
          defaultValue={{ value: "lon", label: "London" }}
          onSearch={onSearch}
          labels={{ resultsAvailable: (count) => `${count} matches ready` }}
        />
        <button type="button">Outside</button>
      </div>
    );

    const clearBtn = screen.getByRole("button", { name: "Clear selection" });
    expect(clearBtn.className).toContain("h-11");
    expect(clearBtn.className).toContain("w-11");

    const input = screen.getByRole("combobox", { name: "Hub" });
    fireEvent.focus(input);
    await act(async () => {
      vi.advanceTimersByTime(60);
      await Promise.resolve();
    });

    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("option", { name: "New York" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("1 matches ready");

    // Keyboard focus leaving container closes popover
    fireEvent.focusIn(screen.getByRole("button", { name: "Outside" }));
    expect(input).toHaveAttribute("aria-expanded", "false");
  });
});
