"use client";

import * as React from "react";
import { Menu as DropdownMenuPrimitive } from "@base-ui/react/menu";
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
  MENU_SUB_TRIGGER_CLASS,
} from "./menu-styles";

const DropdownMenuGroupContext = React.createContext(false);

export interface DropdownMenuProps {
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean, eventDetails?: DropdownMenuPrimitive.Root.ChangeEventDetails) => void) | undefined;
  onOpenChangeComplete?: ((open: boolean) => void) | undefined;
  modal?: boolean | undefined;
  dir?: "ltr" | "rtl" | undefined;
  loopFocus?: boolean | undefined;
  disabled?: boolean | undefined;
  children?: React.ReactNode;
}

const DropdownMenu = ({ onOpenChange, dir: _dir, ...props }: DropdownMenuProps) => {
  const handleOpenChange = React.useMemo(() => wrapBoolChange(onOpenChange), [onOpenChange]);
  return (
    <DropdownMenuPrimitive.Root
      {...props}
      {...(handleOpenChange !== undefined ? { onOpenChange: handleOpenChange } : {})}
    />
  );
};
DropdownMenu.displayName = "DropdownMenu";

export interface DropdownMenuTriggerProps
  extends Omit<React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Trigger>, "render">,
    AsChildRenderProps<Record<string, unknown>, DropdownMenuPrimitive.Trigger.State> {}

const DropdownMenuTrigger = React.forwardRef<HTMLButtonElement, DropdownMenuTriggerProps>(
  ({ asChild, render, children, nativeButton, ...props }, ref) => {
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
      <DropdownMenuPrimitive.Trigger
        ref={ref}
        render={stateRender as DropdownMenuPrimitive.Trigger.Props["render"]}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        {...props}
      >
        {resolved.children}
      </DropdownMenuPrimitive.Trigger>
    );
  }
);
DropdownMenuTrigger.displayName = "DropdownMenuTrigger";

const DropdownMenuGroup = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Group>
>(({ children, ...props }, ref) => (
  <DropdownMenuGroupContext.Provider value={true}>
    <DropdownMenuPrimitive.Group ref={ref} {...props}>
      {children}
    </DropdownMenuPrimitive.Group>
  </DropdownMenuGroupContext.Provider>
));
DropdownMenuGroup.displayName = "DropdownMenuGroup";

export interface DropdownMenuPortalProps
  extends React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Portal> {
  forceMount?: boolean | undefined;
}

const DropdownMenuPortal = ({ forceMount, keepMounted, ...props }: DropdownMenuPortalProps) => (
  <DropdownMenuPrimitive.Portal
    {...props}
    {...((keepMounted ?? forceMount) !== undefined ? { keepMounted: keepMounted ?? forceMount } : {})}
  />
);
DropdownMenuPortal.displayName = "DropdownMenuPortal";

export interface DropdownMenuSubProps {
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean, eventDetails?: DropdownMenuPrimitive.SubmenuRoot.ChangeEventDetails) => void) | undefined;
  disabled?: boolean | undefined;
  children?: React.ReactNode;
}

const DropdownMenuSub = ({ onOpenChange, ...props }: DropdownMenuSubProps) => {
  const handleOpenChange = React.useMemo(() => wrapBoolChange(onOpenChange), [onOpenChange]);
  return (
    <DropdownMenuPrimitive.SubmenuRoot
      {...props}
      {...(handleOpenChange !== undefined ? { onOpenChange: handleOpenChange } : {})}
    />
  );
};
DropdownMenuSub.displayName = "DropdownMenuSub";

export interface DropdownMenuRadioGroupProps
  extends Omit<
    React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.RadioGroup>,
    "value" | "defaultValue" | "onValueChange"
  > {
  value?: string | undefined;
  defaultValue?: string | undefined;
  onValueChange?: ((value: string, eventDetails?: DropdownMenuPrimitive.RadioGroup.ChangeEventDetails) => void) | undefined;
}

