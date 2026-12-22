"use client";

import * as React from "react";
import { Check, Loader2, RefreshCw, Search, X } from "lucide-react";
import { cn } from "../lib/utils";
import {
  FieldFeedbackMessages, findNextEnabledIndex, getComboboxInputProps, getComboboxOptionProps,
  getComboboxShellClassName, joinDescribedBy, resolveComboboxKey,
  scrollOptionIntoView, useOutsideDismiss, type ComboboxControlBaseProps,
} from "./use-combobox-dismiss";
import {
  useAsyncSearch,
  type AsyncComboboxOption,
  type AsyncSearchState,
} from "./use-async-search";

export type { AsyncComboboxOption };

export interface AsyncComboboxLabels {
  /** Input placeholder when no explicit `placeholder` prop is set. */
  placeholder?: string | undefined;
  /** Accessible name for the combobox input when no visible `label` is provided. */
  searchLabel?: string | undefined;
  /** Accessible label for the popup listbox. */
  listboxLabel?: string | undefined;
  /** Status text shown while `onSearch` is pending. */
  loading?: string | undefined;
  /** Empty-state text generator when search succeeds with 0 matches. */
  empty?: ((query: string) => string) | undefined;
  /** Prompt shown when query length is below `minChars`. */
  minCharsHint?: ((minChars: number) => string) | undefined;
  /** Fallback error text when `onSearch` rejects. */
  error?: string | undefined;
  /** Label for the retry action button on search errors. */
  retry?: string | undefined;
  /** Accessible label for the clear-selection button. */
  clearSelection?: string | undefined;
  /** Polite screen-reader summary generator when search returns one or more matches. */
  resultsAvailable?: ((count: number) => string) | undefined;
}

interface ResolvedAsyncLabels {
  placeholder: string;
  searchLabel: string;
  listboxLabel: string;
  loading: string;
  empty: (query: string) => string;
  minCharsHint: (minChars: number) => string;
  error: string;
  retry: string;
  clearSelection: string;
  resultsAvailable: (count: number) => string;
}

export interface AsyncComboboxProps<TMeta = unknown> {
  /** Debounced async search handler receiving the trimmed query and an `AbortSignal`. */
  onSearch: (
    query: string,
    signal: AbortSignal
  ) => Promise<ReadonlyArray<AsyncComboboxOption<TMeta>>>;
  /** Controlled selected option (or `null`). */
  value?: AsyncComboboxOption<TMeta> | null | undefined;
  /** Uncontrolled initial selected option. */
  defaultValue?: AsyncComboboxOption<TMeta> | null | undefined;
  /** Fired whenever an option is chosen or cleared (`null`). */
  onChange?: ((option: AsyncComboboxOption<TMeta> | null) => void) | undefined;
  /** Debounce window in milliseconds before calling `onSearch` (default: `250`). */
  debounceMs?: number | undefined;
  /** Minimum trimmed character count required to trigger a search (default: `2`). */
  minChars?: number | undefined;
  /** Displays a clear button when an option is selected (default: `true`). */
  clearable?: boolean | undefined;
  /** Optional visible `<label>` paired with the input via `React.useId()`. */
  label?: React.ReactNode | undefined;
  /** Optional helper text wired via `aria-describedby`. */
  description?: React.ReactNode | undefined;
  /** Optional external validation error rendered with `role="alert"`. */
  error?: string | undefined;
  /** Marks the combobox visually and semantically invalid. */
  invalid?: boolean | undefined;
  /** Placeholder override for the input. */
  placeholder?: string | undefined;
  /** Disables search input and clear button. */
  disabled?: boolean | undefined;
  /** Optional custom option row renderer. */
  renderOption?: (
    option: AsyncComboboxOption<TMeta>,
    state: { active: boolean; selected: boolean }
  ) => React.ReactNode;
  /** Custom input ID override. */
  id?: string | undefined;
  /** Localized UI labels and status announcements. */
  labels?: AsyncComboboxLabels | undefined;
  /** Additional classes applied to the outer container. */
  className?: string | undefined;
  /** Additional classes applied to the input element. */
  inputClassName?: string | undefined;
}

