"use client";

import * as React from "react";

import { Slot, useComposedRef } from "../internal/slot";
import {
  moveRovingFocus,
  useControllableState,
  useEnabledRovingValues,
} from "../lib/primitive-utils";
import { cn } from "../lib/utils";

export interface TabsProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "dir"> {
  /** Controlled value of the currently active tab. */
  value?: string | undefined;
  /** Default active tab value when uncontrolled. */
  defaultValue?: string | undefined;
  /** Event handler called when the active tab changes. */
  onValueChange?: ((value: string) => void) | undefined;
  /** Layout orientation of the tabs. Defaults to `"horizontal"`. */
  orientation?: "horizontal" | "vertical" | undefined;
  /** Reading direction (`"ltr"` or `"rtl"`). */
  dir?: "ltr" | "rtl" | undefined;
  /**
   * When `"automatic"`, focusing a tab activates it immediately.
   * When `"manual"`, tabs activate on click, Enter, or Space.
   * Defaults to `"automatic"`.
   */
  activationMode?: "automatic" | "manual" | undefined;
}

interface TabsContextValue {
  baseId: string;
  value: string | undefined;
  onValueChange: (value: string) => void;
  orientation: "horizontal" | "vertical";
  dir?: "ltr" | "rtl" | undefined;
  activationMode: "automatic" | "manual";
}

const TabsContext = React.createContext<TabsContextValue | null>(null);

interface TabsListContextValue {
  listId: string;
  loop: boolean;
  activeTabStop: string | null;
  hasSyncedItems: boolean;
  syncEnabledValues: () => void;
  listRef: React.RefObject<HTMLDivElement | null>;
}

const TabsListContext = React.createContext<TabsListContextValue | null>(null);

function encodeTabIdSegment(value: string): string {
  return encodeURIComponent(value);
}

function makeTriggerId(baseId: string, value: string): string {
  return `${baseId}-trigger-${encodeTabIdSegment(value)}`;
}

function makeContentId(baseId: string, value: string): string {
  return `${baseId}-content-${encodeTabIdSegment(value)}`;
}

const Tabs = React.forwardRef<HTMLDivElement, TabsProps>(
  (
    {
      value: valueProp,
      defaultValue,
      onValueChange,
      orientation = "horizontal",
      dir,
      activationMode = "automatic",
      ...props
    },
    ref
  ) => {
    const [value, setValue] = useControllableState<string | undefined>({
      prop: valueProp,
      defaultProp: defaultValue,
      onChange: (next) => {
        if (next !== undefined) {
          onValueChange?.(next);
        }
      },
    });
    const baseId = React.useId();

    const handleValueChange = React.useCallback(
      (nextValue: string) => {
        setValue(nextValue);
      },
      [setValue]
    );

    const contextValue = React.useMemo<TabsContextValue>(
      () => ({
        baseId,
        value,
        onValueChange: handleValueChange,
        orientation,
        dir,
        activationMode,
      }),
      [baseId, value, handleValueChange, orientation, dir, activationMode]
    );

    return (
      <TabsContext.Provider value={contextValue}>
        <div
          ref={ref}
          dir={dir}
          data-orientation={orientation}
          {...props}
        />
      </TabsContext.Provider>
    );
  }
);
Tabs.displayName = "Tabs";

export interface TabsListProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Whether keyboard focus loops from the last tab back to the first. Defaults to `true`. */
  loop?: boolean | undefined;
}

