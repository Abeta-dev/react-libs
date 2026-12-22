"use client";

import {
  dateInputToEndOfDayISO,
  formatMinorCurrency,
  formatScaled,
  isoToDateInput,
  minorFactor,
  parseNonNeg,
} from "@abeta.dev/core/utils";
import { cn } from "../lib/utils";
import {
  CellDisplayTrigger,
  useImeEditableCell,
  ValidatedCellInput,
  type BaseEditableCellProps,
  type EditableCommitMode,
} from "./editable-cell-primitives";
import {
  EditableMediaUrlCell,
  EditableUrlCell,
  type EditableMediaUrlCellProps,
  type EditableUrlCellProps,
} from "./editable-url-cells";

export {
  EditableMediaUrlCell,
  EditableUrlCell,
  type EditableCommitMode,
  type EditableMediaUrlCellProps,
  type EditableUrlCellProps,
};

// ─── EditableTextCell ────────────────────────────────────────────────────────

export interface EditableTextCellProps extends BaseEditableCellProps {
  value: string;
  onCommit: (nextValue: string) => void | Promise<unknown>;
  maxLength?: number | undefined;
}

export function EditableTextCell({
  value,
  onCommit,
  readOnly = false,
  saving = false,
  error,
  commitMode = "blur",
  saveLabel = "Save",
  cancelLabel = "Cancel",
  ariaLabel = "Edit text cell",
  placeholder = "—",
  maxLength,
  className,
}: EditableTextCellProps) {
  const editor = useImeEditableCell(readOnly, saving);

  const commit = (restoreFocus: boolean) => {
    const trimmed = editor.draft.trim();
    if (trimmed !== value) {
      editor.commitValue(restoreFocus, () => onCommit(trimmed));
    } else {
      editor.finish(restoreFocus);
    }
  };

  if (editor.editing) {
    return (
      <ValidatedCellInput
        editor={editor}
        type="text"
        maxLength={maxLength}
        ariaLabel={ariaLabel}
        onCommit={commit}
        commitMode={commitMode}
        saving={editor.saving}
        externalError={error}
        saveLabel={saveLabel}
        cancelLabel={cancelLabel}
        inputClassName={className}
      />
    );
  }

  return (
    <CellDisplayTrigger
      editor={editor}
      readOnly={readOnly}
      saving={editor.saving}
      externalError={error}
      ariaLabel={ariaLabel}
      initialDraft={value}
      displayText={value || placeholder}
      isEmpty={!value}
      className={className}
    />
  );
}

// ─── EditableMoneyCell ───────────────────────────────────────────────────────

export interface EditableMoneyCellProps extends BaseEditableCellProps {
  /** Integer minor-unit amount (e.g. cents/paise), or `null` when empty. */
  valueMinor: number | null | undefined;
  /** ISO-4217 currency code (default: `"USD"`). */
  currency?: string | undefined;
  /** BCP-47 locale for default display formatting (default: `"en-US"`). */
  locale?: string | undefined;
  /** Custom display formatter overriding `formatMinorCurrency`. */
  formatDisplay?: ((minor: number | null | undefined, currency: string) => string) | undefined;
  /** Localized invalid-number alert message. */
  invalidMessage?: string | undefined;
  onCommit: (nextMinor: number | null) => void | Promise<unknown>;
}

