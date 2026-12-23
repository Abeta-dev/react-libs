"use client";

import * as React from "react";
import { AlertDialog as AlertDialogPrimitive } from "@base-ui/react/alert-dialog";

import { cn } from "../lib/utils";
import { buttonVariants } from "../forms/button-variants";
import { type AsChildRenderProps, resolveCloseButtonBinding, resolveOpenDivRender, resolveOpenTriggerRender } from "../internal/base-ui-compat";
import { type OverlayDismissCompatProps, OverlayDismissGuardsContext, useOverlayDismissRoot, useOverlayPopupCompat } from "../internal/base-ui-dismiss";

export interface AlertDialogProps {
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean, eventDetails?: AlertDialogPrimitive.Root.ChangeEventDetails) => void) | undefined;
  onOpenChangeComplete?: ((open: boolean) => void) | undefined;
  actionsRef?: React.RefObject<AlertDialogPrimitive.Root.Actions | null> | undefined;
  children?: React.ReactNode;
}

const AlertDialog = ({ onOpenChange, children, ...props }: AlertDialogProps) => {
  const { guardsRef, handleOpenChange } = useOverlayDismissRoot(onOpenChange);
  return (
    <OverlayDismissGuardsContext.Provider value={guardsRef}>
      <AlertDialogPrimitive.Root {...props} onOpenChange={handleOpenChange}>
        {children}
      </AlertDialogPrimitive.Root>
    </OverlayDismissGuardsContext.Provider>
  );
};
AlertDialog.displayName = "AlertDialog";

export interface AlertDialogTriggerProps
  extends Omit<React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Trigger>, "render">,
    AsChildRenderProps<Record<string, unknown>, AlertDialogPrimitive.Trigger.State> {}

const AlertDialogTrigger = React.forwardRef<HTMLButtonElement, AlertDialogTriggerProps>(
  ({ asChild, render, children, nativeButton, onClick, ...props }, ref) => {
    const resolved = resolveOpenTriggerRender({ asChild, render, children, nativeButton, onClick });
    return (
      <AlertDialogPrimitive.Trigger
        ref={ref}
        render={resolved.render as AlertDialogPrimitive.Trigger.Props["render"]}
        onClick={resolved.onClick as AlertDialogPrimitive.Trigger.Props["onClick"]}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        {...props}
      >
        {resolved.children}
      </AlertDialogPrimitive.Trigger>
    );
  }
);
AlertDialogTrigger.displayName = "AlertDialogTrigger";

export interface AlertDialogPortalProps
  extends React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Portal> {
  forceMount?: boolean | undefined;
}

const AlertDialogPortal = ({ forceMount, keepMounted, ...props }: AlertDialogPortalProps) => (
  <AlertDialogPrimitive.Portal
    {...props}
    {...((keepMounted ?? forceMount) !== undefined ? { keepMounted: keepMounted ?? forceMount } : {})}
  />
);
AlertDialogPortal.displayName = "AlertDialogPortal";

const AlertDialogOverlay = React.forwardRef<
  HTMLDivElement,
  Omit<React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Backdrop>, "render"> &
    AsChildRenderProps<Record<string, unknown>, AlertDialogPrimitive.Backdrop.State>
>(({ className, asChild, render, children, ...props }, ref) => {
  const resolved = resolveOpenDivRender({
    asChild,
    render,
    children,
    defaultProps: { "data-slot": "alert-dialog-overlay" },
  });
  return (
    <AlertDialogPrimitive.Backdrop
      ref={ref}
      render={resolved.render as AlertDialogPrimitive.Backdrop.Props["render"]}
      className={cn("fixed inset-0 z-50 bg-black/80", className)}
      {...props}
    >
      {resolved.children}
    </AlertDialogPrimitive.Backdrop>
  );
});
AlertDialogOverlay.displayName = "AlertDialogOverlay";

export interface AlertDialogContentProps
  extends Omit<React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Popup>, "render">,
    AsChildRenderProps<Record<string, unknown>, AlertDialogPrimitive.Popup.State>,
    OverlayDismissCompatProps {
  forceMount?: boolean | undefined;
}

const AlertDialogContent = React.forwardRef<HTMLDivElement, AlertDialogContentProps>(
  ({ className, forceMount, ...allProps }, ref) => {
    const { focusBridge, resolved, popupProps } = useOverlayPopupCompat(allProps, {
      "data-slot": "alert-dialog-content",
    });
    return (
      <AlertDialogPortal {...(forceMount !== undefined ? { forceMount } : {})}>
        <AlertDialogOverlay />
        <AlertDialogPrimitive.Popup
          ref={ref}
          render={resolved.render as AlertDialogPrimitive.Popup.Props["render"]}
          className={cn(
            "fixed left-[50%] top-[50%] z-50 grid w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background p-6 text-foreground shadow-lg sm:rounded-lg",
            className
          )}
          {...focusBridge}
          {...popupProps}
        >
          {resolved.children}
        </AlertDialogPrimitive.Popup>
      </AlertDialogPortal>
    );
  }
);
AlertDialogContent.displayName = "AlertDialogContent";

const AlertDialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn("flex flex-col space-y-2 text-center sm:text-left", className)}
    {...props}
  />
);
AlertDialogHeader.displayName = "AlertDialogHeader";

const AlertDialogFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn("flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2", className)}
    {...props}
  />
);
AlertDialogFooter.displayName = "AlertDialogFooter";

const AlertDialogTitle = React.forwardRef<
  HTMLHeadingElement,
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <AlertDialogPrimitive.Title
    ref={ref}
    className={cn("text-lg font-semibold", className)}
    {...props}
  />
));
AlertDialogTitle.displayName = "AlertDialogTitle";

const AlertDialogDescription = React.forwardRef<
  HTMLParagraphElement,
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <AlertDialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
AlertDialogDescription.displayName = "AlertDialogDescription";

export interface AlertDialogActionProps
  extends Omit<React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Close>, "render">,
    AsChildRenderProps<Record<string, unknown>, AlertDialogPrimitive.Close.State> {}

export type AlertDialogCancelProps = AlertDialogActionProps;

function renderAlertDialogCloseButton(
  baseClassName: string,
  { className, asChild, render, children, nativeButton, onClick, ...props }: AlertDialogActionProps,
  ref: React.ForwardedRef<HTMLButtonElement>
) {
  const { bindingProps, children: content } = resolveCloseButtonBinding({ asChild, render, children, nativeButton, onClick });
  return (
    <AlertDialogPrimitive.Close
      ref={ref}
      className={cn(baseClassName, className)}
      {...(bindingProps as Partial<AlertDialogPrimitive.Close.Props>)}
      {...props}
    >
      {content}
    </AlertDialogPrimitive.Close>
  );
}

const AlertDialogAction = React.forwardRef<HTMLButtonElement, AlertDialogActionProps>(
  (props, ref) => renderAlertDialogCloseButton(buttonVariants(), props, ref)
);
AlertDialogAction.displayName = "AlertDialogAction";

const AlertDialogCancel = React.forwardRef<HTMLButtonElement, AlertDialogCancelProps>(
  (props, ref) =>
    renderAlertDialogCloseButton(cn(buttonVariants({ variant: "outline" }), "mt-2 sm:mt-0"), props, ref)
);
AlertDialogCancel.displayName = "AlertDialogCancel";

export {
  AlertDialog,
  AlertDialogPortal,
  AlertDialogOverlay,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
};
