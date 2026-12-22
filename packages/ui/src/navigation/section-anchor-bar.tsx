"use client";

import * as React from "react";
import { cn } from "../lib/utils";

export interface SectionAnchorItem {
  /** Target section DOM element `id` (without leading `#`). */
  id: string;
  /** Visible jump-link label. */
  label: React.ReactNode;
  /** Optional trailing count or status badge. */
  badge?: React.ReactNode | undefined;
  /** Disables interaction for this anchor button. */
  disabled?: boolean | undefined;
}

export interface SectionAnchorBarProps
  extends Omit<React.HTMLAttributes<HTMLElement>, "onSelect"> {
  /** Ordered list of section jump-link targets. */
  items: ReadonlyArray<SectionAnchorItem>;
  /** Controlled active section `id`. */
  activeId?: string | undefined;
  /** Initial active section `id` when uncontrolled. */
  defaultActiveId?: string | undefined;
  /** Invoked when a user selects a section jump link. */
  onSelect?: ((id: string) => void) | undefined;
  /** Accessible `<nav>` landmark label. Default: `"Page sections"`. */
  ariaLabel?: string | undefined;
  /** Pin the bar to the top of its scroll container (`sticky top-0 z-20`). Default: `true`. */
  sticky?: boolean | undefined;
  /** Optional trailing slot rendered on the right edge of the bar. */
  trailingSlot?: React.ReactNode | undefined;
  /** Enable SSR-guarded `IntersectionObserver` scroll-spy tracking sections by DOM `id`. Default: `false`. */
  scrollSpy?: boolean | undefined;
  /** `IntersectionObserver` `rootMargin` used when `scrollSpy` is enabled. Default: `"-20% 0px -70% 0px"`. */
  scrollSpyRootMargin?: string | undefined;
  /** Invoked when scroll-spy resolves a new visible section `id`. */
  onActiveIdChange?: ((id: string) => void) | undefined;
  /** Smoothly scroll the matching DOM element (`document.getElementById(id)`) into view on click. Default: `false`. */
  scrollToTarget?: boolean | undefined;
}

function scrollSectionElementIntoView(id: string): void {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  const target = document.getElementById(id);
  if (!target || typeof target.scrollIntoView !== "function") return;
  const prefersReduced =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ behavior: prefersReduced ? "auto" : "smooth", block: "start" });
}

function getNextEnabledAnchor(
  enabledItems: ReadonlyArray<SectionAnchorItem>,
  currentId: string,
  key: string
): SectionAnchorItem | null {
  if (enabledItems.length === 0) return null;
  const idx = enabledItems.findIndex((item) => item.id === currentId);
  const safeIdx = idx === -1 ? 0 : idx;
  switch (key) {
    case "ArrowRight":
      return enabledItems.at((safeIdx + 1) % enabledItems.length) ?? null;
    case "ArrowLeft":
      return enabledItems.at((safeIdx - 1 + enabledItems.length) % enabledItems.length) ?? null;
    case "Home":
      return enabledItems.at(0) ?? null;
    case "End":
      return enabledItems.at(-1) ?? null;
    default:
      return null;
  }
}

function useSectionScrollSpy({
  enabled,
  items,
  rootMargin,
  onChange,
}: {
  enabled: boolean;
  items: ReadonlyArray<SectionAnchorItem>;
  rootMargin: string;
  onChange: (id: string) => void;
}): void {
  const onChangeRef = React.useRef(onChange);
  React.useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const itemIdsKey = React.useMemo(
    () =>
      items
        .filter((item) => !item.disabled)
        .map((item) => item.id)
        .join("\0"),
    [items]
  );

  React.useEffect(() => {
    if (
      !enabled ||
      typeof window === "undefined" ||
      typeof document === "undefined" ||
      typeof IntersectionObserver === "undefined"
    ) {
      return;
    }

    const ids = itemIdsKey ? itemIdsKey.split("\0") : [];
    const elements = ids
      .map((id) => ({ id, el: document.getElementById(id) }))
      .filter((entry): entry is { id: string; el: HTMLElement } => entry.el !== null);
    if (elements.length === 0) return;

    const visibleIds = new Set<string>();
    let observer: IntersectionObserver;
    try {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const targetId = entry.target.id;
            if (!targetId) continue;
            if (entry.isIntersecting) visibleIds.add(targetId);
            else visibleIds.delete(targetId);
          }
          const firstVisible = ids.find((id) => visibleIds.has(id));
          if (firstVisible) onChangeRef.current(firstVisible);
        },
        { rootMargin }
      );
    } catch {
      return;
    }

    for (const { el } of elements) observer.observe(el);
    return () => observer.disconnect();
  }, [enabled, itemIdsKey, rootMargin]);
}

