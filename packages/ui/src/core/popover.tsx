"use client";

import * as React from "react";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";

import { cn } from "../lib/utils";
import { Slot, useComposedRef } from "../internal/slot";
import {
  type AsChildRenderProps,
  createStateRender,
  openDataState,
  preventBaseUiIfDefaultPrevented,
  resolveBaseUiRender,
  wrapBoolChange,
} from "../internal/base-ui-compat";

interface PopoverAnchorContextValue {
  anchorEl: HTMLElement | null;
  setAnchorEl: (el: HTMLElement | null) => void;
}

const PopoverAnchorContext = React.createContext<PopoverAnchorContextValue | null>(null);

export interface PopoverProps {
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean, eventDetails?: PopoverPrimitive.Root.ChangeEventDetails) => void) | undefined;
  onOpenChangeComplete?: ((open: boolean) => void) | undefined;
  modal?: boolean | "trap-focus" | undefined;
  actionsRef?: React.RefObject<PopoverPrimitive.Root.Actions | null> | undefined;
  children?: React.ReactNode;
}

const Popover = ({ onOpenChange, children, ...props }: PopoverProps) => {
  const [anchorEl, setAnchorEl] = React.useState<HTMLElement | null>(null);
  const handleOpenChange = React.useMemo(() => wrapBoolChange(onOpenChange), [onOpenChange]);
  const ctxValue = React.useMemo<PopoverAnchorContextValue>(
    () => ({ anchorEl, setAnchorEl }),
    [anchorEl]
  );

  return (
    <PopoverAnchorContext.Provider value={ctxValue}>
      <PopoverPrimitive.Root
        {...props}
        {...(handleOpenChange !== undefined ? { onOpenChange: handleOpenChange } : {})}
      >
        {children}
      </PopoverPrimitive.Root>
    </PopoverAnchorContext.Provider>
  );
};
Popover.displayName = "Popover";

export interface PopoverTriggerProps
  extends Omit<React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Trigger>, "render">,
    AsChildRenderProps<Record<string, unknown>, PopoverPrimitive.Trigger.State> {}

const PopoverTrigger = React.forwardRef<HTMLButtonElement, PopoverTriggerProps>(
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
      <PopoverPrimitive.Trigger
        ref={ref}
        render={stateRender as PopoverPrimitive.Trigger.Props["render"]}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        {...props}
      >
        {resolved.children}
      </PopoverPrimitive.Trigger>
    );
  }
);
PopoverTrigger.displayName = "PopoverTrigger";

export interface PopoverAnchorProps extends React.HTMLAttributes<HTMLDivElement> {
  asChild?: boolean | undefined;
}

const PopoverAnchor = React.forwardRef<HTMLDivElement, PopoverAnchorProps>(
  ({ asChild = false, ...props }, forwardedRef) => {
    const ctx = React.useContext(PopoverAnchorContext);
    const registerRef = React.useCallback(
      (node: HTMLDivElement | null) => {
        ctx?.setAnchorEl(node);
      },
      [ctx]
    );
    const composedRef = useComposedRef(forwardedRef, registerRef);
    const Comp = asChild ? Slot : "div";
    return <Comp ref={composedRef as React.Ref<HTMLDivElement>} {...props} />;
  }
);
PopoverAnchor.displayName = "PopoverAnchor";

export interface PopoverCloseProps
  extends Omit<React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Close>, "render">,
    AsChildRenderProps<Record<string, unknown>, PopoverPrimitive.Close.State> {}

const PopoverClose = React.forwardRef<HTMLButtonElement, PopoverCloseProps>(
  ({ asChild, render, children, nativeButton, onClick, ...props }, ref) => {
    const resolved = resolveBaseUiRender({
      asChild,
      render,
      children,
      nativeButton,
      defaultNativeButton: true,
    });
    const handleClick: PopoverPrimitive.Close.Props["onClick"] = onClick
      ? (event) => {
          onClick(event);
          preventBaseUiIfDefaultPrevented(event);
        }
      : undefined;
    return (
      <PopoverPrimitive.Close
        ref={ref}
        {...(resolved.render !== undefined
          ? { render: resolved.render as PopoverPrimitive.Close.Props["render"] }
          : {})}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        {...(handleClick !== undefined ? { onClick: handleClick } : {})}
        {...props}
      >
        {resolved.children}
      </PopoverPrimitive.Close>
    );
  }
);
PopoverClose.displayName = "PopoverClose";

