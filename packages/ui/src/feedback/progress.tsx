"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { Slot } from "../internal/slot";
import { cn } from "../lib/utils";

const DEFAULT_MAX = 100;
const SHIMMER_STYLE_ID = "progress-shimmer";

function ensureShimmerStyle(): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(SHIMMER_STYLE_ID)) return;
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

function defaultGetValueLabel(value: number, max: number): string {
  return `${Math.round((value / max) * 100)}%`;
}

function isValidMaxNumber(max: unknown): max is number {
  return typeof max === "number" && Number.isFinite(max) && max > 0;
}

function resolveProgressState(
  value: number | null,
  max: number
): "indeterminate" | "complete" | "loading" {
  if (value === null) return "indeterminate";
  return value === max ? "complete" : "loading";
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

export interface ProgressProps
  extends React.ComponentPropsWithoutRef<"div">,
    VariantProps<typeof progressVariants> {
  /** Current progress value between `0` and `max`, or `null`/`undefined` for indeterminate. */
  value?: number | null | undefined;
  /** Maximum progress value (must be finite and > 0; defaults to `100`). */
  max?: number | undefined;
  /** Formats the accessible `aria-valuetext` label for determinate progress. */
  getValueLabel?: ((value: number, max: number) => string) | undefined;
  /** Render the progressbar root props onto a single child element. */
  asChild?: boolean | undefined;
  /** Show a shimmer animation over the progress bar */
  shimmer?: boolean | undefined;
  /** Show a percentage label to the right of the bar */
  showLabel?: boolean | undefined;
}

const Progress = React.forwardRef<HTMLDivElement, ProgressProps>(
  (
    {
      className,
      value: valueProp = null,
      max: maxProp = DEFAULT_MAX,
      getValueLabel = defaultGetValueLabel,
      asChild = false,
      variant,
      shimmer = false,
      showLabel = false,
      children,
      ...props
    },
    ref
  ) => {
    React.useEffect(() => {
      if (shimmer) {
        ensureShimmerStyle();
      }
    }, [shimmer]);

    const validMax = isValidMaxNumber(maxProp) ? maxProp : DEFAULT_MAX;
    const validValue =
      typeof valueProp === "number" && Number.isFinite(valueProp)
        ? Math.min(Math.max(valueProp, 0), validMax)
        : null;
    const state = resolveProgressState(validValue, validMax);
    const valueLabel =
      validValue === null ? undefined : getValueLabel(validValue, validMax);
    const pct = validValue === null ? 0 : (validValue / validMax) * 100;

    const indicator = (
      <div
        data-slot="progress-indicator"
        data-state={state}
        data-value={validValue ?? undefined}
        data-max={validMax}
        className={cn(
          indicatorVariants({ variant }),
          shimmer && "progress-shimmer relative"
        )}
        style={{ transform: `translateX(-${100 - pct}%)` }}
      />
    );

    const rootProps = {
      ref,
      "data-slot": "progress",
      role: "progressbar" as const,
      "aria-valuemax": validMax,
      "aria-valuemin": 0,
      "aria-valuenow": validValue ?? undefined,
      "aria-valuetext": valueLabel,
      "data-state": state,
      "data-value": validValue ?? undefined,
      "data-max": validMax,
      className: cn(progressVariants({ variant }), "flex-1", className),
      ...props,
    };

    const progressBar =
      asChild && React.isValidElement<{ children?: React.ReactNode }>(children) ? (
        <Slot {...rootProps}>
          {React.cloneElement(
            children,
            undefined,
            children.props.children ?? indicator
          )}
        </Slot>
      ) : (
        <div {...rootProps}>{indicator}</div>
      );

    return (
      <div className={cn("flex items-center gap-2", showLabel && "gap-3")}>
        {progressBar}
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
