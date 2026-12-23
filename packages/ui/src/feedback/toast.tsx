"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";

import { cn } from "../lib/utils";
import { Slot, useComposedRef } from "../internal/slot";

type SwipeDirection = "right" | "left" | "up" | "down";

interface ToastProviderContextValue {
  duration: number;
  label: string;
  swipeDirection: SwipeDirection;
  swipeThreshold: number;
  viewport: HTMLOListElement | null;
  setViewport: (el: HTMLOListElement | null) => void;
}

const DEFAULT_PROVIDER_CONTEXT: ToastProviderContextValue = {
  duration: 5000,
  label: "Notification",
  swipeDirection: "right",
  swipeThreshold: 50,
  viewport: null,
  setViewport: () => {},
};

const ToastProviderContext = React.createContext<ToastProviderContextValue>(
  DEFAULT_PROVIDER_CONTEXT
);

interface ToastItemContextValue {
  close: () => void;
}

const ToastItemContext = React.createContext<ToastItemContextValue | null>(null);

export interface ToastProviderProps {
  children?: React.ReactNode;
  /** Default auto-dismiss duration in milliseconds (default: `5000`). Set `0` or `Infinity` to disable. */
  duration?: number | undefined;
  /** Accessible label for the toast region (default: `"Notifications"`). */
  label?: string | undefined;
  /** Swipe direction to dismiss (default: `"right"`). */
  swipeDirection?: SwipeDirection | undefined;
  /** Swipe threshold in pixels (default: `50`). */
  swipeThreshold?: number | undefined;
}

const ToastProvider = ({
  children,
  duration = 5000,
  label = "Notifications",
  swipeDirection = "right",
  swipeThreshold = 50,
}: ToastProviderProps) => {
  const [viewport, setViewport] = React.useState<HTMLOListElement | null>(null);
  const value = React.useMemo<ToastProviderContextValue>(
    () => ({
      duration,
      label,
      swipeDirection,
      swipeThreshold,
      viewport,
      setViewport,
    }),
    [duration, label, swipeDirection, swipeThreshold, viewport]
  );

  return (
    <ToastProviderContext.Provider value={value}>
      {children}
    </ToastProviderContext.Provider>
  );
};
ToastProvider.displayName = "ToastProvider";

export interface ToastViewportProps extends React.OlHTMLAttributes<HTMLOListElement> {
  hotkey?: string[] | undefined;
  label?: string | undefined;
  asChild?: boolean | undefined;
}

const ToastViewport = React.forwardRef<HTMLOListElement, ToastViewportProps>(
  ({ className, label, hotkey: _hotkey, asChild = false, ...props }, forwardedRef) => {
    const ctx = React.useContext(ToastProviderContext);
    const registerViewport = React.useCallback(
      (node: HTMLOListElement | null) => {
        ctx.setViewport(node);
      },
      [ctx]
    );
    const composedRef = useComposedRef(forwardedRef, registerViewport);
    const Comp = asChild ? Slot : "ol";

    return (
      <div role="region" aria-label={label ?? ctx.label} tabIndex={-1}>
        <Comp
          ref={composedRef as React.Ref<HTMLOListElement>}
          tabIndex={-1}
          className={cn(
            "fixed top-0 z-[100] flex max-h-screen w-full flex-col-reverse p-4 sm:bottom-0 sm:right-0 sm:top-auto sm:flex-col md:max-w-[420px]",
            className
          )}
          {...props}
        />
      </div>
    );
  }
);
ToastViewport.displayName = "ToastViewport";

const toastVariants = cva(
  "group pointer-events-auto relative flex w-full items-center justify-between overflow-hidden rounded-lg border shadow-lg transition-all data-[swipe=cancel]:translate-x-0 data-[swipe=end]:translate-x-[var(--abeta-toast-swipe-end-x,100%)] data-[swipe=move]:translate-x-[var(--abeta-toast-swipe-move-x,0px)] data-[swipe=move]:transition-none",
  {
    variants: {
      variant: {
        default: "border border-border bg-card text-card-foreground px-4 py-3 pr-10",
        destructive:
          "destructive group border-destructive bg-destructive text-destructive-foreground px-4 py-3 pr-10",
        success: "success group border-success bg-success text-success-foreground px-4 py-3 pr-10",
        warning: "warning group border-warning bg-warning text-warning-foreground px-4 py-3 pr-10",
        info: "info group border-info bg-info text-info-foreground px-4 py-3 pr-10",
      },
    },
    defaultVariants: { variant: "default" },
  }
);

export interface ToastProps
  extends Omit<React.LiHTMLAttributes<HTMLLIElement>, "title">,
    VariantProps<typeof toastVariants> {
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  forceMount?: true | undefined;
  type?: "foreground" | "background" | undefined;
  duration?: number | undefined;
  onEscapeKeyDown?: ((event: KeyboardEvent) => void) | undefined;
  onPause?: (() => void) | undefined;
  onResume?: (() => void) | undefined;
  asChild?: boolean | undefined;
}

