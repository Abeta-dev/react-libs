"use client";

import * as React from "react";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "summary",
  "iframe",
  "object",
  "embed",
  "[contenteditable]:not([contenteditable='false'])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

export interface UseFocusTrapOptions {
  /**
   * Acquires a globally ref-counted `document.body.style.overflow = "hidden"` lock
   * while active so nested/stacked modals restore scrolling only when the last modal closes.
   * Default: `false`.
   */
  lockBodyScroll?: boolean | undefined;
  /**
   * Calls `event.stopPropagation()` and `event.stopImmediatePropagation()` when Escape
   * is handled by the active topmost trap so outer keydown listeners do not also react.
   * Default: `false`.
   */
  stopEscapePropagation?: boolean | undefined;
}

const FOCUS_TRAP_STATE_KEY = Symbol.for("@abeta.dev/core/focus-trap-state");
const ESCAPE_OVERLAY_HANDLERS_KEY = Symbol.for("@abeta.dev/core/escape-overlay-handlers");

type EscapeOverlayHandler = (event: KeyboardEvent) => boolean;

function consumeEscapeOverlayHandlers(event: KeyboardEvent): boolean {
  const handlers = Reflect.get(globalThis, ESCAPE_OVERLAY_HANDLERS_KEY) as
    | EscapeOverlayHandler[]
    | undefined;
  if (!Array.isArray(handlers) || handlers.length === 0) {
    return false;
  }
  for (let i = handlers.length - 1; i >= 0; i -= 1) {
    const handler = handlers.at(i);
    if (typeof handler !== "function") continue;
    try {
      if (handler(event)) {
        return true;
      }
    } catch {
      // Ignore failing overlay listener so focus-trap dismissal remains resilient.
    }
  }
  return false;
}

interface FocusTrapSharedState {
  activeTrapStack: HTMLElement[];
  activeScrollLocks: number;
  savedBodyOverflow: string | null;
}

function getFocusTrapState(): FocusTrapSharedState {
  const existing = Reflect.get(globalThis, FOCUS_TRAP_STATE_KEY) as
    | FocusTrapSharedState
    | undefined;
  if (
    existing &&
    Array.isArray(existing.activeTrapStack) &&
    typeof existing.activeScrollLocks === "number"
  ) {
    return existing;
  }
  const initial: FocusTrapSharedState = {
    activeTrapStack: [],
    activeScrollLocks: 0,
    savedBodyOverflow: null,
  };
  Reflect.set(globalThis, FOCUS_TRAP_STATE_KEY, initial);
  return initial;
}

function acquireBodyScrollLock(): () => void {
  if (typeof document === "undefined" || !document.body) {
    return () => {};
  }
  const state = getFocusTrapState();
  if (state.activeScrollLocks === 0) {
    state.savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  state.activeScrollLocks += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    const shared = getFocusTrapState();
    shared.activeScrollLocks = Math.max(0, shared.activeScrollLocks - 1);
    if (shared.activeScrollLocks === 0 && typeof document !== "undefined" && document.body) {
      document.body.style.overflow = shared.savedBodyOverflow ?? "";
      shared.savedBodyOverflow = null;
    }
  };
}

function isNodeOrAncestorHidden(el: HTMLElement, boundary: HTMLElement): boolean {
  const canComputeStyle =
    typeof window !== "undefined" && typeof window.getComputedStyle === "function";

  let current: HTMLElement | null = el;
  while (current) {
    if (
      current.hidden ||
      current.hasAttribute("inert") ||
      current.getAttribute("aria-hidden") === "true"
    ) {
      return true;
    }
    if (canComputeStyle) {
      const style = window.getComputedStyle(current);
      if (style.display === "none" || style.visibility === "hidden") {
        return true;
      }
    }
    if (current === boundary) {
      break;
    }
    current = current.parentElement;
  }
  return false;
}

const FORM_CONTROL_TAGS = new Set(["BUTTON", "INPUT", "SELECT", "TEXTAREA"]);

function isDisabledByFieldset(el: HTMLElement): boolean {
  if (!FORM_CONTROL_TAGS.has(el.tagName)) {
    return false;
  }
  let parent = el.parentElement;
  while (parent) {
    if (parent.tagName === "FIELDSET" && parent.hasAttribute("disabled")) {
      const firstLegend = Array.from(parent.children).find((c) => c.tagName === "LEGEND");
      if (!firstLegend || !firstLegend.contains(el)) {
        return true;
      }
    }
    parent = parent.parentElement;
  }
  return false;
}

function isElementFocusable(el: HTMLElement, container: HTMLElement): boolean {
  if (el.hasAttribute("disabled") || isDisabledByFieldset(el)) {
    return false;
  }
  try {
    if (typeof el.matches === "function" && el.matches(":disabled")) {
      return false;
    }
  } catch {
    // Ignore unsupported pseudo-class in minimal DOM shims
  }
  if (typeof el.closest === "function" && el.closest("[hidden], [inert]")) {
    return false;
  }
  return !isNodeOrAncestorHidden(el, container);
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return candidates.filter((el) => isElementFocusable(el, container));
}

