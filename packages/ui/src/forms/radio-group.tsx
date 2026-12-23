"use client";

import * as React from "react";
import { Circle } from "lucide-react";

import {
  CheckableIndicator,
  HiddenFormInput,
  TriggerButton,
  useFormButtonControl,
} from "../internal/form-control-parts";
import { Slot, useComposedRef } from "../internal/slot";
import {
  moveRovingFocus,
  useControllableState,
  useEnabledRovingValues,
  useFormReset,
} from "../lib/primitive-utils";
import { cn } from "../lib/utils";

export interface RadioGroupProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "dir"> {
  /** Controlled selected radio value. */
  value?: string | undefined;
  /** Default selected radio value when uncontrolled. */
  defaultValue?: string | undefined;
  /** Event handler called when the selected value changes. */
  onValueChange?: ((value: string) => void) | undefined;
  /** Form field name submitted with the selected radio value. */
  name?: string | undefined;
  /** External `<form>` ID when rendered outside a `<form>` ancestor. */
  form?: string | undefined;
  /** When `true`, indicates that the user must select a radio option before submitting. */
  required?: boolean | undefined;
  /** Disables all radio items in the group. */
  disabled?: boolean | undefined;
  /** Reading direction (`"ltr"` or `"rtl"`). */
  dir?: "ltr" | "rtl" | undefined;
  /** Layout orientation of the radio group. */
  orientation?: "horizontal" | "vertical" | undefined;
  /** Whether keyboard arrow navigation wraps from last option to first. Defaults to `true`. */
  loop?: boolean | undefined;
  /** Render the radio group merged onto its child element. */
  asChild?: boolean | undefined;
}

interface RadioGroupContextValue {
  groupId: string;
  name?: string | undefined;
  form?: string | undefined;
  required: boolean;
  disabled: boolean;
  isControlled: boolean;
  value: string | undefined;
  defaultValue: string | undefined;
  onValueChange: (value: string) => void;
  dir?: "ltr" | "rtl" | undefined;
  orientation?: "horizontal" | "vertical" | undefined;
  loop: boolean;
  activeTabStop: string | null;
  hasSyncedItems: boolean;
  syncEnabledValues: () => void;
  groupRef: React.RefObject<HTMLDivElement | null>;
}

const RadioGroupContext = React.createContext<RadioGroupContextValue | null>(
  null
);

const RadioGroup = React.forwardRef<HTMLDivElement, RadioGroupProps>(
  (
    {
      className,
      name,
      form,
      required = false,
      disabled = false,
      value: valueProp,
      defaultValue,
      onValueChange,
      dir,
      orientation,
      loop = true,
      asChild = false,
      ...props
    },
    ref
  ) => {
    const groupId = React.useId();
    const isControlled = valueProp !== undefined;
    const [value, setValue] = useControllableState<string | undefined>({
      prop: valueProp,
      defaultProp: defaultValue,
      onChange: (next) => {
        if (next !== undefined) {
          onValueChange?.(next);
        }
      },
    });

    const groupRef = React.useRef<HTMLDivElement | null>(null);
    const composedRef = useComposedRef(ref, groupRef);
    const { enabledValues, syncEnabledValues } = useEnabledRovingValues(
      groupRef,
      '[role="radio"]',
      "data-abeta-radio-group",
      groupId
    );

    useFormReset(
      groupRef,
      !isControlled,
      () => {
        setValue(defaultValue);
      },
      form
    );

    const handleValueChange = React.useCallback(
      (nextValue: string) => {
        setValue(nextValue);
      },
      [setValue]
    );

    const hasSyncedItems = enabledValues.length > 0;
    const activeTabStop =
      value !== undefined && enabledValues.includes(value)
        ? value
        : (enabledValues.at(0) ?? null);

    const contextValue = React.useMemo<RadioGroupContextValue>(
      () => ({
        groupId,
        name,
        form,
        required,
        disabled,
        isControlled,
        value,
        defaultValue,
        onValueChange: handleValueChange,
        dir,
        orientation,
        loop,
        activeTabStop,
        hasSyncedItems,
        syncEnabledValues,
        groupRef,
      }),
      [
        groupId,
        name,
        form,
        required,
        disabled,
        isControlled,
        value,
        defaultValue,
        handleValueChange,
        dir,
        orientation,
        loop,
        activeTabStop,
        hasSyncedItems,
        syncEnabledValues,
      ]
    );

    const Comp = asChild ? Slot : "div";

    return (
      <RadioGroupContext.Provider value={contextValue}>
        <Comp
          ref={composedRef as React.Ref<HTMLDivElement>}
          role="radiogroup"
          aria-required={required || undefined}
          aria-orientation={orientation}
          dir={dir}
          data-disabled={disabled ? "" : undefined}
          className={cn("grid gap-2", className)}
          {...props}
        />
      </RadioGroupContext.Provider>
    );
  }
);
RadioGroup.displayName = "RadioGroup";

export interface RadioGroupIndicatorProps
  extends React.HTMLAttributes<HTMLSpanElement> {
  /** Keep the indicator mounted in the DOM when unchecked. */
  forceMount?: true | undefined;
  /** Render the indicator merged onto its child element. */
  asChild?: boolean | undefined;
  "data-state"?: "checked" | "unchecked" | undefined;
  "data-disabled"?: "" | undefined;
}

const RadioGroupIndicator = React.forwardRef<
  HTMLSpanElement,
  RadioGroupIndicatorProps
>(({ forceMount, asChild = false, "data-state": dataState, ...props }, ref) => (
  <CheckableIndicator
    ref={ref}
    visible={dataState === "checked"}
    forceMount={forceMount}
    asChild={asChild}
    data-state={dataState}
    {...props}
  />
));
RadioGroupIndicator.displayName = "RadioGroupIndicator";

