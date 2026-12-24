"use client";

import * as React from "react";
import { safeAllowedHostUrl, safeHttpUrl } from "@abeta.dev/core/utils";
import { ExternalLink, Image as ImageIcon, ImageOff } from "lucide-react";
import { cn } from "../lib/utils";
import { useSheetCellTabIndex } from "./cell-active-context";
import {
  CELL_BUTTON_CLASS,
  CellErrorAlert,
  CellSavingSpinner,
  normalizeErrorText,
  useImeEditableCell,
  ValidatedCellInput,
  type BaseEditableCellProps,
  type ImeEditorState,
} from "./editable-cell-primitives";

function validateCellUrl(
  raw: string,
  allowedHosts: ReadonlyArray<string> | undefined,
  allowSubdomains: boolean
): string | null {
  return allowedHosts !== undefined
    ? safeAllowedHostUrl(raw, allowedHosts, { httpsOnly: true, allowSubdomains })
    : safeHttpUrl(raw);
}

function useUrlCellController(options: {
  value: string | null | undefined;
  allowedHosts: ReadonlyArray<string> | undefined;
  allowSubdomains: boolean;
  invalidMessage: string;
  onCommit: (nextUrl: string | null) => void | Promise<unknown>;
  readOnly: boolean;
  saving: boolean;
}): { editor: ImeEditorState; safeHref: string | null; commit: (restoreFocus: boolean) => void } {
  const { value, allowedHosts, allowSubdomains, invalidMessage, onCommit, readOnly, saving } =
    options;
  const editor = useImeEditableCell(readOnly, saving);
  const safeHref = value ? validateCellUrl(value, allowedHosts, allowSubdomains) : null;

  const commit = (restoreFocus: boolean) => {
    const trimmed = editor.draft.trim();
    const currentTrimmed = (value ?? "").trim();
    if (trimmed.length === 0) {
      if (currentTrimmed.length > 0) {
        editor.commitValue(restoreFocus, () => onCommit(null));
      } else {
        editor.finish(restoreFocus);
      }
      return;
    }
    const safe = validateCellUrl(trimmed, allowedHosts, allowSubdomains);
    if (!safe) {
      editor.setError(invalidMessage);
      return;
    }
    if (trimmed === currentTrimmed || safe === value) {
      editor.finish(restoreFocus);
    } else {
      editor.commitValue(restoreFocus, () => onCommit(safe));
    }
  };

  return { editor, safeHref, commit };
}

function UrlReadOnlyContent({
  value,
  safeHref,
  linkLabel,
  displayText,
  cellTabIndex,
}: {
  value: string | null | undefined;
  safeHref: string | null;
  linkLabel?: string | undefined;
  displayText: string;
  cellTabIndex: number | undefined;
}) {
  if (safeHref && linkLabel) {
    return (
      <a
        href={safeHref}
        target="_blank"
        rel="noopener noreferrer"
        tabIndex={cellTabIndex}
        onClick={(e) => e.stopPropagation()}
        className="inline-flex min-h-11 sm:min-h-7 min-w-0 flex-1 items-center gap-1 rounded px-1.5 py-0.5 text-sm text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="truncate">{linkLabel}</span>
        <ExternalLink aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      </a>
    );
  }
  return (
    <span
      className={cn(
        "min-w-0 flex-1 truncate px-1.5 py-0.5 text-sm",
        !value && "text-muted-foreground"
      )}
    >
      {displayText}
    </span>
  );
}

function UrlTriggerButton({
  editor,
  value,
  displayText,
  ariaLabel,
  saving,
  errorText,
  errorId,
  cellTabIndex,
}: {
  editor: ImeEditorState;
  value: string | null | undefined;
  displayText: string;
  ariaLabel: string;
  saving: boolean;
  errorText: string | null;
  errorId: string;
  cellTabIndex: number | undefined;
}) {
  return (
    <button
      ref={editor.triggerRef}
      type="button"
      tabIndex={cellTabIndex}
      data-sheet-edit-trigger="true"
      aria-label={ariaLabel}
      aria-busy={saving ? true : undefined}
      aria-disabled={saving ? true : undefined}
      aria-describedby={errorText ? errorId : undefined}
      onClick={() => editor.startEdit(value ?? "")}
      className={cn(
        CELL_BUTTON_CLASS,
        "min-w-0 flex-1",
        !value && "text-muted-foreground",
        saving && "cursor-wait opacity-75",
        errorText && "ring-1 ring-destructive"
      )}
    >
      <span className="min-w-0 flex-1 truncate">{displayText}</span>
      {saving ? <CellSavingSpinner /> : null}
    </button>
  );
}

function UrlExternalIconLink({
  href,
  ariaLabel,
  cellTabIndex,
}: {
  href: string;
  ariaLabel: string;
  cellTabIndex: number | undefined;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      tabIndex={cellTabIndex}
      aria-label={ariaLabel}
      onClick={(e) => e.stopPropagation()}
      className="inline-flex min-h-11 min-w-11 sm:min-h-7 sm:min-w-7 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
    </a>
  );
}

