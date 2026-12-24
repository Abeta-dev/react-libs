"use client";

import * as React from "react";

import {
  type BaseUiRenderFn,
  type BaseUiRenderProp,
  resolveOpenDivRender,
  useIsomorphicLayoutEffect,
  wrapBoolChange,
} from "./base-ui-compat";
import { getSharedContext } from "./shared-context";

export interface OverlayDismissCompatProps {
  /** Radix-compatible Escape key dismissal guard (call `event.preventDefault()` to keep open). */
  onEscapeKeyDown?: ((event: KeyboardEvent) => void) | undefined;
  /** Radix-compatible outside pointer-down guard (call `event.preventDefault()` to keep open). */
  onPointerDownOutside?: ((event: Event) => void) | undefined;
  /** Radix-compatible outside interaction guard (call `event.preventDefault()` to keep open). */
  onInteractOutside?: ((event: Event) => void) | undefined;
  /** Radix-compatible open auto-focus callback (call `event.preventDefault()` to skip initial focus). */
  onOpenAutoFocus?: ((event: Event) => void) | undefined;
  /** Radix-compatible close auto-focus callback (call `event.preventDefault()` to skip final focus restore). */
  onCloseAutoFocus?: ((event: Event) => void) | undefined;
}

interface OverlayDismissGuards {
  onEscapeKeyDown?: ((event: KeyboardEvent) => void) | undefined;
  onPointerDownOutside?: ((event: Event) => void) | undefined;
  onInteractOutside?: ((event: Event) => void) | undefined;
}

type OverlayDismissGuardsRef = React.MutableRefObject<OverlayDismissGuards>;

const OVERLAY_DISMISS_GUARDS_CONTEXT_KEY = Symbol.for(
  "@abeta.dev/ui/overlay-dismiss-guards-context"
);

export const OverlayDismissGuardsContext = /*#__PURE__*/ getSharedContext<OverlayDismissGuardsRef | null>(
  OVERLAY_DISMISS_GUARDS_CONTEXT_KEY,
  null
);

const EVENT_META_KEYS = ["target", "currentTarget", "relatedTarget", "key", "code"] as const;

function buildCancelableGuardEvent(rawEvent: Event | undefined, fallbackType: string): Event {
  if (rawEvent?.cancelable) return rawEvent;
  const type = rawEvent?.type || fallbackType;
  const wrapped =
    typeof CustomEvent === "function"
      ? new CustomEvent(type, {
          cancelable: true,
          detail: rawEvent ? { originalEvent: rawEvent } : undefined,
        })
      : new Event(type, { cancelable: true });
  if (rawEvent) {
    for (const key of EVENT_META_KEYS) {
      const value = Reflect.get(rawEvent, key);
      if (value !== undefined) {
        try {
          Object.defineProperty(wrapped, key, {
            value,
            configurable: true,
            enumerable: true,
          });
        } catch {
          // Ignore non-configurable event properties in exotic runtimes
        }
      }
    }
  }
  return wrapped;
}

function runGuard(
  guard: ((event: never) => void) | undefined,
  rawEvent: Event | undefined,
  fallbackType: string
): boolean {
  if (!guard) return false;
  const event = buildCancelableGuardEvent(rawEvent, fallbackType);
  (guard as (event: Event) => void)(event);
  return event.defaultPrevented;
}

export function useOverlayDismissRoot<
  Details extends { reason?: string; event?: Event; cancel?: () => void },
