"use client";

import * as React from "react";
import {
  dateInputToEndOfDayISO,
  formatMinorCurrency,
  formatScaled,
  isoToDateInput,
  minorFactor,
  parseNonNeg,
  safeAllowedHostUrl,
  safeHttpUrl,
} from "@abeta.dev/core/utils";
import { ExternalLink } from "lucide-react";
import { cn } from "../lib/utils";
import { useSheetCellTabIndex } from "./cell-active-context";

interface BaseEditableCellProps {
  readOnly?: boolean | undefined;
  ariaLabel?: string | undefined;
  placeholder?: string | undefined;
  className?: string | undefined;
}

interface ImeEditorState {
  editing: boolean;
  draft: string;
  error: string | null;
  inputRef: React.RefObject<HTMLInputElement | null>;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  startEdit: (initialDraft: string) => void;
  setDraft: React.Dispatch<React.SetStateAction<string>>;
  setError: React.Dispatch<React.SetStateAction<string | null>>;
  cancel: () => void;
  finish: (restoreFocus?: boolean) => void;
  isCancelled: () => boolean;
  isSettled: () => boolean;
  bindComposition: {
    onCompositionStart: () => void;
    onCompositionEnd: () => void;
  };
  isComposing: () => boolean;
}

function useImeEditableCell(readOnly: boolean): ImeEditorState {
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const composingRef = React.useRef(false);
  const cancelledRef = React.useRef(false);
  const settledRef = React.useRef(false);
  const restoreFocusRef = React.useRef(false);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);

  const startEdit = React.useCallback(
    (initialDraft: string) => {
      if (readOnly) return;
      cancelledRef.current = false;
      settledRef.current = false;
      restoreFocusRef.current = false;
      setDraft(initialDraft);
      setError(null);
      setEditing(true);
    },
    [readOnly]
  );

  React.useEffect(() => {
    if (readOnly && editing) {
      cancelledRef.current = true;
      settledRef.current = true;
      restoreFocusRef.current = false;
      setEditing(false);
      setError(null);
    }
  }, [readOnly, editing]);

  React.useEffect(() => {
    if (editing && !readOnly && inputRef.current) {
      inputRef.current.focus();
      if (
        inputRef.current.type !== "date" &&
        typeof inputRef.current.select === "function"
      ) {
        inputRef.current.select();
      }
    } else if (!editing && restoreFocusRef.current) {
      restoreFocusRef.current = false;
      triggerRef.current?.focus();
    }
  }, [editing, readOnly]);

  const cancel = React.useCallback(() => {
    cancelledRef.current = true;
    settledRef.current = true;
    restoreFocusRef.current = true;
    setEditing(false);
    setError(null);
  }, []);

  const finish = React.useCallback((restoreFocus = false) => {
    settledRef.current = true;
    restoreFocusRef.current = restoreFocus;
    setEditing(false);
    setError(null);
  }, []);

  return {
    editing: editing && !readOnly,
    draft,
    error,
    inputRef,
    triggerRef,
    startEdit,
    setDraft,
    setError,
    cancel,
    finish,
    isCancelled: () => cancelledRef.current,
    isSettled: () => settledRef.current,
    bindComposition: {
      onCompositionStart: () => {
        composingRef.current = true;
      },
      onCompositionEnd: () => {
        composingRef.current = false;
      },
    },
    isComposing: () => composingRef.current,
  };
}

function handleImeKeyDown(
  event: React.KeyboardEvent<HTMLInputElement>,
  editor: ImeEditorState,
  onCommit: (restoreFocus: boolean) => void
): void {
  if (editor.isComposing() || event.nativeEvent.isComposing) {
    return;
  }
  if (event.key === "Enter") {
    event.preventDefault();
    event.stopPropagation();
    if (!editor.isSettled()) {
      onCommit(true);
    }
  } else if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    editor.cancel();
  }
}