const DEFAULT_ASYNC_LABELS: ResolvedAsyncLabels = {
  placeholder: "Search...",
  searchLabel: "Search options",
  listboxLabel: "Search results",
  loading: "Searching...",
  empty: (query) => `No results found for "${query}".`,
  minCharsHint: (minChars) => `Type at least ${minChars} characters to search.`,
  error: "Failed to load results.",
  retry: "Retry",
  clearSelection: "Clear selection",
  resultsAvailable: (count) => (count === 1 ? "1 result available" : `${count} results available`),
};

function resolveAsyncLabels(labels?: AsyncComboboxLabels): ResolvedAsyncLabels {
  return {
    placeholder: labels?.placeholder ?? DEFAULT_ASYNC_LABELS.placeholder,
    searchLabel: labels?.searchLabel ?? DEFAULT_ASYNC_LABELS.searchLabel,
    listboxLabel: labels?.listboxLabel ?? DEFAULT_ASYNC_LABELS.listboxLabel,
    loading: labels?.loading ?? DEFAULT_ASYNC_LABELS.loading,
    empty: labels?.empty ?? DEFAULT_ASYNC_LABELS.empty,
    minCharsHint: labels?.minCharsHint ?? DEFAULT_ASYNC_LABELS.minCharsHint,
    error: labels?.error ?? DEFAULT_ASYNC_LABELS.error,
    retry: labels?.retry ?? DEFAULT_ASYNC_LABELS.retry,
    clearSelection: labels?.clearSelection ?? DEFAULT_ASYNC_LABELS.clearSelection,
    resultsAvailable: labels?.resultsAvailable ?? DEFAULT_ASYNC_LABELS.resultsAvailable,
  };
}

function computeLiveStatusText<TMeta>(
  searchState: AsyncSearchState<TMeta>,
  query: string,
  labels: ResolvedAsyncLabels
): string {
  if (searchState.status === "loading") return labels.loading;
  if (searchState.status !== "success") return "";
  if (searchState.results.length === 0) return labels.empty(query.trim());
  return labels.resultsAvailable(searchState.results.length);
}

function AsyncOptionRow<TMeta>({
  option,
  index,
  inputId,
  isActive,
  isSelected,
  renderOption,
  onSelect,
  onHighlight,
}: {
  option: AsyncComboboxOption<TMeta>;
  index: number;
  inputId: string;
  isActive: boolean;
  isSelected: boolean;
  renderOption?: AsyncComboboxProps<TMeta>["renderOption"] | undefined;
  onSelect: (option: AsyncComboboxOption<TMeta>) => void;
  onHighlight: (index: number) => void;
}) {
  const optionProps = getComboboxOptionProps({
    id: `${inputId}-option-${index}`,
    isSelected,
    isActive,
    disabled: option.disabled,
    onSelect: () => onSelect(option),
    onHighlight: () => onHighlight(index),
  });

  return (
    <li {...optionProps}>
      {renderOption ? (
        renderOption(option, { active: isActive, selected: isSelected })
      ) : (
        <>
          <Check
            aria-hidden="true"
            className={cn("h-4 w-4 shrink-0 text-primary", isSelected ? "opacity-100" : "opacity-0")}
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{option.label}</span>
            {option.description ? (
              <span className="block truncate text-xs text-muted-foreground">
                {option.description}
              </span>
            ) : null}
          </span>
        </>
      )}
    </li>
  );
}

function AsyncListboxBody<TMeta>({
  inputId,
  labels,
  query,
  minChars,
  searchState,
  selectedValue,
  activeIndex,
  renderOption,
  onSelect,
  onHighlight,
}: {
  inputId: string;
  labels: ResolvedAsyncLabels;
  query: string;
  minChars: number;
  searchState: AsyncSearchState<TMeta>;
  selectedValue: string | null;
  activeIndex: number;
  renderOption?: AsyncComboboxProps<TMeta>["renderOption"] | undefined;
  onSelect: (option: AsyncComboboxOption<TMeta>) => void;
  onHighlight: (index: number) => void;
}) {
  const trimmed = query.trim();
  if (trimmed.length < minChars) {
    return (
      <li role="presentation" className="px-3 py-2 text-xs text-muted-foreground">
        {labels.minCharsHint(minChars)}
      </li>
    );
  }
  if (searchState.status === "loading" && searchState.results.length === 0) {
    return (
      <li role="presentation" className="flex items-center gap-2 px-3 py-2.5 text-sm text-muted-foreground">
        <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" />
        <span>{labels.loading}</span>
      </li>
    );
  }
  if (searchState.status === "success" && searchState.results.length === 0) {
    return (
      <li role="presentation" className="px-3 py-2.5 text-sm text-muted-foreground">
        {labels.empty(trimmed)}
      </li>
    );
  }
  return (
    <>
      {searchState.results.map((option, index) => (
        <AsyncOptionRow
          key={option.value}
          option={option}
          index={index}
          inputId={inputId}
          isActive={index === activeIndex}
          isSelected={selectedValue !== null && option.value === selectedValue}
          renderOption={renderOption}
          onSelect={onSelect}
          onHighlight={onHighlight}
        />
      ))}
    </>
  );
}

