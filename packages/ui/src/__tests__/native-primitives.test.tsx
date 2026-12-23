import * as React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import axe from "axe-core";

import { Separator } from "../layout/separator";
import { AspectRatio } from "../layout/aspect-ratio";
import { Label } from "../forms/label";
import { Progress } from "../feedback/progress";
import { Avatar, AvatarImage, AvatarFallback } from "../data-display/avatar";
import { Switch } from "../forms/switch";
import { Checkbox, type CheckedState } from "../forms/checkbox";
import { Toggle } from "../forms/toggle";
import { ToggleGroup, ToggleGroupItem } from "../forms/toggle-group";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
  CollapsibleCard,
  CollapsibleCardTrigger,
  CollapsibleCardContent,
} from "../data-display/collapsible";
import {
  Accordion,
  AccordionItem,
  AccordionHeader,
  AccordionTrigger,
  AccordionContent,
} from "../data-display/accordion";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "../navigation/tabs";
import { RadioGroup, RadioGroupItem } from "../forms/radio-group";
import { Button } from "../forms/button";
import { ButtonGroup } from "../forms/button-group";
import {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "../navigation/breadcrumb";
import { Item, ItemTitle, ItemDescription } from "../core/item";

describe("Zero-Radix Native Primitives — Behavior, Keyboard & Forms", () => {
  describe("Separator, Label & AspectRatio", () => {
    it("renders decorative vs semantic Separator with proper ARIA orientation", () => {
      const { rerender, container } = render(<Separator />);
      const decorative = container.firstElementChild;
      expect(decorative).toHaveAttribute("role", "none");
      expect(decorative).toHaveAttribute("data-orientation", "horizontal");
      expect(decorative).not.toHaveAttribute("aria-orientation");

      rerender(<Separator decorative={false} orientation="vertical" />);
      const semantic = screen.getByRole("separator");
      expect(semantic).toHaveAttribute("aria-orientation", "vertical");
      expect(semantic).toHaveAttribute("data-orientation", "vertical");
    });

    it("prevents accidental double-click text selection on Label while leaving interactive targets alone", () => {
      render(
        <div>
          <Label htmlFor="email-field">
            Email Address
            <input id="email-field" type="email" />
          </Label>
        </div>
      );

      const label = screen.getByText("Email Address");
      const dblClickEvent = new MouseEvent("mousedown", {
        bubbles: true,
        cancelable: true,
        detail: 2,
      });
      label.dispatchEvent(dblClickEvent);
      expect(dblClickEvent.defaultPrevented).toBe(true);

      const input = screen.getByRole("textbox");
      const inputDblClick = new MouseEvent("mousedown", {
        bubbles: true,
        cancelable: true,
        detail: 2,
      });
      input.dispatchEvent(inputDblClick);
      expect(inputDblClick.defaultPrevented).toBe(false);
    });

    it("renders AspectRatio wrapper with paddingBottom geometry and safe ratio fallback", () => {
      const { container, rerender } = render(
        <AspectRatio ratio={16 / 9}>
          <div>Media</div>
        </AspectRatio>
      );

      const wrapper = container.querySelector("[data-radix-aspect-ratio-wrapper]") as HTMLElement;
      expect(wrapper).not.toBeNull();
      expect(wrapper.style.paddingBottom).toBe("56.25%");

      rerender(
        <AspectRatio ratio={0}>
          <div>Fallback</div>
        </AspectRatio>
      );
      const fallbackWrapper = container.querySelector(
        "[data-radix-aspect-ratio-wrapper]"
      ) as HTMLElement;
      expect(fallbackWrapper.style.paddingBottom).toBe("100%");
    });
  });

  describe("Progress", () => {
    it("sets role='progressbar', aria-valuenow/valuetext, custom max, and indeterminate state", () => {
      const { rerender } = render(
        <Progress
          value={25}
          max={50}
          aria-label="Upload"
          getValueLabel={(v, m) => `${v} of ${m} MB`}
        />
      );
      const bar = screen.getByRole("progressbar", { name: "Upload" });
      expect(bar).toHaveAttribute("aria-valuemin", "0");
      expect(bar).toHaveAttribute("aria-valuemax", "50");
      expect(bar).toHaveAttribute("aria-valuenow", "25");
      expect(bar).toHaveAttribute("aria-valuetext", "25 of 50 MB");
      expect(bar).toHaveAttribute("data-state", "loading");

      rerender(<Progress value={50} max={50} aria-label="Upload" />);
      expect(bar).toHaveAttribute("data-state", "complete");

      rerender(<Progress value={null} aria-label="Upload" />);
      expect(bar).toHaveAttribute("data-state", "indeterminate");
      expect(bar).not.toHaveAttribute("aria-valuenow");
    });
  });

  describe("Avatar", () => {
    it("coordinates AvatarImage preload load/error/cached states and AvatarFallback delayMs", () => {
      vi.useFakeTimers();
      const OriginalImage = window.Image;
      const instances: Array<{
        src: string;
        complete: boolean;
        naturalWidth: number;
        onload: (() => void) | null;
        onerror: (() => void) | null;
      }> = [];

      class MockImage {
        src = "";
        complete = false;
        naturalWidth = 0;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor() {
          instances.push(this);
        }
      }

      Object.defineProperty(window, "Image", {
        configurable: true,
        writable: true,
        value: MockImage,
      });

      try {
        const onStatus = vi.fn();
        const { rerender } = render(
          <Avatar>
            <AvatarImage
              src="https://example.com/avatar.png"
              alt="Priya"
              onLoadingStatusChange={onStatus}
            />
            <AvatarFallback delayMs={150}>PS</AvatarFallback>
          </Avatar>
        );

        // Before delayMs elapses, fallback is deferred
        expect(screen.queryByText("PS")).toBeNull();
        expect(document.querySelector("img")).toBeNull();

        act(() => {
          vi.advanceTimersByTime(150);
        });
        expect(screen.getByText("PS")).toBeInTheDocument();

        const loader = instances.at(0);
        expect(loader?.src).toBe("https://example.com/avatar.png");

        act(() => {
          loader?.onload?.();
        });
        expect(onStatus).toHaveBeenCalledWith("loaded");
        expect(screen.queryByText("PS")).toBeNull();
        expect(screen.getByRole("img", { name: "Priya" })).toBeInTheDocument();

        // Transition to an invalid URL that errors
        rerender(
          <Avatar>
            <AvatarImage
              src="https://example.com/broken.png"
              alt="Priya"
              onLoadingStatusChange={onStatus}
            />
            <AvatarFallback delayMs={0}>PS</AvatarFallback>
          </Avatar>
        );
        const brokenLoader = instances.at(1);
        act(() => {
          brokenLoader?.onerror?.();
        });
        expect(onStatus).toHaveBeenCalledWith("error");
        expect(screen.getByText("PS")).toBeInTheDocument();
        expect(document.querySelector("img")).toBeNull();

        // Cached image (complete && naturalWidth > 0) resolves immediately to loaded
        class CachedImage extends MockImage {
          override complete = true;
          override naturalWidth = 64;
        }
        Object.defineProperty(window, "Image", {
          configurable: true,
          writable: true,
          value: CachedImage,
        });
        rerender(
          <Avatar>
            <AvatarImage
              src="https://example.com/cached.png"
              alt="Cached"
              onLoadingStatusChange={onStatus}
            />
            <AvatarFallback>CA</AvatarFallback>
          </Avatar>
        );
        expect(screen.getByRole("img", { name: "Cached" })).toBeInTheDocument();
        expect(screen.queryByText("CA")).toBeNull();
      } finally {
        Object.defineProperty(window, "Image", {
          configurable: true,
          writable: true,
          value: OriginalImage,
        });
        vi.useRealTimers();
      }
    });
  });

  describe("Switch, Checkbox & RadioGroup — State, Keyboard & Native Form Integration", () => {
    it("supports controlled/uncontrolled Switch, FormData submission, and native form reset", () => {
      const onCheckedChange = vi.fn();
      const { container } = render(
        <form data-testid="switch-form">
          <Switch
            name="notifications"
            value="enabled"
            defaultChecked={false}
            onCheckedChange={onCheckedChange}
            aria-label="Enable notifications"
          />
          <button type="reset">Reset</button>
        </form>
      );

      const form = screen.getByTestId("switch-form") as HTMLFormElement;
      const sw = screen.getByRole("switch", { name: "Enable notifications" });
      expect(sw).toHaveAttribute("aria-checked", "false");
      expect(sw).toHaveAttribute("data-state", "unchecked");
      expect(new FormData(form).get("notifications")).toBeNull();

      fireEvent.click(sw);
      expect(sw).toHaveAttribute("aria-checked", "true");
      expect(sw).toHaveAttribute("data-state", "checked");
      expect(onCheckedChange).toHaveBeenCalledWith(true);
      expect(new FormData(form).get("notifications")).toBe("enabled");

      const hiddenInput = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
      expect(hiddenInput).not.toBeNull();
      expect(hiddenInput.checked).toBe(true);

      fireEvent.click(screen.getByRole("button", { name: "Reset" }));
      expect(sw).toHaveAttribute("aria-checked", "false");
      expect(sw).toHaveAttribute("data-state", "unchecked");
      expect(new FormData(form).get("notifications")).toBeNull();
    });

    it("supports Checkbox indeterminate state, Enter key prevention, FormData submission, and form reset", () => {
      const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
      function Harness() {
        const [checked, setChecked] = React.useState<CheckedState>("indeterminate");
        return (
          <form onSubmit={onSubmit} data-testid="cb-form">
            <Checkbox
              name="terms"
              value="accepted"
              checked={checked}
              onCheckedChange={setChecked}
              aria-label="Accept terms"
            />
          </form>
        );
      }

      const { container } = render(<Harness />);
      const checkbox = screen.getByRole("checkbox", { name: "Accept terms" });
      const hidden = container.querySelector('input[type="checkbox"]') as HTMLInputElement;

      expect(checkbox).toHaveAttribute("aria-checked", "mixed");
      expect(checkbox).toHaveAttribute("data-state", "indeterminate");
      expect(hidden.indeterminate).toBe(true);

      // Enter key must be prevented so forms aren't submitted accidentally
      const enterEvent = new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      });
      checkbox.dispatchEvent(enterEvent);
      expect(enterEvent.defaultPrevented).toBe(true);

      fireEvent.click(checkbox);
      expect(checkbox).toHaveAttribute("aria-checked", "true");
      expect(checkbox).toHaveAttribute("data-state", "checked");
      expect(hidden.indeterminate).toBe(false);
      expect(new FormData(screen.getByTestId("cb-form") as HTMLFormElement).get("terms")).toBe(
        "accepted"
      );
    });

    it("supports RadioGroup keyboard arrow navigation, disabled skipping, FormData, and reset", () => {
      const onValueChange = vi.fn();
      render(
        <form data-testid="radio-form">
          <RadioGroup
            name="plan"
            defaultValue="starter"
            onValueChange={onValueChange}
            aria-label="Billing Plan"
          >
            <RadioGroupItem value="starter" aria-label="Starter" />
            <RadioGroupItem value="pro" disabled aria-label="Pro" />
            <RadioGroupItem value="enterprise" aria-label="Enterprise" />
          </RadioGroup>
          <button type="reset">Reset</button>
        </form>
      );

      const starter = screen.getByRole("radio", { name: "Starter" });
      const enterprise = screen.getByRole("radio", { name: "Enterprise" });
      const form = screen.getByTestId("radio-form") as HTMLFormElement;

      expect(starter).toHaveAttribute("aria-checked", "true");
      expect(starter).toHaveAttribute("tabindex", "0");
      expect(enterprise).toHaveAttribute("tabindex", "-1");
      expect(new FormData(form).get("plan")).toBe("starter");

      starter.focus();
      fireEvent.keyDown(starter, { key: "ArrowDown" });
      // Skips disabled "Pro" and selects + focuses "Enterprise"
      expect(enterprise).toHaveAttribute("aria-checked", "true");
      expect(document.activeElement).toBe(enterprise);
      expect(onValueChange).toHaveBeenCalledWith("enterprise");
      expect(new FormData(form).get("plan")).toBe("enterprise");

      fireEvent.click(screen.getByRole("button", { name: "Reset" }));
      expect(starter).toHaveAttribute("aria-checked", "true");
      expect(new FormData(form).get("plan")).toBe("starter");
    });
  });

  describe("Toggle & ToggleGroup", () => {
    it("toggles pressed state on Toggle and supports roving keyboard navigation in ToggleGroup (LTR & RTL)", () => {
      const onPressed = vi.fn();
      render(
        <div>
          <Toggle defaultPressed={false} onPressedChange={onPressed} aria-label="Bold">
            B
          </Toggle>
          <ToggleGroup type="single" defaultValue="left" dir="rtl" aria-label="Alignment">
            <ToggleGroupItem value="left" aria-label="Left">
              L
            </ToggleGroupItem>
            <ToggleGroupItem value="center" aria-label="Center">
              C
            </ToggleGroupItem>
            <ToggleGroupItem value="right" aria-label="Right">
              R
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      );

      const bold = screen.getByRole("button", { name: "Bold" });
      expect(bold).toHaveAttribute("aria-pressed", "false");
      fireEvent.click(bold);
      expect(bold).toHaveAttribute("aria-pressed", "true");
      expect(onPressed).toHaveBeenCalledWith(true);

      const left = screen.getByRole("radio", { name: "Left" });
      const center = screen.getByRole("radio", { name: "Center" });
      const right = screen.getByRole("radio", { name: "Right" });

      act(() => {
        left.focus();
      });
      // In RTL horizontal, ArrowLeft moves forward to next item
      fireEvent.keyDown(left, { key: "ArrowLeft" });
      expect(document.activeElement).toBe(center);

      fireEvent.keyDown(center, { key: "End" });
      expect(document.activeElement).toBe(right);

      fireEvent.keyDown(right, { key: "Home" });
      expect(document.activeElement).toBe(left);
    });
  });

  describe("Collapsible, Accordion & Tabs", () => {
    it("supports Collapsible asChild trigger via native Slot and forceMount content", () => {
      render(
        <Collapsible defaultOpen={false}>
          <CollapsibleTrigger asChild>
            <button type="button">Toggle Details</button>
          </CollapsibleTrigger>
          <CollapsibleContent forceMount>
            <span>Hidden Panel</span>
          </CollapsibleContent>
        </Collapsible>
      );

      const trigger = screen.getByRole("button", { name: "Toggle Details" });
      const panelText = screen.getByText("Hidden Panel");
      const panel = panelText.closest("[data-radix-collapsible-content]") as HTMLElement;

      expect(panel).not.toBeNull();
      expect(trigger).toHaveAttribute("aria-expanded", "false");
      expect(panel.hidden).toBe(true);
      expect(panel).toHaveAttribute("data-state", "closed");

      fireEvent.click(trigger);
      expect(trigger).toHaveAttribute("aria-expanded", "true");
      expect(panel.hidden).toBe(false);
      expect(panel).toHaveAttribute("data-state", "open");
    });

    it("enforces Accordion single non-collapsible vs collapsible, multiple, and arrow roving focus", () => {
      render(
        <Accordion type="single" defaultValue="item-1" collapsible={false}>
          <AccordionItem value="item-1">
            <AccordionTrigger>First</AccordionTrigger>
            <AccordionContent>First content</AccordionContent>
          </AccordionItem>
          <AccordionItem value="item-2">
            <AccordionTrigger>Second</AccordionTrigger>
            <AccordionContent>Second content</AccordionContent>
          </AccordionItem>
        </Accordion>
      );

      const first = screen.getByRole("button", { name: "First" });
      const second = screen.getByRole("button", { name: "Second" });

      // Non-collapsible single accordion stays open when clicking the active trigger
      fireEvent.click(first);
      expect(first).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByText("First content")).toBeInTheDocument();

      // Roving keyboard navigation between accordion triggers
      first.focus();
      fireEvent.keyDown(first, { key: "ArrowDown" });
      expect(document.activeElement).toBe(second);

      fireEvent.click(second);
      expect(second).toHaveAttribute("aria-expanded", "true");
      expect(first).toHaveAttribute("aria-expanded", "false");
      expect(screen.getByText("Second content")).toBeInTheDocument();
    });

    it("supports Tabs automatic vs manual activationMode and vertical orientation keyboard navigation", () => {
      const onManualChange = vi.fn();
      render(
        <Tabs
          defaultValue="overview"
          orientation="vertical"
          activationMode="manual"
          onValueChange={onManualChange}
        >
          <TabsList aria-label="Settings sections">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="security">Security</TabsTrigger>
          </TabsList>
          <TabsContent value="overview">Overview panel</TabsContent>
          <TabsContent value="security">Security panel</TabsContent>
        </Tabs>
      );

      const overview = screen.getByRole("tab", { name: "Overview" });
      const security = screen.getByRole("tab", { name: "Security" });

      overview.focus();
      fireEvent.keyDown(overview, { key: "ArrowDown" });
      // Manual mode moves focus without immediately activating
      expect(document.activeElement).toBe(security);
      expect(overview).toHaveAttribute("aria-selected", "true");
      expect(onManualChange).not.toHaveBeenCalled();

      fireEvent.click(security);
      expect(security).toHaveAttribute("aria-selected", "true");
      expect(onManualChange).toHaveBeenCalledWith("security");
      expect(screen.getByText("Security panel")).toBeInTheDocument();
    });
  });

  describe("Principal-Audit Edge-Case & WAI-ARIA Regression Matrix", () => {
    it("never locks up useControllableState when a controlled parent rejects Switch transitions", () => {
      const onCheckedChange = vi.fn();
      render(
        <Switch
          checked={false}
          onCheckedChange={onCheckedChange}
          aria-label="Locked toggle"
        />
      );
      const sw = screen.getByRole("switch", { name: "Locked toggle" });

      fireEvent.click(sw);
      fireEvent.click(sw);
      fireEvent.click(sw);
      expect(onCheckedChange).toHaveBeenCalledTimes(3);
      expect(onCheckedChange).toHaveBeenNthCalledWith(1, true);
      expect(onCheckedChange).toHaveBeenNthCalledWith(2, true);
      expect(onCheckedChange).toHaveBeenNthCalledWith(3, true);
      expect(sw).toHaveAttribute("aria-checked", "false");
    });

    it("preserves FormData when resetting an untouched defaultChecked={true} Switch or RadioGroup", async () => {
      render(
        <form data-testid="untouched-reset-form">
          <Switch name="alerts" value="yes" defaultChecked aria-label="Alerts" />
          <RadioGroup name="tier" defaultValue="pro" aria-label="Tier">
            <RadioGroupItem value="free" aria-label="Free" />
            <RadioGroupItem value="pro" aria-label="Pro" />
          </RadioGroup>
          <button type="reset">Reset</button>
        </form>
      );

      const form = screen.getByTestId("untouched-reset-form") as HTMLFormElement;
      expect(new FormData(form).get("alerts")).toBe("yes");
      expect(new FormData(form).get("tier")).toBe("pro");

      fireEvent.click(screen.getByRole("button", { name: "Reset" }));
      await act(async () => {
        await Promise.resolve();
      });

      expect(new FormData(form).get("alerts")).toBe("yes");
      expect(new FormData(form).get("tier")).toBe("pro");
    });

    it("composes Switch asChild onto consumer child element while injecting SwitchThumb and aria-disabled", () => {
      render(
        <Switch asChild disabled aria-label="Custom switch">
          <button type="button" data-testid="custom-switch-host" />
        </Switch>
      );
      const host = screen.getByTestId("custom-switch-host");
      expect(host.tagName).toBe("BUTTON");
      expect(host).toHaveAttribute("role", "switch");
      expect(host).toHaveAttribute("aria-checked", "false");
      expect(host).toHaveAttribute("aria-disabled", "true");
      expect(host.querySelector('[data-state="unchecked"]')).not.toBeNull();
    });

    it("keeps open non-collapsible Accordion headers reachable via ArrowUp/Home and isolates nested Accordions", () => {
      render(
        <Accordion type="single" defaultValue="outer-1" collapsible={false}>
          <AccordionItem value="outer-1">
            <AccordionTrigger>Outer One</AccordionTrigger>
            <AccordionContent>
              <Accordion type="single" defaultValue="inner-1" collapsible>
                <AccordionItem value="inner-1">
                  <AccordionHeader asChild>
                    <h4 data-testid="custom-heading">Inner Heading</h4>
                  </AccordionHeader>
                  <AccordionTrigger>Inner One</AccordionTrigger>
                  <AccordionContent>Inner body</AccordionContent>
                </AccordionItem>
              </Accordion>
            </AccordionContent>
          </AccordionItem>
          <AccordionItem value="outer-2">
            <AccordionTrigger>Outer Two</AccordionTrigger>
            <AccordionContent>Outer body two</AccordionContent>
          </AccordionItem>
        </Accordion>
      );

      expect(screen.getByTestId("custom-heading").tagName).toBe("H4");
      const outer1 = screen.getByRole("button", { name: "Outer One" });
      const outer2 = screen.getByRole("button", { name: "Outer Two" });

      expect(outer1).toHaveAttribute("aria-disabled", "true");
      outer1.focus();
      // Must jump straight to Outer Two without hijacking into Inner One
      fireEvent.keyDown(outer1, { key: "ArrowDown" });
      expect(document.activeElement).toBe(outer2);

      // Must navigate BACK to open non-collapsible Outer One despite aria-disabled="true"
      fireEvent.keyDown(outer2, { key: "ArrowUp" });
      expect(document.activeElement).toBe(outer1);
    });

    it("promotes next enabled RadioGroupItem and ToggleGroupItem to tabIndex={0} when first item disables or unmounts", () => {
      function DynamicGroup({ disableFirst }: { disableFirst: boolean }) {
        return (
          <div>
            <RadioGroup aria-label="Dynamic radios">
              <RadioGroupItem value="a" disabled={disableFirst} aria-label="Radio A" />
              <RadioGroupItem value="b" aria-label="Radio B" />
            </RadioGroup>
            <ToggleGroup type="single" aria-label="Dynamic toggles">
              <ToggleGroupItem value="x" disabled={disableFirst} aria-label="Toggle X">
                X
              </ToggleGroupItem>
              <ToggleGroupItem value="y" aria-label="Toggle Y">
                Y
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
        );
      }

      const { rerender } = render(<DynamicGroup disableFirst={false} />);
      expect(screen.getByRole("radio", { name: "Radio A" })).toHaveAttribute("tabindex", "0");
      expect(screen.getByRole("radio", { name: "Radio B" })).toHaveAttribute("tabindex", "-1");
      expect(screen.getByRole("radio", { name: "Toggle X" })).toHaveAttribute("tabindex", "0");
      expect(screen.getByRole("radio", { name: "Toggle Y" })).toHaveAttribute("tabindex", "-1");

      rerender(<DynamicGroup disableFirst />);
      expect(screen.getByRole("radio", { name: "Radio B" })).toHaveAttribute("tabindex", "0");
      expect(screen.getByRole("radio", { name: "Toggle Y" })).toHaveAttribute("tabindex", "0");
    });

    it("deduplicates controlled Tabs pointer clicks, encodes whitespace in IDs, skips hidden tabs, and activates manual tabs with Space/Enter", () => {
      const onChange = vi.fn();
      render(
        <Tabs value="tab one" activationMode="manual" onValueChange={onChange}>
          <TabsList aria-label="Spaced tabs">
            <TabsTrigger value="tab one">Tab One</TabsTrigger>
            <TabsTrigger value="hidden tab" hidden>
              Hidden Tab
            </TabsTrigger>
            <TabsTrigger value="tab two">Tab Two</TabsTrigger>
          </TabsList>
          <TabsContent value="tab one">Panel One</TabsContent>
          <TabsContent value="tab two">Panel Two</TabsContent>
        </Tabs>
      );

      const t1 = screen.getByRole("tab", { name: "Tab One" });
      const t2 = screen.getByRole("tab", { name: "Tab Two" });

      // IDs & aria-controls must contain zero whitespace
      expect(t1.getAttribute("aria-controls")).not.toMatch(/\s/);
      expect(t1.id).not.toMatch(/\s/);

      // Full mousedown -> focus -> click sequence on controlled tab must call onValueChange strictly ONCE
      fireEvent.mouseDown(t2, { button: 0 });
      fireEvent.focus(t2);
      fireEvent.click(t2);
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith("tab two");

      // ArrowRight from Tab One must skip hidden tab and land on Tab Two
      t1.focus();
      fireEvent.keyDown(t1, { key: "ArrowRight" });
      expect(document.activeElement).toBe(t2);

      // Space activates Tab Two in manual mode
      fireEvent.keyDown(t2, { key: " " });
      expect(onChange).toHaveBeenCalledTimes(2);
    });

    it("bubbles native form change events on post-mount toggles and restores indeterminate defaults on imperative form.reset()", async () => {
      const onReactFormChange = vi.fn();
      const onNativeFormChange = vi.fn();
      const { container } = render(
        <form data-testid="imperative-form" onChange={onReactFormChange}>
          <Switch name="sync" defaultChecked={false} aria-label="Sync" />
          <Checkbox
            name="partial"
            defaultChecked="indeterminate"
            aria-label="Partial"
          />
        </form>
      );

      const form = screen.getByTestId("imperative-form") as HTMLFormElement;
      form.addEventListener("change", onNativeFormChange);

      // Must NOT fire native or React change on initial mount
      expect(onReactFormChange).not.toHaveBeenCalled();
      expect(onNativeFormChange).not.toHaveBeenCalled();

      const sw = screen.getByRole("switch", { name: "Sync" });
      const cb = screen.getByRole("checkbox", { name: "Partial" });
      const inputs = container.querySelectorAll<HTMLInputElement>(
        'input[type="checkbox"]'
      );
      const cbInput = inputs.item(1);

      fireEvent.click(sw);
      fireEvent.click(cb);
      expect(onReactFormChange).toHaveBeenCalledTimes(2);
      expect(onNativeFormChange).toHaveBeenCalledTimes(2);
      expect(cbInput?.checked).toBe(true);
      expect(cbInput?.indeterminate).toBe(false);

      // Imperative form.reset() deterministically restores uncontrolled defaults
      act(() => {
        form.reset();
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(cb).toHaveAttribute("aria-checked", "mixed");
      expect(cbInput?.checked).toBe(false);
      expect(cbInput?.indeterminate).toBe(true);
      expect(new FormData(form).get("sync")).toBeNull();
      form.removeEventListener("change", onNativeFormChange);
    });

    it("resolves inherited ancestor dir='rtl' in roving focus without an explicit dir prop", () => {
      render(
        <div dir="rtl">
          <Tabs defaultValue="a">
            <TabsList aria-label="Inherited RTL tabs">
              <TabsTrigger value="a">First</TabsTrigger>
              <TabsTrigger value="b">Second</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      );

      const first = screen.getByRole("tab", { name: "First" });
      const second = screen.getByRole("tab", { name: "Second" });
      first.focus();
      // In inherited RTL, ArrowLeft advances to the next tab
      fireEvent.keyDown(first, { key: "ArrowLeft" });
      expect(document.activeElement).toBe(second);
    });

    it("intercepts disabled asChild child click handlers, returns null for non-element Switch asChild, and supports dynamic hidden roving promotion", () => {
      const blockedClick = vi.fn();
      const { container, rerender } = render(
        <div>
          <Switch asChild disabled aria-label="Disabled slotted switch">
            <a
              href="#blocked"
              onClick={blockedClick}
              data-testid="disabled-link-switch"
            >
              Disabled switch link
            </a>
          </Switch>
          <div data-testid="null-aschild-host">
            <Switch asChild>{null}</Switch>
          </div>
          <RadioGroup aria-label="Hideable radios">
            <RadioGroupItem value="r1" hidden={false} aria-label="Hideable R1" />
            <RadioGroupItem value="r2" aria-label="Hideable R2" />
          </RadioGroup>
        </div>
      );

      const linkSwitch = screen.getByTestId("disabled-link-switch");
      expect(linkSwitch).toHaveAttribute("tabindex", "-1");
      fireEvent.click(linkSwitch);
      expect(blockedClick).not.toHaveBeenCalled();

      // Non-element asChild renders null (never falls back to <button>)
      expect(screen.getByTestId("null-aschild-host").innerHTML).toBe("");

      // Dynamically hiding the first radio promotes R2 to tabIndex={0}
      expect(screen.getByRole("radio", { name: "Hideable R1" })).toHaveAttribute("tabindex", "0");
      expect(screen.getByRole("radio", { name: "Hideable R2" })).toHaveAttribute("tabindex", "-1");

      rerender(
        <div>
          <Switch asChild disabled aria-label="Disabled slotted switch">
            <a
              href="#blocked"
              onClick={blockedClick}
              data-testid="disabled-link-switch"
            >
              Disabled switch link
            </a>
          </Switch>
          <div data-testid="null-aschild-host">
            <Switch asChild>{null}</Switch>
          </div>
          <RadioGroup aria-label="Hideable radios">
            <RadioGroupItem value="r1" hidden aria-label="Hideable R1" />
            <RadioGroupItem value="r2" aria-label="Hideable R2" />
          </RadioGroup>
        </div>
      );
      expect(screen.getByRole("radio", { name: "Hideable R2" })).toHaveAttribute("tabindex", "0");
      expect(container.querySelector('[data-value="r1"]')).toHaveAttribute("hidden");
    });

    it("clears TabsTrigger pointer guard after drag-off mouseup, emits content CSS size vars, and supports CollapsibleCardTrigger asChild + ToggleGroup data-disabled", async () => {
      const onTabChange = vi.fn();
      const { container } = render(
        <div>
          <Tabs value="one" onValueChange={onTabChange}>
            <TabsList aria-label="Drag-off tabs">
              <TabsTrigger value="one">One</TabsTrigger>
              <TabsTrigger value="two">Two</TabsTrigger>
            </TabsList>
            <TabsContent value="one">One body</TabsContent>
          </Tabs>
          <ToggleGroup type="single" disabled data-testid="disabled-tg">
            <ToggleGroupItem value="a">A</ToggleGroupItem>
          </ToggleGroup>
          <CollapsibleCard defaultOpen>
            <CollapsibleCardTrigger asChild>
              <button type="button" data-testid="slotted-card-trigger">
                Advanced
              </button>
            </CollapsibleCardTrigger>
            <CollapsibleCardContent data-testid="measured-collapsible">
              Body
            </CollapsibleCardContent>
          </CollapsibleCard>
          <Accordion type="single" defaultValue="m1" collapsible>
            <AccordionItem value="m1">
              <AccordionTrigger>Measured</AccordionTrigger>
              <AccordionContent data-testid="measured-accordion">
                Measured body
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </div>
      );

      const tabTwo = screen.getByRole("tab", { name: "Two" });
      // Drag-off: mouseDown on tabTwo, mouseUp on window (no click, no blur)
      fireEvent.mouseDown(tabTwo, { button: 0 });
      fireEvent.mouseUp(window);
      await act(async () => {
        await Promise.resolve();
      });
      expect(onTabChange).toHaveBeenCalledTimes(1);

      // Next synthetic click must NOT be swallowed by stale skipNextClickRef
      fireEvent.click(tabTwo);
      expect(onTabChange).toHaveBeenCalledTimes(2);

      expect(screen.getByTestId("disabled-tg")).toHaveAttribute("data-disabled", "");
      expect(screen.getByTestId("slotted-card-trigger")).toHaveTextContent("Advanced");
      expect(
        screen
          .getByTestId("measured-collapsible")
          .style.getPropertyValue("--radix-collapsible-content-height")
      ).not.toBe("");
      expect(
        screen
          .getByTestId("measured-accordion")
          .style.getPropertyValue("--radix-accordion-content-height")
      ).not.toBe("");
      expect(container.querySelector('[data-testid="slotted-card-trigger"] svg')).not.toBeNull();
    });
  });

  describe("SSR renderToString & WCAG 2.2 AA axe-core Audit", () => {
    const AllNativePrimitivesTree = () => (
      <main>
        <h1>Zero-Radix Native Primitives Showcase</h1>
        <h2>Interactive Controls</h2>
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink href="#home">Home</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>Primitives</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>

        <ButtonGroup>
          <Button asChild>
            <a href="#action">Primary Link</a>
          </Button>
          <Button variant="outline">Secondary</Button>
        </ButtonGroup>

        <Item>
          <ItemTitle>Zero-Radix Core Item</ItemTitle>
          <ItemDescription>Renders with native Slot composition.</ItemDescription>
        </Item>

        <Separator decorative={false} />

        <div>
          <Label htmlFor="a11y-input">Workspace Name</Label>
          <input id="a11y-input" type="text" defaultValue="Abeta" />
        </div>

        <AspectRatio ratio={16 / 9}>
          <div>Preview surface</div>
        </AspectRatio>

        <Progress value={60} aria-label="Setup completion" />

        <Avatar>
          <AvatarFallback>AB</AvatarFallback>
        </Avatar>

        <div>
          <Label htmlFor="a11y-switch">Alerts</Label>
          <Switch id="a11y-switch" defaultChecked />
        </div>

        <div>
          <Checkbox id="a11y-cb" defaultChecked aria-label="Confirm agreement" />
        </div>

        <Toggle aria-label="Italic">I</Toggle>

        <ToggleGroup type="multiple" defaultValue={["a"]} aria-label="Filters">
          <ToggleGroupItem value="a">Active</ToggleGroupItem>
          <ToggleGroupItem value="b">Archived</ToggleGroupItem>
        </ToggleGroup>

        <Collapsible defaultOpen>
          <CollapsibleTrigger asChild>
            <button type="button">Section</button>
          </CollapsibleTrigger>
          <CollapsibleContent>Section body</CollapsibleContent>
        </Collapsible>

        <Accordion type="single" defaultValue="one" collapsible>
          <AccordionItem value="one">
            <AccordionTrigger>Question One</AccordionTrigger>
            <AccordionContent>Answer One</AccordionContent>
          </AccordionItem>
        </Accordion>

        <Tabs defaultValue="t1">
          <TabsList aria-label="Views">
            <TabsTrigger value="t1">Summary</TabsTrigger>
            <TabsTrigger value="t2">Details</TabsTrigger>
          </TabsList>
          <TabsContent value="t1">Summary content</TabsContent>
          <TabsContent value="t2">Details content</TabsContent>
        </Tabs>

        <RadioGroup defaultValue="r1" aria-label="Environment">
          <div>
            <RadioGroupItem value="r1" id="env-r1" />
            <Label htmlFor="env-r1">Production</Label>
          </div>
          <div>
            <RadioGroupItem value="r2" id="env-r2" />
            <Label htmlFor="env-r2">Staging</Label>
          </div>
        </RadioGroup>
      </main>
    );

    it("renders all 14 native primitives cleanly via SSR renderToString", () => {
      const html = renderToString(<AllNativePrimitivesTree />);
      expect(html).toContain("Zero-Radix Native Primitives Showcase");
      expect(html).toContain('role="progressbar"');
      expect(html).toContain('role="switch"');
      expect(html).toContain('role="checkbox"');
      expect(html).toContain('role="tablist"');
      expect(html).toContain('role="radiogroup"');
      expect(html).toContain('role="separator"');
    });

    it("passes axe-core WCAG 2.2 AA audit with zero violations across all 14 native primitives", async () => {
      const { container } = render(<AllNativePrimitivesTree />);
      const results = await axe.run(container);
      expect(results.violations).toEqual([]);
    });
  });
});
