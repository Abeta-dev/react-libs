"use client";

import * as React from "react";
import { Info } from "lucide-react";
import { cn } from "../lib/utils";

export type InfoTipPlacement = "top" | "bottom" | "left" | "right";

export interface InfoTipProps {
  /** Tooltip / popover content displayed on hover, keyboard focus, or tap. */
  content: React.ReactNode;
  /** Accessible label for the trigger button (default: `"More information"`). */
  ariaLabel?: string | undefined;
  /** Popover placement relative to the trigger button (default: `"top"`). */
  placement?: InfoTipPlacement | undefined;
  /** Optional custom icon or element rendered inside the trigger button. */
  trigger?: React.ReactNode | undefined;
  /** Controlled open state. */
  open?: boolean | undefined;
  /** Uncontrolled initial open state (default: `false`). */
  defaultOpen?: boolean | undefined;
  /** Callback fired when visibility changes. */
  onOpenChange?: ((open: boolean) => void) | undefined;
  /** Additional class names on the inline wrapper. */
  className?: string | undefined;
  /** Additional class names on the trigger button. */
  triggerClassName?: string | undefined;
  /** Additional class names on the floating content surface. */
  contentClassName?: string | undefined;
  /** Optional deterministic id for the floating content element. */
  id?: string | undefined;
}

const PLACEMENT_CLASSES: Record<InfoTipPlacement, string> = {
  top: "bottom-full left-1/2 -translate-x-1/2 mb-2",
  bottom: "top-full left-1/2 -translate-x-1/2 mt-2",
  left: "right-full top-1/2 -translate-y-1/2 mr-2",
  right: "left-full top-1/2 -translate-y-1/2 ml-2",
};

function getPlacementClass(placement: InfoTipPlacement): string {
  switch (placement) {
    case "bottom":
      return PLACEMENT_CLASSES.bottom;
    case "left":
      return PLACEMENT_CLASSES.left;
    case "right":
      return PLACEMENT_CLASSES.right;
    default:
      return PLACEMENT_CLASSES.top;
  }
}

function useInfoTipDismiss(
  isOpen: boolean,
  wrapperRef: React.RefObject<HTMLSpanElement | null>,
  buttonRef: React.RefObject<HTMLButtonElement | null>,
  suppressNextFocusRef: React.RefObject<boolean>,
  onClose: () => void
): void {
  React.useEffect(() => {
    if (!isOpen || typeof document === "undefined") {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        const btn = buttonRef.current;
        if (btn && document.activeElement !== btn) {
          suppressNextFocusRef.current = true;
          btn.focus();
        }
      }
    };
    const onPointerDown = (event: PointerEvent | MouseEvent) => {
      const target = event.target as Node | null;
      if (wrapperRef.current && target && !wrapperRef.current.contains(target)) {
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [buttonRef, isOpen, onClose, suppressNextFocusRef, wrapperRef]);
}

/**
 * Accessible hover, keyboard-focus, and mobile-tap information tooltip/popover.
 *
 * Designed to work reliably on tap-only touchscreens (with a `>= 44px` mobile tap
 * target via `min-h-11 min-w-11 sm:min-h-8 sm:min-w-8`), desktop hover, and keyboard
 * focus without requiring a portal runtime. Dismisses cleanly on `Escape` or outside
 * pointer interaction.
 */
export function InfoTip({
  content,
  ariaLabel = "More information",
  placement = "top",
  trigger,
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  className,
  triggerClassName,
  contentClassName,
  id,
}: InfoTipProps) {
  const generatedId = React.useId();
  const tipId = id ?? generatedId;
  const isControlled = controlledOpen !== undefined;

  const [uncontrolledOpen, setUncontrolledOpen] = React.useState<boolean>(defaultOpen);
  const [pinned, setPinned] = React.useState<boolean>(false);
  const wrapperRef = React.useRef<HTMLSpanElement>(null);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const suppressNextFocusRef = React.useRef<boolean>(false);

  const isOpen = isControlled ? controlledOpen : uncontrolledOpen;
  const lastNotifiedOpenRef = React.useRef<boolean>(isOpen);

  React.useEffect(() => {
    lastNotifiedOpenRef.current = isOpen;
  }, [isOpen]);

  const setOpenState = React.useCallback(
    (next: boolean, nextPinned?: boolean) => {
      if (nextPinned !== undefined) setPinned(nextPinned);
      else if (!next) setPinned(false);
      if (next === isOpen || next === lastNotifiedOpenRef.current) return;
      lastNotifiedOpenRef.current = next;
      if (!isControlled) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [isControlled, isOpen, onOpenChange]
  );

  const closeTip = React.useCallback(() => setOpenState(false, false), [setOpenState]);
  useInfoTipDismiss(isOpen, wrapperRef, buttonRef, suppressNextFocusRef, closeTip);

  const handleBlur = (event: React.FocusEvent<HTMLSpanElement>) => {
    const nextTarget = event.relatedTarget as Node | null;
    if (!nextTarget || !wrapperRef.current?.contains(nextTarget)) {
      closeTip();
    }
  };

  return (
    <span
      ref={wrapperRef}
      data-slot="info-tip"
      onMouseEnter={() => {
        if (!pinned) setOpenState(true);
      }}
      onMouseLeave={() => {
        if (!pinned) setOpenState(false);
      }}
      onBlur={handleBlur}
      className={cn("relative inline-flex items-center align-middle", className)}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label={ariaLabel}
        aria-describedby={isOpen ? tipId : undefined}
        onFocus={() => {
          if (suppressNextFocusRef.current) {
            suppressNextFocusRef.current = false;
            return;
          }
          setOpenState(true);
        }}
        onClick={() => (isOpen && pinned ? closeTip() : setOpenState(true, true))}
        className={cn(
          "inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
          triggerClassName
        )}
      >
        {trigger ?? <Info className="h-4 w-4" aria-hidden="true" />}
      </button>

      {isOpen ? (
        <span
          id={tipId}
          role="tooltip"
          data-slot="info-tip-content"
          data-placement={placement}
          className={cn(
            "absolute z-50 block w-max max-w-64 rounded-md border border-border bg-popover px-3 py-2 text-left text-xs leading-relaxed text-popover-foreground shadow-md",
            getPlacementClass(placement),
            contentClassName
          )}
        >
          {content}
        </span>
      ) : null}
    </span>
  );
}
