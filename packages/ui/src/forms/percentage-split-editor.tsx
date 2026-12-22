"use client";

import * as React from "react";
import { ChevronDown, Scale, X } from "lucide-react";
import { cn } from "../lib/utils";
import { joinDescribedBy } from "./use-combobox-dismiss";
import {
  clampRowPercentage,
  computeSplitTotals,
  normalizePercentageSplits,
  parsePercentageInput,
  sanitizePercentageDraft,
  type PercentageSplitRow,
  type PercentageSplitTotals,
} from "./percentage-split-math";

export { computeSplitTotals, normalizePercentageSplits };
export type { PercentageSplitRow, PercentageSplitTotals };

export interface PercentageSplitOption {
  /** Unique identifier persisted in `row.key`. */
  value: string;
  /** Visible human-readable label. */
  label: string;
  /** Prevents adding this option when `true`. */
  disabled?: boolean | undefined;
}

export interface PercentageSplitEditorLabels {
  /** Placeholder for the add selector when no rows exist. */
  addPlaceholder?: string | undefined;
  /** Placeholder for the add selector when one or more rows already exist. */
  addAnotherPlaceholder?: string | undefined;
  /** Accessible label for the add-row `<select>`. */
  addRowLabel?: string | undefined;
  /** Accessible label generator for each row's remove button. */
  removeRowLabel?: ((rowLabel: string) => string) | undefined;
  /** Accessible label generator for each row's percentage input. */
  percentageInputLabel?: ((rowLabel: string) => string) | undefined;
  /** Button label for auto-normalizing rows to `maxTotal`. */
  normalizeButton?: string | undefined;
  /** Live total text generator. */
  totalLabel?: ((total: number, maxTotal: number) => string) | undefined;
  /** Live remaining text generator when total <= maxTotal. */
  remainingLabel?: ((remaining: number) => string) | undefined;
  /** Alert text generator when total exceeds `maxTotal`. */
  overLimitLabel?: ((total: number, maxTotal: number) => string) | undefined;
  /** Row count limit hint generator. */
  rowLimitHint?: ((count: number, maxRows: number) => string) | undefined;
}

interface ResolvedSplitLabels {
  addPlaceholder: string;
  addAnotherPlaceholder: string;
  addRowLabel: string;
  removeRowLabel: (rowLabel: string) => string;
  percentageInputLabel: (rowLabel: string) => string;
  normalizeButton: string;
  totalLabel: (total: number, maxTotal: number) => string;
  remainingLabel: (remaining: number) => string;
  overLimitLabel: (total: number, maxTotal: number) => string;
  rowLimitHint: (count: number, maxRows: number) => string;
}

export interface PercentageSplitEditorProps {
  /** Controlled allocation rows. */
  rows?: ReadonlyArray<PercentageSplitRow> | undefined;
  /** Uncontrolled initial allocation rows. */
  defaultRows?: ReadonlyArray<PercentageSplitRow> | undefined;
  /** Invoked whenever rows are added, updated, removed, or normalized. */
  onChange?: ((nextRows: PercentageSplitRow[]) => void) | undefined;
  /** Selectable option catalog for adding rows. */
  options: ReadonlyArray<PercentageSplitOption>;
  /** Maximum number of allocation rows allowed (default: `10`). */
  maxRows?: number | undefined;
  /** Maximum total percentage allowed across all rows (default: `100`). */
  maxTotal?: number | undefined;
  /** Allow decimal inputs up to 2 fractional digits (default: `false`). */
  allowDecimals?: boolean | undefined;
  /** Validation strategy (`"warn"` displays alert; `"clamp"` enforces total <= maxTotal). */
  validationMode?: "warn" | "clamp" | undefined;
  /** Shows an auto-normalize action button when rows sum to a positive total other than `maxTotal`. */
  showNormalize?: boolean | undefined;
  /** Optional visible fieldset legend. */
  legend?: React.ReactNode | undefined;
  /** Optional helper description linked via `aria-describedby`. */
  description?: React.ReactNode | undefined;
  /** Optional external validation error rendered with `role="alert"`. */
  error?: string | undefined;
  /** Visual and semantic invalid state flag. */
  invalid?: boolean | undefined;
  /** Disables all row inputs, remove buttons, normalize button, and add selector. */
  disabled?: boolean | undefined;
  /** Localized UI labels and announcements. */
  labels?: PercentageSplitEditorLabels | undefined;
  /** Additional classes applied to the outer `<fieldset>`. */
  className?: string | undefined;
}

