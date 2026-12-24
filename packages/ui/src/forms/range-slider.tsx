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
  /** Ordered discrete numeric stop values (supports non-linear scales). Normalized to ascending unique order. */
  stops: readonly number[];
  /** Controlled `[min, max]` range expressed in stop values. */
  value?: readonly [number, number] | undefined;
  /** Initial uncontrolled `[min, max]` range expressed in stop values. */
  defaultValue?: readonly [number, number] | undefined;
  /** Invoked whenever either thumb moves with clamped `[min, max]` stop values (`min <= max`). */
  onChange?: ((next: [number, number]) => void) | undefined;
  /** Invoked when a drag or keyboard step commits (`pointerup`, `pointercancel`, `blur`, or keyboard step). */
  onValueCommit?: ((next: [number, number]) => void) | undefined;
  /** Formats a numeric stop value for visible labels and `aria-valuetext` (default: `String`). */
  formatLabel?: ((value: number) => string) | undefined;
  /** Optional visible label rendered above the slider. */
  label?: React.ReactNode | undefined;
  /** Optional DOM id forwarded to the outer group container. */
  id?: string | undefined;
  /** Accessible group label used when `label` is not provided. */
  "aria-label"?: string | undefined;
  /** Optional element ID(s) describing the slider, forwarded to both range inputs. */
  "aria-describedby"?: string | undefined;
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
  /** Minimum numeric distance required between low and high stop values (`high - low >= minGap`, default: `0`). */
  minGap?: number | undefined;
  /** Optional summary rendered below the slider track as a static node or `(low, high) => ReactNode`. Omitted when undefined. */
  summary?: React.ReactNode | ((low: number, high: number) => React.ReactNode) | undefined;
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
    if (unique.length === 0 || unique.at(-1) !== val) unique.push(val);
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

function clampIdx(idx: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, idx));
}

function normalizeMinGap(raw: number | undefined): number {
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : 0;
}

function meetsMinGap(low: number, high: number, gap: number): boolean {
  if (gap <= 0) return high >= low;
  if (high <= low) return false;
  const eps = Math.min(gap * 1e-9, Number.EPSILON * 16 * Math.max(Math.abs(high), Math.abs(low), gap));
  return high - low + eps >= gap;
}

function findMaxMinIdxForMax(stops: readonly number[], maxIdx: number, gap: number): number {
  if (gap <= 0) return maxIdx;
  const high = stops.at(maxIdx) ?? 0;
  for (let i = maxIdx; i >= 0; i -= 1) {
    if (meetsMinGap(stops.at(i) ?? 0, high, gap)) return i;
  }
  return 0;
}

function findMinMaxIdxForMin(stops: readonly number[], minIdx: number, gap: number): number {
  const lastIdx = stops.length - 1;
  if (gap <= 0) return minIdx;
  const low = stops.at(minIdx) ?? 0;
  for (let j = minIdx; j <= lastIdx; j += 1) {
    if (meetsMinGap(low, stops.at(j) ?? 0, gap)) return j;
  }
  return lastIdx;
}

function resolveIndices(
  stops: readonly number[],
  pair: readonly [number, number],
  gap = 0
): [number, number] {
  const rawA = findNearestStopIndex(stops, pair[0]);
  const rawB = findNearestStopIndex(stops, pair[1]);
  const a = Math.min(rawA, rawB);
  const b = Math.max(rawA, rawB);
  if (gap <= 0 || stops.length <= 1) return [a, b];
  if (meetsMinGap(stops.at(a) ?? 0, stops.at(b) ?? 0, gap)) return [a, b];
  const pushedB = findMinMaxIdxForMin(stops, a, gap);
  if (meetsMinGap(stops.at(a) ?? 0, stops.at(pushedB) ?? 0, gap)) return [a, pushedB];
  const lastIdx = stops.length - 1;
  const pulledA = findMaxMinIdxForMax(stops, lastIdx, gap);
  if (meetsMinGap(stops.at(pulledA) ?? 0, stops.at(lastIdx) ?? 0, gap)) return [pulledA, lastIdx];
  return [0, lastIdx];
}

function isRtl(el: HTMLElement | null): boolean {
  if (!el) return false;
  const dir = el.closest("[dir]")?.getAttribute("dir")?.toLowerCase();
  if (dir === "rtl") return true;
  if (dir === "ltr") return false;
  return typeof window !== "undefined" && window.getComputedStyle(el).direction === "rtl";
}

