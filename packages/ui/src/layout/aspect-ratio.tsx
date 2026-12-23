"use client";

import * as React from "react";

import { Slot } from "../internal/slot";

export interface AspectRatioProps
  extends React.ComponentPropsWithoutRef<"div"> {
  /** Desired width-to-height ratio (defaults to 1; non-finite or <= 0 values fall back to 1). */
  ratio?: number | undefined;
  /** Render props onto the single child element instead of an inner `<div>`. */
  asChild?: boolean | undefined;
}

const AspectRatio = React.forwardRef<HTMLDivElement, AspectRatioProps>(
  ({ ratio = 1, style, asChild = false, ...props }, ref) => {
    const safeRatio =
      typeof ratio === "number" && Number.isFinite(ratio) && ratio > 0
        ? ratio
        : 1;
    const Comp = asChild ? Slot : "div";

    return (
      <div
        data-radix-aspect-ratio-wrapper=""
        style={{
          position: "relative",
          width: "100%",
          paddingBottom: `${100 / safeRatio}%`,
        }}
      >
        <Comp
          ref={ref}
          data-slot="aspect-ratio"
          {...props}
          style={{
            ...style,
            position: "absolute",
            inset: 0,
          }}
        />
      </div>
    );
  }
);
AspectRatio.displayName = "AspectRatio";

export { AspectRatio };
