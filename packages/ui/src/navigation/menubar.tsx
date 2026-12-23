"use client";

import * as React from "react";
import { Menubar as BaseMenubar } from "@base-ui/react/menubar";
import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import { Check, ChevronRight, Circle } from "lucide-react";

import { cn } from "../lib/utils";
import {
  type AsChildRenderProps,
  checkedDataState,
  createStateRender,
  openDataState,
  preventBaseUiIfDefaultPrevented,
  resolveBaseUiRender,
  wrapBoolChange,
  wrapValueChange,
} from "../internal/base-ui-compat";
import {
  MENU_CHOICE_ITEM_CLASS,
  MENU_INDICATOR_SLOT_CLASS,
  MENU_ITEM_CLASS,
  MENU_SHORTCUT_CLASS,
  MENU_SUB_CONTENT_CLASS,
  MENU_SUB_TRIGGER_CLASS,
} from "../overlays/menu-styles";

const MenubarGroupContext = React.createContext(false);

export interface MenubarMenuProps {
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean, eventDetails?: MenuPrimitive.Root.ChangeEventDetails) => void) | undefined;
  disabled?: boolean | undefined;
  value?: string | undefined;
  children?: React.ReactNode;
}

function MenubarMenu({ onOpenChange, value: _value, ...props }: MenubarMenuProps) {
  const handleOpenChange = React.useMemo(() => wrapBoolChange(onOpenChange), [onOpenChange]);
  return (
    <MenuPrimitive.Root
      {...props}
      {...(handleOpenChange !== undefined ? { onOpenChange: handleOpenChange } : {})}
    />
  );
}
MenubarMenu.displayName = "MenubarMenu";

function MenubarGroup({
  children,
  ...props
}: React.ComponentPropsWithoutRef<typeof MenuPrimitive.Group>) {
  return (
    <MenubarGroupContext.Provider value={true}>
      <MenuPrimitive.Group {...props}>{children}</MenuPrimitive.Group>
    </MenubarGroupContext.Provider>
  );
}
MenubarGroup.displayName = "MenubarGroup";

export interface MenubarPortalProps
  extends React.ComponentPropsWithoutRef<typeof MenuPrimitive.Portal> {
  forceMount?: boolean | undefined;
}

function MenubarPortal({ forceMount, keepMounted, ...props }: MenubarPortalProps) {
  return (
    <MenuPrimitive.Portal
      {...props}
      {...((keepMounted ?? forceMount) !== undefined ? { keepMounted: keepMounted ?? forceMount } : {})}
    />
  );
}
MenubarPortal.displayName = "MenubarPortal";

export interface MenubarRadioGroupProps
  extends Omit<
    React.ComponentPropsWithoutRef<typeof MenuPrimitive.RadioGroup>,
    "value" | "defaultValue" | "onValueChange"
  > {
  value?: string | undefined;
  defaultValue?: string | undefined;
  onValueChange?: ((value: string, eventDetails?: MenuPrimitive.RadioGroup.ChangeEventDetails) => void) | undefined;
}

function MenubarRadioGroup({ onValueChange, children, ...props }: MenubarRadioGroupProps) {
  const handleValueChange = React.useMemo(() => wrapValueChange(onValueChange), [onValueChange]);
  return (
    <MenubarGroupContext.Provider value={true}>
      <MenuPrimitive.RadioGroup
        {...props}
        {...(handleValueChange !== undefined ? { onValueChange: handleValueChange } : {})}
      >
        {children}
      </MenuPrimitive.RadioGroup>
    </MenubarGroupContext.Provider>
  );
}
MenubarRadioGroup.displayName = "MenubarRadioGroup";

export interface MenubarSubProps {
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean, eventDetails?: MenuPrimitive.SubmenuRoot.ChangeEventDetails) => void) | undefined;
  disabled?: boolean | undefined;
  children?: React.ReactNode;
}

