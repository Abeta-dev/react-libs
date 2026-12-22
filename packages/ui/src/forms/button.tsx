"use client";

import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"
import { Loader2 } from "lucide-react"

import { cn } from "../lib/utils"
import { useClickBackpressure } from "../hooks/use-click-backpressure"

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0" +
  " hover-elevate active-elevate-2",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground border border-primary-border disabled:bg-muted disabled:text-muted-foreground disabled:border-border disabled:shadow-none",
        destructive:
          "bg-destructive text-destructive-foreground shadow-sm border-destructive-border disabled:bg-muted disabled:text-muted-foreground disabled:border-border disabled:shadow-none",
        outline:
          "border border-button-outline shadow-xs active:shadow-none disabled:opacity-50",
        secondary:
          "border bg-primary/10 text-primary border-primary/20 hover:bg-primary/15 disabled:bg-muted disabled:text-muted-foreground disabled:border-border",
        ghost: "border border-transparent disabled:opacity-50",
        link: "text-primary underline underline-offset-4 hover:opacity-80 disabled:opacity-50",
      },
      size: {
        default: "min-h-10 sm:min-h-9 px-4 py-2",
        sm: "min-h-10 sm:min-h-8 rounded-md px-3 text-xs",
        lg: "min-h-11 sm:min-h-10 rounded-md px-8",
        icon: "min-h-10 min-w-10 sm:min-h-9 sm:min-w-9 h-10 w-10 sm:h-9 sm:w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
  /**
   * Shows a spinner and disables the button while true.
   * The spinner replaces any leading icon; text is preserved.
   */
  isLoading?: boolean
  /** Label shown next to the spinner when isLoading is true. Defaults to children. */
  loadingText?: string
  /**
   * Opt-in cooldown duration in seconds to prevent rapid multiple clicks.
   * Defaults to `false` (no automatic click dropping).
   * Pass any positive number in seconds (e.g. `1`, `0.5`, `2`) or `true` for a 1 second cooldown.
   */
  debounceSec?: number | boolean | undefined
  /**
   * Callback invoked when a click is blocked by cooldown or in-flight backpressure.
   */
  onBlocked?: ((reason: 'in_flight' | 'cooldown') => void) | undefined
}

function resolveDebounceSec(debounceSec: number | boolean | undefined): number | false {
  if (debounceSec === true) return 1
  if (typeof debounceSec === "number" && debounceSec > 0) return debounceSec
  return false
}

interface SlottedChildProps {
  children?: React.ReactNode
  onClick?: React.MouseEventHandler<HTMLElement> | undefined
  onKeyDown?: React.KeyboardEventHandler<HTMLElement> | undefined
  tabIndex?: number | undefined
}

function buildSlottedDisabledProps(
  childProps: SlottedChildProps
): Partial<SlottedChildProps> {
  const childOnKeyDown = childProps.onKeyDown
  return {
    tabIndex: -1,
    onClick: undefined,
    onKeyDown: childOnKeyDown
      ? (e: React.KeyboardEvent<HTMLElement>) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault()
            e.stopPropagation()
            return
          }
          childOnKeyDown(e)
        }
      : undefined,
  }
}

function renderButtonContent(
  children: React.ReactNode,
  isEffectiveLoading: boolean,
  isEffectivelyDisabled: boolean,
  loadingText: string | undefined,
  canRenderAsSlot: boolean
): React.ReactNode {
  const spinner = isEffectiveLoading ? (
    <Loader2
      className="h-4 w-4 animate-spin motion-reduce:animate-none shrink-0"
      aria-hidden="true"
    />
  ) : null

  if (canRenderAsSlot && React.isValidElement<SlottedChildProps>(children)) {
    if (!isEffectiveLoading && !isEffectivelyDisabled) {
      return children
    }
    const disabledOverrides = isEffectivelyDisabled
      ? buildSlottedDisabledProps(children.props)
      : undefined
    const nextChildren = isEffectiveLoading ? (
      <>
        {spinner}
        {loadingText ?? children.props.children}
      </>
    ) : (
      children.props.children
    )
    return React.cloneElement(children, disabledOverrides, nextChildren)
  }

  if (!isEffectiveLoading) return children
  return (
    <>
      {spinner}
      {loadingText ?? children}
    </>
  )
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant,
      size,
      asChild = false,
      isLoading = false,
      loadingText,
      debounceSec = false,
      onBlocked,
      onClick,
      onKeyDown,
      tabIndex,
      children,
      disabled,
      ...props
    },
    ref
  ) => {
    const effectiveDebounceSec = resolveDebounceSec(debounceSec)
    const isDebounceDisabled = effectiveDebounceSec === false

    const { execute: debouncedOnClick, isPending } = useClickBackpressure(onClick, {
      debounceSec: isDebounceDisabled ? false : effectiveDebounceSec,
      disabled: isDebounceDisabled,
      onBlocked,
    })

    const isEffectiveLoading = isLoading || (!isDebounceDisabled && isPending)
    const isEffectivelyDisabled = Boolean(disabled || isEffectiveLoading)
    const canRenderAsSlot = asChild && React.isValidElement<SlottedChildProps>(children)
    const Comp = canRenderAsSlot ? Slot : "button"

    let handleClick: React.MouseEventHandler<HTMLButtonElement> | undefined = undefined
    if (isEffectivelyDisabled) {
      handleClick = (e) => {
        e.preventDefault()
        e.stopPropagation()
      }
    } else if (onClick) {
      handleClick = isDebounceDisabled
        ? onClick
        : (e) => { void debouncedOnClick(e) }
    }

    let handleKeyDown: React.KeyboardEventHandler<HTMLButtonElement> | undefined = onKeyDown
    if (isEffectivelyDisabled) {
      handleKeyDown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault()
          e.stopPropagation()
          return
        }
        onKeyDown?.(e)
      }
    }

    const renderedContent = renderButtonContent(
      children,
      isEffectiveLoading,
      isEffectivelyDisabled,
      loadingText,
      canRenderAsSlot
    )

    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        disabled={canRenderAsSlot ? undefined : isEffectivelyDisabled}
        aria-busy={isEffectiveLoading ? true : undefined}
        aria-disabled={canRenderAsSlot && isEffectivelyDisabled ? true : undefined}
        tabIndex={canRenderAsSlot && isEffectivelyDisabled ? -1 : tabIndex}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        {...props}
      >
        {renderedContent}
      </Comp>
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
