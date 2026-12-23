"use client";

import * as React from "react";
import { ContextMenu as ContextMenuPrimitive } from "@base-ui/react/context-menu";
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
} from "./menu-styles";

const ContextMenuGroupContext = React.createContext(false);

export interface ContextMenuProps {
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean, eventDetails?: ContextMenuPrimitive.Root.ChangeEventDetails) => void) | undefined;
  onOpenChangeComplete?: ((open: boolean) => void) | undefined;
  disabled?: boolean | undefined;
  dir?: "ltr" | "rtl" | undefined;
  modal?: boolean | undefined;
  children?: React.ReactNode;
}

const ContextMenu = ({ onOpenChange, dir: _dir, modal: _modal, ...props }: ContextMenuProps) => {
  const handleOpenChange = React.useMemo(() => wrapBoolChange(onOpenChange), [onOpenChange]);
  return (
    <ContextMenuPrimitive.Root
      {...props}
      {...(handleOpenChange !== undefined ? { onOpenChange: handleOpenChange } : {})}
    />
  );
};
ContextMenu.displayName = "ContextMenu";

export interface ContextMenuTriggerProps
  extends Omit<React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Trigger>, "render">,
    AsChildRenderProps<Record<string, unknown>, ContextMenuPrimitive.Trigger.State> {}

const ContextMenuTrigger = React.forwardRef<HTMLDivElement, ContextMenuTriggerProps>(
  ({ asChild, render, children, ...props }, ref) => {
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
      <ContextMenuPrimitive.Trigger
        ref={ref}
        render={stateRender as ContextMenuPrimitive.Trigger.Props["render"]}
        {...props}
      >
        {resolved.children}
      </ContextMenuPrimitive.Trigger>
    );
  }
);
ContextMenuTrigger.displayName = "ContextMenuTrigger";

const ContextMenuGroup = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Group>
>(({ children, ...props }, ref) => (
  <ContextMenuGroupContext.Provider value={true}>
    <ContextMenuPrimitive.Group ref={ref} {...props}>
      {children}
    </ContextMenuPrimitive.Group>
  </ContextMenuGroupContext.Provider>
));
ContextMenuGroup.displayName = "ContextMenuGroup";

export interface ContextMenuPortalProps
  extends React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Portal> {
  forceMount?: boolean | undefined;
}

const ContextMenuPortal = ({ forceMount, keepMounted, ...props }: ContextMenuPortalProps) => (
  <ContextMenuPrimitive.Portal
    {...props}
    {...((keepMounted ?? forceMount) !== undefined ? { keepMounted: keepMounted ?? forceMount } : {})}
  />
);
ContextMenuPortal.displayName = "ContextMenuPortal";

export interface ContextMenuSubProps {
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean, eventDetails?: ContextMenuPrimitive.SubmenuRoot.ChangeEventDetails) => void) | undefined;
  disabled?: boolean | undefined;
  children?: React.ReactNode;
}

const ContextMenuSub = ({ onOpenChange, ...props }: ContextMenuSubProps) => {
  const handleOpenChange = React.useMemo(() => wrapBoolChange(onOpenChange), [onOpenChange]);
  return (
    <ContextMenuPrimitive.SubmenuRoot
      {...props}
      {...(handleOpenChange !== undefined ? { onOpenChange: handleOpenChange } : {})}
    />
  );
};
ContextMenuSub.displayName = "ContextMenuSub";

export interface ContextMenuRadioGroupProps
  extends Omit<
    React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.RadioGroup>,
    "value" | "defaultValue" | "onValueChange"
  > {
  value?: string | undefined;
  defaultValue?: string | undefined;
  onValueChange?: ((value: string, eventDetails?: ContextMenuPrimitive.RadioGroup.ChangeEventDetails) => void) | undefined;
}

