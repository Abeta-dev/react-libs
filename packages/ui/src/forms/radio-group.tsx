"use client";

import * as React from "react";
import { Circle } from "lucide-react";

import { useComposedRef } from "../internal/slot";
import {
  moveRovingFocus,
  useControllableState,
  useEnabledRovingValues,
  useFormReset,
  useHasFormAncestor,
  useHiddenInputSync,
  VISUALLY_HIDDEN_INPUT_STYLE,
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
}

interface RadioGroupContextValue {
  groupId: string;
  name?: string | undefined;
  form?: string | undefined;
  required: boolean;
  disabled: boolean;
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
      ...props
    },
    ref
  ) => {
    const groupId = React.useId();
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
      valueProp === undefined,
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

    return (
      <RadioGroupContext.Provider value={contextValue}>
        <div
          ref={composedRef}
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
  "data-state"?: "checked" | "unchecked" | undefined;
  "data-disabled"?: "" | undefined;
}

const RadioGroupIndicator = React.forwardRef<
  HTMLSpanElement,
  RadioGroupIndicatorProps
>(({ forceMount, "data-state": dataState, className, ...props }, ref) => {
  if (!forceMount && dataState !== "checked") {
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
RadioGroupIndicator.displayName = "RadioGroupIndicator";

export interface RadioGroupItemProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "value"> {
  /** Unique string value represented by this radio option. */
  value: string;
  /** Overrides required flag for this radio input. */
  required?: boolean | undefined;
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
      onClick,
      onKeyDown,
      tabIndex: tabIndexProp,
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

    const buttonRef = React.useRef<HTMLButtonElement | null>(null);
    const inputRef = React.useRef<HTMLInputElement | null>(null);
    const composedRef = useComposedRef(ref, buttonRef);
    const isFormControl = useHasFormAncestor(
      buttonRef,
      context?.name,
      resolvedForm
    );

    const syncEnabledValues = context?.syncEnabledValues;
    React.useEffect(() => {
      syncEnabledValues?.();
      return () => {
        syncEnabledValues?.();
      };
    }, [syncEnabledValues, value, isDisabled]);

    useHiddenInputSync(inputRef, {
      active: isFormControl,
      checked,
      defaultChecked: context?.defaultValue === value,
      formAttr: resolvedForm,
    });

    let computedTabIndex = tabIndexProp;
    if (computedTabIndex === undefined && !isDisabled) {
      if (context?.hasSyncedItems) {
        computedTabIndex = context.activeTabStop === value ? 0 : -1;
      } else {
        computedTabIndex = checked || context?.value === undefined ? 0 : -1;
      }
    }

    return (
      <>
        <button
          ref={composedRef}
          type="button"
          role="radio"
          aria-checked={checked}
          data-state={dataState}
          data-disabled={isDisabled ? "" : undefined}
          data-value={value}
          data-roving-value={value}
          data-abeta-radio-group={context?.groupId}
          value={value}
          form={resolvedForm}
          disabled={isDisabled}
          tabIndex={computedTabIndex}
          className={cn(
            "aspect-square h-4 w-4 shrink-0 rounded-full border border-primary text-primary ring-offset-background",
            "transition-colors duration-150",
            "focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
            "disabled:cursor-not-allowed disabled:opacity-50",
            "flex items-center justify-center",
            className
          )}
          style={{ minHeight: "1rem", minWidth: "1rem", ...style }}
          onClick={(event) => {
            onClick?.(event);
            if (!event.defaultPrevented && !isDisabled) {
              context?.onValueChange(value);
            }
          }}
          onKeyDown={(event) => {
            onKeyDown?.(event);
            if (event.defaultPrevented || isDisabled) return;

            if (event.key === "Enter") {
              event.preventDefault();
              return;
            }

            if (
              context &&
              (event.key === "ArrowUp" ||
                event.key === "ArrowDown" ||
                event.key === "ArrowLeft" ||
                event.key === "ArrowRight")
            ) {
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
          }}
          {...props}
        >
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
        </button>
        {isFormControl && (
          <input
            ref={inputRef}
            type="radio"
            aria-hidden="true"
            tabIndex={-1}
            name={context?.name}
            form={resolvedForm}
            value={value}
            checked={checked}
            required={isRequired}
            disabled={isDisabled}
            readOnly
            style={VISUALLY_HIDDEN_INPUT_STYLE}
          />
        )}
      </>
    );
  }
);
RadioGroupItem.displayName = "RadioGroupItem";

export { RadioGroup, RadioGroupItem, RadioGroupIndicator };
