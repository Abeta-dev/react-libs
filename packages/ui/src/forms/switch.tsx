"use client";

import * as React from "react";

import {
  HiddenFormInput,
  TriggerButton,
  useFormButtonControl,
} from "../internal/form-control-parts";
import { useControllableState } from "../lib/primitive-utils";
import { cn } from "../lib/utils";

export interface SwitchProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    "checked" | "defaultChecked"
  > {
  /** Controlled checked state of the switch. */
  checked?: boolean | undefined;
  /** Default checked state when uncontrolled. */
  defaultChecked?: boolean | undefined;
  /** Event handler called when the checked state changes. */
  onCheckedChange?: ((checked: boolean) => void) | undefined;
  /** When `true`, indicates that the user must check the switch before submitting a form. */
  required?: boolean | undefined;
  /** Render the switch merged onto its child element. */
  asChild?: boolean | undefined;
}

export interface SwitchThumbProps
  extends React.HTMLAttributes<HTMLSpanElement> {
  "data-state"?: "checked" | "unchecked" | undefined;
  "data-disabled"?: "" | undefined;
}

const SwitchThumb = React.forwardRef<HTMLSpanElement, SwitchThumbProps>(
  ({ className, ...props }, ref) => (
    <span
      ref={ref}
      className={cn(
        "pointer-events-none block h-4 w-4 rounded-full bg-background shadow-lg ring-0 transition-transform data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0",
        className
      )}
      {...props}
    />
  )
);
SwitchThumb.displayName = "SwitchThumb";

const Switch = React.forwardRef<HTMLButtonElement, SwitchProps>(
  (props, ref) => {
    const {
      className,
      asChild = false,
      checked: checkedProp,
      defaultChecked = false,
      onCheckedChange,
      disabled = false,
      required,
      name,
      form,
      value = "on",
      onClick,
      onKeyDown,
      tabIndex,
      children,
      ...restProps
    } = props;
    const isControlled = checkedProp !== undefined;
    const [checked, setChecked] = useControllableState<boolean>({
      prop: checkedProp,
      defaultProp: defaultChecked,
      onChange: onCheckedChange,
    });

    const { composedRef, isFormControl } = useFormButtonControl(ref, {
      name,
      form,
      isUncontrolled: !isControlled,
      onReset: () => setChecked(defaultChecked),
    });

    const state = checked ? "checked" : "unchecked";
    const thumb = (
      <SwitchThumb
        data-state={state}
        data-disabled={disabled ? "" : undefined}
      />
    );

    const handleClick: React.MouseEventHandler<HTMLButtonElement> = (event) => {
      onClick?.(event);
      if (!event.defaultPrevented && !disabled) {
        setChecked(!checked);
      }
    };

    const sharedClassName = cn(
      "peer relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent shadow-sm transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary data-[state=unchecked]:bg-input before:absolute before:-inset-y-3 before:-inset-x-1 before:content-['']",
      className
    );

    return (
      <>
        <TriggerButton
          ref={composedRef}
          asChild={asChild}
          disabled={disabled}
          fallbackChildren={thumb}
          role="switch"
          aria-checked={checked}
          aria-required={required}
          tabIndex={tabIndex}
          data-state={state}
          data-disabled={disabled ? "" : undefined}
          value={value}
          form={form}
          className={sharedClassName}
          onClick={handleClick}
          onKeyDown={onKeyDown}
          {...restProps}
        >
          {children}
        </TriggerButton>
        <HiddenFormInput
          active={isFormControl}
          type="checkbox"
          checked={checked}
          defaultChecked={defaultChecked}
          isControlled={isControlled}
          name={name}
          form={form}
          value={value}
          required={required}
          disabled={disabled}
        />
      </>
    );
  }
);
Switch.displayName = "Switch";

export { Switch, SwitchThumb };
