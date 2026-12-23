"use client";

import * as React from "react";
import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip";

import { cn } from "../lib/utils";
import {
  type AsChildRenderProps,
  createStateRender,
  openDataState,
  resolveBaseUiRender,
  wrapBoolChange,
} from "../internal/base-ui-compat";

interface TooltipProviderCompatContextValue {
  disableHoverableContent?: boolean | undefined;
}

const TooltipProviderCompatContext = React.createContext<TooltipProviderCompatContextValue>({});
const TooltipDelayContext = React.createContext<number | undefined>(undefined);

export interface TooltipProviderProps {
  children?: React.ReactNode;
  /** Radix-compatible open delay alias (maps to Base UI `delay`). */
  delayDuration?: number | undefined;
  /** Base UI open delay in milliseconds. */
  delay?: number | undefined;
  /** Radix-compatible skip delay alias (maps to Base UI `timeout`). */
  skipDelayDuration?: number | undefined;
  /** Base UI delay-group timeout in milliseconds. */
  timeout?: number | undefined;
  closeDelay?: number | undefined;
  /** Radix-compatible flag mapping to `disableHoverablePopup`. */
  disableHoverableContent?: boolean | undefined;
}

const TooltipProvider = ({
  delayDuration,
  delay,
  skipDelayDuration,
  timeout,
  closeDelay,
  disableHoverableContent,
  children,
}: TooltipProviderProps) => {
  const resolvedDelay = delay ?? delayDuration;
  const resolvedTimeout = timeout ?? skipDelayDuration;
  const ctxValue = React.useMemo(
    () => ({ disableHoverableContent }),
    [disableHoverableContent]
  );
  return (
    <TooltipProviderCompatContext.Provider value={ctxValue}>
      <TooltipPrimitive.Provider
        {...(resolvedDelay !== undefined ? { delay: resolvedDelay } : {})}
        {...(resolvedTimeout !== undefined ? { timeout: resolvedTimeout } : {})}
        {...(closeDelay !== undefined ? { closeDelay } : {})}
      >
        {children}
      </TooltipPrimitive.Provider>
    </TooltipProviderCompatContext.Provider>
  );
};
TooltipProvider.displayName = "TooltipProvider";

export interface TooltipProps {
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean, eventDetails?: TooltipPrimitive.Root.ChangeEventDetails) => void) | undefined;
  onOpenChangeComplete?: ((open: boolean) => void) | undefined;
  /** Radix-compatible per-tooltip open delay in milliseconds. */
  delayDuration?: number | undefined;
  disableHoverableContent?: boolean | undefined;
  disableHoverablePopup?: boolean | undefined;
  trackCursorAxis?: TooltipPrimitive.Root.Props["trackCursorAxis"];
  disabled?: boolean | undefined;
  children?: React.ReactNode;
}

const Tooltip = ({
  delayDuration,
  disableHoverableContent,
  disableHoverablePopup,
  onOpenChange,
  children,
  ...props
}: TooltipProps) => {
  const providerCtx = React.useContext(TooltipProviderCompatContext);
  const resolvedDisableHoverable =
    disableHoverablePopup ?? disableHoverableContent ?? providerCtx.disableHoverableContent;
  const handleOpenChange = React.useMemo(() => wrapBoolChange(onOpenChange), [onOpenChange]);

  return (
    <TooltipDelayContext.Provider value={delayDuration}>
      <TooltipPrimitive.Root
        {...props}
        {...(resolvedDisableHoverable !== undefined
          ? { disableHoverablePopup: resolvedDisableHoverable }
          : {})}
        {...(handleOpenChange !== undefined ? { onOpenChange: handleOpenChange } : {})}
      >
        {children}
      </TooltipPrimitive.Root>
    </TooltipDelayContext.Provider>
  );
};
Tooltip.displayName = "Tooltip";

export interface TooltipTriggerProps
  extends Omit<React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Trigger>, "render">,
    AsChildRenderProps<Record<string, unknown>, TooltipPrimitive.Trigger.State> {}

const TooltipTrigger = React.forwardRef<HTMLButtonElement, TooltipTriggerProps>(
  ({ asChild, render, children, delay, ...props }, ref) => {
    const contextDelay = React.useContext(TooltipDelayContext);
    const resolvedDelay = delay ?? contextDelay;
    const resolved = resolveBaseUiRender({
      asChild,
      render,
      children,
      defaultNativeButton: true,
    });
    const stateRender = createStateRender({
      defaultTag: "button",
      render: resolved.render,
      getDataState: openDataState,
    });
    return (
      <TooltipPrimitive.Trigger
        ref={ref}
        render={stateRender as TooltipPrimitive.Trigger.Props["render"]}
        {...(resolvedDelay !== undefined ? { delay: resolvedDelay } : {})}
        {...props}
      >
        {resolved.children}
      </TooltipPrimitive.Trigger>
    );
  }
);
TooltipTrigger.displayName = "TooltipTrigger";

const TooltipArrow = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Arrow>
>(({ className, ...props }, ref) => (
  <TooltipPrimitive.Arrow
    ref={ref}
    className={cn("fill-primary", className)}
    {...props}
  />
));
TooltipArrow.displayName = "TooltipArrow";

export interface TooltipContentProps
  extends Omit<React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Popup>, "render">,
    AsChildRenderProps<Record<string, unknown>, TooltipPrimitive.Popup.State> {
  /** Show the directional arrow (default: false) */
  showArrow?: boolean | undefined;
  side?: TooltipPrimitive.Positioner.Props["side"];
  sideOffset?: TooltipPrimitive.Positioner.Props["sideOffset"];
  align?: TooltipPrimitive.Positioner.Props["align"];
  alignOffset?: TooltipPrimitive.Positioner.Props["alignOffset"];
  collisionPadding?: TooltipPrimitive.Positioner.Props["collisionPadding"];
  sticky?: TooltipPrimitive.Positioner.Props["sticky"];
  keepMounted?: boolean | undefined;
  forceMount?: boolean | undefined;
}

const TooltipContent = React.forwardRef<HTMLDivElement, TooltipContentProps>(
  (
    {
      className,
      sideOffset = 6,
      side,
      align,
      alignOffset,
      collisionPadding,
      sticky,
      showArrow = false,
      keepMounted,
      forceMount,
      hidden,
      role = "tooltip",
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
      defaultProps: { "data-slot": "tooltip-content" },
    });

    if (hidden) {
      return null;
    }

    return (
      <TooltipPrimitive.Portal
        {...(resolvedKeepMounted !== undefined ? { keepMounted: resolvedKeepMounted } : {})}
      >
        <TooltipPrimitive.Positioner
          sideOffset={sideOffset}
          className="z-50"
          {...(side !== undefined ? { side } : {})}
          {...(align !== undefined ? { align } : {})}
          {...(alignOffset !== undefined ? { alignOffset } : {})}
          {...(collisionPadding !== undefined ? { collisionPadding } : {})}
          {...(sticky !== undefined ? { sticky } : {})}
        >
          <TooltipPrimitive.Popup
            ref={ref}
            role={role}
            render={stateRender as TooltipPrimitive.Popup.Props["render"]}
            className={cn(
              "z-50 overflow-hidden rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground shadow-sm",
              "animate-in fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95",
              "data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
              className
            )}
            {...props}
          >
            {resolved.children}
            {!asChild && showArrow && <TooltipArrow />}
          </TooltipPrimitive.Popup>
        </TooltipPrimitive.Positioner>
      </TooltipPrimitive.Portal>
    );
  }
);
TooltipContent.displayName = "TooltipContent";

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider, TooltipArrow };