export function EditableMoneyCell({
  valueMinor,
  currency = "USD",
  locale = "en-US",
  formatDisplay,
  invalidMessage = "Enter a valid non-negative amount",
  onCommit,
  readOnly = false,
  saving = false,
  error,
  commitMode = "blur",
  saveLabel = "Save",
  cancelLabel = "Cancel",
  ariaLabel = "Edit currency amount",
  placeholder = "—",
  className,
}: EditableMoneyCellProps) {
  const editor = useImeEditableCell(readOnly, saving);
  const scale = minorFactor(currency);

  const commit = (restoreFocus: boolean) => {
    const trimmed = editor.draft.trim();
    if (trimmed.length === 0) {
      if (valueMinor != null) {
        editor.commitValue(restoreFocus, () => onCommit(null));
      } else {
        editor.finish(restoreFocus);
      }
      return;
    }
    const parsed = parseNonNeg(trimmed, scale);
    if (parsed === null) {
      editor.setError(invalidMessage);
      return;
    }
    if (parsed !== valueMinor) {
      editor.commitValue(restoreFocus, () => onCommit(parsed));
    } else {
      editor.finish(restoreFocus);
    }
  };

  if (editor.editing) {
    return (
      <ValidatedCellInput
        editor={editor}
        type="text"
        inputMode={scale > 1 ? "decimal" : "numeric"}
        ariaLabel={ariaLabel}
        onCommit={commit}
        commitMode={commitMode}
        saving={editor.saving}
        externalError={error}
        saveLabel={saveLabel}
        cancelLabel={cancelLabel}
        inputClassName={cn("text-right tabular-nums", className)}
      />
    );
  }

  let formatted: string;
  if (valueMinor == null) {
    formatted = placeholder;
  } else if (formatDisplay) {
    formatted = formatDisplay(valueMinor, currency);
  } else {
    formatted = formatMinorCurrency(valueMinor, currency, { locale });
  }

  return (
    <CellDisplayTrigger
      editor={editor}
      readOnly={readOnly}
      saving={editor.saving}
      externalError={error}
      ariaLabel={ariaLabel}
      initialDraft={formatScaled(valueMinor, scale)}
      displayText={formatted}
      isEmpty={valueMinor == null}
      className={cn("text-right tabular-nums", className)}
    />
  );
}

// ─── EditableDateCell ────────────────────────────────────────────────────────

export interface EditableDateCellProps extends BaseEditableCellProps {
  /** ISO-8601 timestamp string or `null` when unset. */
  valueIso: string | null | undefined;
  /** Fallback ISO-8601 timestamp rendered muted when `valueIso` is unset. */
  fallbackIso?: string | null | undefined;
  /** Displays a semantic overdue badge alongside the formatted date (default: `false`). */
  overdue?: boolean | undefined;
  /** Localized text for the overdue badge (default: `"Overdue"`). */
  overdueLabel?: string | undefined;
  /** IANA timezone for date-input conversion (default: `"UTC"`). */
  timeZone?: string | undefined;
  /** Optional custom display formatter. */
  formatDisplay?: ((iso: string | null | undefined, timeZone: string) => string) | undefined;
  /** Localized invalid-date alert message. */
  invalidMessage?: string | undefined;
  onCommit: (nextIso: string | null) => void | Promise<unknown>;
}

export function EditableDateCell({
  valueIso,
  fallbackIso,
  overdue = false,
  overdueLabel = "Overdue",
  timeZone = "UTC",
  formatDisplay,
  invalidMessage = "Enter a valid date",
  onCommit,
  readOnly = false,
  saving = false,
  error,
  commitMode = "blur",
  saveLabel = "Save",
  cancelLabel = "Cancel",
  ariaLabel = "Edit date cell",
  placeholder = "—",
  className,
}: EditableDateCellProps) {
  const editor = useImeEditableCell(readOnly, saving);
  const effectiveIso = valueIso || fallbackIso || null;
  const isFallback = !valueIso && Boolean(fallbackIso);
  const dateInputVal = isoToDateInput(effectiveIso, timeZone);

  const commit = (restoreFocus: boolean) => {
    const trimmed = editor.draft.trim();
    if (trimmed === dateInputVal) {
      editor.finish(restoreFocus);
      return;
    }
    if (trimmed.length === 0) {
      if (valueIso) {
        editor.commitValue(restoreFocus, () => onCommit(null));
      } else {
        editor.finish(restoreFocus);
      }
      return;
    }
    const nextIso = dateInputToEndOfDayISO(trimmed, timeZone);
    if (!nextIso) {
      editor.setError(invalidMessage);
      return;
    }
    if (nextIso !== valueIso) {
      editor.commitValue(restoreFocus, () => onCommit(nextIso));
    } else {
      editor.finish(restoreFocus);
    }
  };

  if (editor.editing) {
    return (
      <ValidatedCellInput
        editor={editor}
        type="date"
        ariaLabel={ariaLabel}
        onCommit={commit}
        commitMode={commitMode}
        saving={editor.saving}
        externalError={error}
        saveLabel={saveLabel}
        cancelLabel={cancelLabel}
        inputClassName={cn("tabular-nums", className)}
      />
    );
  }

  let display: string;
  if (!effectiveIso) {
    display = placeholder;
  } else if (formatDisplay) {
    display = formatDisplay(effectiveIso, timeZone);
  } else {
    display = dateInputVal || placeholder;
  }

  const overdueBadge = overdue ? (
    <span
      data-slot="editable-date-overdue"
      className="inline-flex shrink-0 items-center rounded-full bg-destructive/10 px-1.5 py-0.5 text-[11px] font-semibold text-destructive"
    >
      {overdueLabel}
    </span>
  ) : null;

  return (
    <CellDisplayTrigger
      editor={editor}
      readOnly={readOnly}
      saving={editor.saving}
      externalError={error}
      ariaLabel={ariaLabel}
      initialDraft={dateInputVal}
      displayText={display}
      isEmpty={!effectiveIso}
      isFallback={isFallback}
      suffix={overdueBadge}
      className={cn("tabular-nums", className)}
    />
  );
}

