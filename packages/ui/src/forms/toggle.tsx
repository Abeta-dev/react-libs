"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { TriggerButton } from "../internal/form-control-parts";
import { useControllableState } from "../lib/primitive-utils";
import { cn } from "../lib/utils";

const toggleVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors hover:bg-muted hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 data-[state=on]:bg-abeta-accent-hover data-[state=on]:text-abeta-accent-hover-foreground [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-transparent",
        outline:
          "border border-input bg-transparent shadow-sm hover:bg-abeta-accent-hover hover:text-abeta-accent-hover-foreground",
      },
      size: {
        default: "h-9 px-2 min-w-9",
        sm: "h-8 px-1.5 min-w-8",
        lg: "h-10 px-2.5 min-w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ToggleProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof toggleVariants> {
  /** Controlled pressed state of the toggle. */
  pressed?: boolean | undefined;
  /** Default pressed state when uncontrolled. */
  defaultPressed?: boolean | undefined;
  /** Event handler called when the pressed state changes. */
  onPressedChange?: ((pressed: boolean) => void) | undefined;
  /** Render the toggle merged onto its child element. */
  asChild?: boolean | undefined;
}

const Toggle = React.forwardRef<HTMLButtonElement, ToggleProps>(
  (
    {
      className,
      variant,
      size,
      pressed: pressedProp,
      defaultPressed = false,
      onPressedChange,
      asChild = false,
      disabled = false,
      type = "button",
      onClick,
      onKeyDown,
      tabIndex,
      children,
      ...props
    },
    ref
  ) => {
    const [pressed, setPressed] = useControllableState<boolean>({
      prop: pressedProp,
      defaultProp: defaultPressed,
      onChange: onPressedChange,
    });

    const handleClick: React.MouseEventHandler<HTMLButtonElement> = (event) => {
      onClick?.(event);
      if (!event.defaultPrevented && !disabled) {
        setPressed(!pressed);
      }
    };

    const classes = cn(toggleVariants({ variant, size, className }));

    return (
      <TriggerButton
        ref={ref}
        asChild={asChild}
        type={type}
        disabled={disabled}
        aria-pressed={pressed}
        data-state={pressed ? "on" : "off"}
        data-disabled={disabled ? "" : undefined}
        tabIndex={tabIndex}
        className={classes}
        onClick={handleClick}
        onKeyDown={onKeyDown}
        {...props}
      >
        {children}
      </TriggerButton>
    );
  }
);

Toggle.displayName = "Toggle";

export { Toggle, toggleVariants };
