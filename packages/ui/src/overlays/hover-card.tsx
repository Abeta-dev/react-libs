"use client";

import * as React from "react";
import { PreviewCard as HoverCardPrimitive } from "@base-ui/react/preview-card";

import { cn } from "../lib/utils";
import {
  type AsChildRenderProps,
  extractPositionerProps,
  openDataState,
  resolveBaseUiStateRender,
} from "../internal/base-ui-compat";
import {
  type OverlayDismissCompatProps,
  OverlayDismissGuardsContext,
  useOverlayDismissRoot,
  useOverlayPopupCompat,
} from "../internal/base-ui-dismiss";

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
  const { guardsRef, handleOpenChange } = useOverlayDismissRoot(onOpenChange);
  const delayCtx = React.useMemo(
    () => ({ delay: openDelay, closeDelay }),
    [openDelay, closeDelay]
  );
  return (
    <OverlayDismissGuardsContext.Provider value={guardsRef}>
      <HoverCardDelayContext.Provider value={delayCtx}>
        <HoverCardPrimitive.Root {...props} onOpenChange={handleOpenChange}>
          {children}
        </HoverCardPrimitive.Root>
      </HoverCardDelayContext.Provider>
    </OverlayDismissGuardsContext.Provider>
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
    const resolved = resolveBaseUiStateRender({
      asChild,
      render,
      children,
      defaultNativeButton: false,
      defaultTag: "a",
      getDataState: openDataState,
    });
    return (
      <HoverCardPrimitive.Trigger
        ref={ref}
        render={resolved.render as HoverCardPrimitive.Trigger.Props["render"]}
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
    AsChildRenderProps<Record<string, unknown>, HoverCardPrimitive.Popup.State>,
    OverlayDismissCompatProps {
  align?: HoverCardPrimitive.Positioner.Props["align"];
  side?: HoverCardPrimitive.Positioner.Props["side"];
  sideOffset?: HoverCardPrimitive.Positioner.Props["sideOffset"];
  alignOffset?: HoverCardPrimitive.Positioner.Props["alignOffset"];
  collisionPadding?: HoverCardPrimitive.Positioner.Props["collisionPadding"];
  collisionBoundary?: HoverCardPrimitive.Positioner.Props["collisionBoundary"];
  collisionAvoidance?: HoverCardPrimitive.Positioner.Props["collisionAvoidance"];
  /** Radix-compatible flag disabling collision flipping/shifting when `false`. */
  avoidCollisions?: boolean | undefined;
  sticky?: HoverCardPrimitive.Positioner.Props["sticky"];
  keepMounted?: boolean | undefined;
  forceMount?: boolean | undefined;
}

const HoverCardContent = React.forwardRef<HTMLDivElement, HoverCardContentProps>(
  ({ className, keepMounted, forceMount, ...rawProps }, ref) => {
    const resolvedKeepMounted = keepMounted ?? forceMount;
    const { positionerProps, restProps } = extractPositionerProps(rawProps, {
      align: "center",
      sideOffset: 4,
    });
    const { resolved, popupProps } = useOverlayPopupCompat(restProps, {
      "data-slot": "hover-card-content",
    });
    return (
      <HoverCardPrimitive.Portal
        {...(resolvedKeepMounted !== undefined ? { keepMounted: resolvedKeepMounted } : {})}
      >
        <HoverCardPrimitive.Positioner
          className="z-50"
          {...(positionerProps as Partial<HoverCardPrimitive.Positioner.Props>)}
        >
          <HoverCardPrimitive.Popup
            ref={ref}
            render={resolved.render as HoverCardPrimitive.Popup.Props["render"]}
            className={cn(
              "z-50 w-64 rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-none",
              className
            )}
            {...popupProps}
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
