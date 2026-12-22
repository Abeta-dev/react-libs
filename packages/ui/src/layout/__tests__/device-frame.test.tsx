import * as React from "react";
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import axe from "axe-core";
import { DeviceFrame } from "../device-frame";

describe("DeviceFrame", () => {
  it("renders phone variant with status bar, title header, scrollable viewport, and 0 axe violations", async () => {
    const ref = React.createRef<HTMLElement>();
    const { container } = render(
      <DeviceFrame ref={ref} title="Checkout mobile preview" statusBarTime="10:15">
        <p>Cart total: 42.00</p>
      </DeviceFrame>
    );

    const frame = screen.getByRole("region", { name: "Checkout mobile preview" });
    expect(ref.current).toBe(frame);
    expect(frame).toHaveAttribute("data-variant", "phone");
    expect(frame).toHaveAttribute("data-orientation", "portrait");

    const statusBar = container.querySelector('[data-slot="device-frame-status-bar"]');
    expect(statusBar).toBeInTheDocument();
    expect(statusBar).toHaveAttribute("aria-hidden", "true");
    expect(statusBar).toHaveTextContent("10:15");

    const header = container.querySelector('[data-slot="device-frame-header"]');
    expect(header).toHaveTextContent("Checkout mobile preview");

    const viewport = container.querySelector('[data-slot="device-frame-viewport"]') as HTMLElement;
    expect(viewport.className).toContain("overflow-y-auto");
    expect(viewport).toHaveTextContent("Cart total: 42.00");

    const axeRes = await axe.run(container);
    expect(axeRes.violations).toEqual([]);
  });

  it("supports tablet landscape variant, hidden status bar, non-scrollable viewport, and custom ariaLabel", async () => {
    const { container } = render(
      <DeviceFrame
        variant="tablet"
        orientation="landscape"
        ariaLabel="Tablet dashboard preview"
        showStatusBar={false}
        scrollable={false}
        viewportClassName="p-4"
      >
        <div>Analytics board</div>
      </DeviceFrame>
    );

    const frame = screen.getByRole("region", { name: "Tablet dashboard preview" });
    expect(frame).toHaveAttribute("data-variant", "tablet");
    expect(frame).toHaveAttribute("data-orientation", "landscape");
    expect(container.querySelector('[data-slot="device-frame-status-bar"]')).not.toBeInTheDocument();
    expect(container.querySelector('[data-slot="device-frame-header"]')).not.toBeInTheDocument();

    const viewport = container.querySelector('[data-slot="device-frame-viewport"]') as HTMLElement;
    expect(viewport.className).toContain("overflow-hidden");
    expect(viewport.className).toContain("p-4");

    const axeRes = await axe.run(container);
    expect(axeRes.violations).toEqual([]);
  });

  it("uses sensible default accessible names and supports custom statusBarTrailing", () => {
    const { rerender, container } = render(
      <DeviceFrame statusBarTrailing={<span data-testid="custom-signal">5G</span>}>
        <p>Phone content</p>
      </DeviceFrame>
    );
    expect(screen.getByRole("region", { name: "Phone preview" })).toBeInTheDocument();
    expect(container.querySelector('[data-testid="custom-signal"]')).toHaveTextContent("5G");

    rerender(
      <DeviceFrame variant="tablet">
        <p>Tablet content</p>
      </DeviceFrame>
    );
    expect(screen.getByRole("region", { name: "Tablet preview" })).toBeInTheDocument();
  });

  it("exposes keyboard-scrollable tabIndex on scrollable viewport, min-w-0 flex guard, and respects aria-labelledby", async () => {
    const { container } = render(
      <div>
        <h2 id="preview-heading">Email campaign preview</h2>
        <DeviceFrame aria-labelledby="preview-heading">
          <p>Scrollable content</p>
        </DeviceFrame>
      </div>
    );

    const frame = screen.getByRole("region", { name: "Email campaign preview" });
    expect(frame).not.toHaveAttribute("aria-label");
    expect(frame.className).toContain("min-w-0");
    const viewport = container.querySelector('[data-slot="device-frame-viewport"]') as HTMLElement;
    expect(viewport).toHaveAttribute("tabindex", "0");
    expect((await axe.run(container)).violations).toEqual([]);
  });
});