function resolveUrlAriaLabel(
  ariaLabel: string | undefined,
  trimmedValue: string,
  displayText: string,
  placeholder: string,
  fallback: string
): string {
  const trimmedAria = ariaLabel?.trim();
  if (trimmedAria) return trimmedAria;
  if (trimmedValue) return `Edit ${displayText}`;
  const p = placeholder.trim();
  return p && !/^[—–-]+$/.test(p) ? p : fallback;
}

interface UrlDisplayRowProps {
  editor: ImeEditorState;
  value: string | null | undefined;
  safeHref: string | null;
  linkLabel?: string | undefined;
  leading?: React.ReactNode | undefined;
  readOnly: boolean;
  saving: boolean;
  externalError?: string | undefined;
  ariaLabel?: string | undefined;
  fallbackLabel: string;
  placeholder: string;
  className?: string | undefined;
}

function UrlDisplayRow({
  editor,
  value,
  safeHref,
  linkLabel,
  leading,
  readOnly,
  saving,
  externalError,
  ariaLabel,
  fallbackLabel,
  placeholder,
  className,
}: UrlDisplayRowProps) {
  const errorId = React.useId();
  const cellTabIndex = useSheetCellTabIndex();
  const errorText = normalizeErrorText(externalError);
  const trimmedValue = value?.trim() ?? "";
  const trimmedLinkLabel = linkLabel?.trim() || undefined;
  const displayText = trimmedValue ? trimmedLinkLabel || trimmedValue : placeholder;
  const triggerAriaLabel = resolveUrlAriaLabel(
    ariaLabel,
    trimmedValue,
    displayText,
    placeholder,
    fallbackLabel
  );
  const externalAriaLabel = trimmedLinkLabel ?? (safeHref ? `Open ${safeHref}` : "");
  const showTrailingLink = Boolean(safeHref) && !(readOnly && Boolean(trimmedLinkLabel));

  return (
    <div className="space-y-0.5 min-w-0">
      <div
        aria-busy={readOnly && saving ? true : undefined}
        className={cn("flex items-center gap-1.5 min-w-0", className)}
      >
        {leading}
        {readOnly ? (
          <UrlReadOnlyContent
            value={trimmedValue || null}
            safeHref={safeHref}
            linkLabel={trimmedLinkLabel}
            displayText={displayText}
            cellTabIndex={cellTabIndex}
          />
        ) : (
          <UrlTriggerButton
            editor={editor}
            value={trimmedValue || null}
            displayText={displayText}
            ariaLabel={triggerAriaLabel}
            saving={saving}
            errorText={errorText}
            errorId={errorId}
            cellTabIndex={cellTabIndex}
          />
        )}
        {readOnly && saving ? <CellSavingSpinner /> : null}
        {showTrailingLink && safeHref ? (
          <UrlExternalIconLink
            href={safeHref}
            ariaLabel={externalAriaLabel}
            cellTabIndex={cellTabIndex}
          />
        ) : null}
      </div>
      <CellErrorAlert id={errorId} message={errorText} />
    </div>
  );
}

function MediaUrlPreview({
  safeHref,
  previewAlt,
  imgFailed,
  onError,
}: {
  safeHref: string | null;
  previewAlt: string;
  imgFailed: boolean;
  onError: () => void;
}) {
  if (safeHref && !imgFailed) {
    return (
      <img
        src={safeHref}
        alt={previewAlt}
        loading="lazy"
        referrerPolicy="no-referrer"
        data-slot="editable-media-preview"
        onError={onError}
        className="h-7 w-7 shrink-0 rounded border border-border bg-muted object-cover"
      />
    );
  }
  if (safeHref && imgFailed) {
    return (
      <span
        data-slot="editable-media-fallback"
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-border bg-muted text-muted-foreground"
      >
        <ImageOff aria-hidden="true" className="h-3.5 w-3.5" />
      </span>
    );
  }
  return (
    <span
      data-slot="editable-media-placeholder"
      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-border/60 bg-muted/40 text-muted-foreground"
    >
      <ImageIcon aria-hidden="true" className="h-3.5 w-3.5" />
    </span>
  );
}

interface EditableUrlCellViewProps {
  editor: ImeEditorState;
  value: string | null | undefined;
  safeHref: string | null;
  linkLabel?: string | undefined;
  leading?: React.ReactNode | undefined;
  readOnly: boolean;
  error?: string | undefined;
  commit: (restoreFocus: boolean) => void;
  commitMode: "blur" | "explicit";
  saveLabel: string;
  cancelLabel: string;
  ariaLabel?: string | undefined;
  fallbackLabel: string;
  placeholder: string;
  className?: string | undefined;
}

