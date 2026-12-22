import * as React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import axe from "axe-core";
import {
  ComposerCommandMenu,
  getComposerCommandOptionId,
  type ComposerCommandItem,
} from "../composer-command-menu";

const FLAT_ITEMS: ComposerCommandItem[] = [
  { id: "sum", label: "Summarize", shortcut: "/summarize", description: "Create bullet summary" },
  { id: "disabled", label: "Restricted", disabled: true },
  { id: "assign", label: "Assign owner", shortcut: "/assign", description: "Pick an assignee" },
];

const GROUPED_ITEMS: ComposerCommandItem[] = [
  { id: "sum", label: "Summarize", shortcut: "/summarize", group: "Commands" },
  { id: "alex", label: "Alex Rivera", shortcut: "@alex", group: "Mentions" },
  { id: "misc", label: "Insert date" },
];

describe("ComposerCommandMenu", () => {
  it("supports keyboard ArrowUp/ArrowDown/Home/End/Enter/Escape, skips disabled items, and passes axe", async () => {
    const onSelect = vi.fn();
    const onDismiss = vi.fn();
    const onActiveIndexChange = vi.fn();

    const { container } = render(
      <ComposerCommandMenu
        id="cmd-menu"
        items={FLAT_ITEMS}
        onSelect={onSelect}
        onDismiss={onDismiss}
        onActiveIndexChange={onActiveIndexChange}
        ariaLabel="Slash commands"
      />
    );

    const listbox = screen.getByRole("listbox", { name: "Slash commands" });
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(3);
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    expect(listbox).toHaveAttribute("aria-activedescendant", getComposerCommandOptionId("cmd-menu", 0));
    expect(options[0]!.className).toContain("bg-abeta-accent-hover");
    expect(options[0]!.className).toContain("min-h-11");

    // ArrowDown skips disabled index 1 -> lands on index 2
    fireEvent.keyDown(listbox, { key: "ArrowDown" });
    expect(onActiveIndexChange).toHaveBeenLastCalledWith(2);
    expect(options[2]).toHaveAttribute("aria-selected", "true");

    // ArrowDown wraps back to index 0
    fireEvent.keyDown(listbox, { key: "ArrowDown" });
    expect(onActiveIndexChange).toHaveBeenLastCalledWith(0);

    // ArrowUp wraps to index 2
    fireEvent.keyDown(listbox, { key: "ArrowUp" });
    expect(onActiveIndexChange).toHaveBeenLastCalledWith(2);

    // Enter selects active option (index 2)
    fireEvent.keyDown(listbox, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith(FLAT_ITEMS[2], 2);

    // Home jumps to first enabled option (index 0); End jumps to last enabled (index 2)
    fireEvent.keyDown(listbox, { key: "Home" });
    expect(onActiveIndexChange).toHaveBeenLastCalledWith(0);
    fireEvent.keyDown(listbox, { key: "End" });
    expect(onActiveIndexChange).toHaveBeenLastCalledWith(2);

    // Escape calls onDismiss
    fireEvent.keyDown(listbox, { key: "Escape" });
    expect(onDismiss).toHaveBeenCalledTimes(1);

    // Pointer hover + click & preventDefault on mousedown
    const mouseDownEvent = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    options[0]!.dispatchEvent(mouseDownEvent);
    expect(mouseDownEvent.defaultPrevented).toBe(true);

    fireEvent.mouseEnter(options[0]!);
    expect(onActiveIndexChange).toHaveBeenLastCalledWith(0);
    fireEvent.click(options[0]!);
    expect(onSelect).toHaveBeenCalledWith(FLAT_ITEMS[0], 0);

    // Clicking disabled option does not select
    onSelect.mockClear();
    fireEvent.click(options[1]!);
    expect(onSelect).not.toHaveBeenCalled();

    const axeRes = await axe.run(container);
    expect(axeRes.violations).toEqual([]);
  });

  it("renders grouped items inside ARIA role=group sections with controlled activeIndex and 0 axe violations", async () => {
    const onSelect = vi.fn();
    const { container } = render(
      <ComposerCommandMenu
        items={GROUPED_ITEMS}
        activeIndex={1}
        onSelect={onSelect}
        placement="inline"
        ungroupedLabel="General"
      />
    );

    const groups = screen.getAllByRole("group");
    expect(groups).toHaveLength(3);
    expect(groups[0]).toHaveAccessibleName("Commands");
    expect(groups[1]).toHaveAccessibleName("Mentions");
    expect(groups[2]).toHaveAccessibleName("General");

    const options = screen.getAllByRole("option");
    expect(options[1]).toHaveAttribute("aria-selected", "true");

    const listbox = screen.getByRole("listbox");
    expect(listbox).toHaveAttribute("data-placement", "inline");
    fireEvent.keyDown(listbox, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith(GROUPED_ITEMS[1], 1);

    const axeRes = await axe.run(container);
    expect(axeRes.violations).toEqual([]);
  });

  it("renders emptyMessage cleanly inside a polite status region and passes axe-core when items is empty", async () => {
    const { container } = render(
      <ComposerCommandMenu
        items={[]}
        onSelect={() => {}}
        emptyMessage="No matching shortcuts"
      />
    );

    const status = screen.getByRole("status", { name: "Command menu" });
    expect(status).toHaveAttribute("data-empty", "true");
    expect(status).toHaveTextContent("No matching shortcuts");

    const axeRes = await axe.run(container);
    expect(axeRes.violations).toEqual([]);
  });

  it("skips a leading disabled item for default active selection and clears selection when all items are disabled", () => {
    const { rerender } = render(
      <ComposerCommandMenu
        id="lead-disabled"
        items={[
          { id: "d1", label: "Disabled First", disabled: true },
          { id: "e1", label: "Enabled Second" },
        ]}
        onSelect={() => {}}
      />
    );

    const options = screen.getAllByRole("option");
    expect(options[0]).toHaveAttribute("aria-selected", "false");
    expect(options[1]).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("listbox")).toHaveAttribute(
      "aria-activedescendant",
      getComposerCommandOptionId("lead-disabled", 1)
    );

    rerender(
      <ComposerCommandMenu
        id="all-disabled"
        items={[{ id: "d1", label: "Only Disabled", disabled: true }]}
        onSelect={() => {}}
      />
    );
    expect(screen.getByRole("option")).toHaveAttribute("aria-selected", "false");
    expect(screen.getByRole("listbox")).not.toHaveAttribute("aria-activedescendant");
  });
});
