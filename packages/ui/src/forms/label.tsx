"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { Slot } from "../internal/slot";
import { cn } from "../lib/utils";

const labelVariants = cva(
  "text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
);

export interface LabelProps
  extends React.ComponentPropsWithoutRef<"label">,
    VariantProps<typeof labelVariants> {
  /** Render props onto the single child element instead of a native `<label>`. */
  asChild?: boolean | undefined;
}

const Label = React.forwardRef<HTMLLabelElement, LabelProps>(
  ({ className, asChild = false, onMouseDown, ...props }, ref) => {
    const handleMouseDown: React.MouseEventHandler<HTMLLabelElement> = (
      event
    ) => {
      onMouseDown?.(event);

      // Prevent unintended text selection when double-clicking a label,
      // while leaving interactions inside nested form controls untouched.
      const target = event.target;
      let targetElement: Element | null = null;
      if (target instanceof Element) {
        targetElement = target;
      } else if (target instanceof Node) {
        targetElement = target.parentElement;
      }
      if (
        !event.defaultPrevented &&
        event.detail > 1 &&
        !targetElement?.closest("button, input, select, textarea")
      ) {
        event.preventDefault();
      }
    };

    if (asChild) {
      return (
        <Slot
          ref={ref}
          data-slot="label"
          className={cn(labelVariants(), className)}
          onMouseDown={
            handleMouseDown as unknown as React.MouseEventHandler<HTMLElement>
          }
          {...(props as React.ComponentPropsWithoutRef<typeof Slot>)}
        />
      );
    }

    return (
      // eslint-disable-next-line jsx-a11y/label-has-associated-control, jsx-a11y/no-noninteractive-element-interactions
      <label
        ref={ref}
        data-slot="label"
        className={cn(labelVariants(), className)}
        onMouseDown={handleMouseDown}
        {...props}
      />
    );
  }
);
Label.displayName = "Label";

export { Label };