const DropdownMenuRadioGroup = React.forwardRef<HTMLDivElement, DropdownMenuRadioGroupProps>(
  ({ onValueChange, children, ...props }, ref) => {
    const handleValueChange = React.useMemo(() => wrapValueChange(onValueChange), [onValueChange]);
    return (
      <DropdownMenuGroupContext.Provider value={true}>
        <DropdownMenuPrimitive.RadioGroup
          ref={ref}
          {...props}
          {...(handleValueChange !== undefined ? { onValueChange: handleValueChange } : {})}
        >
          {children}
        </DropdownMenuPrimitive.RadioGroup>
      </DropdownMenuGroupContext.Provider>
    );
  }
);
DropdownMenuRadioGroup.displayName = "DropdownMenuRadioGroup";

export interface DropdownMenuSubTriggerProps
  extends Omit<React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.SubmenuTrigger>, "render">,
    AsChildRenderProps<Record<string, unknown>, DropdownMenuPrimitive.SubmenuTrigger.State> {
  inset?: boolean | undefined;
}

const DropdownMenuSubTrigger = React.forwardRef<HTMLDivElement, DropdownMenuSubTriggerProps>(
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
      <DropdownMenuPrimitive.SubmenuTrigger
        ref={ref}
        render={stateRender as DropdownMenuPrimitive.SubmenuTrigger.Props["render"]}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        className={cn(
          MENU_SUB_TRIGGER_CLASS,
          "gap-2 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
          inset && "pl-8",
          className
        )}
        {...props}
      >
        {resolved.children}
        {!asChild && <ChevronRight className="ml-auto" />}
      </DropdownMenuPrimitive.SubmenuTrigger>
    );
  }
);
DropdownMenuSubTrigger.displayName = "DropdownMenuSubTrigger";

export interface DropdownMenuSubContentProps
  extends Omit<React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Popup>, "render">,
    AsChildRenderProps<Record<string, unknown>, DropdownMenuPrimitive.Popup.State> {
  sideOffset?: DropdownMenuPrimitive.Positioner.Props["sideOffset"];
  alignOffset?: DropdownMenuPrimitive.Positioner.Props["alignOffset"];
  side?: DropdownMenuPrimitive.Positioner.Props["side"];
  align?: DropdownMenuPrimitive.Positioner.Props["align"];
}

const DropdownMenuSubContent = React.forwardRef<HTMLDivElement, DropdownMenuSubContentProps>(
  ({ className, sideOffset = 4, alignOffset, side = "right", align = "start", asChild, render, children, ...props }, ref) => {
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
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Positioner
          side={side}
          align={align}
          sideOffset={sideOffset}
          className="z-50"
          {...(alignOffset !== undefined ? { alignOffset } : {})}
        >
          <DropdownMenuPrimitive.Popup
            ref={ref}
            render={stateRender as DropdownMenuPrimitive.Popup.Props["render"]}
            className={cn(
              "z-50 min-w-[8rem] overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-lg",
              className
            )}
            {...props}
          >
            {resolved.children}
          </DropdownMenuPrimitive.Popup>
        </DropdownMenuPrimitive.Positioner>
      </DropdownMenuPrimitive.Portal>
    );
  }
);
DropdownMenuSubContent.displayName = "DropdownMenuSubContent";

export interface DropdownMenuContentProps
  extends Omit<React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Popup>, "render">,
    AsChildRenderProps<Record<string, unknown>, DropdownMenuPrimitive.Popup.State> {
  sideOffset?: DropdownMenuPrimitive.Positioner.Props["sideOffset"];
  align?: DropdownMenuPrimitive.Positioner.Props["align"];
  side?: DropdownMenuPrimitive.Positioner.Props["side"];
  alignOffset?: DropdownMenuPrimitive.Positioner.Props["alignOffset"];
  collisionPadding?: DropdownMenuPrimitive.Positioner.Props["collisionPadding"];
  keepMounted?: boolean | undefined;
  forceMount?: boolean | undefined;
}

