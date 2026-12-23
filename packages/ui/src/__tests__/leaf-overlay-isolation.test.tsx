import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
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
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "../overlays/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../overlays/dropdown-menu";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "../overlays/hover-card";
import {
  Menubar,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarSeparator,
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
import { ConfirmDialog } from "../overlays/confirm-dialog";
import { CreateEntityPanel } from "../overlays/create-entity-panel";
import { DiagnosticQuiz } from "../overlays/diagnostic-quiz";
import { FilterSelect } from "../forms/filter-select";
import { LanguageToggle } from "../core/language-toggle";
import { PersonaDropdown } from "../navigation/persona-dropdown";
import { RoleEmptyState } from "../feedback/role-empty-state";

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

        <ContextMenu>
          <ContextMenuTrigger asChild>
            <span data-testid="cm-aschild">Context asChild</span>
          </ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem>Inspect</ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>

        <ContextMenu>
          <ContextMenuTrigger render={<section data-testid="cm-render" />}>
            Context render
          </ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem>Inspect</ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>

        <Menubar>
          <MenubarMenu>
            <MenubarTrigger asChild>
              <button type="button" data-testid="mb-aschild">
                Menubar asChild
              </button>
            </MenubarTrigger>
            <MenubarContent>
              <MenubarItem>New</MenubarItem>
            </MenubarContent>
          </MenubarMenu>
          <MenubarMenu>
            <MenubarTrigger render={<button type="button" data-testid="mb-render" />}>
              Menubar render
            </MenubarTrigger>
            <MenubarContent>
              <MenubarItem>Open</MenubarItem>
            </MenubarContent>
          </MenubarMenu>
        </Menubar>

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
    expect(screen.getByTestId("cm-aschild").tagName).toBe("SPAN");
    expect(screen.getByTestId("cm-render").tagName).toBe("SECTION");
    expect(screen.getByTestId("mb-aschild").tagName).toBe("BUTTON");
    expect(screen.getByTestId("mb-render").tagName).toBe("BUTTON");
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
        "confirm-dialog": ["ConfirmDialog"],
        "create-entity-panel": ["CreateEntityPanel"],
        "diagnostic-quiz": ["DiagnosticQuiz"],
        "filter-select": ["FilterSelect"],
        "language-toggle": ["LanguageToggle", "DEFAULT_LANGUAGES"],
        "persona-dropdown": ["PersonaDropdown"],
        "role-empty-state": ["RoleEmptyState"],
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

  it("renders all 7 newly exposed Base UI composite leaves cleanly via SSR renderToString", () => {
    expect(() =>
      renderToString(
        <ConfirmDialog open={false} onOpenChange={() => {}} title="Delete?" onConfirm={() => {}} />
      )
    ).not.toThrow();
    expect(() =>
      renderToString(
        <CreateEntityPanel open={false} onOpenChange={() => {}} title="Create">
          Body
        </CreateEntityPanel>
      )
    ).not.toThrow();
    expect(() =>
      renderToString(
        <DiagnosticQuiz open={false} onOpenChange={() => {}} questions={[]} onComplete={() => {}} />
      )
    ).not.toThrow();
    expect(
      renderToString(
        <FilterSelect
          options={[{ value: "active", label: "Active" }]}
          value="active"
          onChange={() => {}}
        />
      )
    ).toContain("Active");
    expect(renderToString(<LanguageToggle language="en" setLanguage={() => {}} />)).toContain("EN");
    expect(
      renderToString(
        <PersonaDropdown
          personas={[{ id: "ops", title: "Operations Lead" }]}
          activePersonaId="ops"
          onSelectPersona={() => {}}
        />
      )
    ).toContain("Operations Lead");
    expect(renderToString(<RoleEmptyState title="No items assigned" />)).toContain(
      "No items assigned"
    );
  });

  it("preserves full BaseUiSeparatorProps (ref, orientation, data-*, render, string & function className) on menu separators", () => {
    const menubarRef = React.createRef<HTMLDivElement>();
    const dropdownRef = React.createRef<HTMLDivElement>();
    const contextRef = React.createRef<HTMLDivElement>();

    render(
      <div>
        <MenubarSeparator
          ref={menubarRef}
          orientation="vertical"
          data-testid="menubar-sep"
          className={(state) => (state.orientation === "vertical" ? "custom-menubar-vert" : "custom-menubar-horiz")}
        />
        <DropdownMenuSeparator
          ref={dropdownRef}
          orientation="horizontal"
          data-testid="dropdown-sep"
          className="custom-dropdown-str"
        />
        <DropdownMenuSeparator
          orientation="vertical"
          data-testid="dropdown-sep-fn"
          render={<hr />}
          className={(state) => (state.orientation === "vertical" ? "custom-dropdown-vert" : "custom-dropdown-horiz")}
        />
        <ContextMenuSeparator
          ref={contextRef}
          orientation="vertical"
          data-testid="context-sep"
          className={(state) => (state.orientation === "vertical" ? "custom-context-vert" : "custom-context-horiz")}
        />
      </div>
    );

    const menubarSep = screen.getByTestId("menubar-sep");
    expect(menubarRef.current).toBe(menubarSep);
    expect(menubarSep).toHaveAttribute("aria-orientation", "vertical");
    expect(menubarSep.className).toContain("custom-menubar-vert");
    expect(menubarSep.className).toContain("bg-muted");

    const dropdownSep = screen.getByTestId("dropdown-sep");
    expect(dropdownRef.current).toBe(dropdownSep);
    expect(dropdownSep.className).toContain("custom-dropdown-str");

    const dropdownSepFn = screen.getByTestId("dropdown-sep-fn");
    expect(dropdownSepFn.tagName).toBe("HR");
    expect(dropdownSepFn.className).toContain("custom-dropdown-vert");

    const contextSep = screen.getByTestId("context-sep");
    expect(contextRef.current).toBe(contextSep);
    expect(contextSep).toHaveAttribute("aria-orientation", "vertical");
    expect(contextSep.className).toContain("custom-context-vert");
    expect(contextSep.className).toContain("bg-border");
  });

  it.skipIf(!hasCompiledLeaves)(
    "shares toast store and ToastItemContext across isolated compiled @abeta.dev/ui/toaster, /hooks/use-toast, and /toast leaves",
    async () => {
      const toasterMod = (await import(
        pathToFileURL(join(UI_LEAVES_DIR, "toaster/index.js")).href
      )) as { Toaster: React.ComponentType };
      const useToastMod = (await import(
        pathToFileURL(join(REPO_ROOT, "packages/ui/dist/hooks/use-toast.js")).href
      )) as {
        toast: (props: {
          title?: React.ReactNode;
          description?: React.ReactNode;
          action?: React.ReactElement;
        }) => { id: string; dismiss: () => void };
      };
      const toastMod = (await import(
        pathToFileURL(join(UI_LEAVES_DIR, "toast/index.js")).href
      )) as {
        ToastAction: React.ComponentType<{
          altText: string;
          onClick?: () => void;
          children?: React.ReactNode;
        }>;
      };

      const onUndo = vi.fn();
      const CompiledToaster = toasterMod.Toaster;
      const CompiledToastAction = toastMod.ToastAction;
      let handle: { id: string; dismiss: () => void } | undefined;

      try {
        render(<CompiledToaster />);
        act(() => {
          handle = useToastMod.toast({
            title: "Cross-leaf toast",
            description: "Delivered across isolated leaves",
            action: (
              <CompiledToastAction altText="Undo action" onClick={onUndo}>
                Undo
              </CompiledToastAction>
            ),
          });
        });

        expect(screen.getByText("Cross-leaf toast")).toBeInTheDocument();
        expect(screen.getByText("Delivered across isolated leaves")).toBeInTheDocument();

        act(() => {
          screen.getByRole("button", { name: "Undo" }).click();
        });

        expect(onUndo).toHaveBeenCalledTimes(1);
        expect(screen.queryByText("Cross-leaf toast")).not.toBeInTheDocument();
      } finally {
        act(() => {
          handle?.dismiss();
        });
      }
    }
  );
});
