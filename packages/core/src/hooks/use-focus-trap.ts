"use client";

import * as React from "react";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "iframe",
  "object",
  "embed",
  "[contenteditable='true']",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

const activeTrapStack: HTMLElement[] = [];

function isElementFocusable(el: HTMLElement): boolean {
  if (el.hasAttribute("disabled") || el.hidden) {
    return false;
  }
  if (el.getAttribute("aria-hidden") === "true") {
    return false;
  }
  if (typeof el.closest === "function" && el.closest("[hidden], [inert]")) {
    return false;
  }
  if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") {
      return false;
    }
  }
  return true;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return candidates.filter(isElementFocusable);
}

/**
 * Traps keyboard Tab / Shift+Tab navigation inside `containerRef` while `active` is true,
 * invokes `onEscape` on Escape, and restores focus to the previously focused element on deactivation.
 */
export function useFocusTrap(
  containerRef: React.RefObject<HTMLElement | null>,
  active: boolean,
  onEscape?: () => void
): void {
  const onEscapeRef = React.useRef(onEscape);
  onEscapeRef.current = onEscape;

  const previouslyFocusedRef = React.useRef<HTMLElement | null>(null);

  React.useEffect(() => {
    if (!active || typeof document === "undefined") {
      return;
    }

    const container = containerRef.current;
    if (!container) {
      return;
    }

    activeTrapStack.push(container);

    previouslyFocusedRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const initialFocusables = getFocusableElements(container);
    let addedTabIndex = false;

    if (initialFocusables.length > 0) {
      if (!container.contains(document.activeElement)) {
        initialFocusables[0]?.focus();
      }
    } else {
      if (!container.hasAttribute("tabindex")) {
        container.setAttribute("tabindex", "-1");
        addedTabIndex = true;
      }
      container.focus();
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      // In nested/stacked overlays, only the topmost active trap handles keyboard events.
      if (activeTrapStack.at(-1) !== container) {
        return;
      }

      if (event.key === "Escape") {
        if (event.defaultPrevented || event.isComposing) {
          return;
        }
        if (onEscapeRef.current) {
          event.preventDefault();
          onEscapeRef.current();
        }
        return;
      }

      if (event.key !== "Tab") {
        return;
      }

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) {
        return;
      }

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
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      const stackIdx = activeTrapStack.lastIndexOf(container);
      if (stackIdx !== -1) {
        activeTrapStack.splice(stackIdx, 1);
      }
      if (addedTabIndex) {
        container.removeAttribute("tabindex");
      }
      const previous = previouslyFocusedRef.current;
      previouslyFocusedRef.current = null;
      if (previous && previous.isConnected && typeof previous.focus === "function") {
        previous.focus();
      }
    };
  }, [active, containerRef]);
}
