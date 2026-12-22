"use client";

import * as React from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { cn } from "../lib/utils";
import {
  DEFAULT_ISO_COUNTRY_CODES,
  getDefaultCountryOptions,
  resolveCountryName,
  type CountryOption,
} from "./country-codes";
import {
  FieldFeedbackMessages, findNextEnabledIndex, getComboboxInputProps, getComboboxOptionProps,
  getComboboxShellClassName, joinDescribedBy, mergeElementRefs, resolveComboboxKey,
  scrollOptionIntoView, useOutsideDismiss, type ComboboxControlBaseProps,
} from "./use-combobox-dismiss";

export { DEFAULT_ISO_COUNTRY_CODES, getDefaultCountryOptions, resolveCountryName };
export type { CountryOption };

export interface CountryPickerLabels {
  /** Input placeholder when no explicit `placeholder` prop is set (default: `"Select a country..."`). */
  placeholder?: string | undefined;
  /** Accessible name applied to the combobox input when no visible `label` is rendered. */
  searchLabel?: string | undefined;
  /** Accessible label for the popup listbox (default: `"Countries"`). */
  listboxLabel?: string | undefined;
  /** Empty-state message when no country matches the current search query. */
  noResults?: string | undefined;
  /** Accessible label for the clear-selection button (default: `"Clear country selection"`). */
  clearSelection?: string | undefined;
  /** Accessible label for the dropdown toggle button (default: `"Toggle country list"`). */
  toggleList?: string | undefined;
}

interface ResolvedCountryPickerLabels {
  placeholder: string;
  searchLabel: string;
  listboxLabel: string;
  noResults: string;
  clearSelection: string;
  toggleList: string;
}

export interface CountryPickerProps {
  /** Custom country list. Defaults to the locale-sorted ISO-3166 alpha-2 catalog. */
  options?: ReadonlyArray<CountryOption> | undefined;
  /** Locale used for `Intl.DisplayNames` when default ISO options are used (default: `"en"`). */
  locale?: string | undefined;
  /** Controlled selected ISO country code (or `null`). */
  value?: string | null | undefined;
  /** Uncontrolled initial selected ISO country code. */
  defaultValue?: string | null | undefined;
  /** Fired whenever selection changes or is cleared (`null`). */
  onChange?: ((code: string | null, option: CountryOption | null) => void) | undefined;
  /** Visible `<label>` paired with the combobox input via `React.useId()`. */
  label?: React.ReactNode | undefined;
  /** Helper description paired via `aria-describedby`. */
  description?: React.ReactNode | undefined;
  /** Validation error message rendered with `role="alert"` and wired via `aria-describedby`. */
  error?: string | undefined;
  /** Marks the control invalid visually and via `aria-invalid`. */
  invalid?: boolean | undefined;
  /** Placeholder override for the search input. */
  placeholder?: string | undefined;
  /** Disables the combobox input and controls. */
  disabled?: boolean | undefined;
  /** Shows a clear button when a country is selected (default: `true`). */
  clearable?: boolean | undefined;
  /** Maximum visible options rendered in the listbox (default: `50`). */
  maxResults?: number | undefined;
  /** Optional HTML input `name` emitted via a hidden form input. */
  name?: string | undefined;
  /** Custom ID for the combobox input element. */
  id?: string | undefined;
  /** Localized UI copy overrides. */
  labels?: CountryPickerLabels | undefined;
  /** Extra classes applied to the outer field container. */
  className?: string | undefined;
  /** Extra classes applied to the combobox input element. */
  inputClassName?: string | undefined;
}

const DEFAULT_LABELS: ResolvedCountryPickerLabels = {
  placeholder: "Select a country...",
  searchLabel: "Search countries",
  listboxLabel: "Countries",
  noResults: "No matching countries found.",
  clearSelection: "Clear country selection",
  toggleList: "Toggle country list",
};

function resolveCountryLabels(labels?: CountryPickerLabels): ResolvedCountryPickerLabels {
  return {
    placeholder: labels?.placeholder ?? DEFAULT_LABELS.placeholder,
    searchLabel: labels?.searchLabel ?? DEFAULT_LABELS.searchLabel,
    listboxLabel: labels?.listboxLabel ?? DEFAULT_LABELS.listboxLabel,
    noResults: labels?.noResults ?? DEFAULT_LABELS.noResults,
    clearSelection: labels?.clearSelection ?? DEFAULT_LABELS.clearSelection,
    toggleList: labels?.toggleList ?? DEFAULT_LABELS.toggleList,
  };
}

