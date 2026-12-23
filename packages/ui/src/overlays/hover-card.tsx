"use client";

import * as React from "react";
import { PreviewCard as HoverCardPrimitive } from "@base-ui/react/preview-card";

import { cn } from "../lib/utils";
import {
  type AsChildRenderProps,
  createStateRender,
  openDataState,
  resolveBaseUiRender,
  wrapBoolChange,
} from "../internal/base-ui-compat";

interface HoverCardDelayContextValue {
  delay?: number | undefined;
  closeDelay?: number | undefined;
}

const HoverCardDelayContext = React.createContext<HoverCardDelayContextValue>({});

export interface HoverCardProps {
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean, eventDetails?: HoverCardPrimitive.Root.ChangeEventDetails) => void) | undefined;
  onOpenChangeComplete?: ((open: boolean) => void) | undefined;
  /** Radix-compatible open delay in milliseconds (forwarded to trigger `delay`). */
  openDelay?: number | undefined;
  /** Close delay in milliseconds (forwarded to trigger `closeDelay`). */
  closeDelay?: number | undefined;
  children?: React.ReactNode;
}

const HoverCard = ({ openDelay, closeDelay, onOpenChange, children, ...props }: HoverCardProps) => {
  const handleOpenChange = React.useMemo(() => wrapBoolChange(onOpenChange), [onOpenChange]);
  const delayCtx = React.useMemo(
    () => ({ delay: openDelay, closeDelay }),
    [openDelay, closeDelay]
  );
  return (
    <HoverCardDelayContext.Provider value={delayCtx}>
      <HoverCardPrimitive.Root
        {...props}
        {...(handleOpenChange !== undefined ? { onOpenChange: handleOpenChange } : {})}
      >
        {children}
      </HoverCardPrimitive.Root>
    </HoverCardDelayContext.Provider>
  );
};
HoverCard.displayName = "HoverCard";

export interface HoverCardTriggerProps
  extends Omit<React.ComponentPropsWithoutRef<typeof HoverCardPrimitive.Trigger>, "render">,
    AsChildRenderProps<Record<string, unknown>, HoverCardPrimitive.Trigger.State> {}

const HoverCardTrigger = React.forwardRef<HTMLAnchorElement, HoverCardTriggerProps>(
  ({ asChild, render, children, delay, closeDelay, ...props }, ref) => {
    const ctx = React.useContext(HoverCardDelayContext);
    const resolvedDelay = delay ?? ctx.delay;
    const resolvedCloseDelay = closeDelay ?? ctx.closeDelay;
    const resolved = resolveBaseUiRender({
      asChild,
      render,
      children,
      defaultNativeButton: false,
    });
    const stateRender = createStateRender({
      defaultTag: "a",
      render: resolved.render,
      getDataState: openDataState,
    });
    return (
      <HoverCardPrimitive.Trigger
        ref={ref}
        render={stateRender as HoverCardPrimitive.Trigger.Props["render"]}
        {...(resolvedDelay !== undefined ? { delay: resolvedDelay } : {})}
        {...(resolvedCloseDelay !== undefined ? { closeDelay: resolvedCloseDelay } : {})}
        {...props}
      >
        {resolved.children}
      </HoverCardPrimitive.Trigger>
    );
  }
);
HoverCardTrigger.displayName = "HoverCardTrigger";

export interface HoverCardContentProps
  extends Omit<React.ComponentPropsWithoutRef<typeof HoverCardPrimitive.Popup>, "render">,
    AsChildRenderProps<Record<string, unknown>, HoverCardPrimitive.Popup.State> {
  align?: HoverCardPrimitive.Positioner.Props["align"];
  side?: HoverCardPrimitive.Positioner.Props["side"];
  sideOffset?: HoverCardPrimitive.Positioner.Props["sideOffset"];
  alignOffset?: HoverCardPrimitive.Positioner.Props["alignOffset"];
  collisionPadding?: HoverCardPrimitive.Positioner.Props["collisionPadding"];
  sticky?: HoverCardPrimitive.Positioner.Props["sticky"];
  keepMounted?: boolean | undefined;
  forceMount?: boolean | undefined;
}

const HoverCardContent = React.forwardRef<HTMLDivElement, HoverCardContentProps>(
  (
    {
      className,
      align = "center",
      sideOffset = 4,
      side,
      alignOffset,
      collisionPadding,
      sticky,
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
      defaultProps: { "data-slot": "hover-card-content" },
    });
    return (
      <HoverCardPrimitive.Portal
        {...(resolvedKeepMounted !== undefined ? { keepMounted: resolvedKeepMounted } : {})}
      >
        <HoverCardPrimitive.Positioner
          align={align}
          sideOffset={sideOffset}
          className="z-50"
          {...(side !== undefined ? { side } : {})}
          {...(alignOffset !== undefined ? { alignOffset } : {})}
          {...(collisionPadding !== undefined ? { collisionPadding } : {})}
          {...(sticky !== undefined ? { sticky } : {})}
        >
          <HoverCardPrimitive.Popup
            ref={ref}
            render={stateRender as HoverCardPrimitive.Popup.Props["render"]}
            className={cn(
              "z-50 w-64 rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-none",
              className
            )}
            {...props}
          >
            {resolved.children}
          </HoverCardPrimitive.Popup>
        </HoverCardPrimitive.Positioner>
      </HoverCardPrimitive.Portal>
    );
  }
);
HoverCardContent.displayName = "HoverCardContent";

export { HoverCard, HoverCardTrigger, HoverCardContent };