function AsyncResultsPanel<TMeta>({
  listboxId,
  inputId,
  labels,
  query,
  minChars,
  searchState,
  selectedValue,
  activeIndex,
  listRef,
  renderOption,
  onSelect,
  onHighlight,
  onRetry,
}: {
  listboxId: string;
  inputId: string;
  labels: ResolvedAsyncLabels;
  query: string;
  minChars: number;
  searchState: AsyncSearchState<TMeta>;
  selectedValue: string | null;
  activeIndex: number;
  listRef: React.RefObject<HTMLUListElement | null>;
  renderOption?: AsyncComboboxProps<TMeta>["renderOption"] | undefined;
  onSelect: (option: AsyncComboboxOption<TMeta>) => void;
  onHighlight: (index: number) => void;
  onRetry: () => void;
}) {
  return (
    <div
      data-slot="async-combobox-popover"
      className="absolute inset-x-0 top-full z-50 mt-1 overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-md"
    >
      {searchState.status === "error" ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm text-destructive"
        >
          <span className="min-w-0 truncate">{searchState.errorText ?? labels.error}</span>
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={onRetry}
            className="inline-flex min-h-11 sm:min-h-7 shrink-0 items-center gap-1 rounded-sm border border-border bg-secondary px-2 py-1 text-xs font-medium text-secondary-foreground transition-colors hover:bg-abeta-accent-hover hover:text-abeta-accent-hover-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RefreshCw aria-hidden="true" className="h-3 w-3" />
            <span>{labels.retry}</span>
          </button>
        </div>
      ) : null}

      <ul
        ref={listRef}
        id={listboxId}
        role="listbox"
        aria-label={labels.listboxLabel}
        className="max-h-64 overflow-auto p-1"
      >
        <AsyncListboxBody
          inputId={inputId}
          labels={labels}
          query={query}
          minChars={minChars}
          searchState={searchState}
          selectedValue={selectedValue}
          activeIndex={activeIndex}
          renderOption={renderOption}
          onSelect={onSelect}
          onHighlight={onHighlight}
        />
      </ul>
    </div>
  );
}

function dispatchAsyncComboboxKeyDown<TMeta>(
  event: React.KeyboardEvent<HTMLInputElement>,
  params: {
    disabled: boolean;
    isOpen: boolean;
    results: ReadonlyArray<AsyncComboboxOption<TMeta>>;
    activeIndex: number;
    setOpen: (next: boolean) => void;
    setActiveIndex: (next: number) => void;
    commitSelection: (option: AsyncComboboxOption<TMeta>) => void;
    closePopup: () => void;
  }
): void {
  if (params.disabled) return;
  if (!params.isOpen) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      params.setOpen(true);
    }
    return;
  }
  const nav = resolveComboboxKey(event.key, params.results, params.activeIndex);
  if (nav.action === "move") {
    event.preventDefault();
    params.setActiveIndex(nav.nextIndex);
  } else if (nav.action === "select") {
    const chosen = params.results.at(nav.nextIndex);
    if (chosen) {
      event.preventDefault();
      params.commitSelection(chosen);
    }
  } else if (nav.action === "close") {
    event.preventDefault();
    params.closePopup();
  }
}

