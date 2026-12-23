"use client";

import * as React from "react";
import { ScrollArea as ScrollAreaPrimitive } from "@base-ui/react/scroll-area";

import { cn } from "../lib/utils";

const ScrollAreaKeepMountedContext = React.createContext(false);

export interface ScrollAreaProps
  extends React.ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.Root> {
  /** Which scrollbars to show. Default: `'vertical'`. */
  orientation?: "vertical" | "horizontal" | "both" | undefined;
  /** Radix-compatible scrollbar visibility mode (`"always"` keeps scrollbars mounted). */
  type?: "auto" | "always" | "scroll" | "hover" | undefined;
  /** Radix-compatible hide delay in milliseconds (accepted for backward compatibility). */
  scrollHideDelay?: number | undefined;
  dir?: "ltr" | "rtl" | undefined;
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
      dir,
      ...props
    },
    ref
  ) => {
    const keepMounted = type === "always";
    return (
      <ScrollAreaKeepMountedContext.Provider value={keepMounted}>
        <ScrollAreaPrimitive.Root
          ref={ref}
          {...(dir !== undefined ? { dir } : {})}
          className={cn("relative overflow-hidden", className)}
          {...props}
        >
          <ScrollAreaPrimitive.Viewport className="h-full w-full rounded-[inherit]">
            {children}
          </ScrollAreaPrimitive.Viewport>
          {(orientation === "vertical" || orientation === "both") && (
            <ScrollBar orientation="vertical" />
          )}
          {(orientation === "horizontal" || orientation === "both") && (
            <ScrollBar orientation="horizontal" />
          )}
          <ScrollAreaPrimitive.Corner />
        </ScrollAreaPrimitive.Root>
      </ScrollAreaKeepMountedContext.Provider>
    );
  }
);
ScrollArea.displayName = "ScrollArea";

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

export { ScrollArea, ScrollBar };
