"use client";

import * as React from "react";
import { NavigationMenu as NavigationMenuPrimitive } from "@base-ui/react/navigation-menu";
import { cva } from "class-variance-authority";
import { ChevronDown } from "lucide-react";

import { cn } from "../lib/utils";
import {
  type AsChildRenderProps,
  openDataState,
  resolveBaseUiRender,
  resolveBaseUiStateRender,
  resolveOpenDivRender,
  resolveOpenTriggerRender,
  wrapValueChange,
} from "../internal/base-ui-compat";

const NavigationMenuOpenContext = React.createContext(false);

function getNavigationMotionProps(
  state: NavigationMenuPrimitive.Content.State
): Record<string, unknown> | undefined {
  if (state.activationDirection === "left") {
    return { "data-motion": state.open ? "from-start" : "to-start" };
  }
  if (state.activationDirection === "right") {
    return { "data-motion": state.open ? "from-end" : "to-end" };
  }
  return undefined;
}

export interface NavigationMenuProps
  extends Omit<
    React.ComponentPropsWithoutRef<typeof NavigationMenuPrimitive.Root>,
    "value" | "defaultValue" | "onValueChange"
  > {
  value?: string | null | undefined;
  defaultValue?: string | null | undefined;
  onValueChange?: ((value: string | null, eventDetails?: NavigationMenuPrimitive.Root.ChangeEventDetails) => void) | undefined;
  /** Radix-compatible open delay alias (maps to Base UI `delay`). */
  delayDuration?: number | undefined;
  /** Radix-compatible skip delay duration (accepted for backward compatibility). */
  skipDelayDuration?: number | undefined;
  /** Render the built-in viewport popup automatically (default: `true`). */
  viewport?: boolean | undefined;
}

const NavigationMenu = React.forwardRef<HTMLElement, NavigationMenuProps>(
  (
    {
      className,
      children,
      value,
      defaultValue,
      onValueChange,
      delayDuration,
      skipDelayDuration: _skipDelayDuration,
      delay,
      viewport = true,
      ...props
    },
    ref
  ) => {
    const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultValue != null);
    const isControlled = value !== undefined;
    const isOpen = isControlled ? value != null : uncontrolledOpen;
    const wrappedValueChange = React.useMemo(
      () => wrapValueChange(onValueChange),
      [onValueChange]
    );
    const handleValueChange = React.useCallback(
      (next: string | null, details: NavigationMenuPrimitive.Root.ChangeEventDetails) => {
        if (!isControlled) {
          setUncontrolledOpen(next != null);
        }
        wrappedValueChange?.(next, details);
      },
      [isControlled, wrappedValueChange]
    );
    const resolvedDelay = delay ?? delayDuration;
    return (
      <NavigationMenuOpenContext.Provider value={isOpen}>
        <NavigationMenuPrimitive.Root
          ref={ref}
          {...(value !== undefined ? { value } : {})}
          {...(defaultValue !== undefined ? { defaultValue } : {})}
          {...(resolvedDelay !== undefined ? { delay: resolvedDelay } : {})}
          onValueChange={handleValueChange}
          className={cn(
            "relative z-10 flex max-w-max flex-1 items-center justify-center",
            className
          )}
          {...props}
        >
          {children}
          {viewport && <NavigationMenuViewport />}
        </NavigationMenuPrimitive.Root>
      </NavigationMenuOpenContext.Provider>
    );
  }
);
NavigationMenu.displayName = "NavigationMenu";

const NavigationMenuList = React.forwardRef<
  HTMLUListElement,
  React.ComponentPropsWithoutRef<typeof NavigationMenuPrimitive.List>
>(({ className, ...props }, ref) => (
  <NavigationMenuPrimitive.List
    ref={ref}
    className={cn(
      "group flex flex-1 list-none items-center justify-center space-x-1",
      className
    )}
    {...props}
  />
));
NavigationMenuList.displayName = "NavigationMenuList";

const NavigationMenuItem = NavigationMenuPrimitive.Item;

const navigationMenuTriggerStyle = cva(
  "group inline-flex h-9 w-max items-center justify-center rounded-md bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-abeta-accent-hover hover:text-abeta-accent-hover-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus:bg-abeta-accent-hover focus:text-abeta-accent-hover-foreground disabled:pointer-events-none disabled:opacity-50 data-[state=open]:text-abeta-accent-hover-foreground data-[state=open]:bg-abeta-accent-hover/50 data-[state=open]:hover:bg-abeta-accent-hover data-[state=open]:focus:bg-abeta-accent-hover"
);

export interface NavigationMenuTriggerProps
  extends Omit<React.ComponentPropsWithoutRef<typeof NavigationMenuPrimitive.Trigger>, "render">,
    AsChildRenderProps<Record<string, unknown>, NavigationMenuPrimitive.Trigger.State> {}

const NavigationMenuTrigger = React.forwardRef<HTMLButtonElement, NavigationMenuTriggerProps>(
  ({ className, children, asChild, render, nativeButton, onClick, ...props }, ref) => {
    const resolved = resolveOpenTriggerRender({ asChild, render, children, nativeButton, onClick });
    return (
      <NavigationMenuPrimitive.Trigger
        ref={ref}
        render={resolved.render as NavigationMenuPrimitive.Trigger.Props["render"]}
        onClick={resolved.onClick as NavigationMenuPrimitive.Trigger.Props["onClick"]}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        className={cn(navigationMenuTriggerStyle(), "group", className)}
        {...props}
      >
        {asChild ? (
          resolved.children
        ) : (
          <>
            {resolved.children}{" "}
            <ChevronDown
              className="relative top-[1px] ml-1 h-3 w-3 transition duration-300 group-data-[state=open]:rotate-180"
              aria-hidden="true"
            />
          </>
        )}
      </NavigationMenuPrimitive.Trigger>
    );
  }
);
NavigationMenuTrigger.displayName = "NavigationMenuTrigger";

