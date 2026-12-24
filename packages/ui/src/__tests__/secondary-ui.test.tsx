import * as React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import axe from "axe-core";
import { InfoTip } from "../overlays/info-tip";
import { ResponsiveDialog } from "../overlays/responsive-dialog";
import { Chip, ChipGroup } from "../forms/chip";
import { NativeSelect } from "../forms/native-select";
import { CountdownUndoToast } from "../feedback/countdown-undo-toast";
import { Button } from "../forms/button";
import { Badge } from "../data-display/badge";
import { Switch } from "../forms/switch";
import { Input } from "../forms/input";
import { Textarea } from "../forms/textarea";
import { AccessibleTabBar } from "../navigation/accessible-tab-bar";
import { RangeSlider } from "../forms/range-slider";

describe("Secondary UI Leaf Primitives", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe("InfoTip (@abeta.dev/ui/info-tip)", () => {
    it("opens on hover, keyboard focus, and tap, dismisses on Escape/outside pointer, and passes axe", async () => {
      const onOpenChange = vi.fn();
      const { container } = render(
        <div>
          <label htmlFor="demo-field">Tax rate</label>
          <InfoTip
            content="Applied to net taxable value."
            ariaLabel="Tax rate help"
            placement="bottom"
            onOpenChange={onOpenChange}
          />
          <input id="demo-field" type="text" />
          <button type="button">Outside</button>
        </div>
      );

      const trigger = screen.getByRole("button", { name: "Tax rate help" });
      expect(trigger).not.toHaveAttribute("aria-expanded");
      expect(trigger).not.toHaveAttribute("aria-controls");
      expect(trigger).not.toHaveAttribute("aria-describedby");
      expect(trigger.className).toContain("min-h-11");

      // Hover open + leave close
      fireEvent.mouseEnter(trigger.parentElement!);
      const tooltip = screen.getByRole("tooltip");
      expect(tooltip).toHaveTextContent("Applied to net taxable value.");
      expect(trigger).toHaveAttribute("aria-describedby", tooltip.id);
      fireEvent.mouseLeave(trigger.parentElement!);
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

      // Focus + click (tap) must invoke onOpenChange(true) only ONCE, pin on mouseLeave, and pass axe-core
      onOpenChange.mockClear();
      fireEvent.focus(trigger);
      fireEvent.click(trigger);
      expect(onOpenChange).toHaveBeenCalledTimes(1);
      expect(onOpenChange).toHaveBeenCalledWith(true);
      fireEvent.mouseLeave(trigger.parentElement!);
      expect(screen.getByRole("tooltip")).toBeInTheDocument();
      expect(trigger).not.toHaveAttribute("aria-expanded");

      const axeRes = await axe.run(container);
      expect(axeRes.violations).toEqual([]);

      // Keyboard blur outside wrapper must close even while pinned
      const outsideInput = screen.getByLabelText("Tax rate");
      fireEvent.blur(trigger, { relatedTarget: outsideInput });
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

      // Escape closes and restores focus to trigger when focus is inside wrapper
      act(() => {
        trigger.focus();
      });
      fireEvent.click(trigger);
      expect(screen.getByRole("tooltip")).toBeInTheDocument();
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
      expect(trigger).toHaveFocus();

      // Outside pointerdown closes pinned tip
      fireEvent.click(trigger);
      expect(screen.getByRole("tooltip")).toBeInTheDocument();
      fireEvent.pointerDown(screen.getByRole("button", { name: "Outside" }));
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    });

    it("prevents controlled deadlock, same-tick stuck open, Escape focus stealing, pinned tip click dismiss, and mobile overflow", async () => {
      // 1. Controlled open={false} rejected open must NOT deadlock subsequent open attempts
      const onControlledChange = vi.fn();
      render(
        <InfoTip
          open={false}
          onOpenChange={onControlledChange}
          content="Controlled help"
          ariaLabel="Controlled tip"
        />
      );
      const controlledBtn = screen.getByRole("button", { name: "Controlled tip" });
      fireEvent.click(controlledBtn);
      await Promise.resolve(); // flush microtask batch guard
      fireEvent.click(controlledBtn);
      expect(onControlledChange).toHaveBeenCalledTimes(2);
      expect(onControlledChange).toHaveBeenNthCalledWith(1, true);
      expect(onControlledChange).toHaveBeenNthCalledWith(2, true);

      // 2. Same-tick mouseEnter + mouseLeave must NOT leave uncontrolled tooltip stuck open
      const onUncontrolledChange = vi.fn();
      render(
        <div>
          <label htmlFor="unrelated-input">Unrelated field</label>
          <input id="unrelated-input" type="text" />
          <InfoTip
            content="Hover bridge help"
            ariaLabel="Hover tip"
            placement="top"
            onOpenChange={onUncontrolledChange}
          />
        </div>
      );
      const hoverBtn = screen.getByRole("button", { name: "Hover tip" });
      const wrapper = hoverBtn.parentElement!;
      act(() => {
        fireEvent.mouseEnter(wrapper);
        fireEvent.mouseLeave(wrapper);
      });
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

      // 3. Hovering while focus is on unrelated <input>: Escape closes WITHOUT stealing focus from <input>, respects defaultPrevented
      const unrelatedInput = screen.getByLabelText("Unrelated field");
      unrelatedInput.focus();
      fireEvent.mouseEnter(wrapper);
      const tipEl = screen.getByRole("tooltip");
      // Hoverable bridge + viewport clamping classes present
      expect(tipEl.className).toContain("before:top-full");
      expect(tipEl.className).toContain("max-w-[min(16rem,calc(100vw-2rem))]");

      const preventedEsc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
      preventedEsc.preventDefault();
      document.dispatchEvent(preventedEsc);
      expect(screen.getByRole("tooltip")).toBeInTheDocument();

      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
      expect(unrelatedInput).toHaveFocus();

      // 4. Clicking inside a pinned tooltip must NOT close it
      act(() => {
        hoverBtn.focus();
      });
      fireEvent.click(hoverBtn);
      const pinnedTip = screen.getByRole("tooltip");
      fireEvent.mouseDown(pinnedTip);
      fireEvent.pointerDown(pinnedTip);
      fireEvent.blur(hoverBtn, { relatedTarget: null });
      fireEvent.click(pinnedTip);
      expect(screen.getByRole("tooltip")).toBeInTheDocument();
    });

    it("supports portal rendering with vertical flip, 12px hover bridge, capture-phase Escape stopImmediatePropagation, separate-modal pass-through, pointer guard on mount/toggle, and out-of-viewport close", () => {
      const parentDocEscHandler = vi.fn();
      const siblingWindowCaptureEscHandler = vi.fn();
      const origInnerHeight = window.innerHeight;
      const origInnerWidth = window.innerWidth;
      const origGetRect = HTMLElement.prototype.getBoundingClientRect;
      const origRaf = window.requestAnimationFrame;
      let rectSpy: ReturnType<typeof vi.spyOn> | undefined;

      document.addEventListener("keydown", parentDocEscHandler);

      try {
        Object.defineProperty(window, "innerHeight", { configurable: true, value: 600 });
        Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 });
        window.requestAnimationFrame = (cb: FrameRequestCallback) => {
          cb(0);
          return 1;
        };

        let triggerRect: DOMRect = {
          x: 200,
          y: 8,
          top: 8,
          bottom: 40,
          left: 200,
          right: 232,
          width: 32,
          height: 32,
          toJSON: () => ({}),
        };
        let tipWidth = 180;
        const tipHeight = 48;

        rectSpy = vi
          .spyOn(HTMLElement.prototype, "getBoundingClientRect")
          .mockImplementation(function (this: HTMLElement) {
            if (this.getAttribute("data-slot") === "info-tip-content") {
              return {
                x: 0,
                y: 0,
                top: 0,
                bottom: tipHeight,
                left: 0,
                right: tipWidth,
                width: tipWidth,
                height: tipHeight,
                toJSON: () => ({}),
              };
            }
            if (this.getAttribute("aria-label") === "Portaled help") {
              return triggerRect;
            }
            return origGetRect.call(this);
          });

        // 1. Mount open with portal={true} + defaultOpen -> binds useTipPointerGuard immediately
        const { container, rerender, unmount } = render(
          <div>
            <button type="button">Outside trigger</button>
            <div role="dialog" aria-modal="true" aria-label="Separate Modal">
              <button type="button">Inside separate modal</button>
            </div>
            <div data-testid="scroll-sheet" className="overflow-y-auto h-20">
              <InfoTip
                portal
                defaultOpen
                placement="top"
                ariaLabel="Portaled help"
                content="Never clipped by overflow-y-auto sheet."
              />
            </div>
          </div>
        );

        const trigger = screen.getByRole("button", { name: "Portaled help" });
        const scrollSheet = screen.getByTestId("scroll-sheet");
        const focusSpy = vi.spyOn(trigger, "focus");

        const initialTooltip = screen.getByRole("tooltip");
        expect(initialTooltip).toHaveAttribute("data-portal", "true");
        expect(initialTooltip).toHaveAttribute("data-placement", "bottom");
        expect(initialTooltip.className).toContain("fixed");
        expect(initialTooltip.className).toContain("before:h-3");
        expect(initialTooltip.className).not.toContain("before:h-2");
        expect(scrollSheet.contains(initialTooltip)).toBe(false);
        expect(document.body.contains(initialTooltip)).toBe(true);

        // Pointer guard is bound on initial portaled mount: mousedown + blur inside tip does NOT dismiss
        act(() => {
          trigger.focus();
        });
        fireEvent.mouseDown(initialTooltip);
        fireEvent.blur(trigger, { relatedTarget: null });
        expect(screen.getByRole("tooltip")).toBeInTheDocument();

        // 2. Separate modal Escape pass-through: when focus is inside an unrelated aria-modal dialog, InfoTip ignores Escape
        const modalBtn = screen.getByRole("button", { name: "Inside separate modal" });
        act(() => {
          modalBtn.focus();
        });
        fireEvent.keyDown(modalBtn, { key: "Escape" });
        expect(screen.getByRole("tooltip")).toBeInTheDocument();
        expect(parentDocEscHandler).toHaveBeenCalledTimes(1);
        parentDocEscHandler.mockClear();

        // 3. Re-measure on dynamic content update
        const beforeLeft = Number.parseFloat(initialTooltip.style.left);
        tipWidth = 240;
        rerender(
          <div>
            <button type="button">Outside trigger</button>
            <div role="dialog" aria-modal="true" aria-label="Separate Modal">
              <button type="button">Inside separate modal</button>
            </div>
            <div data-testid="scroll-sheet" className="overflow-y-auto h-20">
              <InfoTip
                portal
                defaultOpen
                placement="top"
                ariaLabel="Portaled help"
                content="Expanded dynamic tooltip copy that changes measured width."
              />
            </div>
          </div>
        );
        const afterLeft = Number.parseFloat(screen.getByRole("tooltip").style.left);
        expect(afterLeft).not.toBe(beforeLeft);

        // 4. Toggling portal false -> true while open re-binds useTipPointerGuard cleanly
        rerender(
          <div>
            <button type="button">Outside trigger</button>
            <div role="dialog" aria-modal="true" aria-label="Separate Modal">
              <button type="button">Inside separate modal</button>
            </div>
            <div data-testid="scroll-sheet" className="overflow-y-auto h-20">
              <InfoTip
                portal={false}
                defaultOpen
                placement="top"
                ariaLabel="Portaled help"
                content="Inline temporarily."
              />
            </div>
          </div>
        );
        expect(screen.getByRole("tooltip")).not.toHaveAttribute("data-portal");
        expect(screen.getByRole("tooltip").className).toContain("before:h-3");

        rerender(
          <div>
            <button type="button">Outside trigger</button>
            <div role="dialog" aria-modal="true" aria-label="Separate Modal">
              <button type="button">Inside separate modal</button>
            </div>
            <div data-testid="scroll-sheet" className="overflow-y-auto h-20">
              <InfoTip
                portal={true}
                defaultOpen
                placement="top"
                ariaLabel="Portaled help"
                content="Re-portaled."
              />
            </div>
          </div>
        );
        const rePortaledTip = screen.getByRole("tooltip");
        act(() => {
          trigger.focus();
        });
        fireEvent.mouseDown(rePortaledTip);
        fireEvent.blur(trigger, { relatedTarget: null });
        expect(screen.getByRole("tooltip")).toBeInTheDocument();

        // 5. Window capture-phase Escape calls stopImmediatePropagation (blocks both document AND later window capture listeners)
        window.addEventListener("keydown", siblingWindowCaptureEscHandler, true);
        try {
          modalBtn.blur();
          (document.activeElement as HTMLElement | null)?.blur();
          focusSpy.mockClear();
          fireEvent.keyDown(document, { key: "Escape" });
          expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
          expect(parentDocEscHandler).not.toHaveBeenCalled();
          expect(siblingWindowCaptureEscHandler).not.toHaveBeenCalled();
          expect(focusSpy).not.toHaveBeenCalled();
        } finally {
          window.removeEventListener("keydown", siblingWindowCaptureEscHandler, true);
        }

        // 6. Trigger focused -> Escape closes WITHOUT calling focus() again (no re-open loop)
        act(() => {
          trigger.focus();
        });
        expect(screen.getByRole("tooltip")).toBeInTheDocument();
        focusSpy.mockClear();
        fireEvent.keyDown(document, { key: "Escape" });
        expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
        expect(focusSpy).not.toHaveBeenCalled();
        expect(parentDocEscHandler).not.toHaveBeenCalled();

        // 7. Hover from trigger to portaled tooltip stays open, leaving to outside closes
        fireEvent.mouseEnter(trigger.parentElement!);
        const hoveredTip = screen.getByRole("tooltip");
        fireEvent.mouseLeave(trigger.parentElement!, { relatedTarget: hoveredTip });
        expect(screen.getByRole("tooltip")).toBeInTheDocument();
        fireEvent.mouseLeave(hoveredTip, {
          relatedTarget: screen.getByRole("button", { name: "Outside trigger" }),
        });
        expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

        // 8. Scrolling trigger completely out of viewport closes portaled tooltip
        fireEvent.click(trigger);
        expect(screen.getByRole("tooltip")).toBeInTheDocument();
        triggerRect = {
          ...triggerRect,
          y: -80,
          top: -80,
          bottom: -48,
        };
        act(() => {
          window.dispatchEvent(new Event("scroll"));
        });
        expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

        expect(container).toBeTruthy();
        unmount();
      } finally {
        rectSpy?.mockRestore();
        window.requestAnimationFrame = origRaf;
        Object.defineProperty(window, "innerHeight", { configurable: true, value: origInnerHeight });
        Object.defineProperty(window, "innerWidth", { configurable: true, value: origInnerWidth });
        document.removeEventListener("keydown", parentDocEscHandler);
      }
    });

    it("dismisses InfoTip (both portal and inline) before enclosing ResponsiveDialog on first Escape, then closes ResponsiveDialog on second Escape", () => {
      for (const portalMode of [true, false] as const) {
        const onDialogOpenChange = vi.fn();

        function DialogWithInfoTip() {
          const [open, setOpen] = React.useState(true);
          return (
            <ResponsiveDialog
              open={open}
              onOpenChange={(next) => {
                onDialogOpenChange(next);
                setOpen(next);
              }}
              title={`Tax Settings (portal=${String(portalMode)})`}
            >
              <InfoTip
                portal={portalMode}
                ariaLabel={`Dialog tip ${String(portalMode)}`}
                content={`Nested help content (${String(portalMode)})`}
              />
            </ResponsiveDialog>
          );
        }

        // ResponsiveDialog mounts open FIRST (attaching useFocusTrap window capture listener #1),
        // THEN user opens InfoTip inside it (attaching listener #2 + LIFO overlay handler).
        const { unmount } = render(<DialogWithInfoTip />);
        expect(screen.getByRole("dialog")).toBeInTheDocument();
        expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

        const tipTrigger = screen.getByRole("button", { name: `Dialog tip ${String(portalMode)}` });
        fireEvent.click(tipTrigger);
        expect(screen.getByRole("tooltip")).toBeInTheDocument();

        // First Escape MUST close ONLY InfoTip and keep ResponsiveDialog open
        fireEvent.keyDown(document, { key: "Escape" });
        expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
        expect(screen.getByRole("dialog")).toBeInTheDocument();
        expect(onDialogOpenChange).not.toHaveBeenCalled();

        // Second Escape closes ResponsiveDialog cleanly
        fireEvent.keyDown(document, { key: "Escape" });
        expect(onDialogOpenChange).toHaveBeenCalledTimes(1);
        expect(onDialogOpenChange).toHaveBeenCalledWith(false);
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

        unmount();
      }
    });
  });

  describe("Chip & ChipGroup (@abeta.dev/ui/chip)", () => {
    it("supports selectable/removable states, Delete/Backspace removal, touch targets, and 0 axe violations", async () => {
      const onSelectedChange = vi.fn();
      const onRemove = vi.fn();

      const { container } = render(
        <ChipGroup
          legend="Active filters"
          description="Select or remove tags"
          error="At least one filter required"
        >
          <Chip selected={false} onSelectedChange={onSelectedChange} size="touch">
            Verified
          </Chip>
          <Chip
            selected={true}
            onSelectedChange={onSelectedChange}
            onRemove={onRemove}
            removeLabel="Remove Express"
            variant="info"
          >
            Express
          </Chip>
          <Chip onRemove={onRemove} removeLabel="Remove Priority" variant="warning">
            Priority
          </Chip>
        </ChipGroup>
      );

      // Selectable chip
      const verifiedBtn = screen.getByRole("button", { name: "Verified" });
      expect(verifiedBtn).toHaveAttribute("aria-pressed", "false");
      expect(verifiedBtn.className).toContain("min-h-11");
      fireEvent.click(verifiedBtn);
      expect(onSelectedChange).toHaveBeenCalledWith(true);

      // Combined selectable + removable chip: keyboard Delete removes without nested buttons
      const expressBtn = screen.getByRole("button", { name: "Express" });
      expect(expressBtn).toHaveAttribute("aria-pressed", "true");
      fireEvent.keyDown(expressBtn, { key: "Delete" });
      expect(onRemove).toHaveBeenCalledTimes(1);

      // Remove button click, Backspace, and non-overlapping expanded mobile touch hitbox
      const removePriority = screen.getByRole("button", { name: "Remove Priority" });
      expect(removePriority.className).not.toContain("after:-inset-2");
      expect(removePriority.className).toContain("after:-inset-y-2");
      expect(removePriority.className).toContain("after:-right-2");
      expect(removePriority.className).toContain("after:left-0");
      expect(removePriority.className).toContain("sm:after:inset-0");
      fireEvent.keyDown(removePriority, { key: "Backspace" });
      fireEvent.click(removePriority);
      expect(onRemove).toHaveBeenCalledTimes(3);

      // Fieldset error alert
      expect(screen.getByRole("alert")).toHaveTextContent("At least one filter required");

      const axeRes = await axe.run(container);
      expect(axeRes.violations).toEqual([]);
    });

    it("supports custom legendNode, srOnlyLegend, and native <legend> without nested <legend> elements", async () => {
      const { container } = render(
        <div className="space-y-4">
          <ChipGroup
            legendNode={
              <legend className="mb-2 flex items-center gap-1 text-sm font-medium">
                <span>Channels</span>
              </legend>
            }
          >
            <Chip selected onSelectedChange={() => {}}>
              Email
            </Chip>
          </ChipGroup>

          <ChipGroup
            srOnlyLegend="Notification categories"
            legendNode={<div className="mb-2 text-sm font-medium">Categories</div>}
          >
            <Chip selected onSelectedChange={() => {}}>
              Billing
            </Chip>
          </ChipGroup>

          <ChipGroup legend={<legend className="mb-2 text-sm font-semibold">Direct legend</legend>}>
            <Chip selected onSelectedChange={() => {}}>
              Alerts
            </Chip>
          </ChipGroup>

          <ChipGroup legend="Fallback legend" legendNode={false}>
            <Chip selected onSelectedChange={() => {}}>
              Falsy node
            </Chip>
          </ChipGroup>

          <ChipGroup legend="Empty string fallback" legendNode="">
            <Chip selected onSelectedChange={() => {}}>
              Empty node
            </Chip>
          </ChipGroup>

          <ChipGroup
            srOnlyLegend="Should not duplicate"
            legendNode={<legend className="mb-2 text-sm font-medium">Single legend</legend>}
            ariaLabel="Should not conflict"
          >
            <Chip selected onSelectedChange={() => {}}>
              No dup
            </Chip>
          </ChipGroup>

          <ChipGroup legend="   " ariaLabel="Whitespace fallback group">
            <Chip selected onSelectedChange={() => {}}>
              Whitespace legend
            </Chip>
          </ChipGroup>
        </div>
      );

      // Zero nested <legend> inside <legend> and at most one <legend> per <fieldset>
      expect(container.querySelectorAll("legend legend")).toHaveLength(0);
      const fieldsets = Array.from(container.querySelectorAll("fieldset"));
      expect(fieldsets).toHaveLength(7);
      for (const fs of fieldsets) {
        expect(fs.querySelectorAll(":scope > legend").length).toBeLessThanOrEqual(1);
      }
      expect(screen.getByText("Notification categories")).toHaveClass("sr-only");
      expect(screen.getByText("Fallback legend")).toBeInTheDocument();
      expect(screen.getByText("Empty string fallback")).toBeInTheDocument();
      expect(screen.queryByText("Should not duplicate")).not.toBeInTheDocument();
      expect(fieldsets[5]).not.toHaveAttribute("aria-label");
      expect(fieldsets[6]).toHaveAttribute("aria-label", "Whitespace fallback group");
      expect(fieldsets[6]?.querySelector("legend")).toBeNull();

      const axeRes = await axe.run(container);
      expect(axeRes.violations).toEqual([]);
    });

    it("enforces WCAG 2.2 AA (>= 4.5:1) luminance contrast across all semantic Light & Dark theme tokens", () => {
      type Rgb = readonly [number, number, number];
      const parseHsl = (raw: string): Rgb => {
        const parts = raw.trim().split(/\s+/);
        if (parts.length !== 3 || !parts[1]!.endsWith("%") || !parts[2]!.endsWith("%")) {
          throw new Error(`Invalid HSL token: ${raw}`);
        }
        const h = Number(parts[0]) / 360;
        const s = Number(parts[1]!.slice(0, -1)) / 100;
        const l = Number(parts[2]!.slice(0, -1)) / 100;
        if (!Number.isFinite(h) || !Number.isFinite(s) || !Number.isFinite(l)) {
          throw new Error(`Invalid HSL token: ${raw}`);
        }
        const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        const p = 2 * l - q;
        const hue2rgb = (tIn: number) => {
          let t = tIn;
          if (t < 0) t += 1;
          if (t > 1) t -= 1;
          if (t < 1 / 6) return p + (q - p) * 6 * t;
          if (t < 1 / 2) return q;
          if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
          return p;
        };
        return s === 0 ? [l, l, l] : [hue2rgb(h + 1 / 3), hue2rgb(h), hue2rgb(h - 1 / 3)];
      };
      const blend = (fg: Rgb, bg: Rgb, alpha: number): Rgb => [
        fg[0] * alpha + bg[0] * (1 - alpha),
        fg[1] * alpha + bg[1] * (1 - alpha),
        fg[2] * alpha + bg[2] * (1 - alpha),
      ];
      const relLum = (rgb: Rgb): number => {
        const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
        return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
      };
      const contrastRatio = (a: Rgb, b: Rgb): number => {
        const l1 = relLum(a);
        const l2 = relLum(b);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      };
      const extractBlockTokens = (css: string, selector: string): Map<string, string> => {
        const idx = css.indexOf(selector);
        expect(idx).toBeGreaterThan(-1);
        const openBrace = css.indexOf("{", idx);
        const closeBrace = css.indexOf("}", openBrace);
        const block = css.slice(openBrace + 1, closeBrace);
        const map = new Map<string, string>();
        for (const rawLine of block.split("\n")) {
          const line = rawLine.trim();
          if (!line.startsWith("--")) continue;
          const colon = line.indexOf(":");
          const semi = line.indexOf(";", colon);
          if (colon === -1 || semi === -1) continue;
          const name = line.slice(0, colon).trim();
          const val = line.slice(colon + 1, semi).trim();
          if (val) map.set(name, val);
        }
        return map;
      };

      const uiTheme = readFileSync(resolve(__dirname, "../styles/theme.css"), "utf8");
      const rootTheme = readFileSync(resolve(__dirname, "../../../../src/styles/theme.css"), "utf8");
      expect(uiTheme).toContain("--warning: 32 95% 29%;");
      expect(rootTheme).toContain("--warning: 32 95% 29%;");

      for (const polarity of [":root {", ".dark {"]) {
        const tokens = extractBlockTokens(uiTheme, polarity);
        const card = parseHsl(tokens.get("--card")!);
        const page = parseHsl(tokens.get("--background")!);

        for (const role of ["primary", "success", "warning", "destructive", "info"]) {
          const base = parseHsl(tokens.get(`--${role}`)!);
          const fg = parseHsl(tokens.get(`--${role}-foreground`)!);
          expect(contrastRatio(fg, base), `${polarity} solid ${role}`).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(base, blend(base, card, 0.1)), `${polarity} ${role}/10 card`).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(base, blend(base, page, 0.1)), `${polarity} ${role}/10 bg`).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(base, blend(base, card, 0.15)), `${polarity} ${role}/15 card`).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(base, blend(base, page, 0.15)), `${polarity} ${role}/15 bg`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
  });

  describe("NativeSelect (@abeta.dev/ui/native-select)", () => {
    it("wires label/description/error via useId, renders mobile h-11 sm:h-9, and passes axe", async () => {
      const onChange = vi.fn();
      const ref = React.createRef<HTMLSelectElement>();

      const { container } = render(
        <NativeSelect
          ref={ref}
          label="Billing currency"
          description="Used for invoice settlement."
          error="Please choose a currency."
          placeholder="Select currency..."
          defaultValue=""
          onChange={(e) => onChange(e.target.value)}
          options={[
            { value: "INR", label: "Indian Rupee (INR)" },
            { value: "USD", label: "US Dollar (USD)" },
          ]}
        />
      );

      const select = screen.getByLabelText("Billing currency") as HTMLSelectElement;
      expect(ref.current).toBe(select);
      expect(select.className).toContain("h-11");
      expect(select.className).toContain("sm:h-9");
      expect(select).toHaveAttribute("aria-invalid", "true");
      expect(select.getAttribute("aria-describedby")).toContain("-description");
      expect(select.getAttribute("aria-describedby")).toContain("-error");
      expect(screen.getByRole("alert")).toHaveTextContent("Please choose a currency.");

      fireEvent.change(select, { target: { value: "INR" } });
      expect(onChange).toHaveBeenCalledWith("INR");

      const axeRes = await axe.run(container);
      expect(axeRes.violations).toEqual([]);
    });

    it("does not treat aria-invalid='false' as invalid and preserves non-false tokens", () => {
      render(
        <div>
          <NativeSelect
            label="Valid country"
            aria-invalid="false"
            options={[{ value: "IN", label: "India" }]}
          />
          <NativeSelect
            label="Grammar check"
            aria-invalid="grammar"
            options={[{ value: "IN", label: "India" }]}
          />
        </div>
      );

      const validSelect = screen.getByLabelText("Valid country");
      expect(validSelect).not.toHaveAttribute("aria-invalid");
      expect(validSelect.className).not.toContain("border-destructive");

      const grammarSelect = screen.getByLabelText("Grammar check");
      expect(grammarSelect).toHaveAttribute("aria-invalid", "grammar");
      expect(grammarSelect.className).toContain("border-destructive");
    });

    it("defaults uncontrolled placeholder selects to empty value and hides chevron for multiple select", () => {
      const { container } = render(
        <div>
          <NativeSelect
            label="Uncontrolled placeholder"
            placeholder="Pick one..."
            options={[
              { value: "a", label: "Alpha" },
              { value: "b", label: "Beta" },
            ]}
          />
          <NativeSelect
            label="Multi select"
            multiple
            options={[
              { value: "x", label: "X" },
              { value: "y", label: "Y" },
            ]}
          />
        </div>
      );

      const single = screen.getByLabelText("Uncontrolled placeholder") as HTMLSelectElement;
      expect(single.value).toBe("");

      const multi = screen.getByLabelText("Multi select") as HTMLSelectElement;
      expect(multi.multiple).toBe(true);
      expect(multi.className).not.toContain("h-11");
      expect(container.querySelectorAll("svg")).toHaveLength(1);
    });
  });

  describe("CountdownUndoToast (@abeta.dev/ui/countdown-undo-toast)", () => {
    it("counts down, pauses on hover/focus, fires onCommit/onExpire once, and cancels on Undo", async () => {
      vi.useFakeTimers();
      const onUndo = vi.fn();
      const onCommit = vi.fn();
      const onExpire = vi.fn();

      const { rerender } = render(
        <CountdownUndoToast
          open={true}
          message="Draft deleted"
          description="You can restore it before the timer completes."
          durationMs={2000}
          tickIntervalMs={100}
          onUndo={onUndo}
          onCommit={onCommit}
          onExpire={onExpire}
          labels={{
            undo: "Restore",
            paused: "Holding",
            progressLabel: "Restore countdown",
          }}
        />
      );

      const statusRegion = screen.getByRole("status");
      expect(statusRegion).toHaveAttribute("aria-live", "polite");
      expect(statusRegion).not.toHaveAttribute("aria-atomic");
      const progressbar = screen.getByRole("progressbar", { name: "Restore countdown" });
      expect(progressbar).toBeInTheDocument();
      // Progressbar must NOT live inside role="status" (prevents 20Hz screen-reader spam)
      expect(statusRegion.contains(progressbar)).toBe(false);

      const toast = statusRegion.closest('[data-slot="countdown-undo-toast"]') as HTMLElement;
      expect(toast).toBeInTheDocument();
      const timerBadge = toast.querySelector('[data-slot="countdown-undo-timer"]');
      expect(timerBadge).toHaveAttribute("aria-hidden", "true");

      // Advance 1000ms -> still running
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(onCommit).not.toHaveBeenCalled();

      // Hover pauses timer
      fireEvent.mouseEnter(toast);
      expect(toast).toHaveAttribute("data-paused", "true");
      expect(toast.textContent).toContain("Holding");
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(onCommit).not.toHaveBeenCalled();

      // Resume -> finishes and invokes onCommit + onExpire once
      fireEvent.mouseLeave(toast);
      act(() => {
        vi.advanceTimersByTime(1200);
      });
      expect(onCommit).toHaveBeenCalledTimes(1);
      expect(onExpire).toHaveBeenCalledTimes(1);

      // Re-open and click Undo -> cancels commit/expire
      onCommit.mockClear();
      onExpire.mockClear();
      rerender(
        <CountdownUndoToast
          open={false}
          message="Draft deleted"
          durationMs={2000}
          onUndo={onUndo}
          onCommit={onCommit}
          onExpire={onExpire}
        />
      );
      rerender(
        <CountdownUndoToast
          open={true}
          message="Draft deleted"
          durationMs={2000}
          tickIntervalMs={100}
          onUndo={onUndo}
          onCommit={onCommit}
          onExpire={onExpire}
        />
      );

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      expect(onUndo).toHaveBeenCalledTimes(1);
      // cancel() must clear active interval immediately (zero timer leak)
      expect(vi.getTimerCount()).toBe(0);
      act(() => {
        vi.advanceTimersByTime(3000);
      });
      expect(onCommit).not.toHaveBeenCalled();
      expect(onExpire).not.toHaveBeenCalled();
    });

    it("guards NaN durations, supports Escape dismiss, resets without 0s flash, and unpauses when pause props flip false", () => {
      vi.useFakeTimers();
      const onUndo = vi.fn();
      const onDismiss = vi.fn();
      const onCommit = vi.fn();

      const { rerender } = render(
        <CountdownUndoToast
          open={true}
          message="Archived"
          durationMs={Number.NaN}
          tickIntervalMs={Number.NaN}
          onUndo={onUndo}
          onDismiss={onDismiss}
          onCommit={onCommit}
          pauseOnHover={true}
        />
      );

      // NaN falls back cleanly to 5000ms -> "5s", never "NaNs"
      const timerEl = document.querySelector('[data-slot="countdown-undo-timer"]') as HTMLElement;
      expect(timerEl.textContent).toBe("5s");

      // Hovering pauses, flipping pauseOnHover to false immediately clears paused state
      const toastEl = document.querySelector('[data-slot="countdown-undo-toast"]') as HTMLElement;
      fireEvent.mouseEnter(toastEl);
      expect(toastEl).toHaveAttribute("data-paused", "true");
      rerender(
        <CountdownUndoToast
          open={true}
          message="Archived"
          durationMs={1000}
          tickIntervalMs={50}
          onUndo={onUndo}
          onDismiss={onDismiss}
          onCommit={onCommit}
          pauseOnHover={false}
        />
      );
      expect(toastEl).toHaveAttribute("data-paused", "false");

      // Escape triggers onDismiss and clears active interval
      fireEvent.keyDown(document, { key: "Escape" });
      expect(onDismiss).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);

      // Expire then reopen -> must show full 2s immediately without 0s flash
      rerender(
        <CountdownUndoToast
          open={false}
          message="Archived"
          durationMs={2000}
          onUndo={onUndo}
          onCommit={onCommit}
        />
      );
      rerender(
        <CountdownUndoToast
          open={true}
          message="Archived"
          durationMs={2000}
          tickIntervalMs={50}
          onUndo={onUndo}
          onCommit={onCommit}
        />
      );
      expect(document.querySelector('[data-slot="countdown-undo-timer"]')?.textContent).toBe("2s");
    });

    it("passes axe-core WCAG 2.2 AA audit", async () => {
      const { container } = render(
        <CountdownUndoToast
          open={true}
          message="Item archived"
          onUndo={() => {}}
          onDismiss={() => {}}
        />
      );
      const axeRes = await axe.run(container);
      expect(axeRes.violations).toEqual([]);
    });

    it("safely runs parent state updates inside onCommit/onExpire under React.StrictMode without render-phase warnings", () => {
      vi.useFakeTimers();
      const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      function StrictParent() {
        const [open, setOpen] = React.useState(true);
        const [committedCount, setCommittedCount] = React.useState(0);
        const [expiredCount, setExpiredCount] = React.useState(0);

        return (
          <div>
            <span data-testid="strict-counts">{`${committedCount}:${expiredCount}`}</span>
            <CountdownUndoToast
              open={open}
              message="Archived"
              durationMs={400}
              tickIntervalMs={50}
              onUndo={() => setOpen(false)}
              onCommit={() => {
                setCommittedCount((c) => c + 1);
                setOpen(false);
              }}
              onExpire={() => setExpiredCount((c) => c + 1)}
            />
          </div>
        );
      }

      try {
        render(
          <React.StrictMode>
            <StrictParent />
          </React.StrictMode>
        );

        act(() => {
          vi.advanceTimersByTime(600);
        });

        expect(screen.getByTestId("strict-counts")).toHaveTextContent("1:1");
        expect(screen.queryByRole("status")).not.toBeInTheDocument();
        expect(consoleErrorSpy).not.toHaveBeenCalled();
      } finally {
        consoleErrorSpy.mockRestore();
      }
    });
  });

  describe("WCAG 2.2 Forced-Colors focus outlines across interactive leaves", () => {
    it("uses focus-visible:outline-2 focus-visible:outline-transparent instead of bare outline-none on core interactive leaves", () => {
      const { container } = render(
        <div>
          <Button>Save</Button>
          <Badge tabIndex={0}>Beta</Badge>
          <Chip selected onSelectedChange={() => {}}>
            Filter
          </Chip>
          <Chip onSelectedChange={() => {}} onRemove={() => {}} removeLabel="Remove tag">
            Tag
          </Chip>
          <Switch aria-label="Dark mode" />
          <InfoTip content="Help" ariaLabel="Forced colors tip" />
          <Input aria-label="Email" />
          <Input aria-label="Price" unitPrefix="₹" />
          <Textarea aria-label="Notes" />
          <AccessibleTabBar
            ariaLabel="Views"
            value="a"
            onValueChange={() => {}}
            tabs={[{ value: "a", label: "Tab A" }]}
          />
          <RangeSlider aria-label="Budget" stops={[0, 100, 500]} defaultValue={[0, 500]} />
        </div>
      );

      const focusables = [
        screen.getByRole("button", { name: "Save" }),
        screen.getByText("Beta"),
        screen.getByRole("button", { name: "Filter" }),
        screen.getByRole("button", { name: "Tag" }),
        screen.getByRole("button", { name: "Remove tag" }),
        screen.getByRole("switch", { name: "Dark mode" }),
        screen.getByRole("button", { name: "Forced colors tip" }),
        screen.getByRole("textbox", { name: "Email" }),
        screen.getByRole("textbox", { name: "Price" }),
        screen.getByRole("textbox", { name: "Notes" }),
        screen.getByRole("tab", { name: "Tab A" }),
      ];

      for (const el of focusables) {
        const cls = el.className;
        expect(cls).toContain("focus-visible:outline-2");
        expect(cls).toContain("focus-visible:outline-transparent");
        expect(cls).not.toMatch(/(?:^|\s)(?:focus-visible:|focus:)?outline-none(?:\s|$)/);
      }

      // Badge uses focus-visible:ring-2 (never bare focus:ring-2)
      const badgeEl = screen.getByText("Beta");
      expect(badgeEl.className).toContain("focus-visible:ring-2");
      expect(badgeEl.className).not.toMatch(/(?:^|\s)focus:ring-2(?:\s|$)/);

      // RangeSlider keeps outline-none on transparent full-width inputs (avoiding double track outline)
      // while applying forced-colors transparent outline + offset strictly on visible thumb indicators
      for (const slider of screen.getAllByRole("slider")) {
        expect(slider.className).toContain("outline-none");
        expect(slider.className).not.toContain("focus-visible:outline-2");
      }

      const minThumb = container.querySelector('[data-slot="range-slider-thumb-min"]');
      const maxThumb = container.querySelector('[data-slot="range-slider-thumb-max"]');
      expect(minThumb?.className).toContain("peer-focus-visible/min:outline-2");
      expect(minThumb?.className).toContain("peer-focus-visible/min:outline-transparent");
      expect(minThumb?.className).toContain("peer-focus-visible/min:outline-offset-2");
      expect(maxThumb?.className).toContain("peer-focus-visible/max:outline-2");
      expect(maxThumb?.className).toContain("peer-focus-visible/max:outline-transparent");
      expect(maxThumb?.className).toContain("peer-focus-visible/max:outline-offset-2");
    });
  });
});
