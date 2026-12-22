"use client";

import * as React from "react";
import { cn } from "../lib/utils";

export interface ComposerCommandItem {
  /** Unique identifier for the command or mention option. */
  id: string;
  /** Primary display label. */
  label: string;
  /** Optional secondary preview or helper text. */
  description?: string | undefined;
  /** Optional command alias or trigger token (e.g. `"/summary"`, `"@alex"`). */
  shortcut?: string | undefined;
  /** Optional group name; when set on any item, items are rendered inside ARIA `role="group"` sections. */
  group?: string | undefined;
  /** Optional leading icon or avatar element. */
  icon?: React.ReactNode | undefined;
  /** Optional trailing metadata or badge element. */
  trailing?: React.ReactNode | undefined;
  /** Disables selection and skips the item during keyboard navigation. */
  disabled?: boolean | undefined;
}

export interface ComposerCommandMenuProps<TItem extends ComposerCommandItem = ComposerCommandItem>
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onSelect"> {
  /** Items rendered in the command or mention listbox. */
  items: ReadonlyArray<TItem>;
  /** Controlled zero-based active option index in visual order. */
  activeIndex?: number | undefined;
  /** Initial active index when uncontrolled. Default: `0`. */
  defaultActiveIndex?: number | undefined;
  /** Invoked when keyboard navigation or pointer hover moves the highlighted option. */
  onActiveIndexChange?: ((index: number) => void) | undefined;
  /** Invoked when an enabled option is chosen via click or `Enter`. */
  onSelect: (item: TItem, index: number) => void;
  /** Optional callback invoked when `Escape` is pressed. */
  onDismiss?: (() => void) | undefined;
  /** Accessible name for the `role="listbox"` container. Default: `"Command menu"`. */
  ariaLabel?: string | undefined;
  /** Content rendered when `items` is empty. Default: `"No matching commands"`. */
  emptyMessage?: React.ReactNode | undefined;
  /** Visual presentation (`"floating"` elevated popover or `"inline"` embedded container). Default: `"floating"`. */
  placement?: "floating" | "inline" | undefined;
  /** Group heading applied to ungrouped items when mixed with grouped items. Default: `"Other"`. */
  ungroupedLabel?: string | undefined;
  /** Enable keyboard navigation (`ArrowUp`/`ArrowDown`/`Home`/`End`/`Enter`/`Escape`) directly on the listbox. Default: `true`. */
  enableKeyboardNavigation?: boolean | undefined;
}

interface IndexedItem<TItem extends ComposerCommandItem> {
  item: TItem;
  flatIndex: number;
}

interface CommandGroupBucket<TItem extends ComposerCommandItem> {
  groupLabel: string;
  entries: IndexedItem<TItem>[];
}

type NavDirection = "next" | "prev" | "first" | "last";

/** Deterministic DOM `id` for an option inside `ComposerCommandMenu`, suitable for `aria-activedescendant`. */
export function getComposerCommandOptionId(menuId: string, index: number): string {
  return `${menuId}-option-${index}`;
}

function buildOrderedEntries<TItem extends ComposerCommandItem>(
  items: ReadonlyArray<TItem>,
  ungroupedLabel: string
): {
  isGrouped: boolean;
  ordered: IndexedItem<TItem>[];
  groups: CommandGroupBucket<TItem>[];
} {
  const hasGroup = items.some((item) => Boolean(item.group?.trim()));
  if (!hasGroup) {
    return {
      isGrouped: false,
      ordered: items.map((item, flatIndex) => ({ item, flatIndex })),
      groups: [],
    };
  }

  const map = new Map<string, TItem[]>();
  for (const item of items) {
    const label = item.group?.trim() || ungroupedLabel;
    const bucket = map.get(label);
    if (bucket) bucket.push(item);
    else map.set(label, [item]);
  }

  const ordered: IndexedItem<TItem>[] = [];
  const groups: CommandGroupBucket<TItem>[] = [];
  let cursor = 0;
  for (const [groupLabel, bucketItems] of map.entries()) {
    const entries: IndexedItem<TItem>[] = [];
    for (const item of bucketItems) {
      const entry = { item, flatIndex: cursor };
      ordered.push(entry);
      entries.push(entry);
      cursor += 1;
    }
    groups.push({ groupLabel, entries });
  }
  return { isGrouped: true, ordered, groups };
}

