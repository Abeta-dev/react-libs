import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as React from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "../overlays/alert-dialog";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "../overlays/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../overlays/dropdown-menu";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "../overlays/hover-card";
import {
  Menubar,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarTrigger,
} from "../navigation/menubar";
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
} from "../navigation/navigation-menu";
import { ScrollArea, ScrollBar } from "../layout/scroll-area";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "../navigation/sidebar";
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "../forms/input-otp";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "../layout/resizable";
import { Sonner, SonnerToaster, Toaster } from "../feedback/sonner";

const REPO_ROOT = resolve(process.cwd());
const UI_LEAVES_DIR = join(REPO_ROOT, "packages/ui/dist/leaves");

describe("Remaining 8 Base UI Overlay Leaves & Isolated Widget Leaves — SSR, Composition & Runtime Parity", () => {
  it("renders all 8 Base UI overlay leaves cleanly via SSR renderToString", () => {
    const cases: Array<{ name: string; element: React.ReactElement; expectedText: string }> = [
      {
        name: "dropdown-menu",
        element: (
          <DropdownMenu>
            <DropdownMenuTrigger>Open Actions</DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem>Archive</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
        expectedText: "Open Actions",
      },
      {
        name: "alert-dialog",
        element: (
          <AlertDialog>
            <AlertDialogTrigger>Delete Project</AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Confirm deletion</AlertDialogTitle>
                <AlertDialogDescription>This cannot be undone.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction>Delete</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ),
        expectedText: "Delete Project",
      },
      {
        name: "context-menu",
        element: (
          <ContextMenu>
            <ContextMenuTrigger>Canvas Surface</ContextMenuTrigger>
            <ContextMenuContent>
              <ContextMenuItem>Inspect</ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
        ),
        expectedText: "Canvas Surface",
      },
      {
        name: "menubar",
        element: (
          <Menubar>
            <MenubarMenu>
              <MenubarTrigger>File</MenubarTrigger>
              <MenubarContent>
                <MenubarItem>New Tab</MenubarItem>
              </MenubarContent>
            </MenubarMenu>
          </Menubar>
        ),
        expectedText: "File",
      },
      {
        name: "navigation-menu",
        element: (
          <NavigationMenu>
            <NavigationMenuList>
              <NavigationMenuItem>
                <NavigationMenuTrigger>Guides</NavigationMenuTrigger>
                <NavigationMenuContent>
                  <NavigationMenuLink href="#ssr">SSR Guide</NavigationMenuLink>
                </NavigationMenuContent>
              </NavigationMenuItem>
            </NavigationMenuList>
          </NavigationMenu>
        ),
        expectedText: "Guides",
      },
      {
        name: "hover-card",
        element: (
          <HoverCard>
            <HoverCardTrigger>@abeta</HoverCardTrigger>
            <HoverCardContent>Design system profile</HoverCardContent>
          </HoverCard>
        ),
        expectedText: "@abeta",
      },
      {
        name: "scroll-area",
        element: (
          <ScrollArea className="h-32 w-48">
            <div>Scrollable content body</div>
            <ScrollBar />
          </ScrollArea>
        ),
        expectedText: "Scrollable content body",
      },
      {
        name: "sidebar",
        element: (
          <SidebarProvider defaultOpen>
            <Sidebar>
              <SidebarHeader>Workspace</SidebarHeader>
              <SidebarContent>
                <SidebarGroup>
                  <SidebarGroupLabel>Navigation</SidebarGroupLabel>
                  <SidebarGroupContent>
                    <SidebarMenu>
                      <SidebarMenuItem>
                        <SidebarMenuButton>Dashboard</SidebarMenuButton>
                      </SidebarMenuItem>
                    </SidebarMenu>
                  </SidebarGroupContent>
                </SidebarGroup>
              </SidebarContent>
              <SidebarFooter>v0.38</SidebarFooter>
            </Sidebar>
            <SidebarInset>
              <SidebarTrigger />
              <div>Main Area</div>
            </SidebarInset>
          </SidebarProvider>
        ),
        expectedText: "Dashboard",
      },
    ];

    for (const { name, element, expectedText } of cases) {
      const html = renderToString(element);
      expect(html, `SSR output for ${name} should include "${expectedText}"`).toContain(expectedText);
    }
  });

  it("supports both asChild and Base UI render prop composition on overlay leaf triggers", () => {
    render(
      <div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" data-testid="dd-aschild">
              Dropdown asChild
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem>Item</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger render={<button type="button" data-testid="dd-render" />}>
            Dropdown render
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem>Item</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <AlertDialog>
          <AlertDialogTrigger asChild>
            <button type="button" data-testid="ad-aschild">
              Alert asChild
            </button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogTitle>Confirm</AlertDialogTitle>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog>
          <AlertDialogTrigger render={<button type="button" data-testid="ad-render" />}>
            Alert render
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogTitle>Confirm</AlertDialogTitle>
          </AlertDialogContent>
        </AlertDialog>

        <HoverCard>
          <HoverCardTrigger asChild>
            <a href="#profile" data-testid="hc-aschild">
              Hover asChild
            </a>
          </HoverCardTrigger>
          <HoverCardContent>Details</HoverCardContent>
        </HoverCard>

        <HoverCard>
          <HoverCardTrigger
            render={(props) => (
              <a {...props} href="#profile2" data-testid="hc-render">
                Hover render
              </a>
            )}
          />
          <HoverCardContent>Details</HoverCardContent>
        </HoverCard>

        <NavigationMenu>
          <NavigationMenuList>
            <NavigationMenuItem>
              <NavigationMenuLink asChild>
                <a href="#nav-aschild" data-testid="nav-aschild">
                  Nav asChild
                </a>
              </NavigationMenuLink>
            </NavigationMenuItem>
            <NavigationMenuItem>
              <NavigationMenuLink
                render={(props) => (
                  <a {...props} href="#nav-render" data-testid="nav-render">
                    Nav render
                  </a>
                )}
              />
            </NavigationMenuItem>
          </NavigationMenuList>
        </NavigationMenu>

        <SidebarProvider defaultOpen>
          <Sidebar>
            <SidebarContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton asChild>
                    <a href="#home" data-testid="sb-aschild">
                      Sidebar Link
                    </a>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarContent>
          </Sidebar>
        </SidebarProvider>
      </div>
    );

    expect(screen.getByTestId("dd-aschild").tagName).toBe("BUTTON");
    expect(screen.getByTestId("dd-render").tagName).toBe("BUTTON");
    expect(screen.getByTestId("ad-aschild").tagName).toBe("BUTTON");
    expect(screen.getByTestId("ad-render").tagName).toBe("BUTTON");
    expect(screen.getByTestId("hc-aschild").tagName).toBe("A");
    expect(screen.getByTestId("hc-render").tagName).toBe("A");
    expect(screen.getByTestId("nav-aschild").tagName).toBe("A");
    expect(screen.getByTestId("nav-render").tagName).toBe("A");
    expect(screen.getByTestId("sb-aschild").tagName).toBe("A");
    expect(typeof useSidebar).toBe("function");
  });

  it("renders isolated widget leaves (input-otp, resizable, sonner) in SSR and exposes drop-in Sonner aliases", () => {
    expect(SonnerToaster).toBe(Toaster);
    expect(Sonner).toBe(Toaster);

    const otpHtml = renderToString(
      <InputOTP maxLength={4}>
        <InputOTPGroup>
          <InputOTPSlot index={0} />
          <InputOTPSlot index={1} />
        </InputOTPGroup>
        <InputOTPSeparator />
        <InputOTPGroup>
          <InputOTPSlot index={2} />
          <InputOTPSlot index={3} />
        </InputOTPGroup>
      </InputOTP>
    );
    expect(otpHtml).toContain("input");

    const resizableHtml = renderToString(
      <ResizablePanelGroup orientation="horizontal">
        <ResizablePanel defaultSize={50}>Left Pane</ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel defaultSize={50}>Right Pane</ResizablePanel>
      </ResizablePanelGroup>
    );
    expect(resizableHtml).toContain("Left Pane");
    expect(resizableHtml).toContain("Right Pane");

    const sonnerHtml = renderToString(<SonnerToaster theme="light" />);
    expect(sonnerHtml).toBeDefined();
  });

  const hasCompiledLeaves = existsSync(join(UI_LEAVES_DIR, "dropdown-menu/index.js"));
  it.skipIf(!hasCompiledLeaves)(
    "loads compiled dist/leaves/<leaf>/index.js ESM bundles cleanly for all 8 Base UI overlays and 3 widget leaves",
    async () => {
      const expectedExports: Record<string, string[]> = {
        "dropdown-menu": ["DropdownMenu", "DropdownMenuTrigger", "DropdownMenuContent", "DropdownMenuItem"],
        "alert-dialog": ["AlertDialog", "AlertDialogTrigger", "AlertDialogContent", "AlertDialogAction"],
        "context-menu": ["ContextMenu", "ContextMenuTrigger", "ContextMenuContent", "ContextMenuItem"],
        menubar: ["Menubar", "MenubarMenu", "MenubarTrigger", "MenubarContent", "MenubarItem"],
        "navigation-menu": ["NavigationMenu", "NavigationMenuList", "NavigationMenuTrigger", "NavigationMenuLink"],
        "hover-card": ["HoverCard", "HoverCardTrigger", "HoverCardContent"],
        "scroll-area": ["ScrollArea", "ScrollBar"],
        sidebar: ["Sidebar", "SidebarProvider", "useSidebar", "SidebarMenu", "SidebarMenuButton", "SidebarTrigger"],
        "input-otp": ["InputOTP", "InputOTPGroup", "InputOTPSlot", "InputOTPSeparator"],
        resizable: ["ResizablePanelGroup", "ResizablePanel", "ResizableHandle"],
        sonner: ["Toaster", "SonnerToaster", "Sonner"],
      };

      for (const [leaf, symbols] of Object.entries(expectedExports)) {
        const modUrl = pathToFileURL(join(UI_LEAVES_DIR, leaf, "index.js")).href;
        const mod = (await import(modUrl)) as Record<string, unknown>;
        for (const sym of symbols) {
          expect(mod[sym], `Compiled leaf "${leaf}" must export "${sym}"`).toBeDefined();
        }
      }
    }
  );
});
