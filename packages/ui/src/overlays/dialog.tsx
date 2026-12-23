"use client";

import * as React from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { X } from "lucide-react";

import { cn } from "../lib/utils";
import { type AsChildRenderProps, resolveCloseButtonBinding, resolveOpenDivRender, resolveOpenTriggerRender } from "../internal/base-ui-compat";
import { type OverlayDismissCompatProps, OverlayDismissGuardsContext, useOverlayDismissRoot, useOverlayPopupCompat } from "../internal/base-ui-dismiss";

export interface DialogProps {
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean, eventDetails?: DialogPrimitive.Root.ChangeEventDetails) => void) | undefined;
  onOpenChangeComplete?: ((open: boolean) => void) | undefined;
  modal?: boolean | "trap-focus" | undefined;
  disablePointerDismissal?: boolean | undefined;
  actionsRef?: React.RefObject<DialogPrimitive.Root.Actions | null> | undefined;
  children?: React.ReactNode;
}

const Dialog = ({ onOpenChange, children, ...props }: DialogProps) => {
  const { guardsRef, handleOpenChange } = useOverlayDismissRoot(onOpenChange);
  return (
    <OverlayDismissGuardsContext.Provider value={guardsRef}>
      <DialogPrimitive.Root {...props} onOpenChange={handleOpenChange}>
        {children}
      </DialogPrimitive.Root>
    </OverlayDismissGuardsContext.Provider>
  );
};
Dialog.displayName = "Dialog";

export interface DialogTriggerProps
  extends Omit<React.ComponentPropsWithoutRef<typeof DialogPrimitive.Trigger>, "render">,
    AsChildRenderProps<Record<string, unknown>, DialogPrimitive.Trigger.State> {}

const DialogTrigger = /*#__PURE__*/ Object.assign(
  /*#__PURE__*/ React.forwardRef<HTMLButtonElement, DialogTriggerProps>(
    ({ asChild, render, children, nativeButton, onClick, ...props }, ref) => {
      const resolved = resolveOpenTriggerRender({ asChild, render, children, nativeButton, onClick });
      return (
        <DialogPrimitive.Trigger
          ref={ref}
          render={resolved.render as DialogPrimitive.Trigger.Props["render"]}
          onClick={resolved.onClick as DialogPrimitive.Trigger.Props["onClick"]}
          {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
          {...props}
        >
          {resolved.children}
        </DialogPrimitive.Trigger>
      );
    }
  ),
  { displayName: "DialogTrigger" }
);

export interface DialogPortalProps
  extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Portal> {
  /** Radix-compatible alias for `keepMounted`. */
  forceMount?: boolean | undefined;
}

const DialogPortal = ({ forceMount, keepMounted, ...props }: DialogPortalProps) => (
  <DialogPrimitive.Portal
    {...props}
    {...((keepMounted ?? forceMount) !== undefined ? { keepMounted: keepMounted ?? forceMount } : {})}
  />
);
DialogPortal.displayName = "DialogPortal";

export interface DialogCloseProps
  extends Omit<React.ComponentPropsWithoutRef<typeof DialogPrimitive.Close>, "render">,
    AsChildRenderProps<Record<string, unknown>, DialogPrimitive.Close.State> {}

const DialogClose = /*#__PURE__*/ Object.assign(
  /*#__PURE__*/ React.forwardRef<HTMLButtonElement, DialogCloseProps>(
    ({ asChild, render, children, nativeButton, onClick, ...props }, ref) => {
      const { bindingProps, children: content } = resolveCloseButtonBinding({
        asChild,
        render,
        children,
        nativeButton,
        onClick,
      });
      return (
        <DialogPrimitive.Close
          ref={ref}
          {...(bindingProps as Partial<DialogPrimitive.Close.Props>)}
          {...props}
        >
          {content}
        </DialogPrimitive.Close>
      );
    }
  ),
  { displayName: "DialogClose" }
);

export interface DialogOverlayProps
  extends Omit<React.ComponentPropsWithoutRef<typeof DialogPrimitive.Backdrop>, "render">,
    AsChildRenderProps<Record<string, unknown>, DialogPrimitive.Backdrop.State> {
  /** Radix-compatible alias for keeping the overlay mounted. */
  forceMount?: boolean | undefined;
}

const DialogOverlay = React.forwardRef<HTMLDivElement, DialogOverlayProps>(
  ({ className, asChild, render, children, forceMount: _forceMount, ...props }, ref) => {
    const resolved = resolveOpenDivRender({
      asChild,
      render,
      children,
      defaultProps: { "data-slot": "dialog-overlay" },
    });
    return (
      <DialogPrimitive.Backdrop
        ref={ref}
        render={resolved.render as DialogPrimitive.Backdrop.Props["render"]}
        className={cn("fixed inset-0 z-50 bg-black/80", className)}
        {...props}
      >
        {resolved.children}
      </DialogPrimitive.Backdrop>
    );
  }
);
DialogOverlay.displayName = "DialogOverlay";

export interface DialogContentProps
  extends Omit<React.ComponentPropsWithoutRef<typeof DialogPrimitive.Popup>, "render">,
    AsChildRenderProps<Record<string, unknown>, DialogPrimitive.Popup.State>,
    OverlayDismissCompatProps {
  /** Localized accessible label for the built-in close button (default: `"Close"`). */
  closeLabel?: string | undefined;
  /** Radix-compatible alias for `keepMounted` on the dialog portal. */
  forceMount?: boolean | undefined;
}

const DialogContent = React.forwardRef<HTMLDivElement, DialogContentProps>(
  ({ className, closeLabel = "Close", forceMount, ...allProps }, ref) => {
    const { focusBridge, resolved, popupProps } = useOverlayPopupCompat(allProps, {
      "data-slot": "dialog-content",
    });
    return (
      <DialogPortal {...(forceMount !== undefined ? { forceMount } : {})}>
        <DialogOverlay />
        <DialogPrimitive.Popup
          ref={ref}
          render={resolved.render as DialogPrimitive.Popup.Props["render"]}
          className={cn(
            "fixed left-1/2 top-1/2 z-50 grid w-full max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 border bg-background p-6 shadow-lg sm:rounded-lg",
            className
          )}
          {...focusBridge}
          {...popupProps}
        >
          {allProps.asChild ? (
            resolved.children
          ) : (
            <>
              {resolved.children}
              <DialogPrimitive.Close className="absolute right-2 top-2 sm:right-3 sm:top-3 inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 items-center justify-center rounded-md opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-abeta-accent-hover data-[state=open]:text-abeta-accent-hover-foreground">
                <X className="h-4 w-4" aria-hidden="true" />
                <span className="sr-only">{closeLabel}</span>
              </DialogPrimitive.Close>
            </>
          )}
        </DialogPrimitive.Popup>
      </DialogPortal>
    );
  }
);
DialogContent.displayName = "DialogContent";

const DialogHeader = /*#__PURE__*/ Object.assign(
  ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
    <div
      className={cn("flex flex-col space-y-1.5 text-center sm:text-left", className)}
      {...props}
    />
  ),
  { displayName: "DialogHeader" }
);

const DialogFooter = /*#__PURE__*/ Object.assign(
  ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
    <div
      className={cn("flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2", className)}
      {...props}
    />
  ),
  { displayName: "DialogFooter" }
);

const DialogTitle = React.forwardRef<
  HTMLHeadingElement,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-lg font-semibold leading-none tracking-tight", className)}
    {...props}
  />
));
DialogTitle.displayName = "DialogTitle";

const DialogDescription = React.forwardRef<
  HTMLParagraphElement,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
DialogDescription.displayName = "DialogDescription";

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