function filterCountryOptions(
  options: ReadonlyArray<CountryOption>,
  query: string,
  maxResults: number
): CountryOption[] {
  const limit = Number.isFinite(maxResults) && maxResults > 0 ? Math.floor(maxResults) : 50;
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return options.slice(0, limit);

  const exactCode: CountryOption[] = [];
  const startsWith: CountryOption[] = [];
  const includes: CountryOption[] = [];

  for (const option of options) {
    const codeLower = option.code.toLowerCase();
    const nameLower = option.name.toLowerCase();
    if (codeLower === trimmed) {
      exactCode.push(option);
    } else if (nameLower.startsWith(trimmed) || codeLower.startsWith(trimmed)) {
      startsWith.push(option);
    } else if (
      nameLower.includes(trimmed) ||
      option.keywords?.some((kw) => kw.toLowerCase().includes(trimmed))
    ) {
      includes.push(option);
    }
  }
  return [...exactCode, ...startsWith, ...includes].slice(0, limit);
}

function findInitialActiveIndex(
  options: ReadonlyArray<CountryOption>,
  selectedCode: string | null
): number {
  if (selectedCode) {
    const upper = selectedCode.trim().toUpperCase();
    const matchIdx = options.findIndex((o) => !o.disabled && o.code.toUpperCase() === upper);
    if (matchIdx >= 0) return matchIdx;
  }
  return findNextEnabledIndex(options, 0, 1);
}

function CountryListbox({
  listboxId,
  inputId,
  listboxLabel,
  noResultsLabel,
  options,
  selectedCode,
  activeIndex,
  listRef,
  onSelect,
  onHighlight,
}: {
  listboxId: string;
  inputId: string;
  listboxLabel: string;
  noResultsLabel: string;
  options: ReadonlyArray<CountryOption>;
  selectedCode: string | null;
  activeIndex: number;
  listRef: React.RefObject<HTMLUListElement | null>;
  onSelect: (option: CountryOption) => void;
  onHighlight: (index: number) => void;
}) {
  return (
    <ul
      ref={listRef}
      id={listboxId}
      role="listbox"
      aria-label={listboxLabel}
      data-slot="country-picker-listbox"
      className="absolute inset-x-0 top-full z-50 mt-1 max-h-64 overflow-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md"
    >
      {options.length === 0 ? (
        <li role="presentation" className="px-3 py-2.5 text-sm text-muted-foreground">
          {noResultsLabel}
        </li>
      ) : (
        options.map((option, index) => {
          const isSelected =
            selectedCode !== null && option.code.toUpperCase() === selectedCode.toUpperCase();
          const safeCode = option.code.replace(/\s+/g, "-");
          const optionProps = getComboboxOptionProps({
            id: `${inputId}-option-${safeCode}`,
            isSelected,
            isActive: index === activeIndex,
            disabled: option.disabled,
            extraClassName: "justify-between",
            onSelect: () => onSelect(option),
            onHighlight: () => onHighlight(index),
          });
          return (
            <li key={option.code} {...optionProps}>
              <span className="flex min-w-0 items-center gap-2">
                <Check
                  aria-hidden="true"
                  className={cn("h-4 w-4 shrink-0 text-primary", isSelected ? "opacity-100" : "opacity-0")}
                />
                <span className="truncate font-medium">{option.name}</span>
              </span>
              <span className="shrink-0 font-mono text-xs text-muted-foreground">
                {option.code.toUpperCase()}
              </span>
            </li>
          );
        })
      )}
    </ul>
  );
}

