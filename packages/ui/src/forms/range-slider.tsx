"use client";

import * as React from "react";
import { cn } from "../lib/utils";

export interface RangeSliderLabels {
  /** Accessible label for the minimum thumb (default: `"Minimum value"`). */
  minLabel?: string | undefined;
  /** Accessible label for the maximum thumb (default: `"Maximum value"`). */
  maxLabel?: string | undefined;
  /** Accessible label for the slider group when no visible `label` is rendered (default: `"Range"`). */
  groupLabel?: string | undefined;
}

export interface RangeSliderProps {
  /**
   * Ordered discrete numeric stop values (supports non-linear scales such as
   * `[0, 1000, 5000, 10000, 50000, 100000, 1000000]`). Non-finite entries are
   * filtered out and stops are normalized to ascending unique order.
   */
  stops: readonly number[];
  /** Controlled `[min, max]` range expressed in stop values. */
  value?: readonly [number, number] | undefined;
  /** Initial uncontrolled `[min, max]` range expressed in stop values. */
  defaultValue?: readonly [number, number] | undefined;
  /** Invoked whenever either thumb moves with clamped `[min, max]` stop values (`min <= max`). */
  onChange?: ((next: [number, number]) => void) | undefined;
  /** Invoked when a drag or keyboard step commits (`pointerup`, `keyup`, `blur`, or keyboard step). */
  onValueCommit?: ((next: [number, number]) => void) | undefined;
  /** Formats a numeric stop value for visible labels and `aria-valuetext` (default: `String`). */
  formatLabel?: ((value: number) => string) | undefined;
  /** Optional visible label rendered above the slider. */
  label?: React.ReactNode | undefined;
  /** Accessible group label used when `label` is not provided. */
  "aria-label"?: string | undefined;
  /** Explicit accessible label for the minimum thumb (overrides `labels.minLabel`). */
  minAriaLabel?: string | undefined;
  /** Explicit accessible label for the maximum thumb (overrides `labels.maxLabel`). */
  maxAriaLabel?: string | undefined;
  /** Localized accessible labels for thumbs and slider group. */
  labels?: RangeSliderLabels | undefined;
  /** Show formatted min/max value readout above the track (default: `true`). */
  showValueLabels?: boolean | undefined;
  /** Show discrete stop tick marks along the track (default: `false`). */
  showTicks?: boolean | undefined;
  /** Disables both range thumbs. */
  disabled?: boolean | undefined;
  /** Prevents changes while keeping thumbs focusable (`aria-readonly="true"`). */
  readOnly?: boolean | undefined;
  /** Optional form field name prefix (`${name}-min` and `${name}-max`). */
  name?: string | undefined;
  /** Additional classes applied to the outer container. */
  className?: string | undefined;
}

function normalizeStops(rawStops: readonly number[]): number[] {
  const finite = rawStops.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (finite.length === 0) return [0];
  const unique: number[] = [];
  for (const val of finite) {
    if (unique.length === 0 || unique.at(-1) !== val) {
      unique.push(val);
    }
  }
  return unique;
}

function findNearestStopIndex(stops: readonly number[], target: number): number {
  if (stops.length <= 1 || !Number.isFinite(target)) return 0;
  let bestIdx = 0;
  let bestDist = Math.abs((stops.at(0) ?? 0) - target);
  for (let i = 1; i < stops.length; i += 1) {
    const dist = Math.abs((stops.at(i) ?? 0) - target);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function clampIndex(idx: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, idx));
}

function resolveRangeIndices(
  stops: readonly number[],
  pair: readonly [number, number]
): [number, number] {
  const rawMin = findNearestStopIndex(stops, pair[0]);
  const rawMax = findNearestStopIndex(stops, pair[1]);
  return rawMin <= rawMax ? [rawMin, rawMax] : [rawMax, rawMin];
}

function resolveKeyStepIndex(
  key: string,
  currentIdx: number,
  boundMin: number,
  boundMax: number,
  pageStep: number
): number | null {
  switch (key) {
    case "ArrowRight":
    case "ArrowUp":
      return clampIndex(currentIdx + 1, boundMin, boundMax);
    case "ArrowLeft":
    case "ArrowDown":
      return clampIndex(currentIdx - 1, boundMin, boundMax);
    case "PageUp":
      return clampIndex(currentIdx + pageStep, boundMin, boundMax);
    case "PageDown":
      return clampIndex(currentIdx - pageStep, boundMin, boundMax);
    case "Home":
      return boundMin;
    case "End":
      return boundMax;
    default:
      return null;
  }
}

function pickNearestThumb(targetIdx: number, minIdx: number, maxIdx: number): "min" | "max" {
  const distMin = Math.abs(targetIdx - minIdx);
  const distMax = Math.abs(targetIdx - maxIdx);
  if (distMin < distMax) return "min";
  if (distMax < distMin) return "max";
  return targetIdx <= minIdx && minIdx > 0 ? "min" : "max";
}

