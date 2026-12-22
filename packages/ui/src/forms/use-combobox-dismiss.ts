"use client";

import * as React from "react";
import { cn } from "../lib/utils";

export type ComboboxNavAction = "move" | "select" | "close" | "none";

export interface ComboboxNavResult {
  action: ComboboxNavAction;
  nextIndex: number;
}

/**
 * Finds the next non-disabled option index starting from `startIndex` in `direction` (`1` or `-1`).
 */
export function findNextEnabledIndex<T extends { disabled?: boolean | undefined }>(
  items: ReadonlyArray<T>,
  startIndex: number,
  direction: 1 | -1
): number {
  const len = items.length;
  if (len === 0) return -1;

  let cursor = startIndex;
  for (let step = 0; step < len; step += 1) {
    const candidate = items.at(cursor);
    if (candidate && !candidate.disabled) {
      return cursor;
    }
    cursor = (cursor + direction + len) % len;
  }
  return -1;
}

function resolveEnterAction<T extends { disabled?: boolean | undefined }>(
  items: ReadonlyArray<T>,
  activeIndex: number
): ComboboxNavResult {
  const current = activeIndex >= 0 ? items.at(activeIndex) : undefined;
  if (current && !current.disabled) {
    return { action: "select", nextIndex: activeIndex };
  }
  return { action: "none", nextIndex: activeIndex };
}

/**
 * Pure WAI-ARIA combobox keyboard resolver for ArrowDown, ArrowUp, Home, End, Enter, and Escape.
 */
export function resolveComboboxKey<T extends { disabled?: boolean | undefined }>(
  key: string,
  items: ReadonlyArray<T>,
  activeIndex: number
): ComboboxNavResult {
  if (key === "Escape") {
    return { action: "close", nextIndex: activeIndex };
  }
  if (key === "Enter") {
    return resolveEnterAction(items, activeIndex);
  }
  if (items.length === 0) {
    return { action: "none", nextIndex: -1 };
  }
  switch (key) {
    case "ArrowDown": {
      const start = activeIndex < 0 ? 0 : (activeIndex + 1) % items.length;
      return { action: "move", nextIndex: findNextEnabledIndex(items, start, 1) };
    }
    case "ArrowUp": {
      const start = activeIndex <= 0 ? items.length - 1 : activeIndex - 1;
      return { action: "move", nextIndex: findNextEnabledIndex(items, start, -1) };
    }
    case "Home":
      return { action: "move", nextIndex: findNextEnabledIndex(items, 0, 1) };
    case "End":
      return { action: "move", nextIndex: findNextEnabledIndex(items, items.length - 1, -1) };
    default:
      return { action: "none", nextIndex: activeIndex };
  }
}

/**
 * Builds shared WAI-ARIA option attributes, pointer handlers, and WCAG AA semantic hover classes
 * for zero-Radix combobox listboxes.
 */
export function getComboboxOptionProps({
  id,
  isSelected,
  isActive,
  disabled,
  extraClassName,
  onSelect,
  onHighlight,
}: {
  id: string;
  isSelected: boolean;
  isActive: boolean;
  disabled?: boolean | undefined;
  extraClassName?: string | undefined;
  onSelect: () => void;
  onHighlight: () => void;
}): React.LiHTMLAttributes<HTMLLIElement> & { "data-active": "true" | "false" } {
  const isDisabled = Boolean(disabled);
  return {
    id,
    role: "option",
    "aria-selected": isSelected,
    "aria-disabled": isDisabled || undefined,
    "data-active": isActive ? "true" : "false",
    onMouseDown: (event: React.MouseEvent<HTMLLIElement>) => {
      event.preventDefault();
      if (!isDisabled) onSelect();
    },
    onMouseEnter: () => {
      if (!isDisabled) onHighlight();
    },
    className: cn(
      "flex min-h-11 sm:min-h-9 cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 text-sm transition-colors select-none",
      isActive && "bg-abeta-accent-hover text-abeta-accent-hover-foreground",
      isDisabled && "cursor-not-allowed opacity-50",
      extraClassName
    ),
  };
}

/**
 * Closes a combobox popover whenever pointer/mouse press or keyboard focus (`focusin`)
 * moves outside `containerRef`. Synchronizes `onDismiss` via `useEffect` (React 19 safe).
 */
export function useOutsideDismiss(
  containerRef: React.RefObject<HTMLElement | null>,
  open: boolean,
  onDismiss: () => void
): void {
  const dismissRef = React.useRef(onDismiss);

  React.useEffect(() => {
    dismissRef.current = onDismiss;
  }, [onDismiss]);

  React.useEffect(() => {
    if (!open || typeof document === "undefined") return;

    const handleOutside = (event: Event) => {
      const target = event.target;
      const container = containerRef.current;
      if (container && target instanceof Node && !container.contains(target)) {
        dismissRef.current();
      }
    };

    document.addEventListener("pointerdown", handleOutside);
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("focusin", handleOutside);
    return () => {
      document.removeEventListener("pointerdown", handleOutside);
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("focusin", handleOutside);
    };
  }, [containerRef, open]);
}

