"use client";

import * as React from "react";
import { AlertDialog as AlertDialogPrimitive } from "@base-ui/react/alert-dialog";

import { cn } from "../lib/utils";
import { buttonVariants } from "../forms/button";
import {
  type AsChildRenderProps,
  createStateRender,
  openDataState,
  preventBaseUiIfDefaultPrevented,
  resolveBaseUiRender,
  wrapBoolChange,
} from "../internal/base-ui-compat";

export interface AlertDialogProps {
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean, eventDetails?: AlertDialogPrimitive.Root.ChangeEventDetails) => void) | undefined;
  onOpenChangeComplete?: ((open: boolean) => void) | undefined;
  actionsRef?: React.RefObject<AlertDialogPrimitive.Root.Actions | null> | undefined;
  children?: React.ReactNode;
}

const AlertDialog = ({ onOpenChange, ...props }: AlertDialogProps) => {
  const handleOpenChange = React.useMemo(() => wrapBoolChange(onOpenChange), [onOpenChange]);
  return (
    <AlertDialogPrimitive.Root
      {...props}
      {...(handleOpenChange !== undefined ? { onOpenChange: handleOpenChange } : {})}
    />
  );
};
AlertDialog.displayName = "AlertDialog";

export interface AlertDialogTriggerProps
  extends Omit<React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Trigger>, "render">,
    AsChildRenderProps<Record<string, unknown>, AlertDialogPrimitive.Trigger.State> {}

const AlertDialogTrigger = React.forwardRef<HTMLButtonElement, AlertDialogTriggerProps>(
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
      <AlertDialogPrimitive.Trigger
        ref={ref}
        render={stateRender as AlertDialogPrimitive.Trigger.Props["render"]}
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
    defaultProps: { "data-slot": "alert-dialog-overlay" },
  });
  return (
    <AlertDialogPrimitive.Backdrop
      ref={ref}
      render={stateRender as AlertDialogPrimitive.Backdrop.Props["render"]}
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
    AsChildRenderProps<Record<string, unknown>, AlertDialogPrimitive.Popup.State> {
  forceMount?: boolean | undefined;
}

const AlertDialogContent = React.forwardRef<HTMLDivElement, AlertDialogContentProps>(
  ({ className, forceMount, asChild, render, children, ...props }, ref) => {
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
      defaultProps: { "data-slot": "alert-dialog-content" },
    });
    return (
      <AlertDialogPortal {...(forceMount !== undefined ? { forceMount } : {})}>
        <AlertDialogOverlay />
        <AlertDialogPrimitive.Popup
          ref={ref}
          render={stateRender as AlertDialogPrimitive.Popup.Props["render"]}
          className={cn(
            "fixed left-[50%] top-[50%] z-50 grid w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background p-6 text-foreground shadow-lg sm:rounded-lg",
            className
          )}
          {...props}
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

const AlertDialogAction = React.forwardRef<HTMLButtonElement, AlertDialogActionProps>(
  ({ className, asChild, render, children, nativeButton, onClick, ...props }, ref) => {
    const resolved = resolveBaseUiRender({
      asChild,
      render,
      children,
      nativeButton,
      defaultNativeButton: true,
    });
    const handleClick: AlertDialogPrimitive.Close.Props["onClick"] = (event) => {
      onClick?.(event);
      preventBaseUiIfDefaultPrevented(event);
    };
    return (
      <AlertDialogPrimitive.Close
        ref={ref}
        className={cn(buttonVariants(), className)}
        onClick={handleClick}
        {...(resolved.render !== undefined
          ? { render: resolved.render as AlertDialogPrimitive.Close.Props["render"] }
          : {})}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        {...props}
      >
        {resolved.children}
      </AlertDialogPrimitive.Close>
    );
  }
);
AlertDialogAction.displayName = "AlertDialogAction";

export interface AlertDialogCancelProps
  extends Omit<React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Close>, "render">,
    AsChildRenderProps<Record<string, unknown>, AlertDialogPrimitive.Close.State> {}

const AlertDialogCancel = React.forwardRef<HTMLButtonElement, AlertDialogCancelProps>(
  ({ className, asChild, render, children, nativeButton, onClick, ...props }, ref) => {
    const resolved = resolveBaseUiRender({
      asChild,
      render,
      children,
      nativeButton,
      defaultNativeButton: true,
    });
    const handleClick: AlertDialogPrimitive.Close.Props["onClick"] = (event) => {
      onClick?.(event);
      preventBaseUiIfDefaultPrevented(event);
    };
    return (
      <AlertDialogPrimitive.Close
        ref={ref}
        className={cn(buttonVariants({ variant: "outline" }), "mt-2 sm:mt-0", className)}
        onClick={handleClick}
        {...(resolved.render !== undefined
          ? { render: resolved.render as AlertDialogPrimitive.Close.Props["render"] }
          : {})}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        {...props}
      >
        {resolved.children}
      </AlertDialogPrimitive.Close>
    );
  }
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