const DEFAULT_SPLIT_LABELS: ResolvedSplitLabels = {
  addPlaceholder: "Add allocation...",
  addAnotherPlaceholder: "Add another allocation...",
  addRowLabel: "Add allocation row",
  removeRowLabel: (rowLabel) => `Remove ${rowLabel}`,
  percentageInputLabel: (rowLabel) => `${rowLabel} percentage`,
  normalizeButton: "Auto-normalize",
  totalLabel: (total, maxTotal) => `Total: ${total}% / ${maxTotal}%`,
  remainingLabel: (remaining) => `${remaining}% remaining`,
  overLimitLabel: (total, maxTotal) => `Total (${total}%) exceeds the ${maxTotal}% limit.`,
  rowLimitHint: (count, maxRows) => `${count} of ${maxRows} rows`,
};

function resolveSplitLabels(labels?: PercentageSplitEditorLabels): ResolvedSplitLabels {
  return {
    addPlaceholder: labels?.addPlaceholder ?? DEFAULT_SPLIT_LABELS.addPlaceholder,
    addAnotherPlaceholder: labels?.addAnotherPlaceholder ?? DEFAULT_SPLIT_LABELS.addAnotherPlaceholder,
    addRowLabel: labels?.addRowLabel ?? DEFAULT_SPLIT_LABELS.addRowLabel,
    removeRowLabel: labels?.removeRowLabel ?? DEFAULT_SPLIT_LABELS.removeRowLabel,
    percentageInputLabel: labels?.percentageInputLabel ?? DEFAULT_SPLIT_LABELS.percentageInputLabel,
    normalizeButton: labels?.normalizeButton ?? DEFAULT_SPLIT_LABELS.normalizeButton,
    totalLabel: labels?.totalLabel ?? DEFAULT_SPLIT_LABELS.totalLabel,
    remainingLabel: labels?.remainingLabel ?? DEFAULT_SPLIT_LABELS.remainingLabel,
    overLimitLabel: labels?.overLimitLabel ?? DEFAULT_SPLIT_LABELS.overLimitLabel,
    rowLimitHint: labels?.rowLimitHint ?? DEFAULT_SPLIT_LABELS.rowLimitHint,
  };
}

function resolveBarTone(isOverLimit: boolean, total: number, maxTotal: number): string {
  if (isOverLimit) return "bg-destructive";
  if (total === maxTotal) return "bg-success";
  return "bg-primary";
}

function resolveRowDisplayValue(
  draftText: string | null,
  percentage: number | null,
  allowDecimals: boolean
): string {
  if (draftText !== null && parsePercentageInput(draftText, allowDecimals) === percentage) {
    return draftText;
  }
  return percentage === null ? "" : String(percentage);
}