const DropdownMenuContent = React.forwardRef<HTMLDivElement, DropdownMenuContentProps>(
  (
    {
      className,
      style,
      sideOffset = 4,
      align,
      side,
      alignOffset,
      collisionPadding,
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
      defaultProps: { "data-slot": "dropdown-menu-content" },
    });
    const mergedStyle: React.CSSProperties | ((state: DropdownMenuPrimitive.Popup.State) => React.CSSProperties | undefined) =
      typeof style === "function"
        ? (state) => ({
            "--radix-dropdown-menu-content-available-height": "var(--available-height)",
            ...style(state),
          } as React.CSSProperties)
        : ({
            "--radix-dropdown-menu-content-available-height": "var(--available-height)",
            ...style,
          } as React.CSSProperties);

    return (
      <DropdownMenuPrimitive.Portal
        {...(resolvedKeepMounted !== undefined ? { keepMounted: resolvedKeepMounted } : {})}
      >
        <DropdownMenuPrimitive.Positioner
          sideOffset={sideOffset}
          className="z-50"
          {...(align !== undefined ? { align } : {})}
          {...(side !== undefined ? { side } : {})}
          {...(alignOffset !== undefined ? { alignOffset } : {})}
          {...(collisionPadding !== undefined ? { collisionPadding } : {})}
        >
          <DropdownMenuPrimitive.Popup
            ref={ref}
            render={stateRender as DropdownMenuPrimitive.Popup.Props["render"]}
            style={mergedStyle}
            className={cn(
              "z-50 max-h-[var(--available-height,80vh)] min-w-[8rem] overflow-y-auto overflow-x-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md animate-in fade-in-0 zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
              className
            )}
            {...props}
          >
            {resolved.children}
          </DropdownMenuPrimitive.Popup>
        </DropdownMenuPrimitive.Positioner>
      </DropdownMenuPrimitive.Portal>
    );
  }
);
DropdownMenuContent.displayName = "DropdownMenuContent";

export interface DropdownMenuItemProps
  extends Omit<React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Item>, "render" | "onSelect">,
    AsChildRenderProps<Record<string, unknown>, DropdownMenuPrimitive.Item.State> {
  inset?: boolean | undefined;
  /** Radix-compatible selection callback triggered when the item is activated. */
  onSelect?: ((event: Event) => void) | undefined;
}

const DropdownMenuItem = React.forwardRef<HTMLDivElement, DropdownMenuItemProps>(
  ({ className, inset, asChild, render, children, nativeButton, onClick, onSelect, ...props }, ref) => {
    const resolved = resolveBaseUiRender({
      asChild,
      render,
      children,
      nativeButton,
      defaultNativeButton: false,
    });
    const handleClick: DropdownMenuPrimitive.Item.Props["onClick"] = (event) => {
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
      <DropdownMenuPrimitive.Item
        ref={ref}
        onClick={handleClick}
        {...(resolved.render !== undefined
          ? { render: resolved.render as DropdownMenuPrimitive.Item.Props["render"] }
          : {})}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        className={cn(
          MENU_ITEM_CLASS,
          "gap-2 transition-colors [&>svg]:size-4 [&>svg]:shrink-0",
          inset && "pl-8",
          className
        )}
        {...props}
      >
        {resolved.children}
      </DropdownMenuPrimitive.Item>
    );
  }
);
DropdownMenuItem.displayName = "DropdownMenuItem";

export interface DropdownMenuCheckboxItemProps
  extends Omit<
      React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.CheckboxItem>,
      "checked" | "onCheckedChange" | "render" | "onSelect"
    >,
    AsChildRenderProps<Record<string, unknown>, DropdownMenuPrimitive.CheckboxItem.State> {
  checked?: boolean | "indeterminate" | undefined;
  onCheckedChange?: ((checked: boolean, eventDetails?: DropdownMenuPrimitive.CheckboxItem.ChangeEventDetails) => void) | undefined;
  onSelect?: ((event: Event) => void) | undefined;
}