function MenubarSub({ onOpenChange, ...props }: MenubarSubProps) {
  const handleOpenChange = React.useMemo(() => wrapBoolChange(onOpenChange), [onOpenChange]);
  return (
    <MenuPrimitive.SubmenuRoot
      data-slot="menubar-sub"
      {...props}
      {...(handleOpenChange !== undefined ? { onOpenChange: handleOpenChange } : {})}
    />
  );
}
MenubarSub.displayName = "MenubarSub";

export interface MenubarProps extends React.ComponentPropsWithoutRef<typeof BaseMenubar> {
  /** Radix-compatible alias for `loopFocus`. */
  loop?: boolean | undefined;
  dir?: "ltr" | "rtl" | undefined;
}

const Menubar = React.forwardRef<HTMLDivElement, MenubarProps>(
  ({ className, loop, loopFocus, dir: _dir, ...props }, ref) => {
    const resolvedLoopFocus = loopFocus ?? loop;
    return (
      <BaseMenubar
        ref={ref}
        {...(resolvedLoopFocus !== undefined ? { loopFocus: resolvedLoopFocus } : {})}
        className={cn(
          "flex h-9 items-center space-x-1 rounded-md border bg-background p-1 shadow-sm",
          className
        )}
        {...props}
      />
    );
  }
);
Menubar.displayName = "Menubar";

export interface MenubarTriggerProps
  extends Omit<React.ComponentPropsWithoutRef<typeof MenuPrimitive.Trigger>, "render">,
    AsChildRenderProps<Record<string, unknown>, MenuPrimitive.Trigger.State> {}

const MenubarTrigger = React.forwardRef<HTMLButtonElement, MenubarTriggerProps>(
  ({ className, asChild, render, children, nativeButton, ...props }, ref) => {
    const resolved = resolveBaseUiRender({
      asChild,
      render,
      children,
      nativeButton,
      defaultNativeButton: true,
    });
    const stateRender = createStateRender({
      defaultTag: "button",
      render: resolved.render,
      getDataState: openDataState,
    });
    return (
      <MenuPrimitive.Trigger
        ref={ref}
        render={stateRender as MenuPrimitive.Trigger.Props["render"]}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        className={cn(
          "flex cursor-default select-none items-center rounded-sm px-3 py-1 text-sm font-medium outline-none",
          "hover:bg-abeta-accent-hover hover:text-abeta-accent-hover-foreground",
          "focus:bg-abeta-accent-hover focus:text-abeta-accent-hover-foreground",
          "data-[state=open]:bg-abeta-accent-hover data-[state=open]:text-abeta-accent-hover-foreground",
          className
        )}
        {...props}
      >
        {resolved.children}
      </MenuPrimitive.Trigger>
    );
  }
);
MenubarTrigger.displayName = "MenubarTrigger";

export interface MenubarSubTriggerProps
  extends Omit<React.ComponentPropsWithoutRef<typeof MenuPrimitive.SubmenuTrigger>, "render">,
    AsChildRenderProps<Record<string, unknown>, MenuPrimitive.SubmenuTrigger.State> {
  inset?: boolean | undefined;
}

const MenubarSubTrigger = React.forwardRef<HTMLDivElement, MenubarSubTriggerProps>(
  ({ className, inset, children, asChild, render, nativeButton, ...props }, ref) => {
    const resolved = resolveBaseUiRender({
      asChild,
      render,
      children,
      nativeButton,
      defaultNativeButton: false,
    });
    const stateRender = createStateRender({
      defaultTag: "div",
      render: resolved.render,
      getDataState: openDataState,
    });
    return (
      <MenuPrimitive.SubmenuTrigger
        ref={ref}
        render={stateRender as MenuPrimitive.SubmenuTrigger.Props["render"]}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        className={cn(MENU_SUB_TRIGGER_CLASS, inset && "pl-8", className)}
        {...props}
      >
        {resolved.children}
        {!asChild && <ChevronRight className="ml-auto h-4 w-4" />}
      </MenuPrimitive.SubmenuTrigger>
    );
  }
);
MenubarSubTrigger.displayName = "MenubarSubTrigger";