const ContextMenuRadioGroup = React.forwardRef<HTMLDivElement, ContextMenuRadioGroupProps>(
  ({ onValueChange, children, ...props }, ref) => {
    const handleValueChange = React.useMemo(() => wrapValueChange(onValueChange), [onValueChange]);
    return (
      <ContextMenuGroupContext.Provider value={true}>
        <ContextMenuPrimitive.RadioGroup
          ref={ref}
          {...props}
          {...(handleValueChange !== undefined ? { onValueChange: handleValueChange } : {})}
        >
          {children}
        </ContextMenuPrimitive.RadioGroup>
      </ContextMenuGroupContext.Provider>
    );
  }
);
ContextMenuRadioGroup.displayName = "ContextMenuRadioGroup";

export interface ContextMenuSubTriggerProps
  extends Omit<React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.SubmenuTrigger>, "render">,
    AsChildRenderProps<Record<string, unknown>, ContextMenuPrimitive.SubmenuTrigger.State> {
  inset?: boolean | undefined;
}

const ContextMenuSubTrigger = React.forwardRef<HTMLDivElement, ContextMenuSubTriggerProps>(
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
      <ContextMenuPrimitive.SubmenuTrigger
        ref={ref}
        render={stateRender as ContextMenuPrimitive.SubmenuTrigger.Props["render"]}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        className={cn(MENU_SUB_TRIGGER_CLASS, inset && "pl-8", className)}
        {...props}
      >
        {resolved.children}
        {!asChild && <ChevronRight className="ml-auto h-4 w-4" />}
      </ContextMenuPrimitive.SubmenuTrigger>
    );
  }
);
ContextMenuSubTrigger.displayName = "ContextMenuSubTrigger";

export interface ContextMenuSubContentProps
  extends Omit<React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Popup>, "render">,
    AsChildRenderProps<Record<string, unknown>, ContextMenuPrimitive.Popup.State> {
  side?: ContextMenuPrimitive.Positioner.Props["side"];
  align?: ContextMenuPrimitive.Positioner.Props["align"];
  sideOffset?: ContextMenuPrimitive.Positioner.Props["sideOffset"];
}

const ContextMenuSubContent = React.forwardRef<HTMLDivElement, ContextMenuSubContentProps>(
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
      <ContextMenuPrimitive.Portal>
        <ContextMenuPrimitive.Positioner side={side} align={align} sideOffset={sideOffset} className="z-50">
          <ContextMenuPrimitive.Popup
            ref={ref}
            render={stateRender as ContextMenuPrimitive.Popup.Props["render"]}
            className={cn(MENU_SUB_CONTENT_CLASS, "origin-[var(--transform-origin)]", className)}
            {...props}
          >
            {resolved.children}
          </ContextMenuPrimitive.Popup>
        </ContextMenuPrimitive.Positioner>
      </ContextMenuPrimitive.Portal>
    );
  }
);
ContextMenuSubContent.displayName = "ContextMenuSubContent";

export interface ContextMenuContentProps
  extends Omit<React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Popup>, "render">,
    AsChildRenderProps<Record<string, unknown>, ContextMenuPrimitive.Popup.State> {
  sideOffset?: ContextMenuPrimitive.Positioner.Props["sideOffset"];
  alignOffset?: ContextMenuPrimitive.Positioner.Props["alignOffset"];
  keepMounted?: boolean | undefined;
  forceMount?: boolean | undefined;
}

