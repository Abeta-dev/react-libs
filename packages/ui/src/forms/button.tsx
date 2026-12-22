"use client";

import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import type { VariantProps } from "class-variance-authority"
import { Loader2 } from "lucide-react"

import { cn } from "../lib/utils"
import { useClickBackpressure } from "../hooks/use-click-backpressure"
import { buttonVariants } from "./button-variants"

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

function renderButtonContent(
  children: React.ReactNode,
  isEffectiveLoading: boolean,
  loadingText: string | undefined,
  canRenderAsSlot: boolean
): React.ReactNode {
  if (!isEffectiveLoading) return children
  const spinner = (
    <Loader2
      className="h-4 w-4 animate-spin motion-reduce:animate-none shrink-0"
      aria-hidden="true"
    />
  )
  if (canRenderAsSlot && React.isValidElement<{ children?: React.ReactNode }>(children)) {
    return React.cloneElement(
      children,
      undefined,
      <>
        {spinner}
        {loadingText ?? children.props.children}
      </>
    )
  }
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
    const canRenderAsSlot = asChild && React.isValidElement<{ children?: React.ReactNode }>(children)
    const Comp = canRenderAsSlot ? Slot : "button"

    let handleClick: React.MouseEventHandler<HTMLButtonElement> | undefined = undefined
    if (onClick) {
      handleClick = isDebounceDisabled
        ? onClick
        : (e) => { void debouncedOnClick(e) }
    }

    const renderedContent = renderButtonContent(
      children,
      isEffectiveLoading,
      loadingText,
      canRenderAsSlot
    )

    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        disabled={disabled || isEffectiveLoading}
        aria-busy={isEffectiveLoading ? true : undefined}
        aria-disabled={canRenderAsSlot ? disabled || isEffectiveLoading : undefined}
        onClick={handleClick}
        {...props}
      >
        {renderedContent}
      </Comp>
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
