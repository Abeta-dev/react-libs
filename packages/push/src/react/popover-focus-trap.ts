'use client';

import * as React from 'react';

const TABBABLE_QUERY = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function collectVisibleTabbables(panel: HTMLElement): HTMLElement[] {
  const nodes = Array.from(panel.querySelectorAll<HTMLElement>(TABBABLE_QUERY));
  return nodes.filter((node) => {
    if (
      node.hidden ||
      node.hasAttribute('disabled') ||
      node.closest('[hidden], [inert], [aria-hidden="true"]')
    ) {
      return false;
    }
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      const cs = window.getComputedStyle(node);
      if (cs.display === 'none' || cs.visibility === 'hidden') {
        return false;
      }
    }
    return true;
  });
}

function cycleTabFocus(event: KeyboardEvent, panel: HTMLElement): void {
  const tabbables = collectVisibleTabbables(panel);
  if (tabbables.length === 0) {
    event.preventDefault();
    panel.focus();
    return;
  }
  const firstNode = tabbables.at(0);
  const lastNode = tabbables.at(-1);
  if (!firstNode || !lastNode) return;

  const current = document.activeElement;
  const insidePanel = current instanceof HTMLElement && panel.contains(current);
  if (event.shiftKey && (!insidePanel || current === firstNode || current === panel)) {
    event.preventDefault();
    lastNode.focus();
  } else if (!event.shiftKey && (!insidePanel || current === lastNode)) {
    event.preventDefault();
    firstNode.focus();
  }
}

/**
 * Lightweight zero-dependency popover focus trap for `@abeta.dev/push/react`:
 * moves initial focus into `panelRef`, traps `Tab` / `Shift+Tab`, closes on `Escape`
 * or outside pointer interaction, and restores focus to `triggerRef` on close.
 */
export function usePopoverFocusTrap(
  open: boolean,
  containerRef: React.RefObject<HTMLElement | null>,
  panelRef: React.RefObject<HTMLElement | null>,
  triggerRef: React.RefObject<HTMLButtonElement | null>,
  onClose: () => void
): void {
  const onCloseRef = React.useRef(onClose);
  const shouldRestoreFocusRef = React.useRef(false);

  React.useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  React.useEffect(() => {
    if (!open || typeof document === 'undefined') {
      return;
    }

    const panel = panelRef.current;
    const triggerEl = triggerRef.current;
    if (!panel) return;
    shouldRestoreFocusRef.current = true;

    const initialTabbables = collectVisibleTabbables(panel);
    if (initialTabbables.length > 0) {
      initialTabbables.at(0)?.focus();
    } else {
      panel.focus();
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (event.defaultPrevented || event.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key === 'Tab') {
        cycleTabFocus(event, panel);
      }
    };

    const handleOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        shouldRestoreFocusRef.current = false;
        onCloseRef.current();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handleOutsidePointer);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handleOutsidePointer);
      if (shouldRestoreFocusRef.current && triggerEl && triggerEl.isConnected) {
        triggerEl.focus();
      }
      shouldRestoreFocusRef.current = false;
    };
  }, [containerRef, open, panelRef, triggerRef]);
}
