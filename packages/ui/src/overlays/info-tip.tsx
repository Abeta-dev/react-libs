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

const GAP = 8;
const MARGIN = 8;
const MODAL_SEL = "[aria-modal='true'],[role='dialog'],[role='alertdialog'],dialog[open]";
const ESCAPE_HANDLERS_KEY = Symbol.for("@abeta.dev/core/escape-overlay-handlers");

type EscapeOverlayHandler = (event: KeyboardEvent) => boolean;

function registerEscapeOverlayHandler(handler: EscapeOverlayHandler): () => void {
  let handlers = Reflect.get(globalThis, ESCAPE_HANDLERS_KEY) as EscapeOverlayHandler[] | undefined;
  if (!Array.isArray(handlers)) {
    handlers = [];
    Reflect.set(globalThis, ESCAPE_HANDLERS_KEY, handlers);
  }
  handlers.push(handler);
  return () => {
    const idx = handlers.lastIndexOf(handler);
    if (idx !== -1) handlers.splice(idx, 1);
  };
}

function getInlineOffsetClass(placement: InfoTipPlacement): string {
  switch (placement) {
    case "bottom": return "top-full left-1/2 -translate-x-1/2 mt-2";
    case "left": return "right-full top-1/2 -translate-y-1/2 mr-2";
    case "right": return "left-full top-1/2 -translate-y-1/2 ml-2";
    default: return "bottom-full left-1/2 -translate-x-1/2 mb-2";
  }
}

function getBridgeClass(placement: InfoTipPlacement): string {
  switch (placement) {
    case "bottom": return "before:content-[''] before:absolute before:inset-x-0 before:bottom-full before:h-3";
    case "left": return "before:content-[''] before:absolute before:inset-y-0 before:left-full before:w-3";
    case "right": return "before:content-[''] before:absolute before:inset-y-0 before:right-full before:w-3";
    default: return "before:content-[''] before:absolute before:inset-x-0 before:top-full before:h-3";
  }
}

interface PortalPosition {
  top: number;
  left: number;
  placement: InfoTipPlacement;
}

function isOutOfViewport(r: DOMRect, vw: number, vh: number): boolean {
  if (r.width === 0 && r.height === 0 && r.top === 0 && r.left === 0) return false;
  return r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw;
}

function flipAxis(
  before: number,
  after: number,
  size: number,
  prefIsBefore: boolean,
  beforeName: InfoTipPlacement,
  afterName: InfoTipPlacement
): InfoTipPlacement {
  if (prefIsBefore) return before - GAP - size < MARGIN && after > before ? afterName : beforeName;
  return after - GAP - size < MARGIN && before > after ? beforeName : afterName;
}

function computePortalPosition(
  tr: DOMRect,
  tip: DOMRect,
  preferred: InfoTipPlacement,
  vw: number,
  vh: number
): PortalPosition {
  const isVert = preferred === "top" || preferred === "bottom";
  const resolved = isVert
    ? flipAxis(tr.top, vh - tr.bottom, tip.height, preferred === "top", "top", "bottom")
    : flipAxis(tr.left, vw - tr.right, tip.width, preferred === "left", "left", "right");

  const cx = tr.left + tr.width / 2 - tip.width / 2;
  const cy = tr.top + tr.height / 2 - tip.height / 2;
  let rawTop = cy;
  let rawLeft = cx;
  if (resolved === "top") rawTop = tr.top - GAP - tip.height;
  else if (resolved === "bottom") rawTop = tr.bottom + GAP;
  else if (resolved === "left") rawLeft = tr.left - GAP - tip.width;
  else rawLeft = tr.right + GAP;

  return {
    top: Math.round(Math.min(Math.max(MARGIN, rawTop), Math.max(MARGIN, vh - tip.height - MARGIN))),
    left: Math.round(Math.min(Math.max(MARGIN, rawLeft), Math.max(MARGIN, vw - tip.width - MARGIN))),
    placement: resolved,
  };
}