export interface NavigationMenuContentProps
  extends Omit<React.ComponentPropsWithoutRef<typeof NavigationMenuPrimitive.Content>, "render">,
    AsChildRenderProps<Record<string, unknown>, NavigationMenuPrimitive.Content.State> {
  forceMount?: boolean | undefined;
}

const NavigationMenuContent = React.forwardRef<HTMLDivElement, NavigationMenuContentProps>(
  ({ className, forceMount, keepMounted, asChild, render, children, ...props }, ref) => {
    const resolvedKeepMounted = keepMounted ?? forceMount;
    const resolved = resolveBaseUiStateRender<
      Record<string, unknown>,
      NavigationMenuPrimitive.Content.State
    >({
      asChild,
      render,
      children,
      defaultNativeButton: false,
      defaultTag: "div",
      getDataState: openDataState,
      getExtraProps: getNavigationMotionProps,
    });
    return (
      <NavigationMenuPrimitive.Content
        ref={ref}
        render={resolved.render as NavigationMenuPrimitive.Content.Props["render"]}
        {...(resolvedKeepMounted !== undefined ? { keepMounted: resolvedKeepMounted } : {})}
        className={cn(
          "left-0 top-0 w-full data-[state=open]:animate-in data-[state=closed]:animate-out data-[motion^=from-]:animate-in data-[motion^=to-]:animate-out data-[motion^=from-]:fade-in data-[motion^=to-]:fade-out data-[motion=from-end]:slide-in-from-right-52 data-[motion=from-start]:slide-in-from-left-52 data-[motion=to-end]:slide-out-to-right-52 data-[motion=to-start]:slide-out-to-left-52 md:w-auto",
          className
        )}
        {...props}
      >
        {resolved.children}
      </NavigationMenuPrimitive.Content>
    );
  }
);
NavigationMenuContent.displayName = "NavigationMenuContent";

export interface NavigationMenuLinkProps
  extends Omit<React.ComponentPropsWithoutRef<typeof NavigationMenuPrimitive.Link>, "render">,
    AsChildRenderProps<React.ComponentPropsWithRef<"a">, NavigationMenuPrimitive.Link.State> {}

const NavigationMenuLink = React.forwardRef<HTMLAnchorElement, NavigationMenuLinkProps>(
  ({ asChild, render, children, ...props }, ref) => {
    const resolved = resolveBaseUiRender({
      asChild,
      render,
      children,
      defaultNativeButton: false,
    });
    return (
      <NavigationMenuPrimitive.Link
        ref={ref}
        {...(resolved.render !== undefined
          ? { render: resolved.render as NavigationMenuPrimitive.Link.Props["render"] }
          : {})}
        {...props}
      >
        {resolved.children}
      </NavigationMenuPrimitive.Link>
    );
  }
);
NavigationMenuLink.displayName = "NavigationMenuLink";

const NavigationMenuViewport = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof NavigationMenuPrimitive.Viewport>
>(({ className, ...props }, ref) => {
  const popupResolved = resolveOpenDivRender<
    Record<string, unknown>,
    NavigationMenuPrimitive.Popup.State
  >({});
  return (
    <NavigationMenuPrimitive.Portal>
      <NavigationMenuPrimitive.Positioner
        sideOffset={6}
        align="start"
        className="z-50"
      >
        <NavigationMenuPrimitive.Popup
          render={popupResolved.render as NavigationMenuPrimitive.Popup.Props["render"]}
          className={cn(
            "origin-top-center relative mt-1.5 w-full overflow-hidden rounded-md border bg-popover text-popover-foreground shadow data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-90 md:w-auto",
            className
          )}
        >
          <NavigationMenuPrimitive.Viewport ref={ref} {...props} />
        </NavigationMenuPrimitive.Popup>
      </NavigationMenuPrimitive.Positioner>
    </NavigationMenuPrimitive.Portal>
  );
});
NavigationMenuViewport.displayName = "NavigationMenuViewport";

const NavigationMenuIndicator = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => {
  const isOpen = React.useContext(NavigationMenuOpenContext);
  return (
    <div
      ref={ref}
      hidden={!isOpen}
      data-slot="navigation-menu-indicator"
      data-state={isOpen ? "visible" : "hidden"}
      className={cn(
        "top-full z-[1] flex h-1.5 items-end justify-center overflow-hidden data-[state=visible]:animate-in data-[state=hidden]:animate-out data-[state=hidden]:fade-out data-[state=visible]:fade-in",
        className
      )}
      {...props}
    >
      <div className="relative top-[60%] h-2 w-2 rotate-45 rounded-tl-sm bg-border shadow-md" />
    </div>
  );
});
NavigationMenuIndicator.displayName = "NavigationMenuIndicator";

export {
  navigationMenuTriggerStyle,
  NavigationMenu,
  NavigationMenuList,
  NavigationMenuItem,
  NavigationMenuContent,
  NavigationMenuTrigger,
  NavigationMenuLink,
  NavigationMenuIndicator,
  NavigationMenuViewport,
};
