import * as React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Slot, Slottable, composeRefs, useComposedRefs } from "../slot";

describe("Native Slot & Slottable (zero-Radix)", () => {
  it("merges className, style, data-*, and aria-* attributes onto the child element", () => {
    render(
      <Slot
        className="slot-cls"
        style={{ color: "red", padding: "4px" }}
        data-testid="merged"
        data-slot="custom-slot"
        aria-label="Primary Action"
      >
        <a
          href="#home"
          className="child-cls"
          style={{ color: "blue", margin: "2px" }}
        >
          Home
        </a>
      </Slot>
    );

    const el = screen.getByTestId("merged");
    expect(el.tagName).toBe("A");
    expect(el).toHaveAttribute("href", "#home");
    expect(el).toHaveAttribute("data-slot", "custom-slot");
    expect(el).toHaveAttribute("aria-label", "Primary Action");
    expect(el.className).toContain("slot-cls");
    expect(el.className).toContain("child-cls");
    // Child style overrides colliding keys while preserving slot style keys
    expect(el.style.color).toBe("blue");
    expect(el.style.padding).toBe("4px");
    expect(el.style.margin).toBe("2px");
  });

  it("chains event handlers child-first then slot, and preserves slot handler when child passes undefined", () => {
    const order: string[] = [];
    const slotClick = vi.fn(() => {
      order.push("slot");
    });
    const childClick = vi.fn(() => {
      order.push("child");
    });

    const { rerender } = render(
      <Slot onClick={slotClick}>
        <button type="button" onClick={childClick}>
          Run
        </button>
      </Slot>
    );

    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(order).toEqual(["child", "slot"]);
    expect(childClick).toHaveBeenCalledTimes(1);
    expect(slotClick).toHaveBeenCalledTimes(1);

    // Explicit `onClick: undefined` on child (e.g. disabled Button asChild) must still run slot handler
    const guardClick = vi.fn();
    rerender(
      <Slot onClick={guardClick}>
        <button type="button" onClick={undefined}>
          Guarded
        </button>
      </Slot>
    );
    fireEvent.click(screen.getByRole("button", { name: "Guarded" }));
    expect(guardClick).toHaveBeenCalledTimes(1);
  });

  it("composes callback refs, ref objects, and React 19 ref cleanup functions without element.ref warnings", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const slotObjRef = React.createRef<HTMLButtonElement>();
    const childObjRef = React.createRef<HTMLButtonElement>();
    const cleanupSpy = vi.fn();
    let cbNode: HTMLButtonElement | null = null;

    function TestHarness() {
      const mergedChildRef = useComposedRefs<HTMLButtonElement>(
        childObjRef,
        (node) => {
          cbNode = node;
          return () => {
            cleanupSpy();
          };
        }
      );

      return (
        <Slot ref={slotObjRef}>
          <button ref={mergedChildRef} type="button">
            Ref Target
          </button>
        </Slot>
      );
    }

    const { unmount } = render(<TestHarness />);

    const button = screen.getByRole("button", { name: "Ref Target" });
    expect(slotObjRef.current).toBe(button);
    expect(childObjRef.current).toBe(button);
    expect(cbNode).toBe(button);

    unmount();
    expect(cleanupSpy).toHaveBeenCalledTimes(1);
    expect(slotObjRef.current).toBeNull();
    expect(childObjRef.current).toBeNull();

    const allLogs = [
      ...errorSpy.mock.calls.flat().map(String),
      ...warnSpy.mock.calls.flat().map(String),
    ];
    expect(allLogs.some((msg) => msg.includes("element.ref"))).toBe(false);

    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it("supports Slottable with leading and trailing sibling content", () => {
    render(
      <Slot className="wrapper-btn" data-slot="slottable-host">
        <span data-testid="prefix">Left</span>
        <Slottable>
          <a href="#docs" className="inner-link">
            Docs
          </a>
        </Slottable>
        <span data-testid="suffix">Right</span>
      </Slot>
    );

    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", "#docs");
    expect(link).toHaveAttribute("data-slot", "slottable-host");
    expect(link.className).toContain("wrapper-btn");
    expect(link.className).toContain("inner-link");
    expect(screen.getByTestId("prefix")).toBeInTheDocument();
    expect(screen.getByTestId("suffix")).toBeInTheDocument();
    expect(link.textContent).toBe("LeftDocsRight");
  });

  it("handles React.Fragment and empty children safely without crashing", () => {
    const objRef = React.createRef<HTMLElement>();
    const { container } = render(
      <Slot ref={objRef}>
        <>
          <span>Fragment child</span>
        </>
      </Slot>
    );
    expect(container.textContent).toContain("Fragment child");

    const empty = render(<Slot>{null}</Slot>);
    expect(empty.container.innerHTML).toBe("");
  });

  it("composeRefs invokes cleanup functions and resets non-cleanup refs to null on teardown", () => {
    const refObj = React.createRef<HTMLDivElement>();
    const cleanup = vi.fn();
    const callbackRef = vi.fn(() => cleanup);

    const composed = composeRefs<HTMLDivElement>(refObj, callbackRef);
    const div = document.createElement("div");

    const teardown = composed(div);
    expect(refObj.current).toBe(div);
    expect(callbackRef).toHaveBeenCalledWith(div);
    expect(typeof teardown).toBe("function");

    if (typeof teardown === "function") {
      teardown();
    }
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(refObj.current).toBeNull();
  });
});
