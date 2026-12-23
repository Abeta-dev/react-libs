import * as React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import axe from "axe-core";

import { Slot, Slottable, composeRefs, mergeProps } from "../slot";
import { Button } from "../../forms/button";

describe("Internal Slot primitive (zero-dependency @radix-ui/react-slot replacement)", () => {
  it("merges DOM attributes, data-slot, aria-*, and tabIndex onto single child element", () => {
    render(
      <Slot
        data-slot="action-trigger"
        aria-label="Launch dashboard"
        tabIndex={0}
        className="px-4 py-2 text-sm"
      >
        <a href="https://example.com" data-testid="slotted-anchor" className="px-8 font-semibold">
          Dashboard
        </a>
      </Slot>
    );

    const anchor = screen.getByTestId("slotted-anchor");
    expect(anchor.tagName).toBe("A");
    expect(anchor).toHaveAttribute("href", "https://example.com");
    expect(anchor).toHaveAttribute("data-slot", "action-trigger");
    expect(anchor).toHaveAttribute("aria-label", "Launch dashboard");
    expect(anchor).toHaveAttribute("tabindex", "0");
    // Tailwind conflict resolution via cn: child px-8 overrides slot px-4 while keeping py-2, text-sm, font-semibold
    expect(anchor.className).toContain("px-8");
    expect(anchor.className).not.toContain("px-4");
    expect(anchor.className).toContain("py-2");
    expect(anchor.className).toContain("font-semibold");
  });

  it("chains event handlers in exact Radix order (child first, then slot) and preserves return values", () => {
    const order: string[] = [];
    const slotClick = vi.fn(() => {
      order.push("slot");
    });
    const childClick = vi.fn(() => {
      order.push("child");
      return "child-result";
    });

    render(
      <Slot onClick={slotClick}>
        <button type="button" onClick={childClick}>
          Trigger
        </button>
      </Slot>
    );

    fireEvent.click(screen.getByRole("button", { name: "Trigger" }));
    expect(order).toEqual(["child", "slot"]);
    expect(childClick).toHaveBeenCalledTimes(1);
    expect(slotClick).toHaveBeenCalledTimes(1);

    const merged = mergeProps(
      { onClick: slotClick },
      { onClick: childClick }
    );
    expect((merged.onClick as () => unknown)()).toBe("child-result");
  });

  it("keeps slot event handler when child explicitly defines handler as undefined", () => {
    const slotClick = vi.fn();
    render(
      <Slot onClick={slotClick}>
        <button type="button" onClick={undefined}>
          Fallback Click
        </button>
      </Slot>
    );

    fireEvent.click(screen.getByRole("button", { name: "Fallback Click" }));
    expect(slotClick).toHaveBeenCalledTimes(1);
  });

  it("shallow-merges style objects with child style overriding conflicting keys", () => {
    render(
      <Slot style={{ position: "relative", padding: "8px", zIndex: 10 }}>
        <div data-testid="styled-child" style={{ padding: "16px", opacity: 0.9 }}>
          Styled
        </div>
      </Slot>
    );

    const el = screen.getByTestId("styled-child");
    expect(el.style.position).toBe("relative");
    expect(el.style.padding).toBe("16px");
    expect(el.style.zIndex).toBe("10");
    expect(el.style.opacity).toBe("0.9");
  });

  it("composes callback refs, object refs, and preserves React 19 ref cleanup return values", () => {
    const objectRef = React.createRef<HTMLButtonElement>();
    const callbackCleanup = vi.fn();
    const callbackRef = vi.fn((_node: HTMLButtonElement | null) => callbackCleanup);

    const { unmount } = render(
      <Slot ref={objectRef as React.Ref<HTMLElement>}>
        <button type="button" ref={callbackRef}>
          Ref Target
        </button>
      </Slot>
    );

    const btn = screen.getByRole("button", { name: "Ref Target" });
    expect(objectRef.current).toBe(btn);
    expect(callbackRef).toHaveBeenCalledWith(btn);
    expect(callbackCleanup).not.toHaveBeenCalled();

    unmount();
    expect(callbackCleanup).toHaveBeenCalledTimes(1);
    expect(objectRef.current).toBeNull();
  });

  it("keeps stable composed ref identity across re-renders without spurious detach/reattach", () => {
    const outerRef = vi.fn();
    const innerRef = vi.fn();

    function Harness({ label }: { label: string }) {
      return (
        <Slot ref={outerRef} data-label={label}>
          <button type="button" ref={innerRef}>
            {label}
          </button>
        </Slot>
      );
    }

    const { rerender, unmount } = render(<Harness label="First" />);
    expect(outerRef).toHaveBeenCalledTimes(1);
    expect(innerRef).toHaveBeenCalledTimes(1);

    rerender(<Harness label="Second" />);
    // Stable callback refs must not detach/reattach on parent re-renders.
    expect(outerRef).toHaveBeenCalledTimes(1);
    expect(innerRef).toHaveBeenCalledTimes(1);

    unmount();
    expect(outerRef).toHaveBeenLastCalledWith(null);
    expect(innerRef).toHaveBeenLastCalledWith(null);
  });

  it("composeRefs returns undefined (React 18 safe) when no ref returns a cleanup function", () => {
    const refA = React.createRef<HTMLDivElement>();
    const refB = vi.fn();
    const composed = composeRefs(refA, refB);
    const div = document.createElement("div");

    const cleanup = composed(div);
    expect(cleanup).toBeUndefined();
    expect(refA.current).toBe(div);
    expect(refB).toHaveBeenCalledWith(div);
  });

  it("supports Slottable with surrounding sibling elements", () => {
    const slotClick = vi.fn();
    render(
      <Slot data-slot="with-icons" onClick={slotClick}>
        <span data-testid="leading-icon">*</span>
        <Slottable>
          <a href="/docs" data-testid="slottable-link">
            Docs
          </a>
        </Slottable>
        <span data-testid="trailing-icon">-&gt;</span>
      </Slot>
    );

    const link = screen.getByTestId("slottable-link");
    expect(link).toHaveAttribute("data-slot", "with-icons");
    expect(link).toHaveAttribute("href", "/docs");
    expect(link.querySelector('[data-testid="leading-icon"]')).toBeInTheDocument();
    expect(link.querySelector('[data-testid="trailing-icon"]')).toBeInTheDocument();
    expect(link).toHaveTextContent("*Docs->");

    fireEvent.click(link);
    expect(slotClick).toHaveBeenCalledTimes(1);
  });

  it("returns null gracefully for invalid, fragment, primitive, or multiple children", () => {
    const cases: Array<{ label: string; children: React.ReactNode }> = [
      { label: "null", children: null },
      { label: "string", children: "plain text" },
      { label: "fragment", children: <><span>Inside Fragment</span></> },
      { label: "multiple", children: [<span key="1">A</span>, <span key="2">B</span>] },
      { label: "invalid slottable", children: <Slottable>plain text</Slottable> },
    ];

    for (const c of cases) {
      const { container } = render(<Slot data-slot={c.label}>{c.children}</Slot>);
      expect(container.innerHTML, `expected empty render for ${c.label}`).toBe("");
    }
  });

  it("ignores prototype-pollution keys in mergeProps", () => {
    const malicious = JSON.parse('{"__proto__":{"polluted":true},"id":"safe"}') as Record<string, unknown>;
    const merged = mergeProps({ "data-slot": "root" }, malicious);

    expect(merged.id).toBe("safe");
    expect(merged["data-slot"]).toBe("root");
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("passes axe-core WCAG 2.2 AA audit on Button asChild (enabled and disabled)", async () => {
    const { container } = render(
      <main>
        <Button asChild>
          <a href="https://example.com/start">Get Started</a>
        </Button>
        <Button asChild disabled>
          <a href="https://example.com/locked">Locked Action</a>
        </Button>
      </main>
    );

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });
});