const ContextMenuContent = React.forwardRef<HTMLDivElement, ContextMenuContentProps>(
  ({ className, style, sideOffset, alignOffset, keepMounted, forceMount, asChild, render, children, ...props }, ref) => {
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
      defaultProps: { "data-slot": "context-menu-content" },
    });
    const mergedStyle: React.CSSProperties | ((state: ContextMenuPrimitive.Popup.State) => React.CSSProperties | undefined) =
      typeof style === "function"
        ? (state) => ({
            "--radix-context-menu-content-available-height": "var(--available-height)",
            ...style(state),
          } as React.CSSProperties)
        : ({
            "--radix-context-menu-content-available-height": "var(--available-height)",
            ...style,
          } as React.CSSProperties);

    return (
      <ContextMenuPrimitive.Portal
        {...(resolvedKeepMounted !== undefined ? { keepMounted: resolvedKeepMounted } : {})}
      >
        <ContextMenuPrimitive.Positioner
          className="z-50"
          {...(sideOffset !== undefined ? { sideOffset } : {})}
          {...(alignOffset !== undefined ? { alignOffset } : {})}
        >
          <ContextMenuPrimitive.Popup
            ref={ref}
            render={stateRender as ContextMenuPrimitive.Popup.Props["render"]}
            style={mergedStyle}
            className={cn(
              "z-50 max-h-[var(--available-height,80vh)] min-w-[8rem] overflow-y-auto overflow-x-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 origin-[var(--transform-origin)]",
              className
            )}
            {...props}
          >
            {resolved.children}
          </ContextMenuPrimitive.Popup>
        </ContextMenuPrimitive.Positioner>
      </ContextMenuPrimitive.Portal>
    );
  }
);
ContextMenuContent.displayName = "ContextMenuContent";

export interface ContextMenuItemProps
  extends Omit<React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Item>, "render" | "onSelect">,
    AsChildRenderProps<Record<string, unknown>, ContextMenuPrimitive.Item.State> {
  inset?: boolean | undefined;
  onSelect?: ((event: Event) => void) | undefined;
}

const ContextMenuItem = React.forwardRef<HTMLDivElement, ContextMenuItemProps>(
  ({ className, inset, asChild, render, children, nativeButton, onClick, onSelect, ...props }, ref) => {
    const resolved = resolveBaseUiRender({
      asChild,
      render,
      children,
      nativeButton,
      defaultNativeButton: false,
    });
    const handleClick: ContextMenuPrimitive.Item.Props["onClick"] = (event) => {
      onClick?.(event);
      if (onSelect) {
        onSelect(event.nativeEvent);
      }
      if (event.defaultPrevented || event.nativeEvent.defaultPrevented) {
        if (
          "preventBaseUIHandler" in event &&
          typeof (event as { preventBaseUIHandler?: unknown }).preventBaseUIHandler === "function"
        ) {
          (event as { preventBaseUIHandler: () => void }).preventBaseUIHandler();
        }
      }
    };
    return (
      <ContextMenuPrimitive.Item
        ref={ref}
        onClick={handleClick}
        {...(resolved.render !== undefined
          ? { render: resolved.render as ContextMenuPrimitive.Item.Props["render"] }
          : {})}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        className={cn(MENU_ITEM_CLASS, inset && "pl-8", className)}
        {...props}
      >
        {resolved.children}
      </ContextMenuPrimitive.Item>
    );
  }
);
ContextMenuItem.displayName = "ContextMenuItem";

export interface ContextMenuCheckboxItemProps
  extends Omit<
      React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.CheckboxItem>,
      "checked" | "onCheckedChange" | "render" | "onSelect"
    >,
    AsChildRenderProps<Record<string, unknown>, ContextMenuPrimitive.CheckboxItem.State> {
  checked?: boolean | "indeterminate" | undefined;
  onCheckedChange?: ((checked: boolean, eventDetails?: ContextMenuPrimitive.CheckboxItem.ChangeEventDetails) => void) | undefined;
  onSelect?: ((event: Event) => void) | undefined;
}