function handleBlurCommit(
  editor: ImeEditorState,
  onCommit: (restoreFocus: boolean) => void
): void {
  if (editor.isCancelled() || editor.isSettled()) return;
  onCommit(false);
}

const CELL_BUTTON_CLASS =
  "w-full min-h-8 text-left truncate rounded px-1.5 py-0.5 text-sm transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const CELL_INPUT_CLASS =
  "h-8 w-full rounded border border-ring bg-background px-1.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

interface CellDisplayTriggerProps {
  editor: ImeEditorState;
  readOnly: boolean;
  ariaLabel: string;
  initialDraft: string;
  displayText: string;
  isEmpty: boolean;
  mono?: boolean | undefined;
  className?: string | undefined;
}

function CellDisplayTrigger({
  editor,
  readOnly,
  ariaLabel,
  initialDraft,
  displayText,
  isEmpty,
  mono,
  className,
}: CellDisplayTriggerProps) {
  const tabIndex = useSheetCellTabIndex();
  if (readOnly) {
    const Tag = mono ? "code" : "span";
    return <Tag className={cn("block truncate px-1.5 py-0.5", mono ? "font-mono text-xs" : "text-sm", className)}>{displayText}</Tag>;
  }
  return (
    <button
      ref={editor.triggerRef}
      type="button"
      tabIndex={tabIndex}
      data-sheet-edit-trigger="true"
      aria-label={ariaLabel}
      onClick={() => editor.startEdit(initialDraft)}
      className={cn(CELL_BUTTON_CLASS, mono && "font-mono text-xs", isEmpty && "text-muted-foreground", className)}
    >
      {displayText}
    </button>
  );
}

interface ValidatedCellInputProps {
  editor: ImeEditorState;
  type: "text" | "url" | "date";
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"] | undefined;
  ariaLabel: string;
  onCommit: (restoreFocus: boolean) => void;
  inputClassName?: string | undefined;
}

function ValidatedCellInput({
  editor,
  type,
  inputMode,
  ariaLabel,
  onCommit,
  inputClassName,
}: ValidatedCellInputProps) {
  const errorId = React.useId();

  return (
    <div className="space-y-0.5">
      <input
        ref={editor.inputRef}
        type={type}
        inputMode={inputMode}
        value={editor.draft}
        aria-label={ariaLabel}
        aria-invalid={editor.error ? true : undefined}
        aria-describedby={editor.error ? errorId : undefined}
        onChange={(e) => {
          editor.setDraft(e.target.value);
          editor.setError(null);
        }}
        onBlur={() => handleBlurCommit(editor, onCommit)}
        onKeyDown={(e) => handleImeKeyDown(e, editor, onCommit)}
        {...editor.bindComposition}
        className={cn(
          CELL_INPUT_CLASS,
          inputClassName,
          editor.error && "border-destructive focus-visible:ring-destructive"
        )}
      />
      {editor.error ? (
        <p id={errorId} role="alert" className="text-[11px] text-destructive">
          {editor.error}
        </p>
      ) : null}
    </div>
  );
}

// ─── EditableTextCell ────────────────────────────────────────────────────────

export interface EditableTextCellProps extends BaseEditableCellProps {
  value: string;
  onCommit: (nextValue: string) => void;
  maxLength?: number | undefined;
}

