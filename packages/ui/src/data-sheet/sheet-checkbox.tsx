"use client";

import * as React from "react";
import { cn } from "../lib/utils";
import { useSheetCellTabIndex } from "./cell-active-context";

export interface SheetCheckboxProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "onChange"> {
  checked: boolean;
  indeterminate?: boolean | undefined;
  onCheckedChange: (checked: boolean) => void;
  ariaLabel: string;
}

/**
 * Accessible row-selection checkbox with indeterminate support and touch-friendly hit area.
 */
export const SheetCheckbox = React.forwardRef<HTMLInputElement, SheetCheckboxProps>(
  function SheetCheckbox(
    { checked, indeterminate = false, onCheckedChange, ariaLabel, className, disabled, tabIndex, ...props },
    ref
  ) {
    const innerRef = React.useRef<HTMLInputElement | null>(null);
    const resolvedTabIndex = useSheetCellTabIndex(tabIndex);

    React.useImperativeHandle(ref, () => innerRef.current as HTMLInputElement);

    React.useEffect(() => {
      if (innerRef.current) {
        innerRef.current.indeterminate = indeterminate && !checked;
      }
    }, [indeterminate, checked]);

    return (
      <span className="inline-flex min-h-10 min-w-10 sm:min-h-7 sm:min-w-7 items-center justify-center">
        <input
          ref={innerRef}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          tabIndex={resolvedTabIndex}
          aria-label={ariaLabel}
          onChange={(e) => onCheckedChange(e.target.checked)}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "h-4 w-4 cursor-pointer rounded border border-input bg-background accent-primary",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
            "disabled:cursor-not-allowed disabled:opacity-50",
            className
          )}
          {...props}
        />
      </span>
    );
  }
);
SheetCheckbox.displayName = "SheetCheckbox";
