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
