"use client";

import * as React from "react";
import { Check, Minus } from "lucide-react";

import { useComposedRef } from "../internal/slot";
import {
  useControllableState,
  useFormReset,
  useHasFormAncestor,
  useHiddenInputSync,
  VISUALLY_HIDDEN_INPUT_STYLE,
} from "../lib/primitive-utils";
import { cn } from "../lib/utils";

export type CheckedState = boolean | "indeterminate";

export interface CheckboxProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    "checked" | "defaultChecked"
  > {
  /** Controlled checked state (`true`, `false`, or `"indeterminate"`). */
  checked?: CheckedState | undefined;
  /** Default checked state when uncontrolled. */
  defaultChecked?: CheckedState | undefined;
  /** Event handler called when the checked state changes. */
  onCheckedChange?: ((checked: CheckedState) => void) | undefined;
  /** When `true`, indicates that the user must check the checkbox before submitting a form. */
  required?: boolean | undefined;
}

export interface CheckboxIndicatorProps
  extends React.HTMLAttributes<HTMLSpanElement> {
  /** Keep the indicator mounted in the DOM even when unchecked (for CSS transitions). */
  forceMount?: true | undefined;
  "data-state"?: "checked" | "unchecked" | "indeterminate" | undefined;
  "data-disabled"?: "" | undefined;
}

const CheckboxIndicator = React.forwardRef<
  HTMLSpanElement,
  CheckboxIndicatorProps
>(({ forceMount, "data-state": dataState, className, ...props }, ref) => {
  if (!forceMount && dataState === "unchecked") {
    return null;
  }
  return (
    <span
      ref={ref}
      data-state={dataState}
      className={className}
      {...props}
    />
  );
});
CheckboxIndicator.displayName = "CheckboxIndicator";

function resolveDataState(
  state: CheckedState
): "checked" | "unchecked" | "indeterminate" {
  if (state === "indeterminate") return "indeterminate";
  return state ? "checked" : "unchecked";
}

const Checkbox = React.forwardRef<HTMLButtonElement, CheckboxProps>(
  (
    {
      className,
      style,
      checked: checkedProp,
      defaultChecked = false,
      onCheckedChange,
      disabled,
      required,
      name,
      form,
      value = "on",
      onClick,
      onKeyDown,
      ...props
    },
    ref
  ) => {
    const [checked, setChecked] = useControllableState<CheckedState>({
      prop: checkedProp,
      defaultProp: defaultChecked,
      onChange: onCheckedChange,
    });

    const buttonRef = React.useRef<HTMLButtonElement | null>(null);
    const inputRef = React.useRef<HTMLInputElement | null>(null);
    const composedRef = useComposedRef(ref, buttonRef);
    const isFormControl = useHasFormAncestor(buttonRef, name, form);

    useFormReset(
      buttonRef,
      checkedProp === undefined,
      () => {
        setChecked(defaultChecked);
      },
      form
    );

    const isIndeterminate = checked === "indeterminate";
    const isChecked = checked === true;
    const dataState = resolveDataState(checked);

    useHiddenInputSync(inputRef, {
      active: isFormControl,
      checked: isChecked,
      defaultChecked: defaultChecked === true,
      indeterminate: isIndeterminate,
      formAttr: form,
    });

    return (
      <>
        <button
          ref={composedRef}
          type="button"
          role="checkbox"
          aria-checked={isIndeterminate ? "mixed" : isChecked}
          aria-required={required}
          data-state={dataState}
          data-disabled={disabled ? "" : undefined}
          disabled={disabled}
          value={value}
          form={form}
          className={cn(
            "peer h-4 w-4 shrink-0 rounded-sm border border-primary ring-offset-background",
            // Smooth bg colour transition on check/uncheck
            "transition-colors duration-150",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
            "disabled:cursor-not-allowed disabled:opacity-50",
            // Checked & indeterminate both fill with primary colour
            "data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground",
            "data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground",
            "inline-flex items-center justify-center",
            className
          )}
          style={{ minHeight: "1rem", minWidth: "1rem", ...style }}
          onKeyDown={(event) => {
            onKeyDown?.(event);
            // According to WAI-ARIA, checkboxes do not activate on Enter
            if (event.key === "Enter") {
              event.preventDefault();
            }
          }}
          onClick={(event) => {
            onClick?.(event);
            if (!event.defaultPrevented && !disabled) {
              setChecked(isIndeterminate ? true : !isChecked);
            }
          }}
          {...props}
        >
          <CheckboxIndicator
            forceMount
            data-state={dataState}
            data-disabled={disabled ? "" : undefined}
            className={cn(
              "flex items-center justify-center text-current",
              "transition-opacity duration-150",
              "opacity-0 data-[state=checked]:opacity-100 data-[state=indeterminate]:opacity-100"
            )}
          >
            {/* Check shown for checked state */}
            <Check
              aria-hidden="true"
              data-state={dataState}
              className="h-3 w-3 data-[state=indeterminate]:hidden"
              strokeWidth={3}
            />
            {/* Minus shown for indeterminate state — hidden by default */}
            <Minus
              aria-hidden="true"
              data-state={dataState}
              className="hidden h-3 w-3 data-[state=indeterminate]:block"
              strokeWidth={3}
            />
          </CheckboxIndicator>
        </button>
        {isFormControl && (
          <input
            ref={inputRef}
            type="checkbox"
            aria-hidden="true"
            tabIndex={-1}
            name={name}
            form={form}
            value={value}
            checked={isChecked}
            required={required}
            disabled={disabled}
            readOnly
            style={VISUALLY_HIDDEN_INPUT_STYLE}
          />
        )}
      </>
    );
  }
);
Checkbox.displayName = "Checkbox";

export { Checkbox, CheckboxIndicator };
