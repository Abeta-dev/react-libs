"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Info } from "lucide-react";
import { cn } from "../lib/utils";

export type InfoTipPlacement = "top" | "bottom" | "left" | "right";

export interface InfoTipProps {
  /** Tooltip / popover content displayed on hover, keyboard focus, or tap. */
  content: React.ReactNode;
  /** Accessible label for the trigger button (default: `"More information"`). */
  ariaLabel?: string | undefined;
  /** Popover placement relative to the trigger button (default: `"top"`). */
  placement?: InfoTipPlacement | undefined;
  /**
   * Render the floating tooltip inside a `document.body` portal with fixed viewport
   * positioning and automatic edge flipping so scrolling `<Sheet>` or `overflow-y-auto`
   * ancestors never clip it. Default: `false` for backward compatibility.
   */
  portal?: boolean | undefined;
  /** Optional custom icon or element rendered inside the trigger button. */
  trigger?: React.ReactNode | undefined;
  /** Controlled open state. */
  open?: boolean | undefined;
  /** Uncontrolled initial open state (default: `false`). */
  defaultOpen?: boolean | undefined;
  /** Callback fired when visibility changes. */
  onOpenChange?: ((open: boolean) => void) | undefined;
  /** Additional class names on the inline wrapper. */
  className?: string | undefined;
  /** Additional class names on the trigger button. */
  triggerClassName?: string | undefined;
  /** Additional class names on the floating content surface. */
  contentClassName?: string | undefined;
  /** Optional deterministic id for the floating content element. */
  id?: string | undefined;
}

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

const PORTAL_GAP_PX = 8;
const PORTAL_MARGIN_PX = 8;

const PLACEMENT_CLASSES: Record<InfoTipPlacement, string> = {
  top: "bottom-full left-1/2 -translate-x-1/2 mb-2 before:content-[''] before:absolute before:left-0 before:right-0 before:top-full before:h-2",
  bottom: "top-full left-1/2 -translate-x-1/2 mt-2 before:content-[''] before:absolute before:left-0 before:right-0 before:bottom-full before:h-2",
  left: "right-full top-1/2 -translate-y-1/2 mr-2 before:content-[''] before:absolute before:top-0 before:bottom-0 before:left-full before:w-2",
  right: "left-full top-1/2 -translate-y-1/2 ml-2 before:content-[''] before:absolute before:top-0 before:bottom-0 before:right-full before:w-2",
};

const PORTAL_BRIDGE_CLASSES: Record<InfoTipPlacement, string> = {
  top: "before:content-[''] before:absolute before:left-0 before:right-0 before:top-full before:h-2",
  bottom: "before:content-[''] before:absolute before:left-0 before:right-0 before:bottom-full before:h-2",
  left: "before:content-[''] before:absolute before:top-0 before:bottom-0 before:left-full before:w-2",
  right: "before:content-[''] before:absolute before:top-0 before:bottom-0 before:right-full before:w-2",
};

function getPlacementClass(placement: InfoTipPlacement): string {
  switch (placement) {
    case "bottom":
      return PLACEMENT_CLASSES.bottom;
    case "left":
      return PLACEMENT_CLASSES.left;
    case "right":
      return PLACEMENT_CLASSES.right;
    default:
      return PLACEMENT_CLASSES.top;
  }
}

function getPortalBridgeClass(placement: InfoTipPlacement): string {
  switch (placement) {
    case "bottom":
      return PORTAL_BRIDGE_CLASSES.bottom;
    case "left":
      return PORTAL_BRIDGE_CLASSES.left;
    case "right":
      return PORTAL_BRIDGE_CLASSES.right;
    default:
      return PORTAL_BRIDGE_CLASSES.top;
  }
}

interface PortalPosition {
  top: number;
  left: number;
  placement: InfoTipPlacement;
}