const TabsList = React.forwardRef<HTMLDivElement, TabsListProps>(
  ({ className, loop = true, ...props }, ref) => {
    const tabs = React.useContext(TabsContext);
    const listId = React.useId();
    const listRef = React.useRef<HTMLDivElement | null>(null);
    const composedRef = useComposedRef(ref, listRef);
    const orientation = tabs?.orientation ?? "horizontal";

    const { enabledValues, syncEnabledValues } = useEnabledRovingValues(
      listRef,
      '[role="tab"]',
      "data-abeta-tabs-list",
      listId
    );

    const hasSyncedItems = enabledValues.length > 0;
    const activeTabStop =
      tabs?.value !== undefined && enabledValues.includes(tabs.value)
        ? tabs.value
        : (enabledValues.at(0) ?? null);

    const listContext = React.useMemo<TabsListContextValue>(
      () => ({
        listId,
        loop,
        activeTabStop,
        hasSyncedItems,
        syncEnabledValues,
        listRef,
      }),
      [listId, loop, activeTabStop, hasSyncedItems, syncEnabledValues]
    );

    return (
      <TabsListContext.Provider value={listContext}>
        <div
          ref={composedRef}
          role="tablist"
          aria-orientation={orientation}
          data-orientation={orientation}
          className={cn(
            "inline-flex h-9 items-center justify-center rounded-lg bg-muted p-1 text-muted-foreground",
            className
          )}
          {...props}
        />
      </TabsListContext.Provider>
    );
  }
);
TabsList.displayName = "TabsList";

export interface TabsTriggerProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Unique value linking this trigger to its corresponding `TabsContent`. */
  value: string;
  /** Render the trigger merged onto its child element. */
  asChild?: boolean | undefined;
}

function resolveTabTriggerTabIndex(
  tabIndexProp: number | undefined,
  disabled: boolean,
  isSelected: boolean,
  tabs: TabsContextValue | null,
  list: TabsListContextValue | null,
  value: string
): number {
  if (tabIndexProp !== undefined) return tabIndexProp;
  if (disabled) return -1;
  if (list?.hasSyncedItems) {
    return list.activeTabStop === value ? 0 : -1;
  }
  return isSelected || tabs?.value === undefined ? 0 : -1;
}

function handleTabTriggerKeyDown(
  event: React.KeyboardEvent<HTMLButtonElement>,
  {
    disabled,
    isSelected,
    value,
    orientation,
    tabs,
    list,
  }: {
    disabled: boolean;
    isSelected: boolean;
    value: string;
    orientation: "horizontal" | "vertical";
    tabs: TabsContextValue | null;
    list: TabsListContextValue | null;
  }
): void {
  if (event.defaultPrevented || disabled) return;

  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    if (!isSelected) {
      tabs?.onValueChange(value);
    }
    return;
  }

  if (!list) return;
  const target = moveRovingFocus(
    list.listRef.current,
    event.currentTarget,
    event.key,
    {
      selector: '[role="tab"]',
      scope: {
        attr: "data-abeta-tabs-list",
        value: list.listId,
      },
      orientation,
      dir: tabs?.dir,
      loop: list.loop,
    }
  );
  if (target) {
    event.preventDefault();
  }
}