function resolveKeyStep(key: string, idx: number, min: number, max: number, page: number, rtl: boolean): number | null {
  const h = rtl ? -1 : 1;
  switch (key) {
    case "ArrowRight": return clampIdx(idx + h, min, max);
    case "ArrowLeft": return clampIdx(idx - h, min, max);
    case "ArrowUp": return clampIdx(idx + 1, min, max);
    case "ArrowDown": return clampIdx(idx - 1, min, max);
    case "PageUp": return clampIdx(idx + page, min, max);
    case "PageDown": return clampIdx(idx - page, min, max);
    case "Home": return min;
    case "End": return max;
    default: return null;
  }
}

function pointerToStopIdx(clientX: number, rect: DOMRect, maxIdx: number, rtl: boolean): number {
  const raw = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  return clampIdx(Math.round((rtl ? 1 - raw : raw) * maxIdx), 0, maxIdx);
}

function pickThumb(target: number, minIdx: number, maxIdx: number): "min" | "max" {
  const dMin = Math.abs(target - minIdx);
  const dMax = Math.abs(target - maxIdx);
  if (dMin !== dMax) return dMin < dMax ? "min" : "max";
  return target <= minIdx && minIdx > 0 ? "min" : "max";
}

function isMinOnTop(minIdx: number, maxIdx: number, maxStopIndex: number, active: "min" | "max"): boolean {
  if (minIdx === maxIdx && minIdx === maxStopIndex && maxStopIndex > 0) return true;
  if (minIdx === maxIdx && maxIdx === 0) return false;
  return active === "min";
}

const INPUT_CLASS =
  "pointer-events-none absolute inset-0 m-0 h-11 min-h-11 w-full appearance-none bg-transparent outline-none " +
  "[&::-webkit-slider-runnable-track]:appearance-none [&::-webkit-slider-runnable-track]:bg-transparent " +
  "[&::-moz-range-track]:appearance-none [&::-moz-range-track]:bg-transparent [&::-moz-range-track]:border-0 " +
  "[&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:appearance-none " +
  "[&::-webkit-slider-thumb]:h-11 [&::-webkit-slider-thumb]:w-11 [&::-webkit-slider-thumb]:rounded-full " +
  "[&::-webkit-slider-thumb]:border-0 [&::-webkit-slider-thumb]:bg-transparent [&::-webkit-slider-thumb]:cursor-grab " +
  "[&::-webkit-slider-thumb]:active:cursor-grabbing [&::-moz-range-thumb]:pointer-events-auto " +
  "[&::-moz-range-thumb]:appearance-none [&::-moz-range-thumb]:h-11 [&::-moz-range-thumb]:w-11 " +
  "[&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-transparent " +
  "[&::-moz-range-thumb]:cursor-grab [&::-moz-range-thumb]:active:cursor-grabbing " +
  "disabled:[&::-webkit-slider-thumb]:cursor-not-allowed disabled:[&::-moz-range-thumb]:cursor-not-allowed";

const THUMB_BASE =
  "pointer-events-none absolute top-1/2 z-10 h-5 w-5 -translate-x-1/2 rtl:translate-x-1/2 -translate-y-1/2 rounded-full " +
  "border-2 border-primary bg-background shadow-sm transition-transform duration-100 motion-reduce:transition-none";

const THUMB_PEER_CLASS = {
  min: "peer-hover/min:scale-105 peer-active/min:scale-95 peer-focus-visible/min:outline-2 peer-focus-visible/min:outline-transparent peer-focus-visible/min:outline-offset-2 peer-focus-visible/min:ring-2 peer-focus-visible/min:ring-ring peer-focus-visible/min:ring-offset-2 peer-focus-visible/min:ring-offset-background peer-disabled/min:border-muted-foreground/40 peer-disabled/min:opacity-50",
  max: "peer-hover/max:scale-105 peer-active/max:scale-95 peer-focus-visible/max:outline-2 peer-focus-visible/max:outline-transparent peer-focus-visible/max:outline-offset-2 peer-focus-visible/max:ring-2 peer-focus-visible/max:ring-ring peer-focus-visible/max:ring-offset-2 peer-focus-visible/max:ring-offset-background peer-disabled/max:border-muted-foreground/40 peer-disabled/max:opacity-50",
} as const;

function RangeTrack({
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
        className="absolute inset-y-0 rounded-full bg-primary transition-[inset-inline-start,width] duration-75 motion-reduce:transition-none"
        style={{ insetInlineStart: `${minPct}%`, width: `${Math.max(0, maxPct - minPct)}%` }}
      />
      {showTicks && maxStopIndex > 0
        ? stops.map((s, i) => (
            <span
              key={s}
              data-slot="range-slider-tick"
              className={cn(
                "absolute top-1/2 h-1.5 w-1.5 -translate-x-1/2 rtl:translate-x-1/2 -translate-y-1/2 rounded-full",
                i >= minIdx && i <= maxIdx ? "bg-primary-foreground/80" : "bg-border"
              )}
              style={{ insetInlineStart: `${(i / maxStopIndex) * 100}%` }}
            />
          ))
        : null}
    </div>
  );
}

