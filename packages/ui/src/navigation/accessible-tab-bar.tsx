"use client";

import * as React from "react";
import { cn } from "../lib/utils";

export type AccessibleTabBarMobileLayout =
  | "scroll"
  | "wrap"
  | "wrap-all"
  | "grid-2"
  | "grid-3";

export interface AccessibleTabItem<TValue extends string = string> {
  /** Unique tab identifier passed to `onValueChange`. */
  value: TValue;
  /** Visible tab label. */
  label: React.ReactNode;
  /** Optional leading icon rendered before the label. */
  icon?: React.ReactNode | undefined;
  /** Optional trailing badge or counter rendered after the label. */
  badge?: React.ReactNode | undefined;
  /** Disables interaction and skips this tab during keyboard arrow navigation. */
  disabled?: boolean | undefined;
  /** Optional `data-testid` attribute for this tab button. */
  testId?: string | undefined;
}

export interface AccessibleTabBarProps<TValue extends string = string>
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onChange"> {
  /** Ordered list of tabs to render. */
  tabs: ReadonlyArray<AccessibleTabItem<TValue>>;
  /** Currently active tab value. */
  value: TValue;
  /** Invoked when a tab is selected via click or keyboard navigation. */
  onValueChange: (value: TValue) => void;
  /** Accessible name for the `role="tablist"` container. */
  ariaLabel: string;
  /** Deterministic ID prefix pairing tabs and panels (`getTabPanelProps`). */
  idPrefix?: string | undefined;
  /**
   * Whether corresponding `role="tabpanel"` elements exist in the DOM.
   * Defaults to `Boolean(idPrefix)` so standalone segmented filters omit dangling
   * `aria-controls` attributes while paired tablists emit `aria-controls` automatically.
   */
  controlsPanels?: boolean | undefined;
  /**
   * Mobile layout strategy (`< 640px`):
   * - `'scroll'` (default): single-row horizontal scroll with hidden scrollbar
   * - `'wrap'`: wraps on mobile, horizontal scroll on `sm:+`
   * - `'wrap-all'`: wraps across all breakpoints
   * - `'grid-2'`: 2-column grid on mobile, inline flex row on `sm:+`
   * - `'grid-3'`: 3-column grid on mobile, inline flex row on `sm:+`
   */
  mobileLayout?: AccessibleTabBarMobileLayout | undefined;
  /**
   * `'automatic'` (default) selects tabs immediately on Arrow/Home/End focus.
   * `'manual'` moves focus on Arrow/Home/End and activates on Enter/Space.
   */
  activationMode?: "automatic" | "manual" | undefined;
  /** Visual presentation style (`'underline'` or `'pills'`). */
  variant?: "underline" | "pills" | undefined;
}

export interface TabPanelAriaProps {
  id: string;
  role: "tabpanel";
  "aria-labelledby": string;
  tabIndex: number;
  hidden: boolean;
}

/** Returns the deterministic DOM `id` for a tab button. */
export function getTabId(idPrefix: string, value: string): string {
  return `${idPrefix}-tab-${value}`;
}

/** Returns the deterministic DOM `id` for a tab panel. */
export function getTabPanelId(idPrefix: string, value: string): string {
  return `${idPrefix}-panel-${value}`;
}

/**
 * Computes WAI-ARIA `role="tabpanel"` props paired with `<AccessibleTabBar idPrefix={...} />`.
 */
export function getTabPanelProps(
  idPrefix: string,
  value: string,
  activeValue: string
): TabPanelAriaProps {
  const isActive = activeValue === value;
  return {
    id: getTabPanelId(idPrefix, value),
    role: "tabpanel",
    "aria-labelledby": getTabId(idPrefix, value),
    tabIndex: isActive ? 0 : -1,
    hidden: !isActive,
  };
}

function getNextEnabledTab<TValue extends string>(
  enabledTabs: ReadonlyArray<AccessibleTabItem<TValue>>,
  currentValue: TValue,
  key: string
): AccessibleTabItem<TValue> | null {
  if (enabledTabs.length === 0) {
    return null;
  }

  const currentIdx = enabledTabs.findIndex((t) => t.value === currentValue);
  const safeIdx = currentIdx === -1 ? 0 : currentIdx;

  switch (key) {
    case "ArrowRight":
      return enabledTabs.at((safeIdx + 1) % enabledTabs.length) ?? null;
    case "ArrowLeft":
      return enabledTabs.at((safeIdx - 1 + enabledTabs.length) % enabledTabs.length) ?? null;
    case "Home":
      return enabledTabs.at(0) ?? null;
    case "End":
      return enabledTabs.at(-1) ?? null;
    default:
      return null;
  }
}