const NATIVE_RANGE_INPUT_CLASS = cn(
  "pointer-events-none absolute inset-0 m-0 h-11 min-h-11 w-full appearance-none bg-transparent outline-none",
  "[&::-webkit-slider-runnable-track]:appearance-none [&::-webkit-slider-runnable-track]:bg-transparent",
  "[&::-moz-range-track]:appearance-none [&::-moz-range-track]:bg-transparent [&::-moz-range-track]:border-0",
  "[&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:appearance-none",
  "[&::-webkit-slider-thumb]:h-11 [&::-webkit-slider-thumb]:w-11 [&::-webkit-slider-thumb]:rounded-full",
  "[&::-webkit-slider-thumb]:border-0 [&::-webkit-slider-thumb]:bg-transparent [&::-webkit-slider-thumb]:cursor-grab",
  "[&::-webkit-slider-thumb]:active:cursor-grabbing",
  "[&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:appearance-none",
  "[&::-moz-range-thumb]:h-11 [&::-moz-range-thumb]:w-11 [&::-moz-range-thumb]:rounded-full",
  "[&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-transparent [&::-moz-range-thumb]:cursor-grab",
  "[&::-moz-range-thumb]:active:cursor-grabbing",
  "disabled:[&::-webkit-slider-thumb]:cursor-not-allowed disabled:[&::-moz-range-thumb]:cursor-not-allowed"
);

const VISUAL_THUMB_BASE_CLASS = cn(
  "pointer-events-none absolute top-1/2 z-10 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full",
  "border-2 border-primary bg-background shadow-sm transition-transform duration-100 motion-reduce:transition-none"
);

function RangeSliderHeader({
  label,
  labelId,
  showValueLabels,
  formattedMin,
  formattedMax,
}: {
  label: React.ReactNode | undefined;
  labelId: string;
  showValueLabels: boolean;
  formattedMin: string;
  formattedMax: string;
}) {
  if (!label && !showValueLabels) return null;
  return (
    <div className="flex items-center justify-between gap-2 text-sm">
      {label ? (
        <span id={labelId} data-slot="range-slider-label" className="font-medium text-foreground">
          {label}
        </span>
      ) : (
        <span />
      )}
      {showValueLabels ? (
        <span
          data-slot="range-slider-readout"
          className="tabular-nums text-xs font-medium text-muted-foreground"
        >
          {formattedMin === formattedMax ? formattedMin : `${formattedMin} – ${formattedMax}`}
        </span>
      ) : null}
    </div>
  );
}

function RangeSliderTrackVisual({
  trackRef,
  stops,
  minIdx,
  maxIdx,
  minPct,
  maxPct,
  maxStopIndex,
  showTicks,
  disabled,
}: {
  trackRef: React.RefObject<HTMLDivElement | null>;
  stops: readonly number[];
  minIdx: number;
  maxIdx: number;
  minPct: number;
  maxPct: number;
  maxStopIndex: number;
  showTicks: boolean;
  disabled: boolean;
}) {
  return (
    <div
      ref={trackRef}
      aria-hidden="true"
      data-slot="range-slider-track"
      className={cn(
        "pointer-events-none absolute inset-x-[22px] top-1/2 z-0 h-1.5 -translate-y-1/2 rounded-full bg-muted",
        disabled && "opacity-50"
      )}
    >
      <div
        data-slot="range-slider-range"
        className="absolute inset-y-0 rounded-full bg-primary transition-[left,width] duration-75 motion-reduce:transition-none"
        style={{
          left: `${minPct}%`,
          width: `${Math.max(0, maxPct - minPct)}%`,
        }}
      />
      {showTicks && maxStopIndex > 0
        ? stops.map((stopVal, idx) => {
            const pct = (idx / maxStopIndex) * 100;
            const inRange = idx >= minIdx && idx <= maxIdx;
            return (
              <span
                key={stopVal}
                data-slot="range-slider-tick"
                className={cn(
                  "absolute top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full",
                  inRange ? "bg-primary-foreground/80" : "bg-border"
                )}
                style={{ left: `${pct}%` }}
              />
            );
          })
        : null}
    </div>
  );
}

/**
 * Zero-Radix accessible dual-thumb discrete stop-array range slider backed by native
 * `<input type="range">` controls.
 *
 * Maps non-linear discrete stop arrays (e.g. `[0, 1000, 5000, 10000, 50000, 100000, 1000000]`)
 * evenly across the track, enforces `min <= max` clamping, provides full keyboard navigation
 * (`ArrowLeft`/`ArrowRight`/`ArrowUp`/`ArrowDown`/`PageUp`/`PageDown`/`Home`/`End`),
 * `>= 44px` mobile touch targets, `aria-label` + `aria-valuetext` screen-reader output,
 * and semantic Tailwind v4 / `--abeta-*` design tokens with zero Radix UI dependencies.
 */
