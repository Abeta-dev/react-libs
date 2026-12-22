import * as React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import axe from "axe-core";
import { SectionAnchorBar, type SectionAnchorItem } from "../section-anchor-bar";

const ITEMS: SectionAnchorItem[] = [
  { id: "overview", label: "Overview" },
  { id: "metrics", label: "Metrics", badge: 3 },
  { id: "archived", label: "Archived", disabled: true },
  { id: "settings", label: "Settings", badge: "New" },
];

describe("SectionAnchorBar", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders sticky nav with aria-current=location, badges, keyboard focus navigation, and 0 axe violations", async () => {
    const onSelect = vi.fn();
    const { container } = render(
      <SectionAnchorBar
        items={ITEMS}
        activeId="metrics"
        onSelect={onSelect}
        ariaLabel="Workspace sections"
        trailingSlot={<span data-testid="trailing">Updated</span>}
      />
    );

    const nav = screen.getByRole("navigation", { name: "Workspace sections" });
    expect(nav.className).toContain("sticky");
    expect(screen.getByTestId("trailing")).toHaveTextContent("Updated");

    const overviewBtn = screen.getByRole("button", { name: "Overview" });
    const metricsBtn = screen.getByRole("button", { name: /Metrics/i });
    const archivedBtn = screen.getByRole("button", { name: "Archived" });
    const settingsBtn = screen.getByRole("button", { name: /Settings/i });

    expect(metricsBtn).toHaveAttribute("aria-current", "location");
    expect(overviewBtn).not.toHaveAttribute("aria-current");
    expect(metricsBtn.className).toContain("min-h-11");
    expect(metricsBtn.className).toContain("min-w-11");
    expect(archivedBtn).toBeDisabled();

    fireEvent.click(settingsBtn);
    expect(onSelect).toHaveBeenCalledWith("settings");

    fireEvent.click(archivedBtn);
    expect(onSelect).toHaveBeenCalledTimes(1);

    // Keyboard ArrowRight skips disabled item
    metricsBtn.focus();
    fireEvent.keyDown(metricsBtn, { key: "ArrowRight" });
    expect(settingsBtn).toHaveFocus();

    fireEvent.keyDown(settingsBtn, { key: "Home" });
    expect(overviewBtn).toHaveFocus();

    fireEvent.keyDown(overviewBtn, { key: "End" });
    expect(settingsBtn).toHaveFocus();

    fireEvent.keyDown(settingsBtn, { key: "ArrowLeft" });
    expect(metricsBtn).toHaveFocus();

    const axeRes = await axe.run(container);
    expect(axeRes.violations).toEqual([]);
  });

  it("supports uncontrolled selection and smooth scrollToTarget", () => {
    const scrollIntoView = vi.fn();
    render(
      <div>
        <SectionAnchorBar items={ITEMS} defaultActiveId="overview" scrollToTarget sticky={false} />
        <section id="settings" ref={(el) => {
          if (el) el.scrollIntoView = scrollIntoView;
        }}>
          Settings section
        </section>
      </div>
    );

    const nav = screen.getByRole("navigation", { name: "Page sections" });
    expect(nav.className).not.toContain("sticky");

    const settingsBtn = screen.getByRole("button", { name: /Settings/i });
    fireEvent.click(settingsBtn);
    expect(settingsBtn).toHaveAttribute("aria-current", "location");
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
  });

  it("updates active section via IntersectionObserver scrollSpy and disconnects on unmount", () => {
    let observerCallback: IntersectionObserverCallback | null = null;
    const observe = vi.fn();
    const disconnect = vi.fn();

    class MockIntersectionObserver implements IntersectionObserver {
      readonly root = null;
      readonly rootMargin = "";
      readonly thresholds = [];
      constructor(cb: IntersectionObserverCallback) {
        observerCallback = cb;
      }
      observe = observe;
      disconnect = disconnect;
      unobserve = vi.fn();
      takeRecords = vi.fn(() => []);
    }

    vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
    const onActiveIdChange = vi.fn();

    const { unmount } = render(
      <div>
        <SectionAnchorBar
          items={ITEMS}
          scrollSpy
          onActiveIdChange={onActiveIdChange}
        />
        <section id="overview">Overview</section>
        <section id="metrics">Metrics</section>
        <section id="settings">Settings</section>
      </div>
    );

    expect(observe).toHaveBeenCalledTimes(3);

    const metricsSection = document.getElementById("metrics")!;
    act(() => {
      observerCallback?.(
        [{ target: metricsSection, isIntersecting: true } as unknown as IntersectionObserverEntry],
        {} as IntersectionObserver
      );
    });

    expect(onActiveIdChange).toHaveBeenCalledWith("metrics");
    expect(screen.getByRole("button", { name: /Metrics/i })).toHaveAttribute(
      "aria-current",
      "location"
    );

    unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it("degrades safely when IntersectionObserver is unavailable or rootMargin is invalid, skips disabled initial items, and does not yank scroll on mount", () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoView,
    });

    vi.stubGlobal("IntersectionObserver", class ThrowingObserver {
      constructor() {
        throw new SyntaxError("Invalid rootMargin");
      }
    });

    const leadingDisabled: SectionAnchorItem[] = [
      { id: "disabled-first", label: "Locked", disabled: true },
      { id: "enabled-second", label: "Active" },
    ];

    expect(() => {
      render(<SectionAnchorBar items={leadingDisabled} scrollSpy scrollSpyRootMargin="bad-margin" />);
    }).not.toThrow();

    expect(screen.getByRole("button", { name: "Locked" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("button", { name: "Active" })).toHaveAttribute("aria-current", "location");
    expect(scrollIntoView).not.toHaveBeenCalled();

    vi.stubGlobal("IntersectionObserver", undefined);
    expect(() => {
      render(<SectionAnchorBar items={ITEMS} scrollSpy />);
    }).not.toThrow();
  });
});
