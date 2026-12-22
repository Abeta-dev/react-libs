"use client";

import * as React from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { cn } from "../lib/utils";

export type DeltaDirection = "up" | "down" | "flat";
export type DeltaPolarity = "positive" | "negative" | "neutral";
export type DeltaPillSize = "sm" | "md";

export interface DeltaPillLabels {
  /** Prefix for positive change in `aria-label` (default: `"Increased by"`). */
  increased?: string | undefined;
  /** Prefix for negative change in `aria-label` (default: `"Decreased by"`). */
  decreased?: string | undefined;
  /** Label for zero / flat change in `aria-label` (default: `"No change"`). */
  unchanged?: string | undefined;
  /** Semantic polarity qualifier for favorable outcomes (default: `"favorable"`). */
  favorable?: string | undefined;
  /** Semantic polarity qualifier for unfavorable outcomes (default: `"unfavorable"`). */
  unfavorable?: string | undefined;
}

interface ResolvedDeltaLabels {
  increased: string;
  decreased: string;
  unchanged: string;
  favorable: string;
  unfavorable: string;
}

export interface DeltaPillProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, "children"> {
  /** Numeric delta value (e.g. `12.4`, `-3.1`, `0`). Non-finite or nullish values render `fallback`. */
  value: number | null | undefined;
  /**
   * Invert polarity semantics for metrics where lower values are better (e.g. latency, error rate, churn).
   * Default: `false` (positive is favorable).
   */
  invertPolarity?: boolean | undefined;
  /** Unit suffix appended after the formatted magnitude (default: `"%"`). */
  suffix?: string | undefined;
  /** Optional prefix placed between the sign and magnitude (e.g. `"$"`). */
  prefix?: string | undefined;
  /** Optional fixed decimal precision (`0`–`6`). When omitted, formats up to 1 decimal place cleanly (`0%`, `+12.4%`, `-3.1%`). */
  decimals?: number | undefined;
  /** Visual density scale (default: `"sm"`). */
  size?: DeltaPillSize | undefined;
  /** Render a directional icon alongside the sign so state never relies on color alone (default: `true`). */
  showIcon?: boolean | undefined;
  /** Optional fallback node rendered when `value` is nullish or non-finite (default: `null`). */
  fallback?: React.ReactNode | undefined;
  /** Localized strings used in the auto-generated `aria-label`. */
  labels?: DeltaPillLabels | undefined;
}

const DEFAULT_DELTA_LABELS: ResolvedDeltaLabels = {
  increased: "Increased by",
  decreased: "Decreased by",
  unchanged: "No change",
  favorable: "favorable",
  unfavorable: "unfavorable",
};

function resolveDeltaLabels(labels?: DeltaPillLabels): ResolvedDeltaLabels {
  return {
    increased: labels?.increased ?? DEFAULT_DELTA_LABELS.increased,
    decreased: labels?.decreased ?? DEFAULT_DELTA_LABELS.decreased,
    unchanged: labels?.unchanged ?? DEFAULT_DELTA_LABELS.unchanged,
    favorable: labels?.favorable ?? DEFAULT_DELTA_LABELS.favorable,
    unfavorable: labels?.unfavorable ?? DEFAULT_DELTA_LABELS.unfavorable,
  };
}

function formatDeltaMagnitude(
  absValue: number,
  decimals: number | undefined
): { formatted: string; isZero: boolean } {
  if (typeof decimals === "number" && Number.isFinite(decimals)) {
    const clamped = Math.min(6, Math.max(0, Math.floor(decimals)));
    const threshold = 0.5 * 10 ** -clamped;
    if (absValue < threshold) {
      return { formatted: (0).toFixed(clamped), isZero: true };
    }
    const formatted = absValue.toFixed(clamped);
    return { formatted, isZero: Number(formatted) === 0 };
  }

  if (absValue < 0.05) {
    return { formatted: "0", isZero: true };
  }
  const rounded = Math.round(absValue * 10) / 10;
  return {
    formatted: Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1),
    isZero: rounded === 0,
  };
}

