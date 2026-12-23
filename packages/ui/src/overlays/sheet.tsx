"use client";

import * as React from "react";
import { Dialog as SheetPrimitive } from "@base-ui/react/dialog";
import { cva, type VariantProps } from "class-variance-authority";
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

export interface SheetProps {
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean, eventDetails?: SheetPrimitive.Root.ChangeEventDetails) => void) | undefined;
  onOpenChangeComplete?: ((open: boolean) => void) | undefined;
  modal?: boolean | "trap-focus" | undefined;
  disablePointerDismissal?: boolean | undefined;
  children?: React.ReactNode;
}

const Sheet = ({ onOpenChange, ...props }: SheetProps) => {
  const handleOpenChange = React.useMemo(() => wrapBoolChange(onOpenChange), [onOpenChange]);
  return (
    <SheetPrimitive.Root
      {...props}
      {...(handleOpenChange !== undefined ? { onOpenChange: handleOpenChange } : {})}
    />
  );
};
Sheet.displayName = "Sheet";

export interface SheetTriggerProps
  extends Omit<React.ComponentPropsWithoutRef<typeof SheetPrimitive.Trigger>, "render">,
    AsChildRenderProps<Record<string, unknown>, SheetPrimitive.Trigger.State> {}

const SheetTrigger = React.forwardRef<HTMLButtonElement, SheetTriggerProps>(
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
      <SheetPrimitive.Trigger
        ref={ref}
        render={stateRender as SheetPrimitive.Trigger.Props["render"]}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        {...props}
      >
        {resolved.children}
      </SheetPrimitive.Trigger>
    );
  }
);
SheetTrigger.displayName = "SheetTrigger";

export interface SheetCloseProps
  extends Omit<React.ComponentPropsWithoutRef<typeof SheetPrimitive.Close>, "render">,
    AsChildRenderProps<Record<string, unknown>, SheetPrimitive.Close.State> {}

const SheetClose = React.forwardRef<HTMLButtonElement, SheetCloseProps>(
  ({ asChild, render, children, nativeButton, onClick, ...props }, ref) => {
    const resolved = resolveBaseUiRender({
      asChild,
      render,
      children,
      nativeButton,
      defaultNativeButton: true,
    });
    const handleClick: SheetPrimitive.Close.Props["onClick"] = onClick
      ? (event) => {
          onClick(event);
          preventBaseUiIfDefaultPrevented(event);
        }
      : undefined;
    return (
      <SheetPrimitive.Close
        ref={ref}
        {...(resolved.render !== undefined
          ? { render: resolved.render as SheetPrimitive.Close.Props["render"] }
          : {})}
        {...(resolved.nativeButton !== undefined ? { nativeButton: resolved.nativeButton } : {})}
        {...(handleClick !== undefined ? { onClick: handleClick } : {})}
        {...props}
      >
        {resolved.children}
      </SheetPrimitive.Close>
    );
  }
);
SheetClose.displayName = "SheetClose";

export interface SheetPortalProps
  extends React.ComponentPropsWithoutRef<typeof SheetPrimitive.Portal> {
  forceMount?: boolean | undefined;
}

const SheetPortal = ({ forceMount, keepMounted, ...props }: SheetPortalProps) => (
  <SheetPrimitive.Portal
    {...props}
    {...((keepMounted ?? forceMount) !== undefined ? { keepMounted: keepMounted ?? forceMount } : {})}
  />
);
SheetPortal.displayName = "SheetPortal";

const SheetOverlay = React.forwardRef<
  HTMLDivElement,
  Omit<React.ComponentPropsWithoutRef<typeof SheetPrimitive.Backdrop>, "render"> &
    AsChildRenderProps<Record<string, unknown>, SheetPrimitive.Backdrop.State>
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
    defaultProps: { "data-slot": "dialog-overlay" },
  });
  return (
    <SheetPrimitive.Backdrop
      ref={ref}
      render={stateRender as SheetPrimitive.Backdrop.Props["render"]}
      className={cn("fixed inset-0 z-50 bg-black/80", className)}
      {...props}
    >
      {resolved.children}
    </SheetPrimitive.Backdrop>
  );
});
SheetOverlay.displayName = "SheetOverlay";

const sheetVariants = cva(
  "fixed z-50 gap-4 bg-background text-foreground p-6 shadow-lg transition-transform ease-in-out data-[state=closed]:duration-300 data-[state=open]:duration-500",
  {
    variants: {
      side: {
        top: "inset-x-0 top-0 border-b",
        bottom: "inset-x-0 bottom-0 border-t",
        left: "inset-y-0 left-0 h-full w-3/4 border-r sm:max-w-sm",
        right: "inset-y-0 right-0 h-full w-3/4 border-l sm:max-w-sm",
      },
    },
    defaultVariants: {
      side: "right",
    },
  }
);

export interface SheetContentProps
  extends Omit<React.ComponentPropsWithoutRef<typeof SheetPrimitive.Popup>, "render">,
    VariantProps<typeof sheetVariants>,
    AsChildRenderProps<Record<string, unknown>, SheetPrimitive.Popup.State> {
  /** Localized accessible label for the built-in close button (default: `"Close"`). */
  closeLabel?: string | undefined;
  forceMount?: boolean | undefined;
}

const SheetContent = React.forwardRef<HTMLDivElement, SheetContentProps>(
  ({ side = "right", className, children, closeLabel = "Close", forceMount, asChild, render, ...props }, ref) => {
    const resolvedSide = side ?? "right";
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
      defaultProps: { "data-slot": "dialog-content", "data-side": resolvedSide },
    });
    return (
      <SheetPortal {...(forceMount !== undefined ? { forceMount } : {})}>
        <SheetOverlay />
        <SheetPrimitive.Popup
          ref={ref}
          render={stateRender as SheetPrimitive.Popup.Props["render"]}
          className={cn(sheetVariants({ side: resolvedSide }), className)}
          {...props}
        >
          {!asChild && (
            <SheetPrimitive.Close className="absolute right-2 top-2 sm:right-3 sm:top-3 inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 items-center justify-center rounded-md opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-secondary">
              <X className="h-4 w-4" aria-hidden="true" />
              <span className="sr-only">{closeLabel}</span>
            </SheetPrimitive.Close>
          )}
          {resolved.children}
        </SheetPrimitive.Popup>
      </SheetPortal>
    );
  }
);
SheetContent.displayName = "SheetContent";

const SheetHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn("flex flex-col space-y-2 text-center sm:text-left", className)}
    {...props}
  />
);
SheetHeader.displayName = "SheetHeader";

const SheetFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn("flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2", className)}
    {...props}
  />
);
SheetFooter.displayName = "SheetFooter";

const SheetTitle = React.forwardRef<
  HTMLHeadingElement,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Title>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Title
    ref={ref}
    className={cn("text-lg font-semibold text-foreground", className)}
    {...props}
  />
));
SheetTitle.displayName = "SheetTitle";

const SheetDescription = React.forwardRef<
  HTMLParagraphElement,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Description>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
SheetDescription.displayName = "SheetDescription";

export {
  Sheet,
  SheetPortal,
  SheetOverlay,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
};
