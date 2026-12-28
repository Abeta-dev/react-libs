"use client";

import * as React from "react";
import { Menubar as BaseMenubar } from "@base-ui/react/menubar";
import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import type { SeparatorProps as BaseUiSeparatorProps } from "@base-ui/react/separator";
import { Check, ChevronRight, Circle, Minus } from "lucide-react";

import { cn } from "../lib/utils";
import { wrapDirection } from "../internal/base-ui-direction";
import * as menuHelpers from "../overlays/menu-helpers";
import * as menuStyles from "../overlays/menu-styles";

const MenubarGroupContext = React.createContext(false);

export interface MenubarMenuProps {
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean, eventDetails?: MenuPrimitive.Root.ChangeEventDetails) => void) | undefined;
  disabled?: boolean | undefined;
  value?: string | undefined;
  children?: React.ReactNode;
}

const MenubarMenu = function MenubarMenu({ onOpenChange, value: _value, ...props }: MenubarMenuProps) {
  const { guardsRef, handleOpenChange } = menuHelpers.useOverlayDismissRoot(onOpenChange);
  return (
    <menuHelpers.OverlayDismissGuardsContext.Provider value={guardsRef}>
      <MenuPrimitive.Root {...props} onOpenChange={handleOpenChange} />
    </menuHelpers.OverlayDismissGuardsContext.Provider>
  );
};
MenubarMenu.displayName = "MenubarMenu";

const MenubarGroup = function MenubarGroup({
  children,
  ...props
}: React.ComponentPropsWithoutRef<typeof MenuPrimitive.Group>) {
  return (
    <MenubarGroupContext.Provider value={true}>
      <MenuPrimitive.Group {...props}>{children}</MenuPrimitive.Group>
    </MenubarGroupContext.Provider>
  );
};
MenubarGroup.displayName = "MenubarGroup";

export interface MenubarPortalProps
  extends React.ComponentPropsWithoutRef<typeof MenuPrimitive.Portal> {
  forceMount?: boolean | undefined;
}

const MenubarPortal = function MenubarPortal({ forceMount, keepMounted, ...props }: MenubarPortalProps) {
  return (
    <MenuPrimitive.Portal
      {...props}
      {...((keepMounted ?? forceMount) !== undefined ? { keepMounted: keepMounted ?? forceMount } : {})}
    />
  );
};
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

const MenubarRadioGroup = function MenubarRadioGroup({ onValueChange, children, ...props }: MenubarRadioGroupProps) {
  const handleValueChange = React.useMemo(() => menuHelpers.wrapValueChange(onValueChange), [onValueChange]);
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
};
MenubarRadioGroup.displayName = "MenubarRadioGroup";

export interface MenubarSubProps {
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean, eventDetails?: MenuPrimitive.SubmenuRoot.ChangeEventDetails) => void) | undefined;
  disabled?: boolean | undefined;
  children?: React.ReactNode;
}

const MenubarSub = function MenubarSub({ onOpenChange, ...props }: MenubarSubProps) {
  const handleOpenChange = React.useMemo(() => menuHelpers.wrapBoolChange(onOpenChange), [onOpenChange]);
  return (
    <MenuPrimitive.SubmenuRoot
      data-slot="menubar-sub"
      {...props}
      {...(handleOpenChange !== undefined ? { onOpenChange: handleOpenChange } : {})}
    />
  );
};
MenubarSub.displayName = "MenubarSub";

export interface MenubarProps extends React.ComponentPropsWithoutRef<typeof BaseMenubar> {
  /** Radix-compatible alias for `loopFocus`. */
  loop?: boolean | undefined;
  dir?: "ltr" | "rtl" | undefined;
}

