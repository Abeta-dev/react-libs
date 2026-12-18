"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "../lib/utils";

export interface NativeSelectOption {
  value: string;
  label: string;
  disabled?: boolean | undefined;
}

export type NativeSelectSize = "sm" | "md" | "lg";

export interface NativeSelectProps
  extends Omit<React.ComponentPropsWithoutRef<"select">, "size"> {
  /** Optional visible label automatically wired to the `<select>` via `React.useId()`. */
  label?: React.ReactNode | undefined;
  /** Optional helper text wired via `aria-describedby`. */
  description?: React.ReactNode | undefined;
  /** Optional validation error message wired via `aria-describedby` + `aria-invalid` + `role="alert"`. */
  error?: string | undefined;
  /** Optional declarative list of options (can be used instead of or alongside `<option>` children). */
  options?: ReadonlyArray<NativeSelectOption> | undefined;
  /** Optional placeholder rendered as a disabled empty-value `<option value="">`. */
  placeholder?: string | undefined;
  /** Visual height preset (`"md"` defaults to mobile-friendly `h-11 sm:h-9`). */
  size?: NativeSelectSize | undefined;
  /** Class name applied to the outer field wrapper. */
  wrapperClassName?: string | undefined;
  /** Class name applied to the `<select>` element (merged with `className`). */
  selectClassName?: string | undefined;
}

function getSizeClasses(size: NativeSelectSize): string {
  switch (size) {
    case "sm":
      return "h-10 sm:h-8 text-sm sm:text-xs";
    case "lg":
      return "h-12 text-base";
    default:
      return "h-11 sm:h-9 text-base md:text-sm";
  }
}

function resolveAriaInvalid(
  isInvalid: boolean,
  ariaInvalidProp: React.AriaAttributes["aria-invalid"]
): React.AriaAttributes["aria-invalid"] {
  if (!isInvalid) {
    return undefined;
  }
  if (typeof ariaInvalidProp === "string" && ariaInvalidProp !== "false") {
    return ariaInvalidProp;
  }
  return true;
}

function resolveSelectValueProps(
  value: NativeSelectProps["value"],
  defaultValue: NativeSelectProps["defaultValue"],
  placeholder: string | undefined,
  multiple: boolean | undefined
): Pick<NativeSelectProps, "value" | "defaultValue"> {
  if (value !== undefined) return { value };
  if (defaultValue !== undefined) return { defaultValue };
  if (placeholder !== undefined && !multiple) return { defaultValue: "" };
  return {};
}

function resolveNativeSelectA11y(
  selectId: string,
  description: React.ReactNode,
  error: React.ReactNode,
  ariaDescribedByProp: string | undefined,
  ariaInvalidProp: React.AriaAttributes["aria-invalid"]
) {
  const descriptionId = `${selectId}-description`;
  const errorId = `${selectId}-error`;
  const describedByParts = [
    ariaDescribedByProp,
    description ? descriptionId : undefined,
    error ? errorId : undefined,
  ].filter(Boolean);
  const describedBy = describedByParts.length > 0 ? describedByParts.join(" ") : undefined;
  const isInvalid =
    Boolean(error) ||
    (ariaInvalidProp !== undefined && ariaInvalidProp !== false && ariaInvalidProp !== "false");
  return {
    descriptionId,
    errorId,
    describedBy,
    isInvalid,
    resolvedAriaInvalid: resolveAriaInvalid(isInvalid, ariaInvalidProp),
  };
}

/**
 * Accessible, zero-portal native `<select>` control styled with semantic design tokens,
 * custom non-interactive chevron (`aria-hidden="true"`), mobile-first `h-11 sm:h-9` height,
 * automatic `defaultValue=""` placeholder selection for uncontrolled mode, and `React.useId()`
 * label/description/error wiring.
 */
export const NativeSelect = React.forwardRef<HTMLSelectElement, NativeSelectProps>(
  function NativeSelect(
    {
      label,
      description,
      error,
      options,
      placeholder,
      size = "md",
      wrapperClassName,
      selectClassName,
      className,
      id: providedId,
      children,
      value,
      defaultValue,
      multiple,
      "aria-describedby": ariaDescribedByProp,
      "aria-invalid": ariaInvalidProp,
      ...rest
    },
    ref
  ) {
    const generatedId = React.useId();
    const selectId = providedId ?? generatedId;
    const { descriptionId, errorId, describedBy, isInvalid, resolvedAriaInvalid } =
      resolveNativeSelectA11y(selectId, description, error, ariaDescribedByProp, ariaInvalidProp);
    const valueProps = resolveSelectValueProps(value, defaultValue, placeholder, multiple);
    const showPlaceholder = placeholder !== undefined && !multiple;

    return (
      <div data-slot="native-select-field" className={cn("flex w-full flex-col gap-1.5", wrapperClassName)}>
        {label ? (
          <label
            htmlFor={selectId}
            data-slot="native-select-label"
            className="text-sm font-medium leading-none text-foreground"
          >
            {label}
          </label>
        ) : null}

        <div className="relative flex w-full items-center">
          <select
            ref={ref}
            id={selectId}
            data-slot="native-select"
            aria-describedby={describedBy}
            aria-invalid={resolvedAriaInvalid}
            multiple={multiple}
            {...valueProps}
            className={cn(
              "w-full rounded-md border border-input bg-background px-3 text-foreground shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
              multiple ? "py-2 text-base md:text-sm" : cn("appearance-none pr-9", getSizeClasses(size)),
              isInvalid && "border-destructive focus-visible:ring-destructive",
              className,
              selectClassName
            )}
            {...rest}
          >
            {showPlaceholder ? (
              <option value="" disabled>
                {placeholder}
              </option>
            ) : null}
            {options?.map((opt) => (
              <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                {opt.label}
              </option>
            ))}
            {children}
          </select>

          {!multiple ? (
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute right-2.5 h-4 w-4 text-muted-foreground"
            />
          ) : null}
        </div>

        {description ? (
          <p
            id={descriptionId}
            data-slot="native-select-description"
            className="text-xs text-muted-foreground"
          >
            {description}
          </p>
        ) : null}

        {error ? (
          <p
            id={errorId}
            role="alert"
            data-slot="native-select-error"
            className="text-xs font-medium text-destructive"
          >
            {error}
          </p>
        ) : null}
      </div>
    );
  }
);
NativeSelect.displayName = "NativeSelect";
