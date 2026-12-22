"use client";

import * as React from "react";
import { Check, Loader2, X } from "lucide-react";
import { cn } from "../lib/utils";
import { useSheetCellTabIndex } from "./cell-active-context";

/** Controls whether an editable cell commits on blur (`"blur"`) or via explicit Save/Cancel buttons (`"explicit"`). */
export type EditableCommitMode = "blur" | "explicit";

export interface BaseEditableCellProps {
  readOnly?: boolean | undefined;
  ariaLabel?: string | undefined;
  placeholder?: string | undefined;
  className?: string | undefined;
  /** Marks the cell as currently saving (`aria-busy="true"`, disabled editing trigger, and spinner). */
  saving?: boolean | undefined;
  /** External/server error message rendered inline with `role="alert"`. */
  error?: string | undefined;
  /** Commit strategy: `"blur"` (default) commits on blur/Enter; `"explicit"` shows Save/Cancel buttons. */
  commitMode?: EditableCommitMode | undefined;
  /** Accessible label for the Save button in `"explicit"` mode (default: `"Save"`). */
  saveLabel?: string | undefined;
  /** Accessible label for the Cancel button in `"explicit"` mode (default: `"Cancel"`). */
  cancelLabel?: string | undefined;
}

export interface ImeEditorState {
  editing: boolean;
  saving: boolean;
  draft: string;
  error: string | null;
  inputRef: React.RefObject<HTMLInputElement | null>;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  startEdit: (initialDraft: string) => void;
  setDraft: React.Dispatch<React.SetStateAction<string>>;
  setError: React.Dispatch<React.SetStateAction<string | null>>;
  cancel: () => void;
  finish: (restoreFocus?: boolean) => void;
  commitValue: (restoreFocus: boolean, action: () => void | Promise<unknown>) => void;
  isCancelled: () => boolean;
  isSettled: () => boolean;
  bindComposition: {
    onCompositionStart: () => void;
    onCompositionEnd: () => void;
  };
  isComposing: () => boolean;
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    (typeof value === "object" || typeof value === "function") &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

function extractCommitErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message.trim();
  }
  if (typeof err === "string" && err.trim().length > 0) {
    return err.trim();
  }
  return "Failed to save changes";
}

function useEditableCellFocusEffects(
  editing: boolean,
  readOnly: boolean,
  inputRef: React.RefObject<HTMLInputElement | null>,
  triggerRef: React.RefObject<HTMLButtonElement | null>,
  restoreFocusRef: React.MutableRefObject<boolean>,
  onReadOnlyCancel: () => void
): void {
  React.useEffect(() => {
    if (readOnly && editing) {
      onReadOnlyCancel();
    }
  }, [readOnly, editing, onReadOnlyCancel]);

  React.useEffect(() => {
    if (editing && !readOnly && inputRef.current) {
      inputRef.current.focus();
      if (inputRef.current.type !== "date" && typeof inputRef.current.select === "function") {
        inputRef.current.select();
      }
    } else if (!editing && restoreFocusRef.current) {
      restoreFocusRef.current = false;
      triggerRef.current?.focus();
    }
  }, [editing, readOnly, inputRef, triggerRef, restoreFocusRef]);
}

function useAsyncCellCommit(
  settledRef: React.MutableRefObject<boolean>,
  mountedRef: React.RefObject<boolean>,
  finish: (restoreFocus?: boolean) => void,
  setInternalSaving: React.Dispatch<React.SetStateAction<boolean>>,
  setError: React.Dispatch<React.SetStateAction<string | null>>
) {
  return React.useCallback(
    (restoreFocus: boolean, action: () => void | Promise<unknown>) => {
      settledRef.current = true;
      let outcome: void | Promise<unknown>;
      try {
        outcome = action();
      } catch (err) {
        settledRef.current = false;
        setError(extractCommitErrorMessage(err));
        return;
      }
      if (!isPromiseLike(outcome)) {
        finish(restoreFocus);
        return;
      }
      setInternalSaving(true);
      setError(null);
      Promise.resolve(outcome).then(
        () => {
          if (!mountedRef.current) return;
          setInternalSaving(false);
          finish(restoreFocus);
        },
        (err: unknown) => {
          if (!mountedRef.current) return;
          settledRef.current = false;
          setInternalSaving(false);
          setError(extractCommitErrorMessage(err));
        }
      );
    },
    [finish, mountedRef, setError, setInternalSaving, settledRef]
  );
}