function resolveDirection(value: number, isZero: boolean): DeltaDirection {
  if (isZero) return "flat";
  return value > 0 ? "up" : "down";
}

function resolvePolarity(
  direction: DeltaDirection,
  invertPolarity: boolean
): DeltaPolarity {
  if (direction === "flat") return "neutral";
  const isFavorable = invertPolarity ? direction === "down" : direction === "up";
  return isFavorable ? "positive" : "negative";
}

function resolveSign(direction: DeltaDirection): string {
  if (direction === "up") return "+";
  if (direction === "down") return "-";
  return "";
}

function getPolarityClasses(polarity: DeltaPolarity): string {
  switch (polarity) {
    case "positive":
      return "border-success/30 bg-success/10 text-success";
    case "negative":
      return "border-destructive/30 bg-destructive/10 text-destructive";
    case "neutral":
    default:
      return "border-border bg-muted text-foreground";
  }
}

function buildAriaLabel(
  direction: DeltaDirection,
  polarity: DeltaPolarity,
  magnitudeText: string,
  labels: ResolvedDeltaLabels
): string {
  if (direction === "flat") {
    return `${labels.unchanged} (${magnitudeText})`;
  }
  const directionText = direction === "up" ? labels.increased : labels.decreased;
  const polarityText = polarity === "positive" ? labels.favorable : labels.unfavorable;
  return `${directionText} ${magnitudeText} (${polarityText})`;
}

function DeltaDirectionIcon({
  direction,
  size,
}: {
  direction: DeltaDirection;
  size: DeltaPillSize;
}) {
  const iconClass = size === "md" ? "h-3.5 w-3.5 shrink-0" : "h-3 w-3 shrink-0";
  if (direction === "flat") return <Minus aria-hidden="true" className={iconClass} />;
  if (direction === "up") return <ArrowUpRight aria-hidden="true" className={iconClass} />;
  return <ArrowDownRight aria-hidden="true" className={iconClass} />;
}

/**
 * Compact WCAG 2.2 AA metric delta pill (`+12.4%`, `-3.1%`, `0%`) combining sign,
 * directional icon, semantic polarity tokens, and descriptive `aria-label` so change
 * direction and favorability never rely on color alone.
 */
export const DeltaPill = React.forwardRef<HTMLSpanElement, DeltaPillProps>(function DeltaPill(
  {
    value,
    invertPolarity = false,
    suffix = "%",
    prefix = "",
    decimals,
    size = "sm",
    showIcon = true,
    fallback = null,
    labels,
    className,
    "aria-label": ariaLabelProp,
    ...rest
  },
  ref
) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return <>{fallback}</>;
  }

  const resolvedLabels = resolveDeltaLabels(labels);
  const { formatted, isZero } = formatDeltaMagnitude(Math.abs(value), decimals);
  const direction = resolveDirection(value, isZero);
  const polarity = resolvePolarity(direction, invertPolarity);
  const magnitudeText = `${prefix}${formatted}${suffix}`;
  const visibleText = `${resolveSign(direction)}${magnitudeText}`;
  const resolvedAriaLabel =
    ariaLabelProp ?? buildAriaLabel(direction, polarity, magnitudeText, resolvedLabels);

  return (
    <span
      ref={ref}
      role="img"
      data-slot="delta-pill"
      data-direction={direction}
      data-polarity={polarity}
      aria-label={resolvedAriaLabel}
      className={cn(
        "inline-flex items-center gap-0.5 whitespace-nowrap rounded-full border font-semibold tabular-nums leading-none",
        size === "md" ? "px-2.5 py-1 text-xs" : "px-2 py-0.5 text-[11px]",
        getPolarityClasses(polarity),
        className
      )}
      {...rest}
    >
      {showIcon ? <DeltaDirectionIcon direction={direction} size={size} /> : null}
      <span aria-hidden="true">{visibleText}</span>
    </span>
  );
});

DeltaPill.displayName = "DeltaPill";