function resolveNavDirection(key: string): NavDirection | null {
  switch (key) {
    case "ArrowDown":
      return "next";
    case "ArrowUp":
      return "prev";
    case "Home":
      return "first";
    case "End":
      return "last";
    default:
      return null;
  }
}

function findLastEnabledIndex<TItem extends ComposerCommandItem>(
  ordered: ReadonlyArray<IndexedItem<TItem>>
): number {
  for (let i = ordered.length - 1; i >= 0; i -= 1) {
    if (!ordered.at(i)?.item.disabled) return i;
  }
  return -1;
}

function findNextEnabledIndex<TItem extends ComposerCommandItem>(
  ordered: ReadonlyArray<IndexedItem<TItem>>,
  currentIndex: number,
  direction: NavDirection
): number {
  const count = ordered.length;
  if (count === 0) return -1;
  if (direction === "first") return ordered.findIndex((entry) => !entry.item.disabled);
  if (direction === "last") return findLastEnabledIndex(ordered);

  const delta = direction === "next" ? 1 : -1;
  const fallbackStart = direction === "next" ? -1 : 0;
  const start = currentIndex >= 0 && currentIndex < count ? currentIndex : fallbackStart;
  for (let step = 1; step <= count; step += 1) {
    const candidate = (start + delta * step + count * 2) % count;
    if (!ordered.at(candidate)?.item.disabled) return candidate;
  }
  return -1;
}

function resolveEnabledActiveIndex<TItem extends ComposerCommandItem>(
  ordered: ReadonlyArray<IndexedItem<TItem>>,
  rawIndex: number
): number {
  if (ordered.length === 0) return -1;
  const clamped = Math.max(0, Math.min(rawIndex, ordered.length - 1));
  if (!ordered.at(clamped)?.item.disabled) return clamped;
  return findNextEnabledIndex(ordered, -1, "next");
}

function handleMenuKeyDown<TItem extends ComposerCommandItem>(
  event: React.KeyboardEvent<HTMLDivElement>,
  params: {
    ordered: ReadonlyArray<IndexedItem<TItem>>;
    activeIndex: number;
    setActive: (nextIndex: number) => void;
    onSelect: (item: TItem, index: number) => void;
    onDismiss?: (() => void) | undefined;
  }
): void {
  if (event.key === "Escape") {
    event.preventDefault();
    params.onDismiss?.();
    return;
  }
  const direction = resolveNavDirection(event.key);
  if (direction) {
    event.preventDefault();
    const next = findNextEnabledIndex(params.ordered, params.activeIndex, direction);
    if (next !== -1) params.setActive(next);
    return;
  }
  if (event.key === "Enter") {
    const current = params.ordered.at(params.activeIndex);
    if (current && !current.item.disabled) {
      event.preventDefault();
      params.onSelect(current.item, current.flatIndex);
    }
  }
}

function useActiveOptionScroll(activeIndex: number) {
  const optionRefs = React.useRef<Map<number, HTMLButtonElement>>(new Map());
  const registerOption = React.useCallback((index: number, el: HTMLButtonElement | null) => {
    if (el) optionRefs.current.set(index, el);
    else optionRefs.current.delete(index);
  }, []);

  React.useEffect(() => {
    if (activeIndex < 0) return;
    const el = optionRefs.current.get(activeIndex);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex]);

  return registerOption;
}

