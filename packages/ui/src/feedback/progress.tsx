"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../lib/utils";

// Inject shimmer keyframe once
const SHIMMER_STYLE_ID = "progress-shimmer";
if (typeof document !== "undefined" && !document.getElementById(SHIMMER_STYLE_ID)) {
  const style = document.createElement("style");
  style.id = SHIMMER_STYLE_ID;
  // eslint-disable-next-line design-tokens/no-hardcoded-colors
  style.textContent = `
    @keyframes progress-shimmer {
      0%   { transform: translateX(-100%) skewX(-15deg); }
      100% { transform: translateX(200%)  skewX(-15deg); }
    }
    .progress-shimmer::after {
      content: '';
      position: absolute;
      inset: 0;
      background: linear-gradient(
        90deg,
        transparent 0%,
        rgba(255,255,255,0.25) 50%,
        transparent 100%
      );
      animation: progress-shimmer 1.6s ease-in-out infinite;
    }
    @media (prefers-reduced-motion: reduce) {
      .progress-shimmer::after {
        animation: none;
      }
    }
  `;
  document.head.appendChild(style);
}

const progressVariants = cva(
  "relative h-2 w-full overflow-hidden rounded-full",
  {
    variants: {
      variant: {
        default: "bg-primary/20",
        success: "bg-emerald-200 dark:bg-emerald-900/40",
        warning: "bg-amber-200  dark:bg-amber-900/40",
        danger: "bg-red-200    dark:bg-red-900/40",
      },
    },
    defaultVariants: { variant: "default" },
  }
);

const indicatorVariants = cva(
  "h-full w-full flex-1 transition-all duration-500 ease-in-out",
  {
    variants: {
      variant: {
        default: "bg-primary",
        success: "bg-emerald-500 dark:bg-emerald-400",
        warning: "bg-amber-500  dark:bg-amber-400",
        danger: "bg-red-500    dark:bg-red-400",
      },
    },
    defaultVariants: { variant: "default" },
  }
);

function defaultGetValueLabel(value: number, max: number): string {
  return `${Math.round((value / max) * 100)}%`;
}

function resolveProgressState(
  currentValue: number | null,
  safeMax: number
): "indeterminate" | "complete" | "loading" {
  if (currentValue === null) return "indeterminate";
  return currentValue === safeMax ? "complete" : "loading";
}

export interface ProgressProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof progressVariants> {
  /** The current progress value (between `0` and `max`), or `null`/`undefined` for indeterminate. */
  value?: number | null | undefined;
  /** The maximum progress value. Defaults to `100`. */
  max?: number | undefined;
  /** Accessible text formatter for `aria-valuetext`. */
  getValueLabel?: ((value: number, max: number) => string) | undefined;
  /** Show a shimmer animation over the progress bar */
  shimmer?: boolean | undefined;
  /** Show a percentage label to the right of the bar */
  showLabel?: boolean | undefined;
}

const Progress = React.forwardRef<HTMLDivElement, ProgressProps>(
  (
    {
      className,
      value,
      max = 100,
      getValueLabel = defaultGetValueLabel,
      variant,
      shimmer = false,
      showLabel = false,
      ...props
    },
    ref
  ) => {
    const safeMax =
      typeof max === "number" && Number.isFinite(max) && max > 0 ? max : 100;
    const isValidValue =
      typeof value === "number" &&
      Number.isFinite(value) &&
      value >= 0 &&
      value <= safeMax;
    const currentValue = isValidValue ? value : null;
    const dataState = resolveProgressState(currentValue, safeMax);
    const valueLabel =
      currentValue !== null ? getValueLabel(currentValue, safeMax) : undefined;
    const pct =
      typeof value === "number" && Number.isFinite(value)
        ? Math.min(100, Math.max(0, (value / safeMax) * 100))
        : 0;

    return (
      <div className={cn("flex items-center gap-2", showLabel && "gap-3")}>
        <div
          ref={ref}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={safeMax}
          aria-valuenow={currentValue ?? undefined}
          aria-valuetext={valueLabel}
          data-state={dataState}
          data-value={currentValue ?? undefined}
          data-max={safeMax}
          className={cn(progressVariants({ variant }), "flex-1", className)}
          {...props}
        >
          <div
            data-state={dataState}
            data-value={currentValue ?? undefined}
            data-max={safeMax}
            className={cn(
              indicatorVariants({ variant }),
              shimmer && "progress-shimmer relative"
            )}
            style={{ transform: `translateX(-${100 - pct}%)` }}
          />
        </div>
        {showLabel && (
          <span className="w-9 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
            {Math.round(pct)}%
          </span>
        )}
      </div>
    );
  }
);
Progress.displayName = "Progress";

export { Progress };