function SplitRowItem({
  row,
  rowLabel,
  inputId,
  allowDecimals,
  isOverLimit,
  hasFieldError,
  maxTotal,
  disabled,
  inputAriaLabel,
  removeAriaLabel,
  onPercentageChange,
  onRemove,
}: {
  row: PercentageSplitRow;
  rowLabel: string;
  inputId: string;
  allowDecimals: boolean;
  isOverLimit: boolean;
  hasFieldError: boolean;
  maxTotal: number;
  disabled: boolean;
  inputAriaLabel: string;
  removeAriaLabel: string;
  onPercentageChange: (key: string, nextValue: number | null) => void;
  onRemove: (key: string) => void;
}) {
  const [draftText, setDraftText] = React.useState<string | null>(null);
  const displayedValue = resolveRowDisplayValue(draftText, row.percentage, allowDecimals);

  const rowInvalid =
    isOverLimit ||
    hasFieldError ||
    (row.percentage !== null &&
      (!Number.isFinite(row.percentage) || row.percentage < 0 || row.percentage > maxTotal));

  return (
    <div data-slot="percentage-split-row" className="flex items-center gap-2">
      <span className="flex min-h-11 sm:min-h-9 min-w-0 flex-1 items-center truncate rounded-md border border-border bg-muted/40 px-3 text-sm font-medium text-foreground">
        <span className="truncate">{rowLabel}</span>
      </span>

      <div className="relative w-28 shrink-0">
        <label htmlFor={inputId} className="sr-only">
          {inputAriaLabel}
        </label>
        <input
          id={inputId}
          type="text"
          inputMode={allowDecimals ? "decimal" : "numeric"}
          value={displayedValue}
          placeholder="0"
          disabled={disabled}
          aria-invalid={rowInvalid ? true : undefined}
          onChange={(event) => {
            const sanitized = sanitizePercentageDraft(event.target.value, allowDecimals);
            setDraftText(sanitized);
            onPercentageChange(row.key, parsePercentageInput(sanitized, allowDecimals));
          }}
          onBlur={() => setDraftText(null)}
          className={cn(
            "h-11 sm:h-9 w-full rounded-md border border-input bg-background pl-3 pr-7 text-right text-base md:text-sm tabular-nums text-foreground shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
            rowInvalid && "border-destructive focus-visible:ring-destructive"
          )}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-medium text-muted-foreground"
        >
          %
        </span>
      </div>

      <button
        type="button"
        disabled={disabled}
        aria-label={removeAriaLabel}
        onClick={() => onRemove(row.key)}
        className="inline-flex h-11 w-11 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-md border border-transparent text-muted-foreground transition-colors hover:bg-abeta-accent-hover hover:text-abeta-accent-hover-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
      >
        <X aria-hidden="true" className="h-4 w-4" />
      </button>
    </div>
  );
}