function useCountryPickerState({
  catalog,
  value,
  defaultValue,
  onChange,
  disabled,
  maxResults,
}: {
  catalog: ReadonlyArray<CountryOption>;
  value: string | null | undefined;
  defaultValue: string | null;
  onChange: CountryPickerProps["onChange"];
  disabled: boolean;
  maxResults: number;
}) {
  const isControlled = value !== undefined;
  const [uncontrolledCode, setUncontrolledCode] = React.useState<string | null>(defaultValue);
  const selectedCode = isControlled ? value : uncontrolledCode;

  const selectedOption = React.useMemo(() => {
    if (!selectedCode) return null;
    const target = selectedCode.trim().toUpperCase();
    return catalog.find((opt) => opt.code.toUpperCase() === target) ?? null;
  }, [catalog, selectedCode]);

  const [open, setOpen] = React.useState(false);
  const [hasTyped, setHasTyped] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [activeIndex, setActiveIndex] = React.useState(-1);

  const filteredOptions = React.useMemo(() => {
    const base = filterCountryOptions(catalog, hasTyped ? query : "", maxResults);
    if (!hasTyped && selectedOption && !base.some((o) => o.code.toUpperCase() === selectedOption.code.toUpperCase())) {
      return [selectedOption, ...base.slice(0, Math.max(0, base.length - 1))];
    }
    return base;
  }, [catalog, hasTyped, query, maxResults, selectedOption]);

  const closeAndReset = React.useCallback(() => {
    setOpen(false);
    setHasTyped(false);
    setQuery("");
    setActiveIndex(-1);
  }, []);

  React.useEffect(() => {
    if (disabled) {
      closeAndReset();
    }
  }, [disabled, closeAndReset]);

  const commitSelection = React.useCallback(
    (option: CountryOption | null) => {
      const nextCode = option ? option.code : null;
      if (!isControlled) setUncontrolledCode(nextCode);
      onChange?.(nextCode, option);
      closeAndReset();
    },
    [isControlled, onChange, closeAndReset]
  );

  const isOpen = open && !disabled;

  const openList = React.useCallback(() => {
    if (disabled) return;
    setOpen(true);
    setActiveIndex(findInitialActiveIndex(filteredOptions, selectedCode));
  }, [disabled, filteredOptions, selectedCode]);

  const handleInputChange = React.useCallback(
    (nextQuery: string) => {
      setQuery(nextQuery);
      setHasTyped(true);
      setOpen(true);
      const nextFiltered = filterCountryOptions(catalog, nextQuery, maxResults);
      setActiveIndex(findNextEnabledIndex(nextFiltered, 0, 1));
    },
    [catalog, maxResults]
  );

  return {
    selectedCode,
    isOpen,
    displayValue: hasTyped ? query : (selectedOption?.name ?? selectedCode ?? ""),
    filteredOptions,
    activeIndex,
    setActiveIndex,
    openList,
    closeAndReset,
    commitSelection,
    handleInputChange,
  };
}

interface CountryInputControlsProps {
  control: ComboboxControlBaseProps;
  inputCallbackRef: (node: HTMLInputElement | null) => void;
  labels: ResolvedCountryPickerLabels;
  picker: ReturnType<typeof useCountryPickerState>;
}

function CountryInputControls({ control, inputCallbackRef, labels, picker }: CountryInputControlsProps) {
  const { inputRef, disabled, clearable, isInvalid } = control;
  const suppressNextFocusOpenRef = React.useRef(false);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (!picker.isOpen) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        picker.openList();
      }
      return;
    }
    const nav = resolveComboboxKey(event.key, picker.filteredOptions, picker.activeIndex);
    if (nav.action === "move") {
      event.preventDefault();
      picker.setActiveIndex(nav.nextIndex);
    } else if (nav.action === "select") {
      const chosen = picker.filteredOptions.at(nav.nextIndex);
      if (chosen) {
        event.preventDefault();
        picker.commitSelection(chosen);
      }
    } else if (nav.action === "close") {
      event.preventDefault();
      picker.closeAndReset();
    }
  };

  const inputProps = getComboboxInputProps(control, {
    expanded: picker.isOpen,
    value: picker.displayValue,
    onFocus: () => {
      if (suppressNextFocusOpenRef.current) {
        suppressNextFocusOpenRef.current = false;
        return;
      }
      picker.openList();
    },
    onChange: picker.handleInputChange,
    onKeyDown: handleKeyDown,
  });

  return (
    <div className={getComboboxShellClassName(isInvalid, disabled)}>
      <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
      <input ref={inputCallbackRef} {...inputProps} />
      {clearable && picker.selectedCode && !disabled ? (
        <button
          type="button"
          aria-label={labels.clearSelection}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            picker.commitSelection(null);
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
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled}
        aria-label={labels.toggleList}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          if (picker.isOpen) {
            picker.closeAndReset();
          } else {
            picker.openList();
            inputRef.current?.focus();
          }
        }}
        className="inline-flex h-11 w-11 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-abeta-accent-hover hover:text-abeta-accent-hover-foreground disabled:pointer-events-none"
      >
        <ChevronDown
          aria-hidden="true"
          className={cn("h-4 w-4 transition-transform", picker.isOpen && "rotate-180")}
        />
      </button>
    </div>
  );
}

