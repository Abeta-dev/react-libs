"use client";

import * as React from "react";
import { Drawer as DrawerPrimitive, type DialogProps as VaulDrawerProps } from "vaul";

import { cn } from "../lib/utils";

export type DrawerProps = VaulDrawerProps;

const Drawer = ({
  shouldScaleBackground = true,
  ...props
}: DrawerProps) => (
  <DrawerPrimitive.Root
    shouldScaleBackground={shouldScaleBackground}
    {...props}
  />
);
Drawer.displayName = "Drawer";

export interface DrawerTriggerProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  asChild?: boolean | undefined;
}

const DrawerTrigger = React.forwardRef<HTMLButtonElement, DrawerTriggerProps>(
  (props, ref) => <DrawerPrimitive.Trigger ref={ref} {...(props as Record<string, unknown>)} />
);
DrawerTrigger.displayName = "DrawerTrigger";

export interface DrawerPortalProps {
  children?: React.ReactNode;
  container?: HTMLElement | null | undefined;
  forceMount?: true | undefined;
}

const DrawerPortal = (props: DrawerPortalProps) => (
  <DrawerPrimitive.Portal {...(props as Record<string, unknown>)} />
);
DrawerPortal.displayName = "DrawerPortal";

export interface DrawerCloseProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  asChild?: boolean | undefined;
}

const DrawerClose = React.forwardRef<HTMLButtonElement, DrawerCloseProps>(
  (props, ref) => <DrawerPrimitive.Close ref={ref} {...(props as Record<string, unknown>)} />
);
DrawerClose.displayName = "DrawerClose";

export interface DrawerOverlayProps extends React.HTMLAttributes<HTMLDivElement> {
  asChild?: boolean | undefined;
  forceMount?: true | undefined;
}

const DrawerOverlay = React.forwardRef<HTMLDivElement, DrawerOverlayProps>(
  ({ className, ...props }, ref) => (
    <DrawerPrimitive.Overlay
      ref={ref}
      className={cn("fixed inset-0 z-50 bg-black/80", className)}
      {...(props as Record<string, unknown>)}
    />
  )
);
DrawerOverlay.displayName = "DrawerOverlay";

export interface DrawerContentProps extends React.HTMLAttributes<HTMLDivElement> {
  asChild?: boolean | undefined;
  forceMount?: true | undefined;
  onOpenAutoFocus?: ((event: Event) => void) | undefined;
  onCloseAutoFocus?: ((event: Event) => void) | undefined;
  onEscapeKeyDown?: ((event: KeyboardEvent) => void) | undefined;
  onPointerDownOutside?: ((event: Event) => void) | undefined;
  onInteractOutside?: ((event: Event) => void) | undefined;
}

const DrawerContent = React.forwardRef<HTMLDivElement, DrawerContentProps>(
  ({ className, children, ...props }, ref) => (
    <DrawerPortal>
      <DrawerOverlay />
      <DrawerPrimitive.Content
        ref={ref}
        aria-describedby={props["aria-describedby"] ?? undefined}
        className={cn(
          "fixed inset-x-0 bottom-0 z-50 mt-24 flex h-auto flex-col rounded-t-[12px] border bg-background",
          className
        )}
        {...(props as Record<string, unknown>)}
      >
        <div className="mx-auto mt-4 h-1.5 w-12 rounded-full bg-muted-foreground/30" />
        {children}
      </DrawerPrimitive.Content>
    </DrawerPortal>
  )
);
DrawerContent.displayName = "DrawerContent";

const DrawerHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn("grid gap-1.5 p-4 text-center sm:text-left", className)}
    {...props}
  />
);
DrawerHeader.displayName = "DrawerHeader";

const DrawerFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn("mt-auto flex flex-col gap-2 p-4", className)}
    {...props}
  />
);
DrawerFooter.displayName = "DrawerFooter";

export interface DrawerTitleProps extends React.HTMLAttributes<HTMLHeadingElement> {
  asChild?: boolean | undefined;
}

const DrawerTitle = React.forwardRef<HTMLHeadingElement, DrawerTitleProps>(
  ({ className, ...props }, ref) => (
    <DrawerPrimitive.Title
      ref={ref}
      className={cn("text-lg font-semibold leading-none tracking-tight", className)}
      {...(props as Record<string, unknown>)}
    />
  )
);
DrawerTitle.displayName = "DrawerTitle";

export interface DrawerDescriptionProps extends React.HTMLAttributes<HTMLParagraphElement> {
  asChild?: boolean | undefined;
}

const DrawerDescription = React.forwardRef<HTMLParagraphElement, DrawerDescriptionProps>(
  ({ className, ...props }, ref) => (
    <DrawerPrimitive.Description
      ref={ref}
      className={cn("text-sm text-muted-foreground", className)}
      {...(props as Record<string, unknown>)}
    />
  )
);
DrawerDescription.displayName = "DrawerDescription";

export {
  Drawer,
  DrawerPortal,
  DrawerOverlay,
  DrawerTrigger,
  DrawerClose,
  DrawerContent,
  DrawerHeader,
  DrawerFooter,
  DrawerTitle,
  DrawerDescription,
};