function SplitAddRowSelect({
  id,
  disabled,
  invalidEmpty,
  hasRows,
  options,
  labels,
  onAdd,
}: {
  id: string;
  disabled: boolean;
  invalidEmpty: boolean;
  hasRows: boolean;
  options: ReadonlyArray<PercentageSplitOption>;
  labels: ResolvedSplitLabels;
  onAdd: (value: string) => void;
}) {
  return (
    <div className="relative flex w-full items-center">
      <select
        id={id}
        value=""
        disabled={disabled}
        aria-label={labels.addRowLabel}
        aria-invalid={invalidEmpty ? true : undefined}
        onChange={(event) => onAdd(event.target.value)}
        className={cn(
          "h-11 sm:h-9 w-full appearance-none rounded-md border border-input bg-background pl-3 pr-9 text-base md:text-sm text-foreground shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
          invalidEmpty && "border-destructive focus-visible:ring-destructive"
        )}
      >
        <option value="">{hasRows ? labels.addAnotherPlaceholder : labels.addPlaceholder}</option>
        {options.map((opt) => (
          <option key={opt.value} value={opt.value} disabled={opt.disabled}>
            {opt.label}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-2.5 h-4 w-4 text-muted-foreground"
      />
    </div>
  );
}

function SplitSummaryFooter({
  rowCount,
  maxRows,
  total,
  remaining,
  maxTotal,
  isOverLimit,
  canNormalize,
  labels,
  onNormalize,
}: {
  rowCount: number;
  maxRows: number;
  total: number;
  remaining: number;
  maxTotal: number;
  isOverLimit: boolean;
  canNormalize: boolean;
  labels: ResolvedSplitLabels;
  onNormalize: () => void;
}) {
  const fillPercent = Math.min(100, Math.max(0, (total / maxTotal) * 100));

  return (
    <div className="space-y-1.5 pt-0.5">
      <div aria-hidden="true" className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "h-full rounded-full transition-all motion-reduce:transition-none",
            resolveBarTone(isOverLimit, total, maxTotal)
          )}
          style={{ width: `${fillPercent}%` }}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-muted-foreground tabular-nums">
          {labels.rowLimitHint(rowCount, maxRows)}
        </span>

        <div className="flex items-center gap-2">
          {canNormalize ? (
            <button
              type="button"
              onClick={onNormalize}
              className="inline-flex min-h-11 sm:min-h-7 items-center gap-1 rounded-md border border-border bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground transition-colors hover:bg-abeta-accent-hover hover:text-abeta-accent-hover-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Scale aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{labels.normalizeButton}</span>
            </button>
          ) : null}

          <div
            role="status"
            aria-live="polite"
            data-slot="percentage-split-status"
            className={cn(
              "flex items-center gap-2 font-medium tabular-nums",
              isOverLimit ? "text-destructive" : "text-foreground"
            )}
          >
            <span>{labels.totalLabel(total, maxTotal)}</span>
            {!isOverLimit ? (
              <span className="text-muted-foreground">({labels.remainingLabel(remaining)})</span>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function SplitFieldMessages({
  description,
  descriptionId,
  isOverLimit,
  overLimitId,
  overLimitMessage,
  error,
  errorId,
}: {
  description: React.ReactNode | undefined;
  descriptionId: string;
  isOverLimit: boolean;
  overLimitId: string;
  overLimitMessage: string;
  error: string | undefined;
  errorId: string;
}) {
  return (
    <>
      {description ? (
        <p id={descriptionId} className="text-xs text-muted-foreground">
          {description}
        </p>
      ) : null}
      {isOverLimit ? (
        <p id={overLimitId} role="alert" className="text-xs font-medium text-destructive">
          {overLimitMessage}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </>
  );
}

function usePercentageSplitState({
  controlledRows,
  defaultRows,
  onChange,
  options,
  safeMaxRows,
  safeMaxTotal,
  decimals,
  validationMode,
}: {
  controlledRows: ReadonlyArray<PercentageSplitRow> | undefined;
  defaultRows: ReadonlyArray<PercentageSplitRow>;
  onChange: PercentageSplitEditorProps["onChange"];
  options: ReadonlyArray<PercentageSplitOption>;
  safeMaxRows: number;
  safeMaxTotal: number;
  decimals: number;
  validationMode: "warn" | "clamp";
}) {
  const isControlled = controlledRows !== undefined;
  const [uncontrolledRows, setUncontrolledRows] = React.useState<PercentageSplitRow[]>(() =>
    defaultRows.map((row) => ({ ...row }))
  );
  const rows = isControlled ? controlledRows : uncontrolledRows;

  const optionLabelMap = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const opt of options) map.set(opt.value, opt.label);
    return map;
  }, [options]);

  const pickedKeys = React.useMemo(() => new Set(rows.map((r) => r.key)), [rows]);
  const availableOptions = React.useMemo(
    () => options.filter((opt) => !pickedKeys.has(opt.value)),
    [options, pickedKeys]
  );
  const totals = React.useMemo(
    () => computeSplitTotals(rows, safeMaxTotal, decimals),
    [rows, safeMaxTotal, decimals]
  );

  const emitRows = React.useCallback(
    (next: PercentageSplitRow[]) => {
      if (!isControlled) setUncontrolledRows(next);
      onChange?.(next);
    },
    [isControlled, onChange]
  );

  const handlePercentageChange = (key: string, parsed: number | null) => {
    const nextVal =
      parsed !== null && validationMode === "clamp"
        ? clampRowPercentage(rows, key, parsed, safeMaxTotal, decimals)
        : parsed;
    emitRows(rows.map((r) => (r.key === key ? { ...r, percentage: nextVal } : { ...r })));
  };

  const handleAddRow = (value: string) => {
    if (!value || pickedKeys.has(value) || rows.length >= safeMaxRows) return;
    emitRows([...rows.map((r) => ({ ...r })), { key: value, percentage: null }]);
  };

  const handleRemoveRow = (key: string) => {
    emitRows(rows.filter((r) => r.key !== key).map((r) => ({ ...r })));
  };

  const handleNormalize = () => {
    emitRows(normalizePercentageSplits(rows, safeMaxTotal, decimals));
  };

  return {
    rows,
    optionLabelMap,
    availableOptions,
    totals,
    handlePercentageChange,
    handleAddRow,
    handleRemoveRow,
    handleNormalize,
  };
}

interface SplitRowsListProps {
  baseId: string;
  rows: ReadonlyArray<PercentageSplitRow>;
  optionLabelMap: Map<string, string>;
  allowDecimals: boolean;
  isOverLimit: boolean;
  hasFieldError: boolean;
  maxTotal: number;
  disabled: boolean;
  labels: ResolvedSplitLabels;
  onPercentageChange: (key: string, parsed: number | null) => void;
  onRemove: (key: string) => void;
}

function SplitRowsList(props: SplitRowsListProps) {
  return (
    <div className="flex flex-col gap-2">
      {props.rows.map((row, idx) => {
        const rowLabel = row.label ?? props.optionLabelMap.get(row.key) ?? row.key;
        const safeKey = row.key.replace(/[^a-zA-Z0-9_-]/g, "_") || String(idx);
        return (
          <SplitRowItem
            key={row.key}
            row={row}
            rowLabel={rowLabel}
            inputId={`${props.baseId}-row-${safeKey}-${idx}`}
            allowDecimals={props.allowDecimals}
            isOverLimit={props.isOverLimit}
            hasFieldError={props.hasFieldError}
            maxTotal={props.maxTotal}
            disabled={props.disabled}
            inputAriaLabel={props.labels.percentageInputLabel(rowLabel)}
            removeAriaLabel={props.labels.removeRowLabel(rowLabel)}
            onPercentageChange={props.onPercentageChange}
            onRemove={props.onRemove}
          />
        );
      })}
    </div>
  );
}

/**
 * Multi-row percentage allocation editor with add/remove rows, live `role="status"` total
 * and remaining summary, clamp or warn validation, and optional largest-remainder normalization.
 */
export function PercentageSplitEditor(props: PercentageSplitEditorProps) {
  const {
    rows: controlledRows, defaultRows = [], onChange, options,
    maxRows = 10, maxTotal = 100, allowDecimals = false, validationMode = "warn",
    showNormalize = false, legend, description, error, invalid, disabled = false,
    labels, className,
  } = props;

  const baseId = React.useId();
  const descriptionId = `${baseId}-description`;
  const errorId = `${baseId}-error`;
  const overLimitId = `${baseId}-over-limit`;
  const resolvedLabels = resolveSplitLabels(labels);
  const safeMaxTotal = Number.isFinite(maxTotal) && maxTotal > 0 ? maxTotal : 100;
  const safeMaxRows = Number.isFinite(maxRows) && maxRows > 0 ? Math.floor(maxRows) : 10;
  const decimals = allowDecimals ? 2 : 0;

  const state = usePercentageSplitState({
    controlledRows, defaultRows, onChange, options,
    safeMaxRows, safeMaxTotal, decimals, validationMode,
  });

  const { total, remaining, isOverLimit } = state.totals;
  const hasFieldError = Boolean(error) || Boolean(invalid);
  const canAddMore = state.rows.length < safeMaxRows && state.availableOptions.length > 0;
  const canNormalize = showNormalize && !disabled && total > 0 && total !== safeMaxTotal;
  const describedBy = joinDescribedBy([
    description ? descriptionId : undefined,
    isOverLimit ? overLimitId : undefined,
    error ? errorId : undefined,
  ]);

  return (
    <fieldset
      data-slot="percentage-split-editor"
      aria-describedby={describedBy}
      className={cn("flex min-w-0 flex-col gap-2.5 border-0 p-0 m-0", className)}
    >
      {legend ? <legend className="mb-1 text-sm font-medium text-foreground">{legend}</legend> : null}

      <SplitRowsList
        baseId={baseId}
        rows={state.rows}
        optionLabelMap={state.optionLabelMap}
        allowDecimals={allowDecimals}
        isOverLimit={isOverLimit}
        hasFieldError={hasFieldError}
        maxTotal={safeMaxTotal}
        disabled={disabled}
        labels={resolvedLabels}
        onPercentageChange={state.handlePercentageChange}
        onRemove={state.handleRemoveRow}
      />

      {canAddMore ? (
        <SplitAddRowSelect
          id={`${baseId}-add`}
          disabled={disabled}
          invalidEmpty={hasFieldError && state.rows.length === 0}
          hasRows={state.rows.length > 0}
          options={state.availableOptions}
          labels={resolvedLabels}
          onAdd={state.handleAddRow}
        />
      ) : null}

      <SplitSummaryFooter
        rowCount={state.rows.length}
        maxRows={safeMaxRows}
        total={total}
        remaining={remaining}
        maxTotal={safeMaxTotal}
        isOverLimit={isOverLimit}
        canNormalize={canNormalize}
        labels={resolvedLabels}
        onNormalize={state.handleNormalize}
      />

      <SplitFieldMessages
        description={description}
        descriptionId={descriptionId}
        isOverLimit={isOverLimit}
        overLimitId={overLimitId}
        overLimitMessage={resolvedLabels.overLimitLabel(total, safeMaxTotal)}
        error={error}
        errorId={errorId}
      />
    </fieldset>
  );
}
