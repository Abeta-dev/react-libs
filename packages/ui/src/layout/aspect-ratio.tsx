"use client";

import * as React from "react";

export interface AspectRatioProps extends React.HTMLAttributes<HTMLDivElement> {
  /** The desired width-to-height ratio (e.g. `16 / 9`). Defaults to `1`. */
  ratio?: number | undefined;
}

const AspectRatio = React.forwardRef<HTMLDivElement, AspectRatioProps>(
  ({ ratio = 1, style, ...props }, ref) => {
    const safeRatio =
      typeof ratio === "number" && Number.isFinite(ratio) && ratio > 0
        ? ratio
        : 1;

    return (
      <div
        style={{
          position: "relative",
          width: "100%",
          paddingBottom: `${100 / safeRatio}%`,
        }}
        data-radix-aspect-ratio-wrapper=""
      >
        <div
          {...props}
          ref={ref}
          style={{
            ...style,
            position: "absolute",
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
          }}
        />
      </div>
    );
  }
);
AspectRatio.displayName = "AspectRatio";

export { AspectRatio };