interface SliderStateOptions {
  stops: readonly number[];
  value: readonly [number, number] | undefined;
  defaultValue: readonly [number, number] | undefined;
  minGap: number;
  disabled: boolean;
  readOnly: boolean;
  onChange: ((next: [number, number]) => void) | undefined;
  onValueCommit: ((next: [number, number]) => void) | undefined;
  trackRef: React.RefObject<HTMLDivElement | null>;
  minRef: React.RefObject<HTMLInputElement | null>;
  maxRef: React.RefObject<HTMLInputElement | null>;
}

interface PointerDragOptions {
  disabled: boolean;
  readOnly: boolean;
  maxStopIndex: number;
  minIdx: number;
  maxIdx: number;
  trackRef: React.RefObject<HTMLDivElement | null>;
  minRef: React.RefObject<HTMLInputElement | null>;
  maxRef: React.RefObject<HTMLInputElement | null>;
  setActiveThumb: (thumb: "min" | "max") => void;
  apply: (thumb: "min" | "max", idx: number, commit: boolean) => void;
  commitLatest: () => void;
}

function useRangePointerDrag({
  disabled,
  readOnly,
  maxStopIndex,
  minIdx,
  maxIdx,
  trackRef,
  minRef,
  maxRef,
  setActiveThumb,
  apply,
  commitLatest,
}: PointerDragOptions) {
  const dragRef = React.useRef<"min" | "max" | null>(null);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || readOnly || maxStopIndex === 0 || e.target !== e.currentTarget) return;
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const idx = pointerToStopIdx(e.clientX, rect, maxStopIndex, isRtl(e.currentTarget));
    const chosen = pickThumb(idx, minIdx, maxIdx);
    dragRef.current = chosen;
    setActiveThumb(chosen);
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* synthetic event */ }
    apply(chosen, idx, false);
    (chosen === "min" ? minRef.current : maxRef.current)?.focus();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const thumb = dragRef.current;
    if (!thumb || disabled || readOnly || maxStopIndex === 0) return;
    const rect = trackRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0) apply(thumb, pointerToStopIdx(e.clientX, rect, maxStopIndex, isRtl(e.currentTarget)), false);
  };

  const onPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch { /* synthetic event */ }
    commitLatest();
  };

  return { onPointerDown, onPointerMove, onPointerEnd };
}

