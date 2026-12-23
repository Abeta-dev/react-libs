"use client";

import * as React from "react";
import { type VariantProps } from "class-variance-authority";

import {
  moveRovingFocus,
  useControllableState,
} from "../lib/primitive-utils";
import { useComposedRefs } from "../lib/slot";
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
  type: "single" | "multiple";
  value: string[];
  disabled: boolean;
  rovingFocus: boolean;
  orientation?: "horizontal" | "vertical" | undefined;
  dir?: "ltr" | "rtl" | undefined;
  loop: boolean;
  tabStopValue: string | null;
  setTabStopValue: (value: string) => void;
  registerFallbackTabStop: (value: string) => void;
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

    const [fallbackTabStop, setFallbackTabStop] = React.useState<string | null>(
      null
    );
    const [focusedTabStop, setFocusedTabStop] = React.useState<string | null>(
      null
    );
    const groupRef = React.useRef<HTMLDivElement | null>(null);
    const composedRef = useComposedRefs(ref, groupRef);

    const registerFallbackTabStop = React.useCallback((itemValue: string) => {
      setFallbackTabStop((prev) => prev ?? itemValue);
    }, []);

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

    const tabStopValue =
      focusedTabStop ?? values.at(0) ?? fallbackTabStop;

    const contextValue = React.useMemo<ToggleGroupContextValue>(
      () => ({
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
        setTabStopValue: setFocusedTabStop,
        registerFallbackTabStop,
        onItemToggle,
        groupRef,
      }),
      [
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
        registerFallbackTabStop,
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

    React.useEffect(() => {
      if (!isDisabled && context) {
        context.registerFallbackTabStop(value);
      }
    }, [isDisabled, context, value]);

    let computedTabIndex = tabIndexProp;
    if (computedTabIndex === undefined && rovingFocus && !isDisabled) {
      computedTabIndex =
        context?.tabStopValue === null || context?.tabStopValue === value
          ? 0
          : -1;
    }

    return (
      <button
        ref={ref}
        type="button"
        role={isSingle ? "radio" : undefined}
        aria-checked={isSingle ? pressed : undefined}
        aria-pressed={isSingle ? undefined : pressed}
        data-state={pressed ? "on" : "off"}
        data-disabled={isDisabled ? "" : undefined}
        data-orientation={context?.orientation}
        data-abeta-toggle-group-item=""
        data-value={value}
        disabled={isDisabled}
        tabIndex={computedTabIndex}
        className={cn(
          toggleVariants({
            variant: context?.variant || variant,
            size: context?.size || size,
          }),
          className
        )}
        onFocus={(event) => {
          onFocus?.(event);
          if (!isDisabled) {
            context?.setTabStopValue(value);
          }
        }}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (event.defaultPrevented || !rovingFocus || !context) return;
          const target = moveRovingFocus(
            context.groupRef.current,
            event.currentTarget,
            event.key,
            {
              selector: "[data-abeta-toggle-group-item]",
              orientation: context.orientation,
              dir: context.dir,
              loop: context.loop,
            }
          );
          if (target) {
            event.preventDefault();
            const nextVal = target.getAttribute("data-value");
            if (nextVal !== null) {
              context.setTabStopValue(nextVal);
            }
          }
        }}
        onClick={(event) => {
          onClick?.(event);
          if (!event.defaultPrevented && !isDisabled) {
            context?.onItemToggle(value);
          }
        }}
        {...props}
      >
        {children}
      </button>
    );
  }
);

ToggleGroupItem.displayName = "ToggleGroupItem";

export { ToggleGroup, ToggleGroupItem };
