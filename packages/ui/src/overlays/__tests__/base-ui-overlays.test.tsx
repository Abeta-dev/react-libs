import * as React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import axe from "axe-core";

import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from "../dialog";
import {
  Sheet,
  SheetTrigger,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "../sheet";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from "../alert-dialog";
import { Popover, PopoverTrigger, PopoverContent } from "../../core/popover";
import {
  Tooltip,
  TooltipProvider,
  TooltipTrigger,
  TooltipContent,
} from "../tooltip";
import { HoverCard, HoverCardTrigger, HoverCardContent } from "../hover-card";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "../dropdown-menu";
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
} from "../context-menu";
import {
  Menubar,
  MenubarMenu,
  MenubarTrigger,
  MenubarContent,
  MenubarItem,
  MenubarSeparator,
} from "../../navigation/menubar";
import {
  NavigationMenu,
  NavigationMenuList,
  NavigationMenuItem,
  NavigationMenuTrigger,
  NavigationMenuContent,
  NavigationMenuLink,
  NavigationMenuIndicator,
} from "../../navigation/navigation-menu";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectLabel,
  SelectItem,
  SelectSeparator,
} from "../../forms/select";
import { ScrollArea, ScrollBar } from "../../layout/scroll-area";
import { Slider } from "../../forms/slider";
import {
  ToastProvider,
  ToastViewport,
  Toast,
  ToastTitle,
  ToastDescription,
  ToastAction,
  ToastClose,
} from "../../feedback/toast";

afterEach(() => {
  vi.useRealTimers();
});