const TabsTrigger = React.forwardRef<HTMLButtonElement, TabsTriggerProps>(
  (
    {
      className,
      value,
      disabled = false,
      asChild = false,
      onMouseDown,
      onClick,
      onKeyDown,
      onFocus,
      onBlur,
      tabIndex: tabIndexProp,
      ...props
    },
    ref
  ) => {
    const tabs = React.useContext(TabsContext);
    const list = React.useContext(TabsListContext);
    const skipNextFocusRef = React.useRef(false);
    const skipNextClickRef = React.useRef(false);

    const isSelected = tabs?.value === value;
    const orientation = tabs?.orientation ?? "horizontal";
    const triggerId = tabs ? makeTriggerId(tabs.baseId, value) : undefined;
    const contentId = tabs ? makeContentId(tabs.baseId, value) : undefined;
    const Comp = asChild ? Slot : "button";

    const syncEnabledValues = list?.syncEnabledValues;
    React.useEffect(() => {
      syncEnabledValues?.();
      return () => {
        syncEnabledValues?.();
      };
    }, [syncEnabledValues, value, disabled]);

    const computedTabIndex = resolveTabTriggerTabIndex(
      tabIndexProp,
      disabled,
      isSelected,
      tabs,
      list,
      value
    );

    return (
      <Comp
        ref={ref}
        type={asChild ? undefined : "button"}
        role="tab"
        id={triggerId}
        aria-selected={isSelected}
        aria-controls={contentId}
        aria-disabled={asChild && disabled ? true : undefined}
        data-state={isSelected ? "active" : "inactive"}
        data-disabled={disabled ? "" : undefined}
        data-orientation={orientation}
        data-roving-value={value}
        data-abeta-tabs-list={list?.listId ?? ""}
        disabled={asChild ? undefined : disabled}
        tabIndex={computedTabIndex}
        className={cn(
          "inline-flex items-center justify-center whitespace-nowrap rounded-md px-3 py-1 text-sm font-medium ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow",
          className
        )}
        onMouseDown={(event: React.MouseEvent<HTMLButtonElement>) => {
          onMouseDown?.(event);
          if (disabled) {
            event.preventDefault();
            return;
          }
          if (
            !event.defaultPrevented &&
            event.button === 0 &&
            !event.ctrlKey
          ) {
            skipNextFocusRef.current = true;
            skipNextClickRef.current = true;
            if (!isSelected) {
              tabs?.onValueChange(value);
            }
          }
        }}
        onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
          const wasPointerActivated = skipNextClickRef.current;
          skipNextClickRef.current = false;
          skipNextFocusRef.current = false;
          onClick?.(event);
          if (
            !wasPointerActivated &&
            !event.defaultPrevented &&
            !disabled &&
            !isSelected
          ) {
            tabs?.onValueChange(value);
          }
        }}
        onFocus={(event: React.FocusEvent<HTMLButtonElement>) => {
          onFocus?.(event);
          if (skipNextFocusRef.current) {
            skipNextFocusRef.current = false;
            return;
          }
          if (
            !disabled &&
            tabs?.activationMode === "automatic" &&
            !isSelected
          ) {
            tabs.onValueChange(value);
          }
        }}
        onBlur={(event: React.FocusEvent<HTMLButtonElement>) => {
          skipNextFocusRef.current = false;
          skipNextClickRef.current = false;
          onBlur?.(event);
        }}
        onKeyDown={(event: React.KeyboardEvent<HTMLButtonElement>) => {
          onKeyDown?.(event);
          handleTabTriggerKeyDown(event, {
            disabled,
            isSelected,
            value,
            orientation,
            tabs,
            list,
          });
        }}
        {...props}
      />
    );
  }
);
TabsTrigger.displayName = "TabsTrigger";

export interface TabsContentProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Unique value matching the associated `TabsTrigger`. */
  value: string;
  /** Keep the tab panel mounted in the DOM when inactive. */
  forceMount?: true | undefined;
}

const TabsContent = React.forwardRef<HTMLDivElement, TabsContentProps>(
  ({ className, value, forceMount, children, tabIndex = 0, ...props }, ref) => {
    const tabs = React.useContext(TabsContext);
    const isSelected = tabs?.value === value;
    const orientation = tabs?.orientation ?? "horizontal";
    const triggerId = tabs ? makeTriggerId(tabs.baseId, value) : undefined;
    const contentId = tabs ? makeContentId(tabs.baseId, value) : undefined;

    if (!isSelected && !forceMount) {
      return null;
    }

    return (
      <div
        ref={ref}
        id={contentId}
        role="tabpanel"
        aria-labelledby={triggerId}
        tabIndex={tabIndex}
        data-state={isSelected ? "active" : "inactive"}
        data-orientation={orientation}
        hidden={!isSelected}
        className={cn(
          "mt-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
          className
        )}
        {...props}
      >
        {children}
      </div>
    );
  }
);
TabsContent.displayName = "TabsContent";

export { Tabs, TabsList, TabsTrigger, TabsContent };