function useInfoTipPortalPosition(
  active: boolean,
  placement: InfoTipPlacement,
  content: React.ReactNode,
  buttonRef: React.RefObject<HTMLButtonElement | null>,
  tipRef: React.RefObject<HTMLSpanElement | null>,
  onOutOfViewport: () => void
): PortalPosition | null {
  const [pos, setPos] = React.useState<PortalPosition | null>(null);
  const outRef = React.useRef(onOutOfViewport);

  React.useEffect(() => {
    outRef.current = onOutOfViewport;
  }, [onOutOfViewport]);

  useIsomorphicLayoutEffect(() => {
    if (!active || content == null || typeof window === "undefined") {
      setPos(null);
      return;
    }

    const update = () => {
      const btn = buttonRef.current;
      const tip = tipRef.current;
      if (!btn || !tip) return;
      const tr = btn.getBoundingClientRect();
      if (isOutOfViewport(tr, window.innerWidth, window.innerHeight)) {
        setPos(null);
        outRef.current();
        return;
      }
      const next = computePortalPosition(
        tr,
        tip.getBoundingClientRect(),
        placement,
        window.innerWidth,
        window.innerHeight
      );
      setPos((p) => (p && p.top === next.top && p.left === next.left && p.placement === next.placement ? p : next));
    };

    let rafId: number | null = null;
    const schedule = () => {
      if (rafId !== null) return;
      if (typeof window.requestAnimationFrame === "function") {
        rafId = window.requestAnimationFrame(() => {
          rafId = null;
          update();
        });
      } else {
        update();
      }
    };

    update();
    window.addEventListener("scroll", schedule, { capture: true, passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : undefined;
    if (ro && buttonRef.current) ro.observe(buttonRef.current);
    if (ro && tipRef.current) ro.observe(tipRef.current);

    return () => {
      if (rafId !== null && typeof window.cancelAnimationFrame === "function") {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      ro?.disconnect();
    };
  }, [active, buttonRef, content, placement, tipRef]);

  return pos;
}

function containsTarget(el: HTMLElement | null, target: EventTarget | null): boolean {
  if (!el || !target) return false;
  const NodeCtor = el.ownerDocument?.defaultView?.Node ?? (typeof Node !== "undefined" ? Node : undefined);
  return Boolean(NodeCtor && target instanceof NodeCtor && el.contains(target));
}

function isInOtherModal(active: Element | null, wrap: HTMLElement | null, tip: HTMLElement | null): boolean {
  const modal = active && typeof active.closest === "function" ? active.closest(MODAL_SEL) : null;
  return Boolean(modal && !(wrap && modal.contains(wrap)) && !(tip && modal.contains(tip)));
}

function useInfoTipDismiss(
  tipVisible: boolean,
  wrapperRef: React.RefObject<HTMLSpanElement | null>,
  tipRef: React.RefObject<HTMLSpanElement | null>,
  buttonRef: React.RefObject<HTMLButtonElement | null>,
  suppressNextFocusRef: React.RefObject<boolean>,
  onClose: () => void
): void {
  React.useEffect(() => {
    if (!tipVisible || typeof document === "undefined") return;
    const handleEscape = (e: KeyboardEvent): boolean => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return false;
      const active = document.activeElement;
      if (isInOtherModal(active, wrapperRef.current, tipRef.current)) return false;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      const hadFocus = containsTarget(wrapperRef.current, active) || containsTarget(tipRef.current, active);
      onClose();
      const btn = buttonRef.current;
      if (hadFocus && btn && document.activeElement !== btn) {
        suppressNextFocusRef.current = true;
        btn.focus();
      }
      return true;
    };
    const onKeyDown = (event: Event) => {
      handleEscape(event as KeyboardEvent);
    };
    const onPointerDown = (e: PointerEvent | MouseEvent) => {
      if (e.target && !containsTarget(wrapperRef.current, e.target) && !containsTarget(tipRef.current, e.target)) {
        onClose();
      }
    };
    const unregisterEscape = registerEscapeOverlayHandler(handleEscape);
    const keyTarget: EventTarget = typeof window !== "undefined" ? window : document;
    keyTarget.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      unregisterEscape();
      keyTarget.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [buttonRef, onClose, suppressNextFocusRef, tipRef, tipVisible, wrapperRef]);
}

function useInfoTipOpenState(
  controlledOpen: boolean | undefined,
  defaultOpen: boolean,
  onOpenChange: ((open: boolean) => void) | undefined
) {
  const isControlled = controlledOpen !== undefined;
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);
  const openRef = React.useRef(defaultOpen);
  const pendingRef = React.useRef<boolean | null>(null);
  const pinnedRef = React.useRef(false);

  React.useEffect(() => {
    pendingRef.current = null;
  }, [controlledOpen]);

  const setOpenState = React.useCallback(
    (next: boolean, nextPinned?: boolean) => {
      if (nextPinned !== undefined) pinnedRef.current = nextPinned;
      else if (!next) pinnedRef.current = false;

      if (isControlled) {
        if (next === (pendingRef.current ?? Boolean(controlledOpen))) return;
        pendingRef.current = next;
        queueMicrotask(() => {
          pendingRef.current = null;
        });
        onOpenChange?.(next);
        return;
      }

      setUncontrolledOpen(next);
      if (next === openRef.current) return;
      openRef.current = next;
      onOpenChange?.(next);
    },
    [controlledOpen, isControlled, onOpenChange]
  );

  return {
    isOpen: isControlled ? controlledOpen : uncontrolledOpen,
    isEffectiveOpen: () => (isControlled ? Boolean(controlledOpen) : openRef.current),
    pinnedRef,
    setOpenState,
  };
}

function useTipPointerGuard(
  tipVisible: boolean,
  shouldPortal: boolean,
  tipRef: React.RefObject<HTMLSpanElement | null>,
  pointerInTipRef: React.MutableRefObject<boolean>
) {
  React.useEffect(() => {
    const node = tipRef.current;
    if (!tipVisible || !node || (node.getAttribute("data-portal") === "true") !== shouldPortal) return;
    const markInside = (e: Event) => {
      pointerInTipRef.current = true;
      if (e.type === "mousedown") e.preventDefault();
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
  }, [pointerInTipRef, shouldPortal, tipRef, tipVisible]);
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
}: InfoTipBubbleProps) {
  const resolved = shouldPortal ? (portalPos?.placement ?? placement) : placement;
  const bubble = (
    <span
      ref={tipRef}
      id={tipId}
      role="tooltip"
      data-slot="info-tip-content"
      data-placement={resolved}
      data-portal={shouldPortal ? "true" : undefined}
      onMouseEnter={shouldPortal ? () => { if (!pinnedRef.current) setOpenState(true); } : undefined}
      onMouseLeave={
        shouldPortal
          ? (e) => {
              if (!pinnedRef.current && !containsTarget(wrapperRef.current, e.relatedTarget)) {
                setOpenState(false);
              }
            }
          : undefined
      }
      style={
        shouldPortal
          ? { top: portalPos?.top ?? 0, left: portalPos?.left ?? 0, visibility: portalPos ? undefined : "hidden" }
          : undefined
      }
      className={cn(
        shouldPortal ? "fixed" : "absolute",
        "z-50 block w-max max-w-[min(16rem,calc(100vw-2rem))] rounded-md border border-border bg-popover px-3 py-2 text-left text-xs leading-relaxed text-popover-foreground shadow-md",
        !shouldPortal && getInlineOffsetClass(placement),
        getBridgeClass(resolved),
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
 * Works reliably on touchscreens (`>= 44px` mobile tap target), desktop hover
 * (12px WCAG 1.4.13 hoverable bridge), and keyboard focus. Renders inline by default
 * or inside a `document.body` portal via `portal={true}` with viewport clamping,
 * automatic edge flipping, `ResizeObserver` / rAF scroll tracking, and out-of-viewport
 * dismissal. Dismisses on `Escape` (`window` capture with separate-modal coordination)
 * or outside pointer interaction.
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
  const suppressNextFocusRef = React.useRef(false);
  const pointerInTipRef = React.useRef(false);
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
  const tipVisible = isOpen && (!portal || shouldPortal);
  const closeTip = React.useCallback(() => setOpenState(false, false), [setOpenState]);
  const portalPos = useInfoTipPortalPosition(tipVisible && shouldPortal, placement, content, buttonRef, tipRef, closeTip);

  useInfoTipDismiss(tipVisible, wrapperRef, tipRef, buttonRef, suppressNextFocusRef, closeTip);
  useTipPointerGuard(tipVisible, shouldPortal, tipRef, pointerInTipRef);

  return (
    <span
      ref={wrapperRef}
      data-slot="info-tip"
      onMouseEnter={() => { if (!pinnedRef.current) setOpenState(true); }}
      onMouseLeave={(e) => {
        if (!pinnedRef.current && !containsTarget(tipRef.current, e.relatedTarget)) setOpenState(false);
      }}
      onBlur={(e) => {
        if (!pointerInTipRef.current && !containsTarget(wrapperRef.current, e.relatedTarget) && !containsTarget(tipRef.current, e.relatedTarget)) {
          closeTip();
        }
      }}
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
        />
      ) : null}
    </span>
  );
}
