"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";
import { cn } from "../lib/utils";

export const chipVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "border-border bg-secondary text-secondary-foreground hover:bg-secondary/80",
        outline: "border-border bg-background text-foreground hover:bg-muted/60",
        success: "border-success/30 bg-success/10 text-success hover:bg-success/15",
        warning: "border-warning/30 bg-warning/10 text-warning hover:bg-warning/15",
        destructive: "border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/15",
        info: "border-info/30 bg-info/10 text-info hover:bg-info/15",
      },
      size: {
        sm: "min-h-8 px-2.5 text-xs",
        md: "min-h-10 sm:min-h-8 px-3 text-xs",
        touch: "min-h-11 px-3.5 text-sm",
      },
      selected: {
        true: "border-primary bg-primary text-primary-foreground hover:bg-primary/90",
        false: "",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "md",
      selected: false,
    },
  }
);

export type ChipVariant = NonNullable<VariantProps<typeof chipVariants>["variant"]>;
export type ChipSize = NonNullable<VariantProps<typeof chipVariants>["size"]>;

export interface ChipProps {
  /** Visible chip label content. */
  children: React.ReactNode;
  /** Controlled selected state (emits `aria-pressed`). */
  selected?: boolean | undefined;
  /** Invoked when a selectable chip is toggled via click or keyboard. */
  onSelectedChange?: ((selected: boolean) => void) | undefined;
  /** Optional click handler on the primary chip action. */
  onClick?: React.MouseEventHandler<HTMLButtonElement> | undefined;
  /** Invoked when the remove control is clicked or `Delete`/`Backspace` is pressed on the chip. */
  onRemove?: (() => void) | undefined;
  /** Accessible label for the remove button (default: `"Remove"`). */
  removeLabel?: string | undefined;
  /** Optional leading icon rendered inside the pill. */
  icon?: React.ReactNode | undefined;
  /** Semantic color variant (default: `"default"`). */
  variant?: ChipVariant | undefined;
  /** Height / touch-target preset (`"md"` enforces `>= 40px` mobile height; `"touch"` enforces `44px`). */
  size?: ChipSize | undefined;
  /** Disables selection and removal interactions. */
  disabled?: boolean | undefined;
  /** Additional classes applied to the chip pill. */
  className?: string | undefined;
}

export interface ChipGroupProps {
  /** Chip elements rendered inside the fieldset group. */
  children: React.ReactNode;
  /** Optional visible `<legend>` label describing the chip group (if a `<legend>` element is passed, it is rendered directly without nesting). */
  legend?: React.ReactNode | undefined;
  /**
   * Optional custom legend chrome (e.g. a custom `<legend>` or `<LegendWithTip>`) rendered
   * directly inside `<fieldset>` without wrapping in an extra `<legend>`.
   */
  legendNode?: React.ReactNode | undefined;
  /** Optional visually hidden `<legend className="sr-only">` label for assistive technology. */
  srOnlyLegend?: string | undefined;
  /** Optional helper description linked via `aria-describedby`. */
  description?: React.ReactNode | undefined;
  /** Optional validation error message linked via `aria-describedby` + `role="alert"`. */
  error?: string | undefined;
  /** Accessible label when `legend` and `srOnlyLegend` are omitted. */
  ariaLabel?: string | undefined;
  /** Layout direction (default: `"horizontal"` wrapping flex row). */
  orientation?: "horizontal" | "vertical" | undefined;
  /** Additional classes applied to the `<fieldset>`. */
  className?: string | undefined;
}

function handleRemoveKeyDown(
  event: React.KeyboardEvent,
  disabled: boolean,
  onRemove?: () => void
): void {
  if (disabled || !onRemove) return;
  if (event.key === "Delete" || event.key === "Backspace") {
    event.preventDefault();
    onRemove();
  }
}

function ChipContent({ icon, children }: { icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <>
      {icon ? (
        <span aria-hidden="true" className="shrink-0">
          {icon}
        </span>
      ) : null}
      <span>{children}</span>
    </>
  );
}

interface RemovableChipProps {
  children: React.ReactNode;
  icon: React.ReactNode | undefined;
  selected: boolean;
  isSelectable: boolean;
  hasToggle: boolean;
  disabled: boolean;
  variant: ChipVariant;
  size: ChipSize;
  removeLabel: string;
  className: string | undefined;
  onPrimaryClick: React.MouseEventHandler<HTMLButtonElement>;
  onRemove: () => void;
}

function RemovableChip({
  children,
  icon,
  selected,
  isSelectable,
  hasToggle,
  disabled,
  variant,
  size,
  removeLabel,
  className,
  onPrimaryClick,
  onRemove,
}: RemovableChipProps) {
  return (
    <span
      data-slot="chip"
      data-selected={selected ? "true" : "false"}
      data-removable="true"
      className={cn(
        chipVariants({ variant, size, selected }),
        "gap-1 pr-1",
        disabled && "pointer-events-none opacity-50",
        className
      )}
    >
      {isSelectable ? (
        <button
          type="button"
          disabled={disabled}
          aria-pressed={hasToggle ? selected : undefined}
          onClick={onPrimaryClick}
          onKeyDown={(event) => handleRemoveKeyDown(event, disabled, onRemove)}
          className="inline-flex items-center gap-1.5 rounded-full py-0.5 text-left focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChipContent icon={icon}>{children}</ChipContent>
        </button>
      ) : (
        <span className="inline-flex items-center gap-1.5 py-0.5">
          <ChipContent icon={icon}>{children}</ChipContent>
        </span>
      )}

      <button
        type="button"
        disabled={disabled}
        aria-label={removeLabel}
        data-slot="chip-remove"
        onClick={() => {
          if (!disabled) onRemove();
        }}
        onKeyDown={(event) => handleRemoveKeyDown(event, disabled, onRemove)}
        className={cn(
          "relative inline-flex shrink-0 items-center justify-center rounded-full transition-colors after:absolute after:-inset-y-2 after:-right-2 after:left-0 after:content-[''] sm:after:inset-0 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring",
          size === "touch" ? "h-9 w-9" : "h-7 w-7 sm:h-6 sm:w-6",
          selected ? "hover:bg-primary-foreground/20" : "hover:bg-foreground/10"
        )}
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </span>
  );
}

