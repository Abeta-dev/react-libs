"use client";

import * as React from "react";
import type { Column } from "@tanstack/react-table";
import {
  Check,
  Columns3,
  Copy,
  Download,
  RotateCcw,
  Rows3,
  Search,
} from "lucide-react";
import { cn } from "../lib/utils";
import type { DataSheetColumnMeta, ResolvedDataSheetLabels, SheetDensity } from "./types";

const TOOLBAR_FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring";
const TOOLBAR_BTN_CLASS = cn(
  "inline-flex min-h-10 sm:min-h-8 items-center justify-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted",
  TOOLBAR_FOCUS_RING
);

export interface SheetToolbarProps<TData> {
  globalFilter: string;
  onGlobalFilterChange: (next: string) => void;
  enableSearch: boolean;
  enableDensityToggle?: boolean | undefined;
  density: SheetDensity;
  onDensityChange: (next: SheetDensity) => void;
  enableColumnVisibility: boolean;
  toggleableColumns: Array<Column<TData, unknown>>;
  hasLayoutOverrides: boolean;
  onResetLayout: () => void;
  enableExport: boolean;
  enableCopy?: boolean | undefined;
  onCopyTsv: () => void;
  onExportCsv: () => void;
  copiedFeedback: boolean;
  selectedCount: number;
  bulkActionsNode: React.ReactNode;
  toolbarLeft?: React.ReactNode | undefined;
  toolbarEnd?: React.ReactNode | undefined;
  labels: ResolvedDataSheetLabels;
}

function getColumnDisplayName<TData>(col: Column<TData, unknown>): string {
  const meta = col.columnDef.meta as DataSheetColumnMeta<TData> | undefined;
  if (meta?.exportHeader) return meta.exportHeader;
  if (typeof col.columnDef.header === "string") return col.columnDef.header;
  return col.id;
}

interface ColumnVisibilityMenuProps<TData> {
  toggleableColumns: Array<Column<TData, unknown>>;
  hasLayoutOverrides: boolean;
  onResetLayout: () => void;
  btnClass: string;
  labels: ResolvedDataSheetLabels;
}