export interface MenubarSubContentProps
  extends Omit<React.ComponentPropsWithoutRef<typeof MenuPrimitive.Popup>, "render">,
    AsChildRenderProps<Record<string, unknown>, MenuPrimitive.Popup.State> {
  side?: MenuPrimitive.Positioner.Props["side"];
  align?: MenuPrimitive.Positioner.Props["align"];
  sideOffset?: MenuPrimitive.Positioner.Props["sideOffset"];
}

const MenubarSubContent = React.forwardRef<HTMLDivElement, MenubarSubContentProps>(
  ({ className, side = "right", align = "start", sideOffset = 4, asChild, render, children, ...props }, ref) => {
    const resolved = resolveBaseUiRender({
      asChild,
      render,
      children,
      defaultNativeButton: false,
    });
    const stateRender = createStateRender({
      defaultTag: "div",
      render: resolved.render,
      getDataState: openDataState,
    });
    return (
      <MenuPrimitive.Portal>
        <MenuPrimitive.Positioner side={side} align={align} sideOffset={sideOffset} className="z-50">
          <MenuPrimitive.Popup
            ref={ref}
            render={stateRender as MenuPrimitive.Popup.Props["render"]}
            className={cn(MENU_SUB_CONTENT_CLASS, "origin-[var(--transform-origin)]", className)}
            {...props}
          >
            {resolved.children}
          </MenuPrimitive.Popup>
        </MenuPrimitive.Positioner>
      </MenuPrimitive.Portal>
    );
  }
);
MenubarSubContent.displayName = "MenubarSubContent";

export interface MenubarContentProps
  extends Omit<React.ComponentPropsWithoutRef<typeof MenuPrimitive.Popup>, "render">,
    AsChildRenderProps<Record<string, unknown>, MenuPrimitive.Popup.State> {
  align?: MenuPrimitive.Positioner.Props["align"];
  alignOffset?: MenuPrimitive.Positioner.Props["alignOffset"];
  sideOffset?: MenuPrimitive.Positioner.Props["sideOffset"];
  side?: MenuPrimitive.Positioner.Props["side"];
  keepMounted?: boolean | undefined;
  forceMount?: boolean | undefined;
}

const MenubarContent = React.forwardRef<HTMLDivElement, MenubarContentProps>(
  (
    {
      className,
      align = "start",
      alignOffset = -4,
      sideOffset = 8,
      side,
      keepMounted,
      forceMount,
      asChild,
      render,
      children,
      ...props
    },
    ref
  ) => {
    const resolvedKeepMounted = keepMounted ?? forceMount;
    const resolved = resolveBaseUiRender({
      asChild,
      render,
      children,
      defaultNativeButton: false,
    });
    const stateRender = createStateRender({
      defaultTag: "div",
      render: resolved.render,
      getDataState: openDataState,
      defaultProps: { "data-slot": "menubar-content" },
    });
    return (
      <MenuPrimitive.Portal
        {...(resolvedKeepMounted !== undefined ? { keepMounted: resolvedKeepMounted } : {})}
      >
        <MenuPrimitive.Positioner
          align={align}
          alignOffset={alignOffset}
          sideOffset={sideOffset}
          className="z-50"
          {...(side !== undefined ? { side } : {})}
        >
          <MenuPrimitive.Popup
            ref={ref}
            render={stateRender as MenuPrimitive.Popup.Props["render"]}
            className={cn(
              "z-50 min-w-[12rem] overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 origin-[var(--transform-origin)]",
              className
            )}
            {...props}
          >
            {resolved.children}
          </MenuPrimitive.Popup>
        </MenuPrimitive.Positioner>
      </MenuPrimitive.Portal>
    );
  }
);
MenubarContent.displayName = "MenubarContent";

