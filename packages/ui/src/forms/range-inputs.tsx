"use client";

import * as React from "react";
import {
  formatScaled,
  isRangeTextInvalid,
  parseNonNeg,
  resolveSiblingBound,
  syncRangeText,
} from "@abeta.dev/core/utils";
import { Input } from "./input";
import { cn } from "../lib/utils";

export interface RangeInputsLabels {
  /** Accessible label for the minimum input (default: `"Minimum"`). */
  minLabel?: string | undefined;
  /** Accessible label for the maximum input (default: `"Maximum"`). */
  maxLabel?: string | undefined;
  /** Placeholder text for the minimum input (default: `"Min"`). */
  minPlaceholder?: string | undefined;
  /** Placeholder text for the maximum input (default: `"Max"`). */
  maxPlaceholder?: string | undefined;
  /** Error message when an input cannot be parsed as a valid non-negative number. */
  invalidNumber?: string | undefined;
  /** Error message when minimum exceeds maximum. */
  minExceedsMax?: string | undefined;
  /** Visual separator rendered between inputs (default: `"–"`). */
  separator?: string | undefined;
}

export interface RangeInputsValue {
  min: number | null;
  max: number | null;
}

export interface RangeInputsProps {
  /** Optional visible fieldset legend describing the range. */
  legend?: React.ReactNode | undefined;
  /** Controlled minimum bound in scaled integer units (`null`/`undefined` = unset). */
  min: number | null | undefined;
  /** Controlled maximum bound in scaled integer units (`null`/`undefined` = unset). */
  max: number | null | undefined;
  /** Invoked when a valid non-negative numeric change or clear occurs. */
  onChange: (next: RangeInputsValue) => void;
  /**
   * Decimal scaling factor (power of 10, e.g. `1` for integers, `100` for currency minor units).
   * Default: `1`.
   */
  scale?: number | undefined;
  /** Change this key (e.g. increment on Clear Filters) to force-reset drafts from props. */
  resetKey?: string | number | undefined;
  /** Optional leading unit prefix rendered inside both inputs (e.g. `"$"` or `"₹"`). */
  unitPrefix?: React.ReactNode | undefined;
  /** Optional trailing unit suffix rendered inside both inputs (e.g. `"%"` or `"kg"`). */
  unitSuffix?: React.ReactNode | undefined;
  /** Localized labels, placeholders, and validation alerts. */
  labels?: RangeInputsLabels | undefined;
  /** Disables both inputs. */
  disabled?: boolean | undefined;
  /** Optional callback fired whenever validation error state toggles. */
  onValidationChange?: ((hasError: boolean) => void) | undefined;
  /** Additional classes applied to the outer `<fieldset>`. */
  className?: string | undefined;
}

interface RangeBoundFieldProps {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  inputMode: "decimal" | "numeric";
  disabled: boolean;
  invalid: boolean;
  errorId: string | undefined;
  unitPrefix: React.ReactNode;
  unitSuffix: React.ReactNode;
  onChange: (nextRaw: string) => void;
}

function RangeBoundField({
  id,
  label,
  placeholder,
  value,
  inputMode,
  disabled,
  invalid,
  errorId,
  unitPrefix,
  unitSuffix,
  onChange,
}: RangeBoundFieldProps) {
  return (
    <div className="min-w-0 flex-1">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Input
        id={id}
        type="text"
        inputMode={inputMode}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        unitPrefix={unitPrefix}
        unitSuffix={unitSuffix}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={errorId}
        className={cn(
          "tabular-nums",
          invalid && "border-destructive focus-visible:ring-destructive focus-within:ring-destructive"
        )}
      />
    </div>
  );
}

function resolveNextRangeChange(
  bound: "min" | "max",
  nextRaw: string,
  siblingText: string,
  siblingProp: number | null | undefined,
  scale: number
): RangeInputsValue | null {
  const siblingTrimmed = siblingText.trim();
  if (siblingTrimmed.length > 0 && parseNonNeg(siblingTrimmed, scale) === null) {
    return null;
  }

  const trimmed = nextRaw.trim();
  const sibling = resolveSiblingBound(siblingText, siblingProp, scale);
  if (trimmed.length === 0) {
    return bound === "min" ? { min: null, max: sibling } : { min: sibling, max: null };
  }

  const parsed = parseNonNeg(trimmed, scale);
  if (parsed === null) return null;

  const nextMin = bound === "min" ? parsed : sibling;
  const nextMax = bound === "min" ? sibling : parsed;
  if (nextMin !== null && nextMax !== null && nextMin > nextMax) {
    return null;
  }
  return { min: nextMin, max: nextMax };
}