export function EditableTextCell({
  value,
  onCommit,
  readOnly = false,
  ariaLabel = "Edit text cell",
  placeholder = "—",
  maxLength,
  className,
}: EditableTextCellProps) {
  const editor = useImeEditableCell(readOnly);

  const commit = (restoreFocus: boolean) => {
    const trimmed = editor.draft.trim();
    editor.finish(restoreFocus);
    if (trimmed !== value) {
      onCommit(trimmed);
    }
  };

  if (editor.editing) {
    return (
      <input
        ref={editor.inputRef}
        type="text"
        value={editor.draft}
        maxLength={maxLength}
        aria-label={ariaLabel}
        onChange={(e) => editor.setDraft(e.target.value)}
        onBlur={() => handleBlurCommit(editor, commit)}
        onKeyDown={(e) => handleImeKeyDown(e, editor, commit)}
        {...editor.bindComposition}
        className={cn(CELL_INPUT_CLASS, className)}
      />
    );
  }

  return (
    <CellDisplayTrigger
      editor={editor}
      readOnly={readOnly}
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
  onCommit: (nextMinor: number | null) => void;
}

export function EditableMoneyCell({
  valueMinor,
  currency = "USD",
  locale = "en-US",
  formatDisplay,
  invalidMessage = "Enter a valid non-negative amount",
  onCommit,
  readOnly = false,
  ariaLabel = "Edit currency amount",
  placeholder = "—",
  className,
}: EditableMoneyCellProps) {
  const editor = useImeEditableCell(readOnly);
  const scale = minorFactor(currency);

  const commit = (restoreFocus: boolean) => {
    const trimmed = editor.draft.trim();
    if (trimmed.length === 0) {
      editor.finish(restoreFocus);
      if (valueMinor != null) onCommit(null);
      return;
    }
    const parsed = parseNonNeg(trimmed, scale);
    if (parsed === null) {
      editor.setError(invalidMessage);
      return;
    }
    editor.finish(restoreFocus);
    if (parsed !== valueMinor) {
      onCommit(parsed);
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
  /** IANA timezone for date-input conversion (default: `"UTC"`). */
  timeZone?: string | undefined;
  /** Optional custom display formatter. */
  formatDisplay?: ((iso: string | null | undefined, timeZone: string) => string) | undefined;
  /** Localized invalid-date alert message. */
  invalidMessage?: string | undefined;
  onCommit: (nextIso: string | null) => void;
}

export function EditableDateCell({
  valueIso,
  timeZone = "UTC",
  formatDisplay,
  invalidMessage = "Enter a valid date",
  onCommit,
  readOnly = false,
  ariaLabel = "Edit date cell",
  placeholder = "—",
  className,
}: EditableDateCellProps) {
  const editor = useImeEditableCell(readOnly);
  const dateInputVal = isoToDateInput(valueIso, timeZone);

  const commit = (restoreFocus: boolean) => {
    const trimmed = editor.draft.trim();
    if (trimmed === dateInputVal) {
      editor.finish(restoreFocus);
      return;
    }
    if (trimmed.length === 0) {
      editor.finish(restoreFocus);
      if (valueIso) onCommit(null);
      return;
    }
    const nextIso = dateInputToEndOfDayISO(trimmed, timeZone);
    if (!nextIso) {
      editor.setError(invalidMessage);
      return;
    }
    editor.finish(restoreFocus);
    if (nextIso !== valueIso) {
      onCommit(nextIso);
    }
  };

  if (editor.editing) {
    return (
      <ValidatedCellInput
        editor={editor}
        type="date"
        ariaLabel={ariaLabel}
        onCommit={commit}
        inputClassName={cn("tabular-nums", className)}
      />
    );
  }

  let display: string;
  if (!valueIso) {
    display = placeholder;
  } else if (formatDisplay) {
    display = formatDisplay(valueIso, timeZone);
  } else {
    display = dateInputVal || placeholder;
  }

  return (
    <CellDisplayTrigger
      editor={editor}
      readOnly={readOnly}
      ariaLabel={ariaLabel}
      initialDraft={dateInputVal}
      displayText={display}
      isEmpty={!valueIso}
      className={cn("tabular-nums", className)}
    />
  );
}

// ─── EditableUrlCell ─────────────────────────────────────────────────────────

export interface EditableUrlCellProps extends BaseEditableCellProps {
  value: string | null | undefined;
  /** Optional host allowlist enforced via `safeAllowedHostUrl`. */
  allowedHosts?: ReadonlyArray<string> | undefined;
  /** Allow subdomains of `allowedHosts` (default: `false`). */
  allowSubdomains?: boolean | undefined;
  invalidMessage?: string | undefined;
  onCommit: (nextUrl: string | null) => void;
}

export function EditableUrlCell({
  value,
  allowedHosts,
  allowSubdomains = false,
  invalidMessage = "Enter a valid http(s) URL",
  onCommit,
  readOnly = false,
  ariaLabel = "Edit URL cell",
  placeholder = "—",
  className,
}: EditableUrlCellProps) {
  const editor = useImeEditableCell(readOnly);
  const cellTabIndex = useSheetCellTabIndex();
  const validate = (raw: string): string | null =>
    allowedHosts !== undefined
      ? safeAllowedHostUrl(raw, allowedHosts, { httpsOnly: true, allowSubdomains })
      : safeHttpUrl(raw);

  const commit = (restoreFocus: boolean) => {
    const trimmed = editor.draft.trim();
    if (trimmed.length === 0) {
      editor.finish(restoreFocus);
      if (value) onCommit(null);
      return;
    }
    const safe = validate(trimmed);
    if (!safe) {
      editor.setError(invalidMessage);
      return;
    }
    editor.finish(restoreFocus);
    if (safe !== value) {
      onCommit(safe);
    }
  };

  if (editor.editing) {
    return (
      <ValidatedCellInput
        editor={editor}
        type="url"
        ariaLabel={ariaLabel}
        onCommit={commit}
        inputClassName={className}
      />
    );
  }

  const safeHref = value ? validate(value) : null;

  return (
    <div className={cn("flex items-center gap-1 min-w-0", className)}>
      {readOnly ? (
        <span className="truncate px-1.5 py-0.5 text-sm">{value || placeholder}</span>
      ) : (
        <button
          ref={editor.triggerRef}
          type="button"
          tabIndex={cellTabIndex}
          data-sheet-edit-trigger="true"
          aria-label={ariaLabel}
          onClick={() => editor.startEdit(value ?? "")}
          className={cn(CELL_BUTTON_CLASS, "min-w-0 flex-1", !value && "text-muted-foreground")}
        >
          {value || placeholder}
        </button>
      )}
      {safeHref ? (
        <a
          href={safeHref}
          target="_blank"
          rel="noopener noreferrer"
          tabIndex={cellTabIndex}
          aria-label={`Open ${safeHref}`}
          onClick={(e) => e.stopPropagation()}
          className="inline-flex min-h-11 min-w-11 sm:min-h-7 sm:min-w-7 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
        </a>
      ) : null}
    </div>
  );
}

// ─── EditableCodeCell ────────────────────────────────────────────────────────

export interface EditableCodeCellProps extends BaseEditableCellProps {
  value: string;
  /** Optional transform applied on commit (e.g. `"uppercase"` or `"lowercase"`). */
  transform?: "uppercase" | "lowercase" | "none" | undefined;
  /** Optional validation regex tested against the transformed value. */
  pattern?: RegExp | undefined;
  invalidMessage?: string | undefined;
  onCommit: (nextCode: string) => void;
}

export function EditableCodeCell({
  value,
  transform = "none",
  pattern,
  invalidMessage = "Invalid code format",
  onCommit,
  readOnly = false,
  ariaLabel = "Edit code cell",
  placeholder = "—",
  className,
}: EditableCodeCellProps) {
  const editor = useImeEditableCell(readOnly);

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
    editor.finish(restoreFocus);
    if (next !== value) {
      onCommit(next);
    }
  };

  if (editor.editing) {
    return (
      <ValidatedCellInput
        editor={editor}
        type="text"
        ariaLabel={ariaLabel}
        onCommit={commit}
        inputClassName={cn("font-mono text-xs", className)}
      />
    );
  }

  return (
    <CellDisplayTrigger
      editor={editor}
      readOnly={readOnly}
      ariaLabel={ariaLabel}
      initialDraft={value}
      displayText={value || placeholder}
      isEmpty={!value}
      mono
      className={className}
    />
  );
}
