"use client";

import * as React from "react";
import { Menu as DropdownMenuPrimitive } from "@base-ui/react/menu";
import type { SeparatorProps as BaseUiSeparatorProps } from "@base-ui/react/separator";
import { Check, ChevronRight, Circle, Minus } from "lucide-react";

import { cn } from "../lib/utils";
import { wrapDirection } from "../internal/base-ui-direction";
import * as menuHelpers from "./menu-helpers";
import * as menuStyles from "./menu-styles";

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

const DropdownMenu = ({ onOpenChange, dir, ...props }: DropdownMenuProps) => {
  const { guardsRef, handleOpenChange } = menuHelpers.useOverlayDismissRoot(onOpenChange);
  return wrapDirection(
    dir,
    <menuHelpers.OverlayDismissGuardsContext.Provider value={guardsRef}>
      <DropdownMenuPrimitive.Root {...props} onOpenChange={handleOpenChange} />
    </menuHelpers.OverlayDismissGuardsContext.Provider>
  );
};
DropdownMenu.displayName = "DropdownMenu";

export interface DropdownMenuTriggerProps
  extends Omit<React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Trigger>, "render">,
    menuHelpers.AsChildRenderProps<Record<string, unknown>, DropdownMenuPrimitive.Trigger.State> {}

const DropdownMenuTrigger = React.forwardRef<HTMLButtonElement, DropdownMenuTriggerProps>(
  ({ asChild, render, children, nativeButton, onClick, ...props }, ref) => {
    const resolved = menuHelpers.resolveOpenTriggerRender({ asChild, render, children, nativeButton, onClick });
    return (
      <DropdownMenuPrimitive.Trigger
        ref={ref}
        render={resolved.render as DropdownMenuPrimitive.Trigger.Props["render"]}
        onClick={resolved.onClick as DropdownMenuPrimitive.Trigger.Props["onClick"]}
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
  const handleOpenChange = React.useMemo(() => menuHelpers.wrapBoolChange(onOpenChange), [onOpenChange]);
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
    const handleValueChange = React.useMemo(() => menuHelpers.wrapValueChange(onValueChange), [onValueChange]);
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
    menuHelpers.AsChildRenderProps<Record<string, unknown>, DropdownMenuPrimitive.SubmenuTrigger.State> {
  inset?: boolean | undefined;
}

const DropdownMenuSubTrigger = React.forwardRef<HTMLDivElement, DropdownMenuSubTriggerProps>(
  ({ className, inset, children, asChild, render, nativeButton, ...props }, ref) => {
    const { triggerProps, content } = menuHelpers.resolveSubTriggerBinding(
      { asChild, render, children, nativeButton },
      <ChevronRight className="ml-auto" aria-hidden="true" />
    );
    return (
      <DropdownMenuPrimitive.SubmenuTrigger
        ref={ref}
        {...(triggerProps as Partial<DropdownMenuPrimitive.SubmenuTrigger.Props>)}
        className={cn(
          menuStyles.MENU_SUB_TRIGGER_CLASS,
          "gap-2 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
          inset && "pl-8",
          className
        )}
        {...props}
      >
        {content}
      </DropdownMenuPrimitive.SubmenuTrigger>
    );
  }
);
DropdownMenuSubTrigger.displayName = "DropdownMenuSubTrigger";

export interface DropdownMenuSubContentProps
  extends Omit<React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Popup>, "render">,
    menuHelpers.AsChildRenderProps<Record<string, unknown>, DropdownMenuPrimitive.Popup.State>,
    menuHelpers.MenuPositionerCompatProps<DropdownMenuPrimitive.Positioner.Props> {}

const DropdownMenuSubContent = React.forwardRef<HTMLDivElement, DropdownMenuSubContentProps>(
  ({ className, ...allProps }, ref) => {
    const { positionerProps, resolved, popupProps } =
      menuHelpers.resolveMenuSubContentCompat(allProps);
    return (
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Positioner
          className="z-50"
          {...(positionerProps as Partial<DropdownMenuPrimitive.Positioner.Props>)}
        >
          <DropdownMenuPrimitive.Popup
            ref={ref}
            render={resolved.render as DropdownMenuPrimitive.Popup.Props["render"]}
            className={cn(menuStyles.MENU_SUB_CONTENT_CLASS, className)}
            {...popupProps}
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
    menuHelpers.AsChildRenderProps<Record<string, unknown>, DropdownMenuPrimitive.Popup.State>,
    menuHelpers.MenuContentCompatProps<DropdownMenuPrimitive.Positioner.Props> {}

const DropdownMenuContent = React.forwardRef<HTMLDivElement, DropdownMenuContentProps>(
  ({ className, style, ...allProps }, ref) => {
    const { keepMounted, positionerProps, focusBridge, resolved, popupProps } =
      menuHelpers.useMenuContentCompat(allProps, { sideOffset: 4 }, { "data-slot": "dropdown-menu-content" });
    const mergedStyle = menuHelpers.mergeCssVarStyle(style, {
      "--radix-dropdown-menu-content-available-height": "var(--available-height)",
    });

    return (
      <DropdownMenuPrimitive.Portal
        {...(keepMounted !== undefined ? { keepMounted } : {})}
      >
        <DropdownMenuPrimitive.Positioner
          className="z-50"
          {...(positionerProps as Partial<DropdownMenuPrimitive.Positioner.Props>)}
        >
          <DropdownMenuPrimitive.Popup
            ref={ref}
            render={resolved.render as DropdownMenuPrimitive.Popup.Props["render"]}
            style={mergedStyle}
            className={cn(
              "z-50 max-h-[var(--available-height,80vh)] min-w-[8rem] overflow-y-auto overflow-x-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md animate-in fade-in-0 zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
              className
            )}
            {...(focusBridge.finalFocus !== undefined ? { finalFocus: focusBridge.finalFocus } : {})}
            {...popupProps}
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
    menuHelpers.AsChildRenderProps<Record<string, unknown>, DropdownMenuPrimitive.Item.State> {
  inset?: boolean | undefined;
  /** Radix-compatible selection callback triggered when the item is activated. */
  onSelect?: ((event: Event) => void) | undefined;
}

const DropdownMenuItem = React.forwardRef<HTMLDivElement, DropdownMenuItemProps>(
  ({ className, inset, asChild, render, children, nativeButton, onClick, onSelect, ...props }, ref) => {
    const { bindingProps, children: content } = menuHelpers.resolveMenuItemBinding({ asChild, render, children, nativeButton, onClick, onSelect });
    return (
      <DropdownMenuPrimitive.Item ref={ref} {...(bindingProps as Partial<DropdownMenuPrimitive.Item.Props>)} className={cn(menuStyles.MENU_ITEM_CLASS, "gap-2 transition-colors [&>svg]:size-4 [&>svg]:shrink-0", inset && "pl-8", className)} {...props}>
        {content}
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
    menuHelpers.AsChildRenderProps<Record<string, unknown>, DropdownMenuPrimitive.CheckboxItem.State> {
  checked?: boolean | "indeterminate" | undefined;
  onCheckedChange?: ((checked: boolean, eventDetails?: DropdownMenuPrimitive.CheckboxItem.ChangeEventDetails) => void) | undefined;
  onSelect?: ((event: Event) => void) | undefined;
}

const DropdownMenuCheckboxItem = React.forwardRef<HTMLDivElement, DropdownMenuCheckboxItemProps>(
  ({ className, children, checked, onCheckedChange, onClick, onSelect, asChild, render, nativeButton, ...props }, ref) => {
    const { isIndeterminate, itemProps, children: content } = menuHelpers.useCheckboxMenuItemBinding({ checked, onCheckedChange, onClick, onSelect, asChild, render, children, nativeButton });
    return (
      <DropdownMenuPrimitive.CheckboxItem ref={ref} className={cn(menuStyles.MENU_CHOICE_ITEM_CLASS, "transition-colors", className)} {...(itemProps as Partial<DropdownMenuPrimitive.CheckboxItem.Props>)} {...props}>
        {menuHelpers.buildMenuChoiceContent(
          asChild,
          content,
          isIndeterminate ? (
            <Minus className="h-4 w-4" aria-hidden="true" />
          ) : (
            <DropdownMenuPrimitive.CheckboxItemIndicator>
              <Check className="h-4 w-4" aria-hidden="true" />
            </DropdownMenuPrimitive.CheckboxItemIndicator>
          )
        )}
      </DropdownMenuPrimitive.CheckboxItem>
    );
  }
);
DropdownMenuCheckboxItem.displayName = "DropdownMenuCheckboxItem";

export interface DropdownMenuRadioItemProps
  extends Omit<React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.RadioItem>, "render" | "onSelect">,
    menuHelpers.AsChildRenderProps<Record<string, unknown>, DropdownMenuPrimitive.RadioItem.State> {
  onSelect?: ((event: Event) => void) | undefined;
}

const DropdownMenuRadioItem = React.forwardRef<HTMLDivElement, DropdownMenuRadioItemProps>(
  ({ className, children, onClick, onSelect, asChild, render, nativeButton, ...props }, ref) => {
    const { itemProps, children: content } = menuHelpers.resolveRadioMenuItemBinding({ asChild, render, children, nativeButton, onClick, onSelect });
    return (
      <DropdownMenuPrimitive.RadioItem ref={ref} className={cn(menuStyles.MENU_CHOICE_ITEM_CLASS, "transition-colors", className)} {...(itemProps as Partial<DropdownMenuPrimitive.RadioItem.Props>)} {...props}>
        {menuHelpers.buildMenuChoiceContent(
          asChild,
          content,
          <DropdownMenuPrimitive.RadioItemIndicator>
            <Circle className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
          </DropdownMenuPrimitive.RadioItemIndicator>
        )}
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

export type DropdownMenuSeparatorProps = Omit<BaseUiSeparatorProps, "ref">;

const DropdownMenuSeparator = React.forwardRef<HTMLDivElement, DropdownMenuSeparatorProps>(
  ({ className, ...props }, ref) => (
    <DropdownMenuPrimitive.Separator
      ref={ref}
      className={menuHelpers.mergeBaseUiClassName("-mx-1 my-1 h-px bg-muted", className)}
      {...props}
    />
  )
);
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