function EditableUrlCellView(p: EditableUrlCellViewProps) {
  if (p.editor.editing) {
    return (
      <ValidatedCellInput
        editor={p.editor}
        type="url"
        ariaLabel={p.ariaLabel?.trim() || p.fallbackLabel}
        onCommit={p.commit}
        commitMode={p.commitMode}
        saving={p.editor.saving}
        externalError={p.error}
        saveLabel={p.saveLabel}
        cancelLabel={p.cancelLabel}
        inputClassName={p.className}
      />
    );
  }
  return (
    <UrlDisplayRow
      editor={p.editor}
      value={p.value}
      safeHref={p.safeHref}
      linkLabel={p.linkLabel}
      leading={p.leading}
      readOnly={p.readOnly}
      saving={p.editor.saving}
      externalError={p.error}
      ariaLabel={p.ariaLabel}
      fallbackLabel={p.fallbackLabel}
      placeholder={p.placeholder}
      className={p.className}
    />
  );
}

// ─── EditableUrlCell ─────────────────────────────────────────────────────────

export interface EditableUrlCellProps extends BaseEditableCellProps {
  value: string | null | undefined;
  /** Optional accessible label rendered in place of the raw URL. */
  linkLabel?: string | undefined;
  /** Optional host allowlist enforced via `safeAllowedHostUrl`. */
  allowedHosts?: ReadonlyArray<string> | undefined;
  /** Allow subdomains of `allowedHosts` (default: `false`). */
  allowSubdomains?: boolean | undefined;
  invalidMessage?: string | undefined;
  onCommit: (nextUrl: string | null) => void | Promise<unknown>;
}

export function EditableUrlCell({
  value,
  linkLabel,
  allowedHosts,
  allowSubdomains = false,
  invalidMessage = "Enter a valid http(s) URL",
  onCommit,
  readOnly = false,
  saving = false,
  error,
  commitMode = "blur",
  saveLabel = "Save",
  cancelLabel = "Cancel",
  ariaLabel,
  placeholder = "—",
  className,
}: EditableUrlCellProps) {
  const { editor, safeHref, commit } = useUrlCellController({
    value,
    allowedHosts,
    allowSubdomains,
    invalidMessage,
    onCommit,
    readOnly,
    saving,
  });

  return (
    <EditableUrlCellView
      editor={editor}
      value={value}
      safeHref={safeHref}
      linkLabel={linkLabel}
      readOnly={readOnly}
      error={error}
      commit={commit}
      commitMode={commitMode}
      saveLabel={saveLabel}
      cancelLabel={cancelLabel}
      ariaLabel={ariaLabel}
      fallbackLabel="Edit URL cell"
      placeholder={placeholder}
      className={className}
    />
  );
}

// ─── EditableMediaUrlCell ────────────────────────────────────────────────────

export interface EditableMediaUrlCellProps extends BaseEditableCellProps {
  /** Media URL string or `null`/`undefined` when empty. */
  value: string | null | undefined;
  /** Optional accessible label rendered in place of the raw URL. */
  linkLabel?: string | undefined;
  /** Accessible `alt` text for the thumbnail preview (default: `""` decorative). */
  previewAlt?: string | undefined;
  /** Render an inline thumbnail preview when a safe URL is available (default: `true`). */
  showPreview?: boolean | undefined;
  /** Optional host allowlist enforced via `safeAllowedHostUrl` (fails closed on `[]`). */
  allowedHosts?: ReadonlyArray<string> | undefined;
  /** Allow subdomains of `allowedHosts` (default: `false`). */
  allowSubdomains?: boolean | undefined;
  invalidMessage?: string | undefined;
  onCommit: (nextUrl: string | null) => void | Promise<unknown>;
}

export function EditableMediaUrlCell({
  value,
  linkLabel,
  previewAlt = "",
  showPreview = true,
  allowedHosts,
  allowSubdomains = false,
  invalidMessage = "Enter a valid http(s) media URL",
  onCommit,
  readOnly = false,
  saving = false,
  error,
  commitMode = "blur",
  saveLabel = "Save",
  cancelLabel = "Cancel",
  ariaLabel,
  placeholder = "—",
  className,
}: EditableMediaUrlCellProps) {
  const { editor, safeHref, commit } = useUrlCellController({
    value,
    allowedHosts,
    allowSubdomains,
    invalidMessage,
    onCommit,
    readOnly,
    saving,
  });
  const [imgFailed, setImgFailed] = React.useState(false);

  React.useEffect(() => {
    setImgFailed(false);
  }, [safeHref]);

  return (
    <EditableUrlCellView
      editor={editor}
      value={value}
      safeHref={safeHref}
      linkLabel={linkLabel}
      leading={
        showPreview ? (
          <MediaUrlPreview
            safeHref={safeHref}
            previewAlt={previewAlt}
            imgFailed={imgFailed}
            onError={() => setImgFailed(true)}
          />
        ) : null
      }
      readOnly={readOnly}
      error={error}
      commit={commit}
      commitMode={commitMode}
      saveLabel={saveLabel}
      cancelLabel={cancelLabel}
      ariaLabel={ariaLabel}
      fallbackLabel="Edit media URL cell"
      placeholder={placeholder}
      className={className}
    />
  );
}