function CommandOptionRow<TItem extends ComposerCommandItem>({
  entry,
  optionId,
  active,
  registerOption,
  onHover,
  onSelect,
}: {
  entry: IndexedItem<TItem>;
  optionId: string;
  active: boolean;
  registerOption: (index: number, el: HTMLButtonElement | null) => void;
  onHover: () => void;
  onSelect: () => void;
}) {
  const { item, flatIndex } = entry;
  const isActive = active && !item.disabled;
  const secondaryTextClass = isActive
    ? "text-abeta-accent-hover-foreground/80"
    : "text-muted-foreground";
  return (
    <button
      ref={(el) => registerOption(flatIndex, el)}
      id={optionId}
      type="button"
      role="option"
      tabIndex={-1}
      disabled={item.disabled}
      aria-selected={isActive}
      aria-disabled={item.disabled || undefined}
      data-slot="composer-command-option"
      data-active={isActive ? "true" : "false"}
      onMouseDown={(event) => event.preventDefault()}
      onMouseEnter={() => {
        if (!item.disabled) onHover();
      }}
      onClick={() => {
        if (!item.disabled) onSelect();
      }}
      className={cn(
        "flex min-h-11 w-full cursor-pointer items-start justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors sm:min-h-9",
        "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        isActive
          ? "bg-abeta-accent-hover text-abeta-accent-hover-foreground"
          : "text-popover-foreground hover:bg-abeta-accent-hover hover:text-abeta-accent-hover-foreground"
      )}
    >
      <span className="flex min-w-0 flex-1 items-start gap-2">
        {item.icon ? (
          <span
            className={cn("mt-0.5 inline-flex shrink-0 items-center", secondaryTextClass)}
            aria-hidden="true"
          >
            {item.icon}
          </span>
        ) : null}
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-sm font-medium">{item.label}</span>
            {item.shortcut ? (
              <span
                className={cn(
                  "shrink-0 rounded px-1.5 py-0.5 font-mono text-xs",
                  isActive ? "bg-current/10 text-current" : "bg-muted text-muted-foreground"
                )}
              >
                {item.shortcut}
              </span>
            ) : null}
          </span>
          {item.description ? (
            <span className={cn("mt-0.5 block truncate text-xs", secondaryTextClass)}>
              {item.description}
            </span>
          ) : null}
        </span>
      </span>
      {item.trailing ? (
        <span className={cn("shrink-0 text-xs", secondaryTextClass)}>{item.trailing}</span>
      ) : null}
    </button>
  );
}

interface OptionRowsSharedProps<TItem extends ComposerCommandItem> {
  menuId: string;
  activeIndex: number;
  registerOption: (index: number, el: HTMLButtonElement | null) => void;
  onHover: (index: number) => void;
  onSelect: (item: TItem, index: number) => void;
}

function CommandOptionRows<TItem extends ComposerCommandItem>({
  entries,
  menuId,
  activeIndex,
  registerOption,
  onHover,
  onSelect,
}: OptionRowsSharedProps<TItem> & { entries: ReadonlyArray<IndexedItem<TItem>> }) {
  return (
    <>
      {entries.map((entry) => (
        <CommandOptionRow
          key={entry.item.id}
          entry={entry}
          optionId={getComposerCommandOptionId(menuId, entry.flatIndex)}
          active={entry.flatIndex === activeIndex}
          registerOption={registerOption}
          onHover={() => onHover(entry.flatIndex)}
          onSelect={() => onSelect(entry.item, entry.flatIndex)}
        />
      ))}
    </>
  );
}

function CommandOptionList<TItem extends ComposerCommandItem>({
  isGrouped,
  ordered,
  groups,
  ...shared
}: OptionRowsSharedProps<TItem> & {
  isGrouped: boolean;
  ordered: ReadonlyArray<IndexedItem<TItem>>;
  groups: ReadonlyArray<CommandGroupBucket<TItem>>;
}) {
  if (!isGrouped) {
    return (
      <div role="presentation" className="space-y-0.5">
        <CommandOptionRows entries={ordered} {...shared} />
      </div>
    );
  }

  return (
    <div role="presentation" className="space-y-2">
      {groups.map((grp, groupIdx) => {
        const headingId = `${shared.menuId}-group-${groupIdx}`;
        return (
          <div
            key={grp.groupLabel}
            role="group"
            aria-labelledby={headingId}
            className="space-y-0.5"
          >
            <div
              id={headingId}
              role="presentation"
              className="px-2.5 pb-1 pt-0.5 text-xs font-semibold text-muted-foreground"
            >
              {grp.groupLabel}
            </div>
            <CommandOptionRows entries={grp.entries} {...shared} />
          </div>
        );
      })}
    </div>
  );
}

