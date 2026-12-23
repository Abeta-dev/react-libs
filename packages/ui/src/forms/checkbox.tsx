"use client";

import * as React from "react";
import { Check, Minus } from "lucide-react";

import {
  CheckableIndicator,
  HiddenFormInput,
  TriggerButton,
  useFormButtonControl,
} from "../internal/form-control-parts";
import { useControllableState } from "../lib/primitive-utils";
import { cn } from "../lib/utils";

export type CheckedState = boolean | "indeterminate";

export interface CheckboxProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    "checked" | "defaultChecked"
  > {
  /** Controlled tri-state value (`true`, `false`, or `"indeterminate"`). */
  checked?: CheckedState | undefined;
  /** Initial tri-state value when uncontrolled. */
  defaultChecked?: CheckedState | undefined;
  /** Invoked whenever the checkbox transitions state. */
  onCheckedChange?: ((checked: CheckedState) => void) | undefined;
  /** Enforces browser constraint validation inside a `<form>`. */
  required?: boolean | undefined;
  /** Render the checkbox merged onto its child element. */
  asChild?: boolean | undefined;
}

export interface CheckboxIndicatorProps
  extends React.HTMLAttributes<HTMLSpanElement> {
  /** Keep the indicator mounted in the DOM even when unchecked (for CSS transitions). */
  forceMount?: true | undefined;
  /** Render the indicator merged onto its child element. */
  asChild?: boolean | undefined;
  "data-state"?: "checked" | "unchecked" | "indeterminate" | undefined;
  "data-disabled"?: "" | undefined;
}

const CheckboxIndicator = React.forwardRef<
  HTMLSpanElement,
  CheckboxIndicatorProps
>(({ forceMount, asChild = false, "data-state": dataState, ...props }, ref) => (
  <CheckableIndicator
    ref={ref}
    visible={dataState !== "unchecked"}
    forceMount={forceMount}
    asChild={asChild}
    data-state={dataState}
    {...props}
  />
));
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
      onKeyDown,
      onClick,
      tabIndex,
      asChild = false,
      disabled = false,
      required,
      name,
      form,
      value = "on",
      children,
      ...props
    },
    ref
  ) => {
    const isControlled = checkedProp !== undefined;
    const [checked, setChecked] = useControllableState<CheckedState>({
      prop: checkedProp,
      defaultProp: defaultChecked,
      onChange: onCheckedChange,
    });

    const isIndeterminate = checked === "indeterminate";
    const isChecked = checked === true;
    const dataState = resolveDataState(checked);

    const { composedRef, isFormControl } = useFormButtonControl(ref, {
      name,
      form,
      isUncontrolled: !isControlled,
      onReset: () => setChecked(defaultChecked),
    });

    const indicator = (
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
        <Check
          aria-hidden="true"
          data-state={dataState}
          className="h-3 w-3 data-[state=indeterminate]:hidden"
          strokeWidth={3}
        />
        <Minus
          aria-hidden="true"
          data-state={dataState}
          className="hidden h-3 w-3 data-[state=indeterminate]:block"
          strokeWidth={3}
        />
      </CheckboxIndicator>
    );

    const handleKeyDown: React.KeyboardEventHandler<HTMLButtonElement> = (
      event
    ) => {
      onKeyDown?.(event);
      // According to WAI-ARIA, checkboxes do not activate on Enter
      if (event.key === "Enter") {
        event.preventDefault();
      }
    };

    const handleClick: React.MouseEventHandler<HTMLButtonElement> = (event) => {
      onClick?.(event);
      if (!event.defaultPrevented && !disabled) {
        setChecked(isIndeterminate ? true : !isChecked);
      }
    };

    const sharedClassName = cn(
      "peer h-4 w-4 shrink-0 rounded-sm border border-primary ring-offset-background",
      "transition-colors duration-150",
      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
      "disabled:cursor-not-allowed disabled:opacity-50",
      "data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground",
      "data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground",
      "inline-flex items-center justify-center",
      className
    );
    const mergedStyle: React.CSSProperties = {
      minHeight: "1rem",
      minWidth: "1rem",
      ...style,
    };

    return (
      <>
        <TriggerButton
          ref={composedRef}
          asChild={asChild}
          disabled={disabled}
          fallbackChildren={indicator}
          role="checkbox"
          aria-checked={isIndeterminate ? "mixed" : isChecked}
          aria-required={required}
          tabIndex={tabIndex}
          data-state={dataState}
          data-disabled={disabled ? "" : undefined}
          value={value}
          form={form}
          className={sharedClassName}
          style={mergedStyle}
          onKeyDown={handleKeyDown}
          onClick={handleClick}
          {...props}
        >
          {children}
        </TriggerButton>
        <HiddenFormInput
          active={isFormControl}
          type="checkbox"
          name={name}
          form={form}
          value={value}
          isControlled={isControlled}
          checked={isChecked}
          defaultChecked={defaultChecked === true}
          indeterminate={isIndeterminate}
          defaultIndeterminate={defaultChecked === "indeterminate"}
          required={required}
          disabled={disabled}
        />
      </>
    );
  }
);
Checkbox.displayName = "Checkbox";

export { Checkbox, CheckboxIndicator };
