"use client";

import * as React from "react";

import { useComposedRef } from "./slot";
import {
  useFormReset,
  useHasFormAncestor,
  useHiddenInputSync,
  VISUALLY_HIDDEN_INPUT_STYLE,
} from "../lib/primitive-utils";

export interface HiddenFormInputProps {
  type: "checkbox" | "radio";
  name?: string | undefined;
  form?: string | undefined;
  value?: string | number | readonly string[] | undefined;
  checked: boolean;
  defaultChecked: boolean;
  indeterminate?: boolean | undefined;
  required?: boolean | undefined;
  disabled?: boolean | undefined;
}

/**
 * Visually hidden native form control mirrored alongside custom ARIA
 * checkable/radio buttons (`Switch`, `Checkbox`, `RadioGroupItem`) for native
 * `FormData`, constraint validation (`required`), and `<form>.reset()` sync.
 */
export function HiddenFormInput({
  type,
  name,
  form,
  value,
  checked,
  defaultChecked,
  indeterminate = false,
  required,
  disabled,
}: HiddenFormInputProps): React.ReactElement {
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  useHiddenInputSync(inputRef, {
    active: true,
    checked,
    defaultChecked,
    indeterminate,
    formAttr: form,
  });

  return (
    <input
      ref={inputRef}
      type={type}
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
  );
}

export interface CheckableIndicatorProps
  extends React.HTMLAttributes<HTMLSpanElement> {
  /** Whether the indicator is currently active/visible without `forceMount`. */
  visible: boolean;
  /** Keep the indicator mounted in the DOM even when inactive (for CSS transitions). */
  forceMount?: true | undefined;
  "data-state"?: string | undefined;
  "data-disabled"?: "" | undefined;
}

/**
 * Shared indicator primitive backing `CheckboxIndicator` and `RadioGroupIndicator`.
 */
export const CheckableIndicator = React.forwardRef<
  HTMLSpanElement,
  CheckableIndicatorProps
>(({ visible, forceMount, ...props }, ref) => {
  if (!forceMount && !visible) {
    return null;
  }
  return <span ref={ref} {...props} />;
});
CheckableIndicator.displayName = "CheckableIndicator";

export interface UseFormButtonControlOptions {
  name?: string | undefined;
  form?: string | undefined;
  isUncontrolled?: boolean | undefined;
  onReset?: (() => void) | undefined;
}

/**
 * Composes an internal button ref with a forwarded ref, detects native `<form>`
 * association, and wires optional uncontrolled `<form>.reset()` handling.
 */
export function useFormButtonControl(
  forwardedRef: React.Ref<HTMLButtonElement> | undefined,
  {
    name,
    form,
    isUncontrolled = false,
    onReset,
  }: UseFormButtonControlOptions
): {
  composedRef: React.Ref<HTMLButtonElement> | undefined;
  isFormControl: boolean;
} {
  const buttonRef = React.useRef<HTMLButtonElement | null>(null);
  const composedRef = useComposedRef(forwardedRef, buttonRef);
  const isFormControl = useHasFormAncestor(buttonRef, name, form);

  useFormReset(
    buttonRef,
    Boolean(isUncontrolled && onReset),
    () => onReset?.(),
    form
  );

  return { composedRef, isFormControl };
}