function ColumnVisibilityMenu<TData>({
  toggleableColumns,
  hasLayoutOverrides,
  onResetLayout,
  btnClass,
  labels,
}: ColumnVisibilityMenuProps<TData>) {
  const [colsOpen, setColsOpen] = React.useState(false);
  const panelId = React.useId();
  const menuContainerRef = React.useRef<HTMLDivElement | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);

  React.useEffect(() => {
    if (!colsOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        menuContainerRef.current &&
        event.target instanceof Node &&
        !menuContainerRef.current.contains(event.target)
      ) {
        setColsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setColsOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [colsOpen]);

  return (
    <div ref={menuContainerRef} className="static sm:relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={colsOpen}
        aria-controls={colsOpen ? panelId : undefined}
        onClick={() => setColsOpen((prev) => !prev)}
        className={btnClass}
      >
        <Columns3 aria-hidden="true" className="h-3.5 w-3.5" />
        <span>{labels.columnsButton}</span>
      </button>

      {colsOpen ? (
        <div
          id={panelId}
          role="dialog"
          aria-label={labels.columnsButton}
          data-slot="sheet-columns-menu"
          className="absolute end-3 sm:end-0 z-30 mt-1.5 w-56 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-popover p-2 text-popover-foreground shadow-lg"
        >
          <div className="max-h-60 space-y-1 overflow-y-auto">
            {toggleableColumns.map((col) => (
              <label
                key={col.id}
                className="flex min-h-9 sm:min-h-7 cursor-pointer items-center gap-2 rounded px-2 text-xs hover:bg-muted"
              >
                <input
                  type="checkbox"
                  checked={col.getIsVisible()}
                  onChange={col.getToggleVisibilityHandler()}
                  className="h-4 w-4 rounded border-input accent-primary"
                />
                <span className="truncate">{getColumnDisplayName(col)}</span>
              </label>
            ))}
          </div>
          {hasLayoutOverrides ? (
            <button
              type="button"
              onClick={() => {
                onResetLayout();
                setColsOpen(false);
                triggerRef.current?.focus();
              }}
              className={cn(
                "mt-2 flex min-h-9 sm:min-h-7 w-full items-center justify-center gap-1.5 rounded border-t border-border pt-2 text-xs font-medium text-muted-foreground hover:text-foreground",
                TOOLBAR_FOCUS_RING
              )}
            >
              <RotateCcw aria-hidden="true" className="h-3 w-3" />
              <span>{labels.resetLayout}</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function resolveCopyButtonLabel(
  copiedFeedback: boolean,
  selectedCount: number,
  labels: ResolvedDataSheetLabels
): string {
  if (copiedFeedback) return labels.copiedTsv;
  if (selectedCount > 0) return labels.copyTsvSelected(selectedCount);
  return labels.copyTsv;
}

function ToolbarLeadingSection({
  toolbarLeft,
  enableSearch,
  globalFilter,
  onGlobalFilterChange,
  selectedCount,
  bulkActionsNode,
  labels,
}: {
  toolbarLeft?: React.ReactNode | undefined;
  enableSearch: boolean;
  globalFilter: string;
  onGlobalFilterChange: (next: string) => void;
  selectedCount: number;
  bulkActionsNode: React.ReactNode;
  labels: ResolvedDataSheetLabels;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
      {toolbarLeft}
      {enableSearch ? (
        <div className="relative w-full sm:w-64">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="search"
            value={globalFilter}
            onChange={(e) => onGlobalFilterChange(e.target.value)}
            placeholder={labels.searchPlaceholder}
            aria-label={labels.searchAriaLabel}
            className={cn(
              "h-10 sm:h-8 w-full rounded-md border border-input bg-background pl-8 pr-2.5 text-sm sm:text-xs text-foreground placeholder:text-muted-foreground",
              TOOLBAR_FOCUS_RING
            )}
          />
        </div>
      ) : null}

      {selectedCount > 0 ? (
        <div className="flex items-center gap-2">
          <span
            data-slot="sheet-selected-count"
            className="inline-flex items-center rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary tabular-nums"
          >
            {labels.rowsSelected(selectedCount)}
          </span>
          {bulkActionsNode}
        </div>
      ) : null}
    </div>
  );
}

function ToolbarExportActions({
  showCopy,
  showExport,
  exportScope,
  copiedFeedback,
  copyLabel,
  exportLabel,
  onCopyTsv,
  onExportCsv,
  btnClass,
}: {
  showCopy: boolean;
  showExport: boolean;
  exportScope: "all" | "selected";
  copiedFeedback: boolean;
  copyLabel: string;
  exportLabel: string;
  onCopyTsv: () => void;
  onExportCsv: () => void;
  btnClass: string;
}) {
  return (
    <>
      {showCopy ? (
        <button
          type="button"
          onClick={onCopyTsv}
          data-export-scope={exportScope}
          className={btnClass}
        >
          {copiedFeedback ? (
            <Check aria-hidden="true" className="h-3.5 w-3.5 text-success" />
          ) : (
            <Copy aria-hidden="true" className="h-3.5 w-3.5" />
          )}
          <span>{copyLabel}</span>
        </button>
      ) : null}
      {showExport ? (
        <button
          type="button"
          onClick={onExportCsv}
          data-export-scope={exportScope}
          className={btnClass}
        >
          <Download aria-hidden="true" className="h-3.5 w-3.5" />
          <span>{exportLabel}</span>
        </button>
      ) : null}
    </>
  );
}

/**
 * Responsive DataSheet toolbar featuring search filtering, bulk action slot,
 * density toggle, column visibility popover + layout reset, Copy TSV, and Export CSV.
 */
export function SheetToolbar<TData>({
  globalFilter,
  onGlobalFilterChange,
  enableSearch,
  enableDensityToggle = true,
  density,
  onDensityChange,
  enableColumnVisibility,
  toggleableColumns,
  hasLayoutOverrides,
  onResetLayout,
  enableExport,
  enableCopy,
  onCopyTsv,
  onExportCsv,
  copiedFeedback,
  selectedCount,
  bulkActionsNode,
  toolbarLeft,
  toolbarEnd,
  labels,
}: SheetToolbarProps<TData>) {
  const showCopy = enableCopy ?? enableExport;
  const showColumnVisibility = enableColumnVisibility && toggleableColumns.length > 0;
  const hasLeadingContent = Boolean(toolbarLeft) || enableSearch || selectedCount > 0;
  const hasTrailingContent =
    enableDensityToggle || showColumnVisibility || showCopy || enableExport || Boolean(toolbarEnd);
  const hasVisibleToolbar = hasLeadingContent || hasTrailingContent;

  if (!hasVisibleToolbar) {
    return (
      <span className={cn("sr-only")} role="status" aria-live="polite">
        {copiedFeedback ? labels.copiedTsv : ""}
      </span>
    );
  }

  const nextDensity: SheetDensity = density === "compact" ? "comfortable" : "compact";
  const densityLabel = density === "compact" ? labels.densityCompact : labels.densityComfortable;
  const exportScope = selectedCount > 0 ? "selected" : "all";
  const copyLabel = resolveCopyButtonLabel(copiedFeedback, selectedCount, labels);
  const exportLabel =
    selectedCount > 0 ? labels.exportCsvSelected(selectedCount) : labels.exportCsv;

  return (
    <div
      data-slot="sheet-toolbar"
      className="relative flex flex-wrap items-center justify-between gap-2 rounded-t-lg border-b border-border bg-card px-3 py-2"
    >
      <ToolbarLeadingSection
        toolbarLeft={toolbarLeft}
        enableSearch={enableSearch}
        globalFilter={globalFilter}
        onGlobalFilterChange={onGlobalFilterChange}
        selectedCount={selectedCount}
        bulkActionsNode={bulkActionsNode}
        labels={labels}
      />

      <div className="flex flex-wrap items-center gap-1.5">
        {enableDensityToggle ? (
          <button
            type="button"
            onClick={() => onDensityChange(nextDensity)}
            aria-label={`${labels.densityToggleAriaLabel}: ${densityLabel}`}
            aria-pressed={density === "compact"}
            data-density={density}
            className={TOOLBAR_BTN_CLASS}
          >
            <Rows3 aria-hidden="true" className="h-3.5 w-3.5" />
            <span>{densityLabel}</span>
          </button>
        ) : null}

        {showColumnVisibility ? (
          <ColumnVisibilityMenu
            toggleableColumns={toggleableColumns}
            hasLayoutOverrides={hasLayoutOverrides}
            onResetLayout={onResetLayout}
            btnClass={TOOLBAR_BTN_CLASS}
            labels={labels}
          />
        ) : null}

        {showCopy || enableExport ? (
          <ToolbarExportActions
            showCopy={showCopy}
            showExport={enableExport}
            exportScope={exportScope}
            copiedFeedback={copiedFeedback}
            copyLabel={copyLabel}
            exportLabel={exportLabel}
            onCopyTsv={onCopyTsv}
            onExportCsv={onExportCsv}
            btnClass={TOOLBAR_BTN_CLASS}
          />
        ) : null}

        {toolbarEnd}

        <span className={cn("sr-only")} role="status" aria-live="polite">
          {copiedFeedback ? labels.copiedTsv : ""}
        </span>
      </div>
    </div>
  );
}