export interface RadioGroupItemProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "value"> {
  /** Unique string value represented by this radio option. */
  value: string;
  /** Overrides required flag for this radio input. */
  required?: boolean | undefined;
  /** Render the radio item merged onto its child element. */
  asChild?: boolean | undefined;
}

function resolveRadioTabIndex(
  tabIndexProp: number | undefined,
  isDisabled: boolean,
  checked: boolean,
  context: RadioGroupContextValue | null,
  value: string
): number | undefined {
  if (tabIndexProp !== undefined || isDisabled) {
    return isDisabled ? -1 : tabIndexProp;
  }
  if (context?.hasSyncedItems) {
    return context.activeTabStop === value ? 0 : -1;
  }
  return checked || context?.value === undefined ? 0 : -1;
}

function handleRadioArrowKeyDown(
  event: React.KeyboardEvent<HTMLButtonElement>,
  context: RadioGroupContextValue | null,
  isDisabled: boolean
): void {
  if (event.defaultPrevented || isDisabled) return;

  if (event.key === "Enter") {
    event.preventDefault();
    return;
  }

  if (
    !context ||
    (event.key !== "ArrowUp" &&
      event.key !== "ArrowDown" &&
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight")
  ) {
    return;
  }

  const target = moveRovingFocus(
    context.groupRef.current,
    event.currentTarget,
    event.key,
    {
      selector: '[role="radio"]',
      scope: {
        attr: "data-abeta-radio-group",
        value: context.groupId,
      },
      orientation: context.orientation,
      dir: context.dir,
      loop: context.loop,
    }
  );
  if (target) {
    event.preventDefault();
    const nextVal = target.getAttribute("data-value");
    if (nextVal !== null) {
      context.onValueChange(nextVal);
    }
  }
}

const RadioGroupItem = React.forwardRef<HTMLButtonElement, RadioGroupItemProps>(
  (
    {
      className,
      style,
      value,
      disabled,
      required,
      form: formProp,
      asChild = false,
      onClick,
      onKeyDown,
      tabIndex: tabIndexProp,
      children,
      ...props
    },
    ref
  ) => {
    const context = React.useContext(RadioGroupContext);
    const checked = context?.value === value;
    const isDisabled = Boolean(context?.disabled || disabled);
    const isRequired = Boolean(context?.required || required);
    const resolvedForm = formProp ?? context?.form;
    const dataState = checked ? "checked" : "unchecked";

    const { composedRef, isFormControl } = useFormButtonControl(ref, {
      name: context?.name,
      form: resolvedForm,
    });

    const syncEnabledValues = context?.syncEnabledValues;
    const ariaDisabledAttr = props["aria-disabled"];
    const hiddenAttr = props.hidden;
    React.useEffect(() => {
      syncEnabledValues?.();
      return () => {
        syncEnabledValues?.();
      };
    }, [syncEnabledValues, value, isDisabled, hiddenAttr, ariaDisabledAttr]);

    const computedTabIndex = resolveRadioTabIndex(
      tabIndexProp,
      isDisabled,
      checked,
      context,
      value
    );

    const indicator = (
      <RadioGroupIndicator
        forceMount
        data-state={dataState}
        data-disabled={isDisabled ? "" : undefined}
        className={cn(
          "flex items-center justify-center",
          "transition-all duration-150",
          "scale-0 opacity-0",
          "data-[state=checked]:scale-100 data-[state=checked]:opacity-100"
        )}
      >
        <Circle aria-hidden="true" className="h-2.5 w-2.5 fill-primary" />
      </RadioGroupIndicator>
    );

    const sharedClassName = cn(
      "aspect-square h-4 w-4 shrink-0 rounded-full border border-primary text-primary ring-offset-background",
      "transition-colors duration-150",
      "focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
      "disabled:cursor-not-allowed disabled:opacity-50",
      "flex items-center justify-center",
      className
    );
    const mergedStyle: React.CSSProperties = {
      minHeight: "1rem",
      minWidth: "1rem",
      ...style,
    };

    const handleClick: React.MouseEventHandler<HTMLButtonElement> = (event) => {
      onClick?.(event);
      if (!event.defaultPrevented && !isDisabled) {
        context?.onValueChange(value);
      }
    };

    const handleKeyDown: React.KeyboardEventHandler<HTMLButtonElement> = (
      event
    ) => {
      onKeyDown?.(event);
      handleRadioArrowKeyDown(event, context, isDisabled);
    };

    return (
      <>
        <TriggerButton
          ref={composedRef}
          asChild={asChild}
          disabled={isDisabled}
          fallbackChildren={indicator}
          role="radio"
          aria-checked={checked}
          data-state={dataState}
          data-disabled={isDisabled ? "" : undefined}
          data-value={value}
          data-roving-value={value}
          data-abeta-radio-group={context?.groupId}
          value={value}
          form={resolvedForm}
          tabIndex={computedTabIndex}
          className={sharedClassName}
          style={mergedStyle}
          onClick={handleClick}
          onKeyDown={handleKeyDown}
          {...props}
        >
          {children}
        </TriggerButton>
        <HiddenFormInput
          active={isFormControl}
          type="radio"
          name={context?.name}
          form={resolvedForm}
          value={value}
          isControlled={Boolean(context?.isControlled)}
          checked={checked}
          defaultChecked={context?.defaultValue === value}
          required={isRequired}
          disabled={isDisabled}
        />
      </>
    );
  }
);
RadioGroupItem.displayName = "RadioGroupItem";

export { RadioGroup, RadioGroupItem, RadioGroupIndicator };