function useRangeSliderState(opts: SliderStateOptions) {
  const { stops, value, defaultValue, minGap, disabled, readOnly, onChange, onValueCommit, trackRef, minRef, maxRef } = opts;
  const maxStopIndex = stops.length - 1;
  const first = stops.at(0) ?? 0;
  const last = stops.at(maxStopIndex) ?? first;
  const isControlled = value !== undefined;

  const [internal, setInternal] = React.useState<[number, number]>(() => {
    const [a, b] = resolveIndices(stops, defaultValue ?? [first, last], minGap);
    return [stops.at(a) ?? first, stops.at(b) ?? last];
  });
  const [activeThumb, setActiveThumb] = React.useState<"min" | "max">("max");

  const [minIdx, maxIdx] = resolveIndices(stops, isControlled ? value : internal, minGap);
  const minUpperBound = findMaxMinIdxForMax(stops, maxIdx, minGap);
  const maxLowerBound = findMinMaxIdxForMin(stops, minIdx, minGap);
  const minVal = stops.at(minIdx) ?? first;
  const maxVal = stops.at(maxIdx) ?? last;

  const pendingCommitRef = React.useRef(false);
  const latestRef = React.useRef<[number, number]>([minVal, maxVal]);
  React.useEffect(() => {
    latestRef.current = [minVal, maxVal];
  }, [minVal, maxVal]);

  const emit = (nextMin: number, nextMax: number, commit: boolean) => {
    if (disabled || readOnly) return;
    const next: [number, number] = [stops.at(nextMin) ?? first, stops.at(nextMax) ?? last];
    latestRef.current = next;
    const changed = nextMin !== minIdx || nextMax !== maxIdx;
    if (changed) {
      if (!isControlled) setInternal(next);
      onChange?.(next);
      if (!commit) pendingCommitRef.current = true;
    }
    if (commit && (changed || pendingCommitRef.current)) {
      pendingCommitRef.current = false;
      onValueCommit?.(next);
    }
  };

  const apply = (thumb: "min" | "max", idx: number, commit: boolean) => {
    if (thumb === "min") emit(clampIdx(idx, 0, minUpperBound), maxIdx, commit);
    else emit(minIdx, clampIdx(idx, maxLowerBound, maxStopIndex), commit);
  };

  const commitLatest = () => {
    if (disabled || readOnly) return;
    pendingCommitRef.current = false;
    onValueCommit?.(latestRef.current);
  };

  const onInputCommit = () => {
    if (pendingCommitRef.current) commitLatest();
  };

  const onKeyDown = (thumb: "min" | "max", e: React.KeyboardEvent<HTMLInputElement>) => {
    const next = resolveKeyStep(
      e.key,
      thumb === "min" ? minIdx : maxIdx,
      thumb === "min" ? 0 : maxLowerBound,
      thumb === "min" ? minUpperBound : maxStopIndex,
      Math.max(1, Math.round(maxStopIndex / 5)),
      isRtl(e.currentTarget)
    );
    if (next === null) return;
    e.preventDefault();
    if (disabled || readOnly) return;
    setActiveThumb(thumb);
    apply(thumb, next, true);
  };

  const drag = useRangePointerDrag({
    disabled, readOnly, maxStopIndex, minIdx, maxIdx, trackRef, minRef, maxRef, setActiveThumb, apply, commitLatest: onInputCommit,
  });

  return {
    maxStopIndex,
    minIdx,
    maxIdx,
    minVal,
    maxVal,
    minAriaMin: first,
    minAriaMax: stops.at(minUpperBound) ?? last,
    maxAriaMin: stops.at(maxLowerBound) ?? first,
    maxAriaMax: last,
    activeThumb,
    setActiveThumb,
    onThumbChange: (t: "min" | "max", raw: number) => {
      if (!disabled && !readOnly && Number.isFinite(raw)) {
        setActiveThumb(t);
        apply(t, Math.round(raw), false);
      }
    },
    onInputCommit, onKeyDown, ...drag,
  };
}

function resolveSummaryMeta(
  summary: RangeSliderProps["summary"],
  low: number,
  high: number,
  ariaDescribedBy: string | undefined,
  summaryId: string
): { node: React.ReactNode | null; describedBy: string | undefined } {
  const res = typeof summary === "function" ? summary(low, high) : summary;
  const node =
    res === undefined || res === null || typeof res === "boolean" || res === "" ? null : res;
  if (node === null) return { node: null, describedBy: ariaDescribedBy };
  return { node, describedBy: ariaDescribedBy ? `${ariaDescribedBy} ${summaryId}` : summaryId };
}

function RangeSummary({ id, node }: { id: string; node: React.ReactNode | null }) {
  return node === null ? null : (
    <div id={id} data-slot="range-slider-summary" className="text-xs text-muted-foreground">
      {node}
    </div>
  );
}

