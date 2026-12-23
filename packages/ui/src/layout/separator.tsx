"use client";

import * as React from "react";

import { Slot } from "../internal/slot";
import { cn } from "../lib/utils";

export type SeparatorOrientation = "horizontal" | "vertical";

export interface SeparatorProps extends React.ComponentPropsWithoutRef<"div"> {
  /** Orientation of the separator (`"horizontal"` by default). */
  orientation?: SeparatorOrientation | undefined;
  /** When `true` (default), renders as purely visual (`role="none"`). When `false`, exposes `role="separator"`. */
  decorative?: boolean | undefined;
  /** Render props onto the single child element instead of a `<div>`. */
  asChild?: boolean | undefined;
}

const Separator = React.forwardRef<HTMLDivElement, SeparatorProps>(
  (
    {
      className,
      orientation = "horizontal",
      decorative = true,
      asChild = false,
      ...props
    },
    ref
  ) => {
    const resolvedOrientation: SeparatorOrientation =
      orientation === "vertical" ? "vertical" : "horizontal";
    let semanticProps: Pick<React.AriaAttributes, "aria-orientation"> & {
      role: "none" | "separator";
    };
    if (decorative) {
      semanticProps = { role: "none" };
    } else if (resolvedOrientation === "vertical") {
      semanticProps = { role: "separator", "aria-orientation": "vertical" };
    } else {
      semanticProps = { role: "separator" };
    }
    const Comp = asChild ? Slot : "div";

    return (
      <Comp
        ref={ref}
        data-slot="separator"
        data-orientation={resolvedOrientation}
        {...semanticProps}
        className={cn(
          "shrink-0 bg-border",
          resolvedOrientation === "horizontal" ? "h-[1px] w-full" : "h-full w-[1px]",
          className
        )}
        {...props}
      />
    );
  }
);
Separator.displayName = "Separator";

export { Separator };