const ContextMenuCheckboxItem = React.forwardRef<HTMLDivElement, ContextMenuCheckboxItemProps>(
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
      getDataState: (state: ContextMenuPrimitive.CheckboxItem.State) =>
        checked === "indeterminate" ? "indeterminate" : checkedDataState(state),
    });
    const handleClick: ContextMenuPrimitive.CheckboxItem.Props["onClick"] =
      onClick || onSelect
        ? (event) => {
            onClick?.(event);
            onSelect?.(event.nativeEvent);
            preventBaseUiIfDefaultPrevented(event);
          }
        : undefined;
    const normalizedChecked = checked === "indeterminate" ? false : checked;
    return (
      <ContextMenuPrimitive.CheckboxItem
        ref={ref}
        render={stateRender as ContextMenuPrimitive.CheckboxItem.Props["render"]}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        className={cn(MENU_CHOICE_ITEM_CLASS, className)}
        {...(normalizedChecked !== undefined ? { checked: normalizedChecked } : {})}
        {...(handleCheckedChange !== undefined ? { onCheckedChange: handleCheckedChange } : {})}
        {...(handleClick !== undefined ? { onClick: handleClick } : {})}
        {...props}
      >
        {!asChild && (
          <span className={MENU_INDICATOR_SLOT_CLASS}>
            <ContextMenuPrimitive.CheckboxItemIndicator>
              <Check className="h-4 w-4" />
            </ContextMenuPrimitive.CheckboxItemIndicator>
          </span>
        )}
        {resolved.children}
      </ContextMenuPrimitive.CheckboxItem>
    );
  }
);
ContextMenuCheckboxItem.displayName = "ContextMenuCheckboxItem";

export interface ContextMenuRadioItemProps
  extends Omit<React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.RadioItem>, "render" | "onSelect">,
    AsChildRenderProps<Record<string, unknown>, ContextMenuPrimitive.RadioItem.State> {
  onSelect?: ((event: Event) => void) | undefined;
}

const ContextMenuRadioItem = React.forwardRef<HTMLDivElement, ContextMenuRadioItemProps>(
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
    const handleClick: ContextMenuPrimitive.RadioItem.Props["onClick"] =
      onClick || onSelect
        ? (event) => {
            onClick?.(event);
            onSelect?.(event.nativeEvent);
            preventBaseUiIfDefaultPrevented(event);
          }
        : undefined;
    return (
      <ContextMenuPrimitive.RadioItem
        ref={ref}
        render={stateRender as ContextMenuPrimitive.RadioItem.Props["render"]}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        className={cn(MENU_CHOICE_ITEM_CLASS, className)}
        {...(handleClick !== undefined ? { onClick: handleClick } : {})}
        {...props}
      >
        {!asChild && (
          <span className={MENU_INDICATOR_SLOT_CLASS}>
            <ContextMenuPrimitive.RadioItemIndicator>
              <Circle className="h-4 w-4 fill-current" />
            </ContextMenuPrimitive.RadioItemIndicator>
          </span>
        )}
        {resolved.children}
      </ContextMenuPrimitive.RadioItem>
    );
  }
);
ContextMenuRadioItem.displayName = "ContextMenuRadioItem";

export interface ContextMenuLabelProps extends React.HTMLAttributes<HTMLDivElement> {
  inset?: boolean | undefined;
}

const ContextMenuLabel = React.forwardRef<HTMLDivElement, ContextMenuLabelProps>(
  ({ className, inset, ...props }, ref) => {
    const insideGroup = React.useContext(ContextMenuGroupContext);
    const mergedClass = cn(
      "px-2 py-1.5 text-sm font-semibold text-foreground",
      inset && "pl-8",
      className
    );
    if (insideGroup) {
      return <ContextMenuPrimitive.GroupLabel ref={ref} className={mergedClass} {...props} />;
    }
    return <div ref={ref} className={mergedClass} {...props} />;
  }
);
ContextMenuLabel.displayName = "ContextMenuLabel";

const ContextMenuSeparator = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <ContextMenuPrimitive.Separator
    ref={ref}
    className={cn("-mx-1 my-1 h-px bg-border", className)}
    {...props}
  />
));
ContextMenuSeparator.displayName = "ContextMenuSeparator";

const ContextMenuShortcut = ({ className, ...props }: React.HTMLAttributes<HTMLSpanElement>) => (
  <span className={cn(MENU_SHORTCUT_CLASS, className)} {...props} />
);
ContextMenuShortcut.displayName = "ContextMenuShortcut";

export {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuCheckboxItem,
  ContextMenuRadioItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuGroup,
  ContextMenuPortal,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuRadioGroup,
};