function useAsyncComboboxState<TMeta>({
  onSearch,
  value,
  defaultValue,
  onChange,
  debounceMs,
  safeMinChars,
  disabled,
  fallbackError,
}: {
  onSearch: AsyncComboboxProps<TMeta>["onSearch"];
  value: AsyncComboboxOption<TMeta> | null | undefined;
  defaultValue: AsyncComboboxOption<TMeta> | null;
  onChange: AsyncComboboxProps<TMeta>["onChange"];
  debounceMs: number;
  safeMinChars: number;
  disabled: boolean;
  fallbackError: string;
}) {
  const isControlled = value !== undefined;
  const [uncontrolledValue, setUncontrolledValue] = React.useState<AsyncComboboxOption<TMeta> | null>(
    defaultValue
  );
  const selectedOption = isControlled ? value : uncontrolledValue;

  const [open, setOpen] = React.useState(false);
  const [isEditing, setIsEditing] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [activeIndex, setActiveIndex] = React.useState(-1);
  const [retryNonce, setRetryNonce] = React.useState(0);

  const isOpen = open && !disabled;
  const searchState = useAsyncSearch({
    query,
    debounceMs,
    minChars: safeMinChars,
    active: isOpen && (isEditing || safeMinChars === 0),
    retryNonce,
    onSearch,
    fallbackError,
  });

  React.useEffect(() => {
    setActiveIndex(findNextEnabledIndex(searchState.results, 0, 1));
  }, [searchState.results]);

  const closePopup = React.useCallback(() => {
    setOpen(false);
    setIsEditing(false);
    setQuery("");
    setActiveIndex(-1);
  }, []);

  React.useEffect(() => {
    if (disabled) {
      closePopup();
    }
  }, [disabled, closePopup]);

  const commitSelection = React.useCallback(
    (option: AsyncComboboxOption<TMeta> | null) => {
      if (!isControlled) setUncontrolledValue(option);
      onChange?.(option);
      closePopup();
    },
    [isControlled, onChange, closePopup]
  );

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    dispatchAsyncComboboxKeyDown(event, {
      disabled,
      isOpen,
      results: searchState.results,
      activeIndex,
      setOpen,
      setActiveIndex,
      commitSelection,
      closePopup,
    });
  };

  return {
    selectedOption,
    isOpen,
    showPopover: isOpen && (isEditing || safeMinChars === 0),
    query,
    inputValue: isEditing ? query : (selectedOption?.label ?? ""),
    searchState,
    activeIndex,
    setActiveIndex,
    closePopup,
    commitSelection,
    handleFocus: () => {
      if (disabled) return;
      setOpen(true);
      if (!selectedOption && safeMinChars === 0) setIsEditing(true);
    },
    handleChange: (next: string) => {
      setQuery(next);
      setIsEditing(true);
      setOpen(true);
    },
    handleKeyDown,
    retry: () => setRetryNonce((n) => n + 1),
  };
}

interface AsyncInputControlsProps<TMeta> {
  control: ComboboxControlBaseProps;
  clearLabel: string;
  combo: ReturnType<typeof useAsyncComboboxState<TMeta>>;
}

