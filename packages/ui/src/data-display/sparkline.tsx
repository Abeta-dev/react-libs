"use client";

import * as React from "react";
import { cn } from "../lib/utils";

export type SparklineTone =
  | "primary"
  | "success"
  | "destructive"
  | "warning"
  | "info"
  | "neutral";

export interface SparklineLabels {
  /** Fallback accessible summary when `data` has no finite numbers. */
  empty?: string | undefined;
  /** Accessible summary when the final value is greater than the first value. */
  upwardTrend?: ((start: string, end: string, count: number) => string) | undefined;
  /** Accessible summary when the final value is lower than the first value. */
  downwardTrend?: ((start: string, end: string, count: number) => string) | undefined;
  /** Accessible summary when the first and last values are equal. */
  flatTrend?: ((value: string, count: number) => string) | undefined;
  /** Accessible summary when only one finite data point is available. */
  singlePoint?: ((value: string) => string) | undefined;
}

interface ResolvedSparklineLabels {
  empty: string;
  upwardTrend: (start: string, end: string, count: number) => string;
  downwardTrend: (start: string, end: string, count: number) => string;
  flatTrend: (value: string, count: number) => string;
  singlePoint: (value: string) => string;
}

export interface SparklineProps
  extends Omit<React.SVGProps<SVGSVGElement>, "children" | "width" | "height"> {
  /** Ordered numeric series. Non-finite values (`NaN`, `±Infinity`) are filtered safely. */
  data: ReadonlyArray<number>;
  /** Viewport width in pixels (default: `80`). */
  width?: number | undefined;
  /** Viewport height in pixels (default: `24`). */
  height?: number | undefined;
  /** Semantic color token tone (default: `"primary"`). */
  tone?: SparklineTone | undefined;
  /** Polyline stroke thickness in pixels (default: `1.75`). */
  strokeWidth?: number | undefined;
  /** Renders a soft translucent gradient area beneath the sparkline (default: `true`). */
  showArea?: boolean | undefined;
  /** Highlights the final data point with a circular dot (default: `false`). */
  showLastDot?: boolean | undefined;
  /** Optional explicit lower Y-axis bound. */
  min?: number | undefined;
  /** Optional explicit upper Y-axis bound. */
  max?: number | undefined;
  /** Optional formatter used in the auto-generated `aria-label` trend summary. */
  formatValue?: ((value: number) => string) | undefined;
  /** Localized trend-summary copy overrides. */
  labels?: SparklineLabels | undefined;
}

interface SparklinePoint {
  x: number;
  y: number;
}

const DEFAULT_SPARKLINE_LABELS: ResolvedSparklineLabels = {
  empty: "Sparkline with no data",
  upwardTrend: (start, end, count) =>
    `Sparkline trending up from ${start} to ${end} across ${count} points`,
  downwardTrend: (start, end, count) =>
    `Sparkline trending down from ${start} to ${end} across ${count} points`,
  flatTrend: (value, count) => `Sparkline flat at ${value} across ${count} points`,
  singlePoint: (value) => `Sparkline single point at ${value}`,
};

function resolveSparklineLabels(labels?: SparklineLabels): ResolvedSparklineLabels {
  return {
    empty: labels?.empty ?? DEFAULT_SPARKLINE_LABELS.empty,
    upwardTrend: labels?.upwardTrend ?? DEFAULT_SPARKLINE_LABELS.upwardTrend,
    downwardTrend: labels?.downwardTrend ?? DEFAULT_SPARKLINE_LABELS.downwardTrend,
    flatTrend: labels?.flatTrend ?? DEFAULT_SPARKLINE_LABELS.flatTrend,
    singlePoint: labels?.singlePoint ?? DEFAULT_SPARKLINE_LABELS.singlePoint,
  };
}

