"use client";

import * as React from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { X } from "lucide-react";

import { cn } from "../lib/utils";
import {
  type AsChildRenderProps,
  createStateRender,
  openDataState,
  preventBaseUiIfDefaultPrevented,
  resolveBaseUiRender,
  wrapBoolChange,
} from "../internal/base-ui-compat";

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

const Dialog = ({ onOpenChange, ...props }: DialogProps) => {
  const handleOpenChange = React.useMemo(() => wrapBoolChange(onOpenChange), [onOpenChange]);
  return (
    <DialogPrimitive.Root
      {...props}
      {...(handleOpenChange !== undefined ? { onOpenChange: handleOpenChange } : {})}
    />
  );
};
Dialog.displayName = "Dialog";

export interface DialogTriggerProps
  extends Omit<React.ComponentPropsWithoutRef<typeof DialogPrimitive.Trigger>, "render">,
    AsChildRenderProps<Record<string, unknown>, DialogPrimitive.Trigger.State> {}

const DialogTrigger = React.forwardRef<HTMLButtonElement, DialogTriggerProps>(
  ({ asChild, render, children, nativeButton, ...props }, ref) => {
    const resolved = resolveBaseUiRender({
      asChild,
      render,
      children,
      nativeButton,
      defaultNativeButton: true,
    });
    const stateRender = createStateRender({
      defaultTag: "button",
      render: resolved.render,
      getDataState: openDataState,
    });
    return (
      <DialogPrimitive.Trigger
        ref={ref}
        render={stateRender as DialogPrimitive.Trigger.Props["render"]}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        {...props}
      >
        {resolved.children}
      </DialogPrimitive.Trigger>
    );
  }
);
DialogTrigger.displayName = "DialogTrigger";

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

const DialogClose = React.forwardRef<HTMLButtonElement, DialogCloseProps>(
  ({ asChild, render, children, nativeButton, onClick, ...props }, ref) => {
    const resolved = resolveBaseUiRender({
      asChild,
      render,
      children,
      nativeButton,
      defaultNativeButton: true,
    });
    const handleClick: DialogPrimitive.Close.Props["onClick"] = onClick
      ? (event) => {
          onClick(event);
          preventBaseUiIfDefaultPrevented(event);
        }
      : undefined;
    return (
      <DialogPrimitive.Close
        ref={ref}
        {...(resolved.render !== undefined
          ? { render: resolved.render as DialogPrimitive.Close.Props["render"] }
          : {})}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        {...(handleClick !== undefined ? { onClick: handleClick } : {})}
        {...props}
      >
        {resolved.children}
      </DialogPrimitive.Close>
    );
  }
);
DialogClose.displayName = "DialogClose";

export interface DialogOverlayProps
  extends Omit<React.ComponentPropsWithoutRef<typeof DialogPrimitive.Backdrop>, "render">,
    AsChildRenderProps<Record<string, unknown>, DialogPrimitive.Backdrop.State> {
  /** Radix-compatible alias for keeping the overlay mounted. */
  forceMount?: boolean | undefined;
}

const DialogOverlay = React.forwardRef<HTMLDivElement, DialogOverlayProps>(
  ({ className, asChild, render, children, forceMount: _forceMount, ...props }, ref) => {
    const resolved = resolveBaseUiRender({
      asChild,
      render,
      children,
      defaultNativeButton: false,
    });
    const stateRender = createStateRender({
      defaultTag: "div",
      render: resolved.render,
      getDataState: openDataState,
      defaultProps: { "data-slot": "dialog-overlay" },
    });
    return (
      <DialogPrimitive.Backdrop
        ref={ref}
        render={stateRender as DialogPrimitive.Backdrop.Props["render"]}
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
    AsChildRenderProps<Record<string, unknown>, DialogPrimitive.Popup.State> {
  /** Localized accessible label for the built-in close button (default: `"Close"`). */
  closeLabel?: string | undefined;
  /** Radix-compatible alias for `keepMounted` on the dialog portal. */
  forceMount?: boolean | undefined;
}

const DialogContent = React.forwardRef<HTMLDivElement, DialogContentProps>(
  (
    {
      className,
      children,
      closeLabel = "Close",
      forceMount,
      asChild,
      render,
      ...props
    },
    ref
  ) => {
    const resolved = resolveBaseUiRender({
      asChild,
      render,
      children,
      defaultNativeButton: false,
    });
    const stateRender = createStateRender({
      defaultTag: "div",
      render: resolved.render,
      getDataState: openDataState,
      defaultProps: { "data-slot": "dialog-content" },
    });
    return (
      <DialogPortal {...(forceMount !== undefined ? { forceMount } : {})}>
        <DialogOverlay />
        <DialogPrimitive.Popup
          ref={ref}
          render={stateRender as DialogPrimitive.Popup.Props["render"]}
          className={cn(
            "fixed left-1/2 top-1/2 z-50 grid w-full max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 border bg-background p-6 shadow-lg sm:rounded-lg",
            className
          )}
          {...props}
        >
          {resolved.children}
          {!asChild && (
            <DialogPrimitive.Close className="absolute right-2 top-2 sm:right-3 sm:top-3 inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 items-center justify-center rounded-md opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-abeta-accent-hover data-[state=open]:text-abeta-accent-hover-foreground">
              <X className="h-4 w-4" aria-hidden="true" />
              <span className="sr-only">{closeLabel}</span>
            </DialogPrimitive.Close>
          )}
        </DialogPrimitive.Popup>
      </DialogPortal>
    );
  }
);
DialogContent.displayName = "DialogContent";

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn("flex flex-col space-y-1.5 text-center sm:text-left", className)}
    {...props}
  />
);
DialogHeader.displayName = "DialogHeader";

const DialogFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn("flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2", className)}
    {...props}
  />
);
DialogFooter.displayName = "DialogFooter";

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
