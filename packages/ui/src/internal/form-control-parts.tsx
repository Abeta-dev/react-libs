"use client";

import * as React from "react";

import { Slot, useComposedRef } from "./slot";
import {
  useFormReset,
  useHasFormAncestor,
  useHiddenInputSync,
  VISUALLY_HIDDEN_INPUT_STYLE,
} from "../lib/primitive-utils";

export interface HiddenFormInputProps {
  /** Renders only when associated with a `<form>` (`false` returns `null`). Defaults to `true`. */
  active?: boolean | undefined;
  type: "checkbox" | "radio";
  name?: string | undefined;
  form?: string | undefined;
  value?: string | number | readonly string[] | undefined;
  isControlled: boolean;
  checked: boolean;
  defaultChecked: boolean;
  indeterminate?: boolean | undefined;
  defaultIndeterminate?: boolean | undefined;
  required?: boolean | undefined;
  disabled?: boolean | undefined;
}

/**
 * Visually hidden native form control mirrored alongside custom ARIA
 * checkable/radio buttons (`Switch`, `Checkbox`, `RadioGroupItem`) for native
 * `FormData`, constraint validation (`required`), bubbling `change` events, and
 * race-free `<form>.reset()` sync.
 */
export function HiddenFormInput({
  active = true,
  type,
  name,
  form,
  value,
  isControlled,
  checked,
  defaultChecked,
  indeterminate = false,
  defaultIndeterminate = false,
  required,
  disabled,
}: HiddenFormInputProps): React.ReactElement | null {
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  useHiddenInputSync(inputRef, {
    active,
    isControlled,
    checked,
    defaultChecked,
    indeterminate,
    defaultIndeterminate,
    formAttr: form,
  });

  if (!active) {
    return null;
  }

  return (
    <input
      ref={inputRef}
      type={type}
      aria-hidden="true"
      tabIndex={-1}
      name={name}
      form={form}
      value={value}
      defaultChecked={defaultChecked}
      required={required}
      disabled={disabled}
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
  /** Render indicator props onto its single child element. */
  asChild?: boolean | undefined;
  "data-state"?: string | undefined;
  "data-disabled"?: "" | undefined;
}

/**
 * Shared indicator primitive backing `CheckboxIndicator` and `RadioGroupIndicator`.
 */
export const CheckableIndicator = React.forwardRef<
  HTMLSpanElement,
  CheckableIndicatorProps
>(({ visible, forceMount, asChild = false, ...props }, ref) => {
  if (!forceMount && !visible) {
    return null;
  }
  const Comp = asChild ? Slot : "span";
  return <Comp ref={ref} {...props} />;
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

interface SlottedInteractiveChildProps {
  children?: React.ReactNode;
  onClick?: React.MouseEventHandler<HTMLElement> | undefined;
  onKeyDown?: React.KeyboardEventHandler<HTMLElement> | undefined;
  tabIndex?: number | undefined;
}

/**
 * Intercepts consumer `onClick` and Enter/Space `onKeyDown` handlers and removes
 * keyboard tabbability (`tabIndex={-1}`) on disabled `asChild` children so
 * `Slot.mergeProps` (child-first) can never execute consumer handlers while
 * disabled. Returns `null` when `child` is not a valid React element (matching
 * `Slot` semantics).
 */
export function guardDisabledSlottedChild(
  child: React.ReactNode,
  disabled: boolean,
  fallbackChildren?: React.ReactNode
): React.ReactElement | null {
  if (
    !React.isValidElement<SlottedInteractiveChildProps>(child) ||
    child.type === React.Fragment
  ) {
    return null;
  }

  const nextChildren =
    child.props.children !== undefined ? child.props.children : fallbackChildren;

  if (!disabled) {
    if (fallbackChildren !== undefined && child.props.children === undefined) {
      return React.cloneElement(child, undefined, nextChildren);
    }
    return child;
  }

  const childOnKeyDown = child.props.onKeyDown;
  return React.cloneElement(
    child,
    {
      tabIndex: -1,
      onClick: undefined,
      onKeyDown: childOnKeyDown
        ? (event: React.KeyboardEvent<HTMLElement>) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              event.stopPropagation();
              return;
            }
            childOnKeyDown(event);
          }
        : undefined,
    },
    nextChildren
  );
}

/**
 * Event handler pair for `<Slot>` when `asChild && disabled` to prevent default
 * link navigation / form submission and block Space/Enter activation.
 */
export function buildDisabledSlotHandlers(
  onKeyDown?: React.KeyboardEventHandler<HTMLElement> | undefined
): {
  onClick: React.MouseEventHandler<HTMLElement>;
  onKeyDown: React.KeyboardEventHandler<HTMLElement>;
} {
  return {
    onClick: (event) => {
      event.preventDefault();
      event.stopPropagation();
    },
    onKeyDown: (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      onKeyDown?.(event);
    },
  };
}

export interface SlottedTriggerProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "disabled"> {
  disabled: boolean;
  /** Optional explicit `aria-disabled` override (e.g. non-collapsible open Accordion trigger). */
  ariaDisabled?: boolean | undefined;
  /** Optional default inner content injected if the consumer child has no children (e.g. SwitchThumb, indicators). */
  fallbackChildren?: React.ReactNode;
}

const BUTTON_ONLY_PROP_KEYS = new Set(["type", "form", "name", "value"]);

function omitButtonOnlyProps(
  props: Record<string, unknown>
): React.HTMLAttributes<HTMLElement> {
  return Object.fromEntries(
    Object.entries(props).filter(([key]) => !BUTTON_ONLY_PROP_KEYS.has(key))
  ) as React.HTMLAttributes<HTMLElement>;
}

/**
 * Shared polymorphic `asChild` trigger wrapper that enforces disabled child
 * click/keyboard interception, removes keyboard focus (`tabIndex={-1}`), strips
 * button-only attributes (`type`, `form`, `name`, `value`), and returns `null`
 * for non-element children (matching `@radix-ui/react-slot`).
 */
export const SlottedTrigger = React.forwardRef<
  HTMLButtonElement,
  SlottedTriggerProps
>(
  (
    {
      disabled,
      ariaDisabled,
      fallbackChildren,
      children,
      onClick,
      onKeyDown,
      tabIndex,
      ...props
    },
    ref
  ) => {
    const guardedChild = guardDisabledSlottedChild(
      children,
      disabled,
      fallbackChildren
    );
    if (!guardedChild) {
      return null;
    }

    const slotKeyDown =
      onKeyDown as unknown as React.KeyboardEventHandler<HTMLElement> | undefined;
    const slotClick =
      onClick as unknown as React.MouseEventHandler<HTMLElement> | undefined;
    const disabledHandlers = disabled
      ? buildDisabledSlotHandlers(slotKeyDown)
      : undefined;

    return (
      <Slot
        ref={ref as React.Ref<HTMLElement>}
        aria-disabled={ariaDisabled ?? (disabled || undefined)}
        tabIndex={disabled ? -1 : tabIndex}
        onClick={disabledHandlers?.onClick ?? slotClick}
        onKeyDown={disabledHandlers?.onKeyDown ?? slotKeyDown}
        {...omitButtonOnlyProps(props as Record<string, unknown>)}
      >
        {guardedChild}
      </Slot>
    );
  }
);
SlottedTrigger.displayName = "SlottedTrigger";

export interface TriggerButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "disabled"> {
  /** Render trigger props merged onto the single child element instead of a `<button>`. */
  asChild?: boolean | undefined;
  /** Whether the trigger is disabled. */
  disabled?: boolean | undefined;
  /** Explicit `aria-disabled` override (e.g. non-collapsible open Accordion trigger). */
  ariaDisabled?: boolean | undefined;
  /** Fallback inner content when `children` is omitted (e.g. SwitchThumb, indicators). */
  fallbackChildren?: React.ReactNode;
}

/**
 * Unified polymorphic button trigger used across native zero-Radix interactive
 * primitives (`Switch`, `Checkbox`, `RadioGroupItem`, `Toggle`, `ToggleGroupItem`,
 * `CollapsibleTrigger`, `AccordionTrigger`, `TabsTrigger`).
 */
export const TriggerButton = React.forwardRef<
  HTMLButtonElement,
  TriggerButtonProps
>(
  (
    {
      asChild = false,
      disabled = false,
      ariaDisabled,
      fallbackChildren,
      type = "button",
      children,
      ...props
    },
    ref
  ) => {
    if (asChild) {
      return (
        <SlottedTrigger
          ref={ref}
          disabled={disabled}
          ariaDisabled={ariaDisabled}
          fallbackChildren={fallbackChildren}
          {...props}
        >
          {children}
        </SlottedTrigger>
      );
    }

    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled}
        aria-disabled={ariaDisabled}
        {...props}
      >
        {children ?? fallbackChildren}
      </button>
    );
  }
);
TriggerButton.displayName = "TriggerButton";
