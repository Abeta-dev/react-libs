"use client";

import * as React from "react"

import { cn } from "../lib/utils"

export interface InputProps extends React.ComponentProps<"input"> {
  /** Optional leading unit, currency symbol, or icon rendered inside the input border. */
  unitPrefix?: React.ReactNode | undefined
  /** Optional trailing unit or suffix rendered inside the input border. */
  unitSuffix?: React.ReactNode | undefined
}

function isRenderableAdornment(value: React.ReactNode): boolean {
  if (value === undefined || value === null || typeof value === "boolean") {
    return false
  }
  if (typeof value === "string") {
    return value.trim().length > 0
  }
  if (Array.isArray(value)) {
    return value.some(isRenderableAdornment)
  }
  return true
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, unitPrefix, unitSuffix, "aria-describedby": ariaDescribedBy, ...props }, ref) => {
    const prefixId = React.useId()
    const suffixId = React.useId()
    const hasPrefix = isRenderableAdornment(unitPrefix)
    const hasSuffix = isRenderableAdornment(unitSuffix)
    const hasAdornment = hasPrefix || hasSuffix

    if (!hasAdornment) {
      return (
        <input
          type={type}
          className={cn(
            "flex h-11 sm:h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
            "read-only:bg-muted/40 read-only:cursor-default read-only:focus-visible:ring-0 read-only:select-none",
            className
          )}
          ref={ref}
          aria-describedby={ariaDescribedBy}
          {...props}
        />
      )
    }

    const describedByIds = [
      ariaDescribedBy,
      hasPrefix ? prefixId : undefined,
      hasSuffix ? suffixId : undefined,
    ]
      .filter((id): id is string => Boolean(id))
      .join(" ") || undefined

    return (
      <div
        data-slot="input-adorned-wrapper"
        className={cn(
          "flex h-11 sm:h-9 w-full items-center rounded-md border border-input bg-transparent shadow-sm transition-colors focus-within:ring-1 focus-within:ring-ring has-[:read-only]:focus-within:ring-0 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 has-[[aria-invalid=true]]:border-destructive has-[[aria-invalid=true]]:focus-within:ring-destructive",
          className
        )}
      >
        {hasPrefix ? (
          <span
            id={prefixId}
            data-slot="input-prefix"
            className="inline-flex shrink-0 items-center pl-3 pr-1.5 text-sm text-muted-foreground select-none"
          >
            {unitPrefix}
          </span>
        ) : null}
        <input
          type={type}
          className={cn(
            "flex h-full min-w-0 flex-1 bg-transparent py-1 text-base file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-transparent disabled:cursor-not-allowed md:text-sm",
            "read-only:bg-muted/40 read-only:cursor-default read-only:select-none",
            hasPrefix ? "pl-1" : "pl-3",
            hasSuffix ? "pr-1" : "pr-3"
          )}
          ref={ref}
          aria-describedby={describedByIds}
          {...props}
        />
        {hasSuffix ? (
          <span
            id={suffixId}
            data-slot="input-suffix"
            className="inline-flex shrink-0 items-center pl-1.5 pr-3 text-sm text-muted-foreground select-none"
          >
            {unitSuffix}
          </span>
        ) : null}
      </div>
    )
  }
)
Input.displayName = "Input"

export { Input }