function resolveNavigationKey(key: string, target: HTMLElement): string | null {
  if (key !== "ArrowRight" && key !== "ArrowLeft" && key !== "Home" && key !== "End") {
    return null;
  }
  const isRtl =
    typeof window !== "undefined" &&
    typeof window.getComputedStyle === "function" &&
    window.getComputedStyle(target).direction === "rtl";
  if (!isRtl) return key;
  if (key === "ArrowRight") return "ArrowLeft";
  if (key === "ArrowLeft") return "ArrowRight";
  return key;
}

function getBadgeVariantClass(variant: "underline" | "pills", isSelected: boolean): string {
  if (isSelected) {
    return "bg-current/15 text-current";
  }
  if (variant === "pills") {
    return "bg-background/80 text-muted-foreground";
  }
  return "bg-muted text-muted-foreground";
}

function getTabVariantClass(variant: "underline" | "pills", isSelected: boolean): string {
  if (variant === "pills") {
    return cn(
      "rounded-md",
      isSelected
        ? "bg-background text-foreground shadow-sm"
        : "text-muted-foreground hover:text-foreground"
    );
  }
  return cn(
    "-mb-px border-b-2",
    isSelected
      ? "border-primary text-foreground"
      : "border-transparent text-muted-foreground hover:border-border hover:text-foreground"
  );
}

function getMobileLayoutClass(layout: AccessibleTabBarMobileLayout): string {
  switch (layout) {
    case "wrap":
      return "flex w-full max-w-full flex-wrap items-center gap-1 sm:flex-nowrap sm:overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";
    case "wrap-all":
      return "flex w-full max-w-full flex-wrap items-center gap-1";
    case "grid-2":
      return "grid w-full grid-cols-2 gap-1 sm:flex sm:items-center";
    case "grid-3":
      return "grid w-full grid-cols-3 gap-1 sm:flex sm:items-center";
    case "scroll":
    default:
      return "flex w-full max-w-full items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";
  }
}