export function useImeEditableCell(readOnly: boolean, externalSaving: boolean): ImeEditorState {
  const [editing, setEditing] = React.useState(false);
  const [internalSaving, setInternalSaving] = React.useState(false);
  const [draft, setDraft] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const composingRef = React.useRef(false);
  const cancelledRef = React.useRef(false);
  const settledRef = React.useRef(false);
  const restoreFocusRef = React.useRef(false);
  const mountedRef = React.useRef(true);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const effectiveSaving = externalSaving || internalSaving;

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleReadOnlyCancel = React.useCallback(() => {
    cancelledRef.current = true;
    settledRef.current = true;
    restoreFocusRef.current = false;
    setEditing(false);
    setInternalSaving(false);
    setError(null);
  }, []);

  useEditableCellFocusEffects(
    editing,
    readOnly,
    inputRef,
    triggerRef,
    restoreFocusRef,
    handleReadOnlyCancel
  );

  const startEdit = React.useCallback(
    (initialDraft: string) => {
      if (readOnly || effectiveSaving) return;
      cancelledRef.current = false;
      settledRef.current = false;
      restoreFocusRef.current = false;
      setDraft(initialDraft);
      setError(null);
      setEditing(true);
    },
    [readOnly, effectiveSaving]
  );

  const cancel = React.useCallback(() => {
    if (effectiveSaving) return;
    cancelledRef.current = true;
    settledRef.current = true;
    restoreFocusRef.current = true;
    setEditing(false);
    setError(null);
  }, [effectiveSaving]);

  const finish = React.useCallback((restoreFocus = false) => {
    settledRef.current = true;
    restoreFocusRef.current = restoreFocus;
    setEditing(false);
    setError(null);
  }, []);

  const commitValue = useAsyncCellCommit(
    settledRef,
    mountedRef,
    finish,
    setInternalSaving,
    setError
  );

  return {
    editing: editing && !readOnly,
    saving: effectiveSaving,
    draft,
    error,
    inputRef,
    triggerRef,
    startEdit,
    setDraft,
    setError,
    cancel,
    finish,
    commitValue,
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

export function normalizeErrorText(error: string | null | undefined): string | null {
  if (!error) return null;
  const trimmed = error.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function handleImeKeyDown(
  event: React.KeyboardEvent<HTMLInputElement>,
  editor: ImeEditorState,
  onCommit: (restoreFocus: boolean) => void,
  saving: boolean
): void {
  if (editor.isComposing() || event.nativeEvent.isComposing) return;
  if (event.key === "Enter") {
    event.preventDefault();
    event.stopPropagation();
    if (!saving && !editor.isSettled()) onCommit(true);
  } else if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    editor.cancel();
  }
}

function handleBlurCommit(
  editor: ImeEditorState,
  onCommit: (restoreFocus: boolean) => void,
  commitMode: EditableCommitMode,
  saving: boolean
): void {
  if (commitMode === "explicit" || saving || editor.isCancelled() || editor.isSettled()) return;
  onCommit(false);
}

export const CELL_BUTTON_CLASS =
  "flex w-full min-h-8 items-center gap-1.5 text-left rounded px-1.5 py-0.5 text-sm transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const CELL_INPUT_CLASS =
  "h-8 w-full min-w-0 rounded border border-ring bg-background px-1.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function CellSavingSpinner() {
  return (
    <Loader2
      aria-hidden="true"
      className="h-3.5 w-3.5 shrink-0 animate-spin motion-reduce:animate-none text-muted-foreground"
    />
  );
}

export function CellErrorAlert({ id, message }: { id: string; message: string | null }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="text-[11px] text-destructive">
      {message}
    </p>
  );
}

export interface CellDisplayTriggerProps {
  editor: ImeEditorState;
  readOnly: boolean;
  saving: boolean;
  externalError?: string | undefined;
  ariaLabel: string;
  initialDraft: string;
  displayText: string;
  isEmpty: boolean;
  isFallback?: boolean | undefined;
  mono?: boolean | undefined;
  suffix?: React.ReactNode | undefined;
  className?: string | undefined;
}

function ReadOnlyCellDisplay({
  saving,
  errorId,
  errorText,
  displayText,
  isMuted,
  isFallback,
  mono,
  suffix,
  className,
}: {
  saving: boolean;
  errorId: string;
  errorText: string | null;
  displayText: string;
  isMuted: boolean;
  isFallback: boolean;
  mono?: boolean | undefined;
  suffix?: React.ReactNode | undefined;
  className?: string | undefined;
}) {
  const Tag = mono ? "code" : "span";
  return (
    <div className="space-y-0.5 min-w-0">
      <div
        aria-busy={saving ? true : undefined}
        data-fallback={isFallback ? "true" : undefined}
        className={cn(
          "flex items-center gap-1.5 px-1.5 py-0.5 min-w-0",
          mono ? "font-mono text-xs" : "text-sm",
          isMuted && "text-muted-foreground",
          className
        )}
      >
        <Tag className="min-w-0 flex-1 truncate">{displayText}</Tag>
        {saving ? <CellSavingSpinner /> : null}
        {suffix}
      </div>
      <CellErrorAlert id={errorId} message={errorText} />
    </div>
  );
}

