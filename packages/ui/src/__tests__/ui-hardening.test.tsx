import * as React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, renderHook, act } from "@testing-library/react";
import axe from "axe-core";
import { Button } from "../forms/button";
import { Input } from "../forms/input";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "../overlays/dialog";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "../overlays/sheet";
import { ToastProvider, ToastViewport, Toast, ToastTitle, ToastClose } from "../feedback/toast";
import { DataTable, type DataTableColumn } from "../data-display/data-table";
import { ResponsiveDialog } from "../overlays/responsive-dialog";
import { AccessibleTabBar } from "../navigation/accessible-tab-bar";
import { EmptyState } from "../feedback/empty-state";
import { useFocusTrap } from "../hooks/use-focus-trap";
import { useDebounce, useDebouncedCallback } from "../hooks/use-debounce";

// TypeScript interface WITHOUT index signature — verifies DataTable<T> generic relaxation
interface InvoiceInterface {
  id: string;
  customer: string;
  total: number;
}

describe("WCAG 2.2 AA & 390px Mobile Hardening", () => {
  it("hardens Button mobile heights, solid muted disabled primary/destructive, spinner a11y, and aria-busy", () => {
    const { rerender } = render(<Button variant="default" size="default">Save</Button>);
    const btn = screen.getByRole("button", { name: "Save" });
    expect(btn.className).toContain("min-h-10");
    expect(btn.className).toContain("sm:min-h-9");
    expect(btn.className).toContain("disabled:bg-muted");
    expect(btn.className).toContain("disabled:text-muted-foreground");
    expect(btn).not.toHaveAttribute("aria-busy");

    rerender(<Button variant="destructive" size="sm">Delete</Button>);
    const smBtn = screen.getByRole("button", { name: "Delete" });
    expect(smBtn.className).toContain("min-h-10");
    expect(smBtn.className).toContain("sm:min-h-8");
    expect(smBtn.className).toContain("disabled:bg-muted");

    rerender(<Button size="icon" aria-label="Menu">M</Button>);
    const iconBtn = screen.getByRole("button", { name: "Menu" });
    expect(iconBtn.className).toContain("min-h-10");
    expect(iconBtn.className).toContain("min-w-10");
  });

  it("raises Input mobile height to h-11 sm:h-9 and supports unitPrefix/unitSuffix adornments", () => {
    const { rerender } = render(<Input aria-label="Plain" />);
    expect(screen.getByLabelText("Plain").className).toContain("h-11");
    expect(screen.getByLabelText("Plain").className).toContain("sm:h-9");

    rerender(<Input aria-label="Price" unitPrefix="$" unitSuffix="USD" aria-describedby="custom-hint" />);
    const priceInput = screen.getByLabelText("Price");
    const prefixEl = screen.getByText("$");
    const suffixEl = screen.getByText("USD");
    expect(prefixEl).toBeInTheDocument();
    expect(suffixEl).toBeInTheDocument();
    expect(prefixEl.id).toBeTruthy();
    expect(suffixEl.id).toBeTruthy();
    const describedBy = priceInput.getAttribute("aria-describedby") ?? "";
    expect(describedBy).toContain("custom-hint");
    expect(describedBy).toContain(prefixEl.id);
    expect(describedBy).toContain(suffixEl.id);
    expect(
      priceInput.closest('[data-slot="input-adorned-wrapper"]')?.className
    ).toContain("h-11");
    expect(
      priceInput.closest('[data-slot="input-adorned-wrapper"]')?.className
    ).toContain("has-[[aria-invalid=true]]:border-destructive");
  });

  it("enforces 44px mobile close targets and closeLabel i18n on Dialog, Sheet, and ToastClose", () => {
    const { unmount: unmountDialog } = render(
      <Dialog open>
        <DialogContent closeLabel="Fermer la fenêtre">
          <DialogTitle>Modal Title</DialogTitle>
          <DialogDescription>Details</DialogDescription>
        </DialogContent>
      </Dialog>
    );
    const dialogClose = screen.getByRole("button", { name: "Fermer la fenêtre" });
    expect(dialogClose.className).toContain("min-h-11");
    expect(dialogClose.className).toContain("min-w-11");
    expect(dialogClose.className).toContain("sm:min-h-8");
    expect(dialogClose.className).toContain("sm:min-w-8");
    unmountDialog();

    const { unmount: unmountSheet } = render(
      <Sheet open>
        <SheetContent closeLabel="Cerrar panel">
          <SheetTitle>Drawer Title</SheetTitle>
          <SheetDescription>Drawer Details</SheetDescription>
        </SheetContent>
      </Sheet>
    );
    const sheetClose = screen.getByRole("button", { name: "Cerrar panel" });
    expect(sheetClose.className).toContain("min-h-11");
    expect(sheetClose.className).toContain("min-w-11");
    expect(sheetClose.className).toContain("sm:min-h-8");
    expect(sheetClose.className).toContain("sm:min-w-8");
    unmountSheet();

    render(
      <ToastProvider>
        <Toast open>
          <ToastTitle>Saved</ToastTitle>
          <ToastClose closeLabel="Dismiss notice" aria-label={undefined} />
        </Toast>
        <ToastViewport />
      </ToastProvider>
    );
    const toastClose = screen.getByRole("button", { name: "Dismiss notice" });
    expect(toastClose).toHaveAttribute("toast-close", "");
    expect(toastClose.className).toContain("min-h-11");
    expect(toastClose.className).toContain("min-w-11");
    expect(toastClose.className).toContain("sm:min-h-8");
    expect(toastClose.className).toContain("sm:min-w-8");
  });

  it("fixes DataTable <tr role=button> violation, accepts TS interfaces, supports labels i18n, and passes axe", async () => {
    const onRowClick = vi.fn();
    const onSort = vi.fn();
    const cols: DataTableColumn<InvoiceInterface>[] = [
      { key: "id", header: "Invoice", sortable: true },
      { key: "customer", header: "Customer" },
      { key: "total", header: "Total" },
    ];
    const rows: InvoiceInterface[] = [
      { id: "INV-1", customer: "Abeta Cloud", total: 500 },
      { id: "INV-2", customer: "Abeta Systems", total: 900 },
    ];

    const { container } = render(
      <DataTable
        columns={cols}
        data={rows}
        onRowClick={onRowClick}
        onSort={onSort}
        sortKey="id"
        sortDirection="asc"
        pagination={{ page: 1, pageSize: 1, total: 2, onPageChange: vi.fn() }}
        labels={{
          paginationAriaLabel: "Factures",
          previousPage: "Précédent",
          nextPage: "Suivant",
          ofTotal: (t) => `sur ${t}`,
        }}
      />
    );

    // No <tr> has invalid role="button"
    expect(container.querySelector('tr[role="button"]')).toBeNull();
    // Sort icons are aria-hidden
    const sortSvg = container.querySelector("th button svg");
    expect(sortSvg).toHaveAttribute("aria-hidden", "true");
    // Pagination uses i18n labels and min-h-10
    const nextBtn = screen.getByRole("button", { name: "Suivant" });
    expect(nextBtn.className).toContain("min-h-10");
    expect(screen.getByText("sur 2")).toBeInTheDocument();

    // First cell is an accessible keyboard button triggering onRowClick once
    fireEvent.click(screen.getByRole("button", { name: "INV-1" }));
    expect(onRowClick).toHaveBeenCalledTimes(1);
    expect(onRowClick).toHaveBeenCalledWith(rows[0]);

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });

  it("upgrades ResponsiveDialog with drawer variant, titlePrefix, titleBadge, and titleAs", async () => {
    const { container } = render(
      <ResponsiveDialog
        open
        onOpenChange={vi.fn()}
        variant="drawer"
        title="Settings"
        titlePrefix={<span data-testid="prefix">*</span>}
        titleBadge={<span data-testid="badge">Beta</span>}
        titleAs="h3"
        portal={false}
      >
        <p>Drawer body</p>
      </ResponsiveDialog>
    );

    const surface = container.querySelector('[data-slot="responsive-dialog-surface"]');
    expect(surface).toHaveAttribute("data-variant", "drawer");
    expect(surface?.className).toContain("sm:rounded-l-xl");
    expect(screen.getByRole("heading", { level: 3, name: "Settings" })).toBeInTheDocument();
    expect(screen.getByTestId("prefix")).toBeInTheDocument();
    expect(screen.getByTestId("badge")).toBeInTheDocument();

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });

  it("binds ResponsiveDialog focus trap to the live portaled DOM node without double-mounting children", () => {
    const onOpenChange = vi.fn();
    let mountCount = 0;
    function ChildMountCounter() {
      React.useEffect(() => {
        mountCount += 1;
      }, []);
      return <button type="button">First action</button>;
    }

    render(
      <ResponsiveDialog open onOpenChange={onOpenChange} title="Portaled Modal" portal>
        <ChildMountCounter />
        <button type="button">Second action</button>
      </ResponsiveDialog>
    );

    const dialog = screen.getByRole("dialog", { name: "Portaled Modal" });
    expect(document.body.contains(dialog)).toBe(true);
    expect(mountCount).toBe(1);
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("upgrades AccessibleTabBar with mobileLayout, non-yanking mount scroll, active-change scrollIntoView, and optional controlsPanels", async () => {
    const origScroll = HTMLElement.prototype.scrollIntoView;
    const scrollSpy = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollSpy;
    try {
      const { container, rerender } = render(
        <AccessibleTabBar
          tabs={[
            { value: "all", label: "All" },
            { value: "open", label: "Open" },
            { value: "closed", label: "Closed" },
          ]}
          value="all"
          onValueChange={vi.fn()}
          ariaLabel="Filter status"
          mobileLayout="grid-3"
        />
      );

      const tablist = screen.getByRole("tablist", { name: "Filter status" });
      expect(tablist.className).toContain("grid-cols-3");
      const allTab = screen.getByRole("tab", { name: "All" });
      // Omitted idPrefix => no dangling aria-controls
      expect(allTab).not.toHaveAttribute("aria-controls");
      // Initial mount must NOT yank viewport scroll via scrollIntoView
      expect(scrollSpy).not.toHaveBeenCalled();

      // Changing active value scrolls newly selected tab into view
      rerender(
        <AccessibleTabBar
          tabs={[
            { value: "all", label: "All" },
            { value: "open", label: "Open" },
            { value: "closed", label: "Closed" },
          ]}
          value="open"
          onValueChange={vi.fn()}
          ariaLabel="Filter status"
          mobileLayout="grid-3"
        />
      );
      expect(scrollSpy).toHaveBeenCalledTimes(1);

      const results = await axe.run(container);
      expect(results.violations).toEqual([]);
    } finally {
      HTMLElement.prototype.scrollIntoView = origScroll;
    }
  });

  it("scrolls AccessibleTabBar horizontally via getBoundingClientRect deltas for non-positioned containers and RTL", () => {
    const origGetRect = HTMLElement.prototype.getBoundingClientRect;
    const origScrollWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollWidth");
    const origClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    try {
      Object.defineProperty(HTMLElement.prototype, "scrollWidth", {
        configurable: true,
        get(this: HTMLElement) {
          return this.getAttribute("role") === "tablist" ? 600 : 0;
        },
      });
      Object.defineProperty(HTMLElement.prototype, "clientWidth", {
        configurable: true,
        get(this: HTMLElement) {
          return this.getAttribute("role") === "tablist" ? 200 : 0;
        },
      });
      const rectSpy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
        if (this.getAttribute("role") === "tablist") {
          return { left: 120, right: 320, top: 0, bottom: 44, width: 200, height: 44, x: 120, y: 0, toJSON: () => ({}) };
        }
        if (this.getAttribute("role") === "tab" && this.textContent === "Three") {
          // Overflows left edge of non-positioned RTL container (40 < 120 => delta = -80)
          return { left: 40, right: 140, top: 0, bottom: 44, width: 100, height: 44, x: 40, y: 0, toJSON: () => ({}) };
        }
        if (this.getAttribute("role") === "tab" && this.textContent === "RightOverflow") {
          // Overflows right edge of non-positioned LTR container (410 > 320 => delta = +90)
          return { left: 310, right: 410, top: 0, bottom: 44, width: 100, height: 44, x: 310, y: 0, toJSON: () => ({}) };
        }
        return origGetRect.call(this);
      });

      const { container: rtlMount } = render(
        <div dir="rtl">
          <AccessibleTabBar
            tabs={[
              { value: "one", label: "One" },
              { value: "two", label: "Two" },
              { value: "three", label: "Three" },
            ]}
            value="three"
            onValueChange={vi.fn()}
            ariaLabel="RTL mount tabs"
          />
        </div>
      );
      const rtlTablist = rtlMount.querySelector('[role="tablist"]') as HTMLDivElement;
      expect(rtlTablist.scrollLeft).toBe(-80);

      const { container: ltrMount } = render(
        <AccessibleTabBar
          tabs={[
            { value: "a", label: "A" },
            { value: "b", label: "RightOverflow" },
          ]}
          value="b"
          onValueChange={vi.fn()}
          ariaLabel="LTR mount tabs"
        />
      );
      const ltrTablist = ltrMount.querySelector('[role="tablist"]') as HTMLDivElement;
      expect(ltrTablist.scrollLeft).toBe(90);

      rectSpy.mockRestore();
    } finally {
      HTMLElement.prototype.getBoundingClientRect = origGetRect;
      if (origScrollWidth) Object.defineProperty(HTMLElement.prototype, "scrollWidth", origScrollWidth);
      if (origClientWidth) Object.defineProperty(HTMLElement.prototype, "clientWidth", origClientWidth);
    }
  });

  it("upgrades EmptyState with align='left', headingAs='h2', and custom action slot", () => {
    const { container } = render(
      <EmptyState
        title="No Campaigns"
        align="left"
        headingAs="h2"
        action={<a href="/new">Create custom</a>}
      />
    );

    expect(container.firstChild).toHaveAttribute("data-align", "left");
    expect(screen.getByRole("heading", { level: 2, name: "No Campaigns" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create custom" })).toBeInTheDocument();
  });

  it("upgrades useFocusTrap with ref-counted lockBodyScroll, capture-phase stopEscapePropagation (blocking pre-existing document listeners), <fieldset disabled>, summary, and contenteditable", () => {
    const onEscape = vi.fn();
    const preExistingDocListener = vi.fn();
    const afterTrapListener = vi.fn();
    const windowListener = vi.fn();

    document.addEventListener("keydown", preExistingDocListener);

    function Harness({ active }: { active: boolean }) {
      const ref = React.useRef<HTMLDivElement>(null);
      useFocusTrap(ref, active, onEscape, {
        lockBodyScroll: true,
        stopEscapePropagation: true,
      });
      return (
        <div ref={ref}>
          <fieldset disabled>
            <button type="button" data-testid="fieldset-disabled-btn">Disabled by fieldset</button>
          </fieldset>
          <div style={{ display: "none" }}>
            <button type="button" data-testid="hidden-ancestor-btn">Hidden</button>
          </div>
          <details>
            <summary data-testid="summary-el">More details</summary>
          </details>
          <div contentEditable suppressContentEditableWarning data-testid="editable-el">
            Editable region
          </div>
        </div>
      );
    }

    const { rerender } = render(<Harness active />);
    document.addEventListener("keydown", afterTrapListener);
    window.addEventListener("keydown", windowListener);
    try {
      expect(document.body.style.overflow).toBe("hidden");
      // Skips <fieldset disabled> button and focuses <summary>
      const summaryEl = screen.getByTestId("summary-el");
      const editableEl = screen.getByTestId("editable-el");
      expect(document.activeElement).toBe(summaryEl);

      // Shift+Tab wraps to contenteditable element
      fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
      expect(document.activeElement).toBe(editableEl);

      // Reset listener counts after Tab check so only Escape propagation is asserted
      preExistingDocListener.mockClear();
      afterTrapListener.mockClear();
      windowListener.mockClear();

      // Capture-phase Escape blocks BOTH pre-existing AND post-mount document/window listeners
      fireEvent.keyDown(document, { key: "Escape" });
      expect(onEscape).toHaveBeenCalledTimes(1);
      expect(preExistingDocListener).not.toHaveBeenCalled();
      expect(afterTrapListener).not.toHaveBeenCalled();
      expect(windowListener).not.toHaveBeenCalled();

      // Also verify when Escape originates from a focused element inside the trap
      fireEvent.keyDown(summaryEl, { key: "Escape" });
      expect(onEscape).toHaveBeenCalledTimes(2);
      expect(preExistingDocListener).not.toHaveBeenCalled();
      expect(afterTrapListener).not.toHaveBeenCalled();
      expect(windowListener).not.toHaveBeenCalled();

      rerender(<Harness active={false} />);
      expect(document.body.style.overflow).toBe("");
    } finally {
      document.removeEventListener("keydown", preExistingDocListener);
      document.removeEventListener("keydown", afterTrapListener);
      window.removeEventListener("keydown", windowListener);
    }
  });

  it("supports useDebounce immediateEmpty option and useDebouncedCallback with cancel/flush", () => {
    vi.useFakeTimers();
    try {
      const { result, rerender } = renderHook(
        ({ q }: { q: string }) => useDebounce(q, 300, { immediateEmpty: true }),
        { initialProps: { q: "query" } }
      );
      expect(result.current).toBe("query");

      rerender({ q: "" });
      // Resets synchronously without waiting 300ms
      expect(result.current).toBe("");

      const fn = vi.fn();
      const { result: cbHook } = renderHook(() => useDebouncedCallback(fn, 200));
      act(() => {
        cbHook.current("x");
      });
      expect(cbHook.current.isPending()).toBe(true);
      act(() => {
        cbHook.current.flush();
      });
      expect(fn).toHaveBeenCalledWith("x");
    } finally {
      vi.useRealTimers();
    }
  });
});