function resolvePortalPlacement(
  placement: InfoTipPlacement,
  triggerRect: DOMRect,
  tipWidth: number,
  tipHeight: number,
  vw: number,
  vh: number
): InfoTipPlacement {
  if (placement === "top") {
    const fitsAbove = triggerRect.top - PORTAL_GAP_PX - tipHeight >= PORTAL_MARGIN_PX;
    const moreSpaceBelow = vh - triggerRect.bottom > triggerRect.top;
    return !fitsAbove && moreSpaceBelow ? "bottom" : "top";
  }
  if (placement === "bottom") {
    const fitsBelow = triggerRect.bottom + PORTAL_GAP_PX + tipHeight <= vh - PORTAL_MARGIN_PX;
    const moreSpaceAbove = triggerRect.top > vh - triggerRect.bottom;
    return !fitsBelow && moreSpaceAbove ? "top" : "bottom";
  }
  if (placement === "left") {
    const fitsLeft = triggerRect.left - PORTAL_GAP_PX - tipWidth >= PORTAL_MARGIN_PX;
    const moreSpaceRight = vw - triggerRect.right > triggerRect.left;
    return !fitsLeft && moreSpaceRight ? "right" : "left";
  }
  const fitsRight = triggerRect.right + PORTAL_GAP_PX + tipWidth <= vw - PORTAL_MARGIN_PX;
  const moreSpaceLeft = triggerRect.left > vw - triggerRect.right;
  return !fitsRight && moreSpaceLeft ? "left" : "right";
}

function computePortalPosition(
  triggerRect: DOMRect,
  tipRect: DOMRect,
  preferred: InfoTipPlacement,
  vw: number,
  vh: number
): PortalPosition {
  const tipW = tipRect.width;
  const tipH = tipRect.height;
  const resolved = resolvePortalPlacement(preferred, triggerRect, tipW, tipH, vw, vh);

  let rawTop = 0;
  let rawLeft = 0;
  if (resolved === "top") {
    rawTop = triggerRect.top - PORTAL_GAP_PX - tipH;
    rawLeft = triggerRect.left + triggerRect.width / 2 - tipW / 2;
  } else if (resolved === "bottom") {
    rawTop = triggerRect.bottom + PORTAL_GAP_PX;
    rawLeft = triggerRect.left + triggerRect.width / 2 - tipW / 2;
  } else if (resolved === "left") {
    rawTop = triggerRect.top + triggerRect.height / 2 - tipH / 2;
    rawLeft = triggerRect.left - PORTAL_GAP_PX - tipW;
  } else {
    rawTop = triggerRect.top + triggerRect.height / 2 - tipH / 2;
    rawLeft = triggerRect.right + PORTAL_GAP_PX;
  }

  const maxLeft = Math.max(PORTAL_MARGIN_PX, vw - tipW - PORTAL_MARGIN_PX);
  const maxTop = Math.max(PORTAL_MARGIN_PX, vh - tipH - PORTAL_MARGIN_PX);
  return {
    top: Math.round(Math.min(Math.max(PORTAL_MARGIN_PX, rawTop), maxTop)),
    left: Math.round(Math.min(Math.max(PORTAL_MARGIN_PX, rawLeft), maxLeft)),
    placement: resolved,
  };
}

