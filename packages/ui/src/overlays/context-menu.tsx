"use client";

import * as React from "react";
import { ContextMenu as ContextMenuPrimitive } from "@base-ui/react/context-menu";
import type { SeparatorProps as BaseUiSeparatorProps } from "@base-ui/react/separator";
import { Check, ChevronRight, Circle, Minus } from "lucide-react";

import { cn } from "../lib/utils";
import { wrapDirection } from "../internal/base-ui-direction";
import * as menuHelpers from "./menu-helpers";
import * as menuStyles from "./menu-styles";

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

const ContextMenu = ({ onOpenChange, dir, modal: _modal, ...props }: ContextMenuProps) => {
  const { guardsRef, handleOpenChange } = menuHelpers.useOverlayDismissRoot(onOpenChange);
  return wrapDirection(
    dir,
    <menuHelpers.OverlayDismissGuardsContext.Provider value={guardsRef}>
      <ContextMenuPrimitive.Root {...props} onOpenChange={handleOpenChange} />
    </menuHelpers.OverlayDismissGuardsContext.Provider>
  );
};
ContextMenu.displayName = "ContextMenu";

export interface ContextMenuTriggerProps
  extends Omit<React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Trigger>, "render">,
    menuHelpers.AsChildRenderProps<Record<string, unknown>, ContextMenuPrimitive.Trigger.State> {}