/**
 * Zero-Radix accessible searchable country combobox/listbox implementing WAI-ARIA 1.2
 * combobox keyboard navigation (`ArrowUp`/`ArrowDown`/`Home`/`End`/`Enter`/`Escape`),
 * outside-click dismissal, localized ISO-3166 defaults, and `React.useId()` wiring.
 */
export const CountryPicker = React.forwardRef<HTMLInputElement, CountryPickerProps>(
  function CountryPicker(
    {
      options,
      locale = "en",
      value,
      defaultValue = null,
      onChange,
      label,
      description,
      error,
      invalid,
      placeholder,
      disabled = false,
      clearable = true,
      maxResults = 50,
      name,
      id: providedId,
      labels,
      className,
      inputClassName,
    },
    ref
  ) {
    const generatedId = React.useId();
    const inputId = providedId ?? generatedId;
    const listboxId = `${inputId}-listbox`;
    const descriptionId = `${inputId}-description`;
    const errorId = `${inputId}-error`;
    const resolvedLabels = resolveCountryLabels(labels);

    const catalog = React.useMemo(
      () => options ?? getDefaultCountryOptions(locale),
      [options, locale]
    );
    const picker = useCountryPickerState({
      catalog,
      value,
      defaultValue,
      onChange,
      disabled,
      maxResults,
    });

    const containerRef = React.useRef<HTMLDivElement>(null);
    const listRef = React.useRef<HTMLUListElement>(null);
    const internalInputRef = React.useRef<HTMLInputElement | null>(null);
    const mergedInputRef = React.useMemo(
      () => mergeElementRefs(ref, internalInputRef),
      [ref]
    );
    useOutsideDismiss(containerRef, picker.isOpen, picker.closeAndReset);

    const activeOption =
      picker.isOpen && picker.activeIndex >= 0
        ? picker.filteredOptions.at(picker.activeIndex)
        : undefined;
    const activeOptionId = activeOption
      ? `${inputId}-option-${activeOption.code.replace(/\s+/g, "-")}`
      : undefined;

    React.useEffect(() => {
      if (picker.isOpen) scrollOptionIntoView(listRef.current, activeOptionId);
    }, [picker.isOpen, activeOptionId]);

    const isInvalid = Boolean(error) || Boolean(invalid);
    const describedBy = joinDescribedBy([description ? descriptionId : undefined, error ? errorId : undefined]);
    const control: ComboboxControlBaseProps = {
      inputId, listboxId, activeOptionId,
      ariaLabel: label ? undefined : resolvedLabels.searchLabel,
      describedBy, isInvalid, disabled, clearable,
      placeholder: placeholder ?? resolvedLabels.placeholder,
      inputClassName, inputRef: internalInputRef,
    };

    return (
      <div
        ref={containerRef}
        data-slot="country-picker"
        className={cn("relative flex w-full flex-col gap-1.5", className)}
      >
        {label ? (
          <label htmlFor={inputId} className="text-sm font-medium leading-none text-foreground">
            {label}
          </label>
        ) : null}
        {name ? <input type="hidden" name={name} value={picker.selectedCode ?? ""} /> : null}

        <div className="relative">
          <CountryInputControls
            control={control}
            inputCallbackRef={mergedInputRef}
            labels={resolvedLabels}
            picker={picker}
          />
          {picker.isOpen ? (
            <CountryListbox
              listboxId={listboxId}
              inputId={inputId}
              listboxLabel={resolvedLabels.listboxLabel}
              noResultsLabel={resolvedLabels.noResults}
              options={picker.filteredOptions}
              selectedCode={picker.selectedCode}
              activeIndex={picker.activeIndex}
              listRef={listRef}
              onSelect={picker.commitSelection}
              onHighlight={picker.setActiveIndex}
            />
          ) : null}
        </div>

        <FieldFeedbackMessages
          description={description}
          descriptionId={descriptionId}
          error={error}
          errorId={errorId}
        />
      </div>
    );
  }
);

CountryPicker.displayName = "CountryPicker";