const Toast = React.forwardRef<HTMLLIElement, ToastProps>(
  (
    {
      className,
      style,
      variant,
      open: openProp,
      defaultOpen = true,
      onOpenChange,
      forceMount,
      type = "foreground",
      duration: durationProp,
      onEscapeKeyDown,
      onPause,
      onResume,
      asChild = false,
      onKeyDown,
      onPointerEnter,
      onPointerLeave,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onFocus,
      onBlur,
      children,
      ...props
    },
    forwardedRef
  ) => {
    const providerCtx = React.useContext(ToastProviderContext);
    const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);
    const isControlled = openProp !== undefined;
    const isOpen = isControlled ? openProp : uncontrolledOpen;

    const effectiveDuration = durationProp ?? providerCtx.duration;
    const remainingRef = React.useRef<number>(effectiveDuration);
    const timerStartRef = React.useRef<number>(0);
    const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const pausedRef = React.useRef(false);

    const swipeStartRef = React.useRef<{ x: number; y: number } | null>(null);
    const [swipeState, setSwipeState] = React.useState<"start" | "move" | "cancel" | "end" | undefined>(undefined);
    const [swipeOffset, setSwipeOffset] = React.useState<number>(0);

    const setOpen = React.useCallback(
      (nextOpen: boolean) => {
        if (!isControlled) {
          setUncontrolledOpen(nextOpen);
        }
        onOpenChange?.(nextOpen);
      },
      [isControlled, onOpenChange]
    );

    const close = React.useCallback(() => setOpen(false), [setOpen]);

    const clearTimer = React.useCallback(() => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    }, []);

    const startTimer = React.useCallback(
      (ms: number) => {
        clearTimer();
        if (!Number.isFinite(ms) || ms <= 0) return;
        timerStartRef.current = Date.now();
        timerRef.current = setTimeout(() => {
          close();
        }, ms);
      },
      [clearTimer, close]
    );

    React.useEffect(() => {
      remainingRef.current = effectiveDuration;
      if (isOpen && !pausedRef.current) {
        startTimer(effectiveDuration);
      }
      return clearTimer;
    }, [isOpen, effectiveDuration, startTimer, clearTimer]);

    const pauseTimer = React.useCallback(() => {
      if (pausedRef.current) return;
      pausedRef.current = true;
      if (timerRef.current !== null) {
        const elapsed = Date.now() - timerStartRef.current;
        remainingRef.current = Math.max(0, remainingRef.current - elapsed);
        clearTimer();
      }
      onPause?.();
    }, [clearTimer, onPause]);

    const resumeTimer = React.useCallback(() => {
      if (!pausedRef.current) return;
      pausedRef.current = false;
      if (isOpen && remainingRef.current > 0 && Number.isFinite(remainingRef.current)) {
        startTimer(remainingRef.current);
      }
      onResume?.();
    }, [isOpen, onResume, startTimer]);

    const itemCtx = React.useMemo<ToastItemContextValue>(() => ({ close }), [close]);

    if (!isOpen && !forceMount) {
      return null;
    }

    const handleKeyDown: React.KeyboardEventHandler<HTMLLIElement> = (event) => {
      onKeyDown?.(event);
      if (event.key === "Escape") {
        onEscapeKeyDown?.(event.nativeEvent);
        if (!event.defaultPrevented && !event.nativeEvent.defaultPrevented) {
          close();
        }
      }
    };

    const handlePointerDown: React.PointerEventHandler<HTMLLIElement> = (event) => {
      onPointerDown?.(event);
      if (event.button !== 0) return;
      swipeStartRef.current = { x: event.clientX, y: event.clientY };
      setSwipeState("start");
    };

    const handlePointerMove: React.PointerEventHandler<HTMLLIElement> = (event) => {
      onPointerMove?.(event);
      if (!swipeStartRef.current) return;
      const dx = event.clientX - swipeStartRef.current.x;
      const dy = event.clientY - swipeStartRef.current.y;
      const delta = computeSwipeDelta(providerCtx.swipeDirection, dx, dy);
      if (Math.abs(delta) > 0) {
        setSwipeState("move");
        setSwipeOffset(delta);
      }
    };

    const handlePointerUp: React.PointerEventHandler<HTMLLIElement> = (event) => {
      onPointerUp?.(event);
      if (!swipeStartRef.current) return;
      swipeStartRef.current = null;
      if (Math.abs(swipeOffset) >= providerCtx.swipeThreshold) {
        setSwipeState("end");
        close();
      } else {
        setSwipeState("cancel");
        setSwipeOffset(0);
      }
    };

    const Comp = asChild ? Slot : "li";
    const mergedStyle: React.CSSProperties = {
      ...style,
      ...(swipeState === "move"
        ? ({ "--abeta-toast-swipe-move-x": `${swipeOffset}px` } as React.CSSProperties)
        : {}),
    };

    const ariaLive =
      type === "background" || variant !== "destructive" ? "polite" : "assertive";

    const toastNode = (
      <ToastItemContext.Provider value={itemCtx}>
        <Comp
          ref={forwardedRef}
          tabIndex={0}
          data-state={isOpen ? "open" : "closed"}
          {...(swipeState !== undefined ? { "data-swipe": swipeState } : {})}
          data-swipe-direction={providerCtx.swipeDirection}
          className={cn(toastVariants({ variant }), className)}
          style={mergedStyle}
          onKeyDown={handleKeyDown}
          onPointerEnter={(event) => {
            onPointerEnter?.(event);
            pauseTimer();
          }}
          onPointerLeave={(event) => {
            onPointerLeave?.(event);
            resumeTimer();
          }}
          onFocus={(event) => {
            onFocus?.(event);
            pauseTimer();
          }}
          onBlur={(event) => {
            onBlur?.(event);
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              resumeTimer();
            }
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          {...props}
        >
          <div
            role={variant === "destructive" ? "alert" : "status"}
            aria-live={ariaLive}
            aria-atomic="true"
            className="flex w-full items-center justify-between gap-2"
          >
            {children}
          </div>
        </Comp>
      </ToastItemContext.Provider>
    );

    if (providerCtx.viewport) {
      return createPortal(toastNode, providerCtx.viewport);
    }

    return toastNode;
  }
);
Toast.displayName = "Toast";

