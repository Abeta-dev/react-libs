"use client";

import * as React from "react";

import { Slot, useComposedRef } from "../internal/slot";
import {
  useControllableState,
  useFormReset,
  useHasFormAncestor,
  useHiddenInputSync,
  VISUALLY_HIDDEN_INPUT_STYLE,
} from "../lib/primitive-utils";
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
  (
    {
      className,
      checked: checkedProp,
      defaultChecked = false,
      onCheckedChange,
      disabled,
      required,
      name,
      form,
      value = "on",
      asChild = false,
      onClick,
      children,
      ...props
    },
    ref
  ) => {
    const [checked, setChecked] = useControllableState<boolean>({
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

    useHiddenInputSync(inputRef, {
      active: isFormControl,
      checked,
      defaultChecked,
      formAttr: form,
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
      "peer relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary data-[state=unchecked]:bg-input before:absolute before:-inset-y-3 before:-inset-x-1 before:content-['']",
      className
    );

    let triggerElement: React.ReactElement;
    if (asChild && React.isValidElement<{ children?: React.ReactNode }>(children)) {
      triggerElement = (
        <Slot
          ref={composedRef as React.Ref<HTMLElement>}
          role="switch"
          aria-checked={checked}
          aria-required={required}
          aria-disabled={disabled || undefined}
          data-state={state}
          data-disabled={disabled ? "" : undefined}
          className={sharedClassName}
          onClick={
            handleClick as unknown as React.MouseEventHandler<HTMLElement>
          }
          {...(props as React.ComponentPropsWithoutRef<typeof Slot>)}
        >
          {React.cloneElement(
            children,
            undefined,
            children.props.children ?? thumb
          )}
        </Slot>
      );
    } else {
      triggerElement = (
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          aria-required={required}
          data-state={state}
          data-disabled={disabled ? "" : undefined}
          disabled={disabled}
          value={value}
          form={form}
          className={sharedClassName}
          onClick={handleClick}
          {...props}
          ref={composedRef}
        >
          {children ?? thumb}
        </button>
      );
    }

    return (
      <>
        {triggerElement}
        {isFormControl && (
          <input
            ref={inputRef}
            type="checkbox"
            aria-hidden="true"
            tabIndex={-1}
            name={name}
            form={form}
            value={value}
            checked={checked}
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
Switch.displayName = "Switch";

export { Switch, SwitchThumb };
