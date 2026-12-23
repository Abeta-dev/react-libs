"use client";

import * as React from "react";
import { Slider as SliderPrimitive } from "@base-ui/react/slider";

import { cn } from "../lib/utils";
import { wrapValueChange } from "../internal/base-ui-compat";

export interface SliderProps
  extends Omit<
    React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root>,
    "value" | "defaultValue" | "onValueChange" | "onValueCommitted"
  > {
  value?: number[] | undefined;
  defaultValue?: number[] | undefined;
  onValueChange?: ((value: number[], eventDetails?: SliderPrimitive.Root.ChangeEventDetails) => void) | undefined;
  /** Radix-compatible commit callback (maps to Base UI `onValueCommitted`). */
  onValueCommit?: ((value: number[], eventDetails?: SliderPrimitive.Root.CommitEventDetails) => void) | undefined;
  onValueCommitted?: ((value: number[], eventDetails?: SliderPrimitive.Root.CommitEventDetails) => void) | undefined;
  /** Radix-compatible alias for `minStepsBetweenValues`. */
  minStepsBetweenThumbs?: number | undefined;
  thumbLabels?: string[] | undefined;
  getThumbAriaLabel?: ((index: number) => string) | undefined;
  readOnly?: boolean | undefined;
  inverted?: boolean | undefined;
  dir?: "ltr" | "rtl" | undefined;
}

const BLOCKED_READONLY_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

function SliderThumbWithInputSync({
  index,
  ariaLabel,
  className,
  readOnly,
  disabled,
}: {
  index: number;
  ariaLabel: string;
  className: string;
  readOnly: boolean;
  disabled: boolean;
}) {
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  React.useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    if (readOnly) {
      input.setAttribute("aria-readonly", "true");
    } else {
      input.removeAttribute("aria-readonly");
    }
    if (disabled) {
      input.setAttribute("data-disabled", "");
    } else {
      input.removeAttribute("data-disabled");
    }
  }, [readOnly, disabled]);

  return (
    <SliderPrimitive.Thumb
      data-slot="slider-thumb"
      index={index}
      inputRef={inputRef}
      className={className}
      aria-label={ariaLabel}
      aria-readonly={readOnly || undefined}
      onKeyDown={
        readOnly
          ? (event) => {
              if (BLOCKED_READONLY_KEYS.has(event.key)) {
                event.preventDefault();
              }
            }
          : undefined
      }
    />
  );
}

const Slider = React.forwardRef<HTMLDivElement, SliderProps>(
  (
    {
      className,
      value,
      defaultValue,
      thumbLabels,
      getThumbAriaLabel,
      readOnly = false,
      disabled = false,
      onValueChange,
      onValueCommit,
      onValueCommitted,
      minStepsBetweenThumbs,
      minStepsBetweenValues,
      inverted: _inverted,
      dir,
      ...props
    },
    ref
  ) => {
    const [readOnlySnapshot] = React.useState<number[]>(() => value ?? defaultValue ?? [0]);
    let effectiveValue: number[] | undefined = value;
    if (effectiveValue === undefined && readOnly) {
      effectiveValue = readOnlySnapshot;
    }
    const effectiveDefaultValue =
      effectiveValue === undefined ? (defaultValue ?? [0]) : undefined;
    const thumbCount = Math.max(1, (effectiveValue ?? effectiveDefaultValue ?? [0]).length);

    const wrappedChange = React.useMemo(() => wrapValueChange(onValueChange), [onValueChange]);
    const commitHandler = onValueCommitted ?? onValueCommit;
    const wrappedCommit = React.useMemo(() => wrapValueChange(commitHandler), [commitHandler]);

    const handleValueChange = React.useCallback(
      (next: number | readonly number[], details: SliderPrimitive.Root.ChangeEventDetails) => {
        if (readOnly || !wrappedChange) return;
        const arr = Array.isArray(next) ? [...next] : [next];
        wrappedChange(arr, details);
      },
      [readOnly, wrappedChange]
    );

    const handleValueCommitted = React.useCallback(
      (next: number | readonly number[], details: SliderPrimitive.Root.CommitEventDetails) => {
        if (readOnly || !wrappedCommit) return;
        const arr = Array.isArray(next) ? [...next] : [next];
        wrappedCommit(arr, details);
      },
      [readOnly, wrappedCommit]
    );

    const resolvedMinSteps = minStepsBetweenValues ?? minStepsBetweenThumbs;

    const thumbClass = cn(
      "relative block h-4 w-4 rounded-full border border-primary/50 bg-background shadow",
      "before:absolute before:-inset-3 before:content-['']",
      "transition-all duration-150",
      "hover:border-primary hover:shadow-[0_0_0_3px] hover:shadow-primary/15",
      "active:scale-95",
      "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
      "disabled:pointer-events-none disabled:opacity-50",
      "data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
      "cursor-grab active:cursor-grabbing"
    );

    return (
      <SliderPrimitive.Root<readonly number[]>
        ref={ref}
        disabled={disabled}
        {...(dir !== undefined ? { dir } : {})}
        {...(readOnly ? { "aria-readonly": true } : {})}
        {...(resolvedMinSteps !== undefined ? { minStepsBetweenValues: resolvedMinSteps } : {})}
        {...(effectiveValue !== undefined ? { value: effectiveValue } : {})}
        {...(effectiveDefaultValue !== undefined ? { defaultValue: effectiveDefaultValue } : {})}
        {...(!readOnly && onValueChange !== undefined ? { onValueChange: handleValueChange } : {})}
        {...(!readOnly && commitHandler !== undefined ? { onValueCommitted: handleValueCommitted } : {})}
        className={cn(
          "relative flex w-full touch-none select-none items-center",
          "data-[orientation=vertical]:h-full data-[orientation=vertical]:w-5 data-[orientation=vertical]:flex-col",
          className
        )}
        {...props}
      >
        <SliderPrimitive.Control
          className={cn(
            "relative flex w-full touch-none select-none items-center",
            "data-[orientation=vertical]:h-full data-[orientation=vertical]:w-5 data-[orientation=vertical]:flex-col"
          )}
          onPointerDown={readOnly ? (e) => e.preventDefault() : undefined}
        >
          <SliderPrimitive.Track
            className={cn(
              "relative h-1.5 w-full grow overflow-hidden rounded-full bg-primary/20",
              "data-[orientation=vertical]:h-full data-[orientation=vertical]:w-1.5"
            )}
          >
            <SliderPrimitive.Indicator
              className={cn(
                "absolute h-full bg-primary transition-all duration-150",
                "data-[orientation=vertical]:w-full"
              )}
            />
            {Array.from({ length: thumbCount }).map((_, i) => {
              const ariaLabel =
                getThumbAriaLabel?.(i) ??
                thumbLabels?.at(i) ??
                (thumbCount === 1 ? "Slider value" : `Slider value ${i + 1}`);

              return (
                <SliderThumbWithInputSync
                  key={i}
                  index={i}
                  ariaLabel={ariaLabel}
                  className={thumbClass}
                  readOnly={readOnly}
                  disabled={disabled}
                />
              );
            })}
          </SliderPrimitive.Track>
        </SliderPrimitive.Control>
      </SliderPrimitive.Root>
    );
  }
);
Slider.displayName = "Slider";

export { Slider };