function useRangeInputsDrafts({
  min,
  max,
  scale,
  resetKey,
  onChange,
  onValidationChange,
}: {
  min: number | null | undefined;
  max: number | null | undefined;
  scale: number;
  resetKey: string | number | undefined;
  onChange: (next: RangeInputsValue) => void;
  onValidationChange: ((hasError: boolean) => void) | undefined;
}) {
  const [minText, setMinText] = React.useState<string>(() => formatScaled(min, scale));
  const [maxText, setMaxText] = React.useState<string>(() => formatScaled(max, scale));
  const prevResetKeyRef = React.useRef(resetKey);
  const onValidationRef = React.useRef(onValidationChange);

  React.useEffect(() => {
    onValidationRef.current = onValidationChange;
  }, [onValidationChange]);

  React.useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      setMinText(formatScaled(min, scale));
      setMaxText(formatScaled(max, scale));
      return;
    }
    setMinText((prev) => syncRangeText(prev, min, scale));
    setMaxText((prev) => syncRangeText(prev, max, scale));
  }, [min, max, scale, resetKey]);

  const validation = isRangeTextInvalid(minText, maxText, scale);
  const hasError = validation.minInvalid || validation.maxInvalid || validation.orderInvalid;

  React.useEffect(() => {
    onValidationRef.current?.(hasError);
  }, [hasError]);

  const updateBound = (bound: "min" | "max", nextRaw: string) => {
    if (bound === "min") setMinText(nextRaw);
    else setMaxText(nextRaw);

    const next = resolveNextRangeChange(
      bound,
      nextRaw,
      bound === "min" ? maxText : minText,
      bound === "min" ? max : min,
      scale
    );
    if (next) {
      onChange(next);
    }
  };

  return { minText, maxText, validation, updateBound };
}

/**
 * Paired min/max numeric range inputs backed by BigInt-exact `numericInput` math.
 *
 * Preserves live decimal drafts (such as `"12."` -> `"12.50"`), enforces mobile `>= 44px`
 * touch targets, pairs labels and live error alerts via `React.useId()` + `aria-describedby`,
 * and supports full `labels` i18n customization.
 */
export function RangeInputs({
  legend,
  min,
  max,
  onChange,
  scale = 1,
  resetKey,
  unitPrefix,
  unitSuffix,
  labels,
  disabled = false,
  onValidationChange,
  className,
}: RangeInputsProps) {
  const minId = React.useId();
  const maxId = React.useId();
  const errorId = React.useId();

  const { minText, maxText, validation, updateBound } = useRangeInputsDrafts({
    min,
    max,
    scale,
    resetKey,
    onChange,
    onValidationChange,
  });

  let errorMessage: string | null = null;
  if (validation.minInvalid || validation.maxInvalid) {
    errorMessage = labels?.invalidNumber ?? "Enter a valid non-negative number.";
  } else if (validation.orderInvalid) {
    errorMessage = labels?.minExceedsMax ?? "Minimum cannot exceed maximum.";
  }

  const inputMode = scale > 1 ? "decimal" : "numeric";
  const describedBy = errorMessage ? errorId : undefined;

  return (
    <fieldset data-slot="range-inputs" className={cn("min-w-0 border-0 p-0 m-0", className)}>
      {legend ? (
        <legend className="mb-1.5 text-sm font-medium text-foreground">{legend}</legend>
      ) : null}

      <div className="flex items-center gap-2">
        <RangeBoundField
          id={minId}
          label={labels?.minLabel ?? "Minimum"}
          placeholder={labels?.minPlaceholder ?? "Min"}
          value={minText}
          inputMode={inputMode}
          disabled={disabled}
          invalid={validation.minInvalid || validation.orderInvalid}
          errorId={describedBy}
          unitPrefix={unitPrefix}
          unitSuffix={unitSuffix}
          onChange={(raw) => updateBound("min", raw)}
        />

        <span aria-hidden="true" className="shrink-0 text-sm text-muted-foreground select-none">
          {labels?.separator ?? "–"}
        </span>

        <RangeBoundField
          id={maxId}
          label={labels?.maxLabel ?? "Maximum"}
          placeholder={labels?.maxPlaceholder ?? "Max"}
          value={maxText}
          inputMode={inputMode}
          disabled={disabled}
          invalid={validation.maxInvalid || validation.orderInvalid}
          errorId={describedBy}
          unitPrefix={unitPrefix}
          unitSuffix={unitSuffix}
          onChange={(raw) => updateBound("max", raw)}
        />
      </div>

      {errorMessage ? (
        <p
          id={errorId}
          role="alert"
          aria-atomic="true"
          data-slot="range-inputs-error"
          className="mt-1.5 text-xs font-medium text-destructive"
        >
          {errorMessage}
        </p>
      ) : null}
    </fieldset>
  );
}