>(
  onOpenChange?: ((open: boolean, eventDetails?: Details) => void) | undefined
): {
  guardsRef: OverlayDismissGuardsRef;
  handleOpenChange: (open: boolean, details: Details) => void;
} {
  const guardsRef = React.useRef<OverlayDismissGuards>({});
  const wrappedOnOpenChange = React.useMemo(() => wrapBoolChange(onOpenChange), [onOpenChange]);

  const handleOpenChange = React.useCallback(
    (nextOpen: boolean, details: Details) => {
      if (!nextOpen) {
        const g = guardsRef.current;
        const { reason, event } = details;
        let canceled = false;
        if (reason === "escape-key") {
          canceled = runGuard(g.onEscapeKeyDown, event, "keydown");
        } else if (reason === "outside-press") {
          const pointerCanceled = runGuard(g.onPointerDownOutside, event, "pointerdown");
          const interactCanceled = runGuard(g.onInteractOutside, event, "pointerdown");
          canceled = pointerCanceled || interactCanceled;
        } else if (reason === "focus-out") {
          canceled = runGuard(g.onInteractOutside, event, "focusout");
        }
        if (canceled) {
          details.cancel?.();
          return;
        }
      }
      wrappedOnOpenChange?.(nextOpen, details);
    },
    [wrappedOnOpenChange]
  );

  return { guardsRef, handleOpenChange };
}

function resolveFocusCb<F>(
  nativeFocus: F | undefined,
  radixCb: ((event: Event) => void) | undefined,
  type: string
): F | undefined {
  if (nativeFocus !== undefined) return nativeFocus;
  if (!radixCb) return undefined;
  return (() => {
    const evt = new Event(type, { cancelable: true });
    radixCb(evt);
    return !evt.defaultPrevented;
  }) as unknown as F;
}

type PopupCompatKeys =
  | keyof OverlayDismissCompatProps
  | "initialFocus"
  | "finalFocus"
  | "asChild"
  | "render"
  | "children";

type ExtractRenderState<R> =
  R extends BaseUiRenderFn<Record<string, unknown>, infer S>
    ? S extends { open: boolean }
      ? S
      : { open: boolean }
    : { open: boolean };

export function useOverlayPopupCompat<
  T extends OverlayDismissCompatProps & {
    asChild?: boolean | undefined;
    children?: React.ReactNode;
    render?: unknown;
    initialFocus?: unknown;
    finalFocus?: unknown;
  },
>(
  props: T,
  defaultProps?: Record<string, unknown>
): {
  focusBridge: Partial<Pick<T, Extract<keyof T, "initialFocus" | "finalFocus">>>;
  resolved: {
    render: BaseUiRenderFn<Record<string, unknown>, ExtractRenderState<NonNullable<T["render"]>>>;
    children: React.ReactNode;
    nativeButton?: boolean | undefined;
  };
  popupProps: Omit<T, PopupCompatKeys>;
} {
  const {
    onEscapeKeyDown,
    onPointerDownOutside,
    onInteractOutside,
    onOpenAutoFocus,
    onCloseAutoFocus,
    initialFocus,
    finalFocus,
    asChild,
    render,
    children,
    ...popupProps
  } = props;

  const guardsRef = React.useContext(OverlayDismissGuardsContext);
  useIsomorphicLayoutEffect(() => {
    if (!guardsRef) return undefined;
    guardsRef.current = { onEscapeKeyDown, onPointerDownOutside, onInteractOutside };
    return () => {
      guardsRef.current = {};
    };
  }, [guardsRef, onEscapeKeyDown, onPointerDownOutside, onInteractOutside]);

  const resolvedInitial = React.useMemo(
    () => resolveFocusCb(initialFocus, onOpenAutoFocus, "abeta.openAutoFocus"),
    [initialFocus, onOpenAutoFocus]
  );
  const resolvedFinal = React.useMemo(
    () => resolveFocusCb(finalFocus, onCloseAutoFocus, "abeta.closeAutoFocus"),
    [finalFocus, onCloseAutoFocus]
  );

  type ResolvedState = ExtractRenderState<NonNullable<T["render"]>>;
  return {
    focusBridge: {
      ...(resolvedInitial !== undefined ? { initialFocus: resolvedInitial } : {}),
      ...(resolvedFinal !== undefined ? { finalFocus: resolvedFinal } : {}),
    } as Partial<Pick<T, Extract<keyof T, "initialFocus" | "finalFocus">>>,
    resolved: resolveOpenDivRender<Record<string, unknown>, ResolvedState>({
      asChild,
      render: render as BaseUiRenderProp<Record<string, unknown>, ResolvedState> | undefined,
      children,
      defaultProps,
    }),
    popupProps: popupProps as Omit<T, PopupCompatKeys>,
  };
}
