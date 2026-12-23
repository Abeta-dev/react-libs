"use client";

import * as React from "react";
import { ScrollArea as ScrollAreaPrimitive } from "@base-ui/react/scroll-area";

import { cn } from "../lib/utils";
import { wrapDirection } from "../internal/base-ui-direction";

const ScrollAreaKeepMountedContext = React.createContext(false);

export interface ScrollAreaProps
  extends React.ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.Root> {
  /** Which scrollbars to show. Default: `'vertical'`. */
  orientation?: "vertical" | "horizontal" | "both" | undefined;
  /** Radix-compatible scrollbar visibility mode (`"always"` keeps scrollbars mounted). */
  type?: "auto" | "always" | "scroll" | "hover" | undefined;
  /** Radix-compatible hide delay in milliseconds (accepted for backward compatibility). */
  scrollHideDelay?: number | undefined;
  /** Optional ref forwarded directly to the scrollable viewport element. */
  viewportRef?: React.Ref<HTMLDivElement> | undefined;
  dir?: "ltr" | "rtl" | undefined;
}

export interface ScrollBarProps
  extends React.ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.Scrollbar> {
  /** Radix-compatible alias for `keepMounted`. */
  forceMount?: boolean | undefined;
}

const ScrollBar = React.forwardRef<HTMLDivElement, ScrollBarProps>(
  ({ className, orientation = "vertical", keepMounted, forceMount, ...props }, ref) => {
    const ctxKeepMounted = React.useContext(ScrollAreaKeepMountedContext);
    const resolvedKeepMounted = keepMounted ?? forceMount ?? ctxKeepMounted;
    return (
      <ScrollAreaPrimitive.Scrollbar
        ref={ref}
        orientation={orientation}
        keepMounted={resolvedKeepMounted}
        data-slot="scroll-area-scrollbar"
        data-orientation={orientation}
        className={cn(
          "flex touch-none select-none transition-colors",
          orientation === "vertical" &&
            "h-full w-2.5 border-l border-l-transparent p-[1px]",
          orientation === "horizontal" &&
            "h-2.5 flex-col border-t border-t-transparent p-[1px]",
          className
        )}
        {...props}
      >
        <ScrollAreaPrimitive.Thumb className="relative flex-1 rounded-full bg-border" />
      </ScrollAreaPrimitive.Scrollbar>
    );
  }
);
ScrollBar.displayName = "ScrollBar";

function partitionScrollBarChildren(children: React.ReactNode): {
  viewportChildren: React.ReactNode[];
  customBars: React.ReactElement<ScrollBarProps>[];
  hasCustomVertical: boolean;
  hasCustomHorizontal: boolean;
} {
  const viewportChildren: React.ReactNode[] = [];
  const customBars: React.ReactElement<ScrollBarProps>[] = [];
  let hasCustomVertical = false;
  let hasCustomHorizontal = false;

  React.Children.forEach(children, (child) => {
    if (React.isValidElement<ScrollBarProps>(child) && child.type === ScrollBar) {
      customBars.push(child);
      const barOrientation = child.props.orientation ?? "vertical";
      if (barOrientation === "horizontal") {
        hasCustomHorizontal = true;
      } else {
        hasCustomVertical = true;
      }
      return;
    }
    viewportChildren.push(child);
  });

  return { viewportChildren, customBars, hasCustomVertical, hasCustomHorizontal };
}

/**
 * ScrollArea — wraps content with custom-styled Base UI scrollbars.
 */
const ScrollArea = React.forwardRef<HTMLDivElement, ScrollAreaProps>(
  (
    {
      className,
      children,
      orientation = "vertical",
      type,
      scrollHideDelay: _scrollHideDelay,
      viewportRef,
      dir,
      ...props
    },
    ref
  ) => {
    const keepMounted = type === "always";
    const { viewportChildren, customBars, hasCustomVertical, hasCustomHorizontal } =
      partitionScrollBarChildren(children);
    const showDefaultVertical =
      (orientation === "vertical" || orientation === "both") && !hasCustomVertical;
    const showDefaultHorizontal =
      (orientation === "horizontal" || orientation === "both") && !hasCustomHorizontal;

    const content = (
      <ScrollAreaKeepMountedContext.Provider value={keepMounted}>
        <ScrollAreaPrimitive.Root
          ref={ref}
          {...(dir !== undefined ? { dir } : {})}
          className={cn("relative overflow-hidden", className)}
          {...props}
        >
          <ScrollAreaPrimitive.Viewport
            ref={viewportRef}
            className="h-full w-full rounded-[inherit]"
          >
            {viewportChildren}
          </ScrollAreaPrimitive.Viewport>
          {showDefaultVertical && <ScrollBar orientation="vertical" />}
          {showDefaultHorizontal && <ScrollBar orientation="horizontal" />}
          {customBars}
          <ScrollAreaPrimitive.Corner />
        </ScrollAreaPrimitive.Root>
      </ScrollAreaKeepMountedContext.Provider>
    );

    return wrapDirection(dir, content);
  }
);
ScrollArea.displayName = "ScrollArea";

export { ScrollArea, ScrollBar };