function scrollTabIntoView(el: HTMLButtonElement | null | undefined): void {
  if (el && typeof el.scrollIntoView === "function") {
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

function scrollTabHorizontallyWithinContainer(
  tablist: HTMLDivElement | null,
  tabEl: HTMLButtonElement | null | undefined
): void {
  if (!tablist || !tabEl || tablist.scrollWidth <= tablist.clientWidth) {
    return;
  }
  const listRect = tablist.getBoundingClientRect();
  const tabRect = tabEl.getBoundingClientRect();
  if (listRect.width === 0 && tabRect.width === 0) {
    return;
  }
  if (tabRect.left < listRect.left) {
    tablist.scrollLeft += tabRect.left - listRect.left;
  } else if (tabRect.right > listRect.right) {
    tablist.scrollLeft += tabRect.right - listRect.right;
  }
}

interface AccessibleTabButtonProps<TValue extends string> {
  tab: AccessibleTabItem<TValue>;
  prefix: string;
  isSelected: boolean;
  isTabbable: boolean;
  shouldEmitControls: boolean;
  variant: "underline" | "pills";
  registerButton: (value: TValue, el: HTMLButtonElement | null) => void;
  onSelect: (value: TValue) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>, tab: AccessibleTabItem<TValue>) => void;
}

function AccessibleTabButton<TValue extends string>({
  tab,
  prefix,
  isSelected,
  isTabbable,
  shouldEmitControls,
  variant,
  registerButton,
  onSelect,
  onKeyDown,
}: AccessibleTabButtonProps<TValue>) {
  return (
    <button
      ref={(el) => registerButton(tab.value, el)}
      type="button"
      role="tab"
      id={getTabId(prefix, tab.value)}
      aria-selected={isSelected}
      aria-controls={shouldEmitControls ? getTabPanelId(prefix, tab.value) : undefined}
      aria-disabled={tab.disabled || undefined}
      disabled={tab.disabled}
      tabIndex={isTabbable ? 0 : -1}
      data-state={isSelected ? "active" : "inactive"}
      data-testid={tab.testId}
      onClick={() => {
        if (!tab.disabled) {
          onSelect(tab.value);
        }
      }}
      onKeyDown={(event) => onKeyDown(event, tab)}
      className={cn(
        "inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap px-3.5 py-2 text-sm font-medium transition-colors",
        "focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
        getTabVariantClass(variant, isSelected)
      )}
    >
      {tab.icon ? (
        <span className="inline-flex shrink-0 items-center" aria-hidden="true">
          {tab.icon}
        </span>
      ) : null}
      <span>{tab.label}</span>
      {tab.badge !== undefined && tab.badge !== null ? (
        <span
          data-slot="tab-badge"
          data-active={isSelected ? "true" : "false"}
          className={cn(
            "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
            getBadgeVariantClass(variant, isSelected)
          )}
        >
          {tab.badge}
        </span>
      ) : null}
    </button>
  );
}

/**
 * WAI-ARIA compliant tab bar with roving `tabIndex`, `ArrowLeft`/`ArrowRight`/`Home`/`End`
 * keyboard navigation, disabled-tab skipping, `>= 44px` touch targets, responsive mobile
 * layouts (`scroll` | `wrap` | `wrap-all` | `grid-2` | `grid-3`), active-tab `scrollIntoView`,
 * optional `controlsPanels` guard, and semantic design tokens.
 */
export function AccessibleTabBar<TValue extends string = string>({
  tabs,
  value,
  onValueChange,
  ariaLabel,
  idPrefix,
  controlsPanels,
  mobileLayout = "scroll",
  activationMode = "automatic",
  variant = "underline",
  className,
  ...props
}: AccessibleTabBarProps<TValue>) {
  const generatedId = React.useId();
  const prefix = idPrefix ?? generatedId;
  const shouldEmitControls = controlsPanels ?? Boolean(idPrefix);

  const tablistRef = React.useRef<HTMLDivElement | null>(null);
  const buttonRefs = React.useRef<Map<string, HTMLButtonElement | null>>(new Map());
  const prevValueRef = React.useRef<TValue>(value);
  const enabledTabs = React.useMemo(() => tabs.filter((tab) => !tab.disabled), [tabs]);

  const activeIsEnabled = enabledTabs.some((tab) => tab.value === value);
  const tabbableValue = activeIsEnabled ? value : (enabledTabs.at(0)?.value ?? null);

  React.useEffect(() => {
    const activeEl = buttonRefs.current.get(value);
    if (prevValueRef.current !== value) {
      prevValueRef.current = value;
      scrollTabIntoView(activeEl);
    } else {
      scrollTabHorizontallyWithinContainer(tablistRef.current, activeEl);
    }
  }, [value]);

  const registerButton = React.useCallback((tabValue: TValue, el: HTMLButtonElement | null) => {
    if (el) buttonRefs.current.set(tabValue, el);
    else buttonRefs.current.delete(tabValue);
  }, []);

  const selectTab = React.useCallback(
    (nextValue: TValue) => {
      if (nextValue !== value) onValueChange(nextValue);
    },
    [onValueChange, value]
  );

  const handleKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    tab: AccessibleTabItem<TValue>
  ) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;

    const navKey = resolveNavigationKey(event.key, event.currentTarget);
    if (navKey) {
      const target = getNextEnabledTab(enabledTabs, tab.value, navKey);
      if (!target) return;
      event.preventDefault();
      const targetEl = buttonRefs.current.get(target.value);
      targetEl?.focus();
      scrollTabIntoView(targetEl);
      if (activationMode === "automatic") selectTab(target.value);
      return;
    }

    if (activationMode === "manual" && (event.key === "Enter" || event.key === " ") && !tab.disabled) {
      event.preventDefault();
      selectTab(tab.value);
    }
  };

  const containerVariantClass =
    variant === "pills"
      ? "rounded-lg bg-muted p-1 text-muted-foreground"
      : "border-b border-border";

  return (
    <div
      ref={tablistRef}
      role="tablist"
      aria-label={ariaLabel}
      aria-orientation="horizontal"
      data-mobile-layout={mobileLayout}
      className={cn(getMobileLayoutClass(mobileLayout), containerVariantClass, className)}
      {...props}
    >
      {tabs.map((tab) => (
        <AccessibleTabButton
          key={tab.value}
          tab={tab}
          prefix={prefix}
          isSelected={tab.value === value}
          isTabbable={tab.value === tabbableValue && !tab.disabled}
          shouldEmitControls={shouldEmitControls}
          variant={variant}
          registerButton={registerButton}
          onSelect={selectTab}
          onKeyDown={handleKeyDown}
        />
      ))}
    </div>
  );
}