export interface PopoverContentProps
  extends Omit<React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Popup>, "render">,
    AsChildRenderProps<Record<string, unknown>, PopoverPrimitive.Popup.State> {
  align?: PopoverPrimitive.Positioner.Props["align"];
  side?: PopoverPrimitive.Positioner.Props["side"];
  sideOffset?: PopoverPrimitive.Positioner.Props["sideOffset"];
  alignOffset?: PopoverPrimitive.Positioner.Props["alignOffset"];
  collisionPadding?: PopoverPrimitive.Positioner.Props["collisionPadding"];
  collisionBoundary?: PopoverPrimitive.Positioner.Props["collisionBoundary"];
  sticky?: PopoverPrimitive.Positioner.Props["sticky"];
  anchor?: PopoverPrimitive.Positioner.Props["anchor"];
  /** Keep the portal mounted when closed (Base UI native prop). */
  keepMounted?: boolean | undefined;
  /** Radix-compatible alias for `keepMounted`. */
  forceMount?: boolean | undefined;
  container?: PopoverPrimitive.Portal.Props["container"];
}

const PopoverContent = React.forwardRef<HTMLDivElement, PopoverContentProps>(
  (
    {
      className,
      style,
      align = "start",
      sideOffset = 4,
      side,
      alignOffset,
      collisionPadding,
      collisionBoundary,
      sticky,
      anchor,
      keepMounted,
      forceMount,
      container,
      asChild,
      render,
      children,
      ...props
    },
    ref
  ) => {
    const ctx = React.useContext(PopoverAnchorContext);
    const resolvedAnchor = anchor ?? ctx?.anchorEl ?? undefined;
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
      defaultProps: { "data-slot": "popover-content" },
    });

    const mergedStyle: React.CSSProperties | ((state: PopoverPrimitive.Popup.State) => React.CSSProperties | undefined) =
      typeof style === "function"
        ? (state) => ({
            "--radix-popover-trigger-width": "var(--anchor-width)",
            ...style(state),
          } as React.CSSProperties)
        : ({
            "--radix-popover-trigger-width": "var(--anchor-width)",
            ...style,
          } as React.CSSProperties);

    return (
      <PopoverPrimitive.Portal
        {...(resolvedKeepMounted !== undefined ? { keepMounted: resolvedKeepMounted } : {})}
        {...(container !== undefined ? { container } : {})}
      >
        <PopoverPrimitive.Positioner
          data-slot="popover-positioner"
          align={align}
          sideOffset={sideOffset}
          className="z-50 outline-none"
          {...(side !== undefined ? { side } : {})}
          {...(alignOffset !== undefined ? { alignOffset } : {})}
          {...(collisionPadding !== undefined ? { collisionPadding } : {})}
          {...(collisionBoundary !== undefined ? { collisionBoundary } : {})}
          {...(sticky !== undefined ? { sticky } : {})}
          {...(resolvedAnchor !== undefined ? { anchor: resolvedAnchor } : {})}
        >
          <PopoverPrimitive.Popup
            ref={ref}
            render={stateRender as PopoverPrimitive.Popup.Props["render"]}
            style={mergedStyle}
            className={cn(
              "z-50 w-72 rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-none",
              "data-[state=open]:animate-in data-[state=closed]:animate-out",
              "data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0",
              "data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95",
              "data-[side=bottom]:slide-in-from-top-2",
              "data-[side=left]:slide-in-from-right-2",
              "data-[side=right]:slide-in-from-left-2",
              "data-[side=top]:slide-in-from-bottom-2",
              className
            )}
            {...props}
          >
            {resolved.children}
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    );
  }
);
PopoverContent.displayName = "PopoverContent";

export { Popover, PopoverTrigger, PopoverContent, PopoverAnchor, PopoverClose };