export function CellDisplayTrigger({
  editor,
  readOnly,
  saving,
  externalError,
  ariaLabel,
  initialDraft,
  displayText,
  isEmpty,
  isFallback = false,
  mono,
  suffix,
  className,
}: CellDisplayTriggerProps) {
  const errorId = React.useId();
  const cellTabIndex = useSheetCellTabIndex();
  const errorText = normalizeErrorText(externalError);
  const isMuted = isEmpty || isFallback;

  if (readOnly) {
    return (
      <ReadOnlyCellDisplay
        saving={saving}
        errorId={errorId}
        errorText={errorText}
        displayText={displayText}
        isMuted={isMuted}
        isFallback={isFallback}
        mono={mono}
        suffix={suffix}
        className={className}
      />
    );
  }

  return (
    <div className="space-y-0.5 min-w-0">
      <button
        ref={editor.triggerRef}
        type="button"
        tabIndex={cellTabIndex}
        data-sheet-edit-trigger="true"
        data-fallback={isFallback ? "true" : undefined}
        aria-label={ariaLabel}
        aria-busy={saving ? true : undefined}
        aria-disabled={saving ? true : undefined}
        aria-describedby={errorText ? errorId : undefined}
        onClick={() => editor.startEdit(initialDraft)}
        className={cn(
          CELL_BUTTON_CLASS,
          mono && "font-mono text-xs",
          isMuted && "text-muted-foreground",
          saving && "cursor-wait opacity-75",
          errorText && "ring-1 ring-destructive",
          className
        )}
      >
        <span className="min-w-0 flex-1 truncate">{displayText}</span>
        {saving ? <CellSavingSpinner /> : null}
        {suffix}
      </button>
      <CellErrorAlert id={errorId} message={errorText} />
    </div>
  );
}

export interface ValidatedCellInputProps {
  editor: ImeEditorState;
  type: "text" | "url" | "date";
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"] | undefined;
  maxLength?: number | undefined;
  ariaLabel: string;
  onCommit: (restoreFocus: boolean) => void;
  commitMode: EditableCommitMode;
  saving: boolean;
  externalError?: string | undefined;
  saveLabel: string;
  cancelLabel: string;
  inputClassName?: string | undefined;
}

function ExplicitCommitButtons({
  saving,
  saveLabel,
  cancelLabel,
  onSave,
  onCancel,
}: {
  saving: boolean;
  saveLabel: string;
  cancelLabel: string;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <>
      <button
        type="button"
        aria-label={saveLabel}
        aria-busy={saving ? true : undefined}
        aria-disabled={saving ? true : undefined}
        onClick={() => {
          if (!saving) onSave();
        }}
        className={cn(
          "inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 shrink-0 items-center justify-center rounded border border-border bg-primary text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          saving && "cursor-wait opacity-70"
        )}
      >
        {saving ? (
          <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
        ) : (
          <Check aria-hidden="true" className="h-3.5 w-3.5" />
        )}
      </button>
      <button
        type="button"
        aria-label={cancelLabel}
        aria-disabled={saving ? true : undefined}
        onClick={onCancel}
        className={cn(
          "inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 shrink-0 items-center justify-center rounded border border-border bg-background text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          saving && "cursor-wait opacity-60"
        )}
      >
        <X aria-hidden="true" className="h-3.5 w-3.5" />
      </button>
    </>
  );
}

export function ValidatedCellInput({
  editor,
  type,
  inputMode,
  maxLength,
  ariaLabel,
  onCommit,
  commitMode,
  saving,
  externalError,
  saveLabel,
  cancelLabel,
  inputClassName,
}: ValidatedCellInputProps) {
  const errorId = React.useId();
  const displayError = normalizeErrorText(editor.error ?? externalError);

  return (
    <div className="space-y-0.5 min-w-0">
      <div className="flex items-center gap-1 min-w-0">
        <input
          ref={editor.inputRef}
          type={type}
          inputMode={inputMode}
          maxLength={maxLength}
          readOnly={saving}
          value={editor.draft}
          aria-label={ariaLabel}
          aria-busy={saving ? true : undefined}
          aria-invalid={displayError ? true : undefined}
          aria-describedby={displayError ? errorId : undefined}
          onChange={(e) => {
            if (saving) return;
            editor.setDraft(e.target.value);
            editor.setError(null);
          }}
          onBlur={() => handleBlurCommit(editor, onCommit, commitMode, saving)}
          onKeyDown={(e) => handleImeKeyDown(e, editor, onCommit, saving)}
          {...editor.bindComposition}
          className={cn(
            CELL_INPUT_CLASS,
            inputClassName,
            saving && "cursor-wait opacity-75",
            displayError && "border-destructive focus-visible:ring-destructive"
          )}
        />
        {commitMode === "explicit" ? (
          <ExplicitCommitButtons
            saving={saving}
            saveLabel={saveLabel}
            cancelLabel={cancelLabel}
            onSave={() => onCommit(true)}
            onCancel={() => editor.cancel()}
          />
        ) : null}
      </div>
      <CellErrorAlert id={errorId} message={displayError} />
    </div>
  );
}