export interface MenubarItemProps
  extends Omit<React.ComponentPropsWithoutRef<typeof MenuPrimitive.Item>, "render" | "onSelect">,
    AsChildRenderProps<Record<string, unknown>, MenuPrimitive.Item.State> {
  inset?: boolean | undefined;
  onSelect?: ((event: Event) => void) | undefined;
}

const MenubarItem = React.forwardRef<HTMLDivElement, MenubarItemProps>(
  ({ className, inset, asChild, render, children, nativeButton, onClick, onSelect, ...props }, ref) => {
    const resolved = resolveBaseUiRender({
      asChild,
      render,
      children,
      nativeButton,
      defaultNativeButton: false,
    });
    const handleClick: MenuPrimitive.Item.Props["onClick"] = (event) => {
      onClick?.(event);
      onSelect?.(event.nativeEvent);
      preventBaseUiIfDefaultPrevented(event);
    };
    return (
      <MenuPrimitive.Item
        ref={ref}
        onClick={handleClick}
        {...(resolved.render !== undefined
          ? { render: resolved.render as MenuPrimitive.Item.Props["render"] }
          : {})}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        className={cn(MENU_ITEM_CLASS, inset && "pl-8", className)}
        {...props}
      >
        {resolved.children}
      </MenuPrimitive.Item>
    );
  }
);
MenubarItem.displayName = "MenubarItem";

export interface MenubarCheckboxItemProps
  extends Omit<
      React.ComponentPropsWithoutRef<typeof MenuPrimitive.CheckboxItem>,
      "checked" | "onCheckedChange" | "render" | "onSelect"
    >,
    AsChildRenderProps<Record<string, unknown>, MenuPrimitive.CheckboxItem.State> {
  checked?: boolean | "indeterminate" | undefined;
  onCheckedChange?: ((checked: boolean, eventDetails?: MenuPrimitive.CheckboxItem.ChangeEventDetails) => void) | undefined;
  onSelect?: ((event: Event) => void) | undefined;
}

const MenubarCheckboxItem = React.forwardRef<HTMLDivElement, MenubarCheckboxItemProps>(
  ({ className, children, checked, onCheckedChange, onClick, onSelect, asChild, render, nativeButton, ...props }, ref) => {
    const handleCheckedChange = React.useMemo(
      () => wrapBoolChange(onCheckedChange),
      [onCheckedChange]
    );
    const resolved = resolveBaseUiRender({
      asChild,
      render,
      children,
      nativeButton,
      defaultNativeButton: false,
    });
    const stateRender = createStateRender({
      defaultTag: "div",
      render: resolved.render,
      getDataState: (state: MenuPrimitive.CheckboxItem.State) =>
        checked === "indeterminate" ? "indeterminate" : checkedDataState(state),
    });
    const handleClick: MenuPrimitive.CheckboxItem.Props["onClick"] =
      onClick || onSelect
        ? (event) => {
            onClick?.(event);
            onSelect?.(event.nativeEvent);
            preventBaseUiIfDefaultPrevented(event);
          }
        : undefined;
    const normalizedChecked = checked === "indeterminate" ? false : checked;
    return (
      <MenuPrimitive.CheckboxItem
        ref={ref}
        render={stateRender as MenuPrimitive.CheckboxItem.Props["render"]}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        className={cn(MENU_CHOICE_ITEM_CLASS, className)}
        {...(normalizedChecked !== undefined ? { checked: normalizedChecked } : {})}
        {...(handleCheckedChange !== undefined ? { onCheckedChange: handleCheckedChange } : {})}
        {...(handleClick !== undefined ? { onClick: handleClick } : {})}
        {...props}
      >
        {!asChild && (
          <span className={MENU_INDICATOR_SLOT_CLASS}>
            <MenuPrimitive.CheckboxItemIndicator>
              <Check className="h-4 w-4" />
            </MenuPrimitive.CheckboxItemIndicator>
          </span>
        )}
        {resolved.children}
      </MenuPrimitive.CheckboxItem>
    );
  }
);
MenubarCheckboxItem.displayName = "MenubarCheckboxItem";