function focusInitialTrapTarget(container: HTMLElement): boolean {
  const initialFocusables = getFocusableElements(container);
  if (initialFocusables.length > 0) {
    if (!container.contains(document.activeElement)) {
      initialFocusables.at(0)?.focus();
    }
    return false;
  }
  let addedTabIndex = false;
  if (!container.hasAttribute("tabindex")) {
    container.setAttribute("tabindex", "-1");
    addedTabIndex = true;
  }
  container.focus();
  return addedTabIndex;
}

function handleTrapTabKey(event: KeyboardEvent, container: HTMLElement): void {
  const focusables = getFocusableElements(container);
  if (focusables.length === 0) {
    event.preventDefault();
    container.focus();
    return;
  }

  const first = focusables.at(0);
  const last = focusables.at(-1);
  if (!first || !last) return;

  const activeElement = document.activeElement;
  const isInside = activeElement instanceof HTMLElement && container.contains(activeElement);

  if (event.shiftKey) {
    if (!isInside || activeElement === first || activeElement === container) {
      event.preventDefault();
      last.focus();
    }
  } else if (!isInside || activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function handleTrapCaptureKeyDown(
  event: KeyboardEvent,
  container: HTMLElement,
  onEscapeRef: { readonly current: (() => void) | undefined },
  stopEscapeRef: { readonly current: boolean }
): void {
  if (
    getFocusTrapState().activeTrapStack.at(-1) !== container ||
    event.key !== "Escape" ||
    !stopEscapeRef.current
  ) {
    return;
  }
  if (event.defaultPrevented || event.isComposing) return;
  if (consumeEscapeOverlayHandlers(event)) return;
  if (onEscapeRef.current) {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    onEscapeRef.current();
  }
}

function handleTrapKeyDown(
  event: KeyboardEvent,
  container: HTMLElement,
  onEscapeRef: { readonly current: (() => void) | undefined },
  stopEscapeRef: { readonly current: boolean }
): void {
  // In nested/stacked overlays, only the topmost active trap handles keyboard events.
  if (getFocusTrapState().activeTrapStack.at(-1) !== container) {
    return;
  }

  if (event.key === "Escape") {
    if (stopEscapeRef.current || event.defaultPrevented || event.isComposing) return;
    if (onEscapeRef.current) {
      event.preventDefault();
      onEscapeRef.current();
    }
    return;
  }

  if (event.key === "Tab") {
    handleTrapTabKey(event, container);
  }
}

/**
 * Traps keyboard Tab / Shift+Tab navigation inside `containerRef` while `active` is true,
 * invokes `onEscape` on Escape, optionally acquires a ref-counted body scroll lock and
 * stops Escape propagation, skips elements inside hidden/`[inert]` ancestors, and restores
 * focus to the previously focused element on deactivation.
 */
export function useFocusTrap(
  containerRef: React.RefObject<HTMLElement | null>,
  active: boolean,
  onEscape?: () => void,
  options?: UseFocusTrapOptions
): void {
  const onEscapeRef = React.useRef(onEscape);
  const stopEscapeRef = React.useRef(Boolean(options?.stopEscapePropagation));
  const lockBodyScroll = Boolean(options?.lockBodyScroll);
  const previouslyFocusedRef = React.useRef<HTMLElement | null>(null);

  React.useEffect(() => {
    onEscapeRef.current = onEscape;
  }, [onEscape]);

  React.useEffect(() => {
    stopEscapeRef.current = Boolean(options?.stopEscapePropagation);
  }, [options?.stopEscapePropagation]);

  React.useEffect(() => {
    if (!active || typeof document === "undefined") return;
    const container = containerRef.current;
    if (!container) return;

    getFocusTrapState().activeTrapStack.push(container);
    const releaseScrollLock = lockBodyScroll ? acquireBodyScrollLock() : null;
    previouslyFocusedRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const addedTabIndex = focusInitialTrapTarget(container);

    const captureTarget: EventTarget = typeof window !== "undefined" ? window : document;
    const onCaptureKeyDown = (event: Event) =>
      handleTrapCaptureKeyDown(event as KeyboardEvent, container, onEscapeRef, stopEscapeRef);
    const onKeyDown = (event: KeyboardEvent) =>
      handleTrapKeyDown(event, container, onEscapeRef, stopEscapeRef);
    captureTarget.addEventListener("keydown", onCaptureKeyDown, true);
    document.addEventListener("keydown", onKeyDown);

    return () => {
      captureTarget.removeEventListener("keydown", onCaptureKeyDown, true);
      document.removeEventListener("keydown", onKeyDown);
      releaseScrollLock?.();
      const stack = getFocusTrapState().activeTrapStack;
      const stackIdx = stack.lastIndexOf(container);
      if (stackIdx !== -1) stack.splice(stackIdx, 1);
      if (addedTabIndex) container.removeAttribute("tabindex");
      const previous = previouslyFocusedRef.current;
      previouslyFocusedRef.current = null;
      if (previous && previous.isConnected && typeof previous.focus === "function") {
        previous.focus();
      }
    };
  }, [active, containerRef, lockBodyScroll]);
}
