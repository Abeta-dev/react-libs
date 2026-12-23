"use client";

import * as React from "react";
import { type VariantProps } from "class-variance-authority";

import { Slot, useComposedRef } from "../internal/slot";
import {
  moveRovingFocus,
  useControllableState,
  useEnabledRovingValues,
} from "../lib/primitive-utils";
import { cn } from "../lib/utils";
import { toggleVariants } from "./toggle";

interface ToggleGroupBaseProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "dir">,
    VariantProps<typeof toggleVariants> {
  /** Disables all toggle items within the group. */
  disabled?: boolean | undefined;
  /** Enables keyboard roving focus across group items. Defaults to `true`. */
  rovingFocus?: boolean | undefined;
  /** Orientation of the toggle group for arrow key navigation. */
  orientation?: "horizontal" | "vertical" | undefined;
  /** Reading direction (`"ltr"` or `"rtl"`). */
  dir?: "ltr" | "rtl" | undefined;
  /** Whether keyboard navigation loops from last item to first. Defaults to `true`. */
  loop?: boolean | undefined;
}

export interface ToggleGroupSingleProps extends ToggleGroupBaseProps {
  type: "single";
  value?: string | undefined;
  defaultValue?: string | undefined;
  onValueChange?: ((value: string) => void) | undefined;
}

export interface ToggleGroupMultipleProps extends ToggleGroupBaseProps {
  type: "multiple";
  value?: string[] | undefined;
  defaultValue?: string[] | undefined;
  onValueChange?: ((value: string[]) => void) | undefined;
}

export type ToggleGroupProps = ToggleGroupSingleProps | ToggleGroupMultipleProps;

interface ToggleGroupContextValue extends VariantProps<typeof toggleVariants> {
  groupId: string;
  type: "single" | "multiple";
  value: string[];
  disabled: boolean;
  rovingFocus: boolean;
  orientation?: "horizontal" | "vertical" | undefined;
  dir?: "ltr" | "rtl" | undefined;
  loop: boolean;
  tabStopValue: string | null;
  hasSyncedItems: boolean;
  setTabStopValue: (value: string) => void;
  syncEnabledValues: () => void;
  onItemToggle: (itemValue: string) => void;
  groupRef: React.RefObject<HTMLDivElement | null>;
}

const ToggleGroupContext = React.createContext<ToggleGroupContextValue | null>(
  null
);

function toggleMultipleItem(prev: string[], itemValue: string): string[] {
  return prev.includes(itemValue)
    ? prev.filter((v) => v !== itemValue)
    : [...prev, itemValue];
}

function resolveToggleGroupTabStop(
  enabledValues: readonly string[],
  focusedTabStop: string | null,
  values: readonly string[]
): string | null {
  if (enabledValues.length === 0) {
    return focusedTabStop ?? values.at(0) ?? null;
  }
  if (focusedTabStop !== null && enabledValues.includes(focusedTabStop)) {
    return focusedTabStop;
  }
  const enabledSelected = values.find((val) => enabledValues.includes(val));
  if (enabledSelected !== undefined) {
    return enabledSelected;
  }
  return enabledValues.at(0) ?? null;
}

const ToggleGroup = React.forwardRef<HTMLDivElement, ToggleGroupProps>(
  (props, ref) => {
    const {
      className,
      variant,
      size,
      children,
      type,
      disabled = false,
      rovingFocus = true,
      orientation,
      dir,
      loop = true,
      value: valueProp,
      defaultValue,
      onValueChange,
      ...restProps
    } = props;

    const groupId = React.useId();

    const normalizedProp = React.useMemo<string[] | undefined>(() => {
      if (valueProp === undefined) return undefined;
      if (type === "single") {
        return typeof valueProp === "string" && valueProp !== ""
          ? [valueProp]
          : [];
      }
      return Array.isArray(valueProp) ? valueProp : [];
    }, [type, valueProp]);

    const normalizedDefault = React.useMemo<string[]>(() => {
      if (type === "single") {
        return typeof defaultValue === "string" && defaultValue !== ""
          ? [defaultValue]
          : [];
      }
      return Array.isArray(defaultValue) ? defaultValue : [];
    }, [type, defaultValue]);

    const handleArrayChange = React.useCallback(
      (next: string[]) => {
        if (!onValueChange) return;
        if (type === "single") {
          (onValueChange as (val: string) => void)(next.at(0) ?? "");
        } else {
          (onValueChange as (val: string[]) => void)(next);
        }
      },
      [type, onValueChange]
    );

    const [values, setValues] = useControllableState<string[]>({
      prop: normalizedProp,
      defaultProp: normalizedDefault,
      onChange: handleArrayChange,
    });

    const [focusedTabStop, setFocusedTabStop] = React.useState<string | null>(
      null
    );
    const groupRef = React.useRef<HTMLDivElement | null>(null);
    const composedRef = useComposedRef(ref, groupRef);

    const { enabledValues, syncEnabledValues } = useEnabledRovingValues(
      groupRef,
      "[data-abeta-toggle-group-item]",
      "data-abeta-toggle-group-item",
      groupId
    );

    const onItemToggle = React.useCallback(
      (itemValue: string) => {
        setFocusedTabStop(itemValue);
        if (type === "single") {
          setValues((prev) => (prev.includes(itemValue) ? [] : [itemValue]));
        } else {
          setValues((prev) => toggleMultipleItem(prev, itemValue));
        }
      },
      [type, setValues]
    );

    const hasSyncedItems = enabledValues.length > 0;
    const tabStopValue = resolveToggleGroupTabStop(
      enabledValues,
      focusedTabStop,
      values
    );

    const contextValue = React.useMemo<ToggleGroupContextValue>(
      () => ({
        groupId,
        type,
        value: values,
        disabled,
        rovingFocus,
        orientation,
        dir,
        loop,
        variant,
        size,
        tabStopValue,
        hasSyncedItems,
        setTabStopValue: setFocusedTabStop,
        syncEnabledValues,
        onItemToggle,
        groupRef,
      }),
      [
        groupId,
        type,
        values,
        disabled,
        rovingFocus,
        orientation,
        dir,
        loop,
        variant,
        size,
        tabStopValue,
        hasSyncedItems,
        syncEnabledValues,
        onItemToggle,
      ]
    );

    return (
      <div
        ref={composedRef}
        role="group"
        dir={dir}
        data-orientation={orientation}
        className={cn("flex items-center justify-center gap-1", className)}
        {...restProps}
      >
        <ToggleGroupContext.Provider value={contextValue}>
          {children}
        </ToggleGroupContext.Provider>
      </div>
    );
  }
);

