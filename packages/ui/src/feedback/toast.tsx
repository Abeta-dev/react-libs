"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";

import { cn } from "../lib/utils";
import { Slot, useComposedRef, useIsomorphicLayoutEffect } from "../internal/slot";

type SwipeDirection = "right" | "left" | "up" | "down";

const MAX_TIMEOUT_MS = 2_147_483_647;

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

const TOAST_PROVIDER_CONTEXT_KEY = Symbol.for("@abeta.dev/ui/toast-provider-context");
const TOAST_ITEM_CONTEXT_KEY = Symbol.for("@abeta.dev/ui/toast-item-context");

function getSharedContext<T>(key: symbol, defaultValue: T): React.Context<T> {
  let ctx = Reflect.get(globalThis, key) as React.Context<T> | undefined;
  if (!ctx) {
    ctx = React.createContext<T>(defaultValue);
    Reflect.set(globalThis, key, ctx);
  }
  return ctx;
}

const ToastProviderContext = getSharedContext<ToastProviderContextValue>(
  TOAST_PROVIDER_CONTEXT_KEY,
  DEFAULT_PROVIDER_CONTEXT
);

interface ToastItemContextValue {
  close: () => void;
}

const ToastItemContext = getSharedContext<ToastItemContextValue | null>(
  TOAST_ITEM_CONTEXT_KEY,
  null
);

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
    const { setViewport, label: providerLabel } = React.useContext(ToastProviderContext);
    const registerViewport = React.useCallback(
      (node: HTMLOListElement | null) => {
        setViewport(node);
      },
      [setViewport]
    );
    const composedRef = useComposedRef(forwardedRef, registerViewport);
    const Comp = asChild ? Slot : "ol";

    return (
      <div role="region" aria-label={label ?? providerLabel} tabIndex={-1}>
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
  "group pointer-events-auto relative flex w-full items-center justify-between overflow-hidden rounded-lg border shadow-lg transition-all data-[swipe=cancel]:translate-x-0 data-[swipe=cancel]:translate-y-0 data-[swipe=move]:transition-none",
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

function isVerticalSwipe(direction: SwipeDirection): boolean {
  return direction === "up" || direction === "down";
}

const INTERACTIVE_SWIPE_SELECTOR =
  'button, a, input, textarea, select, [role="button"], [role="link"]';

function isInteractiveSwipeTarget(target: EventTarget | null, root: Element): boolean {
  if (!(target instanceof Element)) return false;
  const match = target.closest(INTERACTIVE_SWIPE_SELECTOR);
  return match !== null && match !== root && root.contains(match);
}

function setPointerCaptureSafe(el: Element, pointerId: number, capture: boolean): void {
  try {
    if (capture) {
      el.setPointerCapture?.(pointerId);
    } else if (el.hasPointerCapture?.(pointerId)) {
      el.releasePointerCapture?.(pointerId);
    }
  } catch {
    // Ignore when pointerId is synthetic or capture is not held
  }
}

function computeSwipeStyle(
  swipeState: "start" | "move" | "cancel" | "end" | undefined,
  direction: SwipeDirection,
  offset: number
): Record<string, string> {
  const vertical = isVerticalSwipe(direction);
  if (swipeState === "move") {
    return vertical
      ? { "--abeta-toast-swipe-move-y": `${offset}px`, transform: `translateY(${offset}px)` }
      : { "--abeta-toast-swipe-move-x": `${offset}px`, transform: `translateX(${offset}px)` };
  }
  if (swipeState === "end") {
    const sign = direction === "left" || direction === "up" ? "-100%" : "100%";
    return vertical
      ? { "--abeta-toast-swipe-end-y": sign, transform: `translateY(${sign})` }
      : { "--abeta-toast-swipe-end-x": sign, transform: `translateX(${sign})` };
  }
  return {};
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
      onPointerCancel,
      onFocus,
      onBlur,
      role: roleProp,
      "aria-live": ariaLiveProp,
      "aria-atomic": ariaAtomicProp,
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
    const latestRef = React.useRef({
      isControlled,
      onOpenChange,
      onPause,
      onResume,
      isOpen,
      effectiveDuration,
    });
    useIsomorphicLayoutEffect(() => {
      latestRef.current = {
        isControlled,
        onOpenChange,
        onPause,
        onResume,
        isOpen,
        effectiveDuration,
      };
    }, [isControlled, onOpenChange, onPause, onResume, isOpen, effectiveDuration]);

    const remainingRef = React.useRef<number>(effectiveDuration);
    const timerStartRef = React.useRef<number>(0);
    const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const pausedRef = React.useRef(false);
    const hoveredRef = React.useRef(false);
    const focusedRef = React.useRef(false);

    const swipeStartRef = React.useRef<{ x: number; y: number; captured: boolean } | null>(null);
    const swipeOffsetRef = React.useRef<number>(0);
    const [swipeState, setSwipeState] = React.useState<"start" | "move" | "cancel" | "end" | undefined>(undefined);
    const [swipeOffset, setSwipeOffset] = React.useState<number>(0);

    const close = React.useCallback(() => {
      if (!latestRef.current.isControlled) {
        setUncontrolledOpen(false);
      }
      latestRef.current.onOpenChange?.(false);
    }, []);

    const clearTimer = React.useCallback(() => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    }, []);

    const scheduleTimer = React.useCallback(
      (ms: number) => {
        clearTimer();
        if (!Number.isFinite(ms) || ms <= 0) return;
        const stepMs = Math.min(ms, MAX_TIMEOUT_MS);
        timerStartRef.current = Date.now();
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          remainingRef.current = Math.max(0, remainingRef.current - stepMs);
          if (!latestRef.current.isOpen || pausedRef.current) return;
          if (remainingRef.current > 0) {
            scheduleTimer(remainingRef.current);
          } else {
            close();
          }
        }, stepMs);
      },
      [clearTimer, close]
    );

    React.useEffect(() => {
      if (!isOpen) {
        clearTimer();
        pausedRef.current = false;
        hoveredRef.current = false;
        focusedRef.current = false;
        swipeStartRef.current = null;
        swipeOffsetRef.current = 0;
        setSwipeState(undefined);
        setSwipeOffset(0);
        return clearTimer;
      }
      remainingRef.current = effectiveDuration;
      if (!pausedRef.current) {
        scheduleTimer(effectiveDuration);
      }
      return clearTimer;
    }, [isOpen, effectiveDuration, scheduleTimer, clearTimer]);

    const syncPauseState = React.useCallback(() => {
      const shouldPause = hoveredRef.current || focusedRef.current;
      if (shouldPause && !pausedRef.current) {
        pausedRef.current = true;
        if (timerRef.current !== null) {
          remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - timerStartRef.current));
          clearTimer();
        }
        latestRef.current.onPause?.();
      } else if (!shouldPause && pausedRef.current) {
        pausedRef.current = false;
        latestRef.current.onResume?.();
        if (latestRef.current.isOpen && Number.isFinite(remainingRef.current)) {
          if (remainingRef.current > 0) {
            scheduleTimer(remainingRef.current);
          } else if (latestRef.current.effectiveDuration > 0) {
            close();
          }
        }
      }
    }, [clearTimer, close, scheduleTimer]);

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
      if (event.button !== 0 || isInteractiveSwipeTarget(event.target, event.currentTarget)) {
        return;
      }
      swipeStartRef.current = { x: event.clientX, y: event.clientY, captured: false };
      swipeOffsetRef.current = 0;
    };

    const handlePointerMove: React.PointerEventHandler<HTMLLIElement> = (event) => {
      onPointerMove?.(event);
      const start = swipeStartRef.current;
      if (!start) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      const delta = computeSwipeDelta(providerCtx.swipeDirection, dx, dy);
      if (Math.abs(delta) > 0) {
        if (!start.captured) {
          start.captured = true;
          setPointerCaptureSafe(event.currentTarget, event.pointerId, true);
        }
        swipeOffsetRef.current = delta;
        setSwipeState("move");
        setSwipeOffset(delta);
      }
    };

    const finishSwipe = (el: Element, pointerId: number, canceled: boolean) => {
      const start = swipeStartRef.current;
      if (!start) return;
      swipeStartRef.current = null;
      if (start.captured) {
        setPointerCaptureSafe(el, pointerId, false);
      }
      const finalOffset = swipeOffsetRef.current;
      swipeOffsetRef.current = 0;
      if (!start.captured) {
        return;
      }
      if (!canceled && Math.abs(finalOffset) >= providerCtx.swipeThreshold) {
        setSwipeState("end");
        close();
      } else {
        setSwipeState("cancel");
        setSwipeOffset(0);
      }
    };

    const handlePointerUp: React.PointerEventHandler<HTMLLIElement> = (event) => {
      onPointerUp?.(event);
      finishSwipe(event.currentTarget, event.pointerId, false);
    };

    const handlePointerCancel: React.PointerEventHandler<HTMLLIElement> = (event) => {
      onPointerCancel?.(event);
      finishSwipe(event.currentTarget, event.pointerId, true);
    };

    const swipeStyle = computeSwipeStyle(swipeState, providerCtx.swipeDirection, swipeOffset);
    const mergedStyle: React.CSSProperties = {
      ...style,
      ...(swipeStyle as React.CSSProperties),
    };

    const liveRole = roleProp ?? (variant === "destructive" ? "alert" : "status");
    const ariaLive =
      ariaLiveProp ?? (type === "background" || variant !== "destructive" ? "polite" : "assertive");
    const ariaAtomic = ariaAtomicProp ?? "true";

    const sharedRootProps = {
      ref: forwardedRef,
      tabIndex: 0,
      "data-state": isOpen ? "open" : "closed",
      ...(swipeState !== undefined ? { "data-swipe": swipeState } : {}),
      "data-swipe-direction": providerCtx.swipeDirection,
      className: cn(toastVariants({ variant }), className),
      style: mergedStyle,
      onKeyDown: handleKeyDown,
      onPointerEnter: (event: React.PointerEvent<HTMLLIElement>) => {
        onPointerEnter?.(event);
        hoveredRef.current = true;
        syncPauseState();
      },
      onPointerLeave: (event: React.PointerEvent<HTMLLIElement>) => {
        onPointerLeave?.(event);
        hoveredRef.current = false;
        syncPauseState();
      },
      onFocus: (event: React.FocusEvent<HTMLLIElement>) => {
        onFocus?.(event);
        focusedRef.current = true;
        syncPauseState();
      },
      onBlur: (event: React.FocusEvent<HTMLLIElement>) => {
        onBlur?.(event);
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          focusedRef.current = false;
          syncPauseState();
        }
      },
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: handlePointerUp,
      onPointerCancel: handlePointerCancel,
      ...props,
    };

    const toastNode = (
      <ToastItemContext.Provider value={itemCtx}>
        {asChild ? (
          <Slot
            {...(sharedRootProps as React.HTMLAttributes<HTMLElement>)}
            role={liveRole}
            aria-live={ariaLive}
            aria-atomic={ariaAtomic}
          >
            {children}
          </Slot>
        ) : (
          <li {...sharedRootProps}>
            <div
              role={liveRole}
              aria-live={ariaLive}
              aria-atomic={ariaAtomic}
              className="flex w-full items-center justify-between gap-2"
            >
              {children}
            </div>
          </li>
        )}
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

function createToastDismissClickHandler(
  onClick: React.MouseEventHandler<HTMLButtonElement> | undefined,
  itemCtx: ToastItemContextValue | null
): React.MouseEventHandler<HTMLButtonElement> {
  return (event) => {
    onClick?.(event);
    if (!event.defaultPrevented && !event.nativeEvent.defaultPrevented) {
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