function AnchorPillButton({
  item,
  active,
  registerButton,
  onSelect,
  onKeyDown,
}: {
  item: SectionAnchorItem;
  active: boolean;
  registerButton: (id: string, el: HTMLButtonElement | null) => void;
  onSelect: () => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      ref={(el) => registerButton(item.id, el)}
      type="button"
      disabled={item.disabled}
      aria-current={active ? "location" : undefined}
      data-slot="section-anchor-item"
      data-active={active ? "true" : "false"}
      onClick={onSelect}
      onKeyDown={onKeyDown}
      className={cn(
        "inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-medium transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
        active
          ? "bg-primary text-primary-foreground shadow-sm"
          : "text-muted-foreground hover:bg-abeta-accent-hover hover:text-abeta-accent-hover-foreground"
      )}
    >
      <span>{item.label}</span>
      {item.badge !== undefined && item.badge !== null ? (
        <span
          data-slot="section-anchor-badge"
          className={cn(
            "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
            active ? "bg-current/15 text-current" : "bg-muted text-muted-foreground"
          )}
        >
          {item.badge}
        </span>
      ) : null}
    </button>
  );
}

/**
 * Sticky horizontal scrollable section jump-link navigation bar with `aria-current="location"`,
 * optional SSR-guarded `IntersectionObserver` scroll-spy, `>= 44px` touch targets,
 * keyboard arrow navigation, and semantic design tokens.
 */
export const SectionAnchorBar = React.forwardRef<HTMLElement, SectionAnchorBarProps>(
  function SectionAnchorBar(
    {
      items,
      activeId: controlledActiveId,
      defaultActiveId,
      onSelect,
      ariaLabel = "Page sections",
      sticky = true,
      trailingSlot,
      scrollSpy = false,
      scrollSpyRootMargin = "-20% 0px -70% 0px",
      onActiveIdChange,
      scrollToTarget = false,
      className,
      "aria-label": ariaLabelProp,
      ...props
    },
    ref
  ) {
    const [uncontrolledActiveId, setUncontrolledActiveId] = React.useState<string>(
      defaultActiveId ?? items.find((item) => !item.disabled)?.id ?? ""
    );
    const isControlled = controlledActiveId !== undefined;
    const resolvedActiveId = isControlled ? controlledActiveId : uncontrolledActiveId;
    const prevActiveIdRef = React.useRef<string>(resolvedActiveId);
    const buttonRefs = React.useRef<Map<string, HTMLButtonElement>>(new Map());
    const enabledItems = React.useMemo(() => items.filter((item) => !item.disabled), [items]);

    const registerButton = React.useCallback((id: string, el: HTMLButtonElement | null) => {
      if (el) buttonRefs.current.set(id, el);
      else buttonRefs.current.delete(id);
    }, []);

    const handleSpyChange = React.useCallback(
      (nextId: string) => {
        if (!isControlled) setUncontrolledActiveId(nextId);
        onActiveIdChange?.(nextId);
      },
      [isControlled, onActiveIdChange]
    );

    useSectionScrollSpy({ enabled: scrollSpy, items, rootMargin: scrollSpyRootMargin, onChange: handleSpyChange });

    React.useEffect(() => {
      if (prevActiveIdRef.current === resolvedActiveId) return;
      prevActiveIdRef.current = resolvedActiveId;
      const activeEl = resolvedActiveId ? buttonRefs.current.get(resolvedActiveId) : undefined;
      if (activeEl && typeof activeEl.scrollIntoView === "function") {
        activeEl.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    }, [resolvedActiveId]);

    const handleSelect = (item: SectionAnchorItem) => {
      if (item.disabled) return;
      if (!isControlled) setUncontrolledActiveId(item.id);
      onSelect?.(item.id);
      if (scrollToTarget) scrollSectionElementIntoView(item.id);
    };

    const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, item: SectionAnchorItem) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const target = getNextEnabledAnchor(enabledItems, item.id, event.key);
      if (!target) return;
      event.preventDefault();
      buttonRefs.current.get(target.id)?.focus();
    };

    return (
      <nav
        ref={ref}
        aria-label={ariaLabelProp ?? ariaLabel}
        data-slot="section-anchor-bar"
        data-sticky={sticky ? "true" : "false"}
        className={cn(
          "w-full border-b border-border bg-background/95 backdrop-blur-sm",
          sticky && "sticky top-0 z-20",
          className
        )}
        {...props}
      >
        <div className="flex w-full min-w-0 items-center justify-between gap-2 px-1 py-1.5">
          <ul className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {items.map((item) => (
              <li key={item.id} className="shrink-0">
                <AnchorPillButton
                  item={item}
                  active={resolvedActiveId === item.id}
                  registerButton={registerButton}
                  onSelect={() => handleSelect(item)}
                  onKeyDown={(event) => handleKeyDown(event, item)}
                />
              </li>
            ))}
          </ul>
          {trailingSlot ? (
            <div data-slot="section-anchor-trailing" className="flex shrink-0 items-center gap-2">
              {trailingSlot}
            </div>
          ) : null}
        </div>
      </nav>
    );
  }
);
SectionAnchorBar.displayName = "SectionAnchorBar";