function useInfoTipPortalPosition(
  active: boolean,
  placement: InfoTipPlacement,
  buttonRef: React.RefObject<HTMLButtonElement | null>,
  tipRef: React.RefObject<HTMLSpanElement | null>
): PortalPosition | null {
  const [pos, setPos] = React.useState<PortalPosition | null>(null);

  useIsomorphicLayoutEffect(() => {
    if (!active || typeof window === "undefined") {
      setPos(null);
      return;
    }
    const update = () => {
      const btn = buttonRef.current;
      const tip = tipRef.current;
      if (!btn || !tip) return;
      const next = computePortalPosition(
        btn.getBoundingClientRect(),
        tip.getBoundingClientRect(),
        placement,
        window.innerWidth,
        window.innerHeight
      );
      setPos((prev) =>
        prev &&
        prev.top === next.top &&
        prev.left === next.left &&
        prev.placement === next.placement
          ? prev
          : next
      );
    };
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [active, buttonRef, placement, tipRef]);

  return pos;
}

function containsEventTarget(container: HTMLElement | null, target: EventTarget | null): boolean {
  if (!container || !target) return false;
  return typeof Node !== "undefined" && target instanceof Node && container.contains(target);
}

function useInfoTipDismiss(
  isOpen: boolean,
  wrapperRef: React.RefObject<HTMLSpanElement | null>,
  tipRef: React.RefObject<HTMLSpanElement | null>,
  buttonRef: React.RefObject<HTMLButtonElement | null>,
  suppressNextFocusRef: React.RefObject<boolean>,
  onClose: () => void
): void {
  React.useEffect(() => {
    if (!isOpen || typeof document === "undefined") {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const active = document.activeElement;
      const hadFocusInside =
        containsEventTarget(wrapperRef.current, active) ||
        containsEventTarget(tipRef.current, active);
      onClose();
      const btn = buttonRef.current;
      if (hadFocusInside && btn && document.activeElement !== btn) {
        suppressNextFocusRef.current = true;
        btn.focus();
      }
    };
    const onPointerDown = (event: PointerEvent | MouseEvent) => {
      const target = event.target;
      if (!target) return;
      if (
        !containsEventTarget(wrapperRef.current, target) &&
        !containsEventTarget(tipRef.current, target)
      ) {
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [buttonRef, isOpen, onClose, suppressNextFocusRef, tipRef, wrapperRef]);
}

function useInfoTipOpenState(
  controlledOpen: boolean | undefined,
  defaultOpen: boolean,
  onOpenChange: ((open: boolean) => void) | undefined
) {
  const isControlled = controlledOpen !== undefined;
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState<boolean>(defaultOpen);
  const uncontrolledOpenRef = React.useRef<boolean>(defaultOpen);
  const pendingControlledRef = React.useRef<boolean | null>(null);
  const pinnedRef = React.useRef<boolean>(false);

  React.useEffect(() => {
    pendingControlledRef.current = null;
  }, [controlledOpen]);

  const setOpenState = React.useCallback(
    (next: boolean, nextPinned?: boolean) => {
      if (nextPinned !== undefined) pinnedRef.current = nextPinned;
      else if (!next) pinnedRef.current = false;

      if (isControlled) {
        const effective = pendingControlledRef.current ?? Boolean(controlledOpen);
        if (next === effective) return;
        pendingControlledRef.current = next;
        queueMicrotask(() => {
          pendingControlledRef.current = null;
        });
        onOpenChange?.(next);
        return;
      }

      setUncontrolledOpen(next);
      if (next === uncontrolledOpenRef.current) return;
      uncontrolledOpenRef.current = next;
      onOpenChange?.(next);
    },
    [controlledOpen, isControlled, onOpenChange]
  );

  const isOpen = isControlled ? controlledOpen : uncontrolledOpen;
  const isEffectiveOpen = () => (isControlled ? Boolean(controlledOpen) : uncontrolledOpenRef.current);

  return { isOpen, isEffectiveOpen, pinnedRef, setOpenState };
}

function useTipPointerGuard(
  isOpen: boolean,
  tipRef: React.RefObject<HTMLSpanElement | null>,
  pointerInTipRef: React.MutableRefObject<boolean>
) {
  React.useEffect(() => {
    const node = tipRef.current;
    if (!isOpen || !node) return;
    const markInside = (event: Event) => {
      pointerInTipRef.current = true;
      if (event.type === "mousedown") event.preventDefault();
      queueMicrotask(() => {
        pointerInTipRef.current = false;
      });
    };
    node.addEventListener("mousedown", markInside);
    node.addEventListener("pointerdown", markInside);
    return () => {
      node.removeEventListener("mousedown", markInside);
      node.removeEventListener("pointerdown", markInside);
    };
  }, [isOpen, pointerInTipRef, tipRef]);
}

interface InfoTipBubbleProps {
  tipRef: React.RefObject<HTMLSpanElement | null>;
  wrapperRef: React.RefObject<HTMLSpanElement | null>;
  pinnedRef: React.RefObject<boolean>;
  tipId: string;
  placement: InfoTipPlacement;
  shouldPortal: boolean;
  portalPos: PortalPosition | null;
  contentClassName: string | undefined;
  content: React.ReactNode;
  setOpenState: (next: boolean, nextPinned?: boolean) => void;
  onBlur: (event: React.FocusEvent<HTMLSpanElement>) => void;
}

function InfoTipBubble({
  tipRef,
  wrapperRef,
  pinnedRef,
  tipId,
  placement,
  shouldPortal,
  portalPos,
  contentClassName,
  content,
  setOpenState,
  onBlur,
}: InfoTipBubbleProps) {
  const resolvedPlacement = shouldPortal ? (portalPos?.placement ?? placement) : placement;
  const handlePortalMouseLeave = (event: React.MouseEvent<HTMLSpanElement>) => {
    if (pinnedRef.current) return;
    if (containsEventTarget(wrapperRef.current, event.relatedTarget)) return;
    setOpenState(false);
  };

  const bubble = (
    <span
      ref={tipRef}
      id={tipId}
      role="tooltip"
      data-slot="info-tip-content"
      data-placement={resolvedPlacement}
      data-portal={shouldPortal ? "true" : undefined}
      onMouseEnter={shouldPortal ? () => { if (!pinnedRef.current) setOpenState(true); } : undefined}
      onMouseLeave={shouldPortal ? handlePortalMouseLeave : undefined}
      onBlur={shouldPortal ? onBlur : undefined}
      style={shouldPortal ? { top: portalPos?.top ?? 0, left: portalPos?.left ?? 0 } : undefined}
      className={cn(
        shouldPortal ? "fixed" : "absolute",
        "z-50 block w-max max-w-[min(16rem,calc(100vw-2rem))] rounded-md border border-border bg-popover px-3 py-2 text-left text-xs leading-relaxed text-popover-foreground shadow-md",
        shouldPortal ? getPortalBridgeClass(resolvedPlacement) : getPlacementClass(placement),
        contentClassName
      )}
    >
      {content}
    </span>
  );

  return shouldPortal ? createPortal(bubble, document.body) : bubble;
}

/**
 * Accessible hover, keyboard-focus, and mobile-tap information tooltip/popover.
 *
 * Designed to work reliably on tap-only touchscreens (with a `>= 44px` mobile tap
 * target via `min-h-11 min-w-11 sm:min-h-8 sm:min-w-8`), desktop hover (including
 * a WCAG 1.4.13 hoverable bridge between trigger and tooltip content), and keyboard
 * focus without requiring a portal runtime. Dismisses cleanly on `Escape` or outside
 * pointer interaction.
 */
export function InfoTip({
  content,
  ariaLabel = "More information",
  placement = "top",
  portal = false,
  trigger,
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  className,
  triggerClassName,
  contentClassName,
  id,
}: InfoTipProps) {
  const generatedId = React.useId();
  const tipId = id ?? generatedId;

  const wrapperRef = React.useRef<HTMLSpanElement>(null);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const tipRef = React.useRef<HTMLSpanElement>(null);
  const suppressNextFocusRef = React.useRef<boolean>(false);
  const pointerInTipRef = React.useRef<boolean>(false);
  const [isMounted, setIsMounted] = React.useState(false);

  React.useEffect(() => {
    setIsMounted(true);
  }, []);

  const { isOpen, isEffectiveOpen, pinnedRef, setOpenState } = useInfoTipOpenState(
    controlledOpen,
    defaultOpen,
    onOpenChange
  );

  const shouldPortal = portal && isMounted && typeof document !== "undefined" && Boolean(document.body);
  const portalPos = useInfoTipPortalPosition(isOpen && shouldPortal, placement, buttonRef, tipRef);

  const closeTip = React.useCallback(() => setOpenState(false, false), [setOpenState]);
  useInfoTipDismiss(isOpen, wrapperRef, tipRef, buttonRef, suppressNextFocusRef, closeTip);
  useTipPointerGuard(isOpen, tipRef, pointerInTipRef);

  const handleBlur = (event: React.FocusEvent<HTMLSpanElement>) => {
    if (pointerInTipRef.current) return;
    if (
      !containsEventTarget(wrapperRef.current, event.relatedTarget) &&
      !containsEventTarget(tipRef.current, event.relatedTarget)
    ) {
      closeTip();
    }
  };

  const handleWrapperMouseLeave = (event: React.MouseEvent<HTMLSpanElement>) => {
    if (pinnedRef.current) return;
    if (containsEventTarget(tipRef.current, event.relatedTarget)) return;
    setOpenState(false);
  };

  const tipVisible = isOpen && (!portal || shouldPortal);

  return (
    <span
      ref={wrapperRef}
      data-slot="info-tip"
      onMouseEnter={() => {
        if (!pinnedRef.current) setOpenState(true);
      }}
      onMouseLeave={handleWrapperMouseLeave}
      onBlur={handleBlur}
      className={cn("relative inline-flex items-center align-middle", className)}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label={ariaLabel}
        aria-describedby={tipVisible ? tipId : undefined}
        onFocus={() => {
          if (suppressNextFocusRef.current) {
            suppressNextFocusRef.current = false;
            return;
          }
          setOpenState(true);
        }}
        onClick={() => (isEffectiveOpen() && pinnedRef.current ? closeTip() : setOpenState(true, true))}
        className={cn(
          "inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
          triggerClassName
        )}
      >
        {trigger ?? <Info className="h-4 w-4" aria-hidden="true" />}
      </button>

      {tipVisible ? (
        <InfoTipBubble
          tipRef={tipRef}
          wrapperRef={wrapperRef}
          pinnedRef={pinnedRef}
          tipId={tipId}
          placement={placement}
          shouldPortal={shouldPortal}
          portalPos={portalPos}
          contentClassName={contentClassName}
          content={content}
          setOpenState={setOpenState}
          onBlur={handleBlur}
        />
      ) : null}
    </span>
  );
}
