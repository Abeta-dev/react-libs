"use client";

import { Loader2 } from "lucide-react";
import { cn } from "../lib/utils";
import type { ResolvedDataSheetLabels } from "./types";

export interface SheetLoadMoreFooterProps {
  busy: boolean;
  hasMore: boolean;
  showAllLoaded: boolean;
  announcement: string;
  onLoadMore: () => void;
  labels: ResolvedDataSheetLabels;
}

/**
 * Footer rendered outside the ARIA grid: a 44px "Load more" button plus a persistent polite
 * live region (always mounted so announcements are reliably spoken).
 */
export function SheetLoadMoreFooter({
  busy,
  hasMore,
  showAllLoaded,
  announcement,
  onLoadMore,
  labels,
}: SheetLoadMoreFooterProps) {
  return (
    <div
      data-slot="sheet-load-more"
      className={cn("flex items-center justify-center gap-3 border-t border-border bg-muted/30 px-3 py-2", !hasMore && !busy && !showAllLoaded && "hidden")}
    >
      {hasMore || busy ? (
        <button
          type="button"
          onClick={onLoadMore}
          disabled={busy}
          aria-disabled={busy}
          className="inline-flex min-h-11 items-center gap-2 rounded-md border border-border bg-background px-4 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-70 sm:min-h-8"
        >
          {busy ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : null}
          <span>{busy ? labels.loadingMore : labels.loadMore}</span>
        </button>
      ) : null}
      {!hasMore && !busy && showAllLoaded ? (
        <span className="text-xs text-muted-foreground">{labels.allRowsLoaded}</span>
      ) : null}
      <span role="status" aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </div>
  );
}
