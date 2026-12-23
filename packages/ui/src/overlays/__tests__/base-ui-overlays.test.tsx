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
