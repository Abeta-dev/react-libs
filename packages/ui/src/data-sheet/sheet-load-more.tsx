"use client";

import { Loader2 } from "lucide-react";
import { cn } from "../lib/utils";
import type { ResolvedDataSheetLabels } from "./types";

export interface SheetLoadMoreFooterProps {
  busy: boolean;
  hasMore: boolean;
  showAllLoaded: boolean;
  errorMessage?: string | null | undefined;
  announcement: string;
  onLoadMore: () => void;
  labels: ResolvedDataSheetLabels;
}

function LoadMoreButton({
  busy,
  onLoadMore,
  labels,
}: {
  busy: boolean;
  onLoadMore: () => void;
  labels: ResolvedDataSheetLabels;
}) {
  return (
    <button
      type="button"
      onClick={() => {
        if (!busy) onLoadMore();
      }}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      className={cn(
        "inline-flex min-h-11 sm:min-h-9 pointer-coarse:min-h-11 items-center gap-2 rounded-md border border-border bg-background px-4 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        busy ? "cursor-wait opacity-70" : "hover:bg-muted"
      )}
    >
      {busy ? (
        <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" />
      ) : null}
      <span>{busy ? labels.loadingMore : labels.loadMore}</span>
    </button>
  );
}

/**
 * Footer rendered outside the ARIA grid: a focus-safe "Load more" button (`aria-disabled` +
 * `aria-busy`, >= 44px mobile/coarse-pointer target) plus a persistently mounted polite
 * live region outside the conditional visual bar so announcements are never dropped.
 */
export function SheetLoadMoreFooter({
  busy,
  hasMore,
  showAllLoaded,
  errorMessage,
  announcement,
  onLoadMore,
  labels,
}: SheetLoadMoreFooterProps) {
  const showError = Boolean(errorMessage) && !busy;
  const showButton = hasMore || busy;
  const showDone = !showButton && !showError && showAllLoaded;
  const showBar = showButton || showDone || showError;

  return (
    <div data-slot="sheet-load-more">
      {showBar ? (
        <div
          data-slot="sheet-load-more-bar"
          className="flex flex-wrap items-center justify-center gap-3 rounded-b-lg border-t border-border bg-muted/30 px-3 py-2"
        >
          {showError ? (
            <span data-slot="sheet-load-more-error" className="text-xs font-medium text-destructive">
              {errorMessage}
            </span>
          ) : null}
          {showButton ? <LoadMoreButton busy={busy} onLoadMore={onLoadMore} labels={labels} /> : null}
          {showDone ? <span className="text-xs text-muted-foreground">{labels.allRowsLoaded}</span> : null}
        </div>
      ) : null}
      <span role="status" aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </div>
  );
}
