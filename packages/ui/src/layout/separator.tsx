"use client";

import * as React from "react";

import { cn } from "../lib/utils";

export interface SeparatorProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Either `"horizontal"` or `"vertical"`. Defaults to `"horizontal"`. */
  orientation?: "horizontal" | "vertical" | undefined;
  /**
   * When `true`, signifies that it is purely visual, carries no semantic
   * meaning, and ensures it is not present in the accessibility tree.
   * Defaults to `true`.
   */
  decorative?: boolean | undefined;
}

const Separator = React.forwardRef<HTMLDivElement, SeparatorProps>(
  (
    { className, orientation = "horizontal", decorative = true, ...props },
    ref
  ) => (
    <div
      ref={ref}
      data-orientation={orientation}
      role={decorative ? "none" : "separator"}
      aria-orientation={decorative ? undefined : orientation}
      className={cn(
        "shrink-0 bg-border",
        orientation === "horizontal" ? "h-[1px] w-full" : "h-full w-[1px]",
        className
      )}
      {...props}
    />
  )
);
Separator.displayName = "Separator";

export { Separator };