// ─── EditableCodeCell ────────────────────────────────────────────────────────

type CodeTransform = "uppercase" | "lowercase" | "none";

function resolveCodeTransformClass(transform: CodeTransform): string | undefined {
  if (transform === "uppercase") return "uppercase";
  if (transform === "lowercase") return "lowercase";
  return undefined;
}

export interface EditableCodeCellProps extends BaseEditableCellProps {
  value: string | null | undefined;
  /** Transform applied on commit (default: `"uppercase"`). */
  transform?: CodeTransform | undefined;
  /** Optional validation regex tested against the transformed value. */
  pattern?: RegExp | undefined;
  maxLength?: number | undefined;
  invalidMessage?: string | undefined;
  onCommit: (nextCode: string) => void | Promise<unknown>;
}

export function EditableCodeCell({
  value,
  transform = "uppercase",
  pattern,
  maxLength,
  invalidMessage = "Invalid code format",
  onCommit,
  readOnly = false,
  saving = false,
  error,
  commitMode = "blur",
  saveLabel = "Save",
  cancelLabel = "Cancel",
  ariaLabel = "Edit code cell",
  placeholder = "—",
  className,
}: EditableCodeCellProps) {
  const editor = useImeEditableCell(readOnly, saving);
  const safeValue = value ?? "";
  const transformClass = resolveCodeTransformClass(transform);

  const normalizeCode = (raw: string): string => {
    const trimmed = raw.trim();
    if (transform === "uppercase") return trimmed.toUpperCase();
    if (transform === "lowercase") return trimmed.toLowerCase();
    return trimmed;
  };

  const commit = (restoreFocus: boolean) => {
    const next = normalizeCode(editor.draft);
    if (next.length > 0 && pattern) {
      pattern.lastIndex = 0;
      if (!pattern.test(next)) {
        editor.setError(invalidMessage);
        return;
      }
    }
    if (next !== safeValue) {
      editor.commitValue(restoreFocus, () => onCommit(next));
    } else {
      editor.finish(restoreFocus);
    }
  };

  if (editor.editing) {
    return (
      <ValidatedCellInput
        editor={editor}
        type="text"
        maxLength={maxLength}
        ariaLabel={ariaLabel}
        onCommit={commit}
        commitMode={commitMode}
        saving={editor.saving}
        externalError={error}
        saveLabel={saveLabel}
        cancelLabel={cancelLabel}
        inputClassName={cn("font-mono text-xs", transformClass, className)}
      />
    );
  }

  return (
    <CellDisplayTrigger
      editor={editor}
      readOnly={readOnly}
      saving={editor.saving}
      externalError={error}
      ariaLabel={ariaLabel}
      initialDraft={safeValue}
      displayText={safeValue || placeholder}
      isEmpty={!safeValue}
      mono
      className={cn(safeValue && transformClass, className)}
    />
  );
}
