import * as React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, fireEvent } from "@testing-library/react";

import {
  checkedDataState,
  createPreventableClickHandler,
  createStateRender,
  openDataState,
  preventBaseUiIfDefaultPrevented,
  resolveBaseUiRender,
  resolveBaseUiStateRender,
  wrapBoolChange,
  wrapValueChange,
} from "../base-ui-compat";

describe("base-ui-compat adapter utilities", () => {
  it("translates asChild element into Base UI render prop and infers nativeButton accurately", () => {
    const btnChild = <button type="button">Trigger</button>;
    const btnResolved = resolveBaseUiRender({ asChild: true, children: btnChild });
    expect(btnResolved.render).toBe(btnChild);
    expect(btnResolved.children).toBeUndefined();
    expect(btnResolved.nativeButton).toBe(true);

    const anchorChild = <a href="/docs">Docs</a>;
    const anchorResolved = resolveBaseUiRender({ asChild: true, children: anchorChild });
    expect(anchorResolved.render).toBe(anchorChild);
    expect(anchorResolved.children).toBeUndefined();
    expect(anchorResolved.nativeButton).toBe(false);

    const customAsChild = (
      <div data-testid="wrapper">
        <a href="/nested">Nested</a>
      </div>
    );
    const divResolved = resolveBaseUiRender({ asChild: true, children: customAsChild });
    expect(divResolved.nativeButton).toBe(false);
  });

  it("passes native Base UI render prop directly through while preserving children", () => {
    const customRender = <a href="/custom" aria-label="Custom trigger" />;
    const resolved = resolveBaseUiRender({
      asChild: true,
      render: customRender,
      children: "Open",
    });
    expect(resolved.render).toBe(customRender);
    expect(resolved.children).toBe("Open");
    expect(resolved.nativeButton).toBe(false);

    const fnRender = (props: Record<string, unknown>) => <span {...props} />;
    const fnResolved = resolveBaseUiRender({
      render: fnRender,
      children: "Label",
    });
    expect(fnResolved.render).toBe(fnRender);
    expect(fnResolved.children).toBe("Label");
  });

  it("ignores Fragment children when asChild is true and respects explicit nativeButton override", () => {
    const fragmentResolved = resolveBaseUiRender({
      asChild: true,
      children: (
        <>
          <span>A</span>
          <span>B</span>
        </>
      ),
      nativeButton: false,
    });
    expect(fragmentResolved.render).toBeUndefined();
    expect(fragmentResolved.nativeButton).toBe(false);
  });

  it("composes refs, className, style, event handlers, and data-state in createStateRender", () => {
    const baseRef = React.createRef<HTMLButtonElement>();
    const childRef = React.createRef<HTMLButtonElement>();
    const baseClick = vi.fn();
    const childClick = vi.fn();

    const renderer = createStateRender<Record<string, unknown>, { open: boolean }>({
      defaultTag: "button",
      render: (
        <button
          ref={childRef}
          type="button"
          className="child-class"
          style={{ color: "rgb(255, 0, 0)" }}
          onClick={childClick}
        >
          Action
        </button>
      ),
      getDataState: openDataState,
      defaultProps: { "data-slot": "test-trigger" },
    });

    const el = renderer(
      {
        ref: baseRef,
        className: "base-class",
        style: { padding: "4px" },
        onClick: baseClick,
      },
      { open: true }
    );

    const { getByRole } = render(el);
    const button = getByRole("button", { name: "Action" });
    expect(button).toHaveAttribute("data-state", "open");
    expect(button).toHaveAttribute("data-slot", "test-trigger");
    expect(button.className).toContain("base-class");
    expect(button.className).toContain("child-class");
    expect(button.style.padding).toBe("4px");
    expect(button.style.color).toBe("rgb(255, 0, 0)");
    expect(baseRef.current).toBe(button);
    expect(childRef.current).toBe(button);

    fireEvent.click(button);
    expect(childClick).toHaveBeenCalledTimes(1);
    expect(baseClick).toHaveBeenCalledTimes(1);
  });

  it("supports render functions and defaultTag button type fallback in createStateRender", () => {
    const fnRenderer = createStateRender<Record<string, unknown>, { open: boolean }>({
      defaultTag: "div",
      render: (props, state) => (
        <section {...props} data-open-copy={String(state.open)}>
          Custom
        </section>
      ),
      getDataState: openDataState,
    });
    const { container } = render(fnRenderer({ id: "sec" }, { open: false }));
    const section = container.querySelector("section");
    expect(section).toHaveAttribute("data-state", "closed");
    expect(section).toHaveAttribute("data-open-copy", "false");

    const defaultBtnRenderer = createStateRender<Record<string, unknown>, { checked: boolean }>({
      defaultTag: "button",
      getDataState: checkedDataState,
    });
    const { getByRole } = render(defaultBtnRenderer({ children: "Check" }, { checked: true }));
    const btn = getByRole("button", { name: "Check" });
    expect(btn).toHaveAttribute("type", "button");
    expect(btn).toHaveAttribute("data-state", "checked");
  });

  it("adapts 1-arg and 2-arg callbacks cleanly in wrapBoolChange and wrapValueChange", () => {
    expect(wrapBoolChange(undefined)).toBeUndefined();
    expect(wrapValueChange(undefined)).toBeUndefined();

    const oneArgBool = vi.fn();
    const wrappedOneBool = wrapBoolChange(oneArgBool);
    wrappedOneBool?.(true, { reason: "click" });
    expect(oneArgBool).toHaveBeenCalledWith(true);

    const receivedTwoBool: Array<[boolean, unknown]> = [];
    const twoArgBool = (open: boolean, details?: unknown) => {
      receivedTwoBool.push([open, details]);
    };
    const wrappedTwoBool = wrapBoolChange(twoArgBool);
    wrappedTwoBool?.(false, { reason: "escape-key" });
    expect(receivedTwoBool).toEqual([[false, { reason: "escape-key" }]]);

    const oneArgVal = vi.fn();
    const wrappedOneVal = wrapValueChange<string>(oneArgVal);
    wrappedOneVal?.("apple", { reason: "item-press" });
    expect(oneArgVal).toHaveBeenCalledWith("apple");

    const receivedTwoVal: Array<[string, unknown]> = [];
    const twoArgVal = (val: string, details?: unknown) => {
      receivedTwoVal.push([val, details]);
    };
    const wrappedTwoVal = wrapValueChange<string>(twoArgVal);
    wrappedTwoVal?.("orange", { reason: "keyboard" });
    expect(receivedTwoVal).toEqual([["orange", { reason: "keyboard" }]]);
  });

  it("bridges event.defaultPrevented and nativeEvent.defaultPrevented to preventBaseUIHandler", () => {
    const preventBaseUIHandler = vi.fn();
    preventBaseUiIfDefaultPrevented({
      defaultPrevented: false,
      nativeEvent: { defaultPrevented: false },
      preventBaseUIHandler,
    } as unknown as React.SyntheticEvent);
    expect(preventBaseUIHandler).not.toHaveBeenCalled();

    preventBaseUiIfDefaultPrevented({
      defaultPrevented: true,
      nativeEvent: { defaultPrevented: false },
      preventBaseUIHandler,
    } as unknown as React.SyntheticEvent);
    expect(preventBaseUIHandler).toHaveBeenCalledTimes(1);

    preventBaseUiIfDefaultPrevented({
      defaultPrevented: false,
      nativeEvent: { defaultPrevented: true },
      preventBaseUIHandler,
    } as unknown as React.SyntheticEvent);
    expect(preventBaseUIHandler).toHaveBeenCalledTimes(2);

    const preventOnSelect = vi.fn();
    const clickHandler = createPreventableClickHandler(undefined, (nativeEvt) => {
      nativeEvt.preventDefault();
    });
    const nativeEvt = new Event("click", { cancelable: true });
    clickHandler({
      defaultPrevented: false,
      nativeEvent: nativeEvt,
      preventBaseUIHandler: preventOnSelect,
    } as unknown as React.SyntheticEvent);
    expect(preventOnSelect).toHaveBeenCalledTimes(1);
  });

  it("infers nativeButton accurately for Link, Badge, Button, and nested asChild components", () => {
    function CustomLink({ href, children }: { href: string; children: React.ReactNode }) {
      return <a href={href}>{children}</a>;
    }
    const Badge = ({ children }: { children: React.ReactNode }) => <div>{children}</div>;
    Badge.displayName = "Badge";
    const Button = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement>>(
      (props, ref) => <button ref={ref} type="button" {...props} />
    );
    Button.displayName = "Button";

    expect(
      resolveBaseUiRender({ asChild: true, children: <CustomLink href="/docs">Docs</CustomLink> })
        .nativeButton
    ).toBe(false);
    expect(
      resolveBaseUiRender({ asChild: true, children: <Badge>Tag</Badge> }).nativeButton
    ).toBe(false);
    expect(
      resolveBaseUiRender({
        asChild: true,
        defaultNativeButton: false,
        children: <Button>Save</Button>,
      }).nativeButton
    ).toBe(true);

    const stateResolved = resolveBaseUiStateRender({
      asChild: true,
      children: <a href="/settings">Settings</a>,
      defaultTag: "button",
      getDataState: openDataState,
      defaultProps: { "data-slot": "link-trigger" },
    });
    expect(stateResolved.nativeButton).toBe(false);
    expect(stateResolved.children).toBeUndefined();
    const { container } = render(stateResolved.render({}, { open: true }));
    expect(container.querySelector("a")).toHaveAttribute("data-state", "open");
    expect(container.querySelector("a")).toHaveAttribute("data-slot", "link-trigger");
  });

  it("supports preventBaseUIHandler inside element render props and merges defaultProps className/style", () => {
    const baseClick = vi.fn();
    const renderer = createStateRender<Record<string, unknown>, { open: boolean }>({
      defaultTag: "button",
      render: (
        <button
          type="button"
          className="child-cls"
          onClick={(event) => {
            (event as React.MouseEvent & { preventBaseUIHandler: () => void }).preventBaseUIHandler();
          }}
        >
          Stop Base UI
        </button>
      ),
      getDataState: openDataState,
      defaultProps: { className: "default-cls", style: { margin: "2px" } },
    });

    const { getByRole } = render(
      renderer({ className: "base-cls", style: { padding: "4px" }, onClick: baseClick }, { open: true })
    );
    const btn = getByRole("button", { name: "Stop Base UI" });
    expect(btn.className).toContain("default-cls");
    expect(btn.className).toContain("base-cls");
    expect(btn.className).toContain("child-cls");
    expect(btn.style.margin).toBe("2px");
    expect(btn.style.padding).toBe("4px");

    fireEvent.click(btn);
    expect(baseClick).not.toHaveBeenCalled();
  });
});