ToggleGroup.displayName = "ToggleGroup";

export interface ToggleGroupItemProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof toggleVariants> {
  /** A unique value for this toggle item. */
  value: string;
  /** Render the toggle item merged onto its child element. */
  asChild?: boolean | undefined;
}

function resolveToggleItemTabIndex(
  tabIndexProp: number | undefined,
  rovingFocus: boolean,
  isDisabled: boolean,
  context: ToggleGroupContextValue | null,
  value: string
): number | undefined {
  if (tabIndexProp !== undefined || !rovingFocus || isDisabled) {
    return tabIndexProp;
  }
  if (context?.hasSyncedItems) {
    return context.tabStopValue === value ? 0 : -1;
  }
  return context?.tabStopValue === null || context?.tabStopValue === value
    ? 0
    : -1;
}

function handleToggleItemRovingKeyDown(
  event: React.KeyboardEvent<HTMLButtonElement>,
  context: ToggleGroupContextValue | null,
  rovingFocus: boolean
): void {
  if (event.defaultPrevented || !rovingFocus || !context) return;
  const target = moveRovingFocus(
    context.groupRef.current,
    event.currentTarget,
    event.key,
    {
      selector: "[data-abeta-toggle-group-item]",
      scope: {
        attr: "data-abeta-toggle-group-item",
        value: context.groupId,
      },
      orientation: context.orientation,
      dir: context.dir,
      loop: context.loop,
    }
  );
  if (!target) return;
  event.preventDefault();
  const nextVal = target.getAttribute("data-value");
  if (nextVal !== null) {
    context.setTabStopValue(nextVal);
  }
}

const ToggleGroupItem = React.forwardRef<
  HTMLButtonElement,
  ToggleGroupItemProps
>(
  (
    {
      className,
      children,
      variant,
      size,
      value,
      disabled,
      asChild = false,
      onClick,
      onKeyDown,
      onFocus,
      tabIndex: tabIndexProp,
      ...props
    },
    ref
  ) => {
    const context = React.useContext(ToggleGroupContext);
    const isSingle = context?.type === "single";
    const pressed = context ? context.value.includes(value) : false;
    const isDisabled = Boolean(context?.disabled || disabled);
    const rovingFocus = context ? context.rovingFocus : false;

    const syncEnabledValues = context?.syncEnabledValues;
    React.useEffect(() => {
      syncEnabledValues?.();
      return () => {
        syncEnabledValues?.();
      };
    }, [syncEnabledValues, value, isDisabled]);

    const computedTabIndex = resolveToggleItemTabIndex(
      tabIndexProp,
      rovingFocus,
      isDisabled,
      context,
      value
    );

    const Comp = asChild ? Slot : "button";

    return (
      <Comp
        ref={ref}
        type={asChild ? undefined : "button"}
        role={isSingle ? "radio" : undefined}
        aria-checked={isSingle ? pressed : undefined}
        aria-pressed={isSingle ? undefined : pressed}
        aria-disabled={asChild && isDisabled ? true : undefined}
        data-state={pressed ? "on" : "off"}
        data-disabled={isDisabled ? "" : undefined}
        data-orientation={context?.orientation}
        data-abeta-toggle-group-item={context?.groupId ?? ""}
        data-value={value}
        data-roving-value={value}
        disabled={asChild ? undefined : isDisabled}
        tabIndex={computedTabIndex}
        className={cn(
          toggleVariants({
            variant: context?.variant || variant,
            size: context?.size || size,
          }),
          className
        )}
        onFocus={(event: React.FocusEvent<HTMLButtonElement>) => {
          onFocus?.(event);
          if (!isDisabled) {
            context?.setTabStopValue(value);
          }
        }}
        onKeyDown={(event: React.KeyboardEvent<HTMLButtonElement>) => {
          onKeyDown?.(event);
          handleToggleItemRovingKeyDown(event, context, rovingFocus);
        }}
        onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
          onClick?.(event);
          if (!event.defaultPrevented && !isDisabled) {
            context?.onItemToggle(value);
          }
        }}
        {...props}
      >
        {children}
      </Comp>
    );
  }
);

ToggleGroupItem.displayName = "ToggleGroupItem";

export { ToggleGroup, ToggleGroupItem };