function getSparklineToneClass(tone: SparklineTone): string {
  switch (tone) {
    case "success":
      return "text-success";
    case "destructive":
      return "text-destructive";
    case "warning":
      return "text-warning";
    case "info":
      return "text-info";
    case "neutral":
      return "text-muted-foreground";
    case "primary":
    default:
      return "text-primary";
  }
}

function defaultFormatValue(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
}

function resolvePositiveDimension(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function resolveYBounds(
  values: ReadonlyArray<number>,
  explicitMin: number | undefined,
  explicitMax: number | undefined
): { minBound: number; span: number } {
  let dataMin = values.at(0) ?? 0;
  let dataMax = dataMin;
  for (const v of values) {
    if (v < dataMin) dataMin = v;
    if (v > dataMax) dataMax = v;
  }

  const hasExplicitMin = typeof explicitMin === "number" && Number.isFinite(explicitMin);
  const hasExplicitMax = typeof explicitMax === "number" && Number.isFinite(explicitMax);
  let minBound = hasExplicitMin ? explicitMin : dataMin;
  let maxBound = hasExplicitMax ? explicitMax : dataMax;

  if (hasExplicitMin && !hasExplicitMax) {
    maxBound = Math.max(maxBound, minBound);
  } else if (!hasExplicitMin && hasExplicitMax) {
    minBound = Math.min(minBound, maxBound);
  } else if (minBound > maxBound) {
    [minBound, maxBound] = [maxBound, minBound];
  }
  return { minBound, span: maxBound - minBound };
}

function computeSparklineGeometry(
  values: ReadonlyArray<number>,
  width: number,
  height: number,
  pad: number,
  explicitMin: number | undefined,
  explicitMax: number | undefined
): SparklinePoint[] {
  if (values.length === 0) return [];
  if (values.length === 1) {
    return [{ x: width / 2, y: height / 2 }];
  }

  const { minBound, span } = resolveYBounds(values, explicitMin, explicitMax);
  const innerWidth = Math.max(1, width - pad * 2);
  const innerHeight = Math.max(1, height - pad * 2);

  return values.map((value, idx) => {
    const x = pad + (idx / (values.length - 1)) * innerWidth;
    const clamped = span > 0 ? Math.min(1, Math.max(0, (value - minBound) / span)) : 0.5;
    const y = height - pad - clamped * innerHeight;
    return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
  });
}

function buildTrendSummary(
  values: ReadonlyArray<number>,
  formatValue: (value: number) => string,
  labels: ResolvedSparklineLabels
): { summary: string; trend: "up" | "down" | "flat" | "empty" } {
  const first = values.at(0);
  const last = values.at(-1);
  if (first === undefined || last === undefined) {
    return { summary: labels.empty, trend: "empty" };
  }
  if (values.length === 1) {
    return { summary: labels.singlePoint(formatValue(first)), trend: "flat" };
  }
  if (last > first) {
    return {
      summary: labels.upwardTrend(formatValue(first), formatValue(last), values.length),
      trend: "up",
    };
  }
  if (last < first) {
    return {
      summary: labels.downwardTrend(formatValue(first), formatValue(last), values.length),
      trend: "down",
    };
  }
  return {
    summary: labels.flatTrend(formatValue(first), values.length),
    trend: "flat",
  };
}

function SparklineGraphic({
  points,
  width,
  height,
  pad,
  strokeWidth,
  dotRadius,
  showArea,
  showLastDot,
  gradientId,
}: {
  points: ReadonlyArray<SparklinePoint>;
  width: number;
  height: number;
  pad: number;
  strokeWidth: number;
  dotRadius: number;
  showArea: boolean;
  showLastDot: boolean;
  gradientId: string;
}) {
  if (points.length === 0) {
    return (
      <line
        x1={pad}
        y1={height / 2}
        x2={width - pad}
        y2={height / 2}
        stroke="currentColor"
        strokeOpacity={0.25}
        strokeWidth={1}
        strokeDasharray="2 2"
      />
    );
  }

  const polylinePoints = points.map((pt) => `${pt.x},${pt.y}`).join(" ");
  const firstPoint = points.at(0);
  const lastPoint = points.at(-1);
  const areaPoints =
    firstPoint && lastPoint
      ? `${firstPoint.x},${height - pad} ${polylinePoints} ${lastPoint.x},${height - pad}`
      : "";

  return (
    <>
      {points.length >= 2 && showArea ? (
        <>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity={0.24} />
              <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
            </linearGradient>
          </defs>
          <polygon data-slot="sparkline-area" points={areaPoints} fill={`url(#${gradientId})`} />
        </>
      ) : null}

      {points.length >= 2 ? (
        <polyline
          data-slot="sparkline-line"
          points={polylinePoints}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : null}

      {lastPoint && (showLastDot || points.length === 1) ? (
        <circle
          data-slot="sparkline-dot"
          cx={lastPoint.x}
          cy={lastPoint.y}
          r={dotRadius}
          fill="currentColor"
        />
      ) : null}
    </>
  );
}

/**
 * Lightweight zero-dependency accessible pure-SVG inline sparkline with optional
 * area gradient fill, last-point dot, NaN/empty resilience, and semantic token theming.
 */
export const Sparkline = React.forwardRef<SVGSVGElement, SparklineProps>(function Sparkline(
  {
    data,
    width = 80,
    height = 24,
    tone = "primary",
    strokeWidth = 1.75,
    showArea = true,
    showLastDot = false,
    min,
    max,
    formatValue = defaultFormatValue,
    labels,
    className,
    "aria-label": ariaLabelProp,
    "aria-labelledby": ariaLabelledByProp,
    "aria-hidden": ariaHiddenProp,
    ...rest
  },
  ref
) {
  const rawId = React.useId();
  const gradientId = `sparkline-grad-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const safeWidth = resolvePositiveDimension(width, 80);
  const safeHeight = resolvePositiveDimension(height, 24);
  const safeStroke = resolvePositiveDimension(strokeWidth, 1.75);
  const dotRadius = Math.max(2, safeStroke * 1.25);
  const pad = Math.min(
    Math.max(safeStroke, showLastDot ? dotRadius + 0.5 : 2),
    Math.min(safeWidth, safeHeight) / 4
  );

  const validValues = React.useMemo(
    () => data.filter((v) => typeof v === "number" && Number.isFinite(v)),
    [data]
  );
  const points = React.useMemo(
    () => computeSparklineGeometry(validValues, safeWidth, safeHeight, pad, min, max),
    [validValues, safeWidth, safeHeight, pad, min, max]
  );

  const resolvedLabels = resolveSparklineLabels(labels);
  const { summary, trend } = buildTrendSummary(validValues, formatValue, resolvedLabels);
  const isDecorative = ariaHiddenProp === true || ariaHiddenProp === "true";
  const computedAriaLabel = isDecorative || ariaLabelledByProp ? undefined : (ariaLabelProp ?? summary);

  return (
    <svg
      ref={ref}
      width={safeWidth}
      height={safeHeight}
      viewBox={`0 0 ${safeWidth} ${safeHeight}`}
      role={isDecorative ? undefined : "img"}
      aria-label={computedAriaLabel}
      aria-labelledby={ariaLabelledByProp}
      aria-hidden={ariaHiddenProp}
      data-slot="sparkline"
      data-tone={tone}
      data-trend={trend}
      data-empty={validValues.length === 0 ? "true" : "false"}
      className={cn("inline-block shrink-0 overflow-visible", getSparklineToneClass(tone), className)}
      {...rest}
    >
      <SparklineGraphic
        points={points}
        width={safeWidth}
        height={safeHeight}
        pad={pad}
        strokeWidth={safeStroke}
        dotRadius={dotRadius}
        showArea={showArea}
        showLastDot={showLastDot}
        gradientId={gradientId}
      />
    </svg>
  );
});

Sparkline.displayName = "Sparkline";