/**
 * Selectable and/or removable semantic pill chip with `Delete`/`Backspace` keyboard
 * removal, WCAG 2.2 AA non-nested interactive controls, and mobile `>= 40px` touch sizing.
 */
export function Chip({
  children,
  selected = false,
  onSelectedChange,
  onClick,
  onRemove,
  removeLabel = "Remove",
  icon,
  variant = "default",
  size = "md",
  disabled = false,
  className,
}: ChipProps) {
  const hasToggle = onSelectedChange !== undefined;
  const isSelectable = hasToggle || onClick !== undefined;

  const handlePrimaryClick: React.MouseEventHandler<HTMLButtonElement> = (event) => {
    if (disabled) return;
    onSelectedChange?.(!selected);
    onClick?.(event);
  };

  if (onRemove) {
    return (
      <RemovableChip
        icon={icon}
        selected={selected}
        isSelectable={isSelectable}
        hasToggle={hasToggle}
        disabled={disabled}
        variant={variant}
        size={size}
        removeLabel={removeLabel}
        className={className}
        onPrimaryClick={handlePrimaryClick}
        onRemove={onRemove}
      >
        {children}
      </RemovableChip>
    );
  }

  if (!isSelectable) {
    return (
      <span
        data-slot="chip"
        data-selected={selected ? "true" : "false"}
        className={cn(chipVariants({ variant, size, selected }), disabled && "opacity-50", className)}
      >
        <ChipContent icon={icon}>{children}</ChipContent>
      </span>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={hasToggle ? selected : undefined}
      data-slot="chip"
      data-selected={selected ? "true" : "false"}
      onClick={handlePrimaryClick}
      className={cn(chipVariants({ variant, size, selected }), "cursor-pointer", className)}
    >
      <ChipContent icon={icon}>{children}</ChipContent>
    </button>
  );
}

function hasRenderableLegendNode(node: React.ReactNode): boolean {
  if (node === null || node === undefined || typeof node === "boolean") return false;
  return typeof node !== "string" || node.trim().length > 0;
}

function isLegendElement(node: React.ReactNode): boolean {
  return React.isValidElement(node) && node.type === "legend";
}

function resolveChipGroupLegend(
  legend: React.ReactNode,
  legendNode: React.ReactNode,
  srLegend: string
): { content: React.ReactNode; hasNativeLegend: boolean } {
  const hasCustom = hasRenderableLegendNode(legendNode);
  const customIsLegend = hasCustom && isLegendElement(legendNode);
  const srEl = srLegend ? <legend className="sr-only">{srLegend}</legend> : null;

  if (hasCustom) {
    if (customIsLegend) return { content: legendNode, hasNativeLegend: true };
    return {
      content: srEl ? (
        <>
          {srEl}
          {legendNode}
        </>
      ) : (
        legendNode
      ),
      hasNativeLegend: Boolean(srEl),
    };
  }
  if (srEl) return { content: srEl, hasNativeLegend: true };
  if (!hasRenderableLegendNode(legend)) return { content: null, hasNativeLegend: false };
  if (isLegendElement(legend)) return { content: legend, hasNativeLegend: true };
  return {
    content: (
      <legend className="mb-2 text-sm font-medium text-foreground">
        {typeof legend === "string" ? legend.trim() : legend}
      </legend>
    ),
    hasNativeLegend: true,
  };
}

/**
 * Accessible `<fieldset>` container for grouping selectable or removable `Chip` controls
 * with automatic `React.useId()` description and validation alert wiring.
 */
export function ChipGroup({
  children,
  legend,
  legendNode,
  srOnlyLegend,
  description,
  error,
  ariaLabel,
  orientation = "horizontal",
  className,
}: ChipGroupProps) {
  const baseId = React.useId();
  const descriptionId = `${baseId}-description`;
  const errorId = `${baseId}-error`;
  const describedBy = [description ? descriptionId : undefined, error ? errorId : undefined]
    .filter(Boolean)
    .join(" ");
  const srLegend = srOnlyLegend?.trim() ?? "";
  const trimmedAriaLabel = ariaLabel?.trim() || undefined;
  const resolvedLegend = resolveChipGroupLegend(legend, legendNode, srLegend);

  return (
    <fieldset
      data-slot="chip-group"
      aria-label={!resolvedLegend.hasNativeLegend ? trimmedAriaLabel : undefined}
      aria-describedby={describedBy || undefined}
      aria-invalid={error ? true : undefined}
      className={cn("min-w-0 border-0 p-0 m-0", className)}
    >
      {resolvedLegend.content}

      <div
        className={cn(
          "flex gap-2",
          orientation === "vertical" ? "flex-col items-start" : "flex-wrap items-center"
        )}
      >
        {children}
      </div>

      {description ? (
        <p id={descriptionId} className="mt-1.5 text-xs text-muted-foreground">
          {description}
        </p>
      ) : null}

      {error ? (
        <p id={errorId} role="alert" className="mt-1.5 text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