/**
 * Zero-Radix accessible dual-thumb discrete stop-array range slider backed by native
 * `<input type="range">` controls with non-linear `stops`, `min <= max` clamping, LTR/RTL
 * keyboard & pointer-captured drag navigation, `>= 44px` touch targets, and semantic tokens.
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
    id,
    "aria-label": ariaLabel,
    "aria-describedby": ariaDescribedBy,
    minAriaLabel,
    maxAriaLabel,
    labels,
    showValueLabels = true,
    showTicks = false,
    minGap = 0,
    summary,
    disabled = false,
    readOnly = false,
    name,
    className,
  },
  ref
) {
  const labelId = React.useId();
  const summaryId = React.useId();
  const trackRef = React.useRef<HTMLDivElement | null>(null);
  const minRef = React.useRef<HTMLInputElement | null>(null);
  const maxRef = React.useRef<HTMLInputElement | null>(null);
  const stops = React.useMemo(() => normalizeStops(rawStops), [rawStops]);
  const gap = normalizeMinGap(minGap);

  const s = useRangeSliderState({
    stops,
    value,
    defaultValue,
    minGap: gap,
    disabled,
    readOnly,
    onChange,
    onValueCommit,
    trackRef,
    minRef,
    maxRef,
  });

  const fmt = formatLabel ?? String;
  const fMin = fmt(s.minVal);
  const fMax = fmt(s.maxVal);
  const minFrac = s.maxStopIndex > 0 ? s.minIdx / s.maxStopIndex : 0.5;
  const maxFrac = s.maxStopIndex > 0 ? s.maxIdx / s.maxStopIndex : 0.5;
  const minOnTop = isMinOnTop(s.minIdx, s.maxIdx, s.maxStopIndex, s.activeThumb);
  const { node: summaryNode, describedBy } = resolveSummaryMeta(
    summary,
    s.minVal,
    s.maxVal,
    ariaDescribedBy,
    summaryId
  );
  const thumbs = [
    {
      which: "min" as const,
      ref: minRef,
      idx: s.minIdx,
      val: s.minVal,
      ariaMin: s.minAriaMin,
      ariaMax: s.minAriaMax,
      text: fMin,
      frac: minFrac,
      label: minAriaLabel ?? labels?.minLabel ?? "Minimum value",
      peer: "peer/min",
      peerThumb: THUMB_PEER_CLASS.min,
      onTop: minOnTop,
    },
    {
      which: "max" as const,
      ref: maxRef,
      idx: s.maxIdx,
      val: s.maxVal,
      ariaMin: s.maxAriaMin,
      ariaMax: s.maxAriaMax,
      text: fMax,
      frac: maxFrac,
      label: maxAriaLabel ?? labels?.maxLabel ?? "Maximum value",
      peer: "peer/max",
      peerThumb: THUMB_PEER_CLASS.max,
      onTop: !minOnTop,
    },
  ];

  return (
    <div
      ref={ref}
      id={id}
      role="group"
      aria-labelledby={label ? labelId : undefined}
      aria-label={label ? undefined : (ariaLabel ?? labels?.groupLabel ?? "Range")}
      aria-describedby={describedBy}
      data-slot="range-slider"
      data-disabled={disabled ? "true" : undefined}
      data-readonly={readOnly ? "true" : undefined}
      className={cn("flex w-full flex-col gap-1.5", className)}
    >
      {label || showValueLabels ? (
        <div className="flex items-center justify-between gap-2 text-sm">
          {label ? (
            <span id={labelId} data-slot="range-slider-label" className="font-medium text-foreground">
              {label}
            </span>
          ) : (
            <span />
          )}
          {showValueLabels ? (
            <span data-slot="range-slider-readout" className="tabular-nums text-xs font-medium text-muted-foreground">
              {fMin === fMax ? fMin : `${fMin} – ${fMax}`}
            </span>
          ) : null}
        </div>
      ) : null}

      <div
        data-slot="range-slider-control"
        onPointerDown={s.onPointerDown}
        onPointerMove={s.onPointerMove}
        onPointerUp={s.onPointerEnd}
        onPointerCancel={s.onPointerEnd}
        className={cn("relative flex min-h-11 w-full touch-none select-none items-center", disabled && "cursor-not-allowed")}
      >
        {thumbs.map((m) => (
          <input
            key={m.which}
            ref={m.ref}
            type="range"
            min={0}
            max={s.maxStopIndex}
            step={1}
            value={m.idx}
            disabled={disabled}
            name={name ? `${name}-${m.which}` : undefined}
            aria-label={m.label}
            aria-valuemin={m.ariaMin}
            aria-valuemax={m.ariaMax}
            aria-valuenow={m.val}
            aria-valuetext={m.text}
            aria-describedby={describedBy}
            aria-readonly={readOnly || undefined}
            data-slot={`range-slider-input-${m.which}`}
            data-stop-value={String(m.val)}
            onFocus={() => s.setActiveThumb(m.which)}
            onChange={(e) => s.onThumbChange(m.which, Number(e.target.value))}
            onKeyDown={(e) => s.onKeyDown(m.which, e)}
            onPointerUp={s.onInputCommit}
            onPointerCancel={s.onInputCommit}
            onBlur={s.onInputCommit}
            className={cn(m.peer, INPUT_CLASS, m.onTop ? "z-30" : "z-20")}
          />
        ))}
        <RangeTrack
          trackRef={trackRef}
          stops={stops}
          minIdx={s.minIdx}
          maxIdx={s.maxIdx}
          minPct={minFrac * 100}
          maxPct={maxFrac * 100}
          maxStopIndex={s.maxStopIndex}
          showTicks={showTicks}
          disabled={disabled}
        />
        {thumbs.map((m) => (
          <span
            key={m.which}
            aria-hidden="true"
            data-slot={`range-slider-thumb-${m.which}`}
            className={cn(THUMB_BASE, m.peerThumb)}
            style={{ insetInlineStart: `calc(22px + (100% - 44px) * ${m.frac})` }}
          />
        ))}
      </div>
      <RangeSummary id={summaryId} node={summaryNode} />
    </div>
  );
});
RangeSlider.displayName = "RangeSlider";