export interface MenubarRadioItemProps
  extends Omit<React.ComponentPropsWithoutRef<typeof MenuPrimitive.RadioItem>, "render" | "onSelect">,
    AsChildRenderProps<Record<string, unknown>, MenuPrimitive.RadioItem.State> {
  onSelect?: ((event: Event) => void) | undefined;
}

const MenubarRadioItem = React.forwardRef<HTMLDivElement, MenubarRadioItemProps>(
  ({ className, children, onClick, onSelect, asChild, render, nativeButton, ...props }, ref) => {
    const resolved = resolveBaseUiRender({
      asChild,
      render,
      children,
      nativeButton,
      defaultNativeButton: false,
    });
    const stateRender = createStateRender({
      defaultTag: "div",
      render: resolved.render,
      getDataState: checkedDataState,
    });
    const handleClick: MenuPrimitive.RadioItem.Props["onClick"] =
      onClick || onSelect
        ? (event) => {
            onClick?.(event);
            onSelect?.(event.nativeEvent);
            preventBaseUiIfDefaultPrevented(event);
          }
        : undefined;
    return (
      <MenuPrimitive.RadioItem
        ref={ref}
        render={stateRender as MenuPrimitive.RadioItem.Props["render"]}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        className={cn(MENU_CHOICE_ITEM_CLASS, className)}
        {...(handleClick !== undefined ? { onClick: handleClick } : {})}
        {...props}
      >
        {!asChild && (
          <span className={MENU_INDICATOR_SLOT_CLASS}>
            <MenuPrimitive.RadioItemIndicator>
              <Circle className="h-4 w-4 fill-current" />
            </MenuPrimitive.RadioItemIndicator>
          </span>
        )}
        {resolved.children}
      </MenuPrimitive.RadioItem>
    );
  }
);
MenubarRadioItem.displayName = "MenubarRadioItem";

export interface MenubarLabelProps extends React.HTMLAttributes<HTMLDivElement> {
  inset?: boolean | undefined;
}

const MenubarLabel = React.forwardRef<HTMLDivElement, MenubarLabelProps>(
  ({ className, inset, ...props }, ref) => {
    const insideGroup = React.useContext(MenubarGroupContext);
    const mergedClass = cn("px-2 py-1.5 text-sm font-semibold", inset && "pl-8", className);
    if (insideGroup) {
      return <MenuPrimitive.GroupLabel ref={ref} className={mergedClass} {...props} />;
    }
    return <div ref={ref} className={mergedClass} {...props} />;
  }
);
MenubarLabel.displayName = "MenubarLabel";

const MenubarSeparator = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof MenuPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <MenuPrimitive.Separator
    ref={ref}
    className={cn("-mx-1 my-1 h-px bg-muted", className)}
    {...props}
  />
));
MenubarSeparator.displayName = "MenubarSeparator";

const MenubarShortcut = ({ className, ...props }: React.HTMLAttributes<HTMLSpanElement>) => (
  <span className={cn(MENU_SHORTCUT_CLASS, className)} {...props} />
);
MenubarShortcut.displayName = "MenubarShortcut";

export {
  Menubar,
  MenubarMenu,
  MenubarTrigger,
  MenubarContent,
  MenubarItem,
  MenubarSeparator,
  MenubarLabel,
  MenubarCheckboxItem,
  MenubarRadioGroup,
  MenubarRadioItem,
  MenubarPortal,
  MenubarSubContent,
  MenubarSubTrigger,
  MenubarGroup,
  MenubarSub,
  MenubarShortcut,
};
