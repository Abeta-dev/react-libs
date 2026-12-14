"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useFocusTrap } from "../hooks/use-focus-trap";
import { cn } from "../lib/utils";

export type ResponsiveDialogSize = "sm" | "md" | "lg" | "xl";

export interface ResponsiveDialogProps {
  /** Controlled open state. */
  open: boolean;
  /** Called when the user requests to close (Escape, close button, or backdrop click). */
  onOpenChange: (open: boolean) => void;
  /** Dialog heading rendered in the header and bound via `aria-labelledby`. */
  title?: React.ReactNode | undefined;
  /** Supporting description rendered under the title and bound via `aria-describedby`. */
  description?: React.ReactNode | undefined;
  /** Optional sticky footer (action buttons). Stacks vertically on mobile and aligns right on `sm:+`. */
  footer?: React.ReactNode | undefined;
  /** Primary scrollable dialog body. */
  children?: React.ReactNode | undefined;
  /** Desktop modal max-width preset (default: `'md'`). */
  size?: ResponsiveDialogSize | undefined;
  /** ARIA dialog role (default: `'dialog'`). */
  role?: "dialog" | "alertdialog" | undefined;
  /** Show the `>= 44px` close button in the top-right corner (default: `true`). */
  showCloseButton?: boolean | undefined;
  /** Accessible label for the close button (default: `'Close dialog'`). */
  closeLabel?: string | undefined;
  /** Close dialog when clicking the backdrop overlay (default: `true`). */
  closeOnBackdropClick?: boolean | undefined;
  /** Close dialog when pressing Escape (default: `true`). */
  closeOnEscape?: boolean | undefined;
  /** Mount into `document.body` via React portal when available (default: `true`). */
  portal?: boolean | undefined;
  /** Fallback accessible name when `title` is omitted. */
  ariaLabel?: string | undefined;
  /** Additional classes applied to the dialog surface container. */
  className?: string | undefined;
  /** Additional classes applied to the scrollable body wrapper. */
  contentClassName?: string | undefined;
}

function getDialogSizeClass(size: ResponsiveDialogSize): string {
  switch (size) {
    case "sm":
      return "sm:max-w-sm";
    case "lg":
      return "sm:max-w-2xl";
    case "xl":
      return "sm:max-w-4xl";
    case "md":
    default:
      return "sm:max-w-lg";
  }
}

interface ResponsiveDialogHeaderProps {
  title: React.ReactNode;
  description: React.ReactNode;
  titleId: string;
  descriptionId: string;
  showCloseButton: boolean;
  closeLabel: string;
  onClose: () => void;
}

function ResponsiveDialogHeader({
  title,
  description,
  titleId,
  descriptionId,
  showCloseButton,
  closeLabel,
  onClose,
}: ResponsiveDialogHeaderProps) {
  if (!title && !description && !showCloseButton) {
    return null;
  }

  return (
    <div className="flex items-start justify-between gap-3 border-b border-border px-5 pb-3.5 pt-4 sm:px-6 sm:pt-5">
      <div className="min-w-0 flex-1 space-y-1">
        {title ? (
          <h2
            id={titleId}
            className="text-base font-semibold leading-snug tracking-tight text-foreground sm:text-lg"
          >
            {title}
          </h2>
        ) : null}
        {description ? (
          <p id={descriptionId} className="text-sm text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>

      {showCloseButton ? (
        <button
          type="button"
          onClick={onClose}
          aria-label={closeLabel}
          className={cn(
            "-mr-2 -mt-1.5 inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg",
            "text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          )}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

let activeScrollLocks = 0;
let savedBodyOverflow: string | null = null;

function acquireBodyScrollLock(): () => void {
  if (typeof document === "undefined" || !document.body) {
    return () => {};
  }
  if (activeScrollLocks === 0) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  activeScrollLocks += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeScrollLocks = Math.max(0, activeScrollLocks - 1);
    if (activeScrollLocks === 0 && typeof document !== "undefined" && document.body) {
      document.body.style.overflow = savedBodyOverflow ?? "";
      savedBodyOverflow = null;
    }
  };
}

/**
 * Focus-trapped responsive modal that renders as a centered dialog on `sm:+` viewports
 * and a thumb-friendly bottom sheet on mobile (`< 640px`) viewports, with Escape handling,
 * ref-counted body scroll lock, semantic tokens, and a WCAG 2.2 `>= 44px` close button.
 */
export function ResponsiveDialog({
  open,
  onOpenChange,
  title,
  description,
  footer,
  children,
  size = "md",
  role = "dialog",
  showCloseButton = true,
  closeLabel = "Close dialog",
  closeOnBackdropClick = true,
  closeOnEscape = true,
  portal = true,
  ariaLabel,
  className,
  contentClassName,
}: ResponsiveDialogProps) {
  const dialogRef = React.useRef<HTMLDivElement>(null);
  const titleId = React.useId();
  const descriptionId = React.useId();
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  const handleClose = React.useCallback(() => {
    onOpenChange(false);
  }, [onOpenChange]);

  useFocusTrap(dialogRef, open, closeOnEscape ? handleClose : undefined);

  React.useEffect(() => {
    if (!open) {
      return;
    }
    return acquireBodyScrollLock();
  }, [open]);

  if (!open) {
    return null;
  }

  const dialogTree = (
    <div
      data-slot="responsive-dialog-wrapper"
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
    >
      <div
        role="presentation"
        aria-hidden="true"
        data-testid="responsive-dialog-backdrop"
        className="fixed inset-0 bg-black/60 backdrop-blur-[2px] transition-opacity dark:bg-black/75"
        onClick={closeOnBackdropClick ? handleClose : undefined}
      />

      <div
        ref={dialogRef}
        role={role}
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={!title ? (ariaLabel ?? "Dialog") : undefined}
        aria-describedby={description ? descriptionId : undefined}
        data-slot="responsive-dialog-surface"
        className={cn(
          "relative z-10 flex max-h-[90dvh] w-full flex-col overflow-hidden",
          "rounded-t-2xl border border-border bg-background text-foreground shadow-xl",
          "sm:max-h-[85dvh] sm:rounded-xl",
          getDialogSizeClass(size),
          className
        )}
      >
        <div
          aria-hidden="true"
          className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/30 sm:hidden"
        />

        <ResponsiveDialogHeader
          title={title}
          description={description}
          titleId={titleId}
          descriptionId={descriptionId}
          showCloseButton={showCloseButton}
          closeLabel={closeLabel}
          onClose={handleClose}
        />

        <div className={cn("flex-1 overflow-y-auto px-5 py-4 sm:px-6", contentClassName)}>
          {children}
        </div>

        {footer ? (
          <div className="flex flex-col-reverse gap-2 border-t border-border bg-muted/20 px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end sm:px-6 sm:pb-3.5">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );

  if (portal && mounted && typeof document !== "undefined" && document.body) {
    return createPortal(dialogTree, document.body);
  }

  return dialogTree;
}