export interface ToastActionProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Short accessible description of the action for assistive tech hints. */
  altText: string;
  asChild?: boolean | undefined;
}

function computeSwipeDelta(direction: SwipeDirection, dx: number, dy: number): number {
  switch (direction) {
    case "right":
      return Math.max(0, dx);
    case "left":
      return Math.min(0, dx);
    case "down":
      return Math.max(0, dy);
    case "up":
      return Math.min(0, dy);
  }
}

function createToastDismissClickHandler(
  onClick: React.MouseEventHandler<HTMLButtonElement> | undefined,
  itemCtx: ToastItemContextValue | null
): React.MouseEventHandler<HTMLButtonElement> {
  return (event) => {
    onClick?.(event);
    if (!event.defaultPrevented) {
      itemCtx?.close();
    }
  };
}

const ToastAction = React.forwardRef<HTMLButtonElement, ToastActionProps>(
  ({ className, altText: _altText, asChild = false, onClick, type = "button", ...props }, ref) => {
    const itemCtx = React.useContext(ToastItemContext);
    const Comp = asChild ? Slot : "button";
    const handleClick = createToastDismissClickHandler(onClick, itemCtx);
    return (
      <Comp
        ref={ref}
        {...(!asChild ? { type } : {})}
        onClick={handleClick}
        className={cn(
          "inline-flex h-8 shrink-0 items-center justify-center rounded-md border bg-transparent px-3 text-sm font-medium ring-offset-background transition-colors hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 group-[.destructive]:border-muted/40 group-[.destructive]:hover:border-destructive/30 group-[.destructive]:hover:bg-destructive group-[.destructive]:hover:text-destructive-foreground group-[.destructive]:focus:ring-destructive",
          className
        )}
        {...props}
      />
    );
  }
);
ToastAction.displayName = "ToastAction";

export interface ToastCloseProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Localized accessible label for the close button (default: `"Close"`). */
  closeLabel?: string | undefined;
  asChild?: boolean | undefined;
}

const ToastClose = React.forwardRef<HTMLButtonElement, ToastCloseProps>(
  (
    {
      className,
      closeLabel = "Close",
      "aria-label": ariaLabel,
      asChild = false,
      onClick,
      type = "button",
      children,
      ...props
    },
    ref
  ) => {
    const itemCtx = React.useContext(ToastItemContext);
    const Comp = asChild ? Slot : "button";
    const handleClick = createToastDismissClickHandler(onClick, itemCtx);
    return (
      <Comp
        {...props}
        ref={ref}
        {...(!asChild ? { type } : {})}
        onClick={handleClick}
        className={cn(
          "absolute right-1 top-1 sm:right-2 sm:top-2 inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 items-center justify-center rounded-md p-1 text-current/70 opacity-70 transition-opacity hover:text-current hover:opacity-100 focus:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 group-hover:opacity-100",
          className
        )}
        toast-close=""
        aria-label={ariaLabel ?? closeLabel}
      >
        {children ?? <X className="h-4 w-4" aria-hidden="true" />}
      </Comp>
    );
  }
);
ToastClose.displayName = "ToastClose";

const ToastTitle = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn("text-sm font-semibold", className)} {...props} />
  )
);
ToastTitle.displayName = "ToastTitle";

const ToastDescription = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn("text-sm opacity-90", className)} {...props} />
  )
);
ToastDescription.displayName = "ToastDescription";

type ToastActionElement = React.ReactElement<typeof ToastAction>;

export {
  type ToastActionElement,
  ToastProvider,
  ToastViewport,
  Toast,
  ToastTitle,
  ToastDescription,
  ToastClose,
  ToastAction,
};
