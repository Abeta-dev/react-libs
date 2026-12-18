'use client';

import * as React from 'react';

export interface PopoverFocusTrapOptions {
  /** Whether to restore focus to `triggerRef` when the popover closes (default: `true`). Set `false` for SPA navigation transitions. */
  restoreFocus?: boolean | undefined;
  /** Optional mutable ref that can suppress focus restoration on a specific close transition (e.g. clicking a navigation link). */
  suppressRestoreFocusRef?: React.RefObject<boolean> | undefined;
}

const TABBABLE_QUERY = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  '[contenteditable=""]',
  '[contenteditable="true"]',
  '[contenteditable="plaintext-only"]',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

type FocusableElement = Element & {
  focus?: () => void;
  tabIndex?: number;
  hidden?: boolean;
};

function isInsideDisabledFieldset(node: Element): boolean {
  let fs = node.closest('fieldset[disabled]');
  while (fs) {
    const firstLegend = fs.querySelector(':scope > legend');
    if (firstLegend && firstLegend.contains(node)) {
      fs = fs.parentElement?.closest('fieldset[disabled]') ?? null;
      continue;
    }
    return true;
  }
  return false;
}

function isNodeDisabledOrUntabbable(node: FocusableElement): boolean {
  if (node.hidden || node.hasAttribute('disabled')) {
    return true;
  }
  const attrTab = node.getAttribute('tabindex');
  if (attrTab !== null && Number.parseInt(attrTab, 10) < 0) {
    return true;
  }
  const ce = node.getAttribute('contenteditable');
  const isContentEditable = ce === '' || ce === 'true' || ce === 'plaintext-only';
  const isSummary = node.tagName.toLowerCase() === 'summary';
  if (!isContentEditable && !isSummary && typeof node.tabIndex === 'number' && node.tabIndex < 0) {
    return true;
  }
  try {
    if (node.matches(':disabled')) return true;
  } catch {
    // Ignore unsupported selector engines.
  }
  if (isInsideDisabledFieldset(node)) {
    return true;
  }
  return Boolean(node.closest('[hidden], [inert], [aria-hidden="true"]'));
}

function collectVisibleTabbables(panel: HTMLElement): FocusableElement[] {
  const nodes = Array.from(panel.querySelectorAll<FocusableElement>(TABBABLE_QUERY));
  return nodes.filter((node) => {
    if (typeof node.focus !== 'function' || isNodeDisabledOrUntabbable(node)) {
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

function focusElementSafe(el: FocusableElement | undefined): void {
  try {
    el?.focus?.();
  } catch {
    // Ignore focus failures on detached/SVG elements in older runtimes.
  }
}

function cycleTabFocus(event: KeyboardEvent, panel: HTMLElement): void {
  const tabbables = collectVisibleTabbables(panel);
  if (tabbables.length === 0) {
    event.preventDefault();
    focusElementSafe(panel);
    return;
  }
  const firstNode = tabbables.at(0);
  const lastNode = tabbables.at(-1);
  if (!firstNode || !lastNode) return;

  const current = document.activeElement;
  const insidePanel = current instanceof Element && panel.contains(current);
  if (event.shiftKey && (!insidePanel || current === firstNode || current === panel)) {
    event.preventDefault();
    focusElementSafe(lastNode);
  } else if (!event.shiftKey && (!insidePanel || current === lastNode)) {
    event.preventDefault();
    focusElementSafe(firstNode);
  }
}

/**
 * Lightweight zero-dependency popover focus trap for `@abeta.dev/push/react`:
 * moves initial focus into `panelRef`, traps `Tab` / `Shift+Tab` (including
 * `<svg tabindex="0">`, `summary`, and `contenteditable` controls while skipping
 * `tabIndex < 0` and disabled fieldset controls), closes on `Escape` or outside
 * pointer interaction, and restores focus to `triggerRef` unless disabled.
 */
export function usePopoverFocusTrap(
  open: boolean,
  containerRef: React.RefObject<HTMLElement | null>,
  panelRef: React.RefObject<HTMLElement | null>,
  triggerRef: React.RefObject<HTMLButtonElement | null>,
  onClose: () => void,
  options?: PopoverFocusTrapOptions,
): void {
  const onCloseRef = React.useRef(onClose);
  const restoreFocus = options?.restoreFocus ?? true;
  const suppressRestoreFocusRef = options?.suppressRestoreFocusRef;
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
    shouldRestoreFocusRef.current = restoreFocus;

    const initialTabbables = collectVisibleTabbables(panel);
    if (initialTabbables.length > 0) {
      focusElementSafe(initialTabbables.at(0));
    } else {
      focusElementSafe(panel);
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
      const suppressed = Boolean(suppressRestoreFocusRef?.current);
      if (suppressRestoreFocusRef) {
        suppressRestoreFocusRef.current = false;
      }
      if (shouldRestoreFocusRef.current && !suppressed && triggerEl && triggerEl.isConnected) {
        focusElementSafe(triggerEl);
      }
      shouldRestoreFocusRef.current = false;
    };
  }, [containerRef, open, panelRef, restoreFocus, suppressRestoreFocusRef, triggerRef]);
}