/**
 * Merges a forwarded ref with an internal mutable ref object without unsafe type casts.
 */
export function mergeElementRefs<T>(
  forwardedRef: React.ForwardedRef<T>,
  internalRef: React.MutableRefObject<T | null>
): (node: T | null) => void {
  return (node: T | null) => {
    internalRef.current = node;
    if (typeof forwardedRef === "function") {
      forwardedRef(node);
    } else if (forwardedRef) {
      forwardedRef.current = node;
    }
  };
}

/**
 * Scrolls the highlighted listbox option into view without throwing in JSDOM environments.
 */
export function scrollOptionIntoView(
  listEl: HTMLElement | null,
  optionId: string | undefined
): void {
  if (!listEl || !optionId || typeof document === "undefined") return;
  const optionEl = document.getElementById(optionId);
  if (optionEl && listEl.contains(optionEl) && typeof optionEl.scrollIntoView === "function") {
    optionEl.scrollIntoView({ block: "nearest" });
  }
}

/**
 * Builds space-delimited `aria-describedby` tokens from optional IDs.
 */
export function joinDescribedBy(ids: ReadonlyArray<string | undefined>): string | undefined {
  const filtered = ids.filter((id): id is string => Boolean(id));
  return filtered.length > 0 ? filtered.join(" ") : undefined;
}

/**
 * Shared base props for zero-Radix combobox input control wrappers.
 */
export interface ComboboxControlBaseProps {
  inputId: string;
  listboxId: string;
  activeOptionId: string | undefined;
  ariaLabel: string | undefined;
  describedBy: string | undefined;
  isInvalid: boolean;
  disabled: boolean;
  clearable: boolean;
  placeholder: string;
  inputClassName: string | undefined;
  inputRef: React.RefObject<HTMLInputElement | null>;
}

/**
 * Shared Tailwind class builder for zero-Radix combobox input shells.
 */
export function getComboboxShellClassName(isInvalid: boolean, disabled: boolean): string {
  return cn(
    "flex min-h-11 sm:min-h-9 w-full items-center gap-1.5 rounded-md border border-input bg-background px-3 text-foreground shadow-sm transition-colors focus-within:outline-none focus-within:ring-2 focus-within:ring-ring",
    isInvalid && "border-destructive focus-within:ring-destructive",
    disabled && "cursor-not-allowed opacity-50"
  );
}

/**
 * Shared WAI-ARIA 1.2 combobox `<input>` props builder (zero duplicated attribute wiring).
 */
export function getComboboxInputProps(
  control: ComboboxControlBaseProps,
  dynamic: {
    expanded: boolean;
    value: string;
    busy?: boolean | undefined;
    onFocus: () => void;
    onChange: (nextValue: string) => void;
    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  }
): React.InputHTMLAttributes<HTMLInputElement> {
  return {
    id: control.inputId,
    type: "text",
    role: "combobox",
    "aria-autocomplete": "list",
    "aria-expanded": dynamic.expanded,
    "aria-controls": dynamic.expanded ? control.listboxId : undefined,
    "aria-activedescendant": control.activeOptionId,
    "aria-busy": dynamic.busy ? true : undefined,
    "aria-label": control.ariaLabel,
    "aria-describedby": control.describedBy,
    "aria-invalid": control.isInvalid ? true : undefined,
    autoComplete: "off",
    disabled: control.disabled,
    value: dynamic.value,
    placeholder: control.placeholder,
    onFocus: dynamic.onFocus,
    onChange: (event) => dynamic.onChange(event.target.value),
    onKeyDown: dynamic.onKeyDown,
    className: cn(
      "h-10 sm:h-8 min-w-0 flex-1 bg-transparent text-base md:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none disabled:cursor-not-allowed",
      control.inputClassName
    ),
  };
}

export interface FieldFeedbackMessagesProps {
  description?: React.ReactNode | undefined;
  descriptionId: string;
  error?: string | undefined;
  errorId: string;
}

/**
 * Shared accessible description and `role="alert"` error message block for zero-Radix form fields.
 */
export function FieldFeedbackMessages({
  description,
  descriptionId,
  error,
  errorId,
}: FieldFeedbackMessagesProps): React.ReactElement {
  return React.createElement(
    React.Fragment,
    null,
    description
      ? React.createElement("p", { id: descriptionId, className: "text-xs text-muted-foreground" }, description)
      : null,
    error
      ? React.createElement(
          "p",
          { id: errorId, role: "alert", className: "text-xs font-medium text-destructive" },
          error
        )
      : null
  );
}