const DropdownMenuCheckboxItem = React.forwardRef<HTMLDivElement, DropdownMenuCheckboxItemProps>(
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
      getDataState: (state: DropdownMenuPrimitive.CheckboxItem.State) =>
        checked === "indeterminate" ? "indeterminate" : checkedDataState(state),
    });
    const handleClick: DropdownMenuPrimitive.CheckboxItem.Props["onClick"] =
      onClick || onSelect
        ? (event) => {
            onClick?.(event);
            onSelect?.(event.nativeEvent);
            preventBaseUiIfDefaultPrevented(event);
          }
        : undefined;
    const normalizedChecked = checked === "indeterminate" ? false : checked;
    return (
      <DropdownMenuPrimitive.CheckboxItem
        ref={ref}
        render={stateRender as DropdownMenuPrimitive.CheckboxItem.Props["render"]}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        className={cn(MENU_CHOICE_ITEM_CLASS, "transition-colors", className)}
        {...(normalizedChecked !== undefined ? { checked: normalizedChecked } : {})}
        {...(handleCheckedChange !== undefined ? { onCheckedChange: handleCheckedChange } : {})}
        {...(handleClick !== undefined ? { onClick: handleClick } : {})}
        {...props}
      >
        {!asChild && (
          <span className={MENU_INDICATOR_SLOT_CLASS}>
            <DropdownMenuPrimitive.CheckboxItemIndicator>
              <Check className="h-4 w-4" />
            </DropdownMenuPrimitive.CheckboxItemIndicator>
          </span>
        )}
        {resolved.children}
      </DropdownMenuPrimitive.CheckboxItem>
    );
  }
);
DropdownMenuCheckboxItem.displayName = "DropdownMenuCheckboxItem";

export interface DropdownMenuRadioItemProps
  extends Omit<React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.RadioItem>, "render" | "onSelect">,
    AsChildRenderProps<Record<string, unknown>, DropdownMenuPrimitive.RadioItem.State> {
  onSelect?: ((event: Event) => void) | undefined;
}

const DropdownMenuRadioItem = React.forwardRef<HTMLDivElement, DropdownMenuRadioItemProps>(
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
    const handleClick: DropdownMenuPrimitive.RadioItem.Props["onClick"] =
      onClick || onSelect
        ? (event) => {
            onClick?.(event);
            onSelect?.(event.nativeEvent);
            preventBaseUiIfDefaultPrevented(event);
          }
        : undefined;
    return (
      <DropdownMenuPrimitive.RadioItem
        ref={ref}
        render={stateRender as DropdownMenuPrimitive.RadioItem.Props["render"]}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        className={cn(MENU_CHOICE_ITEM_CLASS, "transition-colors", className)}
        {...(handleClick !== undefined ? { onClick: handleClick } : {})}
        {...props}
      >
        {!asChild && (
          <span className={MENU_INDICATOR_SLOT_CLASS}>
            <DropdownMenuPrimitive.RadioItemIndicator>
              <Circle className="h-2.5 w-2.5 fill-current" />
            </DropdownMenuPrimitive.RadioItemIndicator>
          </span>
        )}
        {resolved.children}
      </DropdownMenuPrimitive.RadioItem>
    );
  }
);
DropdownMenuRadioItem.displayName = "DropdownMenuRadioItem";

export interface DropdownMenuLabelProps extends React.HTMLAttributes<HTMLDivElement> {
  inset?: boolean | undefined;
}

const DropdownMenuLabel = React.forwardRef<HTMLDivElement, DropdownMenuLabelProps>(
  ({ className, inset, ...props }, ref) => {
    const insideGroup = React.useContext(DropdownMenuGroupContext);
    const mergedClass = cn("px-2 py-1.5 text-sm font-semibold", inset && "pl-8", className);
    if (insideGroup) {
      return <DropdownMenuPrimitive.GroupLabel ref={ref} className={mergedClass} {...props} />;
    }
    return <div ref={ref} className={mergedClass} {...props} />;
  }
);
DropdownMenuLabel.displayName = "DropdownMenuLabel";

const DropdownMenuSeparator = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <DropdownMenuPrimitive.Separator
    ref={ref}
    className={cn("-mx-1 my-1 h-px bg-muted", className)}
    {...props}
  />
));
DropdownMenuSeparator.displayName = "DropdownMenuSeparator";

const DropdownMenuShortcut = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement>) => {
  return (
    <span
      className={cn("ml-auto text-xs tracking-widest opacity-60", className)}
      {...props}
    />
  );
};
DropdownMenuShortcut.displayName = "DropdownMenuShortcut";

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuGroup,
  DropdownMenuPortal,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuRadioGroup,
};