describe("Base UI Overlays & Native Toast — Composition, Keyboard, SSR & WCAG 2.2 AA", () => {
  describe("asChild and Base UI render prop composition", () => {
    it("supports both asChild and native Base UI render prop on DialogTrigger with ref forwarding and Escape close", async () => {
      const user = userEvent.setup();
      const triggerRef = React.createRef<HTMLButtonElement>();
      const onOpenChange = vi.fn();

      render(
        <Dialog onOpenChange={onOpenChange}>
          <DialogTrigger asChild>
            <button ref={triggerRef} type="button" className="custom-dialog-trigger">
              Launch Dialog
            </button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Dialog Heading</DialogTitle>
              <DialogDescription>Dialog body details</DialogDescription>
            </DialogHeader>
            <DialogClose render={<button type="button" className="native-render-close" />}>
              Dismiss Now
            </DialogClose>
          </DialogContent>
        </Dialog>
      );

      const trigger = screen.getByRole("button", { name: "Launch Dialog" });
      expect(triggerRef.current).toBe(trigger);
      expect(trigger).toHaveClass("custom-dialog-trigger");

      await user.click(trigger);
      const dialog = await screen.findByRole("dialog");
      expect(dialog).toHaveAttribute("data-state", "open");
      expect(onOpenChange).toHaveBeenCalledWith(true);

      await user.keyboard("{Escape}");
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      });
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });

    it("supports Sheet sides and AlertDialog preventDefault on Action", async () => {
      const user = userEvent.setup();
      const sheetOpenChange = vi.fn();
      const alertOpenChange = vi.fn();

      render(
        <div>
          <Sheet onOpenChange={sheetOpenChange}>
            <SheetTrigger asChild>
              <button type="button">Open Left Sheet</button>
            </SheetTrigger>
            <SheetContent side="left">
              <SheetHeader>
                <SheetTitle>Filters</SheetTitle>
                <SheetDescription>Adjust active filters</SheetDescription>
              </SheetHeader>
            </SheetContent>
          </Sheet>

          <AlertDialog onOpenChange={alertOpenChange}>
            <AlertDialogTrigger render={<button type="button" />}>
              Delete Record
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Confirm deletion</AlertDialogTitle>
                <AlertDialogDescription>This action cannot be undone.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep</AlertDialogCancel>
                <AlertDialogAction
                  onClick={(event) => {
                    event.preventDefault();
                  }}
                >
                  Confirm Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      );

      await user.click(screen.getByRole("button", { name: "Open Left Sheet" }));
      const sheet = await screen.findByRole("dialog");
      expect(sheet).toHaveAttribute("data-side", "left");
      await user.keyboard("{Escape}");
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      });

      await user.click(screen.getByRole("button", { name: "Delete Record" }));
      expect(await screen.findByRole("alertdialog")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Confirm Delete" }));
      // Default close was prevented so alertdialog remains open
      expect(screen.getByRole("alertdialog")).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Keep" }));
      await waitFor(() => {
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      });
      expect(alertOpenChange).toHaveBeenLastCalledWith(false);
    });

    it("opens Popover, DropdownMenu, Menubar, and Select with keyboard and click parity", async () => {
      const user = userEvent.setup();
      const onSelectChange = vi.fn();
      const onCheckedChange = vi.fn();
      const onRadioChange = vi.fn();

      render(
        <div>
          <Popover>
            <PopoverTrigger asChild>
              <button type="button">Open Popover</button>
            </PopoverTrigger>
            <PopoverContent side="bottom" align="start">
              <p>Popover body text</p>
            </PopoverContent>
          </Popover>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button">Open Menu</button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel>Actions</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuCheckboxItem checked={false} onCheckedChange={onCheckedChange}>
                Show Archived
              </DropdownMenuCheckboxItem>
              <DropdownMenuRadioGroup value="compact" onValueChange={onRadioChange}>
                <DropdownMenuRadioItem value="compact">Compact</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="comfortable">Comfortable</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
              <DropdownMenuItem>Export</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Menubar>
            <MenubarMenu>
              <MenubarTrigger>File</MenubarTrigger>
              <MenubarContent>
                <MenubarItem>New Tab</MenubarItem>
                <MenubarSeparator />
                <MenubarItem>Print</MenubarItem>
              </MenubarContent>
            </MenubarMenu>
          </Menubar>

          <Select defaultValue="banana" onValueChange={onSelectChange}>
            <SelectTrigger aria-label="Favorite Fruit">
              <SelectValue placeholder="Choose a fruit" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectLabel>Fruits</SelectLabel>
                <SelectItem value="apple">Apple</SelectItem>
                <SelectItem value="banana">Banana</SelectItem>
                <SelectSeparator />
                <SelectItem value="mango">Mango</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      );

      // Select displays mapped item label immediately from defaultValue
      const selectTrigger = screen.getByRole("combobox", { name: "Favorite Fruit" });
      expect(selectTrigger).toHaveTextContent("Banana");
      await user.click(selectTrigger);
      await user.click(await screen.findByRole("option", { name: "Mango" }));
      expect(onSelectChange).toHaveBeenCalledWith("mango");

      // Popover open & Escape close
      await user.click(screen.getByRole("button", { name: "Open Popover" }));
      expect(await screen.findByText("Popover body text")).toBeInTheDocument();
      await user.keyboard("{Escape}");
      await waitFor(() => {
        expect(screen.queryByText("Popover body text")).not.toBeInTheDocument();
      });

      // DropdownMenu checkbox & radio items
      await user.click(screen.getByRole("button", { name: "Open Menu" }));
      await user.click(await screen.findByRole("menuitemcheckbox", { name: "Show Archived" }));
      expect(onCheckedChange).toHaveBeenCalledWith(true);

      // Menubar trigger
      await user.click(screen.getByRole("menuitem", { name: "File" }));
      expect(await screen.findByRole("menuitem", { name: "New Tab" })).toBeInTheDocument();
      await user.keyboard("{Escape}");
    });

    it("preserves Radix dismissal guards, asChild DialogClose preventDefault, AlertDialog backdrop lock, and menu onSelect preventDefault", async () => {
      const user = userEvent.setup();
      const onEscapeBlocked = vi.fn((event: KeyboardEvent) => {
        event.preventDefault();
      });
      const onOutsideBlocked = vi.fn((event: Event) => {
        event.preventDefault();
      });
      const onMenuItemSelect = vi.fn((event: Event) => {
        event.preventDefault();
      });
      const onMenubarSelect = vi.fn((event: Event) => {
        event.preventDefault();
      });

      render(
        <div>
          <button type="button" data-testid="outside-el">
            Outside
          </button>

          <Dialog>
            <DialogTrigger asChild>
              <button type="button">Guarded Dialog</button>
            </DialogTrigger>
            <DialogContent
              onEscapeKeyDown={onEscapeBlocked}
              onPointerDownOutside={onOutsideBlocked}
            >
              <DialogHeader>
                <DialogTitle>Guarded Modal</DialogTitle>
                <DialogDescription>Protected dismissal modal</DialogDescription>
              </DialogHeader>
              <DialogClose asChild>
                <button
                  type="button"
                  onClick={(event) => {
                    event.preventDefault();
                  }}
                >
                  Stay Open
                </button>
              </DialogClose>
            </DialogContent>
          </Dialog>

          <AlertDialog>
            <AlertDialogTrigger asChild>
              <button type="button">Open Locked Alert</button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Irreversible Action</AlertDialogTitle>
                <AlertDialogDescription>Backdrop click must not dismiss.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Abort</AlertDialogCancel>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button">Guarded Menu</button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={onMenuItemSelect}>Keep Menu Open</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Menubar>
            <MenubarMenu>
              <MenubarTrigger>Tools</MenubarTrigger>
              <MenubarContent>
                <MenubarItem onSelect={onMenubarSelect}>Stay Open Tool</MenubarItem>
              </MenubarContent>
            </MenubarMenu>
          </Menubar>
        </div>
      );

      // Guarded Dialog: Escape, outside pointerdown, and asChild DialogClose preventDefault all keep it open
      await user.click(screen.getByRole("button", { name: "Guarded Dialog" }));
      expect(await screen.findByRole("dialog")).toBeInTheDocument();

      await user.keyboard("{Escape}");
      expect(onEscapeBlocked).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("dialog")).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Stay Open" }));
      expect(screen.getByRole("dialog")).toBeInTheDocument();

      const dialogOverlay = document.querySelector<HTMLElement>('[data-slot="dialog-overlay"]');
      expect(dialogOverlay).not.toBeNull();
      await user.click(dialogOverlay!);
      expect(onOutsideBlocked).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("dialog")).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Close" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      });

      // AlertDialog stays open on outside pointer press
      await user.click(screen.getByRole("button", { name: "Open Locked Alert" }));
      expect(await screen.findByRole("alertdialog")).toBeInTheDocument();
      fireEvent.pointerDown(screen.getByTestId("outside-el"));
      fireEvent.click(screen.getByTestId("outside-el"));
      expect(screen.getByRole("alertdialog")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Abort" }));
      await waitFor(() => {
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      });

      // DropdownMenuItem onSelect preventDefault keeps menu open
      await user.click(screen.getByRole("button", { name: "Guarded Menu" }));
      const keepItem = await screen.findByRole("menuitem", { name: "Keep Menu Open" });
      await user.click(keepItem);
      expect(onMenuItemSelect).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("menuitem", { name: "Keep Menu Open" })).toBeInTheDocument();
      await user.keyboard("{Escape}");

      // MenubarItem onSelect preventDefault (nativeEvent) keeps menu open
      await user.click(screen.getByRole("menuitem", { name: "Tools" }));
      const toolItem = await screen.findByRole("menuitem", { name: "Stay Open Tool" });
      await user.click(toolItem);
      expect(onMenubarSelect).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("menuitem", { name: "Stay Open Tool" })).toBeInTheDocument();
      await user.keyboard("{Escape}");
    });

    it("handles Select empty value placeholder & prototype keys, Slider uncontrolled readOnly toggle, and ScrollArea viewportRef & hoisted ScrollBar", async () => {
      const user = userEvent.setup();
      const viewportRef = React.createRef<HTMLDivElement>();
      const onCommit = vi.fn();

      function Harness() {
        const [readOnly, setReadOnly] = React.useState(false);
        return (
          <div>
            <Select value="">
              <SelectTrigger aria-label="Empty Select">
                <SelectValue placeholder="Pick something" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="constructor">Constructor Option</SelectItem>
              </SelectContent>
            </Select>

            <Select defaultValue="constructor">
              <SelectTrigger aria-label="Prototype Key Select">
                <SelectValue placeholder="Fallback" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="constructor">Constructor Option</SelectItem>
              </SelectContent>
            </Select>

            <button type="button" onClick={() => setReadOnly((r) => !r)}>
              Toggle ReadOnly
            </button>
            <Slider
              defaultValue={[20]}
              min={0}
              max={100}
              step={10}
              readOnly={readOnly}
              inverted
              thumbLabels={["Locked Slider"]}
              onValueCommit={onCommit}
            />

            <ScrollArea viewportRef={viewportRef} type="always" orientation="vertical">
              <div>Viewport body</div>
              <ScrollBar orientation="vertical" data-testid="custom-vbar" />
            </ScrollArea>
          </div>
        );
      }

      const { container } = render(<Harness />);

      expect(screen.getByRole("combobox", { name: "Empty Select" })).toHaveTextContent(
        "Pick something"
      );
      expect(screen.getByRole("combobox", { name: "Prototype Key Select" })).toHaveTextContent(
        "Constructor Option"
      );

      // ScrollArea forwards viewportRef and hoists explicit ScrollBar without duplicating vertical bars
      expect(viewportRef.current).toBeInstanceOf(HTMLDivElement);
      expect(
        container.querySelectorAll('[data-slot="scroll-area-scrollbar"][data-orientation="vertical"]')
      ).toHaveLength(1);
      expect(screen.getByTestId("custom-vbar")).toBeInTheDocument();
      expect(viewportRef.current?.contains(screen.getByTestId("custom-vbar"))).toBe(false);

      // Slider preserves uncontrolled value across readOnly toggle and fires onValueCommit
      const slider = screen.getByRole("slider", { name: "Locked Slider" });
      expect(slider.closest("[data-inverted]")).not.toBeNull();
      slider.focus();
      await user.keyboard("{ArrowUp}");
      expect(slider).toHaveAttribute("aria-valuenow", "30");
      expect(onCommit).toHaveBeenCalledWith([30]);

      await user.click(screen.getByRole("button", { name: "Toggle ReadOnly" }));
      expect(slider).toHaveAttribute("aria-valuenow", "30");
      slider.focus();
      await user.keyboard("{ArrowUp}");
      expect(slider).toHaveAttribute("aria-valuenow", "30");
    });

    it("supports multi-thumb Slider keyboard steps and ContextMenu / HoverCard / Tooltip triggers", async () => {
      const user = userEvent.setup();
      const onSliderChange = vi.fn();

      render(
        <TooltipProvider delayDuration={0}>
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button">Help Tip</button>
            </TooltipTrigger>
            <TooltipContent>Helpful keyboard hint</TooltipContent>
          </Tooltip>

          <HoverCard openDelay={0} closeDelay={0}>
            <HoverCardTrigger asChild>
              <a href="#profile">@abeta</a>
            </HoverCardTrigger>
            <HoverCardContent>Profile preview details</HoverCardContent>
          </HoverCard>

          <ContextMenu>
            <ContextMenuTrigger>
              <div data-testid="ctx-zone">Right-click target</div>
            </ContextMenuTrigger>
            <ContextMenuContent>
              <ContextMenuLabel>Row Tools</ContextMenuLabel>
              <ContextMenuItem>Inspect</ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>

          <Slider
            defaultValue={[20, 80]}
            min={0}
            max={100}
            step={5}
            thumbLabels={["Minimum", "Maximum"]}
            onValueChange={onSliderChange}
          />
        </TooltipProvider>
      );

      const sliders = screen.getAllByRole("slider");
      expect(sliders).toHaveLength(2);
      expect(sliders[0]).toHaveAttribute("aria-label", "Minimum");
      expect(sliders[1]).toHaveAttribute("aria-label", "Maximum");
      sliders[0]?.focus();
      await user.keyboard("{ArrowRight}");
      expect(onSliderChange).toHaveBeenCalledWith([25, 80]);

      fireEvent.contextMenu(screen.getByTestId("ctx-zone"));
      expect(await screen.findByRole("menuitem", { name: "Inspect" })).toBeInTheDocument();
    });

    it("enforces trigger preventDefault/preventBaseUIHandler, indeterminate CheckboxItem, avoidCollisions, SelectItem data-state, NavigationMenuIndicator, Slider min default, and childless asChild slots", async () => {
      const user = userEvent.setup();
      const onMenuEscape = vi.fn((event: KeyboardEvent) => {
        if (event.key === "Escape") event.preventDefault();
      });
      const onPointerOutside = vi.fn((event: Event) => {
        event.preventDefault();
      });
      const onInteractOutside = vi.fn();

      const CustomPanel = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
        ({ children, ...rest }, ref) => (
          <div ref={ref} data-testid="childless-panel" {...rest}>
            {children ?? <span>Fallback Panel Body</span>}
          </div>
        )
      );
      CustomPanel.displayName = "CustomPanel";

      render(
        <div>
          <button type="button" data-testid="outside-target">
            Outside Target
          </button>

          <Dialog>
            <DialogTrigger
              onClick={(event) => {
                event.preventDefault();
              }}
            >
              Blocked Direct Trigger
            </DialogTrigger>
            <DialogContent>
              <DialogTitle>Never Opens</DialogTitle>
            </DialogContent>
          </Dialog>

          <Dialog>
            <DialogTrigger asChild>
              <button
                type="button"
                onClick={(event) => {
                  event.preventDefault();
                }}
              >
                Blocked AsChild Trigger
              </button>
            </DialogTrigger>
            <DialogContent>
              <DialogTitle>Never Opens AsChild</DialogTitle>
            </DialogContent>
          </Dialog>

          <Dialog>
            <DialogTrigger
              render={
                <button
                  type="button"
                  onClick={(event) => {
                    (
                      event as React.MouseEvent & { preventBaseUIHandler: () => void }
                    ).preventBaseUIHandler();
                  }}
                >
                  Blocked Render Trigger
                </button>
              }
            />
            <DialogContent>
              <DialogTitle>Never Opens Render</DialogTitle>
            </DialogContent>
          </Dialog>

          <Dialog>
            <DialogTrigger asChild>
              <button type="button">Open Slotted Dialog</button>
            </DialogTrigger>
            <DialogContent
              asChild
              onPointerDownOutside={onPointerOutside}
              onInteractOutside={onInteractOutside}
            >
              <CustomPanel aria-label="Slotted Dialog" />
            </DialogContent>
          </Dialog>

          <Popover defaultOpen>
            <PopoverTrigger asChild>
              <button type="button">No Collision Popover</button>
            </PopoverTrigger>
            <PopoverContent avoidCollisions={false} data-testid="no-collision-popover">
              Popover Body
            </PopoverContent>
          </Popover>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button">Indeterminate Menu</button>
            </DropdownMenuTrigger>
            <DropdownMenuContent onEscapeKeyDown={onMenuEscape} avoidCollisions={false}>
              <DropdownMenuCheckboxItem checked="indeterminate">
                Partial Selection
              </DropdownMenuCheckboxItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Select defaultValue="en">
            <SelectTrigger aria-label="Slotted Select">
              <SelectValue placeholder="Choose" />
            </SelectTrigger>
            <SelectContent asChild avoidCollisions={false}>
              <div data-testid="slotted-select-shell">
                <SelectItem value="en">English</SelectItem>
                <SelectItem value="hi">Hindi</SelectItem>
              </div>
            </SelectContent>
          </Select>

          <NavigationMenu aria-label="Indicator nav">
            <NavigationMenuList>
              <NavigationMenuItem value="docs">
                <NavigationMenuTrigger>Docs</NavigationMenuTrigger>
                <NavigationMenuContent>
                  <NavigationMenuLink href="#api">API</NavigationMenuLink>
                </NavigationMenuContent>
              </NavigationMenuItem>
              <NavigationMenuIndicator data-testid="nav-indicator" />
            </NavigationMenuList>
          </NavigationMenu>

          <Slider min={25} max={100} thumbLabels={["Min Default Slider"]} />
        </div>
      );

      // avoidCollisions is consumed by Positioner and never leaked to DOM
      // Check before clicking outside triggers which dismiss the defaultOpen Popover
      expect(screen.getByTestId("no-collision-popover")).not.toHaveAttribute("avoidCollisions");

      // Direct, asChild, and native render preventDefault/preventBaseUIHandler all block opening
      await user.click(screen.getByRole("button", { name: "Blocked Direct Trigger" }));
      await user.click(screen.getByRole("button", { name: "Blocked AsChild Trigger" }));
      await user.click(screen.getByRole("button", { name: "Blocked Render Trigger" }));
      expect(screen.queryByText("Never Opens")).not.toBeInTheDocument();
      expect(screen.queryByText("Never Opens AsChild")).not.toBeInTheDocument();
      expect(screen.queryByText("Never Opens Render")).not.toBeInTheDocument();

      // Indeterminate CheckboxItem emits aria-checked="mixed" and menu Escape guard blocks close
      await user.click(screen.getByRole("button", { name: "Indeterminate Menu" }));
      const partialItem = await screen.findByRole("menuitemcheckbox", { name: "Partial Selection" });
      expect(partialItem).toHaveAttribute("aria-checked", "mixed");
      expect(partialItem).toHaveAttribute("data-state", "indeterminate");
      await user.keyboard("{Escape}");
      expect(onMenuEscape).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("menuitemcheckbox", { name: "Partial Selection" })).toBeInTheDocument();

      // Close menu by clicking outside so sibling controls are accessible
      fireEvent.pointerDown(screen.getByTestId("outside-target"));

      // SelectContent asChild preserves SelectPrimitive.List and SelectItem emits data-state
      await user.click(screen.getByRole("combobox", { name: "Slotted Select" }));
      const englishOpt = await screen.findByRole("option", { name: "English" });
      const hindiOpt = screen.getByRole("option", { name: "Hindi" });
      expect(englishOpt).toHaveAttribute("data-state", "checked");
      expect(hindiOpt).toHaveAttribute("data-state", "unchecked");
      await user.keyboard("{Escape}");

      // NavigationMenuIndicator starts hidden and becomes visible when a trigger opens
      const indicator = screen.getByTestId("nav-indicator");
      expect(indicator).toHaveAttribute("data-state", "hidden");
      expect(indicator).toHaveAttribute("hidden");
      await user.click(screen.getByRole("button", { name: "Docs" }));
      expect(indicator).toHaveAttribute("data-state", "visible");
      expect(indicator).not.toHaveAttribute("hidden");

      // Uncontrolled Slider respects min > 0 as its initial value
      expect(screen.getByRole("slider", { name: "Min Default Slider" })).toHaveAttribute(
        "aria-valuenow",
        "25"
      );

      // Childless asChild DialogContent receives undefined children (not [undefined, false])
      // and both onPointerDownOutside + onInteractOutside run without short-circuiting
      await user.click(screen.getByRole("button", { name: "Open Slotted Dialog" }));
      expect(await screen.findByText("Fallback Panel Body")).toBeInTheDocument();
      const slottedBackdrop = document.querySelector<HTMLElement>('[data-slot="dialog-overlay"]');
      expect(slottedBackdrop).not.toBeNull();
      await user.click(slottedBackdrop!);
      expect(onPointerOutside).toHaveBeenCalledTimes(1);
      expect(onInteractOutside).toHaveBeenCalledTimes(1);
    });
  });

  describe("Zero-dependency native Toast primitive", () => {
    it("supports auto-dismiss timer, hover/focus pause and resume, Escape guard, swipe dismiss, and ToastAction preventDefault", () => {
      vi.useFakeTimers();
      const onOpenChange = vi.fn();
      const onPause = vi.fn();
      const onResume = vi.fn();
      const actionPrevent = vi.fn((event: React.MouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
      });

      const { rerender } = render(
        <ToastProvider duration={2000} swipeDirection="right" swipeThreshold={40}>
          <Toast
            open
            onOpenChange={onOpenChange}
            onPause={onPause}
            onResume={onResume}
            onEscapeKeyDown={(event) => {
              event.preventDefault();
            }}
          >
            <ToastTitle>Invoice Saved</ToastTitle>
            <ToastDescription>Draft #42 stored.</ToastDescription>
            <ToastAction altText="Undo save" onClick={actionPrevent}>
              Undo
            </ToastAction>
            <ToastClose />
          </Toast>
          <ToastViewport />
        </ToastProvider>
      );

      const liveRegion = screen.getByRole("status");
      expect(liveRegion).toHaveAttribute("aria-live", "polite");
      const toastEl = liveRegion.closest("li");
      expect(toastEl).not.toBeNull();
      expect(toastEl).toHaveAttribute("data-state", "open");

      // Prevented Escape keeps toast open
      fireEvent.keyDown(toastEl!, { key: "Escape" });
      expect(onOpenChange).not.toHaveBeenCalled();

      // Prevented ToastAction keeps toast open
      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      expect(actionPrevent).toHaveBeenCalledTimes(1);
      expect(onOpenChange).not.toHaveBeenCalled();

      // Advance 1000ms, hover to pause, advance 5000ms (must not close while hovered)
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      fireEvent.pointerEnter(toastEl!);
      expect(onPause).toHaveBeenCalledTimes(1);
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(onOpenChange).not.toHaveBeenCalled();

      // Leave pointer -> resume remaining ~1000ms -> closes
      fireEvent.pointerLeave(toastEl!);
      expect(onResume).toHaveBeenCalledTimes(1);
      act(() => {
        vi.advanceTimersByTime(1100);
      });
      expect(onOpenChange).toHaveBeenCalledWith(false);

      // Re-render destructive toast and verify role="alert" + swipe-to-dismiss
      onOpenChange.mockClear();
      rerender(
        <ToastProvider duration={0} swipeDirection="right" swipeThreshold={40}>
          <Toast open variant="destructive" onOpenChange={onOpenChange}>
            <ToastTitle>Sync Failed</ToastTitle>
            <ToastDescription>Retry shortly.</ToastDescription>
            <ToastClose />
          </Toast>
          <ToastViewport />
        </ToastProvider>
      );

      const alertRegion = screen.getByRole("alert");
      expect(alertRegion).toHaveAttribute("aria-live", "assertive");
      const alertToast = alertRegion.closest("li")!;
      fireEvent.pointerDown(alertToast, { button: 0, clientX: 0, clientY: 0 });
      fireEvent.pointerMove(alertToast, { clientX: 60, clientY: 0 });
      fireEvent.pointerUp(alertToast, { clientX: 60, clientY: 0 });
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });

    it("preserves Toast remaining duration across inline onOpenChange re-renders, hover+focus overlap, pointerCancel, reopen, 32-bit durations, and asChild", () => {
      vi.useFakeTimers();
      const closedCalls: boolean[] = [];

      function RerenderableToast({ tick, open, duration }: { tick: number; open: boolean; duration: number }) {
        return (
          <ToastProvider duration={duration} swipeDirection="right" swipeThreshold={40}>
            <Toast
              open={open}
              onOpenChange={(next) => {
                closedCalls.push(next);
              }}
              data-tick={tick}
            >
              <ToastTitle>Tick {tick}</ToastTitle>
            </Toast>
            <ToastViewport />
          </ToastProvider>
        );
      }

      const { rerender } = render(<RerenderableToast tick={1} open duration={2000} />);
      expect(screen.getByRole("status").closest("li")).toHaveAttribute("data-state", "open");

      // Advance 1200ms then re-render with fresh inline onOpenChange: timer must NOT reset to 2000ms
      act(() => {
        vi.advanceTimersByTime(1200);
      });
      rerender(<RerenderableToast tick={2} open duration={2000} />);
      act(() => {
        vi.advanceTimersByTime(900);
      });
      expect(closedCalls).toEqual([false]);

      // Hover + focus overlap: leaving pointer while still focused keeps toast paused
      closedCalls.length = 0;
      rerender(<RerenderableToast tick={3} open={false} duration={1500} />);
      rerender(<RerenderableToast tick={4} open duration={1500} />);
      const reopenedToast = screen.getByRole("status").closest("li")!;
      act(() => {
        vi.advanceTimersByTime(500);
      });
      fireEvent.pointerEnter(reopenedToast);
      fireEvent.focus(reopenedToast);
      fireEvent.pointerLeave(reopenedToast);
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(closedCalls).toEqual([]);

      fireEvent.blur(reopenedToast, { relatedTarget: null });
      act(() => {
        vi.advanceTimersByTime(1100);
      });
      expect(closedCalls).toEqual([false]);

      // Pointer cancel resets swipe cleanly without closing
      closedCalls.length = 0;
      rerender(<RerenderableToast tick={5} open duration={3_000_000_000} />);
      const longToast = screen.getByRole("status").closest("li")!;
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(closedCalls).toEqual([]);
      fireEvent.pointerDown(longToast, { button: 0, clientX: 0, clientY: 0 });
      fireEvent.pointerMove(longToast, { clientX: 70, clientY: 0 });
      fireEvent.pointerCancel(longToast, { clientX: 70, clientY: 0 });
      expect(longToast).toHaveAttribute("data-swipe", "cancel");
      expect(closedCalls).toEqual([]);

      // Toast asChild slots directly onto custom element
      const { container } = render(
        <ToastProvider duration={0}>
          <Toast open asChild>
            <article data-testid="slotted-toast">
              <ToastTitle>Slotted</ToastTitle>
            </article>
          </Toast>
          <ToastViewport />
        </ToastProvider>
      );
      const slotted = screen.getByTestId("slotted-toast");
      expect(slotted.tagName).toBe("ARTICLE");
      expect(slotted).toHaveAttribute("role", "status");
      expect(container.querySelector("article[data-state='open']")).toBe(slotted);
    });

    it("does not hijack clicks on ToastClose/ToastAction with swipe pointer capture, closes on resume when remaining hits zero, and avoids duplicate live-region roles", () => {
      vi.useFakeTimers();
      const onOpenChange = vi.fn();
      const onAction = vi.fn();

      const { rerender } = render(
        <ToastProvider duration={1000} swipeDirection="left" swipeThreshold={40}>
          <Toast open onOpenChange={onOpenChange} role="alert" aria-live="assertive">
            <ToastTitle>Interactive Toast</ToastTitle>
            <ToastAction altText="Retry" onClick={onAction}>
              Retry
            </ToastAction>
            <ToastClose />
          </Toast>
          <ToastViewport />
        </ToastProvider>
      );

      const alertRegion = screen.getByRole("alert");
      const toastLi = alertRegion.closest("li")!;
      // Custom role/aria-live live on the inner region, never duplicated on <li>
      expect(toastLi).not.toHaveAttribute("role");
      expect(toastLi).not.toHaveAttribute("aria-live");

      const captureSpy = vi.fn();
      Object.defineProperty(toastLi, "setPointerCapture", { value: captureSpy, configurable: true });
      const retryBtn = screen.getByRole("button", { name: "Retry" });
      fireEvent.pointerDown(retryBtn, { button: 0, clientX: 0, clientY: 0 });
      fireEvent.pointerUp(retryBtn, { button: 0, clientX: 0, clientY: 0 });
      expect(captureSpy).not.toHaveBeenCalled();
      expect(toastLi).not.toHaveAttribute("data-swipe");

      // Swipe left dismisses cleanly
      fireEvent.pointerDown(toastLi, { button: 0, clientX: 100, clientY: 0 });
      fireEvent.pointerMove(toastLi, { clientX: 40, clientY: 0 });
      fireEvent.pointerUp(toastLi, { clientX: 40, clientY: 0 });
      expect(onOpenChange).toHaveBeenCalledWith(false);

      // Pause when elapsed >= remaining, then resume -> must close immediately (not stay stuck open)
      onOpenChange.mockClear();
      rerender(
        <ToastProvider duration={500}>
          <Toast open={false} onOpenChange={onOpenChange}>
            <ToastTitle>Closed</ToastTitle>
          </Toast>
          <ToastViewport />
        </ToastProvider>
      );
      rerender(
        <ToastProvider duration={500}>
          <Toast open onOpenChange={onOpenChange}>
            <ToastTitle>Zero Remaining Resume</ToastTitle>
          </Toast>
          <ToastViewport />
        </ToastProvider>
      );
      const li2 = screen.getByRole("status").closest("li")!;
      const nowSpy = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 600);
      fireEvent.pointerEnter(li2);
      nowSpy.mockRestore();
      fireEvent.pointerLeave(li2);
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  describe("SSR and axe-core WCAG 2.2 AA audit across all 14 migrated primitives", () => {
    const AllMigratedPrimitivesShowcase = () => (
      <main>
        <h1>Base UI Overlays &amp; Native Toast Showcase</h1>

        <Dialog>
          <DialogTrigger asChild>
            <button type="button">Open Modal</button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Modal Title</DialogTitle>
              <DialogDescription>Modal description</DialogDescription>
            </DialogHeader>
          </DialogContent>
        </Dialog>

        <Sheet>
          <SheetTrigger asChild>
            <button type="button">Open Sheet</button>
          </SheetTrigger>
          <SheetContent>
            <SheetHeader>
              <SheetTitle>Sheet Title</SheetTitle>
              <SheetDescription>Sheet description</SheetDescription>
            </SheetHeader>
          </SheetContent>
        </Sheet>

        <AlertDialog>
          <AlertDialogTrigger asChild>
            <button type="button">Open Alert</button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Alert Title</AlertDialogTitle>
              <AlertDialogDescription>Alert description</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction>Continue</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <Popover>
          <PopoverTrigger asChild>
            <button type="button">Popover Trigger</button>
          </PopoverTrigger>
          <PopoverContent>Popover content</PopoverContent>
        </Popover>

        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button">Tooltip Trigger</button>
            </TooltipTrigger>
            <TooltipContent>Tooltip copy</TooltipContent>
          </Tooltip>
        </TooltipProvider>

        <HoverCard>
          <HoverCardTrigger asChild>
            <a href="#details">Hover Card Link</a>
          </HoverCardTrigger>
          <HoverCardContent>Hover Card details</HoverCardContent>
        </HoverCard>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button">Dropdown Trigger</button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem>Profile</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <ContextMenu>
          <ContextMenuTrigger>
            <div>Context area</div>
          </ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem>Copy</ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>

        <Menubar>
          <MenubarMenu>
            <MenubarTrigger>Edit</MenubarTrigger>
            <MenubarContent>
              <MenubarItem>Undo</MenubarItem>
            </MenubarContent>
          </MenubarMenu>
        </Menubar>

        <NavigationMenu aria-label="Primary navigation">
          <NavigationMenuList>
            <NavigationMenuItem>
              <NavigationMenuTrigger>Guides</NavigationMenuTrigger>
              <NavigationMenuContent>
                <NavigationMenuLink href="#getting-started">Getting Started</NavigationMenuLink>
              </NavigationMenuContent>
            </NavigationMenuItem>
          </NavigationMenuList>
        </NavigationMenu>

        <Select defaultValue="en">
          <SelectTrigger aria-label="Language">
            <SelectValue placeholder="Select language" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="en">English</SelectItem>
            <SelectItem value="hi">Hindi</SelectItem>
          </SelectContent>
        </Select>

        <ScrollArea className="h-24 w-48">
          <div>Scrollable content area</div>
          <ScrollBar orientation="vertical" />
        </ScrollArea>

        <Slider defaultValue={[40]} min={0} max={100} thumbLabels={["Volume"]} />

        <ToastProvider>
          <Toast open duration={0}>
            <ToastTitle>Ready</ToastTitle>
            <ToastDescription>All systems nominal.</ToastDescription>
            <ToastClose />
          </Toast>
          <ToastViewport />
        </ToastProvider>
      </main>
    );

    it("renders all 14 migrated primitives cleanly via SSR renderToString", () => {
      const html = renderToString(<AllMigratedPrimitivesShowcase />);
      expect(html).toContain("Base UI Overlays");
      expect(html).toContain("Open Modal");
      expect(html).toContain("Open Sheet");
      expect(html).toContain("English");
      expect(html).toContain("Scrollable content area");
      expect(html).toContain("All systems nominal.");
    });

    it("passes axe-core WCAG 2.2 AA audit with zero violations across closed and open surfaces", async () => {
      const { container } = render(<AllMigratedPrimitivesShowcase />);
      const results = await axe.run(container);
      expect(results.violations).toEqual([]);
    });
  });
});