/**
 * Accessible floating or inline slash-command and mention autocomplete listbox
 * (`role="listbox"`, `role="option"`, `aria-selected`, keyboard navigation, grouped/flat display,
 * and WCAG AA `bg-abeta-accent-hover` highlight tokens).
 */
export function ComposerCommandMenu<TItem extends ComposerCommandItem = ComposerCommandItem>({
  items,
  activeIndex: controlledActiveIndex,
  defaultActiveIndex = 0,
  onActiveIndexChange,
  onSelect,
  onDismiss,
  ariaLabel = "Command menu",
  emptyMessage = "No matching commands",
  placement = "floating",
  ungroupedLabel = "Other",
  enableKeyboardNavigation = true,
  id: idProp,
  className,
  onKeyDown: userOnKeyDown,
  ...props
}: ComposerCommandMenuProps<TItem>) {
  const generatedId = React.useId();
  const menuId = idProp ?? generatedId;

  const { isGrouped, ordered, groups } = React.useMemo(
    () => buildOrderedEntries(items, ungroupedLabel),
    [items, ungroupedLabel]
  );

  const [uncontrolledIndex, setUncontrolledIndex] = React.useState<number>(defaultActiveIndex);
  const isControlled = controlledActiveIndex !== undefined;
  const rawActiveIndex = isControlled ? controlledActiveIndex : uncontrolledIndex;
  const clampedActiveIndex = resolveEnabledActiveIndex(ordered, rawActiveIndex);

  const registerOption = useActiveOptionScroll(clampedActiveIndex);
  const setActive = React.useCallback(
    (nextIndex: number) => {
      if (!isControlled) setUncontrolledIndex(nextIndex);
      onActiveIndexChange?.(nextIndex);
    },
    [isControlled, onActiveIndexChange]
  );

  const activeEntry = clampedActiveIndex >= 0 ? ordered.at(clampedActiveIndex) : undefined;
  const activeDescendantId =
    activeEntry && !activeEntry.item.disabled
      ? getComposerCommandOptionId(menuId, activeEntry.flatIndex)
      : undefined;

  const containerClasses = cn(
    "max-h-72 w-full overflow-y-auto rounded-xl border border-border bg-popover p-1.5 text-popover-foreground",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    placement === "floating" ? "shadow-md" : "shadow-none",
    className
  );

  if (ordered.length === 0) {
    return (
      <div
        id={menuId}
        role="status"
        aria-live="polite"
        aria-label={ariaLabel}
        data-slot="composer-command-menu"
        data-placement={placement}
        data-empty="true"
        className={containerClasses}
        {...props}
      >
        <p className="px-2.5 py-2 text-xs text-muted-foreground">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div
      id={menuId}
      role="listbox"
      aria-label={ariaLabel}
      aria-activedescendant={activeDescendantId}
      data-slot="composer-command-menu"
      data-placement={placement}
      tabIndex={enableKeyboardNavigation ? 0 : undefined}
      onKeyDown={(event) => {
        userOnKeyDown?.(event);
        if (!event.defaultPrevented && enableKeyboardNavigation) {
          handleMenuKeyDown(event, {
            ordered,
            activeIndex: clampedActiveIndex,
            setActive,
            onSelect,
            onDismiss,
          });
        }
      }}
      className={containerClasses}
      {...props}
    >
      <CommandOptionList
        menuId={menuId}
        isGrouped={isGrouped}
        ordered={ordered}
        groups={groups}
        activeIndex={clampedActiveIndex}
        registerOption={registerOption}
        onHover={setActive}
        onSelect={onSelect}
      />
    </div>
  );
}