function AsyncInputControls<TMeta>({ control, clearLabel, combo }: AsyncInputControlsProps<TMeta>) {
  const { inputRef, isInvalid, disabled, clearable } = control;
  const suppressNextFocusOpenRef = React.useRef(false);
  const inputProps = getComboboxInputProps(control, {
    expanded: combo.showPopover,
    busy: combo.searchState.status === "loading",
    value: combo.inputValue,
    onFocus: () => {
      if (suppressNextFocusOpenRef.current) {
        suppressNextFocusOpenRef.current = false;
        return;
      }
      combo.handleFocus();
    },
    onChange: combo.handleChange,
    onKeyDown: combo.handleKeyDown,
  });

  return (
    <div className={getComboboxShellClassName(isInvalid, disabled)}>
      <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
      <input ref={inputRef} {...inputProps} />
      {combo.searchState.status === "loading" ? (
        <Loader2
          aria-hidden="true"
          className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none text-muted-foreground"
        />
      ) : null}
      {clearable && combo.selectedOption && !disabled ? (
        <button
          type="button"
          aria-label={clearLabel}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            combo.commitSelection(null);
            if (typeof document !== "undefined" && document.activeElement !== inputRef.current) {
              suppressNextFocusOpenRef.current = true;
              inputRef.current?.focus();
            }
          }}
          className="inline-flex h-11 w-11 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-abeta-accent-hover hover:text-abeta-accent-hover-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}

function AsyncFieldFeedback({
  liveStatusText,
  description,
  descriptionId,
  error,
  errorId,
}: {
  liveStatusText: string;
  description: React.ReactNode | undefined;
  descriptionId: string;
  error: string | undefined;
  errorId: string;
}) {
  return (
    <>
      <span role="status" aria-live="polite" className="sr-only">
        {liveStatusText}
      </span>
      <FieldFeedbackMessages
        description={description}
        descriptionId={descriptionId}
        error={error}
        errorId={errorId}
      />
    </>
  );
}

/**
 * Zero-Radix debounced async search combobox with `AbortController` stale-request cancellation,
 * loading/empty/error states with retry, full WAI-ARIA 1.2 keyboard navigation, and clearable selection.
 */
export function AsyncCombobox<TMeta = unknown>(props: AsyncComboboxProps<TMeta>) {
  const {
    onSearch, value, defaultValue = null, onChange, debounceMs = 250, minChars = 2,
    clearable = true, label, description, error, invalid, placeholder,
    disabled = false, renderOption, id: providedId, labels, className, inputClassName,
  } = props;

  const generatedId = React.useId();
  const inputId = providedId ?? generatedId;
  const listboxId = `${inputId}-listbox`;
  const descriptionId = `${inputId}-description`;
  const errorId = `${inputId}-error`;
  const resolvedLabels = resolveAsyncLabels(labels);
  const safeMinChars = Number.isFinite(minChars) && minChars >= 0 ? Math.floor(minChars) : 2;

  const combo = useAsyncComboboxState({
    onSearch, value, defaultValue, onChange, debounceMs, safeMinChars,
    disabled, fallbackError: resolvedLabels.error,
  });

  const containerRef = React.useRef<HTMLDivElement>(null);
  const listRef = React.useRef<HTMLUListElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  useOutsideDismiss(containerRef, combo.isOpen, combo.closePopup);

  const activeOption = combo.showPopover && combo.activeIndex >= 0 ? combo.searchState.results.at(combo.activeIndex) : undefined;
  const activeOptionId = activeOption ? `${inputId}-option-${combo.activeIndex}` : undefined;
  React.useEffect(() => {
    if (combo.showPopover) scrollOptionIntoView(listRef.current, activeOptionId);
  }, [combo.showPopover, activeOptionId]);

  const isInvalid = Boolean(error) || Boolean(invalid);
  const describedBy = joinDescribedBy([description ? descriptionId : undefined, error ? errorId : undefined]);
  const control: ComboboxControlBaseProps = {
    inputId, listboxId, activeOptionId,
    ariaLabel: label ? undefined : resolvedLabels.searchLabel,
    describedBy, isInvalid, disabled, clearable,
    placeholder: placeholder ?? resolvedLabels.placeholder,
    inputClassName, inputRef,
  };

  return (
    <div ref={containerRef} data-slot="async-combobox" className={cn("relative flex w-full flex-col gap-1.5", className)}>
      {label ? (
        <label htmlFor={inputId} className="text-sm font-medium leading-none text-foreground">
          {label}
        </label>
      ) : null}

      <div className="relative">
        <AsyncInputControls control={control} clearLabel={resolvedLabels.clearSelection} combo={combo} />
        {combo.showPopover ? (
          <AsyncResultsPanel
            listboxId={listboxId}
            inputId={inputId}
            labels={resolvedLabels}
            query={combo.query}
            minChars={safeMinChars}
            searchState={combo.searchState}
            selectedValue={combo.selectedOption?.value ?? null}
            activeIndex={combo.activeIndex}
            listRef={listRef}
            renderOption={renderOption}
            onSelect={combo.commitSelection}
            onHighlight={combo.setActiveIndex}
            onRetry={combo.retry}
          />
        ) : null}
      </div>

      <AsyncFieldFeedback
        liveStatusText={computeLiveStatusText(combo.searchState, combo.query, resolvedLabels)}
        description={description}
        descriptionId={descriptionId}
        error={error}
        errorId={errorId}
      />
    </div>
  );
}