const ContextMenuTrigger = React.forwardRef<HTMLDivElement, ContextMenuTriggerProps>(
  ({ asChild, render, children, ...props }, ref) => {
    const resolved = menuHelpers.resolveOpenDivRender({ asChild, render, children });
    return (
      <ContextMenuPrimitive.Trigger
        ref={ref}
        render={resolved.render as ContextMenuPrimitive.Trigger.Props["render"]}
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
  const handleOpenChange = React.useMemo(() => menuHelpers.wrapBoolChange(onOpenChange), [onOpenChange]);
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
    const handleValueChange = React.useMemo(() => menuHelpers.wrapValueChange(onValueChange), [onValueChange]);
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
    menuHelpers.AsChildRenderProps<Record<string, unknown>, ContextMenuPrimitive.SubmenuTrigger.State> {
  inset?: boolean | undefined;
}

const ContextMenuSubTrigger = React.forwardRef<HTMLDivElement, ContextMenuSubTriggerProps>(
  ({ className, inset, children, asChild, render, nativeButton, ...props }, ref) => {
    const { triggerProps, content } = menuHelpers.resolveSubTriggerBinding(
      { asChild, render, children, nativeButton },
      <ChevronRight className="ml-auto h-4 w-4" aria-hidden="true" />
    );
    return (
      <ContextMenuPrimitive.SubmenuTrigger
        ref={ref}
        {...(triggerProps as Partial<ContextMenuPrimitive.SubmenuTrigger.Props>)}
        className={cn(menuStyles.MENU_SUB_TRIGGER_CLASS, inset && "pl-8", className)}
        {...props}
      >
        {content}
      </ContextMenuPrimitive.SubmenuTrigger>
    );
  }
);
ContextMenuSubTrigger.displayName = "ContextMenuSubTrigger";

export interface ContextMenuSubContentProps
  extends Omit<React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Popup>, "render">,
    menuHelpers.AsChildRenderProps<Record<string, unknown>, ContextMenuPrimitive.Popup.State>,
    menuHelpers.MenuPositionerCompatProps<ContextMenuPrimitive.Positioner.Props> {}

const ContextMenuSubContent = React.forwardRef<HTMLDivElement, ContextMenuSubContentProps>(
  ({ className, ...allProps }, ref) => {
    const { positionerProps, resolved, popupProps } =
      menuHelpers.resolveMenuSubContentCompat(allProps);
    return (
      <ContextMenuPrimitive.Portal>
        <ContextMenuPrimitive.Positioner
          className="z-50"
          {...(positionerProps as Partial<ContextMenuPrimitive.Positioner.Props>)}
        >
          <ContextMenuPrimitive.Popup
            ref={ref}
            render={resolved.render as ContextMenuPrimitive.Popup.Props["render"]}
            className={cn(menuStyles.MENU_SUB_CONTENT_CLASS, "origin-[var(--transform-origin)]", className)}
            {...popupProps}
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
    menuHelpers.AsChildRenderProps<Record<string, unknown>, ContextMenuPrimitive.Popup.State>,
    menuHelpers.MenuContentCompatProps<ContextMenuPrimitive.Positioner.Props> {}

const ContextMenuContent = React.forwardRef<HTMLDivElement, ContextMenuContentProps>(
  ({ className, style, ...allProps }, ref) => {
    const { keepMounted, positionerProps, focusBridge, resolved, popupProps } =
      menuHelpers.useMenuContentCompat(allProps, undefined, { "data-slot": "context-menu-content" });
    const mergedStyle = menuHelpers.mergeCssVarStyle(style, {
      "--radix-context-menu-content-available-height": "var(--available-height)",
    });

    return (
      <ContextMenuPrimitive.Portal
        {...(keepMounted !== undefined ? { keepMounted } : {})}
      >
        <ContextMenuPrimitive.Positioner
          className="z-50"
          {...(positionerProps as Partial<ContextMenuPrimitive.Positioner.Props>)}
        >
          <ContextMenuPrimitive.Popup
            ref={ref}
            render={resolved.render as ContextMenuPrimitive.Popup.Props["render"]}
            style={mergedStyle}
            className={cn(
              "z-50 max-h-[var(--available-height,80vh)] min-w-[8rem] overflow-y-auto overflow-x-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 origin-[var(--transform-origin)]",
              className
            )}
            {...(focusBridge.finalFocus !== undefined ? { finalFocus: focusBridge.finalFocus } : {})}
            {...popupProps}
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
    menuHelpers.AsChildRenderProps<Record<string, unknown>, ContextMenuPrimitive.Item.State> {
  inset?: boolean | undefined;
  onSelect?: ((event: Event) => void) | undefined;
}

const ContextMenuItem = React.forwardRef<HTMLDivElement, ContextMenuItemProps>(
  ({ className, inset, asChild, render, children, nativeButton, onClick, onSelect, ...props }, ref) => {
    const { bindingProps, children: content } = menuHelpers.resolveMenuItemBinding({ asChild, render, children, nativeButton, onClick, onSelect });
    return (
      <ContextMenuPrimitive.Item ref={ref} {...(bindingProps as Partial<ContextMenuPrimitive.Item.Props>)} className={cn(menuStyles.MENU_ITEM_CLASS, inset && "pl-8", className)} {...props}>
        {content}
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
    menuHelpers.AsChildRenderProps<Record<string, unknown>, ContextMenuPrimitive.CheckboxItem.State> {
  checked?: boolean | "indeterminate" | undefined;
  onCheckedChange?: ((checked: boolean, eventDetails?: ContextMenuPrimitive.CheckboxItem.ChangeEventDetails) => void) | undefined;
  onSelect?: ((event: Event) => void) | undefined;
}

const ContextMenuCheckboxItem = React.forwardRef<HTMLDivElement, ContextMenuCheckboxItemProps>(
  ({ className, children, checked, onCheckedChange, onClick, onSelect, asChild, render, nativeButton, ...props }, ref) => {
    const { isIndeterminate, itemProps, children: content } = menuHelpers.useCheckboxMenuItemBinding({ checked, onCheckedChange, onClick, onSelect, asChild, render, children, nativeButton });
    return (
      <ContextMenuPrimitive.CheckboxItem ref={ref} className={cn(menuStyles.MENU_CHOICE_ITEM_CLASS, className)} {...(itemProps as Partial<ContextMenuPrimitive.CheckboxItem.Props>)} {...props}>
        {menuHelpers.buildMenuChoiceContent(
          asChild,
          content,
          isIndeterminate ? (
            <Minus className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ContextMenuPrimitive.CheckboxItemIndicator>
              <Check className="h-4 w-4" aria-hidden="true" />
            </ContextMenuPrimitive.CheckboxItemIndicator>
          )
        )}
      </ContextMenuPrimitive.CheckboxItem>
    );
  }
);
ContextMenuCheckboxItem.displayName = "ContextMenuCheckboxItem";

export interface ContextMenuRadioItemProps
  extends Omit<React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.RadioItem>, "render" | "onSelect">,
    menuHelpers.AsChildRenderProps<Record<string, unknown>, ContextMenuPrimitive.RadioItem.State> {
  onSelect?: ((event: Event) => void) | undefined;
}

const ContextMenuRadioItem = React.forwardRef<HTMLDivElement, ContextMenuRadioItemProps>(
  ({ className, children, onClick, onSelect, asChild, render, nativeButton, ...props }, ref) => {
    const { itemProps, children: content } = menuHelpers.resolveRadioMenuItemBinding({ asChild, render, children, nativeButton, onClick, onSelect });
    return (
      <ContextMenuPrimitive.RadioItem ref={ref} className={cn(menuStyles.MENU_CHOICE_ITEM_CLASS, className)} {...(itemProps as Partial<ContextMenuPrimitive.RadioItem.Props>)} {...props}>
        {menuHelpers.buildMenuChoiceContent(
          asChild,
          content,
          <ContextMenuPrimitive.RadioItemIndicator>
            <Circle className="h-4 w-4 fill-current" aria-hidden="true" />
          </ContextMenuPrimitive.RadioItemIndicator>
        )}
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

export type ContextMenuSeparatorProps = Omit<BaseUiSeparatorProps, "ref">;

const ContextMenuSeparator = React.forwardRef<HTMLDivElement, ContextMenuSeparatorProps>(
  ({ className, ...props }, ref) => (
    <ContextMenuPrimitive.Separator
      ref={ref}
      className={menuHelpers.mergeBaseUiClassName("-mx-1 my-1 h-px bg-border", className)}
      {...props}
    />
  )
);
ContextMenuSeparator.displayName = "ContextMenuSeparator";

const ContextMenuShortcut = ({ className, ...props }: React.HTMLAttributes<HTMLSpanElement>) => (
  <span className={cn(menuStyles.MENU_SHORTCUT_CLASS, className)} {...props} />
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