export const RangeSlider = React.forwardRef<HTMLDivElement, RangeSliderProps>(function RangeSlider(
  {
    stops: rawStops,
    value,
    defaultValue,
    onChange,
    onValueCommit,
    formatLabel,
    label,
    "aria-label": ariaLabel,
    minAriaLabel,
    maxAriaLabel,
    labels,
    showValueLabels = true,
    showTicks = false,
    disabled = false,
    readOnly = false,
    name,
    className,
  },
  ref
) {
  const labelId = React.useId();
  const trackRef = React.useRef<HTMLDivElement | null>(null);
  const minInputRef = React.useRef<HTMLInputElement | null>(null);
  const maxInputRef = React.useRef<HTMLInputElement | null>(null);

  const stops = React.useMemo(() => normalizeStops(rawStops), [rawStops]);
  const maxStopIndex = stops.length - 1;
  const firstStop = stops.at(0) ?? 0;
  const lastStop = stops.at(maxStopIndex) ?? firstStop;

  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = React.useState<[number, number]>(() => {
    const initial = defaultValue ?? [firstStop, lastStop];
    const [initMinIdx, initMaxIdx] = resolveRangeIndices(stops, initial);
    return [stops.at(initMinIdx) ?? firstStop, stops.at(initMaxIdx) ?? lastStop];
  });

  const activePair = isControlled ? value : internalValue;
  const [minIdx, maxIdx] = resolveRangeIndices(stops, activePair);
  const minValue = stops.at(minIdx) ?? firstStop;
  const maxValue = stops.at(maxIdx) ?? lastStop;

  const [activeThumb, setActiveThumb] = React.useState<"min" | "max">("max");

  const emitIndices = React.useCallback(
    (nextMinIdx: number, nextMaxIdx: number, commit: boolean) => {
      if (disabled || readOnly) return;
      const nextPair: [number, number] = [
        stops.at(nextMinIdx) ?? firstStop,
        stops.at(nextMaxIdx) ?? lastStop,
      ];
      if (nextMinIdx !== minIdx || nextMaxIdx !== maxIdx) {
        if (!isControlled) {
          setInternalValue(nextPair);
        }
        onChange?.(nextPair);
      }
      if (commit) {
        onValueCommit?.(nextPair);
      }
    },
    [disabled, readOnly, stops, firstStop, lastStop, minIdx, maxIdx, isControlled, onChange, onValueCommit]
  );

  const handleThumbChange = (thumb: "min" | "max", rawIndex: number) => {
    if (disabled || readOnly || !Number.isFinite(rawIndex)) return;
    setActiveThumb(thumb);
    if (thumb === "min") {
      emitIndices(clampIndex(Math.round(rawIndex), 0, maxIdx), maxIdx, false);
    } else {
      emitIndices(minIdx, clampIndex(Math.round(rawIndex), minIdx, maxStopIndex), false);
    }
  };

  const handleThumbKeyDown = (thumb: "min" | "max", event: React.KeyboardEvent<HTMLInputElement>) => {
    const boundMin = thumb === "min" ? 0 : minIdx;
    const boundMax = thumb === "min" ? maxIdx : maxStopIndex;
    const currentIdx = thumb === "min" ? minIdx : maxIdx;
    const pageStep = Math.max(1, Math.round(maxStopIndex / 5));
    const nextIdx = resolveKeyStepIndex(event.key, currentIdx, boundMin, boundMax, pageStep);
    if (nextIdx === null) return;

    event.preventDefault();
    if (disabled || readOnly) return;
    setActiveThumb(thumb);
    if (thumb === "min") {
      emitIndices(nextIdx, maxIdx, true);
    } else {
      emitIndices(minIdx, nextIdx, true);
    }
  };

  const handleTrackPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || readOnly || maxStopIndex === 0) return;
    if (event.target !== event.currentTarget) return;
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;

    const fraction = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const targetIdx = clampIndex(Math.round(fraction * maxStopIndex), 0, maxStopIndex);
    const chosen = pickNearestThumb(targetIdx, minIdx, maxIdx);
    setActiveThumb(chosen);

    if (chosen === "min") {
      emitIndices(clampIndex(targetIdx, 0, maxIdx), maxIdx, true);
      minInputRef.current?.focus();
    } else {
      emitIndices(minIdx, clampIndex(targetIdx, minIdx, maxStopIndex), true);
      maxInputRef.current?.focus();
    }
  };

  const format = formatLabel ?? String;
  const formattedMin = format(minValue);
  const formattedMax = format(maxValue);

  const minFrac = maxStopIndex > 0 ? minIdx / maxStopIndex : 0;
  const maxFrac = maxStopIndex > 0 ? maxIdx / maxStopIndex : 1;
  const minPct = minFrac * 100;
  const maxPct = maxFrac * 100;

  // Keep the left-moving min thumb on top when both thumbs meet above index 0 so users can pull min left.
  const minOnTop = minIdx > 0 && (minIdx === maxIdx || activeThumb === "min");

  const resolvedMinLabel = minAriaLabel ?? labels?.minLabel ?? "Minimum value";
  const resolvedMaxLabel = maxAriaLabel ?? labels?.maxLabel ?? "Maximum value";
  const resolvedGroupLabel = ariaLabel ?? labels?.groupLabel ?? "Range";

  return (
    <div
      ref={ref}
      role="group"
      aria-labelledby={label ? labelId : undefined}
      aria-label={label ? undefined : resolvedGroupLabel}
      data-slot="range-slider"
      data-disabled={disabled ? "true" : undefined}
      data-readonly={readOnly ? "true" : undefined}
      className={cn("flex w-full flex-col gap-1.5", className)}
    >
      <RangeSliderHeader
        label={label}
        labelId={labelId}
        showValueLabels={showValueLabels}
        formattedMin={formattedMin}
        formattedMax={formattedMax}
      />

      <div
        data-slot="range-slider-control"
        onPointerDown={handleTrackPointerDown}
        className={cn(
          "relative flex min-h-11 w-full touch-none select-none items-center",
          disabled && "cursor-not-allowed"
        )}
      >
        <input
          ref={minInputRef}
          type="range"
          min={0}
          max={maxStopIndex}
          step={1}
          value={minIdx}
          disabled={disabled}
          name={name ? `${name}-min` : undefined}
          aria-label={resolvedMinLabel}
          aria-valuetext={formattedMin}
          aria-readonly={readOnly || undefined}
          data-slot="range-slider-input-min"
          data-stop-value={String(minValue)}
          onFocus={() => setActiveThumb("min")}
          onChange={(event) => handleThumbChange("min", Number(event.target.value))}
          onKeyDown={(event) => handleThumbKeyDown("min", event)}
          onPointerUp={() => onValueCommit?.([minValue, maxValue])}
          className={cn("peer/min", NATIVE_RANGE_INPUT_CLASS, minOnTop ? "z-30" : "z-20")}
        />

        <input
          ref={maxInputRef}
          type="range"
          min={0}
          max={maxStopIndex}
          step={1}
          value={maxIdx}
          disabled={disabled}
          name={name ? `${name}-max` : undefined}
          aria-label={resolvedMaxLabel}
          aria-valuetext={formattedMax}
          aria-readonly={readOnly || undefined}
          data-slot="range-slider-input-max"
          data-stop-value={String(maxValue)}
          onFocus={() => setActiveThumb("max")}
          onChange={(event) => handleThumbChange("max", Number(event.target.value))}
          onKeyDown={(event) => handleThumbKeyDown("max", event)}
          onPointerUp={() => onValueCommit?.([minValue, maxValue])}
          className={cn("peer/max", NATIVE_RANGE_INPUT_CLASS, minOnTop ? "z-20" : "z-30")}
        />

        <RangeSliderTrackVisual
          trackRef={trackRef}
          stops={stops}
          minIdx={minIdx}
          maxIdx={maxIdx}
          minPct={minPct}
          maxPct={maxPct}
          maxStopIndex={maxStopIndex}
          showTicks={showTicks}
          disabled={disabled}
        />

        <span
          aria-hidden="true"
          data-slot="range-slider-thumb-min"
          className={cn(
            VISUAL_THUMB_BASE_CLASS,
            "peer-hover/min:scale-105 peer-active/min:scale-95",
            "peer-focus-visible/min:ring-2 peer-focus-visible/min:ring-ring peer-focus-visible/min:ring-offset-2 peer-focus-visible/min:ring-offset-background",
            "peer-disabled/min:border-muted-foreground/40 peer-disabled/min:opacity-50"
          )}
          style={{ left: `calc(22px + (100% - 44px) * ${minFrac})` }}
        />

        <span
          aria-hidden="true"
          data-slot="range-slider-thumb-max"
          className={cn(
            VISUAL_THUMB_BASE_CLASS,
            "peer-hover/max:scale-105 peer-active/max:scale-95",
            "peer-focus-visible/max:ring-2 peer-focus-visible/max:ring-ring peer-focus-visible/max:ring-offset-2 peer-focus-visible/max:ring-offset-background",
            "peer-disabled/max:border-muted-foreground/40 peer-disabled/max:opacity-50"
          )}
          style={{ left: `calc(22px + (100% - 44px) * ${maxFrac})` }}
        />
      </div>
    </div>
  );
});
RangeSlider.displayName = "RangeSlider";