const Menubar = React.forwardRef<HTMLDivElement, MenubarProps>(
  ({ className, loop, loopFocus, dir, ...props }, ref) => {
    const resolvedLoopFocus = loopFocus ?? loop;
    return wrapDirection(
      dir,
      <BaseMenubar
        ref={ref}
        {...(dir !== undefined ? { dir } : {})}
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
    menuHelpers.AsChildRenderProps<Record<string, unknown>, MenuPrimitive.Trigger.State> {}

const MenubarTrigger = React.forwardRef<HTMLButtonElement, MenubarTriggerProps>(
  ({ className, asChild, render, children, nativeButton, onClick, ...props }, ref) => {
    const resolved = menuHelpers.resolveOpenTriggerRender({ asChild, render, children, nativeButton, onClick });
    return (
      <MenuPrimitive.Trigger
        ref={ref}
        render={resolved.render as MenuPrimitive.Trigger.Props["render"]}
        onClick={resolved.onClick as MenuPrimitive.Trigger.Props["onClick"]}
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
    menuHelpers.AsChildRenderProps<Record<string, unknown>, MenuPrimitive.SubmenuTrigger.State> {
  inset?: boolean | undefined;
}

const MenubarSubTrigger = React.forwardRef<HTMLDivElement, MenubarSubTriggerProps>(
  ({ className, inset, children, asChild, render, nativeButton, ...props }, ref) => {
    const { triggerProps, content } = menuHelpers.resolveSubTriggerBinding(
      { asChild, render, children, nativeButton },
      <ChevronRight className="ml-auto h-4 w-4" aria-hidden="true" />
    );
    return (
      <MenuPrimitive.SubmenuTrigger
        ref={ref}
        {...(triggerProps as Partial<MenuPrimitive.SubmenuTrigger.Props>)}
        className={cn(menuStyles.MENU_SUB_TRIGGER_CLASS, inset && "pl-8", className)}
        {...props}
      >
        {content}
      </MenuPrimitive.SubmenuTrigger>
    );
  }
);
MenubarSubTrigger.displayName = "MenubarSubTrigger";

export interface MenubarSubContentProps
  extends Omit<React.ComponentPropsWithoutRef<typeof MenuPrimitive.Popup>, "render">,
    menuHelpers.AsChildRenderProps<Record<string, unknown>, MenuPrimitive.Popup.State>,
    menuHelpers.MenuPositionerCompatProps<MenuPrimitive.Positioner.Props> {}

const MenubarSubContent = React.forwardRef<HTMLDivElement, MenubarSubContentProps>(
  ({ className, ...allProps }, ref) => {
    const { positionerProps, resolved, popupProps } =
      menuHelpers.resolveMenuSubContentCompat(allProps);
    return (
      <MenuPrimitive.Portal>
        <MenuPrimitive.Positioner
          className="z-50"
          {...(positionerProps as Partial<MenuPrimitive.Positioner.Props>)}
        >
          <MenuPrimitive.Popup
            ref={ref}
            render={resolved.render as MenuPrimitive.Popup.Props["render"]}
            className={cn(menuStyles.MENU_SUB_CONTENT_CLASS, "origin-[var(--transform-origin)]", className)}
            {...popupProps}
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
    menuHelpers.AsChildRenderProps<Record<string, unknown>, MenuPrimitive.Popup.State>,
    menuHelpers.MenuContentCompatProps<MenuPrimitive.Positioner.Props> {}

const MenubarContent = React.forwardRef<HTMLDivElement, MenubarContentProps>(
  ({ className, ...allProps }, ref) => {
    const { keepMounted, positionerProps, focusBridge, resolved, popupProps } =
      menuHelpers.useMenuContentCompat(
        allProps,
        { align: "start", alignOffset: -4, sideOffset: 8 },
        { "data-slot": "menubar-content" }
      );
    return (
      <MenuPrimitive.Portal {...(keepMounted !== undefined ? { keepMounted } : {})}>
        <MenuPrimitive.Positioner
          className="z-50"
          {...(positionerProps as Partial<MenuPrimitive.Positioner.Props>)}
        >
          <MenuPrimitive.Popup
            ref={ref}
            render={resolved.render as MenuPrimitive.Popup.Props["render"]}
            className={cn(
              "z-50 min-w-[12rem] overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 origin-[var(--transform-origin)]",
              className
            )}
            {...(focusBridge.finalFocus !== undefined ? { finalFocus: focusBridge.finalFocus } : {})}
            {...popupProps}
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
    menuHelpers.AsChildRenderProps<Record<string, unknown>, MenuPrimitive.Item.State> {
  inset?: boolean | undefined;
  onSelect?: ((event: Event) => void) | undefined;
}

const MenubarItem = React.forwardRef<HTMLDivElement, MenubarItemProps>(
  ({ className, inset, asChild, render, children, nativeButton, onClick, onSelect, ...props }, ref) => {
    const { bindingProps, children: content } = menuHelpers.resolveMenuItemBinding({ asChild, render, children, nativeButton, onClick, onSelect });
    return (
      <MenuPrimitive.Item ref={ref} {...(bindingProps as Partial<MenuPrimitive.Item.Props>)} className={cn(menuStyles.MENU_ITEM_CLASS, inset && "pl-8", className)} {...props}>
        {content}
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
    menuHelpers.AsChildRenderProps<Record<string, unknown>, MenuPrimitive.CheckboxItem.State> {
  checked?: boolean | "indeterminate" | undefined;
  onCheckedChange?: ((checked: boolean, eventDetails?: MenuPrimitive.CheckboxItem.ChangeEventDetails) => void) | undefined;
  onSelect?: ((event: Event) => void) | undefined;
}

const MenubarCheckboxItem = React.forwardRef<HTMLDivElement, MenubarCheckboxItemProps>(
  ({ className, children, checked, onCheckedChange, onClick, onSelect, asChild, render, nativeButton, ...props }, ref) => {
    const { isIndeterminate, itemProps, children: content } = menuHelpers.useCheckboxMenuItemBinding({ checked, onCheckedChange, onClick, onSelect, asChild, render, children, nativeButton });
    return (
      <MenuPrimitive.CheckboxItem ref={ref} className={cn(menuStyles.MENU_CHOICE_ITEM_CLASS, className)} {...(itemProps as Partial<MenuPrimitive.CheckboxItem.Props>)} {...props}>
        {menuHelpers.buildMenuChoiceContent(
          asChild,
          content,
          isIndeterminate ? (
            <Minus className="h-4 w-4" aria-hidden="true" />
          ) : (
            <MenuPrimitive.CheckboxItemIndicator>
              <Check className="h-4 w-4" aria-hidden="true" />
            </MenuPrimitive.CheckboxItemIndicator>
          )
        )}
      </MenuPrimitive.CheckboxItem>
    );
  }
);
MenubarCheckboxItem.displayName = "MenubarCheckboxItem";

export interface MenubarRadioItemProps
  extends Omit<React.ComponentPropsWithoutRef<typeof MenuPrimitive.RadioItem>, "render" | "onSelect">,
    menuHelpers.AsChildRenderProps<Record<string, unknown>, MenuPrimitive.RadioItem.State> {
  onSelect?: ((event: Event) => void) | undefined;
}

const MenubarRadioItem = React.forwardRef<HTMLDivElement, MenubarRadioItemProps>(
  ({ className, children, onClick, onSelect, asChild, render, nativeButton, ...props }, ref) => {
    const { itemProps, children: content } = menuHelpers.resolveRadioMenuItemBinding({ asChild, render, children, nativeButton, onClick, onSelect });
    return (
      <MenuPrimitive.RadioItem ref={ref} className={cn(menuStyles.MENU_CHOICE_ITEM_CLASS, className)} {...(itemProps as Partial<MenuPrimitive.RadioItem.Props>)} {...props}>
        {menuHelpers.buildMenuChoiceContent(
          asChild,
          content,
          <MenuPrimitive.RadioItemIndicator>
            <Circle className="h-4 w-4 fill-current" aria-hidden="true" />
          </MenuPrimitive.RadioItemIndicator>
        )}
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

export type MenubarSeparatorProps = Omit<BaseUiSeparatorProps, "ref">;

const MenubarSeparator = React.forwardRef<HTMLDivElement, MenubarSeparatorProps>(
  ({ className, ...props }, ref) => (
    <MenuPrimitive.Separator
      ref={ref}
      className={menuHelpers.mergeBaseUiClassName("-mx-1 my-1 h-px bg-muted", className)}
      {...props}
    />
  )
);
MenubarSeparator.displayName = "MenubarSeparator";

const MenubarShortcut = ({ className, ...props }: React.HTMLAttributes<HTMLSpanElement>) => (
  <span className={cn(menuStyles.MENU_SHORTCUT_CLASS, className)} {...props} />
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
